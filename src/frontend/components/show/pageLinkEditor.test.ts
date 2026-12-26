import { beforeEach, describe, expect, it, vi } from "vitest"
import type { Show, Slide, SlideData } from "../../../types/Show"
import { planRoute, type Route } from "./pageRoutes"
import {
    askRemoveLinkRoute,
    backLinkPick,
    cancelLinkPick,
    chosenTags,
    confirmLinkRoute,
    convertLinkRoute,
    editLinkRoute,
    emptyLinkPick,
    firstPassOf,
    firstPassTag,
    flattenLayout,
    keepLinkGround,
    layoutTags,
    linkGround,
    linkLane,
    linkLockedPages,
    linkNotice,
    linkPage,
    linkPreview,
    linkStand,
    linkStep,
    newLinkRoute,
    nextTags,
    parseTotal,
    passOrder,
    pickLinkEnd,
    repeatEscapes,
    pickLinkSource,
    routeSpan,
    runPage,
    samePages,
    setLinkDraft,
    toggleLinkLevel,
    toggleLinkRepeat,
    whenTags,
    type LinkDraft,
    type LinkPick,
    type LinkPlan,
    type LinkStand,
    type LinkTag,
    type RoutePlanner,
    type RouteReader
} from "./pageLinkEditor"

// Pages 0–3 are one song, 4–7 another. Page 2 continues to 5 by a legacy link, page 6 to a
// page that is gone; page 1 branches, on the first pass to 5 and on the second to 4.
const rule = (id: string, from: number, to: number | null, extra: Partial<Route> = {}): Route => ({ id, from, to, when: null, next: null, sourceLevels: null, targetLevels: null, repeat: null, ...extra })
const routes: Route[] = [rule("l2", 2, 5, { legacy: true }), rule("l6", 6, null, { legacy: true, error: "missing" }), rule("r1a", 1, 5, { when: "custom:第一遍" }), rule("r1b", 1, 4, { when: "custom:第二遍" })]
const ground = "ground"
// Each song lies behind its title page: pages 0 and 4 have no parent, the others carry it.
const pages = Array.from({ length: 8 }, (_, i) => ({ id: "s" + i, ...([1, 2, 3].includes(i) ? { parent: "s0" } : [5, 6, 7].includes(i) ? { parent: "s4" } : {}) })) as SlideData[]
// The tags of each page as the route helper would read them; none until a test gives them.
let tags: LinkTag[][]
const reader: RouteReader = { routesOf: () => routes, tagsOf: (slide) => tags[pages.indexOf(slide)] ?? [] }
// A stand of these pages: the steps under test take the pages from the pick, not from a layout.
const stage: LinkStand = { layout: pages, locked: [], ground, routes, writable: true, reader }
// A show without the layout: nothing to stand on.
const nowhere: LinkStand = { ...stage, layout: [], locked: [], ground: null, routes: [], writable: false }
// A layout history does not write to.
const readonly: LinkStand = { ...stage, writable: false }

// A slide of the show, as the stand reads it: the children it lists and whether it is locked.
const slide = (children?: string[], locked = false): Slide => ({ group: null, color: null, notes: "", items: [], settings: {}, children, locked })

function planner(result: Partial<LinkPlan> = {}) {
    return vi.fn((_from: number, _editId: string | null, _draft: Route | null) => ({ edits: { 2: { sectionRoutes: [] } }, ...result }))
}
// A source chosen whose rules are listed.
function chosen(from: number): LinkPick {
    return { stage: "source", from, band: null, editId: null, draft: null, removing: null, ground }
}
// The last page of the first song chosen, a new rule open and waiting for its target: a repeat
// may come back to any page before it.
const opened = (): LinkPick => pickLinkSource(emptyLinkPick, 3, stage).pick
// A rule open and whole: from page 3 to 6.
const whole = (): LinkPick => pickLinkEnd(opened(), 6, stage).pick
const draftOf = (pick: LinkPick) => pick.draft as LinkDraft

beforeEach(() => {
    tags = pages.map(() => [])
})

describe("page route editor picks", () => {
    it("opens a new rule at once for a source without one, and asks for its target", () => {
        const result = pickLinkSource(emptyLinkPick, 0, stage)
        expect(result.pick).toEqual({ stage: "target", from: 0, band: null, editId: null, removing: null, ground, draft: { to: null, when: null, next: null, sourceLevels: null, targetLevels: null, repeat: null } })
        expect(linkStep(result.pick)).toBe("target")
        expect(result).not.toHaveProperty("save")
        expect(result).not.toHaveProperty("error")
    })

    it("lists the rules of a source that has some, a legacy or a broken one too, and replaces nothing", () => {
        expect(pickLinkSource(emptyLinkPick, 2, stage).pick).toEqual(chosen(2))
        expect(pickLinkSource(emptyLinkPick, 6, stage).pick).toEqual(chosen(6))
        expect(pickLinkSource(emptyLinkPick, 1, stage).pick).toEqual(chosen(1))
        expect(linkStep(chosen(2))).toBe("source")
    })

    it("takes a band as the level whose tag a new rule shows", () => {
        expect(draftOf(pickLinkSource(emptyLinkPick, 0, stage, 1).pick)).toMatchObject({ sourceLevels: [1] })
        // the band is kept for a rule added next to those the source has
        const picked = pickLinkSource(emptyLinkPick, 2, stage, 0).pick
        expect(picked.band).toBe(0)
        expect(draftOf(newLinkRoute(picked, stage).pick)).toMatchObject({ sourceLevels: [0] })
    })

    it("selects another page as the source instead, however it was chosen before", () => {
        expect(pickLinkSource(chosen(2), 0, stage).pick).toMatchObject({ stage: "target", from: 0 })
        expect(pickLinkSource(whole(), 2, stage).pick).toEqual(chosen(2))
    })

    it("refuses a locked page, and a page that is not on the layout, and keeps what was chosen", () => {
        const locked = { ...stage, locked: [3] }
        expect(pickLinkSource(opened(), 3, locked)).toMatchObject({ pick: opened(), error: "locked", pages: [3] })
        expect(pickLinkSource(opened(), -1, stage)).toMatchObject({ pick: opened(), error: "invalid" })
        expect(pickLinkSource(opened(), 1.5, stage)).toMatchObject({ pick: opened(), error: "invalid" })
        // a page the view still shows, but the layout has not
        expect(pickLinkSource(opened(), 8, stage)).toMatchObject({ pick: opened(), error: "invalid" })
    })
})

describe("page route editor steps", () => {
    it("sets where the rule lands and makes it whole, without planning or saving anything", () => {
        const result = pickLinkEnd(opened(), 6, stage)
        expect(draftOf(result.pick)).toMatchObject({ to: 6, targetLevels: null })
        expect(linkStep(result.pick)).toBe("confirm")
        expect(result).not.toHaveProperty("save")
        // the click after it lands elsewhere, for the rule is only a draft
        expect(draftOf(pickLinkEnd(result.pick, 7, stage).pick).to).toBe(7)
        // a band is the level whose tag the target shows
        expect(draftOf(pickLinkEnd(opened(), 6, stage, 1).pick).targetLevels).toEqual([1])
    })

    it("never lands a page on itself", () => {
        const result = pickLinkEnd(opened(), 3, stage)
        expect(result).toMatchObject({ pick: opened(), error: "invalid" })
        expect(result).not.toHaveProperty("save")
    })

    it("refuses a locked target and keeps the rule", () => {
        expect(pickLinkEnd(opened(), 5, { ...stage, locked: [5] })).toMatchObject({ pick: opened(), error: "locked", pages: [5] })
    })

    it("refuses a locked page as the start of a repeat the same way, for a band may be clicked where a page cannot", () => {
        const on = toggleLinkRepeat(opened())
        expect(pickLinkEnd(on, 1, { ...stage, locked: [1] }, 0)).toMatchObject({ pick: on, error: "locked", pages: [1] })
        expect(linkStep(on)).toBe("start")
    })

    it("ignores a click while a source is to be chosen, while rules are listed, or while a removal waits", () => {
        expect(pickLinkEnd(emptyLinkPick, 3, stage)).toEqual({ pick: emptyLinkPick, pages: [] })
        expect(pickLinkEnd(chosen(2), 3, stage)).toEqual({ pick: chosen(2), pages: [] })
        const asking = askRemoveLinkRoute(chosen(2), "l2", stage).pick
        expect(pickLinkEnd(asking, 3, stage)).toEqual({ pick: asking, pages: [] })
    })

    it("asks for the start of a repeat first, then for where it leaves to, and is whole only then", () => {
        const on = toggleLinkRepeat(opened())
        expect(on.stage).toBe("start")
        expect(linkStep(on)).toBe("start")
        const started = pickLinkEnd(on, 1, stage, 0).pick
        expect(draftOf(started).repeat).toEqual({ start: 1, total: 2, levels: [0] })
        expect(started.stage).toBe("target")
        expect(linkStep(started)).toBe("target")
        const result = pickLinkEnd(started, 6, stage)
        expect(draftOf(result.pick)).toMatchObject({ to: 6 })
        expect(linkStep(result.pick)).toBe("confirm")
        expect(result).not.toHaveProperty("save")
    })

    it("keeps the target a repeat had as where it leaves to", () => {
        const on = toggleLinkRepeat(whole())
        expect(on.stage).toBe("start")
        expect(draftOf(on)).toMatchObject({ to: 6, repeat: { start: null, total: 2 } })
        expect(linkStep(pickLinkEnd(on, 1, stage).pick)).toBe("confirm")
    })
})

