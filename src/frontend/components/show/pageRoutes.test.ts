import { describe, expect, it, vi } from "vitest"
import type { Show, SlideData } from "../../../types/Show"
import { flattenLayout } from "./pageLinkEditor"
import { legacyRouteId, planRoute, routeTags, routesOf, type Route, type RoutePlan } from "./pageRoutes"

// A layout as the show pane flattens it: each song is its title followed by its pages,
// which carry the id of their title. Slide IDs may repeat between songs. Whatever a test
// stores on a page is stored as it is, damaged or not.
function layout(songs: string[][], extra: Record<number, object> = {}): SlideData[] {
    const slides: SlideData[] = []
    for (const [title, ...pages] of songs) {
        slides.push({ id: title })
        for (const id of pages) slides.push({ id, parent: title })
    }
    return slides.map((slide, i) => ({ ...slide, ...extra[i] }))
}

const ids = (slides: SlideData[]) => slides.map((slide) => slide?.id)

// What history writes of a plan (handleShowLayout): the section keys only, and null takes the key away.
function applied(slides: SlideData[], { edits }: RoutePlan): SlideData[] {
    return slides.map((slide, i) => {
        const next: SlideData & Record<string, unknown> = { ...slide }
        for (const [key, value] of Object.entries(edits[i] || {})) {
            if (!/^section(Label(_[0-9]+)?|Anchor|Sources|Styles|PageId|PageTarget|Routes)$/.test(key)) continue
            if (value === null) delete next[key]
            else next[key] = value
        }
        return next
    })
}

// A rule as a draft names it: where it lands, and what else is asked of it. The id and the
// page of a draft are ignored: the rule is the one editId names, on the page `from` names.
const draft = (to: number, extra: Partial<Route> = {}): Route => ({ id: "ignored", from: -1, to, when: null, next: null, sourceLevels: null, targetLevels: null, repeat: null, ...extra })
// What a route reads back as.
const route = (id: string, from: number, to: number | null, extra: Partial<Route> = {}): Route => ({ id, from, to, when: null, next: null, sourceLevels: null, targetLevels: null, repeat: null, ...extra })
// Identities "n1", "n2", ... in the order they are made: a rule's own id first, then the page it lands on, then the one its repeat returns to.
const counter = () => {
    let count = 0
    return vi.fn(() => "n" + ++count)
}
// Plan on a layout with identities made afresh each time.
const planned = (slides: SlideData[], from: number, editId: string | null, rule: Route | null, locked: number[] = []) => planRoute(slides, from, editId, rule, locked, counter())
const refused = (error: string) => ({ edits: {}, error })
const invalid = refused("invalid")
const locked = refused("locked")
const conflict = refused("conflict")
const stale = refused("stale")

// What a route of a page comes to, read through the routes: the slide the landing page carries, or why it is broken.
function landing(slides: SlideData[], from: number) {
    const found = routesOf(slides).find((one) => one.from === from)
    return found?.to === null || found?.to === undefined ? found?.error : ids(slides)[found.to]
}
// [id, page it lands on, why broken] of every route, or of those leaving from one page.
const read = (slides: SlideData[], from?: number) =>
    routesOf(slides)
        .filter((one) => from === undefined || one.from === from)
        .map((one) => [one.id, one.to, one.error])

// Two songs: a title with three pages, then a title with two.
const songs = [
    ["T", "a", "b", "c"],
    ["U", "d", "e"]
]
const d = { 5: { sectionPageId: "D" } }
const e = { 6: { sectionPageId: "E" } }

