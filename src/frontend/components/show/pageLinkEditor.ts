import type { Show, SlideData } from "../../../types/Show"
import { groupLayout } from "./groupLayout"
import type { PageLink } from "./pageLinks"
import { exitPage, staysHere, endsRoute, type Ending, type ExitMode, routeTags, routesOf, type Route } from "./pageRoutes"
import { pageList } from "./sectionEditor"

// Pure state of the page route editor. Every index is an absolute layout index in the
// flat layoutSlides, so a source and its target may lie in the same song, in another
// one, before or after. A rule is made whole as a draft, page by page and choice by
// choice, and written as one entry when it is confirmed: nothing here touches history
// on a pick, a toggle, a step back or a cancel.

export type LinkStage = "source" | "target" | "start"
// What the editor says about the step in progress: the page a click chooses next, a rule
// that is whole and waits to be confirmed, or a removal that waits to be confirmed.
export type LinkStep = LinkStage | "confirm" | "delete"
export type LinkPlan = { edits: Record<number, Record<string, unknown>>; error?: "invalid" | "locked" | "ambiguous" | "conflict" | "stale" }
export type LinkEdits = LinkPlan["edits"]
// planRoute of the route helper, bound to the layout of the moment
export type RoutePlanner = (from: number, editId: string | null, draft: Route | null) => LinkPlan
export type LinkError = NonNullable<LinkPlan["error"]> | "refused"
// A raw tag of a page as routeTags gives it: its level, 0 the innermost, and its label as stored
export type LinkTag = { level: number; label: string }

// The rule being made, before it is a route: where it lands, when it applies, what it
// enters, which tags of either end are shown, and the repeat it comes back by.
export interface LinkDraft {
    manual?: boolean
    visit?: number
    ending?: Ending
    exit?: ExitMode
    continuous?: boolean
    to: number | null
    when: string | null
    next: string | null
    sourceLevels: number[] | null
    targetLevels: number[] | null
    repeat: { start: number | null; total: number; levels: number[] | null } | null
}

export interface LinkPick {
    stage: LinkStage // what the next click on a page chooses
    from: number | null // the chosen source page
    band: number | null // the level of the band the source was picked by, when it was
    editId: string | null // the rule being changed, a legacy one by its id; null for a new rule
    draft: LinkDraft | null // the rule being made; null while the rules of the source are listed
    removing: string | null // the rule a pressed Remove asks about, by its id
    ground: string // the layout as far as routes are concerned, when the source was chosen
}

export interface LinkResult {
    pick: LinkPick
    save?: LinkEdits // one history entry is to be written
    error?: LinkError
    pages: number[] // the pages a refusal names
}

export const emptyLinkPick: LinkPick = { stage: "source", from: null, band: null, editId: null, draft: null, removing: null, ground: "" }

const valid = (page: number) => Number.isSafeInteger(page) && page >= 0

// The pages of a layout, flat, as the view holds them and as history counts them. Each
// entry of the layout that has a slide comes as a page, then the children of its slide in
// the order of the show, each with what the entry keeps for it. An entry without a slide,
// or none at all, is left out, and so is a child the entry keeps but the slide does not
// list. A child the slide lists and the entry keeps nothing for is a page of its own.
// This is GetLayout, rule for rule: an index here is the page the view shows at it.
export function flattenLayout(entries: SlideData[] | undefined, slides: Show["slides"] | undefined): SlideData[] {
    const pages: SlideData[] = []
    entries?.forEach((entry) => {
        const slide = entry && slides?.[entry.id]
        if (!entry || !slide) return
        const { children, ...parent } = entry
        pages.push(parent)
        slide.children?.forEach((id: string) => {
            const child = children?.[id]
            pages.push(child ? { id, ...child, parent: entry.id } : { id, parent: entry.id })
        })
    })
    return pages
}

// A value with the keys of every object in it in one order, so that two layouts that hold
// the same rules under the same names have one ground whichever way they were written.
function settled(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(settled)
    if (!value || typeof value !== "object") return value ?? null
    return Object.keys(value)
        .sort()
        .map((key) => [key, settled((value as Record<string, unknown>)[key])])
}

// The layout as far as page routes are concerned: where every page is, what it carries
// for a route, and the pages a rule may not be saved on. Two layouts with one ground
// differ in nothing a pick relies on: the labels a rule is conditional on and shows,
// the identity of a page, where it continues to, and its rules. A page that moved or
// left, a rule, a label or a lock that appeared, changed or went each change the ground;
// which song is browsed, where the live page is, a colour, a join and a copy of the same
// layout do not.
export function linkGround(layout: SlideData[], locked: number[]) {
    const keys = (slide: SlideData) => Object.keys(slide).filter((key) => key.startsWith("section") && !/^section(Styles|Anchor|Sources)$/.test(key))
    const value = (slide: SlideData, key: string) => settled((slide as unknown as Record<string, unknown>)[key])
    return JSON.stringify([layout.map((slide) => (slide ? [slide.id ?? null, ...keys(slide).map((key) => [key, value(slide, key)])] : [null])), locked])
}

