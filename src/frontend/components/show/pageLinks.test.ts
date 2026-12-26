import { describe, expect, it, vi } from "vitest"
import type { SlideData } from "../../../types/Show"
import { sectionChains, sectionMarks } from "./groupLayout"
import { pageLinkLabels, pageLinks, planPageLink, type PageLinkPlan } from "./pageLinks"

type Extra = Record<number, Partial<SlideData>>

// A layout as the show pane flattens it: each song is its title followed by its pages,
// which carry the id of their title. Slide IDs may repeat between songs.
function layout(songs: string[][], extra: Extra = {}): SlideData[] {
    const slides: SlideData[] = []
    for (const [title, ...pages] of songs) {
        slides.push({ id: title })
        for (const id of pages) slides.push({ id, parent: title })
    }
    return slides.map((slide, i) => ({ ...slide, ...extra[i] }))
}

const ids = (slides: SlideData[]) => slides.map((slide) => slide?.id)

// Apply a plan the way the layout history does: null removes the key.
function applied(slides: SlideData[], { edits }: PageLinkPlan): SlideData[] {
    return slides.map((slide, i) => {
        const next: SlideData & Record<string, unknown> = { ...slide }
        for (const [key, value] of Object.entries(edits[i] || {})) {
            if (value === null) delete next[key]
            else next[key] = value
        }
        return next
    })
}

// Link pages by position, one plan after another. Identities are "n1", "n2", ... in the order they are made.
function linked(songs: string[][], pairs: [number, number | null][], extra: Extra = {}) {
    let slides = layout(songs, extra)
    let count = 0
    for (const [from, to] of pairs)
        slides = applied(
            slides,
            planPageLink(slides, from, to, [], () => "n" + ++count)
        )
    return slides
}

// What a link comes to, read through the links: the slide the landing page carries, or why it is broken.
function landing(slides: SlideData[], from: number) {
    const link = pageLinks(slides).find((a) => a.from === from)
    return link?.to === null || link?.to === undefined ? link?.error : ids(slides)[link.to]
}

// Two songs: a title with three pages, then a title with two.
const songs = [
    ["T", "a", "b", "c"],
    ["U", "d", "e"]
]
const makeId = () => "n"
const invalid = { edits: {}, error: "invalid" }
const locked = { edits: {}, error: "locked" }

