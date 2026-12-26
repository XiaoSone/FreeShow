import { describe, expect, it } from "vitest"
import type { SlideData } from "../../../types/Show"
import { sectionChains, sectionMarks } from "./groupLayout"
import { planSectionBoundary, type BoundaryPlan } from "./sectionBoundary"

type Extra = Record<number, Partial<SlideData>>

// A song from its inner labels, with layout data added by position.
function songOf(labels: (string | undefined)[], extra: Extra = {}): SlideData[] {
    return labels.map((sectionLabel, i) => ({ id: String(i), sectionLabel, ...extra[i] }))
}

// Apply a plan the way the layout history does: null removes the key.
function applied(song: SlideData[], { edits }: BoundaryPlan): SlideData[] {
    return song.map((slide, i) => {
        const next: SlideData & Record<string, unknown> = { ...slide }
        for (const [key, value] of Object.entries(edits[i] || {})) {
            if (value === null) delete next[key]
            else next[key] = value
        }
        return next
    })
}

const inner = (song: SlideData[]) => song.map((slide) => slide.sectionLabel)
// Which occurrence each run continues and which continues it.
const chains = (song: SlideData[]) => sectionChains(inner(song), song).map((run) => [run.label, run.source ?? -1, run.next ?? -1])
// The continuation arrows the renderer draws.
const links = (song: SlideData[]) => sectionMarks(inner(song), 99, 1, song).links.map(({ label, from, to }) => [label, from, to])

const invalid = { edits: {}, error: "invalid" }
const conflict = { edits: {}, error: "conflict" }
const locked = { edits: {}, error: "locked" }