// What the route helper reads from the pages of a layout, as the show holds them. The helper
// itself is the reader of every stand made without one.
export interface RouteReader {
    routesOf(layout: SlideData[]): Route[]
    tagsOf(slide: SlideData): LinkTag[]
}
const helper: RouteReader = { routesOf, tagsOf: routeTags }

export interface LinkStand {
    layout: SlideData[] // to plan on, flat as the view is
    locked: number[] // the pages a rule may not be saved on
    ground: string | null // null when the show has no such layout: nothing is picked, written or jumped
    links?: PageLink[] // the legacy links as the page link helper lists them; a stand made by hand may carry them
    routes: Route[] // every rule of the layout, legacy, broken and conditional ones
    writable: boolean // history writes to the active layout of the active show, and to no other
    reader?: RouteReader // how the rules and the tags of the layout are read; the helper's way where none is given
}

// The tags of a page as a stand reads them: its reader's way, or the helper's.
const tagsOfPage = (now: LinkStand, slide: SlideData) => (now.reader?.tagsOf ?? routeTags)(slide)

// What a step of the editor is made on, read at that moment from the show as it is held
// now. The view holds a copy of the layout that the app brings up to date a moment after
// every change, so right after a save or an undo it is still the one from before: it is
// never asked. The layout is the one of the view by its id, never one guessed from its
// pages, and where the show has no such layout there is nothing to stand on.
export function linkStand(layoutId: string | null | undefined, show: Show | null | undefined, read: RouteReader = helper): LinkStand {
    const live = layoutId ? show?.layouts?.[layoutId] : undefined
    const nowhere: LinkStand = { layout: [], locked: [], ground: null, routes: [], writable: false, reader: read }
    if (!live) return nowhere
    const layout = flattenLayout(live.slides, show?.slides)
    const locked = linkLockedPages(groupLayout(layout), layout, show?.slides)
    return { layout, locked, ground: linkGround(layout, locked), routes: read.routesOf(layout), writable: show?.settings?.activeLayout === layoutId, reader: read }
}

// The step the editor shows: a removal that waits to be confirmed, a rule that is whole, or
// the page a click chooses next. The panes say the same, except that a whole rule has its
// target chosen again by a click, and a removal lets no click choose anything.
export function linkStep(pick: LinkPick): LinkStep {
    if (pick.removing !== null) return "delete"
    if (pick.draft && whole(pick.draft)) return "confirm"
    return pick.stage
}

// Every step is made on the ground its pick was chosen on. Where the show has no such
// layout, or the layout is no longer that one, the pick is dropped whole and nothing is
// written: not one step back, for there is nothing left to step back to. A rule that came
// back with an undo, a page or a label that moved, changed or left, a lock that was set.
// Where the layout may not be written to, a step that writes is refused and the pick is
// dropped as well.
function gone(pick: LinkPick, now: LinkStand): LinkResult | null {
    // nothing stands on a layout the show does not hold, whether or not something was chosen
    if (now.ground === null) return { pick: emptyLinkPick, error: "stale", pages: [] }
    if (pick.from !== null && pick.ground !== now.ground) return { pick: emptyLinkPick, error: "stale", pages: [] }
    return null
}

function readonly(now: LinkStand): LinkResult | null {
    return now.writable ? null : { pick: emptyLinkPick, error: "refused", pages: [] }
}

// The pick to hold while the layout changes under it: the same one on the same ground, none on another.
export function keepLinkGround(pick: LinkPick, ground: string | null): LinkPick {
    return pick.from === null || pick.ground === ground ? pick : emptyLinkPick
}

// The rules that leave from a page, as the layout holds them.
export function routesFrom(routes: Route[], from: number) {
    return routes.filter((route) => route.from === from)
}

// A rule is whole once it lands somewhere, and a repeating one once it also comes back somewhere.
export function defaultEnding(layout: SlideData[], page: number, levels: number[] | null = null): Ending {
    const tags = routeTags(layout[page])
    const tag = (levels?.length === 1 ? tags.find((t) => t.level === levels[0]) : undefined) ?? tags.find((t) => t.level === 0) ?? tags[0]
    const action = exitPage(layout, page, "song", null) === null ? "hold" : "song"
    return tag ? { kind: "section", page, level: tag.level, label: tag.label, action } : { kind: "page", page, action }
}
export function whole(draft: LinkDraft) {
    return draft.to !== null && (!draft.repeat || draft.repeat.start !== null)
}

// The pick with another draft: the stage follows it, as what the next click chooses does.
function drafting(pick: LinkPick, draft: LinkDraft): LinkPick {
    return { ...pick, draft, removing: null, stage: draft.repeat && draft.repeat.start === null ? "start" : "target" }
}