describe("page links", () => {
    it("list one link per source in page order, whole or broken", () => {
        expect(pageLinks(layout(songs))).toEqual([])
        const slides = linked(songs, [
            [1, 5],
            [2, 3],
            [4, 1],
            [6, 0]
        ])
        expect(pageLinks(slides)).toEqual([
            { from: 1, to: 5 },
            { from: 2, to: 3 },
            { from: 4, to: 1 },
            { from: 6, to: 0 }
        ])
        // No link is ever made up: a layout that is not a layout has none.
        expect(pageLinks(undefined as unknown as SlideData[])).toEqual([])
    })

    it("ignore section labels and legacy joins, and leave them alone", () => {
        const extra = { 1: { sectionLabel: "verse" }, 2: { sectionLabel: "chorus" }, 5: { sectionLabel: "=chorus" }, 6: { sectionLabel: "bridge" } }
        // A join of a level is not a page link, and a label is never a destination.
        expect(pageLinks(layout(songs, extra))).toEqual([])
        const manual = linked(songs, [[1, 6]], extra)
        expect(pageLinks(manual)).toEqual([{ from: 1, to: 6 }])
        expect(pageLinks(linked(songs, [[1, 6]]))).toEqual([{ from: 1, to: 6 }]) // the same without any label
        // The joins of the level read the same with the page keys present.
        const inner = (s: SlideData[]) => s.map((slide) => slide.sectionLabel)
        const chains = (s: SlideData[]) => sectionChains(inner(s), s).map((run) => [run.label, run.source ?? -1, run.next ?? -1])
        const joins = (s: SlideData[]) => sectionMarks(inner(s), 99, 1, s).links.map(({ label, from, to }) => [label, from, to])
        expect(joins(manual)).toEqual([["chorus", 2, 5]])
        expect(chains(manual)).toEqual(chains(layout(songs, extra)))
        expect(joins(manual)).toEqual(joins(layout(songs, extra)))
    })

    it("follow the page, not its position, through inserts, reorders and deletions", () => {
        const slides = linked(songs, [
            [1, 6],
            [5, 2]
        ]) // a → e, d → b
        expect([landing(slides, 1), landing(slides, 5)]).toEqual(["e", "b"])
        // a song before them
        const inserted = [...layout([["N", "x", "y"]]), ...slides]
        expect([landing(inserted, 4), landing(inserted, 8)]).toEqual(["e", "b"])
        // a page inside the first song
        const inner = [...slides.slice(0, 2), { id: "new", parent: "T" }, ...slides.slice(2)]
        expect([landing(inner, 1), landing(inner, 6)]).toEqual(["e", "b"])
        // the second song first
        const reordered = [...slides.slice(4), ...slides.slice(0, 4)]
        expect([landing(reordered, 4), landing(reordered, 1)]).toEqual(["e", "b"])
        // pages that are not an end removed
        const pruned = slides.filter((_, i) => i !== 0 && i !== 3 && i !== 4)
        expect([landing(pruned, 0), landing(pruned, 2)]).toEqual(["e", "b"])
    })

    it("stay broken when the destination is gone, whatever takes its place", () => {
        const slides = linked(
            [
                ["T", "a", "b"],
                ["U", "e", "d"],
                ["V", "e"]
            ],
            [[1, 4]],
            { 1: { sectionLabel: "chorus" }, 6: { sectionLabel: "chorus" } }
        ) // a → e of U
        const gone = slides.filter((_, i) => i !== 4)
        // Not the page now at that position, not a page with the same slide ID, not one with the same label.
        expect(pageLinks(gone)).toEqual([{ from: 1, to: null, error: "missing" }])
        const replaced = [...gone.slice(0, 4), { id: "other", parent: "U", sectionLabel: "chorus", sectionAnchor: "same" }, ...gone.slice(4)]
        expect(pageLinks(replaced)).toEqual([{ from: 1, to: null, error: "missing" }])
        // An identity that is not text is no identity.
        expect(pageLinks(applied(slides, { edits: { 4: { sectionPageId: "" } } }))).toEqual([{ from: 1, to: null, error: "missing" }])
    })

    it("never choose between copies of a destination", () => {
        const slides = linked(songs, [
            [1, 5],
            [2, 5]
        ]) // a → d, b → d
        const copied = [...slides.slice(0, 6), { ...slides[5] }, ...slides.slice(6)] // d, then a copy of it
        expect(pageLinks(copied)).toEqual([
            { from: 1, to: null, error: "ambiguous" },
            { from: 2, to: null, error: "ambiguous" }
        ])
        // Whole again once one copy is gone, to the one that remains.
        expect(pageLinks(copied.filter((_, i) => i !== 6))).toEqual([
            { from: 1, to: 5 },
            { from: 2, to: 5 }
        ])
        expect(pageLinks(copied.filter((_, i) => i !== 5))).toEqual([
            { from: 1, to: 5 },
            { from: 2, to: 5 }
        ])
        // A song copied as a whole, copies of its pages included.
        const whole = linked(
            [
                ["T", "a", "b"],
                ["U", "c"]
            ],
            [[1, 4]]
        )
        expect(pageLinks([...whole, ...whole.slice(3).map((slide) => ({ ...slide }))])).toEqual([{ from: 1, to: null, error: "ambiguous" }])
    })

    it("let a copied source keep its link", () => {
        const slides = linked(songs, [[1, 5]]) // a → d
        const copied = [...slides.slice(0, 2), { ...slides[1] }, ...slides.slice(2)] // a, then a copy of it
        expect(pageLinks(copied)).toEqual([
            { from: 1, to: 6 },
            { from: 2, to: 6 }
        ])
    })

    it("tell apart pages that share a slide ID", () => {
        const twice = [
            ["T", "a", "b"],
            ["T", "a", "b"]
        ]
        expect(
            pageLinks(
                linked(twice, [
                    [1, 2],
                    [4, 5]
                ])
            )
        ).toEqual([
            { from: 1, to: 2 },
            { from: 4, to: 5 }
        ])
        // The first a continues to the second b, and to that one alone.
        const slides = layout(twice)
        const plan = planPageLink(slides, 1, 5, [], makeId)
        expect(plan).toEqual({ edits: { 5: { sectionPageId: "n" }, 1: { sectionPageTarget: "n" } } })
        expect(pageLinks(applied(slides, plan))).toEqual([{ from: 1, to: 5 }])
    })

    it("cross songs in both directions, titles and nested pages alike", () => {
        const slides = linked(songs, [
            [1, 6],
            [6, 1],
            [5, 0]
        ]) // a → e, e → a, d → T
        expect(pageLinks(slides)).toEqual([
            { from: 1, to: 6 },
            { from: 5, to: 0 },
            { from: 6, to: 1 }
        ])
        // The ends are the entries themselves: a child of the second song is edited at its own position.
        expect(applied(layout(songs), planPageLink(layout(songs), 6, 4, [], makeId))[4]).toEqual({ id: "U", sectionPageId: "n" })
        expect(applied(layout(songs), planPageLink(layout(songs), 6, 4, [], makeId))[6]).toEqual({ id: "e", parent: "U", sectionPageTarget: "n" })
    })

    it("take many sources to one destination, one link per page, and cycles", () => {
        const slides = linked(songs, [
            [1, 5],
            [2, 5],
            [6, 5],
            [3, 4],
            [4, 3]
        ]) // a, b, e → d; c → U, U → c
        expect(pageLinks(slides)).toEqual([
            { from: 1, to: 5 },
            { from: 2, to: 5 },
            { from: 3, to: 4 },
            { from: 4, to: 3 },
            { from: 6, to: 5 }
        ])
        // A page has one link: the new one replaces the old, and every other link stays.
        const plan = planPageLink(slides, 1, 0, [], makeId)
        expect(plan).toEqual({ edits: { 0: { sectionPageId: "n" }, 1: { sectionPageTarget: "n" } } })
        const replaced = applied(slides, plan)
        expect(pageLinks(replaced)).toEqual([
            { from: 1, to: 0 },
            { from: 2, to: 5 },
            { from: 3, to: 4 },
            { from: 4, to: 3 },
            { from: 6, to: 5 }
        ])
    })

    it("flag a link that lands on its own page", () => {
        const slides = layout(songs, { 1: { sectionPageId: "x", sectionPageTarget: "x" } })
        expect(pageLinks(slides)).toEqual([{ from: 1, to: null, error: "self" }])
        // With a copy of the page, there are two of that identity, which is ambiguous like any other.
        expect(pageLinks([...slides.slice(0, 2), { ...slides[1] }, ...slides.slice(2)])).toEqual([
            { from: 1, to: null, error: "ambiguous" },
            { from: 2, to: null, error: "ambiguous" }
        ])
    })

    it("report a reference that is not text as missing, and skip what is not a page", () => {
        const slides = [...layout(songs), undefined as unknown as SlideData, null as unknown as SlideData]
        slides[1] = { ...slides[1], sectionPageTarget: null as unknown as string }
        slides[2] = { ...slides[2], sectionPageTarget: "" }
        slides[3] = { ...slides[3], sectionPageTarget: 5 as unknown as string }
        slides[4] = { ...slides[4], sectionPageId: 7 as unknown as string }
        expect(pageLinks(slides)).toEqual([
            { from: 1, to: null, error: "missing" },
            { from: 2, to: null, error: "missing" },
            { from: 3, to: null, error: "missing" }
        ])
    })
})

