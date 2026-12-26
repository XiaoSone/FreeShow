import { describe, expect, it } from "vitest"
import type { SlideData } from "../../../types/Show"
import { sectionLinkInnerText, sectionLinkText, sectionChains, sectionRows, sectionStyle, sectionContrast, sectionLevels, formatSection, groupLayout, innerCapLength, parseSection, sectionJoinTargets, sectionKey, sectionMarks, sectionRuns, sectionValue } from "./groupLayout"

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

describe("joined sections", () => {
    it("stores a join in the label value and reads it back", () => {
        expect(parseSection("=custom:Verse 2")).toEqual({ label: "custom:Verse 2", joined: true })
        expect(parseSection("verse")).toEqual({ label: "verse", joined: false })
        expect(parseSection(undefined)).toEqual({ label: undefined, joined: false })
        expect(formatSection("verse", true)).toBe("=verse")
        expect(formatSection("verse", false)).toBe("verse")
    })

    it("keeps the section whole with one range and a line that turns into an arrow", () => {
        const values = [undefined, "verse", "verse", "verse", undefined, "=verse", "=verse", "chorus"]
        const { bands, links } = sectionMarks(values, 8)
        expect(bands[1]).toMatchObject({ label: "verse", range: "2–7", title: true, start: true, end: false })
        expect(bands[3]?.end).toBe(false)
        expect(bands[4]).toBeNull()
        expect(bands[5]).toMatchObject({ label: "verse", range: "2–7", title: true, start: false, entry: 4 })
        expect(bands[6]?.end).toBe(true)
        expect(links).toEqual([{ label: "verse", from: 3, to: 5, page: 6, lane: 0 }])
    })

    it("leaves repetitions independent until explicitly connected", () => {
        const { bands, links } = sectionMarks(["verse", "verse", "chorus", "verse"], 4)
        expect(bands.map((b) => b?.range)).toEqual(["1–2", "1–2", "", ""])
        expect(links).toEqual([])
    })

    it("ignores a missing source", () => {
        expect(sectionMarks(["=verse", "=verse"], 5).links).toEqual([])
    })

    it("keeps the destination across wraps and zoom, including column one", () => {
        for (const cols of [2, 3, 5, 10]) {
            const m = sectionMarks(["verse", "verse", undefined, "=verse", "=verse"], cols, 11)
            const rows = sectionRows([m], cols, 5, 28)
            expect(rows.flatMap((r) => r[0].segments).every((s) => s.page === 14 && s.stop > s.at)).toBe(true)
            expect(m.bands[3]?.entry).toBe(12)
            expect(m.bands[3]?.title).toBe(true)
            expect(m.bands[3]?.start).toBe(cols === 3)
        }
    })

    it("names the page an inner band returns from, without adding a cap there", () => {
        const values = ["verse", undefined, "=verse", undefined, "=verse"]
        const inner = sectionMarks(values, 5, 10)
        const outer = sectionMarks(values, 5, 10, [], 1)
        // Only the captions of the inner band change. Its range, continuity, entry pages and caps are the outer band's.
        const shape = (m: typeof inner) => m.bands.map((b) => b && [b.range, b.continuation, b.entry, b.start, b.end, b.outgoing])
        expect(shape(inner)).toEqual(shape(outer))
        expect(inner.bands.map((b) => b?.title)).toEqual([true, undefined, true, undefined, true])
        expect(outer.bands.map((b) => b?.title)).toEqual([true, undefined, false, undefined, false])
        expect(inner.bands[2]).toMatchObject({ label: "verse", range: "10–14", title: true, continuation: true, entry: 10, start: false, end: false })
    })

    it("keeps every run on the same absolute range, including multiple gaps", () => {
        const { bands, links } = sectionMarks(["verse", undefined, "=verse", undefined, "=verse"], 8)
        expect(bands.filter(Boolean).map((b) => b?.range)).toEqual(["1–5", "1–5", "1–5"])
        expect(links.map((l) => l.page)).toEqual([3, 5])
    })

    it("keeps an independent named arrow over a different caption", () => {
        const { bands, links } = sectionMarks(["verse", "chorus", "=verse"], 8)
        expect(bands[1]?.label).toBe("chorus")
        expect(links).toEqual([{ label: "verse", from: 0, to: 2, page: 3, lane: 0 }])
    })

    it("separates crossing arrows and recycles lanes for disjoint jumps", () => {
        const m = sectionMarks(["verse", "chorus", "=verse", "=chorus", "bridge", undefined, "=bridge"], 8)
        expect(m.links.map((l) => [l.label, l.lane])).toEqual([
            ["verse", 0],
            ["chorus", 1],
            ["bridge", 0]
        ])
        const rows = sectionRows([sectionMarks([], 8), m], 8, 7, 28)
        expect(rows[0][0].below).toBe(68)
    })

    it("connects different labels without merging their ranges, including adjacent slides", () => {
        const slides = [{ id: "a" }, { id: "b", sectionAnchor: "v" }, { id: "c", sectionSources: { 0: "v" } }, { id: "d" }]
        const values = ["verse", "verse", "chorus", "chorus"]
        const m = sectionMarks(values, 4, 12, slides)
        expect(m.bands.map((b) => b?.range)).toEqual(["12–13", "12–13", "14–15", "14–15"])
        expect(m.bands[2]).toMatchObject({ title: true, start: true, entry: 13, continuation: false })
        expect(m.links[0]).toMatchObject({ label: "verse", destination: "chorus", from: 1, to: 2, page: 14 })
        expect(sectionLinkText(m.links[0], { verse: "主歌", chorus: "副歌" })).toBe("主歌 → 副歌 · 14")
        expect(sectionMarks(values, 4, 12).links).toHaveLength(0)
        expect(sectionRows([m], 2, 4, 28)[0][0].segments[0].page).toBe(14)
    })
    it("prefers a previous matching source but allows the operator to choose a different label", () => {
        const runs = sectionChains(["verse", "bridge", "verse"])
        const [target] = sectionJoinTargets(runs, [2])
        expect(target.sources.map((s) => s.label)).toEqual(["verse", "bridge"])
        expect(target.preferred.label).toBe("verse")
        expect(sectionJoinTargets(runs, [1])[0].preferred.label).toBe("verse")
    })
    it("follows a chain of different destinations across a gap", () => {
        const slides = [{ id: "a", sectionAnchor: "a" }, { id: "b" }, { id: "c", sectionSources: { 0: "a" }, sectionAnchor: "c" }, { id: "d", sectionSources: { 0: "c" } }]
        const m = sectionMarks(["verse", undefined, "chorus", "custom:全体"], 2, 10, slides)
        expect(m.links.map((l) => [l.destination, l.page])).toEqual([
            ["chorus", 12],
            ["custom:全体", 13]
        ])
        expect(m.bands.map((b) => b?.title)).toEqual([true, undefined, true, true])
    })

    it("pins an explicit source despite intervening repetitions and never falls back after deletion", () => {
        const values = ["verse", undefined, "verse", undefined, "=verse"]
        const slides = [{ id: "a", sectionAnchor: "p" }, { id: "b" }, { id: "c" }, { id: "d" }, { id: "e", sectionSources: { 0: "p" } }]
        expect(sectionMarks(values, 5, 1, slides).links[0].from).toBe(0)
        expect(sectionMarks(values.slice(1), 5, 1, slides.slice(1)).links).toHaveLength(0)
        expect(sectionMarks(values, 5, 1, slides, 1).links[0].from).toBe(2)
    })
})

