import type { SlideData } from "../../../types/Show"
import { groupLayout } from "./groupLayout"
import { passOrder as ordinal } from "./pageLinkEditor"
import { nextEnabled, routeTags, type Route } from "./pageRoutes"
import { emptyRouteState, finaleRule, enteredSong, firstPass, matchingRoute, passOf, passOrder, playingRoutes, playbackAt, takeRoute, type RouteState } from "./routePlayback"

export type Visits = Record<number, number>

// An arrival and a lap are independent. Keep real counts in the snapshots;
// only cycle detection may merge counts beyond the last defined branch.
export function arrival(visits: Visits, page: number, routes: Route[]): Visits {
    if (!routes.some((r) => (r.from === page && r.visit !== undefined) || (r.ending?.kind === "step" && r.ending.page === page))) return visits
    return { ...visits, [page]: (visits[page] ?? 0) + 1 }
}

export function passOptions(layout: SlideData[], pages: number[], own: Route[], repeats: string[]) {
    const used = new Set(own.flatMap((r) => [r.when, r.next]))
    return passOrder(pages, (i) => routeTags(layout[i]).map((t) => t.label), own, repeats).filter((tag) => ordinal(tag) !== null || used.has(tag))
}

export function suggestPass(layout: SlideData[], from: number, to: number | null, when: string | null) {
    const n = when && ordinal(when)
    if (!n || to === null || to >= from || !layout[to]) return null
    const tags = routeTags(layout[to]).filter((t) => ordinal(t.label) === n + 1)
    return tags.length === 1 ? tags[0].label : null
}

export type RoutePoint = { page: number; state: RouteState; visits: Visits }
export type VisitEvent = { from: number; visit: number; to: number | null; clear?: boolean }
export type Trace = { finals?: Record<number, { label?: string; action: string }>; events: Record<number, VisitEvent>; pages: number[]; status: "end" | "manual" | "clear" | "loop" | "hold" | "broken" | "limit" | "outside"; at?: number; cycle?: number; jumps: number; used: string[] }
export function visitLimits(routes: Route[]) {
    const maxima: Visits = {}
    for (const r of routes) {
        if (r.visit) maxima[r.from] = Math.max(r.visit, maxima[r.from] || 0)
        if (r.ending?.kind === "step" && r.ending.visit) maxima[r.ending.page] = Math.max(r.ending.visit, maxima[r.ending.page] || 0)
    }
    return maxima
}

export function traceRoutes(layout: SlideData[], routes: Route[], start: number, repeats: string[], all = false, record?: (point: RoutePoint) => void, landed?: (route: Route) => void): Trace {
    const groups = groupLayout(layout)
    const result: Trace = { events: {}, pages: [], status: "end", jumps: 0, used: [] }
    const maxima = visitLimits(routes)
    const seen = new Map<string, number>()
    const first = groups.find((group) => group.includes(start)) || []
    let visits: Visits = {}
    let state = emptyRouteState()
    let i: number | null = layout[start]?.disabled ? nextEnabled(layout, start) : start
    const songInfo = new Map<number, { pages: number[]; song: string | null; routes: Route[]; pass: string | null }>()
    for (const pages of groups) {
        const entry = enteredSong(groups, layout, routes, pages[0])
        const info = { ...entry, pages, pass: firstPass(passOptions(layout, pages, entry.routes, repeats), entry.routes) }
        for (const page of pages) songInfo.set(page, info)
    }
    const indefinite = routes.filter((r) => r.continuous)
    const turns: number[] = []
    while (i !== null && layout[i]) {
        if (result.pages.length >= 1024) return { ...result, status: "limit" }
        if (!all && !first.includes(i)) return { ...result, pages: [...result.pages, i], status: "outside" }
        state = playbackAt(state, i)
        visits = arrival(visits, i, routes)
        const counters = Object.keys(maxima).map((k) => Math.min(visits[+k] || 0, maxima[+k] + 1))
        // An unlimited repeat has no changing exit threshold. Keep visit
        // conditions distinguishable but collapse identical later laps.
        const laps = { ...state.laps }
        for (const r of indefinite) if (state.seats[r.id] === r.from) laps[r.id] = 2
        const key = JSON.stringify([i, { ...state, laps }, counters])
        const cycle = seen.get(key)
        if (cycle !== undefined) return { ...result, status: turns.some((at) => at >= cycle) ? "manual" : "loop", cycle, at: i, pages: [...result.pages, i] }
        // Capture only playable occurrences, excluding the exit sentinel and loop warning.
        record?.({ page: i, state, visits })
        seen.set(key, result.pages.length)
        result.pages.push(i)
        const info = songInfo.get(i)!
        const route: Route | null = matchingRoute(state.finale ? playingRoutes(layout, routes, state, i, visits[i] || 1) : info.routes, i, passOf(state, info.song, info.pass), visits[i] || 1, state)
        if (!route) {
            i = nextEnabled(layout, i)
            continue
        }
        const end = state.finale && !routes.includes(route) ? finaleRule(routes, state)?.ending : null
        if (end && route.exit) {
            const equivalent = info.routes.find((r) => !r.manual && !r.repeat && r.visit === visits[i!] && r.visit !== undefined && r.from === i && r.exit === route.exit && r.to === route.to)
            if (equivalent) result.used.push(equivalent.from + "." + equivalent.id)
            result.finals ??= {}
            result.finals[result.pages.length - 1] = { label: end.label, action: route.exit }
        }
        result.used.push(route.from + "." + route.id)
        const jump = takeRoute(state, route, songInfo.get(route.to ?? i) ?? info, { sourceRoutes: info.routes, linearPages: (route.exit === "finish" || route.exit === "coda") && route.to !== null ? songInfo.get(route.to)?.pages : info.pages })
        if (!jump || !layout[jump.to] || layout[jump.to].disabled) return { ...result, status: "broken", at: i }
        if (route.continuous) turns.push(result.pages.length - 1)
        if (route.visit === visits[i] && route.visit !== undefined) result.events[result.pages.length - 1] = { from: i, visit: route.visit, ...(jump.final && route.exit === "clear" ? { clear: true, to: null } : { to: jump.final && route.exit === "hold" ? null : jump.to }) }
        if (jump.final && route.exit === "clear") return { ...result, status: "clear", at: i }
        if (jump.final && route.exit === "hold") return { ...result, status: "hold", at: i }
        if (jump.final) landed?.(route)
        state = jump.state
        result.jumps++
        i = jump.to
    }
    return result
}

// Unused automatic branches in this particular simulation. A truncated
// preview cannot establish that a rule was missed.
export function missedRoutes(trace: Trace, routes: Route[], scope?: number[]) {
    if (trace.status === "limit" || trace.status === "broken" || trace.status === "manual") return []
    const used = new Set(trace.used)
    return routes.filter((r) => !r.manual && (!scope || scope.includes(r.from)) && !used.has(r.from + "." + r.id))
}

export function traceRuns(pages: number[], layout?: SlideData[], events: Trace["events"] = {}, finals: Trace["finals"] = {}) {
    const runs: { start: number; end: number }[] = []
    for (const [i, page] of pages.entries()) {
        const last = runs[runs.length - 1]
        if (last && !finals[i - 1] && !events[i - 1] && page === last.end + 1 && (!layout || (layout[page]?.parent && layout[page].parent === layout[last.end]?.parent && layout[page].sectionLabel === layout[last.end].sectionLabel))) last.end = page
        else runs.push({ start: page, end: page })
    }
    return runs
}
