import type { SlideData } from "../../../types/Show"
import { samePages, type LinkStand } from "./pageLinkEditor"
import { endingPage, exitPage, type Route } from "./pageRoutes"

// Pure state of the route player. A route continues from one page to another, and the player says
// where a page continues to and takes it there: by the pass its song is in, and by how many times a
// part was gone round already. What it holds is kept for the session and is never saved. Nothing
// here touches the outputs: a step hands back the state to hold once its jump was made, so a jump
// that is refused, or one that fails, counts nothing. Indexes are absolute, flat and zero based.

export interface RouteState {
    finale?: { id: string; from: number; pages: number[] }
    linear?: number[] // the remaining performance of this song ignores automatic rules
    finished?: string[] // automatic repeats already consumed in this pass, by page and route
    passes: Record<string, string> // by song: the pass it is in, a raw tag as a route asks for it in `when`
    laps: Record<string, number> // by route id: the lap a repeat is in, counted from one
    seats: Record<string, number> // by route id: the page the lap was counted on. A song copied in a layout carries the ids of its routes with it, so a lap is only the one of the page it was counted on.
}

export const emptyRouteState = (): RouteState => ({ passes: {}, laps: {}, seats: {} })

const isPage = (page: unknown): page is number => typeof page === "number" && Number.isSafeInteger(page) && page >= 0
const isTag = (tag: unknown): tag is string => typeof tag === "string" && !!tag

// A route whose exit page is there. One whose page is gone is shown and says so, and is never taken.
export const whole = (route: Route | null): route is Route => route !== null && isPage(route.to)

export const routesFrom = (routes: Route[], from: number) => routes.filter((route) => route.from === from)

// The song a page lies in, as the player names it: the slide of its title, and how many songs of
// that title come before it in the layout. A song keeps its name wherever other songs are added,
// and the same song twice in a layout is two.
export function songAt(groups: number[][], layout: SlideData[], page: number): string | null {
    const group = groups.find((pages) => pages.includes(page))
    const title = group ? layout[group[0]]?.id : undefined
    if (!group || !isTag(title)) return null
    const before = groups.slice(0, groups.indexOf(group)).filter((pages) => layout[pages[0]]?.id === title)
    return title + "#" + before.length
}

export const songPages = (groups: number[][], page: number) => groups.find((pages) => pages.includes(page)) ?? []

export interface Entered {
    song: string | null // the song jumped into, where the page has one
    routes: Route[] // the routes leaving from the pages of that song
}

// The song a jump enters, with the routes its pass governs.
export function enteredSong(groups: number[][], layout: SlideData[], routes: Route[], page: number): Entered {
    const pages = songPages(groups, page)
    return { song: pages.length ? songAt(groups, layout, page) : null, routes: routes.filter((route) => pages.includes(route.from)) }
}

// Every pass a song knows, in the order of its pages: the tags its pages carry, outermost level
// first on a page, and the tags only its routes name, where they leave from. Of two at one page
// the repeat labels come first, in their own order, so that the first pass is taken before the second.
export function passOrder(pages: number[], tagsOf: (page: number) => string[], routes: Route[], repeats: string[]): string[] {
    const place = new Map<string, { page: number; repeat: number; level: number }>()
    const note = (tag: unknown, page: number, level: number) => {
        if (isTag(tag) && !place.has(tag)) place.set(tag, { page, repeat: repeats.indexOf(tag), level })
    }
    pages.forEach((page) => tagsOf(page).forEach((tag, level) => note(tag, page, level)))
    routes.forEach((route) => {
        note(route.when, route.from, Number.MAX_SAFE_INTEGER)
        note(route.next, route.from, Number.MAX_SAFE_INTEGER)
    })
    const rank = (at: { repeat: number }) => (at.repeat < 0 ? repeats.length : at.repeat)
    return [...place.keys()].sort((a, b) => {
        const x = place.get(a)!
        const y = place.get(b)!
        return x.page - y.page || rank(x) - rank(y) || x.level - y.level
    })
}

// The pass a song starts in: the first one its routes ask for, in the order of the song. Nothing
// where no route of the song asks for a pass.
export const firstPass = (order: string[], routes: Route[]) => order.find((tag) => routes.some((route) => !route.manual && route.when === tag)) ?? null

// The pass a song is in: the one it entered, else the one it starts in.
export function passOf(state: RouteState, song: string | null, first: string | null): string | null {
    return (song !== null && state.passes[song]) || first
}

