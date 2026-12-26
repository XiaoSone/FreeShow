import { describe, expect, it } from "vitest"
import type { SlideData } from "../../../types/Show"
import type { Route } from "./pageRoutes"
import { pageLinkInk, pageLinkKeeps, pageLinkPage, pageLinkStage, pageLinkView, type PageLinkKind } from "./pageLinkView"

// The tags of a page as pageRoutes.ts gives them: the level and the raw label, outermost first, a legacy "=" stripped.
function tagsOf(slide: SlideData) {
    return Object.keys(slide)
        .filter((key) => /^sectionLabel(_\d+)?$/.test(key))
        .sort((a, b) => Number((b.match(/_\d+/) || [])[0]?.slice(1) ?? 0) - Number((a.match(/_\d+/) || [])[0]?.slice(1) ?? 0))
        .map((key) => ({ level: Number((key.match(/_\d+/) || [])[0]?.slice(1) ?? 0), label: (slide as unknown as Record<string, string>)[key].replace(/^=/, "") }))
}

const slides = [{ id: "a" }, { id: "b" }, { id: "c" }, { id: "d", sectionLabel_1: "custom:第一遍", sectionLabel: "chorus" }, { id: "e", sectionLabel: "=verse" }, { id: "f" }, { id: "g", sectionLabel: "custom:桥段" }, { id: "h" }] as SlideData[]

const dictionary = {
    show: { section_goto: "Continue to", page_link_from: "From", page_link_missing: "Target page missing", route_back_to: "This time back to", route_exit: "Exit to" },
    groups: { chorus: "副歌", verse: "主歌" }
}

const route = (from: number, to: number | null, extra: Partial<Route> = {}): Route => ({ id: "r", from, to, when: null, next: null, sourceLevels: null, targetLevels: null, repeat: null, ...extra })
const view = (kind: PageLinkKind, from: number, to: number | null, extra: Partial<Route> = {}, options: { songName?: string; preview?: string; lap?: number } = {}, pages: SlideData[] = slides, words = dictionary) => pageLinkView(kind, route(from, to, extra), pages, tagsOf, words, options)
const source = (from: number, to: number | null, extra: Partial<Route> = {}, options = {}) => view("source", from, to, extra, options)