describe("page routes", () => {
    it("list every route of a layout in page order, the legacy link of a page first, whole or broken", () => {
        expect(routesOf(layout(songs))).toEqual([])
        const slides = layout(songs, {
            1: { sectionLabel_1: "custom:第一遍", sectionPageTarget: "x", sectionRoutes: [{ id: "r1", to: "y", when: "custom:第一遍" }] },
            2: {
                sectionLabel: "chorus",
                sectionRoutes: [
                    { id: "r2", to: "z" },
                    { id: "r3", to: "y", when: "chorus" }
                ]
            },
            3: { sectionPageId: "y" },
            4: { sectionPageId: "x" },
            5: { sectionPageId: "q", sectionRoutes: [{ id: "r4", to: "x", repeat: { start: "q", total: 2, levels: [0] } }] }
        }) // a → U by its link and → c on the first pass; b → nowhere and → c; d repeats itself twice, then → U
        expect(routesOf(slides)).toEqual([route(legacyRouteId, 1, 4, { legacy: true }), route("r1", 1, 3, { when: "custom:第一遍" }), route("r2", 2, null, { error: "missing" }), route("r3", 2, 3, { when: "chorus" }), route("r4", 5, 4, { repeat: { start: 5, total: 2, levels: [0] } })])
        // A layout that is not a layout has none.
        expect(routesOf(undefined as unknown as SlideData[])).toEqual([])
    })

    it("name the tags of a page from its outermost level down to the innermost, as they are stored", () => {
        expect(routeTags({ id: "a", sectionLabel: "=verse", sectionLabel_1: "custom:Bridge", sectionLabel_2: "chorus" })).toEqual([
            { level: 2, label: "chorus" },
            { level: 1, label: "custom:Bridge" },
            { level: 0, label: "verse" }
        ])
        expect(routeTags({ id: "a", sectionLabel: "verse" })).toEqual([{ level: 0, label: "verse" }])
        // Only what this page carries, however far apart.
        expect(routeTags({ id: "a", sectionLabel_3: "x", sectionLabel_1: "y" })).toEqual([
            { level: 3, label: "x" },
            { level: 1, label: "y" }
        ])
        // Read as the renderer does, and nothing else.
        const odd = { id: "a", sectionAnchor: "p", sectionPageId: "x", sectionLabel: "in", sectionLabel_0: "not a level", sectionLabel_x: "no", sectionLabel_1a: "no", sectionLabel_9007199254740992: "too large" }
        expect(routeTags(odd as unknown as SlideData)).toEqual([{ level: 0, label: "in" }])
        // Empty, only the mark of a join, or not text.
        expect(routeTags({ id: "a", sectionLabel: "", sectionLabel_1: "=", sectionLabel_2: 5 as unknown as string })).toEqual([])
        expect(routeTags({ id: "a" })).toEqual([])
        expect(routeTags(undefined as unknown as SlideData)).toEqual([])
    })

    it("follow the page, not its position, through inserts, reorders and deletions, and back across songs", () => {
        // a → d, then d back to a: a cycle across the two songs
        let slides = applied(layout(songs), planned(layout(songs), 1, null, draft(5)))
        slides = applied(slides, planned(slides, 5, null, draft(1)))
        expect(routesOf(slides)).toEqual([route("n1", 1, 5), route("n3", 5, 1)])
        expect([landing(slides, 1), landing(slides, 5)]).toEqual(["d", "a"])
        // a song before them
        const inserted = [...layout([["N", "x", "y"]]), ...slides]
        expect([landing(inserted, 4), landing(inserted, 8)]).toEqual(["d", "a"])
        // a page inside the first song
        const inner = [...slides.slice(0, 2), { id: "new", parent: "T" }, ...slides.slice(2)]
        expect([landing(inner, 1), landing(inner, 6)]).toEqual(["d", "a"])
        // the second song first
        const reordered = [...slides.slice(4), ...slides.slice(0, 4)]
        expect([landing(reordered, 4), landing(reordered, 1)]).toEqual(["d", "a"])
        // pages that are not an end removed
        const pruned = slides.filter((_, i) => i !== 0 && i !== 3 && i !== 4)
        expect([landing(pruned, 0), landing(pruned, 2)]).toEqual(["d", "a"])
    })

    it("take one page off by its first pass and by its second: 9 → 4, then 9 → 10", () => {
        // A song of ten pages, the ninth lying in both passes, the second around the first.
        const ten = [["T", ...Array.from({ length: 10 }, (_, i) => "p" + (i + 1))]]
        const both = { 9: { sectionLabel_2: "custom:第二遍", sectionLabel_1: "custom:第一遍", sectionLabel: "custom:副歌" } }
        const made = counter()
        // the first pass goes back to page 4, the second goes on to page 10
        let slides = applied(layout(ten, both), planRoute(layout(ten, both), 9, null, draft(4, { when: "custom:第一遍" }), [], made))
        slides = applied(slides, planRoute(slides, 9, null, draft(10, { when: "custom:第二遍" }), [], made))
        expect(slides[9].sectionRoutes).toEqual([
            { id: "n1", to: "n2", when: "custom:第一遍" },
            { id: "n3", to: "n4", when: "custom:第二遍" }
        ])
        const ways = routesOf(slides)
        expect(ways).toEqual([route("n1", 9, 4, { when: "custom:第一遍" }), route("n3", 9, 10, { when: "custom:第二遍" })])
        // Each pass has the one way off the page, and there is none without a pass.
        const by = (pass: string | null) => ways.filter((one) => one.from === 9 && one.when === pass).map((one) => one.to)
        expect([by("custom:第一遍"), by("custom:第二遍"), by(null)]).toEqual([[4], [10], []])
        // A second rule for a pass that is taken is refused, and so is one for a pass the page does not carry.
        expect(planned(slides, 9, null, draft(3, { when: "custom:第一遍" }))).toEqual(conflict)
        expect(planned(slides, 9, null, draft(3, { when: "custom:第三遍" }))).toEqual(invalid)
        // The same page, the first pass sung three times round pages 4–9 before it leaves to page 10.
        const repeated = applied(layout(ten, both), planned(layout(ten, both), 9, null, draft(10, { when: "custom:第一遍", repeat: { start: 4, total: 3, levels: null } })))
        expect(repeated[9].sectionRoutes).toEqual([{ id: "n1", to: "n2", when: "custom:第一遍", repeat: { start: "n3", total: 3 } }])
        expect(routesOf(repeated)).toEqual([route("n1", 9, 10, { when: "custom:第一遍", repeat: { start: 4, total: 3, levels: null } })])
    })

    it("break a destination that is gone, doubled or the page itself, a repeat that no longer fits, and a condition the page lost", () => {
        // a repeats from itself three times, on the first pass, then leaves to d; b repeats from itself twice and leaves to d.
        const base = layout(songs, {
            1: { sectionLabel_1: "custom:第一遍", sectionPageId: "A", sectionRoutes: [{ id: "r", to: "D", when: "custom:第一遍", repeat: { start: "A", total: 3 } }] },
            2: { sectionPageId: "B", sectionRoutes: [{ id: "s", to: "D", repeat: { start: "B", total: 2 } }] },
            ...d
        })
        expect(routesOf(base)).toEqual([route("r", 1, 5, { when: "custom:第一遍", repeat: { start: 1, total: 3, levels: null } }), route("s", 2, 5, { repeat: { start: 2, total: 2, levels: null } })])
        // the destination: gone, not text, or there twice. Never the page that took its place, nor one of the copies.
        expect(read(applied(base, { edits: { 5: { sectionPageId: null } } }))).toEqual([
            ["r", null, "missing"],
            ["s", null, "missing"]
        ])
        expect(read(applied(base, { edits: { 5: { sectionPageId: "" } } }))).toEqual([
            ["r", null, "missing"],
            ["s", null, "missing"]
        ])
        const doubled = [...base.slice(0, 6), { ...base[5] }, ...base.slice(6)]
        expect(read(doubled)).toEqual([
            ["r", null, "ambiguous"],
            ["s", null, "ambiguous"]
        ])
        // Whole again on the copy that remains, once the other is gone.
        expect(read(doubled.filter((_, i) => i !== 5))).toEqual([
            ["r", 5, undefined],
            ["s", 5, undefined]
        ])
        expect(read(applied(base, { edits: { 2: { sectionRoutes: [{ id: "s", to: "B" }] } } }))).toEqual([
            ["r", 5, undefined],
            ["s", null, "self"]
        ])
        // the page a repeat returns to: gone, after its page, or of another song
        expect(read(applied(base, { edits: { 1: { sectionPageId: null } } }))).toEqual([
            ["r", null, "repeat"],
            ["s", 5, undefined]
        ])
        expect(read(applied(base, { edits: { 1: { sectionRoutes: [{ id: "r", to: "D", repeat: { start: "B", total: 2 } }] } } }))).toEqual([
            ["r", null, "repeat"],
            ["s", 5, undefined]
        ]) // b comes after a
        expect(
            read(
                applied(base, {
                    edits: { 3: { sectionRoutes: [{ id: "t", to: "D", repeat: { start: "A", total: 2 } }] }, 5: { sectionRoutes: [{ id: "u", to: "A", repeat: { start: "A", total: 2 } }] } }
                })
            )
        ).toEqual([
            ["r", 5, undefined],
            ["s", 5, undefined],
            ["t", 5, undefined],
            ["u", null, "repeat"]
        ]) // c comes back to a whole; d may not come back to a, which lies in another song
        // the exit among the repeated pages
        expect(read(applied(base, { edits: { 3: { sectionRoutes: [{ id: "t", to: "B", repeat: { start: "A", total: 2 } }] } } }))).toEqual([
            ["r", 5, undefined],
            ["s", 5, undefined],
            ["t", null, "repeat"]
        ])
        // the condition: a label the page no longer carries
        expect(read(applied(base, { edits: { 1: { sectionLabel_1: null } } }))).toEqual([
            ["r", null, "condition"],
            ["s", 5, undefined]
        ])
    })

    it("let a page without labels continue by a default rule, and be conditional on none", () => {
        expect(planned(layout(songs), 1, null, draft(5))).toEqual({ edits: { 5: { sectionPageId: "n2" }, 1: { sectionRoutes: [{ id: "n1", to: "n2" }] } } })
        // The stage is never read off the page it lands on: a label there is no pass of the page it leaves.
        const labelled = layout(songs, { 1: { sectionLabel: "verse" }, 5: { sectionLabel: "chorus", sectionLabel_1: "custom:第一遍" } })
        for (const when of ["chorus", "custom:第一遍", "verse ", "", 5]) expect(planned(labelled, 1, null, draft(5, { when: when as string }))).toEqual(invalid)
        expect(planned(labelled, 1, null, draft(5, { when: "verse" }))).toEqual({ edits: { 5: { sectionPageId: "n2" }, 1: { sectionRoutes: [{ id: "n1", to: "n2", when: "verse" }] } } })
        // A join of the level is a tag of the page, read without its mark.
        expect(routeTags({ id: "a", sectionLabel: "=chorus" })).toEqual([{ level: 0, label: "chorus" }])
        expect(planned(layout(songs, { 1: { sectionLabel: "=chorus" } }), 1, null, draft(5, { when: "chorus" })).error).toBeUndefined()
    })
})

