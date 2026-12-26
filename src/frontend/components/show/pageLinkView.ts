import type { Dictionary } from "../../../types/Settings"
import type { SlideData } from "../../../types/Show"
import { staysHere, type Route } from "./pageRoutes"
import { sectionContrast, sectionText } from "./groupLayout"

// The badges PageLink.svelte draws for one manual continuation from one page to another:
// on the page it leaves from (source), where a click jumps, and on the page it lands on
// (target). Indexes are absolute and zero based. A badge names the pass a rule is
// conditional on and the tags chosen to be shown of the page it leaves from, so that the
// branches of one page are told apart; the page it lands on; and of that page the chosen
// names only.

export type PageLinkKind = "source" | "target"

// The badge is never taller than pageLinkHeight, so it fits a lane of pageLinkLane.
export const pageLinkHeight = 22
export const pageLinkLane = 24

export const pageLinkGlyphs = { ahead: "→", back: "↶", landing: "↳", loop: "↻" } as const

// The page a rule lands on, or null once that page is gone.
export function pageLinkPage(to: number | null | undefined, layoutSlides: SlideData[]) {
    return typeof to === "number" && Number.isInteger(to) && to >= 0 && to < layoutSlides.length ? to : null
}

// A string of the show's dictionary with its $1, $2… replaced. What is not translated yet is left as its key.
function text(dictionary: Dictionary, key: string, values: string[] = []) {
    const wording: string = dictionary?.show?.[key] ?? "show." + key
    return values.length ? wording.replace(/\$(\d+)/g, (match, index: string) => values[Number(index) - 1] ?? match) : wording
}

// The tags of a page a rule shows: those of the chosen levels, in the order of the page;
// every tag where none were chosen in particular.
function chosen(levels: number[] | null | undefined, tags: { level: number; label: string }[]) {
    return levels === null || levels === undefined ? tags : tags.filter((tag) => levels.includes(tag.level))
}

export interface PageLinkView {
    kind: PageLinkKind
    page: number | null // zero based index of the page the rule lands on; null when it is gone
    number: string // for a source the page it lands on and for a target the page it arrives from, counted from one; "" when the rule is broken
    arrow: string // the way of the last jump: ahead, back, or where a rule lands
    back: boolean
    when: string // the pass a rule is conditional on, as it reads; "" when it applies every time
    tags: string // the other tags chosen to be shown of the page the rule leaves from, joined by " / "
    loop: string // the page a repeat comes back to, counted from one, after a ↻; "" without a repeat
    tally: string // how often a section is sung, ×3, or 2/3 while it is sung and its lap is known; "" without a repeat
    outer: string // the labels around the innermost one of the page it lands on, joined by " / "
    inner: string // the innermost chosen label of the page it lands on
    broken: boolean
    button: boolean // a rule that leaves from this page: a click on it jumps
    final: boolean // a repeat on its last pass, whose next jump leaves
    next: number | null // the page a click goes to now: the start of the repeat while it still goes round, else the page it lands on; null when that page is gone
    from: string | undefined // data-from, one based: the page the rule leaves from
    to: string | undefined // data-to, one based; left out when the rule is broken
    start: string | undefined // data-route-start, one based: the page a repeat comes back to
    title: string // the accessible name and the tooltip: all that a narrow badge leaves out
}