// The tag of a page that counts one pass, where it counts it under one name: a page that
// carries two names for one pass is not guessed from.
function passTag(tags: LinkTag[], ordinal: number): LinkTag | null {
    const found = tags.filter((tag) => passOrder(tag.label) === ordinal)
    return found.length === 1 ? found[0] : null
}

// The lowest pass a page counts, where it counts one and names it once.
function lowestPass(tags: LinkTag[]): LinkTag | null {
    const ordinals = tags.map((tag) => passOrder(tag.label)).filter((ordinal): ordinal is number => ordinal !== null)
    return ordinals.length ? passTag(tags, Math.min(...ordinals)) : null
}

// The pass after the last one the rules of a page answer for, where the page carries that one
// and names it once; nothing where the rules answer for no pass, or the page for that one.
function followingPass(rules: Route[], tags: LinkTag[]): string | null {
    const ordinals = rules.map((route) => (route.when ? passOrder(route.when) : null)).filter((ordinal): ordinal is number => ordinal !== null)
    return ordinals.length ? (passTag(tags, Math.max(...ordinals) + 1)?.label ?? null) : null
}

// A new rule of a source. A page without a rule opens one that applies every time. Where the
// default is taken, by a legacy link or a default rule, the rule opens under the first free
// pass of the page, a pass before any other tag, so that it is a branch and not a conflict.
// Where only passes are taken, it opens under the pass after the last of them that the page
// carries, and nowhere else, for nothing is guessed: the default stays one choice away.
// Where that condition is a pass of the page, the rule shows that pass alone by default, so
// that a badge never says the second pass and shows the first; a source picked as a band
// shows the tag of that band instead, and every chip stays the user's to change. Nothing
// repeats, and nothing is entered.
function newDraft(now: LinkStand, from: number, band: number | null): LinkDraft {
    const rules = routesFrom(now.routes, from).filter((r) => !r.manual && !r.visit)
    const taken = new Set(rules.map((route) => route.when))
    const tags = tagsOfPage(now, now.layout[from])
    const free = (labels: string[]) => labels.find((label) => !taken.has(label)) ?? null
    const when = taken.has(null) ? free(passLabels(tags)) : rules.length ? followingPass(rules, tags) : null
    const pass = when !== null && passOrder(when) !== null ? (tags.find((tag) => tag.label === when)?.level ?? null) : null
    const sourceLevels = band !== null ? [band] : pass !== null ? [pass] : null
    const visits = routesFrom(now.routes, from)
        .filter((route) => !!route.visit)
        .map((route) => route.visit)
    // Never infer a pass from verse/chorus. Continue an existing visit sequence
    // or offer a visit when no automatic branch is available.
    const visit = when === null && (taken.has(null) || visits.length) ? Array.from({ length: visits.length + 1 }, (_, i) => i + 1).find((n) => !visits.includes(n)) : undefined
    return { to: null, when, next: null, sourceLevels, targetLevels: null, repeat: null, ...(visit ? { visit } : {}) }
}

// The rule of a route, as it is stored, opened to be changed; `choice` is what it opens with instead.
function opened(pick: LinkPick, route: Route, when: string | null, choice: Partial<LinkDraft> = {}): LinkPick {
    const repeat = route.repeat
    return drafting(
        { ...pick, editId: route.id },
        {
            ...(route.visit ? { visit: route.visit } : {}),
            ...(route.manual ? { manual: true } : {}),
            ...(route.exit ? { exit: route.exit } : {}),
            ...(route.ending ? { ending: route.ending } : {}),
            ...(route.continuous ? { continuous: true } : {}),
            to: route.to ?? null,
            when,
            next: route.next ?? null,
            sourceLevels: route.sourceLevels ? [...route.sourceLevels] : null,
            targetLevels: route.targetLevels ? [...route.targetLevels] : null,
            repeat: repeat ? { start: repeat.start ?? null, total: repeat.total, levels: repeat.levels ? [...repeat.levels] : null } : null,
            ...choice
        }
    )
}

// A page was clicked in the source stage. It becomes the chosen source, picked as its
// whole band when a band was clicked. A source without a rule opens a new one at once;
// one with rules, a legacy or a broken one too, has them listed to be edited, added to or
// removed: nothing there is replaced by a pick.
export function pickLinkSource(pick: LinkPick, page: number, now: LinkStand, band: number | null = null): LinkResult {
    const lost = gone(pick, now)
    if (lost) return lost
    if (!valid(page) || page >= now.layout.length) return { pick, error: "invalid", pages: [] }
    if (now.locked.includes(page)) return { pick, error: "locked", pages: [page] }
    const refused = readonly(now)
    if (refused) return refused
    const source: LinkPick = { stage: "source", from: page, band, editId: null, draft: null, removing: null, ground: now.ground ?? "" }
    return { pick: routesFrom(now.routes, page).length ? source : drafting(source, newDraft(now, page, band)), pages: [] }
}