describe("page route plans", () => {
    it("refuse malformed requests without edits", () => {
        const slides = layout(songs)
        const never = vi.fn(() => {
            throw new Error("nothing is made of a request that is refused")
        })
        for (const bad of [undefined, null, {}, "x"]) expect(planRoute(bad as unknown as SlideData[], 0, null, draft(1), [], never)).toEqual(invalid)
        expect(planRoute(slides, 1, null, draft(2), undefined as unknown as number[], never)).toEqual(invalid)
        for (const from of [-1, 1.5, NaN, 7, Infinity, "1"]) expect(planRoute(slides, from as number, null, draft(2), [], never)).toEqual(invalid)
        for (const to of [-1, 2.5, NaN, 7, Infinity, "2", undefined, null]) expect(planRoute(slides, 1, null, draft(to as number), [], never)).toEqual(invalid) // only a page
        expect(planRoute(slides, 1, null, draft(1), [], never)).toEqual(invalid) // no page continues to itself
        expect(planRoute(slides, 1, null, null, [], never)).toEqual(invalid) // a rule is needed to add one
        expect(planRoute(slides, 1, null, "x" as unknown as Route, [], never)).toEqual(invalid) // and a draft is a rule
        expect(planRoute(slides, 1, null, draft(5, { sourceLevels: [-1] }), [], never)).toEqual(invalid)
        expect(planRoute(slides, 1, null, draft(5, { targetLevels: [1.5] }), [], never)).toEqual(invalid)
        expect(planRoute(slides, 1, null, draft(5, { repeat: { start: 1, total: 2, levels: [0.5] } }), [], never)).toEqual(invalid)
        expect(planRoute(slides, 1, null, draft(5, { next: 5 as unknown as string }), [], never)).toEqual(invalid)
        // An id is text, and it names a rule of the page: no rule, one of another page, or one gone is stale.
        expect(planRoute(slides, 1, 5 as unknown as string, null, [], never)).toEqual(invalid)
        expect(planRoute(slides, 1, "nope", null, [], never)).toEqual(stale)
        expect(planRoute(slides, 1, "nope", draft(2), [], never)).toEqual(stale)
        const once = applied(slides, planned(slides, 1, null, draft(5)))
        expect(planRoute(once, 2, "n1", null, [], never)).toEqual(stale)
        expect(planRoute(once, 1, "n2", null, [], never)).toEqual(stale) // the identity of a page is not the id of a rule
        // pages that are not there
        const holed = [...layout(songs), undefined as unknown as SlideData, null as unknown as SlideData]
        for (const at of [7, 8]) {
            expect(planRoute(holed, at, null, draft(1), [], never)).toEqual(invalid)
            expect(planRoute(holed, 1, null, draft(at), [], never)).toEqual(invalid)
        }
        expect(planRoute(holed, 6, null, draft(2), [], counter()).error).toBeUndefined() // the last page is a page
        expect(never).not.toHaveBeenCalled()
    })

    it("reject a locked end, whichever is asked of it, and write nothing", () => {
        const made = counter()
        // a → d by a rule; d carries an identity of its own
        const slides = applied(layout(songs), planRoute(layout(songs), 1, null, draft(5), [], made)) // the rule "n1", d "n2"
        expect(planRoute(slides, 1, null, draft(6), [1], made)).toEqual(locked) // the source
        expect(planRoute(slides, 1, "n1", draft(6), [1], made)).toEqual(locked) // changing its rule
        expect(planRoute(slides, 1, "n1", null, [1], made)).toEqual(locked) // and removing it
        expect(planRoute(slides, 2, null, draft(5), [5], made)).toEqual(locked) // the destination, though it has an identity already
        expect(planRoute(slides, 2, null, draft(6), [6], made)).toEqual(locked) // the destination that would be given one
        // the page a repeat returns to is an end too
        const repeat = { start: 1, total: 2, levels: null }
        expect(planRoute(slides, 3, null, draft(6, { repeat }), [1], made)).toEqual(locked)
        expect(planRoute(slides, 3, null, draft(6, { repeat }), [3], made)).toEqual(locked)
        // malformed comes first
        expect(planRoute(slides, 1, null, draft(1), [1], made)).toEqual(invalid)
        // pages that are not touched do not matter
        expect(planRoute(slides, 2, null, draft(6), [0, 3, 4], made)).toEqual({ edits: { 6: { sectionPageId: "n4" }, 2: { sectionRoutes: [{ id: "n3", to: "n4" }] } } })
        // A broken rule is removed though the page it names is locked: that page is not touched.
        const gone = applied(slides, { edits: { 5: { sectionPageId: null } } })
        expect(read(gone)).toEqual([["n1", null, "missing"]])
        expect(planRoute(gone, 1, "n1", null, [5], made)).toEqual({ edits: { 1: { sectionRoutes: null } } })
    })

    it("refuse a repeat that could not be sung, and make no rule of it", () => {
        const slides = layout(songs) // c is page 3: it may repeat from a, from b or from itself
        const repeats = (to: number, start: number, total: number) => planned(slides, 3, null, draft(to, { repeat: { start, total, levels: null } }))
        // the count: a whole number of two or more, the first pass counted among them
        for (const total of [0, 1, -1, 1.5, 2.5, NaN, Infinity, "3", null, undefined]) expect(repeats(5, 1, total as number)).toEqual(invalid)
        expect(repeats(5, 1, 2)).toEqual({ edits: { 5: { sectionPageId: "n2" }, 1: { sectionPageId: "n3" }, 3: { sectionRoutes: [{ id: "n1", to: "n2", repeat: { start: "n3", total: 2 } }] } } })
        expect(repeats(5, 1, Number.MAX_SAFE_INTEGER).error).toBeUndefined()
        // the page it returns to: an earlier one, or the page itself, of the same song
        for (const start of [4, 5, -1, 7, 1.5, NaN, null, "1", undefined]) expect(repeats(5, start as number, 2)).toEqual(invalid)
        // the exit lies outside the repeated pages
        expect(repeats(2, 1, 2)).toEqual(invalid) // among them
        expect(repeats(1, 1, 2)).toEqual(invalid) // the page it returns to
        expect(repeats(1, 2, 2)).toEqual({ edits: { 1: { sectionPageId: "n2" }, 2: { sectionPageId: "n3" }, 3: { sectionRoutes: [{ id: "n1", to: "n2", repeat: { start: "n3", total: 2 } }] } } }) // before them
        // a single page repeats from itself
        expect(planned(slides, 2, null, draft(5, { repeat: { start: 2, total: 2, levels: null } }))).toEqual({ edits: { 5: { sectionPageId: "n2" }, 2: { sectionPageId: "n3", sectionRoutes: [{ id: "n1", to: "n2", repeat: { start: "n3", total: 2 } }] } } })
    })

    it("let the repeats of one song overlap, and reuse the identities they share", () => {
        // c repeats from a three times and leaves to d; b repeats from a twice and leaves to e: pages 1–2 lie in both
        let slides = applied(layout(songs), planned(layout(songs), 3, null, draft(5, { repeat: { start: 1, total: 3, levels: null } })))
        expect(slides[3].sectionRoutes).toEqual([{ id: "n1", to: "n2", repeat: { start: "n3", total: 3 } }]) // the rule, d, a
        slides = applied(slides, planned(slides, 2, null, draft(6, { repeat: { start: 1, total: 2, levels: [1] } })))
        // a is named by the identity it already carries; the rule and e are made anew
        expect(slides[2].sectionRoutes).toEqual([{ id: "n4", to: "n5", repeat: { start: "n3", total: 2, levels: [1] } }])
        expect(routesOf(slides)).toEqual([route("n4", 2, 6, { repeat: { start: 1, total: 2, levels: [1] } }), route("n1", 3, 5, { repeat: { start: 1, total: 3, levels: null } })])
    })

    it("never write an identity that is in use, whichever kind refers to it", () => {
        // A page carries one, a legacy link refers to one that is gone, and a rule keeps one
        // as its own, as its destination and as the page its repeat returns to.
        const slides = layout(songs, {
            1: { sectionPageId: "carried" },
            2: { sectionPageTarget: "dangling" },
            3: { sectionRoutes: [{ id: "rule", to: "gone", repeat: { start: "looped", total: 2 } }] }
        })
        const made = vi.fn().mockReturnValueOnce("carried").mockReturnValueOnce("dangling").mockReturnValueOnce("rule").mockReturnValueOnce("gone").mockReturnValueOnce("looped").mockReturnValueOnce("legacy").mockReturnValueOnce("free").mockReturnValue("page")
        expect(planRoute(slides, 0, null, draft(4), [], made)).toEqual({ edits: { 4: { sectionPageId: "page" }, 0: { sectionRoutes: [{ id: "free", to: "page" }] } } })
        expect(made).toHaveBeenCalledTimes(8)
        // Nothing free after eight tries: no rule is made that could be read two ways.
        const stuck = vi.fn(() => "carried")
        expect(planRoute(slides, 0, null, draft(4), [], stuck)).toEqual(refused("ambiguous"))
        expect(stuck).toHaveBeenCalledTimes(8)
        // Nothing that is not text.
        const odd = vi.fn().mockReturnValueOnce("").mockReturnValueOnce(undefined).mockReturnValueOnce("carried").mockReturnValueOnce("fresh").mockReturnValue("page")
        expect(planRoute(slides, 0, null, draft(4), [], odd as () => string)).toEqual({ edits: { 4: { sectionPageId: "page" }, 0: { sectionRoutes: [{ id: "fresh", to: "page" }] } } })
        expect(odd).toHaveBeenCalledTimes(5)
        // No generator when one is needed.
        expect(planRoute(slides, 0, null, draft(4), [], undefined as unknown as () => string)).toEqual(invalid)
        // and none when none is: a rule with an id of its own is changed, to a page that carries an identity.
        const kept = layout(songs, { 1: { sectionLabel: "verse", sectionRoutes: [{ id: "r", to: "E" }] }, ...e })
        const never = vi.fn(() => {
            throw new Error("no identity is needed")
        })
        expect(planRoute(kept, 1, "r", draft(6), [], never)).toEqual({ edits: {} }) // said again as it is kept
        expect(planRoute(kept, 1, "r", draft(6, { when: "verse" }), [], never)).toEqual({ edits: { 1: { sectionRoutes: [{ id: "r", to: "E", when: "verse" }] } } })
        expect(never).not.toHaveBeenCalled()
    })

    it("write a rule as it is kept, and read it back as it was meant: added, changed and removed beside the others", () => {
        const base = layout(songs, { 1: { sectionLabel_2: "custom:第二遍", sectionLabel_1: "custom:第一遍", sectionLabel: "verse" }, 5: { sectionLabel: "chorus" } })
        // a on its first pass → d, showing its inner name alone
        let slides = applied(base, planned(base, 1, null, draft(5, { when: "custom:第一遍", sourceLevels: [2, 0, 0] })))
        expect(slides[1].sectionRoutes).toEqual([{ id: "n1", to: "n2", when: "custom:第一遍", sourceLevels: [0, 2] }]) // each level once, from the innermost out
        expect(routesOf(slides)).toEqual([route("n1", 1, 5, { when: "custom:第一遍", sourceLevels: [0, 2] })])
        // the second pass → e, and the first pass of the song is entered on the jump
        slides = applied(slides, planned(slides, 1, null, draft(6, { when: "custom:第二遍", next: "custom:第一遍" })))
        const both = [route("n1", 1, 5, { when: "custom:第一遍", sourceLevels: [0, 2] }), route("n3", 1, 6, { when: "custom:第二遍", next: "custom:第一遍" })]
        expect(routesOf(slides)).toEqual(both)
        // Changed: the first pass lands on U instead, under the id it keeps. The draft's own id and page are ignored.
        const change = { ...draft(4, { when: "custom:第一遍" }), id: "other", from: 3 }
        expect(planned(slides, 1, "n1", change)).toEqual({
            edits: {
                4: { sectionPageId: "n5" },
                1: {
                    sectionRoutes: [
                        { id: "n1", to: "n5", when: "custom:第一遍" },
                        { id: "n3", to: "n4", when: "custom:第二遍", next: "custom:第一遍" }
                    ]
                }
            }
        })
        slides = applied(slides, planned(slides, 1, "n1", change))
        expect(read(slides, 1)).toEqual([
            ["n1", 4, undefined],
            ["n3", 6, undefined]
        ])
        // Said again as it is kept: nothing is written. Into the tag another rule of the page answers for: a conflict.
        expect(planned(slides, 1, "n3", draft(6, { when: "custom:第二遍", next: "custom:第一遍" }))).toEqual({ edits: {} })
        expect(planned(slides, 1, "n3", draft(6, { when: "custom:第一遍" }))).toEqual(conflict)
        // Removed: the others stay as they are kept, and the last one takes the key away. The identities stay where they are.
        expect(planned(slides, 1, "n1", null)).toEqual({ edits: { 1: { sectionRoutes: [{ id: "n3", to: "n4", when: "custom:第二遍", next: "custom:第一遍" }] } } })
        slides = applied(slides, planned(slides, 1, "n1", null))
        expect(routesOf(slides)).toEqual([both[1]])
        expect(planned(slides, 1, "n3", null)).toEqual({ edits: { 1: { sectionRoutes: null } } })
        slides = applied(slides, planned(slides, 1, "n3", null))
        expect(slides[1].sectionRoutes).toBeUndefined()
        expect(routesOf(slides)).toEqual([])
        expect([slides[4].sectionPageId, slides[5].sectionPageId, slides[6].sectionPageId]).toEqual(["n5", "n2", "n4"])
    })

    it("count a legacy link as the default route until the link itself is edited", () => {
        // a → d by the page link helper's way: nothing of it is written until it is edited
        const legacy = layout(songs, { 1: { sectionLabel_2: "custom:第二遍", sectionLabel_1: "custom:第一遍", sectionPageTarget: "D" }, 5: { sectionLabel: "chorus", sectionPageId: "D" } })
        expect(routesOf(legacy)).toEqual([route(legacyRouteId, 1, 5, { legacy: true })])
        // A rule for a pass is added beside it, and the link is left as it is.
        const first = planned(legacy, 1, null, draft(6, { when: "custom:第一遍" }))
        expect(first).toEqual({ edits: { 6: { sectionPageId: "n2" }, 1: { sectionRoutes: [{ id: "n1", to: "n2", when: "custom:第一遍" }] } } })
        const beside = applied(legacy, first)
        expect(beside[1].sectionPageTarget).toBe("D")
        expect(routesOf(beside)).toEqual([route(legacyRouteId, 1, 5, { legacy: true }), route("n1", 1, 6, { when: "custom:第一遍" })])
        // No default rule beside it: the page would have two for no pass.
        expect(planned(beside, 1, null, draft(6))).toEqual(conflict)
        // Edited itself, under the id the legacy route is listed by: the link becomes a rule
        // for the second pass, lands where it did, shows that pass alone of the page, and the link goes.
        const second = planned(beside, 1, legacyRouteId, draft(5, { when: "custom:第二遍", next: "custom:第一遍", sourceLevels: [2], targetLevels: [0] }))
        expect(second).toEqual({
            edits: {
                1: {
                    sectionRoutes: [
                        { id: "n1", to: "n2", when: "custom:第一遍" },
                        { id: "n3", to: "D", when: "custom:第二遍", next: "custom:第一遍", sourceLevels: [2], targetLevels: [0] }
                    ],
                    sectionPageTarget: null
                }
            }
        })
        const converted = applied(beside, second)
        expect(converted[1].sectionPageTarget).toBeUndefined()
        expect(routesOf(converted)).toEqual([route("n1", 1, 6, { when: "custom:第一遍" }), route("n3", 1, 5, { when: "custom:第二遍", next: "custom:第一遍", sourceLevels: [2], targetLevels: [0] })])
        // With the link gone, a default rule may be added.
        expect(applied(converted, planned(converted, 1, null, draft(4)))[1].sectionRoutes).toHaveLength(3)
        // Removed: the link goes, the other rule stays, and the identity stays where another route may land.
        expect(planned(beside, 1, legacyRouteId, null)).toEqual({ edits: { 1: { sectionPageTarget: null } } })
        const cleared = applied(beside, planned(beside, 1, legacyRouteId, null))
        expect(cleared[1].sectionPageTarget).toBeUndefined()
        expect(cleared[5].sectionPageId).toBe("D")
        expect(routesOf(cleared)).toEqual([route("n1", 1, 6, { when: "custom:第一遍" })])
        // The id of the legacy route names no stored rule.
        expect(planned(cleared, 1, legacyRouteId, null)).toEqual(stale)
    })

    it("change nothing but the ends of a rule, and never the layout it was planned on", () => {
        const slides = layout(songs, {
            1: { sectionLabel: "=verse", sectionSources: { 0: "p" }, color: "blue", sectionRoutes: [{ id: "r", to: "D" }] },
            5: { sectionLabel: "chorus", sectionPageId: "D", sectionAnchor: "p", disabled: true }
        })
        const copy = JSON.parse(JSON.stringify(slides))
        const repeat = { start: 1, total: 2, levels: null }
        const requests: [number, string | null, Route | null, number[]][] = [
            [2, null, draft(4), []],
            [3, null, draft(6, { repeat }), []],
            [1, "r", null, []],
            [1, "r", draft(5), []],
            [1, "r", draft(1), []],
            [1, "r", draft(5), [5]],
            [2, null, draft(6, { repeat }), [1]],
            [2, null, draft(9), []]
        ]
        const plans = requests.map(([from, editId, rule, locked]) => planned(slides, from, editId, rule, locked))
        expect(plans.map((plan) => plan.error)).toEqual([undefined, undefined, undefined, undefined, "invalid", "locked", "locked", "invalid"])
        // Only the section keys of a route are edited: never a label, a join, an anchor, or anything else a page keeps.
        for (const plan of plans) for (const edit of Object.values(plan.edits)) expect(Object.keys(edit).every((key) => key === "sectionPageId" || key === "sectionPageTarget" || key === "sectionRoutes")).toBe(true)
        expect(plans[0]).toEqual({ edits: { 4: { sectionPageId: "n2" }, 2: { sectionRoutes: [{ id: "n1", to: "n2" }] } } })
        expect(plans[1]).toEqual({ edits: { 6: { sectionPageId: "n2" }, 1: { sectionPageId: "n3" }, 3: { sectionRoutes: [{ id: "n1", to: "n2", repeat: { start: "n3", total: 2 } }] } } })
        expect(plans[2]).toEqual({ edits: { 1: { sectionRoutes: null } } })
        expect(plans[3]).toEqual({ edits: {} }) // said again as it is kept
        expect(routesOf(slides)).toEqual([route("r", 1, 5)])
        expect(slides).toEqual(copy)
        // The edits are new objects: applying one never writes into the layout it was planned from.
        const next = applied(slides, plans[0])
        expect(slides).toEqual(copy)
        expect(next[4]).toEqual({ ...copy[4], sectionPageId: "n2" })
    })

    it("land the edits of a flat layout on the entries that keep its pages, children included", () => {
        // A show as it is stored: two songs, each a title whose children are its pages.
        const show = {
            layouts: {
                main: {
                    slides: [
                        { id: "t1", children: { a1: { sectionLabel_1: "custom:第一遍" }, a2: {}, a3: {} } },
                        { id: "t2", children: { b1: {}, b2: {} } }
                    ]
                }
            },
            slides: { t1: { children: ["a1", "a2", "a3"] }, a1: {}, a2: {}, a3: {}, t2: { children: ["b1", "b2"] }, b1: {}, b2: {} }
        } as unknown as Show
        const pages = flattenLayout(show.layouts.main.slides, show.slides)
        const plan = planned(pages, 1, null, draft(5, { when: "custom:第一遍" }))
        expect(plan).toEqual({ edits: { 5: { sectionPageId: "n2" }, 1: { sectionRoutes: [{ id: "n1", to: "n2", when: "custom:第一遍" }] } } })
        // What history does with them: an index for each entry that has a slide, then one for
        // every child of its slide in the order of the show; the keys go onto what is kept for it.
        let index = -1
        for (const entry of show.layouts.main.slides) {
            index++
            for (const [key, value] of Object.entries(plan.edits[index] || {})) {
                if (value === null) delete (entry as unknown as Record<string, unknown>)[key]
                else (entry as unknown as Record<string, unknown>)[key] = value
            }
            for (const child of show.slides[entry.id].children || []) {
                index++
                const kept = ((entry.children ||= {})[child] ||= {}) as unknown as Record<string, unknown>
                for (const [key, value] of Object.entries(plan.edits[index] || {})) {
                    if (value === null) delete kept[key]
                    else kept[key] = value
                }
            }
        }
        expect(show.layouts.main.slides[0].children!.a1.sectionRoutes).toEqual([{ id: "n1", to: "n2", when: "custom:第一遍" }])
        expect(show.layouts.main.slides[1].children!.b1.sectionPageId).toBe("n2")
        expect(show.layouts.main.slides[0].sectionRoutes).toBeUndefined()
        expect(routesOf(flattenLayout(show.layouts.main.slides, show.slides))).toEqual([route("n1", 1, 5, { when: "custom:第一遍" })])
    })
})