describe("page route editor choices", () => {
    it("turns the repeat off, and the target stays", () => {
        const off = toggleLinkRepeat(toggleLinkRepeat(opened()))
        expect(draftOf(off).repeat).toBeNull()
        expect(off.stage).toBe("target")
    })

    it("keeps when, next and the count as chosen, and takes a count only whole and two at least", () => {
        const on = toggleLinkRepeat(opened())
        expect(draftOf(setLinkDraft(on, { when: "custom:第一遍", next: "custom:第二遍" }))).toMatchObject({ when: "custom:第一遍", next: "custom:第二遍" })
        const twelve = setLinkDraft(on, { total: 12 })
        expect(draftOf(twelve).repeat?.total).toBe(12)
        // the first pass is one of them: a blank, a one and a fraction are no choice, and nothing is made of them
        expect(setLinkDraft(twelve, { total: 1 })).toBe(twelve)
        expect(setLinkDraft(twelve, { total: 3.7 })).toBe(twelve)
        expect(setLinkDraft(twelve, { total: NaN })).toBe(twelve)
        expect(setLinkDraft(twelve, { total: Infinity })).toBe(twelve)
        // the other choices are kept while a count is not
        expect(draftOf(setLinkDraft(twelve, { total: 1, next: "custom:第二遍" }))).toMatchObject({ next: "custom:第二遍", repeat: { total: 12 } })
        // without a repeat there is no count to take
        expect(setLinkDraft(opened(), { total: 5 })).toEqual(opened())
        // back to the default and to keeping the state
        expect(draftOf(setLinkDraft(on, { when: null, next: null }))).toMatchObject({ when: null, next: null })
    })

    it("reads the count as typed: a whole number of two at least, however many, and nothing else", () => {
        expect(parseTotal("12")).toBe(12)
        expect(parseTotal(" 3 ")).toBe(3)
        expect(parseTotal("2")).toBe(2)
        // as many as the route helper keeps: no ceiling of the editor's own
        expect(parseTotal("99")).toBe(99)
        expect(parseTotal("100")).toBe(100)
        expect(parseTotal("1000")).toBe(1000)
        // a blank, a one, a fraction, a sign, a power and a text are nothing: none is turned into a count
        for (const text of ["", "  ", "1", "0", "3.7", "2.0", "-2", "1e2", "x", "１２"]) expect(parseTotal(text)).toBeNull()
        // more than a safe integer is not a count either
        expect(parseTotal("9007199254740992")).toBeNull()
    })

    it("names the pages inside a repeat that continue elsewhere by a rule that applies while it is sung", () => {
        // the repeat 2–4 covers pages 1 to 3 before its end: pages 1 and 2 leave from
        expect(repeatEscapes(routes, 3, 1)).toEqual([1, 2])
        // the page it comes back to counts, the end page does not, and a broken rule goes nowhere
        expect(repeatEscapes(routes, 7, 1)).toEqual([1, 2])
        expect(repeatEscapes(routes, 3, 3)).toEqual([])
        expect(repeatEscapes(routes, 3, null)).toEqual([])
        // the saved show: a legacy 4 → 9 beside a repeat 4–6 is warned about, whatever pass the repeat is sung in
        const saved = [rule("legacy3", 3, 8, { legacy: true }), rule("six", 5, 9)]
        expect(repeatEscapes(saved, 5, 3)).toEqual([3])
        expect(repeatEscapes(saved, 5, 3, "custom:第一遍")).toEqual([3])
        expect(saved.map((route) => route.to)).toEqual([8, 9])
        // a repeat only for the first pass, with 4 → 9 only for the second: never both at once
        const passes = [rule("second", 3, 8, { when: "custom:第二遍" }), rule("six", 5, 9, { when: "custom:第一遍" })]
        expect(repeatEscapes(passes, 5, 3, "custom:第一遍")).toEqual([])
        // a rule under the very pass the repeat is sung in is the one that applies, and a repeat for any pass may meet either
        expect(repeatEscapes(passes, 5, 3, "custom:第二遍")).toEqual([3])
        expect(repeatEscapes(passes, 5, 3)).toEqual([3])
        // a rule under another pass beside a default one: the default is what applies where the pass is not answered for
        const both = [rule("second", 3, 8, { when: "custom:第二遍" }), rule("any", 3, 7)]
        expect(repeatEscapes(both, 5, 3, "custom:第一遍")).toEqual([3])
        // a simple 4 → 5 goes where the repeat goes next anyway: nothing is warned about
        expect(repeatEscapes([...saved, rule("in", 4, 5)], 5, 3)).toEqual([3])
        expect(repeatEscapes([rule("in", 3, 4)], 5, 3)).toEqual([])
        // a rule of a page outside the repeated pages is not in the way
        expect(repeatEscapes([rule("after", 7, 2)], 5, 3)).toEqual([])
    })

    it("chooses the tags of each end by level, any number and none too, and one end alone", () => {
        tags[3] = [
            { level: 1, label: "custom:第一遍" },
            { level: 0, label: "chorus" }
        ]
        tags[6] = [{ level: 0, label: "verse" }]
        const pick = whole()
        // every level is every label, so the first press leaves the other one only
        expect(draftOf(toggleLinkLevel(pick, "source", 1, stage)).sourceLevels).toEqual([0])
        expect(draftOf(toggleLinkLevel(pick, "source", 0, stage)).sourceLevels).toEqual([1])
        const none = toggleLinkLevel(toggleLinkLevel(pick, "source", 0, stage), "source", 1, stage)
        expect(draftOf(none).sourceLevels).toEqual([])
        expect(draftOf(toggleLinkLevel(none, "source", 1, stage)).sourceLevels).toEqual([1])
        expect(draftOf(toggleLinkLevel(pick, "source", 0, stage)).targetLevels).toBeNull()
        expect(draftOf(toggleLinkLevel(pick, "target", 0, stage))).toMatchObject({ sourceLevels: null, targetLevels: [] })
        // the page of the other end is asked, not the source
        expect(draftOf(toggleLinkLevel(pick, "target", 1, stage)).targetLevels).toBeNull()
        expect(draftOf(toggleLinkLevel(pick, "source", 2, stage)).sourceLevels).toBeNull()
    })

    it("chooses the tags of the page a repeat comes back to, and of nothing while there is none", () => {
        tags[1] = [{ level: 0, label: "bridge" }]
        const on = toggleLinkRepeat(whole())
        expect(draftOf(toggleLinkLevel(on, "start", 0, stage)).repeat?.levels).toBeNull()
        const started = pickLinkEnd(on, 1, stage).pick
        expect(draftOf(toggleLinkLevel(started, "start", 0, stage)).repeat?.levels).toEqual([])
    })

    it("names the tags a rule shows: those of the chosen levels, in the order of the page", () => {
        const page = [
            { level: 2, label: "custom:第一遍" },
            { level: 1, label: "chorus" },
            { level: 0, label: "custom:副歌" }
        ]
        expect(chosenTags(null, page).map((tag) => tag.label)).toEqual(["custom:第一遍", "chorus", "custom:副歌"])
        expect(chosenTags([1, 0], page).map((tag) => tag.label)).toEqual(["chorus", "custom:副歌"])
        expect(chosenTags([], page)).toEqual([])
    })
})

