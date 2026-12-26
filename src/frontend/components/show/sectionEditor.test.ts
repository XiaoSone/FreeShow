import { describe, expect, it } from "vitest"
import { planSectionBoundary } from "./sectionBoundary"
import { absoluteEdits, anchorActions, boundaryPreview, boundarySpan, clampActions, inRange, lockedByBoundary, lockedPositions, pageList, rejection, stepPosition } from "./sectionEditor"

describe("section editor cursor", () => {
    it("moves by rows and clamps at both ends of the song", () => {
        expect(stepPosition("ArrowRight", 4, 5, 12)).toBe(5)
        expect(stepPosition("ArrowLeft", 4, 5, 12)).toBe(3)
        expect(stepPosition("ArrowDown", 4, 5, 12)).toBe(9)
        expect(stepPosition("ArrowUp", 4, 5, 12)).toBe(0)
        expect(stepPosition("ArrowDown", 9, 5, 12)).toBe(11)
        expect(stepPosition("ArrowRight", 11, 5, 12)).toBe(11)
        expect(stepPosition("ArrowUp", 2, 5, 12)).toBe(0)
        expect(stepPosition("Home", 7, 5, 12)).toBe(0)
        expect(stepPosition("End", 7, 5, 12)).toBe(11)
        // an incomplete last row moves to the last page instead of past it
        expect(stepPosition("ArrowDown", 8, 5, 12)).toBe(11)
    })

    it("starts from the first page, or the last when moving backwards", () => {
        expect(stepPosition("ArrowRight", null, 5, 12)).toBe(0)
        expect(stepPosition("ArrowDown", null, 5, 12)).toBe(0)
        expect(stepPosition("Home", null, 5, 12)).toBe(0)
        expect(stepPosition("ArrowLeft", null, 5, 12)).toBe(11)
        expect(stepPosition("ArrowUp", null, 5, 12)).toBe(11)
        expect(stepPosition("End", null, 5, 12)).toBe(11)
        expect(stepPosition("ArrowRight", null, 5, 0)).toBeNull()
    })

    it("ignores keys that do not navigate", () => {
        for (const key of [" ", "Enter", "PageUp", "PageDown", "Escape", "a", "Shift"]) expect(stepPosition(key, 3, 5, 12)).toBeNull()
    })
})

describe("section boundary edits", () => {
    it("moves local edits of the boundary helper to absolute layout indexes", () => {
        const edits = { 2: { sectionLabel: "verse" }, 3: { sectionLabel: null } }
        expect(absoluteEdits(edits, 40)).toEqual({ 42: { sectionLabel: "verse" }, 43: { sectionLabel: null } })
        expect(absoluteEdits({}, 40)).toEqual({})
        // the same edit object is passed on, so one history call carries the whole move
        expect(absoluteEdits(edits, 40)[42]).toBe(edits[2])
    })

    it("drops entries that cannot address a page", () => {
        expect(absoluteEdits({ x: { sectionLabel: "verse" }, "-1": {}, 2: null as any, 1.5: {} }, 40)).toEqual({})
        expect(absoluteEdits({ 1: {} }, -2)).toEqual({})
    })

    it("gives the new extent of a run for either edge", () => {
        expect(boundarySpan(3, 6, "end", 9)).toEqual({ start: 3, end: 9 })
        expect(boundarySpan(3, 6, "start", 1)).toEqual({ start: 1, end: 6 })
        // crossing the other edge never produces an inverted range
        expect(boundarySpan(3, 6, "end", 1)).toEqual({ start: 3, end: 3 })
        expect(boundarySpan(3, 6, "start", 8)).toEqual({ start: 6, end: 6 })
    })

    it("previews the pages a run gains or gives up without changing anything", () => {
        expect(boundaryPreview(3, 6, "end", 9)).toEqual({ gained: [7, 9], lost: null, crosses: false })
        expect(boundaryPreview(3, 6, "end", 4)).toEqual({ gained: null, lost: [5, 6], crosses: false })
        expect(boundaryPreview(3, 6, "start", 1)).toEqual({ gained: [1, 2], lost: null, crosses: false })
        expect(boundaryPreview(3, 6, "start", 5)).toEqual({ gained: null, lost: [3, 4], crosses: false })
        expect(boundaryPreview(3, 6, "end", 6)).toEqual({ gained: null, lost: null, crosses: false })
        expect(boundaryPreview(3, 6, "start", 3)).toEqual({ gained: null, lost: null, crosses: false })
        // past the other edge the whole run is given up and nothing is gained
        expect(boundaryPreview(3, 6, "end", 1)).toEqual({ gained: null, lost: [3, 6], crosses: true })
        expect(boundaryPreview(3, 6, "start", 8)).toEqual({ gained: null, lost: [3, 6], crosses: true })
    })
})