// Whether a repeat may come back to a page: an earlier one, or the page itself, of the song
// the rule leaves from, as the route helper requires; and its exit lies outside the repeated pages.
function repeatFits(now: LinkStand, end: number, start: number, exit: number | null) {
    const song = groupLayout(now.layout).find((pages) => pages.includes(end))
    return !!song?.includes(start) && start <= end && (exit === null || exit < start || exit > end)
}

// A page was clicked while a rule is being made. In the target stage it is where the rule
// lands, or where it leaves to once a repeat is sung; in the start stage it is where the
// repeat comes back to. A band is its first page, and the tag shown by default. Nothing is
// planned and nothing saved: a refusal names the page and keeps the rule as it was.
export function pickLinkEnd(pick: LinkPick, page: number, now: LinkStand, band: number | null = null): LinkResult {
    const lost = gone(pick, now)
    if (lost) return lost
    const draft = pick.draft
    if (pick.from === null || !draft || pick.removing !== null) return { pick, pages: [] }
    const refused = readonly(now)
    if (refused) return refused
    if (!valid(page) || page >= now.layout.length) return { pick, error: "invalid", pages: [] }
    if (pick.stage === "start") {
        // a repeat never comes back to a locked page, nor to one of another song or among those it repeats
        if (now.locked.includes(page)) return { pick, error: "locked", pages: [page] }
        if (!repeatFits(now, pick.from, page, staysHere(draft.exit) || draft.exit === "coda" || draft.exit === "finish" ? null : draft.to)) return { pick, error: "invalid", pages: [] }
        return { pick: drafting(pick, { ...draft, repeat: { ...draft.repeat!, start: page, levels: band === null ? null : [band] } }), pages: [] }
    }
    // no page continues to itself, and a locked page is never landed on
    if (page === pick.from) return { pick, error: "invalid", pages: [] }
    if (now.locked.includes(page)) return { pick, error: "locked", pages: [page] }
    // the exit of a repeat lies outside the pages it repeats
    if (draft.exit !== "coda" && draft.exit !== "finish" && draft.repeat?.start !== null && draft.repeat?.start !== undefined && !repeatFits(now, pick.from, draft.repeat.start, page)) return { pick, error: "invalid", pages: [] }
    return { pick: drafting(pick, { ...draft, exit: draft.exit === "coda" ? "coda" : draft.exit === "finish" ? "finish" : undefined, ...(draft.exit === "coda" ? { ending: defaultEnding(now.layout, page, band === null ? null : [band]) } : {}), to: page, targetLevels: band === null ? null : [band] }), pages: [] }
}

// New was pressed for the chosen source: a rule of its own is made, next to those it has.
export function newLinkRoute(pick: LinkPick, now: LinkStand): LinkResult {
    const lost = gone(pick, now)
    if (lost) return lost
    const refused = readonly(now)
    if (refused) return refused
    if (pick.from === null) return { pick, pages: [] }
    if (now.locked.includes(pick.from)) return { pick, error: "locked", pages: [pick.from] }
    return { pick: drafting(pick, newDraft(now, pick.from, pick.band)), pages: [] }
}

function ruleOf(pick: LinkPick, routeId: string, now: LinkStand) {
    return pick.from === null ? undefined : routesFrom(now.routes, pick.from).find((route) => route.id === routeId)
}

// The tag a legacy link of a page is converted under: the first pass the page carries itself,
// where it carries one and names it once, for a rule may only be conditional on a label of
// its own page.
function firstPassOfPage(now: LinkStand, page: number | null): LinkTag | null {
    return page !== null && valid(page) && page < now.layout.length ? lowestPass(tagsOfPage(now, now.layout[page])) : null
}
export function firstPassOf(now: LinkStand, page: number | null): string | null {
    return firstPassOfPage(now, page)?.label ?? null
}

// Edit was pressed on a rule of the chosen source: it opens as it is, a legacy one too, by
// the id the layout gives it, and changes only once what it became is confirmed.
export function editLinkRoute(pick: LinkPick, routeId: string, now: LinkStand): LinkResult {
    const lost = gone(pick, now)
    if (lost) return lost
    const refused = readonly(now)
    if (refused) return refused
    const route = ruleOf(pick, routeId, now)
    return { pick: route ? opened(pick, route, route.when ?? null) : pick, pages: [] }
}