describe("page link view", () => {
    it("names the page a link lands on with its labels, outermost first", () => {
        expect(source(1, 3)).toMatchObject({ page: 3, number: "4", arrow: "→", back: false, outer: "第一遍", inner: "副歌", broken: false, button: true, from: "2", to: "4" })
        expect(source(1, 3).title).toBe("Continue to 4 · 第一遍 / 副歌")
    })

    it("tells a jump back by its arrow", () => {
        expect(source(6, 2).arrow).toBe("↶")
        expect(source(2, 2).arrow).toBe("→")
        // the arrow still tells the way once the page is gone
        expect(source(6, -3)).toMatchObject({ arrow: "↶", broken: true })
    })

    it("translates the labels with the groups of the dictionary and keeps a custom name", () => {
        expect(source(0, 4)).toMatchObject({ outer: "", inner: "主歌", title: "Continue to 5 · 主歌" })
        expect(source(0, 6)).toMatchObject({ outer: "", inner: "桥段" })
        // a label named on two levels is shown once
        const twice = [{ id: "a" }, { id: "b", sectionLabel_1: "chorus", sectionLabel: "chorus" }] as SlideData[]
        expect(view("source", 0, 1, {}, {}, twice)).toMatchObject({ outer: "", inner: "副歌" })
    })

    it("leaves an unlabelled page without a placeholder", () => {
        expect(source(0, 5)).toMatchObject({ outer: "", inner: "", number: "6", title: "Continue to 6" })
    })

    it("is broken without a page to land on, and never a button then", () => {
        for (const to of [null, undefined, -1, 8, 2.5, NaN]) {
            const shown = source(0, to as null)
            expect(shown).toMatchObject({ page: null, number: "", broken: true, button: false, to: undefined, outer: "", inner: "" })
            expect(shown.title).toBe("Target page missing")
        }
        expect(pageLinkPage(7, slides)).toBe(7)
        expect(pageLinkPage(null, slides)).toBeNull()
    })

    it("only jumps from a page that continues elsewhere, never from one a rule lands on", () => {
        expect(source(0, 5).button).toBe(true)
        expect(view("target", 0, 5).button).toBe(false)
    })

    it("names, on the page a rule lands on, the page it arrives from and the branch it arrives by", () => {
        const landing = view("target", 6, 3, { when: "custom:第一遍", sourceLevels: [1] })
        expect(landing).toMatchObject({ kind: "target", arrow: "↳", number: "7", page: 3, when: "第一遍", tags: "", button: false, from: "7", to: "4", title: "From 7 · 第一遍" })
        // every tag of the page it comes from where none were chosen in particular, the condition left out
        expect(view("target", 0, 3, { when: "custom:第一遍" }, {}, [{ id: "x", sectionLabel_1: "custom:第一遍", sectionLabel: "chorus" }, ...slides.slice(1)])).toMatchObject({ when: "第一遍", tags: "副歌" })
        expect(view("target", 1, 3)).toMatchObject({ when: "", tags: "", number: "2", title: "From 2" })
    })

    it("shows the pass a rule is conditional on and the other tags chosen of its page, to tell the branches of one page apart", () => {
        // the page carries 第一遍 and 副歌: a branch on the first pass shows both by default
        expect(source(3, 5, { when: "custom:第一遍" })).toMatchObject({ when: "第一遍", tags: "副歌", title: "Continue to 6 · 第一遍 · 副歌" })
        // only the pass, only the part, or nothing at all
        expect(source(3, 5, { when: "custom:第一遍", sourceLevels: [1] })).toMatchObject({ when: "第一遍", tags: "", title: "Continue to 6 · 第一遍" })
        expect(source(3, 5, { when: "custom:第一遍", sourceLevels: [0] })).toMatchObject({ when: "第一遍", tags: "副歌" })
        expect(source(3, 5, { when: "custom:第一遍", sourceLevels: [] })).toMatchObject({ when: "第一遍", tags: "", title: "Continue to 6 · 第一遍" })
        // a rule under another condition keeps the tag of its page beside it, and jumps back by its own arrow
        expect(source(3, 0, { when: "custom:第二遍", sourceLevels: [1] })).toMatchObject({ when: "第二遍", tags: "第一遍", number: "1", arrow: "↶", title: "Continue to 1 · 第二遍 · 第一遍" })
        // a tag that reads like the condition says nothing more, as one that reads as nothing at all
        expect(source(3, 5, { when: "chorus", sourceLevels: null })).toMatchObject({ when: "副歌", tags: "第一遍" })
        expect(view("source", 3, 5, { when: "custom:第一遍" }, {}, [{ id: "a" }, { id: "b" }, { id: "c" }, { id: "d", sectionLabel_1: "custom:第一遍", sectionLabel: "custom:", sectionLabel_2: "custom:副歌" }])).toMatchObject({ when: "第一遍", tags: "副歌" })
    })

    it("shows of the page it lands on the chosen names only", () => {
        expect(source(1, 3, { targetLevels: [0] })).toMatchObject({ outer: "", inner: "副歌", title: "Continue to 4 · 副歌" })
        expect(source(1, 3, { targetLevels: [1] })).toMatchObject({ outer: "", inner: "第一遍", title: "Continue to 4 · 第一遍" })
        expect(source(1, 3, { targetLevels: [] })).toMatchObject({ outer: "", inner: "", title: "Continue to 4" })
    })

    it("names the repeat of a rule: the page it comes back to and how often the section is sung", () => {
        const repeat = { start: 1, total: 3, levels: null }
        expect(source(0, 5, { repeat })).toMatchObject({ loop: "2", tally: "×3", arrow: "→", number: "6", title: "This time back to 2 · ×3 · Exit to → 6" })
        // while it is sung, the pass it is on out of them all
        expect(source(0, 5, { repeat }, { lap: 2 })).toMatchObject({ loop: "2", tally: "2/3", title: "This time back to 2 · 2/3 · Exit to → 6" })
        expect(source(0, 5, { repeat }, { lap: 1.9 })).toMatchObject({ tally: "1/3" })
        expect(source(0, 5, { repeat }, { lap: 0 })).toMatchObject({ tally: "×3" })
        // without a start there is nothing to come back to yet, and a broken exit still tells of it
        expect(source(0, 5, { repeat: { start: null, total: 2, levels: null } })).toMatchObject({ loop: "", tally: "×2", title: "Continue to 6 · ×2" })
        expect(source(5, null, { repeat })).toMatchObject({ broken: true, loop: "2", tally: "×3", number: "", title: "Target page missing · ↻ 2 ×3" })
        // and still names the tags of the page it leaves from
        expect(source(6, null, { repeat })).toMatchObject({ broken: true, tags: "桥段", title: "Target page missing · ↻ 2 ×3 · 桥段" })
        // a click goes back to the start until the last pass, and leaves on it; a broken one goes nowhere
        expect(source(0, 5, { repeat })).toMatchObject({ final: false, next: 1, start: "2", to: "6" })
        // on the last pass the click leaves, and that is what it says first
        expect(source(0, 5, { repeat }, { lap: 3 })).toMatchObject({ final: true, next: 5, tally: "3/3", title: "Continue to 6 · ↻ 2 3/3" })
        expect(source(0, 5, { repeat }, { lap: 9 })).toMatchObject({ final: true, next: 5 })
        expect(source(5, null, { repeat })).toMatchObject({ next: null })
        // the names chosen to be shown of the page it comes back to are always in the tooltip, after its number
        expect(source(0, 5, { repeat: { start: 3, total: 2, levels: [0] } }).title).toBe("This time back to 4 副歌 · ×2 · Exit to → 6")
        expect(source(0, 5, { repeat: { start: 3, total: 2, levels: null } }).title).toBe("This time back to 4 第一遍 / 副歌 · ×2 · Exit to → 6")
        expect(source(0, 5, { repeat: { start: 3, total: 2, levels: [] } }).title).toBe("This time back to 4 · ×2 · Exit to → 6")
    })

    it("adds the song and a single line of the page's text to what it says", () => {
        expect(source(0, 3, {}, { songName: "Amazing Grace", preview: "  Amazing grace\nhow sweet   the sound  " }).title).toBe("Continue to 4 · 第一遍 / 副歌 · Amazing Grace\nAmazing grace how sweet the sound")
        // a long text is cut, and an empty one leaves no line behind
        expect(source(0, 5, {}, { preview: "x".repeat(300) }).title.split("\n")[1]).toHaveLength(120)
        expect(source(0, 5, {}, { preview: " \n " }).title).toBe("Continue to 6")
    })

    it("says which page a link leaves from, and nothing for none", () => {
        expect(view("target", 4, 3).from).toBe("5")
        expect(view("target", -1, 3).from).toBeUndefined()
        // the page a rule lands on is the one its badge sits on, and the page it left from for a broken one
        expect(source(2, null).to).toBeUndefined()
    })
})

