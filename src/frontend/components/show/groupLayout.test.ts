import { describe, expect, it } from "vitest"
import { formatSection, groupLayout, parseSection, sectionJoinTargets, sectionKey, sectionMarks, sectionRuns, sectionValue } from "./groupLayout"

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

    it("keeps the section whole with one caption and a line that turns into an arrow", () => {
        const values = [undefined, "verse", "verse", "verse", undefined, "=verse", "=verse", "chorus"]
        const { bands, links } = sectionMarks(values, 8)
        expect(bands[1]).toMatchObject({ label: "verse", range: "2–7", title: true, start: true, end: false, linked: true })
        expect(bands[3]).toMatchObject({ end: false, open: true })
        expect(bands[4]).toBeNull()
        expect(bands[5]).toMatchObject({ label: "verse", range: "2–7", title: false, start: false, joined: true })
        expect(bands[6]).toMatchObject({ end: true, linked: true })
        expect(bands[7]).toMatchObject({ label: "chorus", linked: false })
        expect(links).toEqual([null, { label: "verse" }, { label: "verse" }, { label: "verse" }, { label: "verse", named: true, arrow: true }, { label: "verse" }, { label: "verse" }, null])
    })

    it("leaves sections apart when the label repeats without a join", () => {
        const { bands, links } = sectionMarks(["verse", "verse", "chorus", "verse"], 4)
        expect(bands.map((m) => m && [m.label, m.range, m.joined, m.linked])).toEqual([
            ["verse", "1–2", false, false],
            ["verse", "1–2", false, false],
            ["chorus", "", false, false],
            ["verse", "", false, false]
        ])
        expect(links.every((link) => link === null)).toBe(true)
    })

    it("ignores a join that has no earlier run with the same label", () => {
        const { bands, links } = sectionMarks(["=verse", "=verse"], 5)
        expect(bands.every((band) => band && !band.joined && !band.linked)).toBe(true)
        expect(links.every((link) => link === null)).toBe(true)
    })

    it("follows the line across rows and names the page it lands on", () => {
        const values = ["verse", "verse", undefined, "=verse", "=verse", undefined, undefined, undefined, undefined]
        const { bands, links } = sectionMarks(values, 3)
        expect(bands[1]).toMatchObject({ end: false, open: true })
        expect(links[2]).toEqual({ label: "verse", named: true, page: 4, arrow: true })
        expect(bands[3]).toMatchObject({ start: true, title: true, continuation: true, joined: false })
        expect(links[3]).toEqual({ label: "verse" })
        expect(links[4]).toEqual({ label: "verse" })
        expect(links[5]).toBeNull()
    })

    it("keeps every run of a section on the same range", () => {
        const values = ["verse", undefined, "=verse", undefined, "=verse"]
        const { bands, links } = sectionMarks(values, 8)
        expect(bands.filter(Boolean).map((band) => band!.range)).toEqual(["1–5", "1–5", "1–5"])
        expect(links.map((link) => link && [link.named ? (link.page ?? "same row") : "", !!link.arrow])).toEqual([
            ["", false],
            ["same row", true],
            ["", false],
            ["same row", true],
            ["", false]
        ])
    })

    it("skips a gap tile that carries another caption", () => {
        const { links } = sectionMarks(["verse", "chorus", "=verse"], 8)
        expect(links).toEqual([{ label: "verse" }, { label: "verse", arrow: true }, { label: "verse" }])
    })
})

describe("joining from the toolbar", () => {
    it("offers the runs that start in the selection and have an earlier run with the same label", () => {
        const values = ["verse", "verse", "chorus", "=verse", "verse"]
        expect(sectionJoinTargets(values, [0, 1])).toEqual([])
        expect(sectionJoinTargets(values, [2])).toEqual([])
        expect(sectionJoinTargets(values, [4])).toEqual([])
        expect(sectionJoinTargets(values, [3, 4])).toEqual([{ from: 3, to: 4, label: "verse", joined: true, head: 0, indexes: [3, 4] }])
    })
})
