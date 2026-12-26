import type { RouteEnding, SectionRoute, SlideData } from "../../../types/Show"
import { groupLayout, parseSection, sectionValue } from "./groupLayout"

// Conditional continuations from one page to another, whatever their songs, section
// levels or legacy joins: several per page, one for each tag the page may be asked for,
// each with an optional counted repeat. A route is kept on the layout entry it leaves
// from, nested children included, and names the pages it lands on by the identity they
// carry (sectionPageId), never by position or by slide ID: a destination that is gone, or
// that is there more than once, stays broken until it is repaired. The link of the page
// link helper (sectionPageTarget) is read here as the default route of its page, and is
// left as it is until it is edited itself: another route added to the page leaves it alone.

export type Ending = Omit<RouteEnding, "page"> & { page: number }
export type Route = {
    ending?: Ending
    id: string
    from: number
    to: number | null
    visit?: number
    manual?: boolean
    exit?: SectionRoute["exit"]
    continuous?: boolean
    when: string | null
    next: string | null
    sourceLevels: number[] | null
    targetLevels: number[] | null
    repeat: { start: number | null; total: number; levels: number[] | null } | null
    error?: string
    legacy?: boolean
}
// Indexes are absolute and zero based. `to` is the final destination, `repeat.start` the
// page the first total - 1 completions return to, the first pass counted in the total.
// Levels select label levels, 0 the innermost and 1 or more the outer ones: null is all of
// them, [] none. `when` is the raw tag a route requires and `next` the one entered on the
// final jump only, both keys as they are stored, "custom:" included, whatever the labels
// read like.
//
// error: "missing" when no page carries the identity of the destination, "ambiguous" when
// several do or when two rules of a page are kept under one id, "self" when the destination
// is the page the route leaves, "repeat" when the page a repeat returns to is gone, doubled
// or no longer before its page in the same song, when the exit lies among the repeated
// pages, or when the count of a repeat is not a whole number of two or more, "condition"
// when the tag a route requires is not a label of its page, or the one it enters is no tag
// of the layout, "conflict" when a page has two routes for one tag, its legacy link counting
// for none of them: every one of them is broken, and none is taken in the place of the
// others. A broken route never has a `to`.

export type RouteError = "invalid" | "locked" | "ambiguous" | "conflict" | "stale"
export type RoutePlan = { edits: Record<number, Record<string, unknown>>; error?: RouteError }

// The id every legacy route is listed under, and the one it is edited or removed by. No stored rule is ever given it.
export const legacyRouteId = "legacy"

const refuse = (error: RouteError): RoutePlan => ({ edits: {}, error })

const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object"
const isText = (value: unknown): value is string => typeof value === "string" && !!value
const isId = (value: unknown): value is string => isText(value) && value !== legacyRouteId
const none = (value: unknown) => value === undefined || value === null
const isLevels = (value: unknown): value is number[] => Array.isArray(value) && value.every((level) => Number.isSafeInteger(level) && level >= 0)
const isTotal = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 2
// Levels as they are kept: each once, from the innermost one out.
const canon = (levels: number[]) => [...new Set(levels)].sort((a, b) => a - b)

// The rules a page keeps, whatever shape they are stored in.
const stored = (slide: unknown): unknown[] => (isObject(slide) && Array.isArray(slide.sectionRoutes) ? slide.sectionRoutes : [])

// The id each rule of a page is listed under, in the order the rules are kept, and null
// where there is no rule: its own, where that is text, not the id of the legacy link, and
// asked for by no other rule of the page, else a handle naming its place, which is the only
// way to reach it. Rules of one page are never listed under one id: a list keyed by them
// would break, and a change asked for by that id would not say which of them it meant. Rules
// of other pages are not asked: a song copied in a layout carries the ids of its rules with it.
function listed(rules: unknown[]): (string | null)[] {
    const own = rules.map((rule) => (isObject(rule) && isId(rule.id) ? rule.id : null))
    const asked = new Map<string, number>()
    for (const id of own) if (id !== null) asked.set(id, (asked.get(id) ?? 0) + 1)
    const taken = new Set(own.filter((id): id is string => id !== null && asked.get(id) === 1))
    return rules.map((rule, at) => {
        if (!isObject(rule)) return null
        const mine = own[at]
        if (mine !== null && asked.get(mine) === 1) return mine
        // A place nothing else of the page is listed under, should a rule carry a handle of the same shape.
        let place = "#" + at
        while (taken.has(place)) place += "#"
        taken.add(place)
        return place
    })
}