describe("page route editor on the rules of a source", () => {
    it("opens a rule next to those the source has: under the first free pass where the default is taken, under the pass after the last one where only passes are", () => {
        const both = [
            { level: 2, label: "custom:第二遍" },
            { level: 1, label: "custom:第一遍" },
            { level: 0, label: "chorus" }
        ]
        tags[1] = both
        // both passes are taken by its rules, and the page carries no third one: the rule applies every time
        expect(draftOf(newLinkRoute(chosen(1), stage).pick)).toMatchObject({ when: null, to: null, sourceLevels: null, targetLevels: null, next: null })
        // the page carries a third pass: the rule opens under it
        tags[1] = [...both, { level: 3, label: "custom:第三遍" }]
        expect(draftOf(newLinkRoute(chosen(1), stage).pick)).toMatchObject({ when: "custom:第三遍", sourceLevels: [3] })
        // only the first pass is taken: the rule opens under the second, not as the default
        const firstOnly = { ...stage, routes: routes.filter((route) => route.id !== "r1b") }
        tags[1] = both
        expect(draftOf(newLinkRoute(chosen(1), firstOnly).pick).when).toBe("custom:第二遍")
        // and the rule shows that pass alone of the page's tags, so that a badge never says the second pass and shows the first
        expect(draftOf(newLinkRoute(chosen(1), firstOnly).pick)).toMatchObject({ when: "custom:第二遍", sourceLevels: [2] })
        // a band that was picked is what is shown instead, and what is made by hand afterwards is never touched
        expect(draftOf(newLinkRoute({ ...chosen(1), band: 0 }, firstOnly).pick)).toMatchObject({ when: "custom:第二遍", sourceLevels: [0] })
        expect(draftOf(toggleLinkLevel(newLinkRoute(chosen(1), firstOnly).pick, "source", 1, stage)).sourceLevels).toEqual([1, 2])
        expect(draftOf(newLinkRoute(chosen(1), firstOnly).pick).sourceLevels).toEqual([2])
        // the page names the second pass twice: nothing is guessed, the rule applies every time and the pass is chosen in the editor
        tags[1] = [...both, { level: 3, label: "custom:2nd time" }]
        expect(draftOf(newLinkRoute(chosen(1), firstOnly).pick).when).toBeNull()
        // the page carries no second pass at all
        tags[1] = [
            { level: 1, label: "custom:第一遍" },
            { level: 0, label: "chorus" }
        ]
        expect(draftOf(newLinkRoute(chosen(1), firstOnly).pick).when).toBeNull()
        // a rule under a tag that counts no pass leaves the next one unknown
        expect(draftOf(newLinkRoute(chosen(1), { ...stage, routes: [rule("c", 1, 5, { when: "chorus" })] }).pick).when).toBeNull()
        // the legacy link is the default of its page: the rule takes the first pass the page carries, a pass before any other tag
        tags[2] = [
            { level: 1, label: "chorus" },
            { level: 0, label: "custom:第二遍" },
            { level: 2, label: "custom:第一遍" }
        ]
        expect(draftOf(newLinkRoute(chosen(2), stage).pick)).toMatchObject({ when: "custom:第一遍", sourceLevels: [2] })
        // A section name does not implicitly become a playback condition.
        tags[2] = [{ level: 1, label: "chorus" }]
        // With the default taken, offer a visit without inventing a pass.
        expect(draftOf(newLinkRoute(chosen(2), stage).pick)).toMatchObject({ when: null, visit: 1, sourceLevels: null })
        // a page without a tag left has none to offer: nothing is made up, and the plan will say so
        expect(draftOf(newLinkRoute(chosen(6), stage).pick).when).toBeNull()
    })

    it("opens a new rule of a page without one as it is, whatever tags the page carries", () => {
        tags[0] = [
            { level: 2, label: "custom:第二遍" },
            { level: 1, label: "custom:第一遍" },
            { level: 0, label: "chorus" }
        ]
        expect(draftOf(pickLinkSource(emptyLinkPick, 0, stage).pick)).toEqual({ to: null, when: null, next: null, sourceLevels: null, targetLevels: null, repeat: null })
    })

    it("opens a rule as it is, by the id the layout gives it, a legacy one too", () => {
        const result = editLinkRoute(chosen(1), "r1b", stage)
        expect(result.pick).toMatchObject({ editId: "r1b", stage: "target", removing: null })
        expect(draftOf(result.pick)).toEqual({ to: 4, when: "custom:第二遍", next: null, sourceLevels: null, targetLevels: null, repeat: null })
        expect(linkStep(result.pick)).toBe("confirm")
        expect(editLinkRoute(chosen(2), "l2", stage).pick).toMatchObject({ editId: "l2", draft: { to: 5, when: null } })
        // a broken one opens with no page to land on, and asks for one
        const broken = editLinkRoute(chosen(6), "l6", stage).pick
        expect(draftOf(broken).to).toBeNull()
        expect(linkStep(broken)).toBe("target")
        // a rule that is not the source's opens nothing
        expect(editLinkRoute(chosen(1), "l2", stage).pick).toEqual(chosen(1))
    })

    it("converts a legacy link under the first pass of its page, that pass shown alone, the inner name of the page it lands on, and the second pass entered", () => {
        // the page carries the first pass outside, the second one further out and a part inside; the page it lands on both passes and its part inside
        const source = [
            { level: 2, label: "custom:第二遍" },
            { level: 1, label: "custom:第一遍" },
            { level: 0, label: "custom:副歌" }
        ]
        const landed = [
            { level: 2, label: "custom:第二遍" },
            { level: 1, label: "custom:第一遍" },
            { level: 0, label: "chorus" }
        ]
        tags[2] = source
        tags[5] = landed
        const result = convertLinkRoute(chosen(2), "l2", stage)
        expect(draftOf(result.pick)).toEqual({ to: 5, when: "custom:第一遍", next: "custom:第二遍", sourceLevels: [1], targetLevels: [0], repeat: null })
        // the id stays that of the legacy rule, so that the plan changes it and adds none
        expect(result.pick.editId).toBe("l2")
        // each of them stays a choice in the editor
        // the part inside joins the pass shown, or the pass is dropped: the chips decide
        expect(draftOf(toggleLinkLevel(result.pick, "source", 0, stage))).toMatchObject({ sourceLevels: [0, 1] })
        expect(draftOf(toggleLinkLevel(result.pick, "source", 1, stage))).toMatchObject({ sourceLevels: [] })
        expect(draftOf(setLinkDraft(result.pick, { next: null }))).toMatchObject({ next: null })
        // nothing is guessed: a page that names its first pass twice, or carries no pass at all, is left for Edit
        tags[2] = [...source, { level: 3, label: "custom:1st time" }]
        expect(convertLinkRoute(chosen(2), "l2", stage).pick).toEqual(chosen(2))
        tags[2] = [{ level: 0, label: "chorus" }]
        expect(convertLinkRoute(chosen(2), "l2", stage).pick).toEqual(chosen(2))
        // a pass elsewhere is not the page's
        tags[5] = landed
        expect(convertLinkRoute(chosen(2), "l2", stage).pick).toEqual(chosen(2))
        // the page it lands on carries no next pass, or names it twice: none is entered
        tags[2] = source
        tags[5] = [
            { level: 2, label: "custom:第二遍" },
            { level: 1, label: "custom:第一遍" },
            { level: 3, label: "custom:2nd time" }
        ]
        expect(draftOf(convertLinkRoute(chosen(2), "l2", stage).pick)).toMatchObject({ next: null, sourceLevels: [1], targetLevels: null })
        tags[5] = [{ level: 1, label: "custom:第一遍" }]
        expect(draftOf(convertLinkRoute(chosen(2), "l2", stage).pick)).toMatchObject({ next: null, targetLevels: null })
        // a page that carries the second pass only has that for its first
        tags[2] = [{ level: 1, label: "custom:第二遍" }]
        expect(draftOf(convertLinkRoute(chosen(2), "l2", stage).pick).when).toBe("custom:第二遍")
        // a broken link lands nowhere: every name is shown and nothing is entered
        tags[6] = source
        expect(draftOf(convertLinkRoute(chosen(6), "l6", stage).pick)).toMatchObject({ to: null, when: "custom:第一遍", next: null, sourceLevels: [1], targetLevels: null })
        // a rule that is not the legacy link is not converted
        tags[1] = source
        expect(convertLinkRoute(chosen(1), "r1a", stage).pick).toEqual(chosen(1))
    })

    it("names the first pass of a page where it carries one and names it once", () => {
        tags[1] = [
            { level: 2, label: "custom:第二遍" },
            { level: 1, label: "custom:第一遍" },
            { level: 0, label: "chorus" }
        ]
        expect(firstPassOf(stage, 1)).toBe("custom:第一遍")
        expect(firstPassOf(stage, 2)).toBeNull()
        tags[1].push({ level: 3, label: "custom:1st time" })
        expect(firstPassOf(stage, 1)).toBeNull()
        expect(firstPassOf(stage, null)).toBeNull()
        expect(firstPassOf(stage, 8)).toBeNull()
        expect(firstPassOf(stage, -1)).toBeNull()
    })

    it("names a rule to remove, and removes it in one plan only once that is confirmed", () => {
        const asking = askRemoveLinkRoute(chosen(2), "l2", stage).pick
        expect(asking).toEqual({ ...chosen(2), removing: "l2" })
        expect(linkStep(asking)).toBe("delete")
        const plan = planner()
        const result = confirmLinkRoute(asking, stage, plan)
        expect(plan).toHaveBeenCalledTimes(1)
        expect(plan).toHaveBeenCalledWith(2, "l2", null)
        expect(result).toEqual({ pick: emptyLinkPick, save: { 2: { sectionRoutes: [] } }, pages: [] })
        // a rule that is not the source's is not removed
        expect(askRemoveLinkRoute(chosen(1), "l2", stage).pick).toEqual(chosen(1))
    })

    it("refuses to remove on a locked page, or when the plan is refused, and writes nothing", () => {
        const asking = askRemoveLinkRoute(chosen(2), "l2", stage).pick
        const plan = planner({ error: "locked" })
        expect(confirmLinkRoute(asking, { ...stage, locked: [2] }, planner())).toMatchObject({ pick: asking, error: "locked", pages: [2] })
        expect(confirmLinkRoute(asking, stage, plan)).toMatchObject({ pick: asking, error: "locked" })
        expect(plan).toHaveBeenCalledTimes(1)
    })

    it("confirms a whole rule once, as one plan, and holds nothing after", () => {
        const plan = planner()
        const result = confirmLinkRoute(whole(), stage, plan)
        expect(plan).toHaveBeenCalledTimes(1)
        expect(plan).toHaveBeenCalledWith(3, null, { id: "", from: 3, to: 6, when: null, next: null, sourceLevels: null, targetLevels: null, repeat: null })
        expect(result).toEqual({ pick: emptyLinkPick, save: { 2: { sectionRoutes: [] } }, pages: [] })
    })

    it("confirms a changed rule by its id, and a repeating one with its start and its count", () => {
        const plan = planner()
        confirmLinkRoute(editLinkRoute(chosen(1), "r1a", stage).pick, stage, plan)
        expect(plan).toHaveBeenLastCalledWith(1, "r1a", { id: "r1a", from: 1, to: 5, when: "custom:第一遍", next: null, sourceLevels: null, targetLevels: null, repeat: null })
        const on = pickLinkEnd(toggleLinkRepeat(whole()), 1, stage).pick
        confirmLinkRoute(pickLinkEnd(on, 6, stage).pick, stage, plan)
        expect(plan).toHaveBeenLastCalledWith(3, null, { id: "", from: 3, to: 6, when: null, next: null, sourceLevels: null, targetLevels: null, repeat: { start: 1, total: 2, levels: null } })
    })

    it("never plans a rule that is not whole", () => {
        const plan = planner()
        expect(confirmLinkRoute(emptyLinkPick, stage, plan)).toEqual({ pick: emptyLinkPick, pages: [] })
        expect(confirmLinkRoute(opened(), stage, plan)).toMatchObject({ pick: opened(), error: "invalid" })
        expect(confirmLinkRoute(toggleLinkRepeat(whole()), stage, plan)).toMatchObject({ error: "invalid" })
        expect(plan).not.toHaveBeenCalled()
    })

    it("keeps the rule when the plan is refused, and names the locked pages among its own", () => {
        const plan = planner({ error: "conflict" })
        expect(confirmLinkRoute(whole(), stage, plan)).toMatchObject({ pick: whole(), error: "conflict" })
        const on = pickLinkEnd(toggleLinkRepeat(whole()), 1, stage).pick
        const refused = confirmLinkRoute(pickLinkEnd(on, 6, stage).pick, { ...stage, locked: [1, 6] }, planner({ error: "locked" }))
        expect(refused).toMatchObject({ error: "locked", pages: [6, 1] })
        expect(refused).not.toHaveProperty("save")
    })
})

