import { describe, expect, it } from "vitest"
import type { SlideData } from "../../../types/Show"
import { exitPage, planRoute, routesOf, type Route, type ExitMode } from "./pageRoutes"
import { emptyRouteState, matchingRoute, playbackAt, takeRoute, resetSong } from "./routePlayback"
import { locate, songRoute } from "./routeNavigation"
import { traceRoutes } from "./routePreview"

const slides: SlideData[] = Array.from({ length: 8 }, (_, i) => ({ id: String(i), ...(i % 5 ? { parent: i < 5 ? "0" : "5" } : {}) }))
const route = (from: number, to: number, options: Partial<Route> = {}): Route => ({ from, to, id: "r" + from, when: null, next: null, repeat: null, targetLevels: null, sourceLevels: null, ...options })
const put = (r: Route) => {
    let id = 0
    const plan = planRoute(slides, r.from, null, r, [], () => "id" + ++id)
    expect(plan.error).toBeUndefined()
    return slides.map((s, i) => ({ ...s, ...plan.edits[i] }) as SlideData)
}
const repeating = route(3, 5, { exit: "song", continuous: true, repeat: { start: 1, total: 2, levels: null } })
describe("operator and scheduled endings", () => {
    it.each<[ExitMode, number]>([
        ["linear", 4],
        ["song", 5],
        ["finish", 2],
        ["clear", 3],
        ["hold", 3]
    ])("saves %s on the fifth arrival", (exit, to) => {
        const saved = put(route(3, to, { exit, visit: 5 }))
        const rules = routesOf(JSON.parse(JSON.stringify(saved)))
        expect(rules[0]).toMatchObject({ to, exit, visit: 5 })
        expect(rules[0].error).toBeUndefined()
        expect(matchingRoute(rules, 3, null, 4)).toBeNull()
        expect(matchingRoute(rules, 3, null, 5)).toBe(rules[0])
        const trace = traceRoutes(saved, [...rules, route(3, 1)], 0, [])
        expect(trace.pages.filter((i) => i === 3).length).toBe(exit === "finish" ? 6 : 5)
        expect(trace.status).toBe(["clear", "hold"].includes(exit) ? exit : "outside")
    })
    it("bypasses the rest of the song but not a branch in the next song", () => {
        const list = [route(1, 2, { exit: "linear" }), route(2, 0), route(5, 7)]
        expect(traceRoutes(slides, list, 0, [], true).pages).toEqual([0, 1, 2, 3, 4, 5, 7])
        const held = playbackAt(emptyRouteState(), 2, [0, 1, 2, 3, 4])
        expect(matchingRoute(list, 2, null, 1, held)).toBeNull()
        expect(playbackAt(held, 5).linear).toBeUndefined()
        expect(resetSong(held, "0", list).linear).toBeUndefined()
    })
    it("a selected page resumes in order in the destination song", () => {
        const list = [route(2, 5, { exit: "finish" }), route(5, 7)]
        expect(traceRoutes(slides, list, 0, [], true).pages).toEqual([0, 1, 2, 5, 6, 7])
    })
    it("an intentional wait can be left even after many laps", () => {
        const stored = put(repeating)
        const [r] = routesOf(stored)
        expect(r.continuous).toBe(true)
        const path = songRoute(stored, [r], 0, [])
        expect(path.status).toBe("manual")
        const destination = { song: "5", routes: [] }
        let state = emptyRouteState()
        for (let lap = 1; lap <= 12; lap++) {
            const jump = takeRoute(state, r, destination)!
            expect(jump).toMatchObject({ lap, final: false, to: 1 })
            state = jump.state
            expect(locate(path, { state, page: 1, visits: {} })).toBeGreaterThan(0)
        }
        expect(takeRoute(state, r, destination, { now: true })).toMatchObject({ to: 5, final: true, lap: 13 })
    })
    it("an explicit arrival still overrides an indefinite loop", () => {
        const trace = traceRoutes(slides, [repeating, route(3, 5, { exit: "song", visit: 5 })], 0, [])
        expect(trace.status).toBe("outside")
        expect(trace.pages.filter((i) => i === 3)).toHaveLength(5)
    })
    it("derives song titles on reorder and refuses a missing next song", () => {
        const saved = put(repeating)
        saved.splice(5, 0, { id: "extra", parent: "0" })
        expect(routesOf(saved)[0].to).toBe(6)
        saved[6].disabled = true
        expect(routesOf(saved)[0].error).toBe("missing")
        expect(exitPage(slides, 7, "song", 1)).toBeNull()
        expect(exitPage(slides, 7, "linear", 1)).toBeNull()
    })
    it("rejects a continuous flag without a repeat and ambiguous exit options", () => {
        for (const options of [{ continuous: true }, { exit: "bogus" as ExitMode }, { exit: "song" as const, next: "custom:once" }]) {
            expect(planRoute(slides, 2, null, route(2, 4, options), [], () => "id").error).toBe("invalid")
        }
    })
})