// Every raw tag of the layout, each once: what a rule may enter, for the editor offers the
// tags of the page it lands on and of every other one.
function allTags(slides: SlideData[]): Set<string> {
    return new Set(slides.flatMap((slide) => routeTags(slide).map((tag) => tag.label)))
}

// A rule as an edit leaves it.
const copy = (rule: unknown) => (isObject(rule) ? { ...rule } : rule)

// The labels of a page, from its outermost level down to the innermost one, as they are
// stored: with the "custom:" of a custom name, without the "=" of a legacy join. Read from
// this page alone, never from its source or neighbours.
export function routeTags(slide: SlideData): { level: number; label: string }[] {
    if (!isObject(slide)) return []
    const tags: [number, string][] = []
    for (const key of Object.keys(slide)) {
        const match = /^sectionLabel(?:_([0-9]+))?$/.exec(key)
        // As the renderer reads them: level 0 is the plain key, a suffixed key is 1 or more.
        if (!match || (match[1] !== undefined && (!Number.isSafeInteger(Number(match[1])) || Number(match[1]) < 1))) continue
        const level = match[1] === undefined ? 0 : Number(match[1])
        if (tags.some(([at]) => at === level)) continue
        const value = slide[key]
        const { label } = parseSection(isText(value) ? value : undefined)
        if (label) tags.push([level, label])
    }
    return tags.sort((a, b) => b[0] - a[0]).map(([level, label]) => ({ level, label }))
}

// The song of every page, the way groupLayout tells them apart: a new one starts at the
// first page and at every page without a parent, its title. A layout with a hole in it is
// read all the same, the pages after the hole as a song of their own.
function songOf(slides: unknown[]) {
    const song: number[] = []
    let current = -1
    slides.forEach((slide, i) => {
        if (current < 0 || !isObject(slide) || !slide.parent) current++
        song[i] = current
    })
    return song
}

// The pages carrying each identity.
function identities(slides: unknown[]) {
    const pages = new Map<string, number[]>()
    slides.forEach((slide, i) => {
        if (!isObject(slide) || !isText(slide.sectionPageId)) return
        pages.set(slide.sectionPageId, [...(pages.get(slide.sectionPageId) || []), i])
    })
    return pages
}

// Where an identity lands, seen from the page that names it.
function landing(id: unknown, from: number, pages: Map<string, number[]>): { to: number | null; error?: string } {
    const found = isText(id) ? pages.get(id) || [] : []
    // One page of that identity, and not the page the route leaves.
    if (found.length === 1 && found[0] !== from) return { to: found[0] }
    return { to: null, error: found.length > 1 ? "ambiguous" : found.length ? "self" : "missing" }
}

// The levels a stored route selects, read as they are kept. What is not a list of levels selects all of them.
const readLevels = (value: unknown): number[] | null => (isLevels(value) ? canon(value) : null)

export function nextEnabled(layout: SlideData[], from: number) {
    const next = layout.findIndex((slide, i) => i > from && !!slide && !slide.disabled)
    return next < 0 ? null : next
}

