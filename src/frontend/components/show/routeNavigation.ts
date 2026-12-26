import type { SlideData } from "../../../types/Show"
import { groupLayout } from "./groupLayout"
import { linkGround } from "./pageLinkEditor"
import type { Route } from "./pageRoutes"
import { enteredSong, finishedRepeat, firstPass, lapOf, passOf, resetSong } from "./routePlayback"
import { passOptions, visitLimits, traceRoutes, type RoutePoint } from "./routePreview"

// Ignore UI-only changes, including the current lock selection. Disabled pages and
// song boundaries affect the route even if every slide id stays in the same place.
export function navigationKey(layout: SlideData[]) {
    return JSON.stringify([linkGround(layout, []), layout.map((s) => [s.parent || "", !!s.disabled])])
}

export function songRoute(layout: SlideData[], routes: Route[], start: number, repeats: string[]) {
    const points: RoutePoint[] = []
    const groups = groupLayout(layout)
    const pages = groups.find((g) => g[0] === start) ?? []
    const { song, routes: own } = enteredSong(groups, layout, routes, start)
    const initial = firstPass(passOptions(layout, pages, own, repeats), own)
    const trace = traceRoutes(layout, routes, start, repeats, false, (point) => points.push(point))
    return { points, pages, song, own, initial, finals: trace.finals, events: trace.events, status: trace.status }
}
export type SongRoute = ReturnType<typeof songRoute>

// The same number may be in several runs. Compare playback context, never
// pick the first occurrence by page number when the live context is different.
export function locate(route: SongRoute, current: RoutePoint) {
    const { points, own, song, initial } = route
    const pass = passOf(current.state, song, initial)
    const maxima = visitLimits(own)
    const count = (p: RoutePoint, i: number) => Math.min(p.visits[i] ?? 0, maxima[i] + 1)
    const visited = Object.keys(maxima).map(Number)
    const lap = (p: RoutePoint, r: Route) => Math.min(lapOf(p.state, r), r.continuous ? 2 : Infinity)
    let fallback = -1
    for (const [i, p] of points.entries()) {
        if (p.state.finale?.from !== current.state.finale?.from || p.state.finale?.id !== current.state.finale?.id || visited.some((i) => count(current, i) !== count(p, i))) continue
        if (!!p.state.linear !== !!current.state.linear || p.page !== current.page || passOf(p.state, song, initial) !== pass) continue
        if (own.some((r) => finishedRepeat(current.state, r) !== finishedRepeat(p.state, r) || lap(current, r) !== lap(p, r))) continue
        // A loop may explicitly enter the initial pass. Its displayed name is
        // unchanged, but the entry and the original visit are distinct steps.
        if (!song || p.state.passes[song] === current.state.passes[song]) return i
        fallback = i
    }
    return fallback
}

// A click chooses an occurrence, including its pass and counters, without
// resetting other songs. Snapshots are immutable and shared between steps.
export function selectPoint(route: SongRoute, at: number, current: RoutePoint): RoutePoint | null {
    const p = route.points[at]
    if (!p || !route.song) return null
    const state = resetSong(current.state, route.song, route.own)
    if (p.state.finale) state.finale = p.state.finale
    if (p.state.linear) state.linear = p.state.linear
    if (p.state.finished) state.finished = [...(state.finished ?? []), ...p.state.finished]
    const visits = { ...current.visits }
    for (const page of route.pages) delete visits[page]
    Object.assign(visits, p.visits)
    Object.assign(state.passes, p.state.passes)
    Object.assign(state.laps, p.state.laps)
    Object.assign(state.seats, p.state.seats)
    return { page: p.page, state, visits }
}

export function previousPoint(history: RoutePoint[], route: SongRoute | null, current: RoutePoint) {
    if (history.length) return history[history.length - 1]
    if (!route) return null
    return selectPoint(route, locate(route, current) - 1, current)
}
