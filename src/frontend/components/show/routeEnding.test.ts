import { describe, expect, it } from "vitest"
import type { SlideData } from "../../../types/Show"
import { endingOptions, endingSteps } from "./routeEnding"
import { defaultEnding } from "./pageLinkEditor"
import { endingPage, planRoute, routesOf, type Route, type Ending } from "./pageRoutes"
import { locate, selectPoint, songRoute } from "./routeNavigation"
import { playingRoutes, matchingRoute, resetSong } from "./routePlayback"
import { traceRoutes, missedRoutes } from "./routePreview"

const layout: SlideData[] = Array.from({ length: 22 }, (_, i) => ({ id: String(i), ...(i >= 10 && i <= 20 ? { parent: "9" } : {}), ...(i === 12 || i === 13 ? { sectionLabel: "pre_chorus", sectionLabel_4: "outro" } : {}) }))
const tags = ["custom:第一遍", "custom:第二遍", "custom:第三遍"]
const r = (id: string, from: number, to: number, extra: Partial<Route> = {}): Route => ({ id, from: from - 1, to: to - 1, when: null, next: null, sourceLevels: null, targetLevels: null, repeat: null, ...extra })
const prior = [r("a", 19, 11, { when: tags[0], next: tags[1] }), r("b", 21, 15, { when: tags[1], next: tags[2] }), r("c", 19, 20, { when: tags[2], repeat: { start: 14, total: 2, levels: null }, exit: "next" }), r("d", 19, 17, { visit: 4 })]
const end: Ending = { kind: "section", level: 4, label: "outro", page: 12, action: "song" }
const last = (ending: Ending = end) => r("e", 19, 13, { visit: 5, exit: "coda", ending })
const plan = (route: Route, locks: number[] = []) => {
    let n = 0
    return planRoute(layout, 18, null, route, locks, () => "ref" + ++n)
}
describe("performance endings", () => {
    it("the fifth arrival alone arms the coda, including after seeking", () => {
        const list = [...prior, last()]
        const trace = traceRoutes(layout, list, 9, tags)
        expect(trace.pages.slice(-8).map((i) => i + 1)).toEqual([18, 19, 17, 18, 19, 13, 14, 22])
        expect(trace.events[30]).toEqual({ from: 18, visit: 4, to: 16 })
        expect(trace.events[33]).toEqual({ from: 18, visit: 5, to: 12 })
        const path = songRoute(layout, list, 9, tags)
        expect(path.points.filter((p) => p.page === 18).map((p) => p.visits[18])).toEqual([1, 2, 3, 4, 5])
        expect(path.points.filter((p) => p.page === 13).map((p) => !!p.state.finale)).toEqual([false, false, true])
        const p = selectPoint(path, 35, path.points[0])!
        expect(locate(path, p)).toBe(35)
        expect(matchingRoute(playingRoutes(layout, list, p.state, 13, 1), 13, null)?.to).toBe(21)
        expect(resetSong(p.state, path.song!, path.own).finale).toBeUndefined()
    })
    it("preserves the chosen outer layer, separate from the inner band", () => {
        expect(defaultEnding(layout, 12, [4])).toEqual(end)
        expect(defaultEnding(layout, 12).label).toBe("pre_chorus")
        expect(endingOptions(layout, 12).bands.map((b) => b.level)).toEqual([0, 4])
    })
    it("moves the end with a resized band and refuses a lost or duplicate anchor", () => {
        const { edits, error } = plan(last())
        expect(error).toBeUndefined()
        const saved: SlideData[] = JSON.parse(JSON.stringify(layout.map((p, i) => ({ ...p, ...edits[i] }))))
        expect(routesOf(saved)[0].ending).toEqual(end)
        saved[14].sectionLabel_4 = "outro"
        const [updated] = routesOf(saved)
        expect(endingPage(saved, updated.to, updated.ending!)).toBe(14)
        expect(traceRoutes(saved, [...prior, updated], 9, tags).pages.slice(-4)).toEqual([12, 13, 14, 21])
        delete saved[12].sectionLabel_4
        expect(routesOf(saved)[0].to).toBeNull()
        saved[12].sectionLabel_4 = "outro"
        saved[13].sectionPageId = saved[12].sectionPageId
        expect(routesOf(saved)[0].to).toBeNull()
    })
    it("can end on a chosen occurrence after continuing through intervening repeats", () => {
        const steps = endingSteps(layout, prior, last(), tags)
        expect(steps.slice(0, 2)).toEqual([
            { order: 35, visit: 3, page: 12 },
            { order: 36, visit: 3, page: 13 }
        ])
        const target: Ending = { kind: "step", page: 13, visit: 3, action: "hold" }
        const path = songRoute(layout, [...prior, last(target)], 9, tags)
        expect(path.status).toBe("hold")
        expect(path.points).toHaveLength(36)
        expect(path.points[35].visits[13]).toBe(3)
        expect(locate(path, path.points[35])).toBe(35)
        const list = [r("jump", 11, 13, { exit: "coda", ending: { ...target, visit: 2 } }), r("repeat", 15, 13, { repeat: { start: 12, total: 2, levels: null } })]
        expect(traceRoutes(layout, list, 9, tags).pages).toEqual([9, 10, 12, 13, 14, 12, 13])
    })
    it("resolves the page after insertions and protects locked endpoints", () => {
        const route = last({ kind: "page", page: 13, action: "clear" })
        expect(plan(route, [13]).error).toBe("locked")
        const { edits } = plan(route)
        const saved: SlideData[] = JSON.parse(JSON.stringify(layout.map((p, i) => ({ ...p, ...edits[i] }))))
        saved.splice(13, 0, { id: "new", parent: "9" })
        expect(routesOf(saved)[0].ending?.page).toBe(14)
        expect(traceRoutes(layout, [...prior, route], 9, tags).status).toBe("clear")
    })
    it("an equivalent page exit is satisfied by the ending, but conflicts remain visible", () => {
        const same = r("same", 14, 22, { visit: 3, exit: "song" })
        const other = r("other", 14, 14, { visit: 3, exit: "hold" })
        const rules = [...prior, last(), same]
        const trace = traceRoutes(layout, rules, 9, tags)
        expect(trace.finals?.[35]).toEqual({ action: "song", label: "outro" })
        expect(missedRoutes(trace, rules)).toEqual([])
        expect(missedRoutes(trace, [...prior, last(), other])).toEqual([other])
    })
    it("manual mode stays at song end and does not enter the next song", () => {
        const path = traceRoutes(layout, [...prior, last({ kind: "manual", action: "song", page: 12 })], 9, tags)
        expect(path.status).toBe("hold")
        expect(path.at).toBe(20)
    })
})