describe("the inner tag an outer continuation lands on", () => {
    // An outer band that breaks off after page 5 and resumes on page 7, over inner bands of its own.
    const slides: SlideData[] = [
        { id: "a", sectionLabel_1: "custom:第一遍", sectionLabel: "verse" },
        { id: "b", sectionLabel_1: "custom:第一遍", sectionLabel: "custom:间奏" },
        { id: "c", sectionLabel: "break" },
        { id: "d", sectionLabel_1: "=custom:第一遍", sectionLabel: "=chorus" },
        { id: "e", sectionLabel_1: "=custom:第一遍", sectionLabel: "bridge" }
    ]
    const values = slides.map((slide) => sectionValue(slide, 1))
    const marks = (song: SlideData[] = slides, level = 1) =>
        sectionMarks(
            song.map((slide) => sectionValue(slide, level)),
            8,
            4,
            song,
            level
        )

    it("is read from the first page of the destination alone, not from the source or its neighbours", () => {
        const m = marks()
        expect(m.links).toEqual([{ label: "custom:第一遍", from: 1, to: 3, lane: 0, page: 7, innerLabel: "chorus" }])
        expect(sectionLinkText(m.links[0], { chorus: "副歌" })).toBe("第一遍 → 7 · 副歌")
        expect(
            sectionRows([m], 2, 5, 28)
                .flatMap((r) => r[0].segments)
                .map((s) => [s.innerLabel, s.page])
        ).toEqual([
            ["chorus", 7],
            ["chorus", 7]
        ])
    })

    it("is omitted when the page it lands on carries no inner tag, whatever the pages around it say", () => {
        for (const sectionLabel of [undefined, "", "="]) {
            const [link] = marks([
                { id: "a", sectionLabel_1: "pass", sectionLabel: "verse" },
                { id: "b", sectionLabel: "break" },
                { id: "c", sectionLabel_1: "=pass", sectionLabel },
                { id: "d", sectionLabel_1: "=pass", sectionLabel: "chorus" }
            ]).links
            expect(link).toEqual({ label: "pass", from: 0, to: 2, lane: 0, page: 6 })
            expect("innerLabel" in link).toBe(false)
            expect(sectionLinkText(link, { chorus: "副歌" })).toBe("pass → 6")
        }
    })

    it("is never added to the continuations of an inner band", () => {
        const [link] = marks([{ id: "a", sectionLabel: "verse", sectionLabel_1: "pass" }, { id: "b" }, { id: "c", sectionLabel: "=verse", sectionLabel_1: "=pass" }], 0).links
        expect(link).toEqual({ label: "verse", from: 0, to: 2, lane: 0, page: 6 })
        expect("innerLabel" in link).toBe(false)
    })

    it("comes from the innermost level, whichever outer level continues", () => {
        const song: SlideData[] = [{ id: "a", sectionLabel_2: "part", sectionLabel_1: "pass", sectionLabel: "verse" }, { id: "b", sectionLabel_2: "part" }, { id: "c" }, { id: "d", sectionLabel_2: "=part", sectionLabel_1: "=pass", sectionLabel: "custom:副歌" }]
        for (const [level, name] of [
            [1, "pass"],
            [2, "part"]
        ] as const) {
            const [link] = marks(song, level).links
            expect(link.innerLabel).toBe("custom:副歌")
            expect(sectionLinkText(link)).toBe(`${name} → 7 · 副歌`)
        }
    })

    it("follows a named destination and is not repeated once that name is shown", () => {
        const landing = (destination: string, sectionLabel: string) => marks([{ id: "a", sectionAnchor: "p", sectionLabel_1: "custom:第一遍" }, { id: "b", sectionLabel_1: "custom:第一遍" }, { id: "gap" }, { id: "c", sectionSources: { 1: "p" }, sectionLabel_1: destination, sectionLabel }]).links[0]
        expect(landing("custom:尾声", "chorus")).toEqual({ label: "custom:第一遍", destination: "custom:尾声", innerLabel: "chorus", from: 1, to: 3, lane: 0, page: 7 })
        expect(sectionLinkText(landing("custom:尾声", "chorus"), { chorus: "副歌" })).toBe("第一遍 → 尾声 · 7 · 副歌")
        expect(sectionLinkText(landing("custom:尾声", "custom:尾声"), { chorus: "副歌" })).toBe("第一遍 → 尾声 · 7")
        expect(sectionLinkText(landing("outro", "custom:尾声"), { outro: "尾声" })).toBe("第一遍 → 尾声 · 7")
        expect(sectionLinkText(landing("outro", "outro"))).toBe("第一遍 → outro · 7")
    })

    it("is not repeated when the returning band already carries that name", () => {
        const [link] = marks([{ id: "a", sectionLabel_1: "chorus" }, { id: "b" }, { id: "c", sectionLabel_1: "=chorus", sectionLabel: "chorus" }, { id: "d", sectionLabel_1: "=chorus", sectionLabel: "chorus" }]).links
        expect(link.innerLabel).toBe("chorus") // the tag is kept, the text does not say it twice
        expect(sectionLinkText(link, { chorus: "副歌" })).toBe("副歌 → 6")
    })

    it("stays when only the source carries that name, whatever the label spelling", () => {
        // The tag at the target is what the operator jumps to, so it is compared with the target alone.
        const jumping = (label: string, destination: string, innerLabel: string) => marks([{ id: "a", sectionAnchor: "p", sectionLabel_1: label }, { id: "b", sectionLabel_1: label }, { id: "gap" }, { id: "c", sectionSources: { 1: "p" }, sectionLabel_1: destination, sectionLabel: innerLabel }]).links[0]
        const groups = { verse: "主歌", outro: "尾声" }
        for (const [label, innerLabel] of [
            ["verse", "verse"],
            ["verse", "custom:主歌"],
            ["custom:主歌", "verse"],
            ["custom:主歌", "custom:主歌"]
        ] as const) {
            expect(sectionLinkText(jumping(label, "custom:尾声", innerLabel), groups)).toBe("主歌 → 尾声 · 7 · 主歌")
        }
        // A custom label and a preset that read the same are the same name.
        expect(sectionLinkText(jumping("verse", "outro", "custom:尾声"), groups)).toBe("主歌 → 尾声 · 7")
        expect(sectionLinkText(jumping("verse", "custom:尾声", "outro"), groups)).toBe("主歌 → 尾声 · 7")
        expect(sectionLinkText(jumping("verse", "custom:尾声", "outro"))).toBe("verse → 尾声 · 7 · outro")
    })

    it("is offered to the interface on its own: translated, no separator, empty when absent or already named", () => {
        const [link] = marks().links
        expect(sectionLinkInnerText(link, { chorus: "副歌" })).toBe("副歌")
        expect(sectionLinkInnerText(link)).toBe("chorus")
        expect(sectionLinkInnerText({ ...link, innerLabel: undefined })).toBe("")
        expect(sectionLinkInnerText({ ...link, innerLabel: "custom:第一遍" })).toBe("") // the returning band already says it
        expect(sectionLinkInnerText({ ...link, innerLabel: "custom:第一遍" }, { chorus: "副歌" })).toBe("")
        const named = { ...link, destination: "outro" }
        expect(sectionLinkInnerText({ ...named, innerLabel: "custom:尾声" }, { outro: "尾声" })).toBe("")
        expect(sectionLinkInnerText({ ...named, innerLabel: "outro" }, { outro: "尾声" })).toBe("")
        expect(sectionLinkInnerText({ ...named, innerLabel: "chorus" }, { outro: "尾声" })).toBe("chorus")
        expect(sectionLinkInnerText({ ...named, innerLabel: "custom:第一遍" })).toBe("第一遍") // the source's name, still the tag at the target
    })

    it("leaves identifiers without an inner tag as they were", () => {
        expect(sectionLinkText({ label: "verse", from: 0, to: 2, lane: 0, page: 6 }, { verse: "主歌" })).toBe("主歌 → 6")
        expect(sectionLinkText({ label: "custom:主歌", innerLabel: "custom:主歌", from: 0, to: 2, lane: 0, page: 6 })).toBe("主歌 → 6")
    })

    it("reads the slides without changing them", () => {
        const frozen = slides.map((slide) => Object.freeze({ ...slide }))
        const before = JSON.stringify(frozen)
        const labels = frozen.map((slide) => sectionValue(slide, 1))
        sectionRows([sectionMarks(labels, 3, 4, frozen, 1)], 3, 5, 28)
        expect(JSON.stringify(frozen)).toBe(before)
        expect(labels).toEqual(values)
    })
})