// Convert was pressed on a legacy rule of the chosen source. It opens as a rule for the first
// pass the page carries, showing that pass alone of its tags; the page it lands on shows its
// inner name only, where it has one; and the pass after the first is entered on the jump,
// where that page carries it under one name, so that the rule is not taken round and round
// on the same pass. Each of these stays a choice in the editor. Where the page carries no
// first pass, or names one twice, or the page it lands on names the next one twice, nothing
// is guessed: that one is left as it was, for the editor. Confirmed, it is a rule like any
// other and a legacy link no longer.
export function convertLinkRoute(pick: LinkPick, routeId: string, now: LinkStand): LinkResult {
    const lost = gone(pick, now)
    if (lost) return lost
    const refused = readonly(now)
    if (refused) return refused
    const route = ruleOf(pick, routeId, now)
    const first = route?.legacy ? firstPassOfPage(now, pick.from) : null
    if (!route || !first) return { pick, pages: [] }
    const landed = route.to !== null && route.to < now.layout.length ? tagsOfPage(now, now.layout[route.to]) : []
    const after = passTag(landed, passOrder(first.label)! + 1)?.label ?? null
    return { pick: opened(pick, route, first.label, { sourceLevels: [first.level], targetLevels: landed.some((tag) => tag.level === 0) ? [0] : null, next: after }), pages: [] }
}

// Remove was pressed on a rule of the chosen source: it is named, and goes only once that is confirmed.
export function askRemoveLinkRoute(pick: LinkPick, routeId: string, now: LinkStand): LinkResult {
    const lost = gone(pick, now)
    if (lost) return lost
    const refused = readonly(now)
    if (refused) return refused
    return { pick: ruleOf(pick, routeId, now) ? { ...pick, removing: routeId } : pick, pages: [] }
}

// Confirm on a removal: the rule goes, in one plan.
export function removeLinkRoute(pick: LinkPick, now: LinkStand, plan: RoutePlanner): LinkResult {
    const lost = gone(pick, now)
    if (lost) return lost
    const refused = readonly(now)
    if (refused) return refused
    if (pick.removing === null || pick.from === null) return { pick, pages: [] }
    if (now.locked.includes(pick.from)) return { pick, error: "locked", pages: [pick.from] }
    const result = plan(pick.from, pick.removing, null)
    if (result.error) return { pick, error: result.error, pages: [pick.from] }
    return { pick: emptyLinkPick, save: result.edits, pages: [] }
}

// Confirm: the rule as it stands is planned once and written as one history entry, then the
// editor holds nothing. A rule that is not whole is never planned; a refused plan names why
// and keeps the rule, so that it can be changed and confirmed again. The id and the page of
// the draft are the rule's own: the helper makes none of the draft's.
export function confirmLinkRoute(pick: LinkPick, now: LinkStand, plan: RoutePlanner): LinkResult {
    const lost = gone(pick, now)
    if (lost) return lost
    const refused = readonly(now)
    if (refused) return refused
    if (pick.removing !== null) return removeLinkRoute(pick, now, plan)
    const draft = pick.draft
    const from = pick.from
    if (!draft || from === null) return { pick, pages: [] }
    if (!whole(draft)) return { pick, error: "invalid", pages: [] }
    if (now.locked.includes(from)) return { pick, error: "locked", pages: [from] }
    const result = plan(from, pick.editId, { id: pick.editId ?? "", from, ...draft })
    if (result.error) return { pick, error: result.error, pages: [from, draft.to, draft.ending?.page, draft.repeat?.start].filter((i): i is number => i !== null && i !== undefined && now.locked.includes(i)) }
    return { pick: emptyLinkPick, save: result.edits, pages: [] }
}

// The repeat switch. On, the rule asks for the page the repeat comes back to, and the target
// it had is where it leaves to after the last pass. Off, the repeat goes and the target stays.
export function toggleLinkRepeat(pick: LinkPick): LinkPick {
    const draft = pick.draft
    if (!draft || pick.removing !== null) return pick
    return drafting(pick, draft.repeat ? { ...draft, repeat: null, continuous: undefined, exit: draft.exit === "next" ? undefined : draft.exit } : { ...draft, repeat: { start: null, total: 2, levels: null } })
}

// The least a section is sung by a rule, the first pass counted among the times.
export const totalLeast = 2

// The count a rule repeats by, as typed: a whole number of two at least, as many as the route
// helper keeps, and nothing for any other text, so that nothing is made of a blank, a one or a fraction.
export function parseTotal(text: string): number | null {
    const count = /^\s*(\d+)\s*$/.exec(text) ? Number(text) : NaN
    return Number.isSafeInteger(count) && count >= totalLeast ? count : null
}

// When the rule applies, what it enters and how often the section is sung, as chosen. A count
// is taken only as a whole number of two at least, the first pass being one of them: anything
// else is no choice, and the rule keeps the count it had.
export type RouteChoice = { ending?: Ending; when?: string | null; next?: string | null; total?: number; visit?: number | null; manual?: boolean; exit?: ExitMode | "page"; continuous?: boolean }