describe("page link names", () => {
    // One page with these labels, the outermost first.
    function page(...labels: string[]) {
        const slide: SlideData & Record<string, string> = { id: "b" }
        labels.forEach((label, i) => {
            const level = labels.length - 1 - i
            slide[level ? `sectionLabel_${level}` : "sectionLabel"] = label
        })
        return slide
    }
    const named = (labels: string[], groups = dictionary.groups) => view("source", 0, 1, {}, {}, [{ id: "a" }, page(...labels)], { ...dictionary, groups })
    const zh = { verse: "主歌", chorus: "副歌" }
    const en = { verse: "Verse", chorus: "Chorus" }

    it("keeps the innermost label as the inner name where an outer one repeats it", () => {
        expect(named(["custom:主歌", "custom:第一遍", "custom:主歌"])).toMatchObject({ outer: "主歌 / 第一遍", inner: "主歌" })
        // a name that comes back after another one stays where it was, for the tooltip
        expect(named(["custom:主歌", "custom:第一遍", "custom:主歌"]).title).toBe("Continue to 2 · 主歌 / 第一遍 / 主歌")
        expect(named(["custom:主歌", "custom:第一遍", "custom:第二遍", "custom:主歌"])).toMatchObject({ outer: "主歌 / 第一遍 / 第二遍", inner: "主歌" })
        expect(named(["custom:主歌", "custom:第一遍", "custom:第二遍", "custom:第一遍"]).title).toBe("Continue to 2 · 主歌 / 第一遍 / 第二遍 / 第一遍")
    })

    it("shows a name that repeats right after itself only once", () => {
        expect(named(["custom:主歌", "custom:副歌", "custom:副歌"])).toMatchObject({ outer: "主歌", inner: "副歌", title: "Continue to 2 · 主歌 / 副歌" })
        expect(named(["custom:主歌", "custom:主歌", "custom:副歌"])).toMatchObject({ outer: "主歌", inner: "副歌" })
        // the same name on every level is one name, the inner one
        expect(named(["custom:主歌", "custom:主歌", "custom:主歌"])).toMatchObject({ outer: "", inner: "主歌", title: "Continue to 2 · 主歌" })
    })

    it("keeps three names that differ, in their order", () => {
        expect(named(["custom:主歌", "custom:第一遍", "custom:副歌"])).toMatchObject({ outer: "主歌 / 第一遍", inner: "副歌", title: "Continue to 2 · 主歌 / 第一遍 / 副歌" })
    })

    it("compares names as they read in the language in use, so a preset and a custom name that read the same are one", () => {
        // 主歌 is a custom name here, and also what the preset verse reads as in Chinese
        expect(named(["custom:主歌", "verse"], zh)).toMatchObject({ outer: "", inner: "主歌", title: "Continue to 2 · 主歌" })
        expect(named(["custom:主歌", "verse"], en)).toMatchObject({ outer: "主歌", inner: "Verse", title: "Continue to 2 · 主歌 / Verse" })
        expect(named(["verse", "custom:主歌", "chorus"], zh)).toMatchObject({ outer: "主歌", inner: "副歌" })
        expect(named(["verse", "custom:主歌", "chorus"], en)).toMatchObject({ outer: "Verse / 主歌", inner: "Chorus" })
        // a preset that reads like a name further out is a name that comes back: it stays
        expect(named(["verse", "custom:第一遍", "custom:主歌"], zh)).toMatchObject({ outer: "主歌 / 第一遍", inner: "主歌" })
    })

    it("leaves out a name that reads as nothing, so that the names around it are next to each other", () => {
        expect(named(["custom:主歌", "custom:", "custom:主歌"])).toMatchObject({ outer: "", inner: "主歌" })
        expect(named(["custom:主歌", "custom:", "custom:副歌"])).toMatchObject({ outer: "主歌", inner: "副歌" })
    })
})