describe("section boundary plans", () => {
    it("refuses malformed requests without edits", () => {
        const song = songOf(["a", "a", undefined])
        expect(planSectionBoundary([], 0, 0, "end", 0, [])).toEqual(invalid)
        expect(planSectionBoundary(song, -1, 0, "end", 2, [])).toEqual(invalid)
        expect(planSectionBoundary(song, 1.5, 0, "end", 2, [])).toEqual(invalid)
        expect(planSectionBoundary(song, 0, 0, "side" as "end", 2, [])).toEqual(invalid)
        expect(planSectionBoundary(song, 0, 2, "end", 2, [])).toEqual(invalid) // a blank slide is not inside a run
        expect(planSectionBoundary(song, 0, 3, "end", 2, [])).toEqual(invalid)
        expect(planSectionBoundary(song, 0, -1, "end", 2, [])).toEqual(invalid)
        expect(planSectionBoundary(song, 0, 0.5, "end", 2, [])).toEqual(invalid)
        expect(planSectionBoundary(song, 0, 0, "end", 3, [])).toEqual(invalid)
        expect(planSectionBoundary(song, 0, 0, "end", -1, [])).toEqual(invalid)
        expect(planSectionBoundary(song, 0, 0, "start", NaN, [])).toEqual(invalid)
        expect(planSectionBoundary(song, 0, 0, "end", 2, undefined as unknown as number[])).toEqual(invalid)
    })

    it("returns no edits when the edge does not move", () => {
        const song = songOf([undefined, "a", "a", "a", undefined])
        for (const source of [1, 2, 3]) {
            expect(planSectionBoundary(song, 0, source, "end", 3, [])).toEqual({ edits: {} })
            expect(planSectionBoundary(song, 0, source, "start", 1, [])).toEqual({ edits: {} })
        }
    })

    it("grows into blank slides at either edge, whichever slide the drag starts from", () => {
        const song = songOf(["a", "a", undefined, undefined])
        for (const source of [0, 1]) expect(planSectionBoundary(song, 0, source, "end", 3, [])).toEqual({ edits: { 2: { sectionLabel: "a" }, 3: { sectionLabel: "a" } } })
        expect(planSectionBoundary(song, 0, 0, "end", 2, [])).toEqual({ edits: { 2: { sectionLabel: "a" } } })
        expect(planSectionBoundary(songOf([undefined, "a", "a"]), 0, 2, "start", 0, [])).toEqual({ edits: { 0: { sectionLabel: "a" } } })
    })

    it("shrinks into blank slides at either edge", () => {
        const song = songOf(["a", "a", "a"])
        expect(planSectionBoundary(song, 0, 0, "end", 1, [])).toEqual({ edits: { 2: { sectionLabel: null } } })
        expect(planSectionBoundary(song, 0, 2, "start", 1, [])).toEqual({ edits: { 0: { sectionLabel: null } } })
    })

    it("keep one page in the dragged run", () => {
        const song = songOf(["x", "a", "a", "a", "x"])
        expect(planSectionBoundary(song, 0, 2, "end", 0, [])).toEqual(conflict)
        expect(planSectionBoundary(song, 0, 2, "start", 4, [])).toEqual(conflict)
        expect(planSectionBoundary(songOf([undefined, "a", undefined]), 0, 1, "end", 0, [])).toEqual(conflict)
        // One page left is fine.
        expect(planSectionBoundary(song, 0, 2, "end", 1, [])).toEqual({ edits: { 2: { sectionLabel: "x" }, 3: { sectionLabel: "x" } } })
        expect(planSectionBoundary(song, 0, 2, "start", 3, [])).toEqual({ edits: { 1: { sectionLabel: "x" }, 2: { sectionLabel: "x" } } })
    })

    it("moves the common boundary of adjacent labels in both directions", () => {
        const song = songOf(["a", "a", "a", "b", "b", "b"])
        const forward = planSectionBoundary(song, 0, 1, "end", 4, [])
        expect(forward).toEqual({ edits: { 3: { sectionLabel: "a" }, 4: { sectionLabel: "a" } } })
        expect(inner(applied(song, forward))).toEqual(["a", "a", "a", "a", "a", "b"])
        expect(planSectionBoundary(song, 0, 2, "end", 1, [])).toEqual({ edits: { 2: { sectionLabel: "b" } } })
        expect(planSectionBoundary(song, 0, 3, "start", 1, [])).toEqual({ edits: { 1: { sectionLabel: "b" }, 2: { sectionLabel: "b" } } })
        expect(planSectionBoundary(song, 0, 5, "start", 4, [])).toEqual({ edits: { 3: { sectionLabel: "a" } } })
    })

    it("keeps one page in the neighbouring run and does not cross it", () => {
        const song = songOf(["a", "a", "a", "b", "b", undefined, "c"])
        expect(planSectionBoundary(song, 0, 0, "end", 4, [])).toEqual(conflict) // b would be empty
        expect(planSectionBoundary(song, 0, 0, "end", 5, [])).toEqual(conflict) // past b
        expect(planSectionBoundary(song, 0, 0, "end", 6, [])).toEqual(conflict)
        const before = songOf(["b", "b", "a", "a"])
        expect(planSectionBoundary(before, 0, 3, "start", 0, [])).toEqual(conflict)
        expect(planSectionBoundary(before, 0, 3, "start", 1, [])).toEqual({ edits: { 1: { sectionLabel: "a" } } })
    })

    it("takes only the blank slides before the next label", () => {
        const song = songOf(["a", "a", undefined, undefined, "b", "b"])
        expect(planSectionBoundary(song, 0, 0, "end", 3, [])).toEqual({ edits: { 2: { sectionLabel: "a" }, 3: { sectionLabel: "a" } } })
        expect(planSectionBoundary(song, 0, 0, "end", 4, [])).toEqual(conflict) // b does not touch the dragged edge
        const leading = songOf(["b", "b", undefined, "a", "a"])
        expect(planSectionBoundary(leading, 0, 4, "start", 2, [])).toEqual({ edits: { 2: { sectionLabel: "a" } } })
        expect(planSectionBoundary(leading, 0, 4, "start", 1, [])).toEqual(conflict)
    })

    it("does not merge two runs of the same label", () => {
        expect(planSectionBoundary(songOf(["a", "a", undefined, "a", "a"]), 0, 0, "end", 2, [])).toEqual(conflict)
        expect(planSectionBoundary(songOf(["a", "a", undefined, "=a", "a"]), 0, 0, "end", 2, [])).toEqual(conflict)
        expect(planSectionBoundary(songOf(["a", "a", undefined, "b", "b"]), 0, 0, "end", 2, [])).toEqual({ edits: { 2: { sectionLabel: "a" } } }) // a different label may become adjacent
        expect(planSectionBoundary(songOf(["a", "a", undefined, "a", "a"]), 0, 3, "start", 2, [])).toEqual(conflict)
    })

    it("refuses to change a locked slide or start a drag from one", () => {
        const song = songOf(["a", "a", "a", undefined, undefined])
        expect(planSectionBoundary(song, 0, 0, "end", 3, [3])).toEqual(locked)
        expect(planSectionBoundary(song, 0, 0, "end", 4, [3])).toEqual(locked)
        expect(planSectionBoundary(song, 0, 0, "end", 4, [0])).toEqual(locked)
        expect(planSectionBoundary(songOf(["a", "a", "a"]), 0, 2, "end", 1, [2])).toEqual(locked)
        expect(planSectionBoundary(songOf(["a", "a", "b", "b"]), 0, 3, "start", 1, [3])).toEqual(locked)
        expect(planSectionBoundary(songOf(["a", "a", "b", "b"]), 0, 3, "start", 1, [1])).toEqual(locked)
    })

    it("ignores locked slides it does not touch and reports them before a conflict", () => {
        expect(planSectionBoundary(songOf(["a", "a", "a", undefined]), 0, 2, "end", 3, [0, 1])).toEqual({ edits: { 3: { sectionLabel: "a" } } })
        expect(planSectionBoundary(songOf(["a", "a", "a", "b", "b"]), 0, 0, "end", 4, [4])).toEqual(locked)
        expect(planSectionBoundary(songOf(["a", "a", "a", "b", "b"]), 0, 0, "end", 4, [0])).toEqual(locked)
    })

    it("refuses a missing layout slide", () => {
        const song = [...songOf(["a", "a"]), undefined as unknown as SlideData]
        expect(planSectionBoundary(song, 0, 0, "end", 2, [])).toEqual(conflict)
    })

    it("changes only section keys and never touches the song", () => {
        const song = songOf(["a", "a", undefined], { 2: { color: "blue", disabled: true, sectionLabel_1: "outer", sectionSources: { 1: "z" } } })
        const copy = JSON.parse(JSON.stringify(song))
        const plan = planSectionBoundary(song, 0, 0, "end", 2, [])
        expect(plan).toEqual({ edits: { 2: { sectionLabel: "a" } } })
        expect(song).toEqual(copy)
        expect(applied(song, plan)[2]).toEqual({ ...copy[2], sectionLabel: "a" })
    })

    it("leaves slides of the run it does not move alone", () => {
        const song = songOf(["x", undefined, "=a", "=a", undefined])
        expect(planSectionBoundary(song, 0, 2, "end", 4, [])).toEqual({ edits: { 4: { sectionLabel: "a" } } })
        expect(planSectionBoundary(songOf(["=a", "=a", undefined, "x"]), 0, 0, "start", 1, [])).toEqual({ edits: { 0: { sectionLabel: null } } })
    })
})