export function setLinkDraft(pick: LinkPick, choice: RouteChoice, layout: SlideData[] = []): LinkPick {
    const draft = pick.draft
    if (!draft || pick.removing !== null) return pick
    const next = { ...draft }
    // What the choice changed; a choice that changes nothing hands the pick back as it is.
    const before = JSON.stringify(next)
    if (choice.manual !== undefined) next.manual = choice.manual || undefined
    if (choice.visit !== undefined) next.visit = choice.visit ?? undefined
    if (choice.visit) {
        next.when = null
        next.manual = undefined
    }
    if (choice.manual || choice.when) next.visit = undefined
    if (choice.continuous !== undefined && draft.repeat) next.continuous = choice.continuous || undefined
    if (choice.ending && draft.exit === "coda") next.ending = choice.ending
    if (choice.exit && pick.from !== null) {
        next.exit = choice.exit === "page" ? undefined : choice.exit
        const keep = !draft.exit || draft.exit === "finish" || draft.exit === "coda" ? draft.to : null
        next.to = exitPage(layout, pick.from, next.exit, keep)
        if (endsRoute(next.exit)) next.next = null
        next.ending = next.exit === "coda" && next.to !== null ? defaultEnding(layout, next.to, draft.targetLevels) : undefined
        if (next.to !== draft.to) next.targetLevels = null
    }
    if (choice.when !== undefined) {
        next.when = choice.when
        // A newly selected pass starts with its own name, not the old pass labels.
        if (choice.when && pick.from !== null && pick.band === null && layout[pick.from] && choice.when !== draft.when) {
            const selected = routeTags(layout[pick.from]).find((tag) => tag.label === choice.when)
            if (selected) next.sourceLevels = [selected.level]
        }
    }
    if (choice.next !== undefined) next.next = choice.next
    if (choice.total !== undefined && draft.repeat && Number.isSafeInteger(choice.total) && choice.total >= totalLeast) next.repeat = { ...draft.repeat, total: choice.total }
    return before === JSON.stringify(next) ? pick : drafting(pick, next)
}

// The tags of a page a rule shows: those of the chosen levels, in the order of the page.
export function chosenTags(levels: number[] | null, tags: LinkTag[]): LinkTag[] {
    return levels === null ? tags : tags.filter((tag) => levels.includes(tag.level))
}

// A tag of one end was pressed. Each level of the page is chosen on its own, any number of
// them and none too: every level is every label (null), no level is no label ([]), and some
// of them are those levels. The other ends are left as they are.
export function toggleLinkLevel(pick: LinkPick, end: "source" | "target" | "start", level: number, now: LinkStand): LinkPick {
    const draft = pick.draft
    const page = end === "source" ? pick.from : end === "target" ? draft?.to : draft?.repeat?.start
    if (!draft || pick.removing !== null || page === null || page === undefined || page >= now.layout.length) return pick
    const every = tagsOfPage(now, now.layout[page])
        .map((tag) => tag.level)
        .filter((other, i, all) => all.indexOf(other) === i)
    if (!every.includes(level)) return pick
    const current = end === "source" ? draft.sourceLevels : end === "target" ? draft.targetLevels : draft.repeat!.levels
    const set = new Set(current ?? every)
    if (set.has(level)) set.delete(level)
    else set.add(level)
    const levels = set.size === every.length ? null : [...set].sort((a, b) => a - b)
    if (end === "source") return drafting(pick, { ...draft, sourceLevels: levels })
    if (end === "target") return drafting(pick, { ...draft, targetLevels: levels })
    return drafting(pick, { ...draft, repeat: { ...draft.repeat!, levels } })
}

// Back steps the rule being made once: the page it leaves to, then the page the repeat
// comes back to, then the repeat itself, and at last the rule, which returns to the rules
// of its source. A removal asked about is forgotten first.
export function backLinkPick(pick: LinkPick, now: LinkStand): LinkResult {
    const lost = gone(pick, now)
    if (lost) return lost
    if (pick.removing !== null) return { pick: { ...pick, removing: null }, pages: [] }
    const draft = pick.draft
    if (!draft || pick.from === null) return { pick, pages: [] }
    if (draft.to !== null) return { pick: drafting(pick, { ...draft, exit: undefined, ending: undefined, to: null, targetLevels: null }), pages: [] }
    if (draft.repeat && draft.repeat.start !== null) return { pick: drafting(pick, { ...draft, repeat: { ...draft.repeat, start: null, levels: null } }), pages: [] }
    if (draft.repeat) return { pick: drafting(pick, { ...draft, repeat: null, continuous: undefined }), pages: [] }
    return cancelLinkPick(pick, now)
}

// Cancel and Esc: a removal asked about is forgotten, a rule being made is dropped, and a
// source is let go of. A source with rules has them listed again, for another to be chosen.
// Nothing of it is written.
export function cancelLinkPick(pick: LinkPick, now: LinkStand): LinkResult {
    const lost = gone(pick, now)
    if (lost) return lost
    if (pick.removing !== null) return { pick: { ...pick, removing: null }, pages: [] }
    if (pick.draft && pick.from !== null && routesFrom(now.routes, pick.from).length) return { pick: { ...pick, stage: "source", editId: null, draft: null }, pages: [] }
    return { pick: emptyLinkPick, pages: [] }
}