describe("anchored section actions", () => {
    it("open after the run, before it at the end of a row, or over the clicked tile", () => {
        expect(anchorActions([2, 4], 3, 6, 14)).toEqual({ tile: 4, side: "after" })
        expect(anchorActions([3, 5], 4, 6, 14)).toEqual({ tile: 3, side: "before" })
        expect(anchorActions([0, 5], 2, 6, 14)).toEqual({ tile: 2, side: "overlay" })
        // a one-page run at the end of a row opens to its left
        expect(anchorActions([5, 5], 5, 6, 14)).toEqual({ tile: 5, side: "before" })
        // a run across rows is anchored on the row that was clicked
        expect(anchorActions([4, 9], 8, 6, 14)).toEqual({ tile: 9, side: "after" })
        expect(anchorActions([4, 9], 5, 6, 14)).toEqual({ tile: 4, side: "before" })
    })

    it("stay inside the pane", () => {
        // room on the right: no shift
        expect(clampActions(300, 105, 100, 600, "after")).toMatchObject({ left: 102, shift: 0 })
        // the last column: move back in so the right edge stays in the pane
        expect(clampActions(300, 495, 100, 600, "after")).toMatchObject({ left: 102, shift: -302 })
        // opening to the left of a run that starts at the first column
        expect(clampActions(200, 5, 100, 600, "before")).toMatchObject({ left: -202, shift: 202 })
        expect(clampActions(200, 207, 100, 600, "before")).toMatchObject({ left: -202, shift: 0 })
        // over the tile, clamped on the right
        expect(clampActions(300, 495, 100, 600, "overlay")).toMatchObject({ left: 0, shift: -200 })
        // wider than the pane: the caller clips to `max`
        expect(clampActions(700, 5, 100, 600, "overlay")).toMatchObject({ shift: 0, max: 590 })
    })
})

describe("locked pages", () => {
    const song = [{ id: "a" }, { id: "b" }, { id: "c" }]
    it("are listed as local positions", () => {
        expect(lockedPositions(song, { b: { locked: true } })).toEqual([1])
        expect(lockedPositions(song, { a: { locked: true }, c: { locked: true } })).toEqual([0, 2])
        expect(lockedPositions(song, undefined)).toEqual([])
        expect(lockedPositions(song, { b: {} })).toEqual([])
    })

    it("are reported by their page numbers", () => {
        expect(pageList([3, 4, 9])).toBe("4, 5, 10")
        expect(pageList([])).toBe("")
        expect(inRange([2, 4], 4)).toBe(true)
        expect(inRange([2, 4], 5)).toBe(false)
        expect(inRange(null, 0)).toBe(false)
    })
})

describe("a refused boundary move names its locked pages", () => {
    // A second song: its title is layout slide 9, so its first page is numbered 10.
    const title = 9
    const text = (key: string, values: string[] = []) => key + (values.length ? ":" + values.join(", ") : "")
    const song = (labels: (string | undefined)[], extra: Record<number, object> = {}) => labels.map((sectionLabel, i) => ({ id: "s" + i, sectionLabel, ...extra[i] }))

    // What the editor does when a handle is released on a locked page.
    function refused(slides: ReturnType<typeof song>, from: number, to: number, edge: "start" | "end", destination: number, locked: number[]) {
        const source = edge === "start" ? from : to
        expect(planSectionBoundary(slides, 0, source, edge, destination, locked).error).toBe("locked")
        const touched = planSectionBoundary(slides, 0, source, edge, destination, []) // the replay is never saved
        return rejection("locked", lockedByBoundary(touched, locked, source, boundaryPreview(from, to, edge, destination), title), text).text
    }

    it("reports the page number of the show, not the position inside the song", () => {
        const slides = song([undefined, "verse", "verse", undefined, undefined, undefined])
        // the run is pages 11–12; dragging its end to page 14 over a locked page 14
        expect(refused(slides, 1, 2, "end", 4, [4])).toBe("show.section_locked:14")
        expect(refused(slides, 1, 2, "end", 4, [3, 4])).toBe("show.section_locked:13, 14")
        // the page the drag starts from is named the same way
        expect(refused(slides, 1, 2, "end", 4, [2])).toBe("show.section_locked:12")
    })

    it("finds a locked page that the plan edits outside the covered pages", () => {
        // the new head of a joined run, and of a run pinned to an anchor: page 14 is not covered by the drag
        const joined = song([undefined, "verse", "verse", "=chorus", "chorus", "chorus"])
        const pinned = song([undefined, "verse", "verse", "chorus", "chorus", "chorus"], { 2: { sectionAnchor: "a" }, 3: { sectionSources: { 0: "a" } } })
        expect(inRange(boundaryPreview(1, 2, "end", 3).gained, 4)).toBe(false)
        expect(planSectionBoundary(joined, 0, 2, "end", 3, []).edits[4]).toBeTruthy()
        expect(planSectionBoundary(pinned, 0, 2, "end", 3, []).edits[4]).toBeTruthy()
        expect(refused(joined, 1, 2, "end", 3, [4])).toBe("show.section_locked:14")
        expect(refused(pinned, 1, 2, "end", 3, [4])).toBe("show.section_locked:14")
    })

    it("falls back to the covered pages when the replay is refused, and to a generic message when no page is known", () => {
        const outline = boundaryPreview(1, 2, "end", 4) // covers pages 13–14
        expect(lockedByBoundary({ edits: {}, error: "conflict" }, [9, 4], 2, outline, title)).toEqual([13])
        expect(lockedByBoundary({ edits: {}, error: "conflict" }, [9], 2, outline, title)).toEqual([])
        expect(lockedByBoundary(null, [9], 2, outline, title)).toEqual([])
        expect(rejection("locked", [], text).text).toBe("show.section_locked_generic")
        // named once each, in page order
        expect(lockedByBoundary({ edits: { 3: {}, 7: {} } }, [7, 3, 2], 2, outline, title)).toEqual([11, 12, 16])
    })

    it("keeps the other refusals as they are", () => {
        expect(rejection("invalid", [13], text)).toEqual({ kind: "invalid", text: "show.section_boundary_invalid" })
        expect(rejection("conflict", [], text)).toEqual({ kind: "conflict", text: "show.section_boundary_conflict" })
        expect(rejection(undefined, [13], text)).toEqual({ kind: "locked", text: "show.section_locked:14" })
    })
})