describe("page route editor back and cancel", () => {
    it("steps back once at a time: the exit, the start, the repeat, the rule, and then the source is let go of", () => {
        const on = pickLinkEnd(toggleLinkRepeat(whole()), 1, stage).pick
        const both = pickLinkEnd(on, 6, stage).pick
        const exit = backLinkPick(both, stage).pick
        expect(draftOf(exit)).toMatchObject({ to: null, repeat: { start: 1 } })
        expect(exit.stage).toBe("target")
        const start = backLinkPick(exit, stage).pick
        expect(draftOf(start).repeat?.start).toBeNull()
        expect(start.stage).toBe("start")
        const off = backLinkPick(start, stage).pick
        expect(draftOf(off).repeat).toBeNull()
        expect(backLinkPick(off, stage).pick).toEqual(emptyLinkPick)
        expect(backLinkPick(emptyLinkPick, stage)).toEqual({ pick: emptyLinkPick, pages: [] })
    })

    it("forgets a removal asked about before anything else", () => {
        const asking = askRemoveLinkRoute(chosen(2), "l2", stage).pick
        expect(backLinkPick(asking, stage).pick).toEqual(chosen(2))
        expect(cancelLinkPick(asking, stage).pick).toEqual(chosen(2))
    })

    it("cancels the rule of a source that has none with the source, and lists the rules of one that has", () => {
        expect(cancelLinkPick(whole(), stage).pick).toEqual(emptyLinkPick)
        const edited = editLinkRoute(chosen(2), "l2", stage).pick
        expect(cancelLinkPick(edited, stage).pick).toEqual(chosen(2))
        expect(cancelLinkPick(chosen(2), stage).pick).toEqual(emptyLinkPick)
    })

    it("writes nothing on a step back or a cancel", () => {
        const plan = planner()
        expect(backLinkPick(whole(), stage)).not.toHaveProperty("save")
        expect(cancelLinkPick(whole(), stage)).not.toHaveProperty("save")
        expect(plan).not.toHaveBeenCalled()
    })

    it("takes the last page of a run as the source, and its first as the target or the start of a repeat", () => {
        expect(runPage("source", { from: 3, to: 6 })).toBe(6)
        expect(runPage("target", { from: 3, to: 6 })).toBe(3)
        expect(runPage("start", { from: 3, to: 6 })).toBe(3)
    })
})

describe("page route editor on the ground it was made on", () => {
    it("keeps a chosen source while the ground is the same, and drops it whole on another", () => {
        const pick = whole()
        // the same pick, not a copy of it: nothing of it is made anew
        expect(keepLinkGround(pick, ground)).toBe(pick)
        expect(keepLinkGround(pick, "another")).toBe(emptyLinkPick)
        // a ground that cannot be read is never the one the pick was made on
        expect(keepLinkGround(pick, null)).toBe(emptyLinkPick)
        // one step back is not enough: a rule in progress is dropped, not returned to
        expect(keepLinkGround(backLinkPick(pick, stage).pick, "another")).toBe(emptyLinkPick)
        // nothing chosen, nothing to drop
        expect(keepLinkGround(emptyLinkPick, "another")).toBe(emptyLinkPick)
        expect(keepLinkGround(emptyLinkPick, null)).toBe(emptyLinkPick)
    })

    it("makes no step at all on another ground, and never asks for the plan", () => {
        const plan = planner()
        const elsewhere = { ...stage, ground: "another" }
        const stale = { pick: emptyLinkPick, error: "stale", pages: [] }
        expect(pickLinkEnd(whole(), 6, elsewhere)).toEqual(stale)
        expect(confirmLinkRoute(whole(), elsewhere, plan)).toEqual(stale)
        expect(newLinkRoute(chosen(2), elsewhere)).toEqual(stale)
        expect(editLinkRoute(chosen(2), "l2", elsewhere)).toEqual(stale)
        expect(convertLinkRoute(chosen(2), "l2", elsewhere)).toEqual(stale)
        expect(askRemoveLinkRoute(chosen(2), "l2", elsewhere)).toEqual(stale)
        expect(confirmLinkRoute(askRemoveLinkRoute(chosen(2), "l2", stage).pick, elsewhere, plan)).toEqual(stale)
        expect(backLinkPick(whole(), elsewhere)).toEqual(stale)
        expect(cancelLinkPick(whole(), elsewhere)).toEqual(stale)
        expect(plan).not.toHaveBeenCalled()
    })

    it("makes no step at all where the show has no layout to stand on", () => {
        const plan = planner()
        const stale = { pick: emptyLinkPick, error: "stale", pages: [] }
        expect(pickLinkSource(emptyLinkPick, 1, nowhere)).toEqual(stale)
        expect(pickLinkSource(whole(), 2, nowhere)).toEqual(stale)
        expect(pickLinkEnd(whole(), 6, nowhere)).toEqual(stale)
        expect(confirmLinkRoute(whole(), nowhere, plan)).toEqual(stale)
        expect(cancelLinkPick(whole(), nowhere)).toEqual(stale)
        expect(plan).not.toHaveBeenCalled()
    })

    it("writes nothing where history would not: a layout that is not the active one", () => {
        const plan = planner()
        const refused = { pick: emptyLinkPick, error: "refused", pages: [] }
        // nothing is even chosen there
        expect(pickLinkSource(emptyLinkPick, 1, readonly)).toEqual(refused)
        expect(pickLinkSource(whole(), 2, readonly)).toEqual(refused)
        expect(pickLinkEnd(whole(), 6, readonly)).toEqual(refused)
        expect(confirmLinkRoute(whole(), readonly, plan)).toEqual(refused)
        expect(confirmLinkRoute(askRemoveLinkRoute(chosen(2), "l2", stage).pick, readonly, plan)).toEqual(refused)
        expect(plan).not.toHaveBeenCalled()
    })

    it("names a refused step", () => {
        const text = (key: string, values: string[] = []) => key + (values.length ? ":" + values.join(",") : "")
        expect(linkNotice("stale", [], text)).toEqual({ kind: "stale", text: "show.page_link_stale" })
        expect(linkNotice("refused", [], text)).toEqual({ kind: "refused", text: "show.page_link_refused" })
        expect(linkNotice("conflict", [], text)).toEqual({ kind: "conflict", text: "show.page_link_conflict" })
        expect(linkNotice("locked", [2, 5], text)).toEqual({ kind: "locked", text: "show.page_link_locked:3, 6" })
        expect(linkNotice("locked", [], text)).toEqual({ kind: "locked", text: "show.page_link_locked_generic" })
        expect(linkNotice("invalid", [], text)).toEqual({ kind: "invalid", text: "show.page_link_invalid" })
        expect(linkNotice("ambiguous", [], text)).toEqual({ kind: "ambiguous", text: "show.page_link_ambiguous" })
        expect(linkNotice(undefined, [], text)).toEqual({ kind: "locked", text: "show.page_link_locked_generic" })
    })
})