export const repeatKey = (r: Route) => JSON.stringify([r.from, r.id, r.when, r.visit, r.repeat?.start, r.repeat?.total, r.continuous, r.exit, r.to])
export const finishedRepeat = (state: RouteState, r: Route) => !!r.repeat && !!state.finished?.includes(repeatKey(r))

// An exact visit can divert even the final lap. In the absence of an exact
// rule, carry a running visit-triggered repeat through to its own exit.
export function matchingRoute(routes: Route[], from: number, pass: string | null, visit = 1, state: RouteState = emptyRouteState()): Route | null {
    if (state.linear?.includes(from)) return null
    const candidates = routesFrom(routes, from).filter((r) => !r.manual && !finishedRepeat(state, r))
    const arrival = candidates.find((r) => r.visit === visit)
    if (arrival) return arrival
    const running = candidates.find((r) => r.visit !== undefined && lapOf(state, r) > 1)
    if (running) return running
    const leaving = candidates.filter((r) => r.visit === undefined)
    const asking = (when: string | null) => leaving.find((route) => route.when === when)
    return (pass === null ? undefined : asking(pass)) ?? asking(null) ?? null
}

// Why the jump of a route is not made.
export type Refusal = "missing" | "stale" | "disabled"

// Whether the jump of a route may be made as the show holds it now. `live` is the route as the show
// holds it, and nothing where the copy of the view shows a jump the show no longer does; `page` is
// the page it would go to, with its slide. The next key is strict about a page that is disabled, as
// the normal next is; a click is not.
export function refusalOf(live: Route | null, page: SlideData | undefined, strict: boolean): Refusal | null {
    if (!live || !whole(live)) return "stale"
    if (!page) return "missing"
    return strict && page.disabled ? "disabled" : null
}

// The laps a route counts before it exits: what was set for it, and one where it does not repeat.
export function lapTotal(route: Route): number {
    if (!whole(route) || !route.repeat || !isPage(route.repeat.start)) return 1
    if (route.continuous) return Infinity
    const total = Math.floor(Number(route.repeat.total))
    return Number.isFinite(total) && total > 1 ? total : 1
}

// The lap a repeat is in, from one and never past its last. Only a lap counted on its own page is
// its own: a route copied to another page keeps the id, never the count.
export function lapOf(state: RouteState, route: Route): number {
    const lap = state.laps[route.id]
    return isPage(lap) && lap >= 1 && state.seats[route.id] === route.from ? Math.min(lap, lapTotal(route)) : 1
}

// Where a route goes from a lap: back to the page it repeats from until the last one, then to its exit.
export function routeTarget(route: Route, lap: number): number | null {
    if (!whole(route)) return null
    return lap < lapTotal(route) ? route.repeat!.start : route.to
}

// A song enters a pass. Each pass counts its own laps, so every route of the song starts over with it.
export function enterPass(state: RouteState, entered: Entered, pass: string): RouteState {
    return withPass(state, entered.song, pass, entered.routes)
}

// A song starts over: no pass is chosen for it, and none of its laps is counted.
export function resetSong(state: RouteState, song: string, routes: Route[]): RouteState {
    return withPass(state, song, null, routes)
}

function withFinished(state: RouteState, keys: string[]): RouteState {
    if (keys.length) state.finished = keys
    return state
}

function withPass(state: RouteState, song: string | null, pass: string | null, routes: Route[]): RouteState {
    const passes = { ...state.passes }
    if (song !== null) {
        if (pass === null) delete passes[song]
        else passes[song] = pass
    }
    const laps = { ...state.laps }
    const seats = { ...state.seats }
    for (const route of routes) {
        if (seats[route.id] === route.from) {
            delete laps[route.id]
            delete seats[route.id]
        }
    }
    const cleared = new Set(routes.map(repeatKey))
    return withFinished({ passes, laps, seats }, state.finished?.filter((k) => !cleared.has(k)) ?? [])
}