describe("repairs of a destination that copies share", () => {
    // A copy of the page right after it, carrying everything the page carries, its identity included.
    const copiedAfter = (slides: SlideData[], at: number) => [...slides.slice(0, at + 1), { ...slides[at] }, ...slides.slice(at + 1)]
    // No way but the one made changes where it lands: a whole one keeps its page, and a broken
    // one never comes alive on a page nobody picked.
    function othersKeep(before: SlideData[], after: SlideData[], from: number) {
        const others = (slides: SlideData[]) =>
            routesOf(slides)
                .filter((one) => one.from !== from)
                .map((one) => [one.id, one.when, one.to])
        expect(others(after)).toEqual(others(before))
    }
    // Three songs. a → d by a legacy link; b repeats from a and leaves to d; d carries labels
    // and an anchor, as a real page does. y has no part in it.
    const base = () =>
        layout(
            [
                ["T", "a", "b"],
                ["U", "d"],
                ["V", "x", "y"]
            ],
            {
                1: { sectionPageId: "A", sectionPageTarget: "D" },
                2: { sectionRoutes: [{ id: "r", to: "D", repeat: { start: "A", total: 2 } }] },
                4: { sectionLabel: "=chorus", sectionPageId: "D", sectionAnchor: "p" }
            }
        )
    // d is 4, its copy 5, V 6, x 7, y 8: both ways to d are broken.
    const doubled = () => copiedAfter(base(), 4)
    const broken = (error: string) => [
        ["legacy", null, error],
        ["r", null, error]
    ]

    it("keep the legacy link and the rule broken, whichever copy is picked", () => {
        const slides = doubled()
        expect(read(slides)).toEqual(broken("ambiguous"))
        // d picked: the copy keeps the old identity, which is retired there, for the legacy
        // link still refers to it. The rule of b is repaired only by picking its page itself.
        const first = planned(slides, 8, null, draft(4))
        expect(first).toEqual({ edits: { 4: { sectionPageId: "n2" }, 5: { sectionPageId: null }, 8: { sectionRoutes: [{ id: "n1", to: "n2" }] } } })
        const next = applied(slides, first)
        expect(read(next)).toEqual([...broken("missing"), ["n1", 4, undefined]])
        othersKeep(slides, next, 8)
        // Only the identity left the copy: its labels, its anchor and the rest stay as they were.
        expect(next[5]).toEqual({ ...slides[5], sectionPageId: undefined })
        // The copy picked instead: the same, the other way round.
        const second = planned(slides, 8, null, draft(5))
        expect(second).toEqual({ edits: { 5: { sectionPageId: "n2" }, 4: { sectionPageId: null }, 8: { sectionRoutes: [{ id: "n1", to: "n2" }] } } })
        expect(read(applied(slides, second))).toEqual([...broken("missing"), ["n1", 5, undefined]])
    })

    it("count the page a repeat returns to as a reference, as a destination", () => {
        // b repeats from a and leaves to x. a is copied: the repeat of b is broken.
        const whole = layout(
            [
                ["T", "a", "b"],
                ["U", "d"],
                ["V", "x", "y"]
            ],
            { 1: { sectionPageId: "A" }, 2: { sectionRoutes: [{ id: "r", to: "X", repeat: { start: "A", total: 2 } }] }, 6: { sectionPageId: "X" } }
        )
        const slides = copiedAfter(whole, 1) // a 1, its copy 2, b 3, U 4, d 5, V 6, x 7, y 8
        expect(read(slides)).toEqual([["r", null, "repeat"]])
        // y → the first a: the copy loses the identity, so the repeat of b does not come alive on it.
        const plan = planned(slides, 8, null, draft(1))
        expect(plan).toEqual({ edits: { 1: { sectionPageId: "n2" }, 2: { sectionPageId: null }, 8: { sectionRoutes: [{ id: "n1", to: "n2" }] } } })
        expect(read(applied(slides, plan))).toEqual([
            ["r", null, "repeat"],
            ["n1", 1, undefined]
        ])
    })

    it("refuse while the copy that would keep the identity is locked, and write nothing", () => {
        const slides = doubled()
        // A copy that may not be edited is in the way: nothing is written, not for the page picked either.
        expect(planned(slides, 8, null, draft(4), [5])).toEqual(locked)
        // A page picked that is locked is named first, as ever.
        expect(planned(slides, 8, null, draft(4), [4])).toEqual(locked)
        // A locked copy no other route refers to is not in the way: it is left alone.
        const alone = copiedAfter(
            layout(
                [
                    ["T", "a", "b"],
                    ["U", "d"],
                    ["V", "x", "y"]
                ],
                { 4: { sectionPageId: "D" } }
            ),
            4
        ) // nothing continues to d
        expect(planned(alone, 8, null, draft(4), [5])).toEqual({ edits: { 4: { sectionPageId: "n2" }, 8: { sectionRoutes: [{ id: "n1", to: "n2" }] } } })
    })

    it("retire nothing while two copies keep the identity, and wake nothing later", () => {
        // three of d: 4, 5 and 6; V 7, x 8, y 9
        let slides = copiedAfter(doubled(), 5)
        // y → d. Two copies keep the identity: the others stay ambiguous, and nothing is retired.
        const first = planned(slides, 9, null, draft(4))
        expect(first).toEqual({ edits: { 4: { sectionPageId: "n2" }, 9: { sectionRoutes: [{ id: "n1", to: "n2" }] } } })
        slides = applied(slides, first)
        expect(read(slides)).toEqual([...broken("ambiguous"), ["n1", 4, undefined]])
        // The rule of y changed to the second copy: one copy keeps the identity now, and the
        // legacy link still refers to it: retired there. The others stay broken.
        const second = planned(slides, 9, "n1", draft(5))
        expect(second).toEqual({ edits: { 5: { sectionPageId: "n3" }, 6: { sectionPageId: null }, 9: { sectionRoutes: [{ id: "n1", to: "n3" }] } } })
        slides = applied(slides, second)
        expect(read(slides)).toEqual([...broken("missing"), ["n1", 5, undefined]])
    })

    it("retire the identity on the source when the source is the other copy", () => {
        const slides = doubled()
        // The copy itself continues to d: it loses the identity in the same edit as the rule it gets.
        const plan = planned(slides, 5, null, draft(4))
        expect(plan).toEqual({ edits: { 4: { sectionPageId: "n2" }, 5: { sectionRoutes: [{ id: "n1", to: "n2" }], sectionPageId: null } } })
        expect(read(applied(slides, plan))).toEqual([...broken("missing"), ["n1", 4, undefined]])
    })
})