describe("page route editor guards", () => {
    it("locks a page whose slide is locked and every page of a song whose title is", () => {
        const groups = [
            [0, 1, 2, 3],
            [4, 5, 6, 7]
        ]
        const slides = { s1: { locked: true }, s4: { locked: true }, s7: { locked: false } } as any
        expect(linkLockedPages(groups, pages, slides)).toEqual([1, 4, 5, 6, 7])
        expect(linkLockedPages(groups, pages, {})).toEqual([])
        expect(linkLockedPages(groups, pages, undefined)).toEqual([])
    })

    it("reads the ground from the labels, the identities, the targets and the rules of every page, and from nothing else", () => {
        const base: SlideData[] = [{ id: "a", sectionLabel: "chorus" }, { id: "b", sectionPageId: "p" }, { id: "c", sectionPageTarget: "p", sectionRoutes: [{ id: "rule", when: "custom:第一遍", to: "p" }] }, { id: "d" }]
        const same = linkGround(structuredClone(base), [])
        expect(linkGround(base, [])).toBe(same)
        const changed = (edit: (slides: SlideData[]) => void) => {
            const next = structuredClone(base)
            edit(next)
            return linkGround(next, []) !== same
        }
        // a label, an identity, a target, a rule, a page and a lock
        expect(changed((s) => (s[0].sectionLabel = "verse"))).toBe(true)
        expect(changed((s) => (s[0].sectionLabel_2 = "custom:第一遍"))).toBe(true)
        expect(changed((s) => delete s[1].sectionPageId)).toBe(true)
        expect(changed((s) => (s[2].sectionPageTarget = "q"))).toBe(true)
        expect(changed((s) => (s[2].sectionRoutes = []))).toBe(true)
        expect(changed((s) => s.pop())).toBe(true)
        expect(linkGround(base, [1]) !== same).toBe(true)
        // a colour, a join and a lock icon elsewhere change nothing a pick relies on
        expect(changed((s) => (s[0].sectionStyles = { chorus: { color: "#000000", pattern: "dash" } }))).toBe(false)
        expect(changed((s) => (s[0].sectionAnchor = "x"))).toBe(false)
        expect(changed((s) => (s[0].sectionSources = { 0: "x" }))).toBe(false)
        expect(changed((s) => (s[0].disabled = true))).toBe(false)
        // the same rules under the same names, written in another order, are the same ground
        expect(linkGround([{ id: "a", sectionRoutes: [{ to: "p", when: "custom:第一遍", id: "rule" }] }], [])).toBe(linkGround([{ id: "a", sectionRoutes: [{ id: "rule", when: "custom:第一遍", to: "p" }] }], []))
    })

    it("tells whether a copy lists the pages of a layout, in their order and no other", () => {
        expect(
            samePages(
                pages,
                pages.map((slide) => ({ ...slide }))
            )
        ).toBe(true)
        expect(samePages([], [])).toBe(true)
        const moved = [...pages]
        ;[moved[1], moved[2]] = [moved[2], moved[1]]
        expect(samePages(moved, pages)).toBe(false)
        expect(samePages(pages.slice(1), pages)).toBe(false)
        expect(samePages([...pages, { id: "s8" }], pages)).toBe(false)
        // what a page refers to is not which page it is
        expect(
            samePages(
                pages.map((slide) => ({ ...slide, sectionPageTarget: "t" })),
                pages
            )
        ).toBe(true)
    })

    it("shows a lane only on the rows a rule touches, with a line for each of its rules, reserved for the whole row", () => {
        const all = routes.concat([rule("x5", 5, 2), rule("x1", 1, 2)])
        const { cells, rows } = linkLane(all, [0, 1, 2, 3, 4, 5, 6, 7], 4)
        // the first row: page 1 leaves from three times; page 2 is landed on twice and leaves once.
        // The second: page 5 is landed on twice and leaves once.
        expect(rows).toEqual([3, 3])
        expect(cells[0]).toBeNull()
        expect(cells[1]?.sources.map((route) => route.id)).toEqual(["r1a", "r1b", "x1"])
        expect(cells[2]).toEqual({ arrivals: [all[4], all[5]], sources: [routes[0]] })
        expect(cells[3]).toBeNull()
        expect(cells[4]).toEqual({ arrivals: [routes[3]], sources: [] })
        expect(cells[5]).toEqual({ arrivals: [routes[0], routes[2]], sources: [all[4]] })
        expect(cells[6]).toEqual({ arrivals: [], sources: [routes[1]] })
        expect(cells[7]).toBeNull()
        // a broken rule is a line of its own: it has to be seen to be repaired
        expect(linkLane([routes[1]], [6, 7], 4).rows).toEqual([1])
    })

    it("leaves the rows between a source and its target without a lane", () => {
        const { cells, rows } = linkLane(
            [rule("a", 0, 9)],
            Array.from({ length: 12 }, (_, i) => i),
            4
        )
        expect(rows).toEqual([1, 0, 1])
        expect(cells[4]).toBeNull()
        expect(linkLane(routes, [0, 1, 2, 3], 4).rows).toEqual([2])
        expect(linkLane([], [0, 1, 2, 3], 4)).toEqual({ cells: [null, null, null, null], rows: [0] })
        expect(linkLane([], [], 4).rows).toEqual([])
    })

    it("names a chosen page by its number, song, labels and text", () => {
        const names = ["One", "One", "Two"]
        const texts = ["a", "b", "c"]
        const labels = [["chorus"], [], ["verse"]]
        expect(linkPage(2, names, texts, labels)).toEqual({ index: 2, number: "3", name: "Two", labels: ["verse"], text: "c" })
        expect(linkPage(null, names, texts, labels)).toBeNull()
        expect(linkPage(3, names, texts, labels)).toBeNull()
        expect(linkPage(-1, names, texts, labels)).toBeNull()
    })
})