// A band is picked as its whole run: the link leaves from the last page of the run and lands on its first.
export function runPage(stage: LinkStage, run: { from: number; to: number }) {
    return stage === "source" ? run.to : run.from
}

// Pages a rule may not be saved on, whatever song they are in: a page whose slide is
// locked, and every page of a song whose title is locked, which locks the song as it
// locks its section labels.
export function linkLockedPages(groups: number[][], layout: SlideData[], slides: Show["slides"] | undefined): number[] {
    const locked = new Set<number>()
    const isLocked = (i: number) => !!layout[i] && !!slides?.[layout[i].id]?.locked
    for (const group of groups) {
        if (group.length && isLocked(group[0])) for (const page of group) locked.add(page)
    }
    layout.forEach((_, page) => {
        if (isLocked(page)) locked.add(page)
    })
    return [...locked].sort((a, b) => a - b)
}

// The notice of a refused step. Locked pages are named when they are known.
export function linkNotice(error: LinkError | undefined, pages: number[], text: (key: string, values?: string[]) => string) {
    if (error === "invalid" || error === "ambiguous" || error === "conflict" || error === "refused" || error === "stale") return { kind: error, text: text("show.page_link_" + error) }
    return { kind: "locked", text: pages.length ? text("show.page_link_locked", [pageList(pages)]) : text("show.page_link_locked_generic") }
}

// Whether a page of the copy the view holds is the page of the layout at the same index:
// the two list the same pages in the same order. A click names a page by that index, so
// it is made only while this holds. A save changes no page, only what a page refers to,
// so the copy stays true across one; a page that moved, came or went makes it untrue
// until the view brings a new copy.
export function samePages(view: SlideData[], layout: SlideData[]) {
    return view.length === layout.length && view.every((slide, i) => slide?.id === layout[i]?.id)
}

export const linkLaneHeight = 24

export interface LinkCell {
    arrivals: Route[] // the rules that land on the page, one line each
    sources: Route[] // the rules that leave from it, one line each
}

// What the lane under the thumbnails shows for each page of a song, and how many lines
// every tile of each display row reserves: as many as the fullest tile of the row needs,
// so that the thumbnails of a row stay level. A row without a rule reserves none.
export function linkLane(routes: Route[], pages: number[], columns: number) {
    const width = Math.max(1, columns)
    const cells: (LinkCell | null)[] = pages.map((page) => {
        const arrivals = routes.filter((route) => route.to === page && !staysHere(route.exit))
        const sources = routes.filter((route) => route.from === page)
        return arrivals.length || sources.length ? { arrivals, sources } : null
    })
    const lines = (cell: LinkCell | null) => (cell ? cell.arrivals.length + cell.sources.length : 0)
    const rows: number[] = []
    for (let page = 0; page < cells.length; page += width) rows.push(Math.max(0, ...cells.slice(page, page + width).map(lines)))
    return { cells, rows }
}

// A page as the editor names it: its number, its song, its section labels and its text.
export interface LinkPage {
    index: number
    number: string
    name: string
    labels: string[]
    text: string
}

export function linkPage(index: number | null, names: string[], texts: string[], labels: string[][]): LinkPage | null {
    if (index === null || !valid(index) || index >= names.length) return null
    return { index, number: String(index + 1), name: names[index] ?? "", labels: labels[index] ?? [], text: texts[index] ?? "" }
}

// The ordinal of a tag that counts the passes of a song, such as 第一遍, 2遍 or 1st time,
// as the repeat labels of the palette read in any language; null for any other tag.
const digits: Record<string, number> = { 零: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 }

function count(text: string): number | null {
    if (/^\d+$/.test(text)) return Number(text)
    // 一 to 九, and 十 on its own: a digit on its own
    if (text.length === 1) return text === "十" ? 10 : (digits[text] ?? null)
    // 十, 十一, 二十, 二十一: a digit before and after the tens
    if (!/^[零一二两三四五六七八九十]+$/.test(text) || !text.includes("十")) return null
    const [tens, ones] = text.split("十")
    const tensValue = tens ? digits[tens] : 1
    const onesValue = ones ? digits[ones] : 0
    return tensValue === undefined || onesValue === undefined ? null : tensValue * 10 + onesValue
}

export function passOrder(label: string): number | null {
    const name = label.replace(/^custom:/, "").trim()
    const zh = /^(?:第\s*)?([零一二两三四五六七八九十\d]+)\s*(?:遍|次|回|轮)$/.exec(name)
    if (zh) return count(zh[1])
    const en = /^(\d+)\s*(?:st|nd|rd|th)?[\s-]*(?:time|pass|x)?$/i.exec(name)
    return en ? Number(en[1]) : null
}

