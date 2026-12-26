import { describe, it, expect } from "vitest"
import type { SlideData } from "../../../types/Show"
import type { Route } from "./pageRoutes"
import { emptyRouteState } from "./routePlayback"
import { locate, navigationKey, previousPoint, selectPoint, songRoute } from "./routeNavigation"

const layout: SlideData[] = Array.from({ length: 10 }, (_, i) => ({ id: "p" + i, ...(i > 0 && i < 9 ? { parent: "p0" } : {}) }))
const rule = (id: string, extra: Partial<Route>): Route => ({ id, from: 8, to: 3, sourceLevels: null, targetLevels: null, when: null, next: null, repeat: null, ...extra })
const one = "custom:第一遍",
    two = "custom:第二遍"
const passes = [rule("a", { when: one, next: two }), rule("b", { when: two, repeat: { start: 5, total: 2, levels: null }, to: 9 })]
const count = [rule("a", { visit: 1 }), rule("b", { visit: 2, to: 5 })]
const song = (rules: Route[]) => songRoute(layout, rules, 0, [one, two])
describe("live route navigation", () => {
    it.each([
        ["pass and lap", passes],
        ["arrival", count]
    ] as const)("distinguishes every occurrence by %s", (_, rules) => {
        const path = song(rules)
        expect(path.points.map((p) => p.page + 1)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 4, 5, 6, 7, 8, 9, 6, 7, 8, 9])
        expect(path.status).toBe("outside")
        path.points.forEach((point, i) => {
            expect(locate(path, point)).toBe(i)
            const selected = selectPoint(path, i, path.points[path.points.length - 1])
            expect(locate(path, selected!)).toBe(i)
            expect(previousPoint([], path, point)).toEqual(path.points[i - 1] ?? null)
        })
    })
    it("follows actual history after a manual skip, retaining the earlier occurrence", () => {
        const path = song(passes)
        const before = path.points[6],
            after = selectPoint(path, 16, before)!
        expect(before.page).toBe(after.page)
        expect(locate(path, previousPoint([path.points[2], before], path, after)!)).toBe(6)
        expect(locate(path, after)).toBe(16)
    })
    it("does not match an incompatible pass, or guess the first occurrence", () => {
        const path = song(passes)
        const state = emptyRouteState()
        state.passes["p0#0"] = "custom:第三遍"
        const point = { page: 6, state, visits: {} }
        expect(locate(path, point)).toBe(-1)
        expect(previousPoint([], path, point)).toBeNull()
        expect(selectPoint(path, 19, point)).toBeNull()
    })
    it("distinguishes the same slide on three successive laps", () => {
        const path = song([rule("single", { repeat: { start: 8, total: 3, levels: null }, to: 9 })])
        expect(path.points.slice(8).map((p) => locate(path, p))).toEqual([8, 9, 10])
        expect(previousPoint([], path, path.points[10])?.state.laps.single).toBe(2)
    })
    it("restores only this song when choosing a step", () => {
        const path = song(count)
        const state = { passes: { "p9#0": two }, laps: { x: 2 }, seats: { x: 9 } }
        const point = { page: 8, state, visits: { 8: 3, 9: 2 } }
        const restored = selectPoint(path, 9, point)!
        expect(restored.state).toEqual(state)
        expect(restored.visits).toEqual({ 8: 1, 9: 2 })
        expect(point.visits[8]).toBe(3)
    })
    it("separates an explicit jump into the initial pass from the original visit", () => {
        const path = song([rule("loop", { when: one, next: one })])
        expect(path.status).toBe("loop")
        expect(locate(path, path.points[9])).toBe(9)
        expect(locate(path, path.points[3])).toBe(3)
    })
    it("never offers the duplicate loop sentinel as a step", () => {
        const path = song([rule("loop", {})])
        expect(path.status).toBe("loop")
        expect(path.points).toHaveLength(9)
    })
    it("invalidates history on edits and skips disabled pages", () => {
        const changed = layout.map((s, i) => (i === 3 ? { ...s, disabled: true } : s))
        expect(navigationKey(changed)).not.toBe(navigationKey(layout))
        expect(navigationKey([...layout].reverse())).not.toBe(navigationKey(layout))
        expect(navigationKey([...layout, { id: "q", sectionRoutes: [] }])).not.toBe(navigationKey(layout))
        expect(songRoute(changed, [], 0, []).points.some((p) => p.page === 3)).toBe(false)
    })
})