describe("page route editor tags", () => {
    it("counts the passes a tag names, in any language of the palette, and nothing else", () => {
        expect(passOrder("custom:第一遍")).toBe(1)
        expect(passOrder("custom:第二遍")).toBe(2)
        expect(passOrder("custom:第十遍")).toBe(10)
        expect(passOrder("custom:十二遍")).toBe(12)
        expect(passOrder("custom:第二十一遍")).toBe(21)
        expect(passOrder("custom:3遍")).toBe(3)
        expect(passOrder("custom:第 4 次")).toBe(4)
        expect(passOrder("custom:1st time")).toBe(1)
        expect(passOrder("custom:2nd Time")).toBe(2)
        expect(passOrder("custom:3rd-time")).toBe(3)
        expect(passOrder("custom:2 pass")).toBe(2)
        expect(passOrder("chorus")).toBeNull()
        expect(passOrder("custom:副歌")).toBeNull()
        expect(passOrder("custom:Verse 2")).toBeNull()
        expect(passOrder("")).toBeNull()
    })

    it("names the first pass among tags, where one does and names it once", () => {
        expect(firstPassTag(["custom:第三遍", "chorus", "custom:第一遍", "custom:第二遍"])).toBe("custom:第一遍")
        expect(firstPassTag(["chorus", "verse"])).toBeNull()
        expect(firstPassTag([])).toBeNull()
        // two names for one pass: none is chosen between them
        expect(firstPassTag(["custom:第一遍", "custom:1st time"])).toBeNull()
    })

    it("offers the tags of a page as conditions, a pass first", () => {
        const page = [
            { level: 0, label: "chorus" },
            { level: 1, label: "custom:第二遍" },
            { level: 2, label: "custom:第一遍" }
        ] as LinkTag[]
        expect(whenTags(page)).toEqual(["custom:第一遍", "custom:第二遍", "chorus"])
        expect(whenTags([{ level: 0, label: "chorus" }])).toEqual(["chorus"])
        expect(whenTags([])).toEqual([])
    })

    it("offers every tag of the layout to enter, those of the page it lands on first", () => {
        const layout = [
            { id: "a", sectionLabel: "verse" },
            { id: "b", sectionLabel: "custom:第一遍" },
            { id: "c", sectionLabel: "chorus", sectionLabel_1: "custom:第一遍" }
        ] as SlideData[]
        const tagsOf = (slide: SlideData) =>
            Object.keys(slide)
                .filter((key) => key.startsWith("sectionLabel"))
                .map((key) => ({ level: key === "sectionLabel" ? 0 : 1, label: (slide as unknown as Record<string, string>)[key] })) as LinkTag[]
        const all = layoutTags(layout, tagsOf)
        expect(all).toEqual(["verse", "custom:第一遍", "chorus"])
        expect(nextTags(tagsOf(layout[2]), all)).toEqual(["chorus", "custom:第一遍", "verse"])
        expect(nextTags(null, all)).toEqual(all)
    })
})

describe("page route editor preview", () => {
    it("names each end by its number and chosen tags, the condition, the repeat and what is entered", () => {
        tags[3] = [
            { level: 1, label: "custom:第一遍" },
            { level: 0, label: "chorus" }
        ]
        tags[1] = [{ level: 0, label: "verse" }]
        tags[6] = [
            { level: 1, label: "custom:第一遍" },
            { level: 0, label: "bridge" }
        ]
        const on = setLinkDraft(toggleLinkRepeat(opened()), { when: "custom:第一遍", next: "custom:第二遍", total: 3 })
        const started = pickLinkEnd(on, 1, stage).pick
        const both = pickLinkEnd(started, 6, stage, 0).pick
        const preview = linkPreview(toggleLinkLevel(both, "source", 0, stage), stage)
        expect(preview.from).toEqual({ number: "4", tags: ["custom:第一遍"] })
        expect(preview.when).toBe("custom:第一遍")
        expect(preview.repeat).toEqual({ span: "2–4", total: 3, start: { number: "2", tags: ["verse"] } })
        // the band picked at the target is the tag it shows
        expect(preview.to).toEqual({ number: "7", tags: ["bridge"] })
        expect(preview.next).toBe("custom:第二遍")
        expect(preview.text).toBe("#4 custom:第一遍 · custom:第一遍 · 2–4 ×3 · #7 bridge · → custom:第二遍")
        // a new rule shows every tag of its page and nothing it has not chosen yet
        expect(linkPreview(opened(), stage).text).toBe("#4 custom:第一遍 / chorus · —")
    })

    it("names a repeat inside one song as its pages, and one across songs with an arrow", () => {
        const layout = [{ id: "t" }, { id: "a", parent: "t" }, { id: "b", parent: "t" }, { id: "u" }, { id: "c", parent: "u" }, { id: "d", parent: "u" }] as SlideData[]
        // pages 4–6 are the song t: the repeat 3–1 lies before its end
        expect(routeSpan(layout, 2, 1)).toBe("2–3")
        expect(routeSpan(layout, 1, 2)).toBe("3 → 2")
        expect(routeSpan(layout, 5, 1)).toBe("2 → 6")
        expect(routeSpan(layout, 3, 0)).toBe("1 → 4")
    })
})

// A show as it is stored: two songs, each a title whose children are its pages. The layout
// holds the two titles; what it keeps for their children lies under them.
const stored = () =>
    ({
        settings: { activeLayout: "main" },
        layouts: {
            main: {
                name: "",
                notes: "",
                slides: [
                    { id: "t1", children: { a1: { sectionLabel_1: "custom:第一遍", sectionLabel: "verse" }, a2: {}, a3: {} } },
                    { id: "t2", children: { b1: {}, b2: {} } }
                ]
            }
        },
        slides: { t1: { children: ["a1", "a2", "a3"] }, a1: {}, a2: {}, a3: {}, t2: { children: ["b1", "b2"] }, b1: {}, b2: {} }
    }) as unknown as Show

describe("the pages of a layout as the view holds them", () => {
    it("are flat: each title, then the children of its slide in the order of the show", () => {
        const show = stored()
        const flat = flattenLayout(show.layouts.main.slides, show.slides)
        expect(flat.map((page) => [page.id, page.parent])).toEqual([
            ["t1", undefined],
            ["a1", "t1"],
            ["a2", "t1"],
            ["a3", "t1"],
            ["t2", undefined],
            ["b1", "t2"],
            ["b2", "t2"]
        ])
        // a child carries what its entry keeps for it, and a title does not carry the children it keeps
        expect(flat[1].sectionLabel).toBe("verse")
        expect(flat[0]).not.toHaveProperty("children")
    })

    it("leave out an entry without a slide, and an empty place, counting nothing for them", () => {
        const show = stored()
        const gaps = [undefined, { id: "gone", children: { x: {} } }, ...show.layouts.main.slides, null] as unknown as SlideData[]
        expect(flattenLayout(gaps, show.slides).map((page) => page.id)).toEqual(["t1", "a1", "a2", "a3", "t2", "b1", "b2"])
        expect(flattenLayout(undefined, show.slides)).toEqual([])
        // without the slides of the show there is no telling what has a slide
        expect(flattenLayout(show.layouts.main.slides, undefined)).toEqual([])
    })

    it("keep a child the slide lists and the entry keeps nothing for, and leave out one the entry keeps but the slide does not list", () => {
        // an orphan child is a page of its own, where the view shows one
        expect(flattenLayout([{ id: "t1", children: { a1: {} } }], { t1: slide(["a1", "a9"]), a1: slide(), a9: slide() })).toEqual([{ id: "t1" }, { id: "a1", parent: "t1" }, { id: "a9", parent: "t1" }])
        // a child key left over from a child the slide no longer lists is not a page
        expect(flattenLayout([{ id: "t1", children: { a1: {}, old: { sectionPageId: "q" } } }], { t1: slide(["a1"]), a1: slide() })).toEqual([{ id: "t1" }, { id: "a1", parent: "t1" }])
        // a title without children
        expect(flattenLayout([{ id: "t3" }], { t3: slide() })).toEqual([{ id: "t3" }])
    })

    it("follows the show where a child is listed twice", () => {
        // the page comes twice, as the view shows it twice
        expect(flattenLayout([{ id: "t1", children: { a1: {} } }], { t1: slide(["a1", "a1"]), a1: slide() })).toEqual([{ id: "t1" }, { id: "a1", parent: "t1" }, { id: "a1", parent: "t1" }])
    })
})