// Everything a badge shows and says. `tagsOf` gives the raw tags of a page with their levels,
// outermost first, as routeTags gives them; they are translated here with the groups of the
// dictionary in use. `lap` is the pass a repeat is on, counted from one, where the player knows.
export function pageLinkView(kind: PageLinkKind, route: Route, layoutSlides: SlideData[], tagsOf: (slide: SlideData) => { level: number; label: string }[], dictionary: Dictionary, { songName = "", preview = "", lap = 0 }: { songName?: string; preview?: string; lap?: number } = {}): PageLinkView {
    const from = route.from
    const page = pageLinkPage(route.to, layoutSlides)
    const broken = page === null
    const landing = kind === "target"
    const groups = dictionary?.groups
    // A rule whose page is gone still tells which way it went.
    const back = typeof route.to === "number" && route.to < from
    // The tags of a page, and none for a page that is not there.
    const tagsOfPage = (index: number) => (layoutSlides[index] ? tagsOf(layoutSlides[index]) : [])
    // Names are compared as they read, so a preset and a custom name that read the same are
    // one. Only a name that repeats right after itself is left out: a name that comes back
    // after another one stays where it is, and the innermost label is always the inner name.
    const read = (labels: { level: number; label: string }[]) => {
        const names: string[] = []
        for (const tag of labels) {
            const name = sectionText(tag.label, groups).trim()
            if (name && name !== names[names.length - 1]) names.push(name)
        }
        return names
    }
    // The condition comes first; a tag that reads the same says nothing more.
    const when = [route.visit ? (dictionary?.show?.route_visit || "Visit") + " " + route.visit : "", route.manual ? dictionary?.show?.route_manual || "Manual" : "", route.when ? sectionText(route.when, groups).trim() : ""].filter(Boolean).join(" ")
    const tags = read(chosen(route.sourceLevels, tagsOfPage(from)).filter((tag) => tag.label !== route.when)).filter((name) => name !== when)
    const holding = staysHere(route.exit)
    const names = broken || holding ? [] : read(chosen(route.targetLevels, tagsOfPage(page)))
    const repeat = route.repeat
    // A repeat goes round to its start until its last pass, and that is where a click on it
    // goes now; where the player has not told the lap, it is the first.
    const round = !!repeat && (!!route.continuous || !(lap >= repeat.total))
    const loop = repeat && repeat.start !== null ? String(repeat.start + 1) : ""
    const tally = route.continuous ? "∞" : repeat ? (lap > 0 ? `${Math.floor(lap)}/${repeat.total}` : `×${repeat.total}`) : ""
    // The names chosen to be shown of the page a repeat comes back to, which the tooltip always has.
    const returned = repeat && repeat.start !== null ? read(chosen(repeat.levels, tagsOfPage(repeat.start))) : []
    const number = broken ? "" : holding ? text(dictionary, route.exit === "clear" ? "route_end_clear" : "route_hold") : String((landing ? from : page) + 1)
    // The loop of a repeat, with the names chosen to be shown of the page it comes back to.
    const roundWords = [loop ? [pageLinkGlyphs.loop, loop].join(" ") + (returned.length ? " " + returned.join(" / ") : "") : "", tally].filter(Boolean).join(" ")
    // What a badge says first is where a click on it goes now: back to the start while a repeat
    // goes round, and the exit is said after it; else to the page it lands on, or where it came from.
    const words: string[] = []
    if (broken) {
        words.push(text(dictionary, "page_link_missing"))
        if (roundWords) words.push(roundWords)
    } else if (round && loop) {
        words.push(text(dictionary, "route_back_to") + " " + loop + (returned.length ? " " + returned.join(" / ") : ""))
        if (tally) words.push(tally)
        words.push(text(dictionary, "route_exit") + " → " + number + (names.length ? " " + names.join(" / ") : ""))
    } else {
        words.push(text(dictionary, landing ? "page_link_from" : "section_goto") + " " + number)
        if (roundWords) words.push(roundWords)
    }
    if (when) words.push(when)
    if (tags.length) words.push(tags.join(" / "))
    if (!landing && names.length && !(round && loop)) words.push(names.join(" / "))
    if (songName) words.push(songName)
    const lines = preview.replace(/\s+/g, " ").trim()
    return {
        kind,
        page,
        number,
        arrow: landing ? pageLinkGlyphs.landing : back ? pageLinkGlyphs.back : pageLinkGlyphs.ahead,
        back,
        when,
        tags: tags.join(" / "),
        loop,
        tally,
        outer: names.length > 1 ? names.slice(0, -1).join(" / ") : "",
        inner: names[names.length - 1] ?? "",
        broken,
        button: !broken && kind === "source",
        final: !!repeat && !round,
        next: broken ? null : round && repeat!.start !== null ? repeat!.start : page,
        from: oneBased(from),
        to: broken ? undefined : oneBased(page),
        start: loop ? loop : undefined,
        title: words.filter(Boolean).join(" · ") + (lines ? "\n" + (lines.length > 120 ? lines.slice(0, 119) + "…" : lines) : "")
    }
}

function oneBased(index: number) {
    return Number.isInteger(index) && index >= 0 ? String(index + 1) : undefined
}

// The widths of the parts of a badge, each measured with every part laid out.
export interface PageLinkParts {
    when?: number
    tags?: number
    loopArrow?: number
    loop?: number
    tally?: number
    arrow: number
    page: number
    warn: number
    dot?: number
    outer?: number
    inner?: number
}

