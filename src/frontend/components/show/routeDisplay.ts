import type { SlideData } from "../../../types/Show"
import { groupLayout, parseSection, sectionContrast, sectionStyle, sectionText } from "./groupLayout"
import { nextEnabled, staysHere, type ExitMode } from "./pageRoutes"
import { traceRuns, type Trace } from "./routePreview"
import type { SongRoute } from "./routeNavigation"
import type { RouteBadge } from "./routePlayback"

// The preview and live navigator share the same sections. Offset is a performance
// step, never a slide index. A later occurrence can have a different name and exit.
export function routeSegments(layout: SlideData[], pages: number[], trace: Pick<Trace, "events" | "finals">, groups: Record<string, string> | undefined, title: string) {
    const titles: number[] = []
    for (const song of groupLayout(layout)) for (const i of song) titles[i] = song[0]
    const seen = new Map<string, number>()
    let offset = 0
    return traceRuns(pages, layout, trace.events, trace.finals).map((run) => {
        const start = offset
        offset += run.end - run.start + 1
        const end = offset - 1
        const owner = titles[run.start]
        const final = trace.finals?.[end]
        const event = trace.events[end]
        const label = final?.label || parseSection(layout[run.start]?.sectionLabel).label
        const name = label ? sectionText(label, groups) : owner === run.start ? title : ""
        const key = owner + "\n" + name
        const ordinal = (seen.get(key) ?? 0) + 1
        seen.set(key, ordinal)
        const color = label ? sectionStyle(label, layout[owner]?.sectionStyles).color : ""
        const ink = !color ? "var(--text)" : sectionContrast(color) === "#ffffff" ? "color-mix(in srgb, " + color + " 40%, var(--text))" : color
        const direction = !start || pages[start - 1] + 1 === run.start ? "normal" : pages[start - 1] >= run.start ? "back" : "skip"
        return { start, end, first: run.start, last: run.end, ordinal, name, ink, direction, event, final, pages: pages.slice(start, offset) }
    })
}

// Use the matched action on the live page before consulting the next step of
// the forecast. This also covers leaving an open loop and staying on a slide.
export function routeDestination(route: SongRoute, position: number, layout: SlideData[], match: RouteBadge | undefined, ending: boolean): { page?: number; action?: ExitMode; warning?: string } {
    if (position < 0 || !route.points[position]) return {}
    if (match) {
        if (match.broken) return { warning: "route_nav_broken" }
        const exitNow = ending && !!match.route.continuous
        if ((match.final || exitNow) && staysHere(match.route.exit)) return { action: match.route.exit }
        const page = exitNow ? match.route.to : match.to
        if (page === null || !layout[page] || layout[page].disabled) return { warning: "route_nav_broken" }
        return { page }
    }
    const next = route.points[position + 1]?.page
    if (next !== undefined) return { page: next }
    if (route.status === "outside") {
        const page = nextEnabled(layout, route.points[position].page)
        if (page !== null) return { page }
    }
    if (route.status === "broken" || route.status === "limit" || route.status === "loop") return { warning: "route_nav_" + route.status }
    return {}
}