describe("what a step of the editor stands on", () => {
    it("is the layout of the show by its id, flat as the view, with its rules and its locks", () => {
        const show = stored()
        const now = linkStand("main", show, reader)
        expect(now.layout.map((page) => page.id)).toEqual(["t1", "a1", "a2", "a3", "t2", "b1", "b2"])
        expect(now.ground).toBe(linkGround(now.layout, []))
        expect(now.routes).toBe(routes)
        expect(now.locked).toEqual([])
        expect(now.writable).toBe(true)
        // a locked page and a locked title, the pages of a song
        const locked = { ...show, slides: { ...show.slides, a2: slide(undefined, true), t2: slide(["b1", "b2"], true) } } as unknown as Show
        expect(linkStand("main", locked, reader).locked).toEqual([2, 4, 5, 6])
    })

    it("is nowhere where the show has no layout of that id, and nothing is made on a copy of one", () => {
        const show = stored()
        expect(linkStand("other", show, reader)).toMatchObject({ layout: [], ground: null, routes: [], writable: false })
        expect(linkStand("", show, reader).ground).toBeNull()
        expect(linkStand(undefined, show, reader).ground).toBeNull()
        expect(linkStand("main", null, reader).ground).toBeNull()
        expect(linkStand("main", undefined, reader).ground).toBeNull()
    })

    it("is the layout history writes to only where it is the active one", () => {
        const other = { ...stored(), settings: { activeLayout: "second" }, layouts: { ...stored().layouts, second: { slides: [] } } } as unknown as Show
        expect(linkStand("main", other, reader).writable).toBe(false)
        expect(linkStand("second", other, reader).writable).toBe(true)
    })

    it("tells two layouts with the same pages apart by their links, each by its id", () => {
        // the same two titles in both, with a link from a1 to b1 in the first one only
        const linked = { ...stored(), settings: { activeLayout: "linked" } } as unknown as Show
        linked.layouts.linked = {
            name: "",
            notes: "",
            slides: [
                { id: "t1", children: { a1: { sectionPageTarget: "x" }, a2: {}, a3: {} } },
                { id: "t2", children: { b1: { sectionPageId: "x" }, b2: {} } }
            ]
        }
        const read: RouteReader = { ...reader, routesOf: (layout) => layout.filter((page) => page.sectionPageTarget === "x").map((page, i) => rule("l" + i, layout.indexOf(page), 5, { legacy: true })) }
        expect(linkStand("linked", linked, read).routes).toEqual([rule("l0", 1, 5, { legacy: true })])
        expect(linkStand("main", linked, read).routes).toEqual([])
        expect(linkStand("linked", linked, read).ground).not.toBe(linkStand("main", linked, read).ground)
    })

    it("reads the ground from the show, never from the copy the view holds", () => {
        const show = stored()
        const stale = linkStand("main", show, reader)
        // a rule is saved: the show has it, the copy of the view does not yet
        show.layouts.main.slides[0].children!.a1 = { sectionLabel: "verse", sectionRoutes: [{ to: 5 }] }
        const live = linkStand("main", show, reader)
        expect(live.ground).not.toBe(stale.ground)
        // and the same show copied again is the same ground, as the view brings it after every change
        expect(linkStand("main", structuredClone(show), reader).ground).toBe(live.ground)
    })
})

// What history does with the edits of a plan (handleShowLayout): on the active layout, an
// index for each entry that has a slide, then one for every child of its slide in the order
// of the show; the keys of that index go onto the entry, or onto what it keeps for the child.
function history(show: Show, edits: Record<number, Record<string, unknown>>) {
    const set = (data: object, index: number) => {
        const record = data as Record<string, unknown>
        for (const [key, value] of Object.entries(edits[index] ?? {})) {
            if (value === null) delete record[key]
            else record[key] = value
        }
    }
    let index = -1
    for (const entry of show.layouts[show.settings.activeLayout].slides) {
        if (!entry || !show.slides[entry.id]) continue
        set(entry, ++index)
        const children = show.slides[entry.id].children
        if (!children?.length) continue
        if (!entry.children) entry.children = {}
        for (const child of children) set((entry.children[child] ||= {}), ++index)
    }
}

