import { describe, expect, it } from "vitest"
import type { SlideData } from "../../../types/Show"
import type { Route } from "./pageRoutes"
import { traceRoutes, missedRoutes, traceRuns } from "./routePreview"
import { locate, selectPoint, songRoute, previousPoint } from "./routeNavigation"
import { followKey, matchingRoute, passOf, routeBadges, resetSong } from "./routePlayback"

const tags = ["custom:第一遍", "custom:第二遍", "custom:第三遍"]
const layout: SlideData[] = Array.from({ length: 22 }, (_, i) => ({ id: String(i), ...(i >= 10 && i <= 20 ? { parent: "9" } : {}) }))
const rule = (id: string, from: number, to: number, options: Partial<Route>): Route => ({ id, from: from - 1, to: to - 1, next: null, when: null, repeat: null, sourceLevels: null, targetLevels: null, ...options })
const rules = [rule("first", 19, 11, { when: tags[0], next: tags[1] }), rule("repeat", 19, 20, { when: tags[2], repeat: { start: 14, total: 2, levels: null }, exit: "next" }), rule("fourth", 19, 17, { visit: 4 }), rule("second", 21, 15, { when: tags[1], next: tags[2] })]
const guards = { following: true, held: false, editing: false, ended: true, repeat: false }
const preview = (list: Route[]) => traceRoutes(layout, list, 9, tags)

describe("arrival branches inside repeats", () => {
    it("takes 19 → 17 on arrival four and advances to 20 on five", () => {
        const route = songRoute(layout, rules, 9, tags)
        const hits = route.points.filter((p) => p.page === 18)
        expect(hits.map((p) => p.visits[18])).toEqual([1, 2, 3, 4, 5])
        expect(
            preview(rules)
                .pages.slice(-8)
                .map((i) => i + 1)
        ).toEqual([18, 19, 17, 18, 19, 20, 21, 22])
        expect(route.points.map((p) => p.page)).toEqual(preview(rules).pages.slice(0, -1))
        expect(route.status).toBe("outside")
    })

    it("the player, key and preview agree at each visit, including after seek and undo", () => {
        const path = songRoute(layout, rules, 9, tags)
        const last = path.points[33]
        const expected = ["first", undefined, "repeat", "fourth", undefined]
        for (const [i, n] of [9, 18, 25, 30, 33].entries()) {
            const p = selectPoint(path, n, last)!
            expect(locate(path, p)).toBe(n)
            const pass = passOf(p.state, path.song, path.initial)
            expect(followKey(rules, p.page, pass, guards, p.visits[p.page], p.state).route?.id).toBe(expected[i])
            expect(routeBadges(rules, p.page, pass, p.state, layout.length, p.visits[p.page]).find((b) => b.match)?.route.id).toBe(expected[i])
        }
        expect(previousPoint([path.points[30]], path, path.points[31])).toEqual(path.points[30])
        expect(previousPoint([], path, path.points[31])).toEqual(path.points[30])
        expect(matchingRoute(rules, 18, tags[2], 5, last.state)).toBeNull()
        expect(matchingRoute(rules, 18, tags[2], 5, resetSong(last.state, path.song!, path.own))?.id).toBe("repeat")
    })
    it("labels the exact step and warns only about unused automatic rules", () => {
        const path = preview(rules)
        expect(path.events).toEqual({ 30: { visit: 4, from: 18, to: 16 } })
        expect(missedRoutes(path, rules)).toEqual([])
        const unused = rule("too-late", 19, 15, { visit: 6 })
        const list = [...rules, unused, rule("manual", 19, 14, { manual: true }), rule("other", 1, 3, { visit: 3 })]
        expect(missedRoutes(preview(list), list, [18, 20])).toEqual([unused])
        expect(missedRoutes({ ...path, status: "limit" }, list)).toEqual([])
        expect(traceRuns([1, 2, 3], undefined, { 1: { from: 2, to: 3, visit: 1 } })).toEqual([
            { start: 1, end: 2 },
            { start: 3, end: 3 }
        ])
    })
    it("same-page repeat counts each arrival, prioritizes visit 3 and then retires", () => {
        const list = [rule("solo", 19, 20, { repeat: { start: 18, total: 3, levels: null } }), rule("third", 19, 18, { visit: 3 })]
        const path = songRoute(layout, list, 9, [])
        expect(path.points.filter((p) => p.page === 18).map((p) => p.visits[18])).toEqual([1, 2, 3, 4])
        expect(path.points.slice(-7).map((p) => p.page + 1)).toEqual([19, 19, 19, 18, 19, 20, 21])
    })
    it("detects an endless return even while counting arrivals past the final condition", () => {
        const list = [rule("once", 19, 17, { visit: 1 }), rule("always", 19, 15, {})]
        expect(preview(list).status).toBe("loop")
    })
})