describe("section boundary plans keep joins", () => {
    it("leave a continuation alone while the run it continues grows", () => {
        const song = songOf(["a", "a", "a", undefined, "x", "x", "=a", "=a"])
        expect(links(song)).toEqual([["a", 2, 6]])
        const plan = planSectionBoundary(song, 0, 1, "end", 3, [])
        expect(plan).toEqual({ edits: { 3: { sectionLabel: "a" } } })
        expect(links(applied(song, plan))).toEqual([["a", 3, 6]])
        expect(chains(applied(song, plan))).toEqual(chains(song))
    })

    it("do not close the gap between a run and its own continuation", () => {
        expect(planSectionBoundary(songOf(["a", "a", "a", undefined, "=a", "=a"]), 0, 0, "end", 3, [])).toEqual(conflict)
        expect(planSectionBoundary(songOf(["a", "a", undefined, "a", "a"], { 2: { sectionAnchor: "p" }, 4: { sectionSources: { 0: "p" } } }), 0, 0, "end", 2, [])).toEqual(conflict)
    })

    it("keep the anchor of a joined run inside it when its last slides leave", () => {
        const song = songOf(["a", "a", "a", undefined, "b"], { 2: { sectionAnchor: "p" }, 4: { sectionSources: { 0: "p" } } })
        expect(links(song)).toEqual([["a", 2, 4]])
        const plan = planSectionBoundary(song, 0, 0, "end", 1, [])
        expect(plan).toEqual({ edits: { 1: { sectionAnchor: "p" }, 2: { sectionLabel: null, sectionAnchor: null } } })
        expect(links(applied(song, plan))).toEqual([["a", 1, 4]])
    })

    it("keep the join when the leaving slides move over to the run they are joined to", () => {
        const song = songOf(["a", "a", "a", "b", "b"], { 2: { sectionAnchor: "p" }, 3: { sectionSources: { 0: "p" } } })
        expect(links(song)).toEqual([["a", 2, 3]])
        const plan = planSectionBoundary(song, 0, 0, "end", 1, [])
        expect(plan).toEqual({ edits: { 1: { sectionAnchor: "p" }, 2: { sectionLabel: "b", sectionSources: { 0: "p" }, sectionAnchor: null }, 3: { sectionSources: null } } })
        expect(links(applied(song, plan))).toEqual([["a", 1, 2]])
        expect(chains(applied(song, plan))).toEqual(chains(song))
    })

    it("keep the join when the source run hands over its last slides", () => {
        const song = songOf(["a", "a", "a", "b", "b"], { 2: { sectionAnchor: "p" }, 3: { sectionSources: { 0: "p" } } })
        const plan = planSectionBoundary(song, 0, 4, "start", 2, [])
        expect(plan).toEqual({ edits: { 1: { sectionAnchor: "p" }, 2: { sectionLabel: "b", sectionSources: { 0: "p" }, sectionAnchor: null }, 3: { sectionSources: null } } })
        expect(chains(applied(song, plan))).toEqual(chains(song))
        const back = planSectionBoundary(song, 0, 4, "start", 4, [])
        expect(back).toEqual({ edits: { 3: { sectionLabel: "a", sectionSources: null }, 4: { sectionSources: { 0: "p" } } } })
        expect(chains(applied(song, back))).toEqual(chains(song))
    })

    it("keep every link of a chain when the middle run changes on either side", () => {
        const song = songOf(["a", "a", "b", "b", "c", "c"], { 1: { sectionAnchor: "p" }, 2: { sectionSources: { 0: "p" } }, 3: { sectionAnchor: "q" }, 4: { sectionSources: { 0: "q" } } })
        expect(chains(song)).toEqual([
            ["a", -1, 1],
            ["b", 0, 2],
            ["c", 1, -1]
        ])
        const narrow = planSectionBoundary(song, 0, 3, "end", 2, [])
        expect(narrow).toEqual({ edits: { 2: { sectionAnchor: "q" }, 3: { sectionLabel: "c", sectionSources: { 0: "q" }, sectionAnchor: null }, 4: { sectionSources: null } } })
        expect(chains(applied(song, narrow))).toEqual(chains(song))
        const late = planSectionBoundary(song, 0, 2, "start", 3, [])
        expect(late).toEqual({ edits: { 2: { sectionLabel: "a", sectionSources: null }, 3: { sectionSources: { 0: "p" } } } })
        expect(chains(applied(song, late))).toEqual(chains(song))
    })

    it("keep the join of a neighbouring run on its new first slide", () => {
        const song = songOf(["a", "a", "a", "b", "b", "b"], { 2: { sectionAnchor: "p" }, 3: { sectionSources: { 0: "p" } } })
        const plan = planSectionBoundary(song, 0, 0, "end", 4, [])
        expect(plan).toEqual({ edits: { 3: { sectionLabel: "a", sectionSources: null }, 4: { sectionLabel: "a" }, 5: { sectionSources: { 0: "p" } } } })
        expect(chains(applied(song, plan))).toEqual(chains(song))
        const legacy = songOf(["b", "a", "a", "=b", "b"])
        expect(planSectionBoundary(legacy, 0, 1, "end", 3, [])).toEqual({ edits: { 3: { sectionLabel: "a" }, 4: { sectionLabel: "=b" } } })
        expect(planSectionBoundary(legacy, 0, 1, "end", 1, [])).toEqual({ edits: { 2: { sectionLabel: "=b" } } })
        expect(chains(applied(legacy, planSectionBoundary(legacy, 0, 1, "end", 3, [])))).toEqual(chains(legacy))
        expect(chains(applied(legacy, planSectionBoundary(legacy, 0, 1, "end", 1, [])))).toEqual(chains(legacy))
    })

    it("move a legacy join with the first slide of its run", () => {
        const song = songOf(["a", "x", undefined, "=a", "a"])
        expect(chains(song)).toEqual([
            ["a", -1, 2],
            ["x", -1, -1],
            ["a", 0, -1]
        ])
        const early = planSectionBoundary(song, 0, 4, "start", 2, [])
        expect(early).toEqual({ edits: { 2: { sectionLabel: "=a" } } })
        expect(inner(applied(song, early))).toEqual(["a", "x", "=a", "=a", "a"])
        expect(chains(applied(song, early))).toEqual(chains(song))
        const late = planSectionBoundary(songOf(["a", "x", undefined, "=a", "a", undefined]), 0, 3, "start", 4, [])
        expect(late).toEqual({ edits: { 3: { sectionLabel: null }, 4: { sectionLabel: "=a" } } })
        expect(chains(applied(songOf(["a", "x", undefined, "=a", "a", undefined]), late))).toEqual(chains(songOf(["a", "x", undefined, "=a", "a", undefined])))
    })

    it("carry a pin to the new first slide and keep the pins of other levels", () => {
        const song = songOf(["a", "a", undefined, "b", "b"], { 1: { sectionAnchor: "p" }, 3: { sectionSources: { 0: "p", 1: "z" } } })
        expect(chains(song)).toEqual([
            ["a", -1, 1],
            ["b", 0, -1]
        ])
        const early = planSectionBoundary(song, 0, 4, "start", 2, [])
        expect(early).toEqual({ edits: { 2: { sectionLabel: "b", sectionSources: { 0: "p" } }, 3: { sectionSources: { 1: "z" } } } })
        expect(chains(applied(song, early))).toEqual(chains(song))
        const late = planSectionBoundary(song, 0, 4, "start", 4, [])
        expect(late).toEqual({ edits: { 3: { sectionLabel: null, sectionSources: { 1: "z" } }, 4: { sectionSources: { 0: "p" } } } })
        expect(chains(applied(song, late))).toEqual(chains(song))
    })

    it("leave an anchor alone that no run refers to, or that never made a join", () => {
        expect(planSectionBoundary(songOf(["a", "a", "a"], { 2: { sectionAnchor: "free" } }), 0, 0, "end", 1, [])).toEqual({ edits: { 2: { sectionLabel: null } } })
        const sleeping = songOf(["a", "a", "a"], { 0: { sectionSources: { 0: "p" } }, 2: { sectionAnchor: "p" } })
        expect(chains(sleeping)).toEqual([["a", -1, -1]])
        expect(planSectionBoundary(sleeping, 0, 0, "end", 1, [])).toEqual({ edits: { 2: { sectionLabel: null } } })
    })

    it("move an anchor onto the next free slide and refuse when there is none", () => {
        const extra = { 2: { sectionAnchor: "p" }, 4: { sectionSources: { 0: "p" } } }
        const free = songOf(["a", "a", "a", undefined, "b"], { ...extra, 1: { sectionAnchor: "other" } })
        expect(planSectionBoundary(free, 0, 0, "end", 1, [])).toEqual({ edits: { 0: { sectionAnchor: "p" }, 2: { sectionLabel: null, sectionAnchor: null } } })
        expect(chains(applied(free, planSectionBoundary(free, 0, 0, "end", 1, [])))).toEqual(chains(free))
        const full = songOf(["a", "a", "a", undefined, "b"], { ...extra, 0: { sectionAnchor: "one" }, 1: { sectionAnchor: "other" } })
        expect(planSectionBoundary(full, 0, 0, "end", 1, [])).toEqual(conflict)
    })

    it("do not wake a sleeping join by covering its anchor", () => {
        const song = songOf(["a", "a", "a", undefined, "c"], { 3: { sectionAnchor: "q" }, 4: { sectionSources: { 0: "q" } } })
        expect(links(song)).toEqual([])
        expect(planSectionBoundary(song, 0, 0, "end", 3, [])).toEqual(conflict)
    })

    it("do not hand a joined slide over to another run", () => {
        const song = songOf(["a", "a", "b", "b", "c"], { 2: { sectionAnchor: "r" }, 4: { sectionSources: { 0: "r" } } })
        expect(chains(song)).toEqual([
            ["a", -1, -1],
            ["b", -1, 2],
            ["c", 1, -1]
        ])
        expect(planSectionBoundary(song, 0, 0, "end", 2, [])).toEqual(conflict)
        expect(planSectionBoundary(song, 0, 1, "end", 0, [])).toEqual({ edits: { 1: { sectionLabel: "b" } } })
    })

    it("refuse a stale pin on a slide that joins a run", () => {
        expect(planSectionBoundary(songOf(["a", "a", undefined], { 2: { sectionSources: { 0: "stale" } } }), 0, 0, "end", 2, [])).toEqual(conflict)
        expect(planSectionBoundary(songOf([undefined, "a", "a"], { 0: { sectionSources: { 0: "stale" } } }), 0, 2, "start", 0, [])).toEqual(conflict)
        // The pin of other levels is not in the way.
        expect(planSectionBoundary(songOf(["a", "a", undefined], { 2: { sectionSources: { 1: "outer" } } }), 0, 0, "end", 2, [])).toEqual({ edits: { 2: { sectionLabel: "a" } } })
    })

    it("refuse to move an anchor onto a locked slide", () => {
        const song = songOf(["a", "a", "a", undefined, "b"], { 2: { sectionAnchor: "p" }, 4: { sectionSources: { 0: "p" } } })
        expect(planSectionBoundary(song, 0, 1, "end", 1, [1])).toEqual(locked)
        expect(planSectionBoundary(song, 0, 1, "end", 1, [0])).toEqual({ edits: { 1: { sectionAnchor: "p" }, 2: { sectionLabel: null, sectionAnchor: null } } })
    })
})