// What is still held about routes and songs the layout has. The same state when nothing is to drop.
export function pruneState(state: RouteState, routes: Route[], songs: string[]): RouteState {
    const ids = new Set(routes.map((route) => route.id))
    const known = new Set(songs)
    const laps = Object.keys(state.laps).filter((id) => !ids.has(id))
    const seats = Object.keys(state.seats).filter((id) => !ids.has(id))
    const passes = Object.keys(state.passes).filter((song) => !known.has(song))
    const repeats = new Set(routes.filter((r) => r.repeat).map(repeatKey))
    const finished = state.finished?.filter((k) => repeats.has(k)) ?? []
    if (!laps.length && !seats.length && !passes.length && finished.length === (state.finished?.length ?? 0)) return state
    const kept: RouteState = { ...(state.finale ? { finale: state.finale } : {}), ...(state.linear ? { linear: state.linear } : {}), passes: { ...state.passes }, laps: { ...state.laps }, seats: { ...state.seats } }
    laps.forEach((id) => delete kept.laps[id])
    seats.forEach((id) => delete kept.seats[id])
    passes.forEach((song) => delete kept.passes[song])
    return withFinished(kept, finished)
}

// Linear playback lasts only until leaving this song. Rewinding restores
// the previous snapshot, including the decision to finish.
export function playbackAt(state: RouteState, to: number, finish?: number[]): RouteState {
    if (finish?.includes(to)) {
        const copy = { ...state, linear: finish }
        delete copy.finale
        return copy
    }
    if ((!state.linear || state.linear.includes(to)) && (!state.finale || state.finale.pages.includes(to))) return state
    const copy = { ...state }
    delete copy.linear
    delete copy.finale
    return copy
}

// A final passage is armed only by the actual jump. Its last page is still
// sung normally. Only the next advance from that page takes the exit.
export function finaleRule(routes: Route[], state: RouteState) {
    const key = state.finale
    return key ? routes.find((r) => r.from === key.from && r.id === key.id && r.exit === "coda" && r.ending && whole(r)) : undefined
}
export function playingRoutes(layout: SlideData[], routes: Route[], state: RouteState, page: number, visit: number): Route[] {
    if (!state.finale?.pages.includes(page)) return routes
    const rule = finaleRule(routes, state)
    const end = rule?.ending
    const last = end && rule ? endingPage(layout, rule.to, end) : null
    if (last !== null && end && rule) {
        if (end.kind === "step") {
            if (page !== last || visit !== end.visit) return routes
        } else if (page !== last) return []
        const exit = end.kind === "manual" ? "hold" : end.action
        const to = exitPage(layout, page, exit, null)
        return [{ id: "terminal:" + rule.id, from: page, to, exit, when: null, next: null, repeat: null, targetLevels: null, sourceLevels: end.level !== undefined ? [end.level] : [] }]
    }
    return [{ id: "terminal:missing", from: page, to: null, error: "missing", when: null, next: null, repeat: null, targetLevels: null, sourceLevels: null }]
}

export interface RouteJump {
    to: number // the page jumped to
    lap: number // the lap the route was in
    total: number // the laps it counts, one where it does not repeat
    final: boolean // its exit: complete the repeat and enter the pass it names
    state: RouteState // what to hold once the jump was made
}

// A route is taken from the lap it is in: back to the page it repeats from until the last lap,
// then to its exit. `now` takes the exit at once, for an operator who leaves a part early. The exit
// is the only jump that enters a pass: until then the song stays in the pass it is in, however many
// times its page was reached, and a jump that only goes round counts the lap, for its own page.
// Nothing is changed here: the state is what to hold once the jump was made.
export function takeRoute(state: RouteState, route: Route, entered: Entered, { lap, now = false, sourceRoutes = [], linearPages }: { lap?: number; now?: boolean; sourceRoutes?: Route[]; linearPages?: number[] } = {}): RouteJump | null {
    if (!whole(route)) return null
    const total = lapTotal(route)
    const at = lap === undefined ? lapOf(state, route) : isPage(lap) && lap >= 1 ? Math.min(lap, total) : 1
    const final = now || at >= total
    const to = final ? route.to : route.repeat!.start
    if (!isPage(to)) return null
    const laps = { ...state.laps }
    const seats = { ...state.seats }
    delete laps[route.id]
    delete seats[route.id]
    if (!final) {
        laps[route.id] = at + 1
        seats[route.id] = route.from
    }
    const finished = new Set(state.finished)
    if (route.repeat && !route.manual) {
        if (final) finished.add(repeatKey(route))
        else finished.delete(repeatKey(route))
    }
    // The last lap has already been sung when another visit rule replaces
    // its exit. Record completion in the same immutable jump snapshot.
    if (route.visit !== undefined)
        for (const r of sourceRoutes) {
            if (r.from !== route.from || r.id === route.id || r.manual || !r.repeat || lapOf(state, r) < 2 || lapOf(state, r) < lapTotal(r)) continue
            delete laps[r.id]
            delete seats[r.id]
            finished.add(repeatKey(r))
        }
    const counted = withFinished({ passes: state.passes, laps, seats }, [...finished])
    const changed = final && isTag(route.next) ? enterPass(counted, entered, route.next) : counted
    const finish = final && (route.exit === "linear" || route.exit === "finish") ? linearPages : undefined
    if (final && route.exit === "coda" && route.ending && linearPages) changed.finale = { id: route.id, from: route.from, pages: linearPages }
    else if (state.finale && (!final || !route.exit || route.exit === "next")) changed.finale = state.finale
    return { to, lap: at, total, final, state: playbackAt(changed, to, finish) }
}