// The editor steps run on a show as it is stored, through the route helper itself, the way
// GroupSlides does: the stand reads the show with routesOf, the plan is planRoute's, and what
// a step hands back is what one history entry writes.
describe("page route editor on a stored show", () => {
    let show: Show
    let made = 0
    const makeId = () => "n" + ++made
    const stand = (id = "main") => linkStand(id, show)
    const plannerOf =
        (now: LinkStand): RoutePlanner =>
        (from, editId, draft) =>
            planRoute(now.layout, from, editId, draft, now.locked, makeId)
    const write = (edits: LinkPlan["edits"]) => history(show, edits)
    // A rule from one page to another under a condition, picked and confirmed whole on the layout of the moment.
    function make(from: number, to: number, when: string | null = null) {
        const now = stand()
        const picked = pickLinkSource(emptyLinkPick, from, now).pick
        const draft = picked.draft ? picked : newLinkRoute(picked, now).pick
        const result = confirmLinkRoute(setLinkDraft(pickLinkEnd(draft, to, now).pick, { when }), now, plannerOf(now))
        expect(result.error).toBeUndefined()
        write(result.save!)
    }
    // The first page of the first song lies in both passes: the outer level names the second one.
    const bothPasses = () => (show.layouts.main.slides[0].children!.a1.sectionLabel_2 = "custom:第二遍")
    const of = (route: Route) => [route.when, route.to]

    beforeEach(() => {
        made = 0
        show = stored()
    })

    it("makes a rule from a page of one song to a page of another, in one entry, and history lands it on the right pages", () => {
        const now = stand()
        const result = confirmLinkRoute(pickLinkEnd(pickLinkSource(emptyLinkPick, 1, now).pick, 5, now).pick, now, plannerOf(now))
        expect(result.error).toBeUndefined()
        expect(result.pick).toEqual(emptyLinkPick)
        // the rule on the page it leaves from, and an identity of its own on the page it lands on
        expect(result.save).toEqual({ 5: { sectionPageId: "n2" }, 1: { sectionRoutes: [{ id: "n1", to: "n2" }] } })
        write(result.save!)
        // the titles keep them for their children, under the children the show lists
        expect(show.layouts.main.slides[0].children!.a1.sectionRoutes).toEqual([{ id: "n1", to: "n2" }])
        expect(show.layouts.main.slides[1].children!.b1.sectionPageId).toBe("n2")
        expect(show.layouts.main.slides[0].sectionRoutes).toBeUndefined()
        expect(stand().routes).toEqual([{ id: "n1", from: 1, to: 5, when: null, next: null, sourceLevels: null, targetLevels: null, repeat: null }])
    })

    it("makes a branch on one page, a rule for the first pass and one for the second, and refuses a third under a condition taken", () => {
        bothPasses()
        make(1, 5, "custom:第一遍")
        // the page has a rule: the next one is added next to it, and named for the second pass
        make(1, 6, "custom:第二遍")
        expect(stand().routes.map(of)).toEqual([
            ["custom:第一遍", 5],
            ["custom:第二遍", 6]
        ])
        const now = stand()
        const again = setLinkDraft(pickLinkEnd(newLinkRoute(pickLinkSource(emptyLinkPick, 1, now).pick, now).pick, 4, now).pick, { when: "custom:第二遍" })
        const refused = confirmLinkRoute(again, now, plannerOf(now))
        expect(refused).toMatchObject({ error: "conflict" })
        expect(refused).not.toHaveProperty("save")
        expect(stand().routes).toHaveLength(2)
    })

    it("refuses a condition the page does not carry, as the helper keeps it, and writes nothing", () => {
        const now = stand()
        const under = setLinkDraft(pickLinkEnd(pickLinkSource(emptyLinkPick, 1, now).pick, 5, now).pick, { when: "custom:第二遍" })
        expect(confirmLinkRoute(under, now, plannerOf(now))).toMatchObject({ error: "invalid" })
        expect(stand().routes).toEqual([])
    })

    it("refuses a locked page at either end before anything is planned", () => {
        show.slides.a2 = slide(undefined, true)
        expect(pickLinkSource(emptyLinkPick, 2, stand())).toMatchObject({ pick: emptyLinkPick, error: "locked", pages: [2] })
        expect(pickLinkEnd(pickLinkSource(emptyLinkPick, 4, stand()).pick, 2, stand())).toMatchObject({ error: "locked", pages: [2] })
        expect(stand().routes).toEqual([])
    })

    it("writes nothing where the layout is not the active one, as history would write to the other", () => {
        show = { ...stored(), settings: { activeLayout: "second" } } as Show
        show.layouts.second = structuredClone(show.layouts.main)
        const refused = { pick: emptyLinkPick, error: "refused", pages: [] }
        expect(pickLinkSource(emptyLinkPick, 1, stand("main"))).toEqual(refused)
        // the same pages and rules in two layouts are one ground; only the active one takes a write
        const second = stand("second")
        expect(stand("main").ground).toBe(second.ground)
        const picked = pickLinkEnd(pickLinkSource(emptyLinkPick, 1, second).pick, 5, second).pick
        expect(confirmLinkRoute(picked, stand("main"), plannerOf(stand("main")))).toEqual(refused)
        expect(stand("main").routes).toEqual([])
        write(confirmLinkRoute(picked, second, plannerOf(second)).save!)
        expect(stand("second").routes.map((route) => [route.from, route.to])).toEqual([[1, 5]])
        expect(stand("main").routes).toEqual([])
    })

    it("changes a rule through Edit only, and leaves the others of its page as they are", () => {
        bothPasses()
        make(1, 5, "custom:第一遍")
        make(1, 6, "custom:第二遍")
        const now = stand()
        expect(now.routes.map((route) => route.id)).toEqual(["n1", "n3"])
        const listed = pickLinkSource(emptyLinkPick, 1, now).pick
        expect(listed.draft).toBeNull()
        // a click on a page changes nothing as long as the rules are only listed
        expect(pickLinkEnd(listed, 4, now)).not.toHaveProperty("save")
        const edited = pickLinkEnd(editLinkRoute(listed, "n3", now).pick, 4, now).pick
        write(confirmLinkRoute(edited, now, plannerOf(now)).save!)
        expect(stand().routes.map(of)).toEqual([
            ["custom:第一遍", 5],
            ["custom:第二遍", 4]
        ])
    })

    it("turns a legacy link into a rule for the first pass through Convert, as the example asks, and writes nothing before the confirm", () => {
        // the page carries the first pass, the second one outside it and a part inside; the page it lands on both passes and its part inside
        show.layouts.main.slides[0].children!.a1 = { sectionLabel_2: "custom:第二遍", sectionLabel_1: "custom:第一遍", sectionLabel: "custom:副歌", sectionPageTarget: "x" }
        show.layouts.main.slides[1].children!.b1 = { sectionLabel_2: "custom:第二遍", sectionLabel_1: "custom:第一遍", sectionLabel: "chorus", sectionPageId: "x" }
        const now = stand()
        expect(now.routes).toEqual([expect.objectContaining({ id: "legacy", from: 1, to: 5, legacy: true })])
        const listed = pickLinkSource(emptyLinkPick, 1, now).pick
        // opening it and converting it write nothing, and a cancel leaves the link as it was
        const converted = convertLinkRoute(listed, "legacy", now).pick
        expect(draftOf(converted)).toEqual({ to: 5, when: "custom:第一遍", next: "custom:第二遍", sourceLevels: [1], targetLevels: [0], repeat: null })
        expect(cancelLinkPick(converted, now).pick).toEqual(listed)
        expect(show.layouts.main.slides[0].children!.a1.sectionPageTarget).toBe("x")
        expect(show.layouts.main.slides[0].children!.a1.sectionRoutes).toBeUndefined()
        // only the confirm does: the page it lands on keeps the identity the link gave it
        const result = confirmLinkRoute(converted, now, plannerOf(now))
        expect(result.save).toEqual({ 1: { sectionPageTarget: null, sectionRoutes: [{ id: "n1", to: "x", when: "custom:第一遍", next: "custom:第二遍", sourceLevels: [1], targetLevels: [0] }] } })
        write(result.save!)
        expect(show.layouts.main.slides[0].children!.a1.sectionPageTarget).toBeUndefined()
        expect(stand().routes[0]).toEqual({ id: "n1", from: 1, to: 5, when: "custom:第一遍", next: "custom:第二遍", sourceLevels: [1], targetLevels: [0], repeat: null })
        // the branch added beside it opens under the second pass of the page, and lands where it is told
        const branch = pickLinkEnd(newLinkRoute(pickLinkSource(emptyLinkPick, 1, stand()).pick, stand()).pick, 6, stand()).pick
        expect(draftOf(branch)).toMatchObject({ to: 6, when: "custom:第二遍" })
        write(confirmLinkRoute(branch, stand(), plannerOf(stand())).save!)
        expect(stand().routes.map(of)).toEqual([
            ["custom:第一遍", 5],
            ["custom:第二遍", 6]
        ])
    })

    it("removes a rule, a legacy one too, in one plan after its removal was confirmed", () => {
        show.layouts.main.slides[0].children!.a1 = { sectionPageTarget: "x" }
        show.layouts.main.slides[1].children!.b1 = { sectionPageId: "x" }
        let now = stand()
        const gone = confirmLinkRoute(askRemoveLinkRoute(pickLinkSource(emptyLinkPick, 1, now).pick, "legacy", now).pick, now, plannerOf(now))
        expect(gone.save).toEqual({ 1: { sectionPageTarget: null } })
        write(gone.save!)
        expect(show.layouts.main.slides[0].children!.a1.sectionPageTarget).toBeUndefined()
        expect(stand().routes).toEqual([])
        make(1, 5)
        now = stand()
        const asking = askRemoveLinkRoute(pickLinkSource(emptyLinkPick, 1, now).pick, "n1", now).pick
        // nothing is written while the removal is only asked about, nor when it is cancelled
        expect(cancelLinkPick(asking, now).pick.draft).toBeNull()
        expect(stand().routes).toHaveLength(1)
        const result = confirmLinkRoute(askRemoveLinkRoute(pickLinkSource(emptyLinkPick, 1, now).pick, "n1", now).pick, now, plannerOf(now))
        expect(result.save).toEqual({ 1: { sectionRoutes: null } })
        write(result.save!)
        expect(show.layouts.main.slides[0].children!.a1.sectionRoutes).toBeUndefined()
        expect(stand().routes).toEqual([])
    })

    it("makes a repeat that comes back to an earlier page of the same song and leaves to another, and refuses one that could not", () => {
        // the song t1 is pages 0–3: its last page a3 repeats from a1 three times, then leaves to b1
        let now = stand()
        const on = toggleLinkRepeat(pickLinkSource(emptyLinkPick, 3, now).pick)
        // a page of another song, a later page and the exit among the repeated pages are no start and no exit
        expect(pickLinkEnd(on, 5, now)).toMatchObject({ pick: on, error: "invalid" })
        expect(pickLinkEnd(pickLinkEnd(on, 1, now).pick, 2, now)).toMatchObject({ error: "invalid" })
        const started = pickLinkEnd(on, 1, now).pick
        const whole = pickLinkEnd(started, 5, now).pick
        const result = confirmLinkRoute(setLinkDraft(whole, { total: 3 }), now, plannerOf(now))
        expect(result.error).toBeUndefined()
        // the start and the exit each get an identity of their own
        expect(result.save).toEqual({ 1: { sectionPageId: "n3" }, 3: { sectionRoutes: [{ id: "n1", to: "n2", repeat: { start: "n3", total: 3 } }] }, 5: { sectionPageId: "n2" } })
        write(result.save!)
        expect(stand().routes).toEqual([{ id: "n1", from: 3, to: 5, when: null, next: null, sourceLevels: null, targetLevels: null, repeat: { start: 1, total: 3, levels: null } }])
        // the same rule changed to leave to a page it repeats is refused by the helper at the confirm
        now = stand()
        const edited = pickLinkEnd(editLinkRoute(pickLinkSource(emptyLinkPick, 3, now).pick, "n1", now).pick, 2, now)
        expect(edited).toMatchObject({ error: "invalid" })
    })

    it("drops a pick when the pages, a label or a rule change under it, as an undo changes them", () => {
        const now = stand()
        const picked = pickLinkSource(emptyLinkPick, 2, now).pick
        // a label is changed: not the layout the pick was made on
        show.layouts.main.slides[0].children!.a3 = { sectionLabel: "chorus" }
        expect(pickLinkEnd(picked, 6, stand())).toMatchObject({ pick: emptyLinkPick, error: "stale" })
        show = stored() // the undo takes that label back
        // back among the pages and labels it was chosen among, the pick is good again
        expect(pickLinkEnd(picked, 6, stand())).not.toHaveProperty("error")
        // a rule is made elsewhere on the layout: the pick is dropped as well
        make(4, 1)
        expect(pickLinkEnd(picked, 6, stand())).toMatchObject({ pick: emptyLinkPick, error: "stale" })
        // a page leaves the song
        show = stored()
        show.slides.t1.children!.splice(1, 1) // a2 leaves the song
        expect(pickLinkEnd(picked, 6, stand())).toMatchObject({ pick: emptyLinkPick, error: "stale" })
    })

    it("keeps a pick through the same show copied again", () => {
        const picked = pickLinkSource(emptyLinkPick, 1, stand()).pick
        show = structuredClone(show)
        expect(stand().ground).toBe(picked.ground)
        expect(confirmLinkRoute(pickLinkEnd(picked, 6, stand()).pick, stand(), plannerOf(stand())).save).toEqual({ 6: { sectionPageId: "n2" }, 1: { sectionRoutes: [{ id: "n1", to: "n2" }] } })
    })
})