describe("section boundary plans on other levels", () => {
    const outer = (song: SlideData[]) => song.map((slide) => slide.sectionLabel_1)

    it("edit only the requested level", () => {
        const song = songOf(["x", "x", "x", "x"], { 0: { sectionLabel_1: "a" }, 1: { sectionLabel_1: "a" }, 2: { sectionLabel_1: "a" } })
        const plan = planSectionBoundary(song, 1, 0, "end", 3, [])
        expect(plan).toEqual({ edits: { 3: { sectionLabel_1: "a" } } })
        expect(outer(applied(song, plan))).toEqual(["a", "a", "a", "a"])
        expect(inner(applied(song, plan))).toEqual(["x", "x", "x", "x"])
        expect(planSectionBoundary(song, 0, 0, "end", 2, [])).toEqual({ edits: { 3: { sectionLabel: null } } })
        expect(outer(applied(song, planSectionBoundary(song, 0, 0, "end", 2, [])))).toEqual(["a", "a", "a", undefined])
        expect(planSectionBoundary(song, 2, 0, "end", 1, [])).toEqual(invalid)
    })

    it("keep a join of another level when a slide changes runs on this level", () => {
        const song = songOf(["x", "x", "x", "y"], { 0: { sectionLabel_1: "v" }, 1: { sectionLabel_1: "v" }, 2: { sectionLabel_1: "w", sectionAnchor: "q" }, 3: { sectionLabel_1: "z", sectionSources: { 1: "q" } } })
        const outerChains = (slides: SlideData[]) => sectionChains(outer(slides), slides, 1).map((run) => [run.label, run.source ?? -1, run.next ?? -1])
        const before = [
            ["v", -1, -1],
            ["w", -1, 2],
            ["z", 1, -1]
        ]
        expect(outerChains(song)).toEqual(before)
        const plan = planSectionBoundary(song, 0, 0, "end", 1, [])
        expect(plan).toEqual({ edits: { 2: { sectionLabel: "y" } } }) // the adjacent label takes the slide
        expect(outerChains(applied(song, plan))).toEqual(before)
    })

    it("move an anchor that levels share only while it stays in the same outer run", () => {
        const shared = { 2: { sectionAnchor: "p" }, 4: { sectionSources: { 0: "p", 1: "p" } } }
        const outerChains = (slides: SlideData[]) => sectionChains(outer(slides), slides, 1).map((run) => [run.label, run.source ?? -1, run.next ?? -1])
        const same = songOf(["a", "a", "a", undefined, "b"], { ...shared, 0: { sectionLabel_1: "v" }, 1: { sectionLabel_1: "v" }, 2: { ...shared[2], sectionLabel_1: "v" }, 3: { sectionLabel_1: "v" }, 4: { ...shared[4], sectionLabel_1: "w" } })
        expect(outerChains(same)).toEqual([
            ["v", -1, 1],
            ["w", 0, -1]
        ])
        expect(chains(same)).toEqual([
            ["a", -1, 1],
            ["b", 0, -1]
        ])
        const plan = planSectionBoundary(same, 0, 0, "end", 1, [])
        expect(plan).toEqual({ edits: { 1: { sectionAnchor: "p" }, 2: { sectionLabel: null, sectionAnchor: null } } })
        expect(chains(applied(same, plan))).toEqual(chains(same))
        expect(outerChains(applied(same, plan))).toEqual(outerChains(same))
        const apart = songOf(["a", "a", "a", undefined, "b"], { ...shared, 0: { sectionLabel_1: "v" }, 1: { sectionLabel_1: "v" }, 2: { ...shared[2], sectionLabel_1: "w" }, 3: { sectionLabel_1: "w" }, 4: { ...shared[4], sectionLabel_1: "z" } })
        expect(outerChains(apart)).toEqual([
            ["v", -1, -1],
            ["w", -1, 2],
            ["z", 1, -1]
        ])
        expect(planSectionBoundary(apart, 0, 0, "end", 1, [])).toEqual(conflict)
    })
})
