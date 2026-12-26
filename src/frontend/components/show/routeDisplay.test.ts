import { describe, expect, it } from "vitest"
import type { SlideData } from "../../../types/Show"
import { routeDestination, routeSegments } from "./routeDisplay"
import { songRoute } from "./routeNavigation"
import { routeBadges } from "./routePlayback"
import type { Route } from "./pageRoutes"

const slides: SlideData[] = [{ id: "a", sectionStyles: { chorus: { color: "#ffb633", pattern: "double" }, verse: { color: "#101323", pattern: "solid" } } }, { id: "b", parent: "a", sectionLabel: "verse" }, { id: "c", parent: "a", sectionLabel: "chorus" }, { id: "d", parent: "a", sectionLabel: "chorus" }, { id: "e" }]
const groups = { verse: "主歌", chorus: "副歌", outro: "尾声" }
const path = songRoute(slides, [], 0, [])
const rule: Route = { id: "r", from: 3, to: 4, when: null, next: null, sourceLevels: null, targetLevels: null, repeat: { start: 1, total: 3, levels: null }, continuous: true }
const badge = (route: Route) => routeBadges([route], 3, null, path.points[3].state, slides.length)[0]

describe("route display", () => {
    it("keeps repeated page numbers attached to their own step and visit", () => {
        const pages = [0, 1, 2, 3, 2, 3, 1, 4]
        const runs = routeSegments(slides, pages, { events: { 3: { from: 3, visit: 4, to: 2 }, 5: { from: 3, visit: 5, to: 1 } }, finals: { 6: { label: "outro", action: "song" } } }, groups, "标题")
        expect(runs.flatMap((r) => r.pages)).toEqual(pages)
        expect(runs.map((r) => [r.start, r.end, r.name, r.ordinal, r.direction, r.event?.visit])).toEqual([
            [0, 0, "标题", 1, "normal", undefined],
            [1, 1, "主歌", 1, "normal", undefined],
            [2, 3, "副歌", 1, "normal", 4],
            [4, 5, "副歌", 2, "back", 5],
            [6, 6, "尾声", 1, "back", undefined],
            [7, 7, "标题", 1, "skip", undefined]
        ])
        expect(runs[4].final?.action).toBe("song")
        expect(runs[1].ink).toContain("color-mix")
        expect(runs[3].ink).toBe("#ffb633")
    })
    it("preserves a jump even if the next slide is adjacent and in the same section", () => {
        const runs = routeSegments(slides, [2, 3], { events: { 0: { from: 2, visit: 2, to: 3 } } }, groups, "")
        expect(runs.map((r) => r.pages)).toEqual([[2], [3]])
        expect(routeSegments(slides, [], { events: {} }, undefined, "")).toEqual([])
    })
    it("uses the actual return and the armed exit instead of guessing from the current number", () => {
        expect(routeDestination(path, 3, slides, badge(rule), false)).toEqual({ page: 1 })
        expect(routeDestination(path, 3, slides, badge(rule), true)).toEqual({ page: 4 })
        for (const exit of ["hold", "clear"] as const) expect(routeDestination(path, 3, slides, badge({ ...rule, exit }), true)).toEqual({ action: exit })
    })
    it("avoids promising an invalid landing or guessing when off route", () => {
        expect(routeDestination(path, -1, slides, badge(rule), false)).toEqual({})
        expect(routeDestination(path, 3, slides, { ...badge(rule), broken: true }, false)).toEqual({ warning: "route_nav_broken" })
        const disabled = slides.map((s, i) => ({ ...s, disabled: i === 1 }))
        expect(routeDestination(path, 3, disabled, badge(rule), false)).toEqual({ warning: "route_nav_broken" })
    })
    it("shows the scheduled step, next song or warning when there is no matched rule", () => {
        expect(routeDestination(path, 1, slides, undefined, false)).toEqual({ page: 2 })
        expect(routeDestination(path, 3, slides, undefined, false)).toEqual({ page: 4 })
        expect(routeDestination({ ...path, status: "limit" }, 3, slides, undefined, false)).toEqual({ warning: "route_nav_limit" })
    })
})