// What of a route a jump relies on.
const jumpOf = (route: Route) => JSON.stringify([route.from, route.when, route.visit, route.manual, route.exit, route.continuous, route.ending, route.to, route.next ?? null, route.repeat ? [route.repeat.start, lapTotal(route)] : null])

// The route as the show holds it now, for one the view shows. The copy of the view may be from
// before a change, so it is never asked where a route goes: the route is found among the routes of
// the show by its id, the one it was made under, and has to go the same way as the copy says. A
// rule an undo took back, or one that was deleted and made anew under another id, is not found:
// nothing is taken in its place. Every legacy link is listed under the one id, so those are also
// told apart by their page.
export function liveRoute(now: LinkStand, view: SlideData[], shown: Route): Route | null {
    if (now.ground === null || !samePages(view, now.layout)) return null
    const found = now.routes.find((route) => route.id === shown.id && route.from === shown.from && route.when === shown.when && !!route.legacy === !!shown.legacy)
    return found && whole(found) && jumpOf(found) === jumpOf(shown) ? found : null
}

// The progress of one output through its slide, as the output helper reads it before it changes
// the page: the lines a style divides the slide into, the items revealed by a click, and the lines
// revealed one by one.
export interface SlideProgress {
    line: number // the line the output shows, from zero
    shown: number // the lines a style shows at a time; zero where none divides the slide
    lines: number | null // the lines of the slide, the most one item has; null where there is no slide
    click: boolean // the items revealed by a click are revealed
    clicks: number // the items the slide reveals by a click
    reveal: number // the lines revealed one by one so far
    reveals: number // the lines the slide reveals one by one
}

// Whether an output is at the very end of its slide: the next key would change its page.
export function slideEnded(p: SlideProgress): boolean {
    const line = p.shown > 0 ? p.line || 0 : null
    const style = p.lines === null || line === null ? true : line + p.shown >= p.lines
    const click = p.clicks > 0 ? p.click : true
    const reveal = p.reveals > 0 ? p.reveal >= p.reveals : true
    return style && click && reveal
}

// Whether a slide is shown where a jump expects it: the show, the layout and the page, on an
// output that was given it now and not before. The slide an output holds is a new object each time
// it is set, so a page that repeats from itself is known to have been jumped to, not merely shown.
export function slideReached(before: unknown, slide: { id?: string; layout?: string; index?: number } | null | undefined, show: string, layout: string | undefined, page: number): boolean {
    return !!slide && slide !== before && slide.id === show && slide.layout === layout && slide.index === page
}

export interface FollowGuards {
    following: boolean // routes are followed
    held: boolean // a jump is being made, or one was made a moment ago
    editing: boolean
    ended: boolean // every output is at the end of the live page
    repeat: boolean // the key is still held from the press before
}

export interface FollowAnswer {
    route: Route | null // the one the key jumps by: the route of the page, whole
    swallow: boolean // the key must go no further: it is the jump, or the page stays as it is
    refused?: Refusal // the page stays because the route of it is broken
}

