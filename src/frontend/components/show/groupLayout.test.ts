import { describe, expect, it } from "vitest"
import { groupLayout, sectionKey, sectionRuns, sectionValue } from "./groupLayout"

describe("group layout", () => {
    it("keeps slide numbers across repeated groups, disabled slides and standalone titles", () => {
        const song = [{ id: "title" }, { id: "verse", parent: "title", disabled: true }, { id: "background", parent: "title" }]
        const groups = groupLayout([...song, { id: "break" }, ...song])
        expect(groups).toEqual([[0, 1, 2], [3], [4, 5, 6]])
    })

    it("keeps a single song together and handles an empty layout", () => {
        expect(groupLayout([{ id: "intro" }, { id: "verse", parent: "intro" }])).toEqual([[0, 1]])
        expect(groupLayout([])).toEqual([])
    })
})

describe("section markings above the thumbnails", () => {
    it("joins only adjacent identical labels and leaves unmarked slides empty", () => {
        const marks = sectionRuns([undefined, "verse", "verse", "chorus", undefined, "chorus"], 7)
        expect(marks[0]).toBeNull()
        expect(marks[1]).toMatchObject({ label: "verse", start: true, end: false })
        expect(marks[2]).toMatchObject({ label: "verse", start: false, end: true })
        expect(marks[3]).toMatchObject({ label: "chorus", start: true, end: true })
        expect(marks[4]).toBeNull()
        expect(marks[5]).toMatchObject({ label: "chorus", start: true, end: true, continuation: false })
    })

    it("restarts the caption on wrapped rows and recalculates after zooming", () => {
        const labels = Array(8).fill("custom:Verse 2")
        const wrapped = sectionRuns(labels, 3)
        expect(wrapped.map((m) => m?.start)).toEqual([true, false, false, true, false, false, true, false])
        expect(wrapped[2]?.end).toBe(true)
        expect(wrapped[3]?.continuation).toBe(true)
        expect(wrapped.map((m) => m?.end)).toEqual([false, false, true, false, false, true, false, true])
        expect(sectionRuns(labels, 8).filter((m) => m?.start)).toHaveLength(1)
    })

    it("shows the full absolute range across rows without merging repeated sections", () => {
        const labels = [undefined, "verse", "verse", "verse", "chorus", "verse", "verse"]
        const ranges = ["", "11–13", "11–13", "11–13", "", "15–16", "15–16"]
        for (const columns of [2, 3, 7]) {
            expect(sectionRuns(labels, columns, 10).map((m) => m?.range || "")).toEqual(ranges)
        }
    })
})

describe("section labels with several nesting levels", () => {
    it("keeps one label per level on the layout slide", () => {
        const slide = { sectionLabel: "verse", sectionLabel_1: "=chorus" }
        expect(sectionKey(0)).toBe("sectionLabel")
        expect(sectionKey(1)).toBe("sectionLabel_1")
        expect(sectionValue(slide, 0)).toBe("verse")
        expect(sectionValue(slide, 1)).toBe("=chorus")
        expect(sectionValue(undefined, 1)).toBeUndefined()
    })
})
