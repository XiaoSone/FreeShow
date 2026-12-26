import type { SlideData } from "../../../types/Show"
import { groupLayout, sectionChains, sectionValue } from "./groupLayout"
import { routeTags, type Ending, type Route } from "./pageRoutes"
import { traceRoutes } from "./routePreview"

export function endingOptions(layout: SlideData[], to: number) {
    const song = groupLayout(layout).find((group) => group.includes(to)) ?? []
    const pages = song.filter((i) => i >= to && !layout[i].disabled)
    const levels = [...new Set(song.flatMap((i) => routeTags(layout[i]).map((t) => t.level)))].sort((a, b) => a - b)
    const bands = levels.flatMap((level) =>
        sectionChains(song.map((i) => sectionValue(layout[i], level))).flatMap((run) => {
            const anchor = pages.find((p) => p >= song[run.from] && p <= song[run.to])
            return anchor === undefined ? [] : [{ level, label: run.label, from: song[run.from], to: song[run.to], page: anchor }]
        })
    )
    return { pages, bands }
}

// Derive the selectable occurrences *after* the jump, without letting the
// draft's old endpoint truncate the list. The occurrence includes all earlier
// visits to this page in the song, even ones before the jump.
export function endingSteps(layout: SlideData[], routes: Route[], draft: Route, repeats: string[]) {
    const steps: { page: number; visit: number; order: number }[] = []
    if (draft.to === null || draft.manual) return steps
    const groups = groupLayout(layout)
    const origin = groups.find((g) => g.includes(draft.from))
    const destination = groups.find((g) => g.includes(draft.to!))
    if (!origin || !destination) return steps
    const probe = { ...draft, exit: undefined, ending: undefined }
    const list = [...routes.filter((r) => r.from !== probe.from || r.id !== probe.id), probe]
    let after = false,
        done = false,
        order = 0
    const counts = new Map<number, number>()
    traceRoutes(
        layout,
        list,
        origin[0],
        repeats,
        origin !== destination,
        ({ page }) => {
            order++
            const visit = (counts.get(page) ?? 0) + 1
            counts.set(page, visit)
            if (!after || done) return
            if (!destination.includes(page)) {
                done = true
                return
            }
            steps.push({ page, visit, order })
        },
        (r) => {
            if (r === probe) after = true
        }
    )
    return steps
}
export function endingIndex(end: Ending, bands: ReturnType<typeof endingOptions>["bands"], steps: ReturnType<typeof endingSteps>) {
    if (end.kind === "section") return bands.findIndex((b) => b.level === end.level && b.label === end.label && end.page >= b.from && end.page <= b.to)
    if (end.kind === "step") return steps.findIndex((p) => p.page === end.page && p.visit === end.visit)
    return end.page
}