// The tags that count passes, the lowest first.
function passLabels(tags: LinkTag[]) {
    return tags
        .map((tag) => tag.label)
        .filter((label) => passOrder(label) !== null)
        .sort((a, b) => passOrder(a)! - passOrder(b)!)
}

// The tag that names the first pass among those given, where one does and names it once.
export function firstPassTag(labels: string[]): string | null {
    return lowestPass(labels.map((label) => ({ level: 0, label })))?.label ?? null
}

// Every raw tag of a layout, in the order they first come.
export function layoutTags(layout: SlideData[], tagsOf: (slide: SlideData) => LinkTag[]): string[] {
    return [...new Set(layout.flatMap((slide) => (slide ? tagsOf(slide).map((tag) => tag.label) : [])))]
}

// The raw tags a rule of a page may be conditional on: those of the page, a pass before any
// other. A rule answers for a label of its own page only, as the route helper keeps it.
export function whenTags(page: LinkTag[]): string[] {
    const labels = page.map((tag) => tag.label)
    const passes = passLabels(page)
    return [...passes, ...labels.filter((label) => passOrder(label) === null && !passes.includes(label))]
}

// The raw tags a jump may enter: those of the page it lands on first, then every other tag
// of the layout in the order they first come.
export function nextTags(target: LinkTag[] | null, all: string[]): string[] {
    return [...new Set([...(target ?? []).map((tag) => tag.label), ...all])]
}

// The pages inside a repeat, from the one it comes back to up to the page before its end,
// that continue elsewhere by a whole rule of their own: followed, such a rule leaves the
// repeated pages early. The editor says so, and nothing is changed or refused for it. Only
// the rules that apply while the repeat is sung are counted: where the repeat is conditional
// on a pass, the rule of a page under that very pass, or else its default one; where it is
// not, any rule, for any pass may be on. A rule to the page that comes next anyway goes
// where the repeat would go too, and is not counted.
export function repeatEscapes(routes: Route[], end: number, start: number | null, when: string | null = null): number[] {
    if (start === null || start >= end) return []
    const pages = new Set<number>()
    for (let page = start; page < end; page++) {
        const own = routes.filter((route) => route.from === page && !route.manual)
        const exact = when === null ? [] : own.filter((route) => route.when === when)
        const applies = exact.length ? exact : when === null ? own : own.filter((route) => route.when === null)
        if (applies.some((route) => route.to !== null && route.to !== page + 1)) pages.add(page)
    }
    return [...pages].sort((a, b) => a - b)
}

// The pages a repeat covers, as the editor names them: 4–6 while the start lies before the
// end inside one song, and both pages with an arrow wherever else they lie. Songs are told
// apart as the layout tells them, and as the route helper does: a page without a parent starts one.
export function routeSpan(layout: SlideData[], end: number, start: number) {
    const song = groupLayout(layout).find((pages) => pages.includes(start))
    return song?.includes(end) && start < end ? `${start + 1}–${end + 1}` : `${start + 1} → ${end + 1}`
}

// What the editor shows of the rule being made: each end by its number and the tags chosen
// to be shown, what the rule is conditional on, the repeat and what it enters.
export interface LinkPreview {
    from: { number: string; tags: string[] } | null
    when: string
    repeat: { span: string; total: number; start: { number: string; tags: string[] } | null } | null
    to: { number: string; tags: string[] } | null
    next: string
    text: string // all of it in one line, for the accessible name
}

export function linkPreview(pick: LinkPick, now: LinkStand, text: (label: string) => string = (label) => label): LinkPreview {
    const draft = pick.draft
    if (!draft || pick.from === null) return { from: null, when: "", repeat: null, to: null, next: "", text: "" }
    const end = (page: number | null, levels: number[] | null) => {
        if (page === null || page >= now.layout.length) return null
        const tags = chosenTags(levels, tagsOfPage(now, now.layout[page])).map((tag) => text(tag.label))
        return { number: String(page + 1), tags }
    }
    const name = (label: string | null) => (label ? text(label) : "")
    const repeat = draft.repeat ? { span: draft.repeat.start === null ? "" : routeSpan(now.layout, pick.from, draft.repeat.start), total: draft.repeat.total, start: end(draft.repeat.start, draft.repeat.levels) } : null
    const from = end(pick.from, draft.sourceLevels)
    const to = end(draft.to, draft.targetLevels)
    const when = name(draft.when)
    const next = name(draft.next)
    const joined = (part: { number: string; tags: string[] } | null) => (part ? "#" + part.number + (part.tags.length ? " " + part.tags.join(" / ") : "") : "—")
    const words = [joined(from), when, repeat ? [repeat.span, "×" + repeat.total].filter(Boolean).join(" ") : "", joined(to), next ? "→ " + next : ""].filter(Boolean)
    return { from, when, repeat, to, next, text: words.join(" · ") }
}