export type ExitMode = NonNullable<SectionRoute["exit"]>
const exits: ExitMode[] = ["coda", "hold", "next", "linear", "finish", "song", "clear"]
export const staysHere = (mode?: ExitMode) => mode === "hold" || mode === "clear"
export const endsRoute = (mode?: ExitMode) => !!mode && mode !== "next"
export function exitPage(layout: SlideData[], from: number, mode: ExitMode | undefined, to: number | null) {
    if (staysHere(mode)) return from
    if (mode === "next" || mode === "linear") return nextEnabled(layout, from)
    if (mode === "song") {
        const i = layout.findIndex((s, n) => n > from && s && !s.parent && !s.disabled)
        return i < 0 ? null : i
    }
    return to
}
// A band is identified by a page within it, its level and its raw name.
// Re-evaluate the last playable page after every edit, never across a song boundary.
export function endingPage(layout: SlideData[], to: number | null, end: Ending): number | null {
    if (to === null || !layout[to] || layout[to].disabled || !Number.isSafeInteger(end.page) || !["linear", "song", "hold", "clear"].includes(end.action)) return null
    const pages = groupLayout(layout).find((p) => p.includes(to))
    if (!pages?.includes(end.page)) return null
    if (end.kind === "manual") return pages.filter((p) => !layout[p].disabled).pop() ?? null
    if (end.kind === "step") return validVisit(end.visit) && !layout[end.page].disabled ? end.page : null
    if (end.kind === "page") return end.page >= to && !layout[end.page].disabled ? end.page : null
    if (end.kind !== "section" || end.level === undefined || !Number.isSafeInteger(end.level) || end.level < 0 || !isText(end.label)) return null
    const level = end.level
    const matches = (i: number) => parseSection(sectionValue(layout[i], level)).label === end.label
    if (!matches(end.page)) return null
    let i = end.page
    while (i < pages[pages.length - 1] && matches(i + 1)) i++
    while (i >= to && matches(i) && layout[i].disabled) i--
    return i >= to && matches(i) ? i : null
}
export function validEnding(layout: SlideData[], to: number | null, end: Ending) {
    const last = endingPage(layout, to, end)
    return last !== null && (end.kind === "manual" || exitPage(layout, last, end.action, null) !== null)
}
function trigger(rule: { when?: unknown; visit?: unknown }) {
    return rule.visit != null ? "visit:" + String(rule.visit) : rule.when == null ? "default" : "tag:" + String(rule.when)
}
const validVisit = (visit: unknown) => typeof visit === "number" && Number.isSafeInteger(visit) && visit > 0
function invalidOptions(rule: Record<string, unknown>) {
    if (rule.visit != null && (!validVisit(rule.visit) || rule.when != null || rule.manual === true)) return true
    if (rule.manual != null && typeof rule.manual !== "boolean") return true
    if (rule.continuous != null && (rule.continuous !== true || !rule.repeat)) return true
    if ((rule.exit === "coda") !== isObject(rule.ending)) return true
    if (rule.exit == null) return false
    return !exits.some((mode) => mode === rule.exit) || (rule.exit === "next" ? !rule.repeat : rule.next != null)
}

// Every route of a layout, whole or broken, in page order: the legacy link of a page
// first, then its rules as they are kept.
export function routesOf(slides: SlideData[]): Route[] {
    if (!Array.isArray(slides)) return []
    const pages = identities(slides)
    const song = songOf(slides)
    // The tags of the layout, read once a rule enters one.
    let everywhere: Set<string> | null = null
    const routes: Route[] = []
    slides.forEach((slide, from) => {
        if (!isObject(slide)) return
        const kept = stored(slide)
        const ids = listed(kept)
        const items: { legacy: boolean; rule: Record<string, unknown>; id: string }[] = []
        if (slide.sectionPageTarget !== undefined) items.push({ legacy: true, rule: {}, id: legacyRouteId })
        kept.forEach((rule, at) => {
            if (isObject(rule)) items.push({ legacy: false, rule, id: ids[at] as string })
        })
        // How many routes of the page answer for each tag, the legacy link answering for none of them: a tag asked for twice is no choice at all.
        const asked = new Map<string | null, number>()
        for (const { rule } of items) {
            if (rule.manual === true) continue
            const tag = trigger(rule)
            asked.set(tag, (asked.get(tag) ?? 0) + 1)
        }
        let labels: string[] | null = null
        for (const { legacy, rule, id } of items) {
            const route: Route = legacy
                ? { id, from, to: null, when: null, next: null, sourceLevels: null, targetLevels: null, repeat: null, legacy: true }
                : {
                      id,
                      from,
                      to: null,
                      ...(rule.manual === true ? { manual: true } : {}),
                      ...(typeof rule.visit === "number" ? { visit: rule.visit } : {}),
                      ...(exits.some((mode) => mode === rule.exit) ? { exit: rule.exit as ExitMode } : {}),
                      ...(rule.continuous === true ? { continuous: true } : {}),
                      when: none(rule.when) ? null : String(rule.when),
                      next: none(rule.next) ? null : String(rule.next),
                      sourceLevels: readLevels(rule.sourceLevels),
                      targetLevels: readLevels(rule.targetLevels),
                      repeat: null
                  }
            const dest = landing(legacy ? slide.sectionPageTarget : rule.to, from, pages)
            route.to = exitPage(slides, from, route.exit, dest.to)
            let error = route.exit && route.exit !== "finish" ? (route.to === null ? "missing" : undefined) : dest.error
            if (!legacy) {
                const repeat = rule.repeat
                if (isObject(repeat)) {
                    const found = isText(repeat.start) ? pages.get(repeat.start) || [] : []
                    const start = found.length === 1 ? found[0] : null
                    route.repeat = { start, total: isTotal(repeat.total) ? repeat.total : 0, levels: readLevels(repeat.levels) }
                    // The repeated pages run from the start to this page, in the one song, as often as a whole number of two or more says, and the exit lies outside them.
                    if (start === null || !isTotal(repeat.total) || song[start] !== song[from] || start > from || (!staysHere(route.exit) && route.exit !== "finish" && route.exit !== "coda" && route.to !== null && start <= route.to && route.to <= from)) error = error || "repeat"
                } else if (!none(repeat)) {
                    route.repeat = { start: null, total: 0, levels: null }
                    error = error || "repeat"
                }
                // The tag a route requires is a label of its own page, and the one it enters a tag of the layout.
                labels = labels || routeTags(slide).map((tag) => tag.label)
                if (everywhere === null) everywhere = allTags(slides)
                if ((route.when !== null && !labels.includes(route.when)) || (route.next !== null && !everywhere.has(route.next))) error = error || "condition"
                // Two rules of one page under one id: a lap of the one would be counted as the other's.
                if (isId(rule.id) && id !== rule.id) error = error || "ambiguous"
            }
            if (route.exit === "coda" && isObject(rule.ending)) {
                const anchor = rule.ending.page
                const found = isText(anchor) ? pages.get(anchor) : undefined
                if (found?.length !== 1) error = error || "missing"
                else {
                    const end = { ...rule.ending, page: found[0] } as Ending
                    if (validEnding(slides, route.to, end)) route.ending = end
                    else error = error || "missing"
                }
            }
            if (invalidOptions(rule)) error = error || "condition"
            if (!route.manual && (asked.get(trigger(rule)) ?? 0) > 1) error = error || "conflict"
            if (error) {
                route.to = null
                route.error = error
            }
            routes.push(route)
        }
    })
    return routes
}