describe("page link stages", () => {
    // widths in pixels at a gap of 4: arrow 12, page 7, dot 4, outer 36, inner 24
    const plain = { warn: 0, arrow: 12, page: 7, dot: 4, outer: 36, inner: 24 }
    const whole = 12 + 7 + 4 + 36 + 24 + 4 * 4 // 99
    const names = 12 + 7 + 4 + 24 + 3 * 4 // 59: the jump, the page and the inner name
    const jump = 12 + 7 + 4 // 23
    const least = 21 // the least piece of the inner name that still says something
    const stage = (parts: Parameters<typeof pageLinkStage>[1], room: number) => pageLinkStage("source", parts, 4, room, least)

    it("shows everything that fits", () => {
        expect(stage(plain, whole)).toBe(0)
        expect(stage(plain, 10000)).toBe(0)
    })

    it("gives up the outer names", () => {
        expect(stage(plain, whole - 1)).toBe(1)
        expect(stage(plain, whole - 35 + 0.5)).toBe(1)
        // the same parts without the outer names: nothing is given up that is not there
        expect(stage({ warn: 0, arrow: 12, page: 7, dot: 4, inner: 24 }, names)).toBe(0)
    })

    it("cuts the inner name while a piece of it still fits, and keeps the jump and the page", () => {
        expect(stage(plain, names - 1)).toBe(1)
        expect(stage(plain, names - 24 + least)).toBe(1)
        expect(stage(plain, names - 24 + least - 1)).toBe(3)
        expect(stage(plain, jump)).toBe(3)
    })

    it("is left with the page alone", () => {
        expect(stage(plain, jump - 1)).toBe(5)
        expect(stage(plain, 0)).toBe(5)
        // nothing is left to leave out but the arrow
        expect(stage({ warn: 0, arrow: 12, page: 7 }, jump - 1)).toBe(5)
    })

    it("keeps the condition and the loop of a rule once its other tags and the names have gone", () => {
        // when 30, tags 36, loop arrow 12, loop 7, tally 16, then the arrow, the page and the inner name
        const branch = { when: 30, tags: 36, loopArrow: 12, loop: 7, tally: 16, warn: 0, arrow: 12, page: 7, dot: 4, inner: 24 }
        const all = 30 + 36 + 12 + 7 + 16 + 12 + 7 + 4 + 24 + 8 * 4 // 180
        const kept = 30 + 12 + 7 + 16 + 12 + 7 + 4 + 24 + 7 * 4 // 140: without the other tags
        const bare = 30 + 12 + 7 + 16 + 12 + 7 + 5 * 4 // 104: the condition, the loop and the page
        const loop = 12 + 7 + 16 + 12 + 7 + 4 * 4 // 70: the loop and the page
        expect(stage(branch, all)).toBe(0)
        // the other tags go first, then the names, then the condition
        expect(stage(branch, all - 1)).toBe(2)
        expect(stage(branch, kept - 1)).toBe(2) // the inner name cut, while a piece of it fits
        expect(stage(branch, kept - 24 + least - 1)).toBe(3)
        expect(stage(branch, bare)).toBe(3)
        expect(stage(branch, bare - 1)).toBe(4)
        expect(stage(branch, loop)).toBe(4)
        expect(stage(branch, loop - 1)).toBe(5)
    })

    it("keeps, for a repeat that still goes round, the loop and its start to the last, and never an arrow to the page it leaves to", () => {
        // loop arrow 12, loop 7, tally 16, arrow 12, page 7
        const parts = { loopArrow: 12, loop: 7, tally: 16, warn: 0, arrow: 12, page: 7 }
        const whole = 12 + 7 + 16 + 12 + 7 + 4 * 4 // 70
        // no name and no condition is there to give up: the first rung is the whole of it
        expect(pageLinkStage("source", parts, 4, whole, 0, true)).toBe(0)
        // with the exit gone there is no stage between: the loop and its start are kept alone
        expect(pageLinkStage("source", parts, 4, whole - 1, 0, true)).toBe(5)
        expect(pageLinkKeeps("source", 5, true)).toEqual(["loopArrow", "loop"])
        // a rule on its last pass, or one without a repeat, ends on its page alone, and never leaves a loop number beside it
        expect(pageLinkKeeps("source", 5)).toEqual(["page"])
        expect(pageLinkStage("source", parts, 4, whole - 1, 0)).toBe(5)
        // the complete summary, and the stages before it, are the same either way
        expect(pageLinkKeeps("source", 4, true)).toEqual(["loopArrow", "loop", "tally", "arrow", "page"])
        expect(pageLinkKeeps("source", 3, true)).toEqual(["when", "loopArrow", "loop", "tally", "arrow", "page"])
        expect(pageLinkKeeps("source", 0, true)).toEqual(["when", "tags", "loopArrow", "loop", "tally", "arrow", "page", "dot", "outer", "inner"])
        // a landing mark never keeps a loop, and a stage past the ladder is its last
        expect(pageLinkKeeps("target", 3)).toEqual(["page"])
        expect(pageLinkKeeps("target", 0)).not.toContain("loop")
        // @ts-expect-error Deliberately pass an out-of-range stage to verify the runtime fallback.
        expect(pageLinkKeeps("source", 9)).toEqual(["page"])
    })

    it("lets a landing mark give up the tags a rule arrives by, then its condition, before the page it comes from", () => {
        const parts = { warn: 0, arrow: 12, page: 7, when: 30, tags: 36 }
        const landing = (room: number) => pageLinkStage("target", parts, 4, room, least)
        expect(landing(97)).toBe(0)
        expect(landing(96)).toBe(1)
        expect(landing(57)).toBe(1)
        expect(landing(56)).toBe(2)
        expect(landing(23)).toBe(2)
        expect(landing(22)).toBe(3)
    })
})

describe("page link ink", () => {
    it("is dark on a light accent and white on a dark one, however the color is written", () => {
        expect(pageLinkInk("#90caf9")).toBe("#101926")
        expect(pageLinkInk("#f0f0ff")).toBe("#101926")
        expect(pageLinkInk("rgb(144, 202, 249)")).toBe("#101926")
        expect(pageLinkInk("rgb(51 55 72)")).toBe("#ffffff")
        expect(pageLinkInk("#1976d2")).toBe("#ffffff")
        expect(pageLinkInk("#333748")).toBe("#ffffff")
        expect(pageLinkInk("rgba(16, 25, 38, 0.9)")).toBe("#ffffff")
    })

    it("falls back to the ink of the default accent for a color it cannot read", () => {
        expect(pageLinkInk("")).toBe("#101926")
        expect(pageLinkInk("color-mix(in srgb, red, blue)")).toBe("#101926")
    })
})