describe("damaged rules", () => {
    // a branches by its passes: the rules are kept on the page that carries both.
    const branches = (rules: unknown[]) => layout(songs, { 1: { sectionLabel_1: "custom:第一遍", sectionLabel_2: "custom:第二遍", sectionRoutes: rules }, ...d, ...e })

    it("break a repeat whose count is not a whole number of two or more, wherever it returns to", () => {
        // c repeats from a, three times, then leaves to d.
        const repeated = (repeat: unknown) => layout(songs, { 1: { sectionPageId: "A" }, 3: { sectionRoutes: [{ id: "r", to: "D", repeat }] }, ...d })
        expect(routesOf(repeated({ start: "A", total: 3 }))).toEqual([route("r", 3, 5, { repeat: { start: 1, total: 3, levels: null } })])
        // A count that is no count is no repeat to go by: the rule is broken, not sung once and left.
        const off = route("r", 3, null, { repeat: { start: 1, total: 0, levels: null }, error: "repeat" })
        for (const total of [1, 0, -1, 1.5, 2.5, NaN, Infinity, "3", null, undefined]) expect(routesOf(repeated({ start: "A", total }))).toEqual([off])
        // and a repeat that is no repeat at all
        const none = route("r", 3, null, { repeat: { start: null, total: 0, levels: null }, error: "repeat" })
        for (const bad of [2, "", [], true]) expect(routesOf(repeated(bad))).toEqual([none])
        expect(routesOf(repeated(null))).toEqual([route("r", 3, 5)])
        // The planner refuses what the reader would break.
        for (const total of [1, 0, 1.5, "3", null]) expect(planned(layout(songs), 3, null, draft(5, { repeat: { start: 1, total: total as number, levels: null } }))).toEqual(invalid)
    })

    it("break a rule that enters a tag no page of the layout carries", () => {
        const enters = (next: unknown, extra: Record<number, object> = {}) => layout(songs, { 1: { sectionRoutes: [{ id: "r", to: "D", next }] }, ...d, ...extra })
        // A tag of the page it lands on, or of any other page: the editor offers the tags of the whole layout.
        const landed = { 5: { sectionPageId: "D", sectionLabel: "custom:第二遍" } }
        for (const extra of [landed, { 6: { sectionLabel: "custom:第二遍" } }]) expect(routesOf(enters("custom:第二遍", extra))).toEqual([route("r", 1, 5, { next: "custom:第二遍" })])
        // A tag nothing carries, the mark of a join, or not text: a pass nothing can be in is not entered.
        const joined = { 5: { sectionPageId: "D", sectionLabel: "=chorus" } }
        for (const bad of ["custom:第三遍", "=chorus", 7, {}]) expect(routesOf(enters(bad, joined))).toEqual([route("r", 1, null, { next: String(bad), error: "condition" })])
        // Whole until the tag is gone, wherever it was carried.
        expect(read(applied(enters("custom:第二遍", { 6: { sectionLabel: "custom:第二遍" } }), { edits: { 6: { sectionLabel: null } } }))).toEqual([["r", null, "condition"]])
        // The planner refuses what the reader would break, and what it writes reads back whole.
        const plain = layout(songs)
        for (const next of ["custom:第三遍", "=chorus", "chorus "]) expect(planned(plain, 1, null, draft(5, { next }))).toEqual(invalid)
        const tagged = layout(songs, { 6: { sectionLabel: "=chorus" } })
        const plan = planned(tagged, 1, null, draft(5, { next: "chorus" }))
        expect(plan).toEqual({ edits: { 5: { sectionPageId: "n2" }, 1: { sectionRoutes: [{ id: "n1", to: "n2", next: "chorus" }] } } })
        expect(routesOf(applied(tagged, plan))).toEqual([route("n1", 1, 5, { next: "chorus" })])
    })

    it("break every route that answers for one tag, the legacy link included, and none is taken for another", () => {
        // Two default rules: the first is broken as the second is, for neither is the one way off the page.
        const defaults = layout(songs, {
            1: {
                sectionRoutes: [
                    { id: "r", to: "D" },
                    { id: "s", to: "E" }
                ]
            },
            ...d,
            ...e
        })
        const both = (error: string) => [route("r", 1, null, { error }), route("s", 1, null, { error })]
        expect(routesOf(defaults)).toEqual(both("conflict"))
        // two for one pass
        expect(
            routesOf(
                branches([
                    { id: "r", to: "D", when: "custom:第一遍" },
                    { id: "s", to: "E", when: "custom:第一遍" }
                ])
            )
        ).toEqual([route("r", 1, null, { when: "custom:第一遍", error: "conflict" }), route("s", 1, null, { when: "custom:第一遍", error: "conflict" })])
        // the legacy link and a default rule: the link is broken as the rule is
        expect(routesOf(layout(songs, { 1: { sectionPageTarget: "D", sectionRoutes: [{ id: "s", to: "E" }] }, ...d, ...e }))).toEqual([route(legacyRouteId, 1, null, { legacy: true, error: "conflict" }), route("s", 1, null, { error: "conflict" })])
        // three
        expect(
            read(
                branches([
                    { id: "r", to: "D" },
                    { id: "s", to: "E" },
                    { id: "t", to: "D" }
                ])
            )
        ).toEqual([
            ["r", null, "conflict"],
            ["s", null, "conflict"],
            ["t", null, "conflict"]
        ])
        // Every other route stays as it is: the other passes of the page, and other pages.
        expect(
            routesOf(
                layout(songs, {
                    1: {
                        sectionLabel_1: "custom:第一遍",
                        sectionLabel_2: "custom:第二遍",
                        sectionRoutes: [
                            { id: "r", to: "D", when: "custom:第一遍" },
                            { id: "s", to: "E", when: "custom:第一遍" },
                            { id: "t", to: "D", when: "custom:第二遍" }
                        ]
                    },
                    2: { sectionRoutes: [{ id: "u", to: "D" }] },
                    3: { sectionRoutes: [{ id: "v", to: "D", when: "custom:第一遍" }] }, // a label c does not carry
                    ...d,
                    ...e
                })
            )
        ).toEqual([route("r", 1, null, { when: "custom:第一遍", error: "conflict" }), route("s", 1, null, { when: "custom:第一遍", error: "conflict" }), route("t", 1, 5, { when: "custom:第二遍" }), route("u", 2, 5), route("v", 3, null, { when: "custom:第一遍", error: "condition" })])
        // Repaired on its own: one of them removed, and the other is a way again.
        const removed = planned(defaults, 1, "s", null)
        expect(removed).toEqual({ edits: { 1: { sectionRoutes: [{ id: "r", to: "D" }] } } })
        expect(routesOf(applied(defaults, removed))).toEqual([route("r", 1, 5)])
        // or the legacy link converted to a pass: the rule stays the default.
        const linked = layout(songs, { 1: { sectionLabel_1: "custom:第一遍", sectionPageTarget: "D", sectionRoutes: [{ id: "s", to: "E" }] }, ...d, ...e })
        const converted = applied(linked, planned(linked, 1, legacyRouteId, draft(5, { when: "custom:第一遍" })))
        expect(routesOf(converted)).toEqual([route("s", 1, 6), route("n1", 1, 5, { when: "custom:第一遍" })])
        // Never by a plan that adds to the tag.
        expect(planned(defaults, 1, null, draft(6))).toEqual(conflict)
        expect(planned(defaults, 1, "s", draft(5))).toEqual(conflict)
    })

    it("list the rules of one page that share an id under handles of their own, each broken and each to be removed or made anew", () => {
        const shared = branches([
            { id: "r", to: "D", when: "custom:第一遍" },
            { id: "r", to: "E", when: "custom:第二遍" }
        ])
        // A lap counted for the one would be the other's: neither is gone by, and the list
        // that shows them has a key of its own for each.
        const found = routesOf(shared)
        expect(found.map((one) => one.id)).toEqual(["#0", "#1"])
        expect(found.map((one) => [one.to, one.error])).toEqual([
            [null, "ambiguous"],
            [null, "ambiguous"]
        ])
        // The id they share names neither.
        expect(planned(shared, 1, "r", null)).toEqual(stale)
        expect(planned(shared, 1, "r", draft(6, { when: "custom:第二遍" }))).toEqual(stale)
        // Removed on its own, by the handle of its place: the other is whole again.
        const removed = planned(shared, 1, "#0", null)
        expect(removed).toEqual({ edits: { 1: { sectionRoutes: [{ id: "r", to: "E", when: "custom:第二遍" }] } } })
        expect(routesOf(applied(shared, removed))).toEqual([route("r", 1, 6, { when: "custom:第二遍" })])
        // or made anew under an id of its own, landing where it did.
        const made = planned(shared, 1, "#1", draft(6, { when: "custom:第二遍" }))
        expect(made).toEqual({
            edits: {
                1: {
                    sectionRoutes: [
                        { id: "r", to: "D", when: "custom:第一遍" },
                        { id: "n1", to: "E", when: "custom:第二遍" }
                    ]
                }
            }
        })
        expect(routesOf(applied(shared, made))).toEqual([route("r", 1, 5, { when: "custom:第一遍" }), route("n1", 1, 6, { when: "custom:第二遍" })])
        // A rule that shares its id may not be changed into the tag the other answers for.
        expect(planned(shared, 1, "#1", draft(6, { when: "custom:第一遍" }))).toEqual(conflict)
        // Three under one id: three handles.
        expect(
            read(
                branches([
                    { id: "r", to: "D" },
                    { id: "r", to: "E" },
                    { id: "r", to: "D" }
                ])
            )
        ).toEqual([
            ["#0", null, "ambiguous"],
            ["#1", null, "ambiguous"],
            ["#2", null, "ambiguous"]
        ])
        // A rule of another page under the same id is whole, as a song copied in a layout is, and is reached by it there.
        const copied = layout(songs, {
            1: {
                sectionRoutes: [
                    { id: "r", to: "D" },
                    { id: "r", to: "E" }
                ]
            },
            2: { sectionRoutes: [{ id: "r", to: "D" }] },
            ...d,
            ...e
        })
        expect(read(copied)).toEqual([
            ["#0", null, "ambiguous"],
            ["#1", null, "ambiguous"],
            ["r", 5, undefined]
        ])
        expect(planned(copied, 2, "r", null)).toEqual({ edits: { 2: { sectionRoutes: null } } })
    })

    it("keep the id of the legacy route for the link, and give every other rule a place of its own", () => {
        // A rule stored under the id of the legacy route goes by its place, apart from the link beside it.
        const reserved = branches([{ id: "legacy", to: "E", when: "custom:第一遍" }])
        reserved[1].sectionPageTarget = "D"
        expect(routesOf(reserved)).toEqual([route(legacyRouteId, 1, 5, { legacy: true }), route("#0", 1, 6, { when: "custom:第一遍" })])
        // The link goes by the id of the legacy route, the rule by its place; made anew, it is kept under an id of its own.
        expect(planned(reserved, 1, legacyRouteId, null)).toEqual({ edits: { 1: { sectionPageTarget: null } } })
        expect(planned(reserved, 1, "#0", null)).toEqual({ edits: { 1: { sectionRoutes: null } } })
        expect(planned(reserved, 1, "#0", draft(6, { when: "custom:第一遍" }))).toEqual({ edits: { 1: { sectionRoutes: [{ id: "n1", to: "E", when: "custom:第一遍" }] } } })
        // A rule without an id, or with one that is not text, goes by its place and is whole.
        expect(read(branches([{ to: "D" }, { id: "", to: "E", when: "custom:第二遍" }]))).toEqual([
            ["#0", 5, undefined],
            ["#1", 6, undefined]
        ])
        // A place no other rule of the page is listed under, should a rule carry a handle of the same shape.
        expect(read(branches([{ to: "D" }, { id: "#0", to: "E", when: "custom:第二遍" }]))).toEqual([
            ["#0#", 5, undefined],
            ["#0", 6, undefined]
        ])
        // What is not a rule takes no place of its own, and a page with a link alone keeps the id of the legacy route.
        expect(read(branches([null, 5, "x", { to: "D" }]))).toEqual([["#3", 5, undefined]])
        expect(routesOf(layout(songs, { 1: { sectionRoutes: "none", sectionPageTarget: "D" }, ...d }))).toEqual([route(legacyRouteId, 1, 5, { legacy: true })])
    })

    it("never list two routes of one page under one id, whatever is kept", () => {
        const junk: unknown[] = [undefined, null, 1, "r", "", {}, { id: "r" }, { id: "r", to: "D" }, { id: "legacy" }, { id: "#2" }, { id: "#4" }, { to: "E" }]
        let checked = 0
        for (let mask = 0; mask < 1 << junk.length; mask++) {
            const slides = layout(songs, { 1: { sectionPageTarget: mask % 2 ? "D" : undefined, sectionRoutes: junk.filter((_, i) => mask & (1 << i)) }, ...d, ...e })
            const mine = routesOf(slides).filter((one) => one.from === 1)
            expect(new Set(mine.map((one) => one.id)).size).toBe(mine.length)
            checked++
        }
        expect(checked).toBe(4096)
    })
})