// Whether a stored rule is already the one that would be written, whatever the order of
// its levels or the other keys it keeps.
function same(rule: SectionRoute, stored: unknown) {
    if (!isObject(stored) || stored.id !== rule.id || stored.to !== rule.to) return false
    const tag = (value: unknown, as: string | undefined) => (none(value) ? as === undefined : value === as)
    const list = (value: unknown, as: number[] | undefined) => (none(value) ? as === undefined : isLevels(value) && canon(value).join() === as?.join())
    const repeat = stored.repeat
    return (
        JSON.stringify(rule.ending) === JSON.stringify(stored.ending) &&
        stored.visit === rule.visit &&
        stored.manual === rule.manual &&
        stored.exit === rule.exit &&
        stored.continuous === rule.continuous &&
        tag(stored.when, rule.when) &&
        tag(stored.next, rule.next) &&
        list(stored.sourceLevels, rule.sourceLevels) &&
        list(stored.targetLevels, rule.targetLevels) &&
        (none(repeat) ? rule.repeat === undefined : isObject(repeat) && repeat.start === rule.repeat?.start && repeat.total === rule.repeat?.total && list(repeat.levels, rule.repeat?.levels))
    )
}

// Add a route to a page, change one of its routes or remove one, in one plan that history
// applies as one entry. editId null adds a rule; otherwise it names the one to change,
// the legacy link by its id, and a null draft removes it. A draft names pages by their
// positions, which are made into identities; its own id and from are ignored. The page is
// edited always, a page that needs an identity of its own when it has none, and a copy
// that would be left holding an identity other pages still refer to. Nothing is written
// until the plan is: a refusal names why and edits nothing.
//
// error: "invalid" for a request that is no route, or no route for this page: a page that
// is not there or itself, a repeat that does not return to an earlier page of the same
// song or that exits among its own pages, a count that is not a whole number of two or
// more, or a tag the page does not carry, or one to enter that the layout does not.
// "stale" when editId names no rule of the page as it is listed, the id two of them share
// included: each of those is reached by the handle of its place alone, and made anew under
// an id of its own. "locked" when an end of the route, or a page the plan would touch, is
// locked. "conflict" when another route of the page answers for the same tag, the legacy
// link included. "ambiguous" when a destination cannot be told from its copies, for a copy
// that may not be edited stands in the way, or no free identity can be made.
export function planRoute(slides: SlideData[], from: number, editId: string | null, draft: Route | null, locked: number[], makeId: () => string): RoutePlan {
    if (!Array.isArray(slides) || !Array.isArray(locked)) return refuse("invalid")
    const page = (i: unknown): i is number => Number.isSafeInteger(i) && (i as number) >= 0 && (i as number) < slides.length && isObject(slides[i as number])
    if (!page(from) || (editId !== null && !isText(editId)) || (editId === null && draft === null)) return refuse("invalid")

    const source = slides[from]
    const kept = stored(source)
    const ids = listed(kept)
    // The rule that is changed: the legacy link of the page, or one of its stored rules by the id it is listed under. One that is added has none.
    const legacy = editId === legacyRouteId && source.sectionPageTarget !== undefined
    const found = kept.map((rule, at) => ({ rule, at })).filter(({ rule, at }) => isObject(rule) && ids[at] === editId)
    if (editId !== null && !legacy && found.length !== 1) return refuse("stale") // gone, or not one rule
    const at = legacy || editId === null ? -1 : found[0].at

    if (draft === null) {
        if (locked.includes(from)) return refuse("locked")
        if (legacy) return { edits: { [from]: { sectionPageTarget: null } } }
        const rest = kept.filter((_, i) => i !== at)
        return { edits: { [from]: { sectionRoutes: rest.length ? rest.map(copy) : null } } }
    }
    if (!isObject(draft)) return refuse("invalid")

    // No page continues to itself.
    if (invalidOptions(draft)) return refuse("invalid")
    const to = exitPage(slides, from, draft.exit, draft.to)
    if (!page(to) || (to === from && !staysHere(draft.exit))) return refuse("invalid")
    if (draft.ending) {
        if (!validEnding(slides, to, draft.ending)) return refuse("invalid")
        if (locked.includes(draft.ending.page)) return refuse("locked")
    }
    const repeat = none(draft.repeat) ? null : draft.repeat
    let start = -1
    let total = 0
    if (repeat !== null) {
        if (!isObject(repeat) || !page(repeat.start) || !isTotal(repeat.total)) return refuse("invalid")
        start = repeat.start as number
        total = repeat.total
    }
    // Neither end of the route may be locked, locked song titles included.
    if ([from, to, ...(start < 0 ? [] : [start])].some((i) => locked.includes(i))) return refuse("locked")
    // The repeated pages run from the start to this page, in the one song, and the exit lies outside them.
    const song = songOf(slides)
    if (start >= 0 && (song[start] !== song[from] || start > from || (!staysHere(draft.exit) && draft.exit !== "finish" && draft.exit !== "coda" && start <= to && to <= from))) return refuse("invalid")

    // The tag a route requires is a label of its own page; the stage is never read off the destination.
    const when = none(draft.when) ? null : draft.when
    if (when !== null && (!isText(when) || !routeTags(source).some((tag) => tag.label === when))) return refuse("invalid")
    const next = none(draft.next) ? null : draft.next
    if (next !== null && !allTags(slides).has(next)) return refuse("invalid")
    const levels = (value: unknown) => (none(value) ? null : isLevels(value) ? canon(value) : undefined)
    const sourceLevels = levels(draft.sourceLevels)
    const targetLevels = levels(draft.targetLevels)
    const repeatLevels = levels(repeat?.levels)
    if (sourceLevels === undefined || targetLevels === undefined || repeatLevels === undefined) return refuse("invalid")

    // One route per tag on a page, the legacy link included: it is the default one until it is edited itself.
    const answers = (rule: unknown) => isObject(rule) && rule.manual !== true && trigger(rule) === trigger(draft)
    if (!draft.manual && ((!legacy && source.sectionPageTarget !== undefined && trigger(draft) === "default") || kept.some((rule, i) => i !== at && answers(rule)))) return refuse("conflict")

    // Every identity in the layout, and every reference to one: the legacy links, the
    // destinations of rules and the pages repeats return to.
    const used = new Set<string>([legacyRouteId])
    for (const slide of slides) {
        if (!isObject(slide)) continue
        if (isText(slide.sectionPageId)) used.add(slide.sectionPageId)
        if (isText(slide.sectionPageTarget)) used.add(slide.sectionPageTarget)
        for (const rule of stored(slide)) {
            if (!isObject(rule)) continue
            if (isId(rule.id)) used.add(rule.id)
            if (isText(rule.to)) used.add(rule.to)
            if (isObject(rule.ending) && isText(rule.ending.page)) used.add(rule.ending.page)
            if (isObject(rule.repeat) && isText(rule.repeat.start)) used.add(rule.repeat.start)
        }
    }

    const edits: RoutePlan["edits"] = {}
    const work = slides.slice() as unknown as Record<string, unknown>[]
    // Plan an edit the way history applies it: null takes the key away.
    const set = (i: number, key: string, value: unknown) => {
        edits[i] = { ...edits[i], [key]: value }
        if (value === null) {
            const next = { ...work[i] }
            delete next[key]
            work[i] = next
        } else work[i] = { ...work[i], [key]: value }
    }
    // An identity nothing carries and nothing refers to, so that a new one can never wake
    // a reference whose destination is gone.
    const fresh = (): { id: string } | { error: RouteError } => {
        if (typeof makeId !== "function") return { error: "invalid" }
        for (let attempt = 0; attempt < 8; attempt++) {
            const id = makeId()
            if (isId(id) && !used.has(id)) {
                used.add(id)
                return { id }
            }
        }
        return { error: "ambiguous" }
    }
    // Whether a reference to an identity is left anywhere but the rule that is replaced.
    const referred = (id: string) =>
        work.some((slide, i) => {
            if (!isObject(slide)) return false
            if (isText(slide.sectionPageTarget) && slide.sectionPageTarget === id && !(i === from && legacy)) return true
            return stored(slide).some((rule, r) => isObject(rule) && !(i === from && r === at) && ((isObject(rule.ending) && rule.ending.page === id) || (isText(rule.to) && rule.to === id) || (isObject(rule.repeat) && isText(rule.repeat.start) && rule.repeat.start === id)))
        })
    // The identity of a page a route lands on: its own while it carries it alone, else a
    // new one. A copy that keeps the old identity would bring every other reference to it
    // alive on a page nobody picked: with a single one left, the identity is retired on
    // that copy, which keeps those references broken until they are repaired themselves.
    // With two or more copies they stay ambiguous, and with no other reference left the
    // copy is left alone.
    const identity = (atPage: number): { id: string } | { error: RouteError } => {
        const own = work[atPage].sectionPageId
        if (isText(own) && (identities(work).get(own) || []).length === 1) return { id: own }
        const copies = isText(own) ? (identities(work).get(own) || []).filter((i) => i !== atPage) : []
        const retire = copies.length === 1 && isText(own) && referred(own) ? copies[0] : undefined
        if (retire !== undefined && locked.includes(retire)) return { error: "locked" }
        const made = fresh()
        if ("error" in made) return made
        set(atPage, "sectionPageId", made.id)
        // The copy may be the source itself, which loses its identity in the same edit.
        if (retire !== undefined) set(retire, "sectionPageId", null)
        return made
    }

    // A rule that is added, whose id is lost, or whose id another rule of its page asks for, gets an id of its own; one that is changed keeps it.
    const old = at < 0 ? undefined : kept[at]
    let id: string
    if (isObject(old) && isId(old.id) && ids[at] === old.id) id = old.id
    else {
        const made = fresh()
        if ("error" in made) return refuse(made.error)
        id = made.id
    }
    const dest = identity(to)
    if ("error" in dest) return refuse(dest.error)
    let loop: { id: string } | undefined
    if (start >= 0) {
        const made = identity(start)
        if ("error" in made) return refuse(made.error)
        loop = made
    }

    const rule: SectionRoute = { id, to: dest.id }
    if (draft.ending) {
        const anchor = identity(draft.ending.page)
        if ("error" in anchor) return refuse(anchor.error)
        rule.ending = { ...draft.ending, page: anchor.id }
    }
    if (draft.visit) rule.visit = draft.visit
    if (draft.manual) rule.manual = true
    if (draft.exit) rule.exit = draft.exit
    if (draft.continuous) rule.continuous = true
    if (when !== null) rule.when = when
    if (next !== null) rule.next = next
    if (sourceLevels !== null) rule.sourceLevels = sourceLevels
    if (targetLevels !== null) rule.targetLevels = targetLevels
    if (loop) rule.repeat = { start: loop.id, total, ...(repeatLevels !== null ? { levels: repeatLevels } : {}) }
    // Said again as it is kept: nothing is written.
    if (old !== undefined && same(rule, old)) return { edits: {} }

    // The other rules of the page stay as they are kept, and the legacy link goes only when it is the rule that is changed.
    const rules = kept.slice()
    if (at < 0) rules.push(rule)
    else rules[at] = rule
    set(from, "sectionRoutes", rules.map(copy))
    if (legacy) set(from, "sectionPageTarget", null)
    return { edits }
}