describe("page link plans", () => {
    it("refuse malformed requests without edits", () => {
        const slides = layout(songs)
        for (const bad of [undefined, null, {}, "x"]) expect(planPageLink(bad as unknown as SlideData[], 0, 1, [], makeId)).toEqual(invalid)
        expect(planPageLink(slides, 0, 1, undefined as unknown as number[], makeId)).toEqual(invalid)
        for (const from of [-1, 1.5, NaN, 7, Infinity, "1"]) expect(planPageLink(slides, from as number, 2, [], makeId)).toEqual(invalid)
        for (const to of [-1, 2.5, NaN, 7, Infinity, "2", undefined]) expect(planPageLink(slides, 1, to as number, [], makeId)).toEqual(invalid) // only null clears
        expect(planPageLink(slides, 1, 1, [], makeId)).toEqual(invalid) // a page never continues to itself
        expect(planPageLink(slides, 6, null, [], makeId)).toEqual({ edits: {} }) // the last page is a page
    })

    it("refuse a position that is not a page", () => {
        const slides = [...layout(songs), undefined as unknown as SlideData, null as unknown as SlideData]
        expect(planPageLink(slides, 7, 1, [], makeId)).toEqual(invalid)
        expect(planPageLink(slides, 8, 1, [], makeId)).toEqual(invalid)
        expect(planPageLink(slides, 1, 7, [], makeId)).toEqual(invalid)
        expect(planPageLink(slides, 7, null, [], makeId)).toEqual(invalid)
        expect(planPageLink(slides, 1, 6, [], makeId).error).toBeUndefined()
    })

    it("reject a locked end, whichever is asked of it", () => {
        const slides = linked(songs, [[1, 5]]) // a → d
        expect(planPageLink(slides, 1, 6, [1], makeId)).toEqual(locked) // the source
        expect(planPageLink(slides, 1, null, [1], makeId)).toEqual(locked) // also to clear
        expect(planPageLink(slides, 2, 5, [5], makeId)).toEqual(locked) // the destination, though it has an identity already
        expect(planPageLink(slides, 2, 6, [6], makeId)).toEqual(locked) // the destination that would be given one
        expect(planPageLink(slides, 1, 5, [5], makeId)).toEqual(locked) // the same destination is no way around it
        expect(planPageLink(slides, 1, 1, [1], makeId)).toEqual(invalid) // malformed comes first
        // Pages that are not touched do not matter.
        expect(planPageLink(slides, 2, 6, [0, 3, 4], makeId)).toEqual({ edits: { 6: { sectionPageId: "n" }, 2: { sectionPageTarget: "n" } } })
        // A broken link is cleared though the page it points at is locked: that page is not touched.
        const gone = applied(slides, { edits: { 5: { sectionPageId: null } } })
        expect(pageLinks(gone)).toEqual([{ from: 1, to: null, error: "missing" }])
        expect(planPageLink(gone, 1, null, [5], makeId)).toEqual({ edits: { 1: { sectionPageTarget: null } } })
    })

    it("clear safely, whole or broken, and make nothing", () => {
        const slides = linked(songs, [
            [1, 5],
            [2, 6]
        ]) // a → d, b → e
        const never = vi.fn(() => {
            throw new Error("no identity is needed to clear")
        })
        expect(planPageLink(slides, 1, null, [], never)).toEqual({ edits: { 1: { sectionPageTarget: null } } })
        // A destination that is gone.
        const gone = slides.filter((_, i) => i !== 5)
        expect(pageLinks(gone)[0]).toEqual({ from: 1, to: null, error: "missing" })
        expect(planPageLink(gone, 1, null, [], never)).toEqual({ edits: { 1: { sectionPageTarget: null } } })
        // A destination that is there twice.
        const doubled = [...slides.slice(0, 7), { ...slides[6] }, ...slides.slice(7)]
        expect(pageLinks(doubled)).toEqual([
            { from: 1, to: 5 },
            { from: 2, to: null, error: "ambiguous" }
        ])
        expect(planPageLink(doubled, 2, null, [], never)).toEqual({ edits: { 2: { sectionPageTarget: null } } })
        expect(never).not.toHaveBeenCalled()
        // Saved, the key is gone and the other link stays.
        const cleared = applied(slides, planPageLink(slides, 1, null, [], never))
        expect(cleared[1].sectionPageTarget).toBeUndefined()
        expect(cleared[5].sectionPageId).toBe("n1") // the identity stays: other links may land there
        expect(pageLinks(cleared)).toEqual([{ from: 2, to: 6 }])
        // Nothing to clear is no edit.
        expect(planPageLink(cleared, 1, null, [], never)).toEqual({ edits: {} })
        expect(applied(slides, { edits: {} })).toEqual(slides)
    })

    it("make no edits for the destination a page already continues to", () => {
        const slides = linked(songs, [[1, 5]])
        const never = vi.fn(() => {
            throw new Error("no identity is needed")
        })
        expect(planPageLink(slides, 1, 5, [], never)).toEqual({ edits: {} })
        expect(never).not.toHaveBeenCalled()
        // Said again after the link was broken is a repair, not a no-op.
        const doubled = [...slides.slice(0, 6), { ...slides[5] }, ...slides.slice(6)]
        expect(planPageLink(doubled, 1, 5, [], makeId)).toEqual({ edits: { 5: { sectionPageId: "n" }, 1: { sectionPageTarget: "n" } } })
    })

    it("give a destination an identity only once it is linked to", () => {
        const made = vi.fn(() => "made")
        expect(planPageLink(layout(songs), 1, 5, [], made)).toEqual({ edits: { 5: { sectionPageId: "made" }, 1: { sectionPageTarget: "made" } } })
        expect(made).toHaveBeenCalledTimes(1)
        // The identity is what the generator made: nothing of the slide IDs, the section anchors or the positions.
        const anchored = layout(songs, { 1: { sectionAnchor: "one" }, 5: { sectionAnchor: "two", sectionLabel: "=verse" } })
        expect(planPageLink(anchored, 1, 5, [], () => "made")).toEqual({ edits: { 5: { sectionPageId: "made" }, 1: { sectionPageTarget: "made" } } })
        expect(
            applied(
                anchored,
                planPageLink(anchored, 1, 5, [], () => "made")
            )[5]
        ).toEqual({ id: "d", parent: "U", sectionAnchor: "two", sectionLabel: "=verse", sectionPageId: "made" })
    })

    it("reuse the identity of a destination and leave the page alone", () => {
        const slides = linked(songs, [[1, 5]]) // d is "n1"
        const never = vi.fn(() => {
            throw new Error("the identity is there")
        })
        expect(planPageLink(slides, 2, 5, [], never)).toEqual({ edits: { 2: { sectionPageTarget: "n1" } } })
        expect(never).not.toHaveBeenCalled()
        // A page others land on may continue elsewhere itself: d → e gives e "n2".
        const both = applied(
            slides,
            planPageLink(slides, 5, 6, [], () => "n2")
        )
        expect(pageLinks(both)).toEqual([
            { from: 1, to: 5 },
            { from: 5, to: 6 }
        ])
        // and is still landed on through the identity it had.
        expect(planPageLink(both, 2, 5, [], never)).toEqual({ edits: { 2: { sectionPageTarget: "n1" } } })
        expect(never).not.toHaveBeenCalled()
    })

    it("never write an identity that is in use", () => {
        const slides = linked(songs, [
            [1, 5],
            [2, 6]
        ]) // d is "n1", e is "n2"
        // One a page carries.
        const carried = vi.fn().mockReturnValueOnce("n1").mockReturnValueOnce("n2").mockReturnValue("n3")
        expect(planPageLink(slides, 3, 4, [], carried)).toEqual({ edits: { 4: { sectionPageId: "n3" }, 3: { sectionPageTarget: "n3" } } })
        expect(carried).toHaveBeenCalledTimes(3)
        // One a broken link refers to: it must not wake up and land on the new page.
        const gone = applied(slides, { edits: { 6: { sectionPageId: null } } }) // e lost its identity: b → missing
        const dangling = vi.fn().mockReturnValueOnce("n2").mockReturnValue("n9")
        const plan = planPageLink(gone, 3, 4, [], dangling)
        expect(plan).toEqual({ edits: { 4: { sectionPageId: "n9" }, 3: { sectionPageTarget: "n9" } } })
        expect(pageLinks(applied(gone, plan))).toEqual([
            { from: 1, to: 5 },
            { from: 2, to: null, error: "missing" },
            { from: 3, to: 4 }
        ])
        // The identity of the source itself, which would send the link back to its own page.
        const own = linked(songs, [
            [1, 5],
            [5, 6]
        ]) // d is "n1" and continues to e
        const back = vi.fn().mockReturnValueOnce("n1").mockReturnValue("n9")
        expect(planPageLink(own, 5, 3, [], back)).toEqual({ edits: { 3: { sectionPageId: "n9" }, 5: { sectionPageTarget: "n9" } } })
        // Nothing that is not text.
        const empty = vi.fn().mockReturnValueOnce("").mockReturnValueOnce(undefined).mockReturnValue("n3")
        expect(planPageLink(slides, 3, 4, [], empty as () => string)).toEqual({ edits: { 4: { sectionPageId: "n3" }, 3: { sectionPageTarget: "n3" } } })
        // Nothing free after eight tries: no link is made that could be read two ways.
        const stuck = vi.fn(() => "n1")
        expect(planPageLink(slides, 3, 4, [], stuck)).toEqual({ edits: {}, error: "ambiguous" })
        expect(stuck).toHaveBeenCalledTimes(8)
        // No generator when one is needed.
        expect(planPageLink(slides, 3, 4, [], undefined as unknown as () => string)).toEqual(invalid)
    })

    it("change nothing but the two ends, and never the layout", () => {
        const slides = linked(
            songs,
            [
                [1, 5],
                [2, 6]
            ],
            { 1: { sectionLabel: "=verse", sectionSources: { 0: "p" }, color: "blue" }, 5: { sectionLabel: "verse", sectionAnchor: "p", disabled: true } }
        )
        const copy = JSON.parse(JSON.stringify(slides))
        const requests: [number, number | null, number[]][] = [
            [1, 4, []],
            [3, 6, []],
            [1, null, []],
            [1, 5, []],
            [1, 1, []],
            [1, 5, [5]],
            [2, 9, []]
        ]
        const plans = requests.map(([from, to, pages]) => planPageLink(slides, from, to, pages, makeId))
        expect(plans.map((plan) => plan.error)).toEqual([undefined, undefined, undefined, undefined, "invalid", "locked", "invalid"])
        // Only the two ends of a request are edited, and only with their page keys.
        for (const [plan, [from, to]] of plans.map((plan, i): [PageLinkPlan, (typeof requests)[number]] => [plan, requests[i]])) {
            for (const [at, edit] of Object.entries(plan.edits)) {
                expect([from, to]).toContain(Number(at))
                expect(Object.keys(edit).every((key) => key === "sectionPageId" || key === "sectionPageTarget")).toBe(true)
            }
        }
        expect(plans[0]).toEqual({ edits: { 4: { sectionPageId: "n" }, 1: { sectionPageTarget: "n" } } })
        expect(plans[1]).toEqual({ edits: { 3: { sectionPageTarget: "n2" } } }) // e keeps the identity b already lands on
        expect(plans[2]).toEqual({ edits: { 1: { sectionPageTarget: null } } })
        expect(plans[3]).toEqual({ edits: {} })
        expect(pageLinks(slides)).toEqual([
            { from: 1, to: 5 },
            { from: 2, to: 6 }
        ])
        expect(slides).toEqual(copy)
        // The edits are new objects: applying one never writes into the layout it was planned from.
        const next = applied(slides, plans[0])
        expect(slides).toEqual(copy)
        expect(next[4]).toEqual({ id: "U", sectionPageId: "n" })
        expect(next[1]).toEqual({ ...copy[1], sectionPageTarget: "n" })
    })
})

