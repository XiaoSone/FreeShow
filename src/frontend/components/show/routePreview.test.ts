import { describe, it, expect } from "vitest"
import type { SlideData } from "../../../types/Show"
import { planRoute, routesOf, type Route } from "./pageRoutes"
import { traceRoutes, traceRuns, arrival, passOptions, suggestPass } from "./routePreview"
import { emptyRouteState, followKey, matchingRoute, routeBadges } from "./routePlayback"

const one = "custom:第一遍",
    two = "custom:第二遍"
const slides: SlideData[] = Array.from({ length: 10 }, (_, i) => ({ id: "page" + i, sectionPageId: "id" + i, ...(i > 0 && i < 9 ? { parent: "page0", sectionLabel: i < 5 ? "verse" : "chorus", sectionLabel_1: one } : {}), ...(i >= 3 && i < 9 ? { sectionLabel_2: two } : {}) }))
const route = (extra: Partial<Route> = {}): Route => ({ id: "direct", from: 8, to: 3, sourceLevels: null, targetLevels: null, when: null, next: null, repeat: null, ...extra })
const repeat = { start: 5, total: 2, levels: [0] }
const guards = { following: true, held: false, editing: false, ended: true, repeat: false }
const trace = (rules: Route[]) => traceRoutes(slides, rules, 0, [one, two])
const add = (layout: SlideData[], draft: Route) => {
    const plan = planRoute(layout, 8, null, draft, [], () => "r" + (layout[8].sectionRoutes?.length || 0))
    expect(plan.error).toBeUndefined()
    return layout.map((page, index) => ({ ...page, ...plan.edits[index] }))
}
describe("route ordering and preview", () => {
    it("round trips unlabelled visits and several manual choices via section edits", () => {
        let layout: SlideData[] = slides.map(({ id, parent, sectionPageId }) => ({ id, parent, sectionPageId }))
        for (const r of [route({ visit: 1 }), route({ visit: 2, to: 5 }), route({ manual: true }), route({ manual: true, to: 1 })]) layout = add(layout, r)
        const rules = routesOf(layout)
        expect(rules.map((r) => r.error)).toEqual([undefined, undefined, undefined, undefined])
        expect(traceRoutes(layout, rules, 0, []).pages).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 3, 4, 5, 6, 7, 8, 5, 6, 7, 8, 9])
        expect(planRoute(layout, 8, null, route({ visit: 2 }), [], () => "x").error).toBe("conflict")
    })
    it("the preview and live player both prefer visit then pass then fallback", () => {
        const rules = [route({ manual: true }), route({ to: 1 }), route({ when: one, to: 2 }), route({ visit: 1, to: 5 })]
        for (const [pass, visit, page] of [
            [one, 1, 5],
            [two, 1, 5],
            [one, 2, 2],
            [two, 3, 1]
        ] as const) {
            expect(followKey(rules, 8, pass, guards, visit).route?.to).toBe(page)
            expect(routeBadges(rules, 8, pass, emptyRouteState(), 10, visit).find((b) => b.match)?.to).toBe(page)
        }
        expect(matchingRoute([rules[0]], 8, null)).toBeNull()
    })
    it("reports an endless return and finds the exit with pass change and counted chorus", () => {
        const first = route({ when: one }),
            second = route({ when: two, id: "two", to: 9, repeat })
        expect(trace([first, second]).status).toBe("loop")
        expect(suggestPass(slides, 8, 3, one)).toBe(two)
        const t = trace([{ ...first, next: two }, second])
        expect(t.status).toBe("outside")
        expect(t.pages.slice(8)).toEqual([8, 3, 4, 5, 6, 7, 8, 5, 6, 7, 8, 9])
        expect(t.jumps).toBe(3)
        expect(traceRuns(t.pages, slides).map((b) => [b.start, b.end])).toEqual([
            [0, 0],
            [1, 4],
            [5, 8],
            [3, 4],
            [5, 8],
            [5, 8],
            [9, 9]
        ])
    })
    it("uses pass names without ordinary verse and chorus labels", () => {
        expect(passOptions(slides, [1, 2, 3, 4, 5, 6, 7, 8], [], [one, two])).toEqual([one, two])
    })
    it("every arrival counts and a visit-triggered repeat keeps its exit", () => {
        const r = route({ visit: 1, repeat, to: 9 })

        expect(arrival({ 8: 1 }, 8, [r])).toEqual({ 8: 2 })
        expect(trace([{ ...r, to: 2 }, { ...route({ id: "exit", from: 2, visit: 2, to: 9 }) }]).pages.slice(8)).toEqual([8, 5, 6, 7, 8, 2, 9])
    })
    it("can end at the source without a self jump", () => {
        const rules = routesOf(add(slides, route({ repeat, exit: "hold", to: 8 })))
        expect(trace(rules)).toMatchObject({ status: "hold", at: 8, jumps: 1 })
        expect(trace(rules).pages.slice(8)).toEqual([8, 5, 6, 7, 8])
    })
    it("resolves a normal exit again after insertion and skips disabled pages", () => {
        const layout = add(slides, route({ repeat, exit: "next", to: 9 }))
        layout.splice(9, 0, { id: "disabled", disabled: true }, { id: "new" })
        expect(routesOf(layout)[0].to).toBe(10)
    })
    it("missing exits, disabled destinations and duplicate conditions never fall through", () => {
        expect(
            traceRoutes(
                slides.map((s, i) => ({ ...s, disabled: i === 3 })),
                [route()],
                0,
                []
            ).status
        ).toBe("broken")
        const layout = add(slides, route({ visit: 1 }))
        layout[8].sectionRoutes!.push({ id: "other", to: "id4", visit: 1 })
        expect(routesOf(layout).every((r) => r.error === "conflict")).toBe(true)
        expect(trace(routesOf(layout)).status).toBe("broken")
    })
    it.each([0, 1.5, -1, Number.MAX_SAFE_INTEGER + 1])("refuses visit %s", (visit) => {
        expect(planRoute(slides, 8, null, route({ visit }), [], () => "x").error).toBe("invalid")
    })
})