// What the next key does while routes are followed. `route` is the one it jumps by, and it is only
// ever the route the page continues by, whole. `swallow` says the key must go no further: it is the
// jump, or it came too close after one, or it is a held key at the end of a page that continues by
// a route, so that holding the key cannot take the jump twice. A page whose route is broken keeps
// its page: nothing is taken, neither the default route nor the normal next, and `refused` says
// why. A page that no route continues by leaves the key to the normal next.
export function followKey(routes: Route[], from: number, pass: string | null, guards: FollowGuards, visit = 1, state: RouteState = emptyRouteState()): FollowAnswer {
    const none: FollowAnswer = { route: null, swallow: false }
    if (!guards.following || guards.editing) return none
    if (guards.held) return { route: null, swallow: true }
    if (!guards.ended) return none
    const match = matchingRoute(routes, from, pass, visit, state)
    // no route of the page: the normal next
    if (!match) return none
    // the route of the page is broken: the key keeps the page, and says why
    if (!whole(match)) return { route: null, swallow: true, refused: "missing" }
    return { route: guards.repeat ? null : match, swallow: true }
}

// The tags of a page a route names: those of the levels it chose, outermost first. All of them
// where it chose none in particular, and none where it chose an empty list.
export function levelTags(tags: { level: number; label: string }[], levels: number[] | null): string[] {
    return levels === null ? tags.map((tag) => tag.label) : tags.filter((tag) => levels.includes(tag.level)).map((tag) => tag.label)
}

// The names of those tags, as the dictionary reads them, leaving out the one `except` names. A name
// that repeats right after itself is said once; one that comes back after another stays.
export function tagNames(tags: { level: number; label: string }[], levels: number[] | null, text: (label: string) => string, except: string | null = null): string[] {
    const names: string[] = []
    levelTags(tags, levels).forEach((label) => {
        if (label === except) return
        const name = text(label).trim()
        if (name && name !== names[names.length - 1]) names.push(name)
    })
    return names
}

// The levels of tags a badge shows for where a route goes from a lap: while it still goes round,
// those chosen for its repeat, on the page it returns to; from the lap it exits, and so for the exit
// taken early, those chosen for its exit. null is all of them, [] none.
export function landingLevels(route: Route, lap: number): number[] | null {
    return lap < lapTotal(route) && route.repeat ? route.repeat.levels : route.targetLevels
}

// The names a badge shows for where a route goes from the lap it is in: the tags of that page at
// the levels chosen for that jump, outermost first.
export function landingNames(badge: RouteBadge, tagsOf: (page: number) => { level: number; label: string }[], text: (label: string) => string): string[] {
    return badge.to === null ? [] : tagNames(tagsOf(badge.to), badge.levels, text)
}

// The names of the tags of the page a route leaves from, at the levels chosen for them. The tag
// the route is conditional on is left out, and any other that reads the same, for it is said on
// its own.
export function sourceNames(route: Route, tags: { level: number; label: string }[], text: (label: string) => string): string[] {
    const said = route.when ? text(route.when).trim() : ""
    return tagNames(tags, route.sourceLevels, text, route.when).filter((name) => name !== said)
}

export interface RouteBadge {
    route: Route
    match: boolean // the one the page continues by while routes are followed; broken ones included, so that they are warned of
    broken: boolean // its page is gone: it is shown and says so, and is never taken
    to: number | null // where it goes from the lap it is in; null when broken
    number: string // the same, counted from one; "" when broken
    levels: number[] | null // the levels of tags shown for that page: those of the repeat while it goes round, else those of the exit
    lap: number // the lap it is in
    total: number // the laps it counts
    repeat: boolean // it goes round before it exits
    final: boolean // from this lap it exits
    start: number | null // the page it repeats from, where it does
}

// What the player shows for each route leaving a page, in the order the routes come.
export function routeBadges(routes: Route[], from: number, pass: string | null, state: RouteState, pages: number, visit = 1): RouteBadge[] {
    const match = matchingRoute(routes, from, pass, visit, state)
    return routesFrom(routes, from).map((route) => {
        const total = lapTotal(route)
        const lap = lapOf(state, route)
        const target = routeTarget(route, lap)
        const to = target !== null && target < pages ? target : null
        return { route, match: route === match, broken: to === null, to, number: to === null ? "" : String(to + 1), levels: landingLevels(route, lap), lap, total, repeat: total > 1, final: lap >= total, start: total > 1 ? route.repeat!.start : null }
    })
}

// The laps as the lanes of GroupSlides read them, by route id: those of the routes of a song that
// were counted on their own page. A route copied to another page shares the id, not the lap.
export function seatedLaps(state: RouteState, routes: Route[]): Record<string, number> {
    const laps: Record<string, number> = {}
    for (const route of routes) {
        if (state.seats[route.id] === route.from && isPage(state.laps[route.id])) laps[route.id] = state.laps[route.id]
    }
    return laps
}