describe("editing section levels", () => {
    it("includes whole runs selected from the middle and offers every available source", () => {
        const runs = sectionChains(["verse", undefined, "verse", undefined, "verse", "verse"])
        expect(sectionJoinTargets(runs, [0, 1])).toEqual([])
        const [target] = sectionJoinTargets(runs, [5])
        expect(target.indexes).toEqual([4, 5])
        expect(target.sources.map((s) => s.from)).toEqual([0, 2])
    })
    it("restores sparse extra levels without inventing bands", () => {
        const slide = { id: "one", sectionLabel_4: "chorus" }
        expect(sectionLevels([slide], 5)).toEqual([5, 4, 1, 0])
        expect(sectionValue(slide, 4)).toBe("chorus")
    })
    it("recognizes custom label families and validates overrides", () => {
        expect(sectionContrast("#141623")).toBe("#ffffff")
        expect(sectionContrast("#ffbb45")).toBe("#101926")
        expect(sectionStyle("custom:副歌1")).toEqual(sectionStyle("chorus"))
        expect(sectionStyle("custom:副歌2").color).not.toEqual(sectionStyle("chorus").color)
        const style = { color: "#00ffaa", pattern: "double" }
        expect(sectionStyle("verse", { verse: style })).toEqual(style)
        expect(sectionStyle("verse", { verse: { ...style, color: "invalid" } })).toEqual(sectionStyle("verse"))
    })
})