describe("repairs of a destination that copies share", () => {
    // A copy of the page right after it, carrying everything the page carries, its identity included.
    const copiedAfter = (slides: SlideData[], at: number) => [...slides.slice(0, at + 1), { ...slides[at] }, ...slides.slice(at + 1)]
    const counter = () => {
        let count = 0
        return () => "r" + ++count
    }
    // No link but the one made changes where it lands: a whole one keeps its page, and a broken one
    // never comes alive on a page nobody picked.
    function othersKeep(before: SlideData[], after: SlideData[], from: number) {
        const others = (slides: SlideData[]) =>
            pageLinks(slides)
                .filter((link) => link.from !== from)
                .map((link) => [link.from, link.to])
        expect(others(after)).toEqual(others(before))
    }
    // a and b continue to d, T and x to each other. d carries labels and an anchor, as a real page does.
    const repairable = () =>
        linked(
            [
                ["T", "a", "b"],
                ["U", "d"],
                ["V", "x", "y"]
            ],
            [
                [1, 4],
                [2, 4],
                [6, 0],
                [0, 6]
            ],
            { 4: { sectionLabel: "=chorus", sectionAnchor: "p" } }
        )
    const doubled = () => copiedAfter(repairable(), 4) // d is 4, its copy 5, x is 7: a and b are broken
    const broken = (error: string) => [
        { from: 0, to: 7 },
        { from: 1, to: null, error },
        { from: 2, to: null, error },
        { from: 7, to: 0 }
    ]
    // The same with b still broken, a made whole where it was put.
    const whole = (to: number) => broken("missing").map((link) => (link.from === 1 ? { from: 1, to } : link))
    // Three sources a, b and c, and three copies of their destination: d is 5, its copies 6 and 7, x is 9.
    const triple = () =>
        copiedAfter(
            copiedAfter(
                linked(
                    [
                        ["T", "a", "b", "c"],
                        ["U", "d"],
                        ["V", "x", "y"]
                    ],
                    [
                        [1, 5],
                        [2, 5],
                        [3, 5],
                        [7, 0],
                        [0, 7]
                    ]
                ),
                5
            ),
            6
        )

    it("keep the other broken link broken, whichever copy is picked", () => {
        const slides = doubled()
        expect(pageLinks(slides)).toEqual(broken("ambiguous"))
        // d picked: the copy keeps the old identity, which is retired there. b stays broken until it is repaired itself.
        const first = planPageLink(slides, 1, 4, [], () => "fresh")
        expect(first).toEqual({ edits: { 4: { sectionPageId: "fresh" }, 5: { sectionPageId: null }, 1: { sectionPageTarget: "fresh" } } })
        const next = applied(slides, first)
        expect(pageLinks(next)).toEqual(whole(4))
        othersKeep(slides, next, 1)
        // Only the identity left the copy: its labels and the rest stay as they were.
        expect(next[5]).toEqual({ ...slides[5], sectionPageId: undefined })
        // The copy picked instead: the same, the other way round.
        const second = planPageLink(slides, 1, 5, [], () => "fresh")
        expect(second).toEqual({ edits: { 5: { sectionPageId: "fresh" }, 4: { sectionPageId: null }, 1: { sectionPageTarget: "fresh" } } })
        expect(pageLinks(applied(slides, second))).toEqual(whole(5))
    })

    it("keep every one of several broken links broken", () => {
        // a, b and c continue to d, which is copied once: d is 5, its copy 6, x is 8.
        const slides = copiedAfter(
            linked(
                [
                    ["T", "a", "b", "c"],
                    ["U", "d"],
                    ["V", "x", "y"]
                ],
                [
                    [1, 5],
                    [2, 5],
                    [3, 5],
                    [7, 0],
                    [0, 7]
                ]
            ),
            5
        )
        const plan = planPageLink(slides, 1, 5, [], () => "fresh")
        expect(plan).toEqual({ edits: { 5: { sectionPageId: "fresh" }, 6: { sectionPageId: null }, 1: { sectionPageTarget: "fresh" } } })
        const next = applied(slides, plan)
        expect(pageLinks(next)).toEqual([
            { from: 0, to: 8 },
            { from: 1, to: 5 },
            { from: 2, to: null, error: "missing" },
            { from: 3, to: null, error: "missing" },
            { from: 8, to: 0 }
        ])
        othersKeep(slides, next, 1)
    })

    it("refuse while the copy that keeps the identity is locked", () => {
        const never = vi.fn(() => "fresh")
        expect(planPageLink(doubled(), 1, 4, [5], never)).toEqual({ edits: {}, error: "ambiguous" })
        expect(never).not.toHaveBeenCalled()
        // A page picked that is locked is named first, as ever.
        expect(planPageLink(doubled(), 1, 4, [4], never)).toEqual(locked)
        // A locked copy no other link refers to is not in the way: it is left alone.
        const alone = copiedAfter(
            linked(
                [
                    ["T", "a", "b"],
                    ["U", "d"],
                    ["V", "x", "y"]
                ],
                [
                    [1, 4],
                    [6, 0],
                    [0, 6]
                ]
            ),
            4
        ) // only a continues to d
        expect(planPageLink(alone, 1, 4, [5], () => "fresh")).toEqual({ edits: { 4: { sectionPageId: "fresh" }, 1: { sectionPageTarget: "fresh" } } })
    })

    it("retire the identity on the source when the source is the other copy", () => {
        const slides = doubled()
        // The copy itself continues to d: it loses the identity in the same edit as the link it gets.
        const plan = planPageLink(slides, 5, 4, [], () => "fresh")
        expect(plan).toEqual({ edits: { 4: { sectionPageId: "fresh" }, 5: { sectionPageTarget: "fresh", sectionPageId: null } } })
        const next = applied(slides, plan)
        expect(pageLinks(next)).toEqual([
            { from: 0, to: 7 },
            { from: 1, to: null, error: "missing" },
            { from: 2, to: null, error: "missing" },
            { from: 5, to: 4 },
            { from: 7, to: 0 }
        ])
        othersKeep(slides, next, 5)
        // With a third copy two keep the identity: a and b stay ambiguous, and nothing is retired.
        const three = copiedAfter(slides, 5)
        const kept = applied(
            three,
            planPageLink(three, 5, 4, [], () => "fresh")
        )
        expect(pageLinks(kept).filter((link) => link.error)).toEqual([
            { from: 1, to: null, error: "ambiguous" },
            { from: 2, to: null, error: "ambiguous" }
        ])
    })

    it("repair three copies one by one, each where it is put", () => {
        const made = counter()
        // a → d. Two copies keep the identity: b and c stay ambiguous, nothing is retired.
        let slides = triple()
        let plan = planPageLink(slides, 1, 5, [], made)
        expect(plan).toEqual({ edits: { 5: { sectionPageId: "r1" }, 1: { sectionPageTarget: "r1" } } })
        let next = applied(slides, plan)
        expect(pageLinks(next)).toEqual([
            { from: 0, to: 9 },
            { from: 1, to: 5 },
            { from: 2, to: null, error: "ambiguous" },
            { from: 3, to: null, error: "ambiguous" },
            { from: 9, to: 0 }
        ])
        othersKeep(slides, next, 1)
        // b → the second copy. One copy keeps the identity and c still refers to it: retired there, so c stays broken.
        slides = next
        plan = planPageLink(slides, 2, 6, [], made)
        expect(plan).toEqual({ edits: { 6: { sectionPageId: "r2" }, 7: { sectionPageId: null }, 2: { sectionPageTarget: "r2" } } })
        next = applied(slides, plan)
        expect(pageLinks(next)).toEqual([
            { from: 0, to: 9 },
            { from: 1, to: 5 },
            { from: 2, to: 6 },
            { from: 3, to: null, error: "missing" },
            { from: 9, to: 0 }
        ])
        othersKeep(slides, next, 2)
        // c → the third copy, which has no identity left: it gets a new one. Every link is whole, where it was put.
        slides = next
        plan = planPageLink(slides, 3, 7, [], made)
        expect(plan).toEqual({ edits: { 7: { sectionPageId: "r3" }, 3: { sectionPageTarget: "r3" } } })
        next = applied(slides, plan)
        expect(pageLinks(next)).toEqual([
            { from: 0, to: 9 },
            { from: 1, to: 5 },
            { from: 2, to: 6 },
            { from: 3, to: 7 },
            { from: 9, to: 0 }
        ])
        othersKeep(slides, next, 3)
    })

    it("let later links land where they are put, and wake nothing", () => {
        const never = vi.fn(() => {
            throw new Error("the identity is there")
        })
        const next = applied(
            doubled(),
            planPageLink(doubled(), 1, 4, [], () => "fresh")
        ) // a → d, the copy retired
        // A link from a page with no part in it to the page that was repaired.
        expect(planPageLink(next, 8, 4, [], never)).toEqual({ edits: { 8: { sectionPageTarget: "fresh" } } })
        // The same to the copy that lost its identity: it gets a new one, and b stays broken.
        const toCopy = planPageLink(next, 8, 5, [], () => "n9")
        expect(toCopy).toEqual({ edits: { 5: { sectionPageId: "n9" }, 8: { sectionPageTarget: "n9" } } })
        const later = applied(next, toCopy)
        expect(pageLinks(later)).toEqual([
            { from: 0, to: 7 },
            { from: 1, to: 4 },
            { from: 2, to: null, error: "missing" },
            { from: 7, to: 0 },
            { from: 8, to: 5 }
        ])
        othersKeep(next, later, 8)
        // b is made whole only by picking its page: the copy, which has an identity again.
        const explicit = applied(later, planPageLink(later, 2, 5, [], never))
        expect(pageLinks(explicit).filter((link) => link.error)).toEqual([])
        expect(pageLinks(explicit).find((link) => link.from === 2)).toEqual({ from: 2, to: 5 })
        othersKeep(later, explicit, 2)
        // or the page a landed on, whose identity is used again.
        expect(planPageLink(next, 2, 4, [], never)).toEqual({ edits: { 2: { sectionPageTarget: "fresh" } } })
    })

    it("never let a plan move or wake a link it does not make", () => {
        let count = 0
        const made = () => "s" + ++count
        // Every request between any two pages, a page's own included as a clear.
        const steps = (slides: SlideData[]) => slides.flatMap((_, from) => slides.map((_, page) => ({ from, to: page === from ? null : page })))
        // Each one on the copied layout, and each one again after every one that went through.
        const start = triple()
        let kept = 0
        for (const first of steps(start)) {
            const one = planPageLink(start, first.from, first.to, [], made)
            if (one.error) continue
            const once = applied(start, one)
            othersKeep(start, once, first.from)
            kept++
            for (const second of steps(once)) {
                const two = planPageLink(once, second.from, second.to, [], made)
                if (two.error) continue
                othersKeep(once, applied(once, two), second.from)
                kept++
            }
        }
        expect(kept).toBe(121 + 121 * 121) // eleven pages: every pair went through, twice over
    })
})