// What a badge gives up when its lane is too narrow, and what it keeps at each stage. A rule
// that leaves from a page keeps, in this order: the word of its condition and its loop, the
// jump and the page; before those go the names of the page it lands on, the other tags of the
// page it leaves from, and the condition itself. The inner name is the last name to go, and
// it is cut with an ellipsis while a piece of it still fits. A repeat that still goes round
// ends elsewhere: its last resort is the loop and the page a click goes to now, never an
// arrow to the page it only leaves to after the last pass.
const ladders: Record<PageLinkKind, (keyof PageLinkParts)[][]> = {
    source: [["when", "tags", "loopArrow", "loop", "tally", "arrow", "page", "dot", "outer", "inner"], ["when", "tags", "loopArrow", "loop", "tally", "arrow", "page", "dot", "inner"], ["when", "loopArrow", "loop", "tally", "arrow", "page", "dot", "inner"], ["when", "loopArrow", "loop", "tally", "arrow", "page"], ["loopArrow", "loop", "tally", "arrow", "page"], ["page"]],
    // A landing mark gives up the tags the rule arrives by, then its condition, and keeps where it comes from.
    target: [["arrow", "page", "when", "tags"], ["arrow", "page", "when"], ["arrow", "page"], ["page"]]
}

export type PageLinkStage = 0 | 1 | 2 | 3 | 4 | 5

// The ladder of a badge: the one of its kind, or for a repeat that still goes round the one of a
// rule that ends on the loop and the page a click goes to now instead of the page it leaves to.
function ladderOf(kind: PageLinkKind, round: boolean) {
    return kind === "source" && round ? ladders.source.slice(0, -1).concat([["loopArrow", "loop"]]) : ladders[kind]
}

// The parts a badge lays out at a stage. `round` says that a click on it goes back to the start
// of its repeat now.
export function pageLinkKeeps(kind: PageLinkKind, stage: PageLinkStage, round = false): (keyof PageLinkParts)[] {
    const ladder = ladderOf(kind, round)
    return ladder[Math.max(0, Math.min(stage, ladder.length - 1))]
}

// The widest stage that fits the room a badge has.
export function pageLinkStage(kind: PageLinkKind, parts: PageLinkParts, gap: number, room: number, least: number, round = false): PageLinkStage {
    const width = (shown: (keyof PageLinkParts)[]) => {
        const sizes = shown.map((part) => parts[part] ?? 0).filter((size) => size > 0)
        return sizes.reduce((sum, size) => sum + size, 0) + gap * (sizes.length - 1)
    }
    const fits = (size: number) => size <= room + 0.5
    const ladder = ladderOf(kind, round)
    const inner = parts.inner ?? 0
    // A part that is laid out at a stage and has a width of its own.
    const shownHere = (stage: (keyof PageLinkParts)[], part: keyof PageLinkParts) => stage.includes(part) && (parts[part] ?? 0) > 0
    for (let stage = 0; stage < ladder.length; stage++) {
        const shown = ladder[stage]
        if (fits(width(shown))) return stage as PageLinkStage
        // A name is cut only once the names around it and the other tags are gone: the innermost name is the last to go.
        if (shownHere(shown, "inner") && !shownHere(shown, "outer") && !shownHere(shown, "tags") && fits(width(shown) - inner + Math.min(inner, least))) return stage as PageLinkStage
    }
    return (ladder.length - 1) as PageLinkStage
}

// The ink that reads on the accent of the theme, which may be light or dark: dark on a light
// swatch, white on a dark one. A color that cannot be read gets the ink of the default theme.
export function pageLinkInk(color: string) {
    const hex = /^#([0-9a-f]{3,8})$/i.exec(color.trim())
    let channels: number[] = []
    if (hex && (hex[1].length === 3 || hex[1].length === 4)) channels = [0, 1, 2].map((i) => parseInt(hex[1][i] + hex[1][i], 16))
    else if (hex && (hex[1].length === 6 || hex[1].length === 8)) channels = [0, 2, 4].map((i) => parseInt(hex[1].slice(i, i + 2), 16))
    else {
        const rgb = /^rgba?\(\s*([\d.]+)\s*[, ]\s*([\d.]+)\s*[, ]\s*([\d.]+)/i.exec(color.trim())
        if (rgb) channels = [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])]
    }
    const whole = channels.map((channel) => Math.round(Math.min(255, Math.max(0, channel))))
    const swatch = whole.length === 3 && whole.every(Number.isFinite) ? "#" + whole.map((channel) => channel.toString(16).padStart(2, "0")).join("") : "#90caf9"
    return sectionContrast(swatch)
}