describe("the caps of the inner band under the thumbnails", () => {
    // The tips stop this far short of the thumbnail, in the room the marker leaves above the band.
    const clearance = 4

    it("follow the width of the thumbnails and the density: about 10 at five columns", () => {
        expect(innerCapLength(222, 28)).toBe(10)
        expect(innerCapLength(222, 22)).toBe(8)
        expect(innerCapLength(222, 34)).toBe(12)
        // A narrow thumbnail gets short caps, a wide one long ones, by the same rule.
        expect(innerCapLength(150, 28)).toBe(7)
        expect(innerCapLength(300, 28)).toBe(14)
    })

    it("are whole pixels from 6 to 14, whatever the pane and the density", () => {
        for (const density of [22, 28, 34]) {
            let previous = innerCapLength(20, density)
            for (let width = 21; width <= 1200; width += 1) {
                const cap = innerCapLength(width, density)
                expect(Number.isInteger(cap)).toBe(true)
                expect(cap).toBeGreaterThanOrEqual(6)
                expect(cap).toBeLessThanOrEqual(14)
                // Wider thumbnails never get shorter caps.
                expect(cap).toBeGreaterThanOrEqual(previous)
                previous = cap
            }
        }
        // Ten columns of a narrow pane: no stubs. Two columns: no poles.
        expect(innerCapLength(80, 22)).toBe(6)
        expect(innerCapLength(600, 34)).toBe(14)
    })

    it("keep their tips and the pointer of the live page clear of the thumbnail", () => {
        // Even the shortest caps leave the pointer, which starts 2px below the thumbnail and is 7px tall, above the band.
        expect(6 + clearance).toBeGreaterThanOrEqual(2 + 7)
        // Until the pane is measured the caps take the size of five columns, so its rows do not move once it is.
        expect(innerCapLength(0, 28)).toBe(10)
        expect(innerCapLength(222, 28)).toBe(10)
    })
})