describe("labels at a destination", () => {
    it("name the labels of the page from its outermost level down to the innermost", () => {
        expect(pageLinkLabels({ id: "a", sectionLabel: "=verse", sectionLabel_1: "custom:Bridge", sectionLabel_2: "chorus" })).toEqual(["chorus", "custom:Bridge", "verse"])
        expect(pageLinkLabels({ id: "a", sectionLabel: "verse" })).toEqual(["verse"])
        // Only what this page carries, however far apart.
        expect(pageLinkLabels({ id: "a", sectionLabel_3: "x", sectionLabel_1: "y" })).toEqual(["x", "y"])
        expect(pageLinkLabels({ id: "a", sectionLabel_10: "tenth", sectionLabel_9: "ninth", sectionLabel: "inner" })).toEqual(["tenth", "ninth", "inner"])
    })

    it("read them as the renderer does, and nothing else", () => {
        const other = { sectionAnchor: "p", sectionSources: { 0: "p" }, sectionPageId: "x", sectionPageTarget: "y", sectionStyles: { a: { color: "#000000", pattern: "dash" } } }
        const odd = { id: "a", ...other, sectionLabel: "in", sectionLabel_0: "not a level", sectionLabel_x: "no", sectionLabel_1a: "no", "sectionLabel_-1": "no", sectionLabel_: "no", sectionLabel_9007199254740992: "too large" }
        expect(pageLinkLabels(odd as unknown as SlideData)).toEqual(["in"])
        // Empty, only the mark of a join, or not text.
        expect(pageLinkLabels({ id: "a", sectionLabel: "", sectionLabel_1: "=", sectionLabel_2: 5 as unknown as string, sectionLabel_3: null as unknown as string })).toEqual([])
    })

    it("have none for a page without labels", () => {
        expect(pageLinkLabels({ id: "a" })).toEqual([])
        expect(pageLinkLabels(undefined as unknown as SlideData)).toEqual([])
        expect(pageLinkLabels(null as unknown as SlideData)).toEqual([])
    })

    it("are read at the exact page a link lands on, not at its source", () => {
        const slides = linked(songs, [[1, 5]], { 1: { sectionLabel: "verse", sectionLabel_1: "Part A" }, 5: { sectionLabel: "=chorus", sectionLabel_1: "custom:Part B" }, 6: { sectionLabel: "bridge" } })
        const [link] = pageLinks(slides)
        expect(link).toEqual({ from: 1, to: 5 })
        expect(pageLinkLabels(slides[link.to!])).toEqual(["custom:Part B", "chorus"])
        expect(pageLinkLabels(slides[link.from])).toEqual(["Part A", "verse"])
        // A page of the same song next to it keeps its own.
        expect(pageLinkLabels(slides[6])).toEqual(["bridge"])
    })
})
