import type { SlideData } from "../../../types/Show"
import { formatSection, parseSection, sectionChains, sectionKey, sectionLevels, sectionValue } from "./groupLayout"

export type BoundaryEdge = "start" | "end"
export type BoundaryError = "invalid" | "locked" | "conflict"

export interface BoundaryPlan {
    edits: Record<number, Record<string, unknown>> // local position -> layout keys to set, null removes the key
    error?: BoundaryError
}

type Edits = BoundaryPlan["edits"]

const refuse = (error: BoundaryError): BoundaryPlan => ({ edits: {}, error })

const range = (first: number, last: number) => Array.from({ length: last - first + 1 }, (_, k) => first + k)

function isSlide(value: unknown): value is SlideData {
    return !!value && typeof value === "object"
}

// One level of labels, read the way the renderer reads them.
function labels(slides: SlideData[], level: number) {
    return slides.map((slide) => sectionValue(isSlide(slide) ? slide : undefined, level))
}

// Which occurrence each run continues and which continues it, on every level
// in use. Only the runs that change size may differ from before.
function joins(slides: SlideData[], levels: number[], level: number, resized: number[]) {
    return levels.map((l) =>
        sectionChains(labels(slides, l), slides, l).map((run, r) => {
            const links = [run.label, run.pinned ?? "", run.source ?? -1, run.next ?? -1, run.head]
            return l === level && resized.includes(r) ? links : [run.from, run.to, ...links]
        })
    )
}

// The plan as history applies it.
function applied(slides: SlideData[], edits: Edits): SlideData[] {
    return slides.map((slide, i) => {
        const change = edits[i]
        if (!change) return slide
        const next: SlideData & Record<string, unknown> = { ...slide }
        for (const [k, value] of Object.entries(change)) {
            if (value === null) delete next[k]
            else next[k] = value
        }
        return next
    })
}

// Move one edge of the run containing source. Positions are local to the song
// and destination is the new first (start) or last (end) slide of the run.
// Blank slides join or leave the run. A run touching the edge takes over or
// hands over the slides in between, so both keep at least one page. Joins
// stay on the occurrence they lead to, or the drag is refused with no edits.
export function planSectionBoundary(song: SlideData[], level: number, source: number, edge: BoundaryEdge, destination: number, locked: number[]): BoundaryPlan {
    if (!Array.isArray(song) || !Array.isArray(locked) || !Number.isSafeInteger(level) || level < 0 || (edge !== "start" && edge !== "end")) return refuse("invalid")
    if (!Number.isSafeInteger(source) || source < 0 || source >= song.length) return refuse("invalid")
    if (!Number.isSafeInteger(destination) || destination < 0 || destination >= song.length) return refuse("invalid")

    const key = sectionKey(level)
    const values = labels(song, level)
    const runs = sectionChains(values, song, level)
    const index = runs.findIndex((r) => r.from <= source && source <= r.to)
    if (index < 0) return refuse("invalid") // source is not inside a run
    const run = runs[index]
    const end = edge === "end"
    const current = run[end ? "to" : "from"]
    if (destination === current) return { edits: {} }

    const grow = end ? destination > run.to : destination < run.from
    // The slides between the old and the new edge change owner.
    const span = range(Math.min(destination, current) + (end ? 1 : 0), Math.max(destination, current) - (end ? 0 : 1))
    // The run touching the edge, if any.
    const beyond = current + (end ? 1 : -1)
    const neighbor = runs.find((r) => r.from <= beyond && beyond <= r.to)

    let conflict = !grow && (end ? destination < run.from : destination > run.to) // the run would lose its only page
    if (grow) {
        if (neighbor) {
            if (end ? destination >= neighbor.to : destination <= neighbor.from) conflict = true // the neighbouring run keeps a page and nothing lies in between
        } else if (span.some((i) => !!parseSection(values[i]).label) || parseSection(values[destination + (end ? 1 : -1)]).label === run.label) {
            conflict = true // only blank slides may be taken, and a gap stays before the next run with the same label
        }
    }

    const edits: Edits = {}
    const raw = (i: number) => (isSlide(song[i]) ? song[i][key] : undefined)
    const pinned = (i: number) => (isSlide(song[i]) ? song[i].sectionSources?.[level] : undefined)
    const write = (into: Edits, i: number, change: Record<string, unknown>) => {
        into[i] = { ...into[i], ...change }
    }
    // A run keeps its join on the slide its caption starts on. Pins of the other levels stay.
    const pin = (into: Edits, i: number, anchor?: string) => {
        const sources = { ...(isSlide(song[i]) ? song[i].sectionSources : undefined) }
        if (anchor === undefined) delete sources[level]
        else sources[level] = anchor
        write(into, i, { sectionSources: Object.keys(sources).length ? sources : null })
    }

    // Slides leaving a run for blank space lose their label. Otherwise they carry the plain label of the run they join.
    const label = grow ? run.label : neighbor ? neighbor.label : null
    const value = label === null ? null : formatSection(label, false)
    for (const i of span) {
        if (!isSlide(song[i]))
            conflict = true // a missing layout slide cannot be labelled
        else if (song[i][key] !== value) write(edits, i, { [key]: value })
    }

    // The join of a run follows its first slide when that changes.
    const heads: [number, number][] = []
    if (!end) heads.push([run.from, destination])
    if (end && neighbor) heads.push([neighbor.from, destination + 1])
    for (const i of new Set([...span, ...heads.map(([, lead]) => lead)])) {
        // A pin on a slide that joins a run would attach the run once the slide leads it.
        if (pinned(i) !== undefined && !heads.some(([from]) => from === i)) conflict = true
    }
    for (const [from, lead] of heads) {
        const anchor = pinned(from)
        if (raw(lead) !== raw(from) && raw(from) !== undefined) write(edits, lead, { [key]: raw(from) })
        if (anchor === undefined) continue
        pin(edits, lead, anchor)
        pin(edits, from)
    }

    // A later run can be joined to an anchor on a slide that leaves through
    // the dragged edge. The anchor stays inside the run it belongs to.
    const tails: [number, number, number, number][] = [] // last slide kept, first and last slide leaving, first slide of the run
    if (end && !grow) tails.push([destination, destination + 1, run.to, run.from])
    if (!end && grow && neighbor) tails.push([destination - 1, destination, run.from - 1, neighbor.from])

    // Replay the plan and compare every level. A plan that changes any join
    // is refused unless moving an anchor restores it.
    const levels = new Set(sectionLevels(song.filter(isSlide), level))
    for (const slide of song) {
        if (!isSlide(slide)) continue
        for (const l of Object.keys(slide.sectionSources || {})) if (Number.isSafeInteger(+l)) levels.add(+l)
    }
    const resized = [index, neighbor ? runs.indexOf(neighbor) : -1]
    const before = JSON.stringify(joins(song, [...levels], level, resized))
    const keeps = (candidate: Edits) => JSON.stringify(joins(applied(song, candidate), [...levels], level, resized)) === before

    let plan = edits
    if (!keeps(plan)) {
        const repaired: Edits = {}
        for (const i of Object.keys(edits)) repaired[+i] = { ...edits[+i] }
        const anchorAt = (i: number) => (i in repaired ? repaired[i].sectionAnchor : isSlide(song[i]) ? song[i].sectionAnchor : undefined)
        for (const [kept, first, last, start] of tails) {
            const leaving = range(first, last)
            const anchors = new Set(leaving.map((i) => (isSlide(song[i]) ? song[i].sectionAnchor : undefined)).filter((anchor): anchor is string => !!anchor && song.some((slide) => isSlide(slide) && slide.sectionSources?.[level] === anchor)))
            for (const anchor of anchors) {
                // The new last slide is the usual place. Any slide before the leaving ones that has no other anchor keeps the join.
                const home = range(start, kept)
                    .reverse()
                    .find((i) => anchorAt(i) === undefined || anchorAt(i) === anchor)
                if (home === undefined) {
                    conflict = true
                    continue
                }
                for (const i of leaving) if (isSlide(song[i]) && song[i].sectionAnchor === anchor) write(repaired, i, { sectionAnchor: null })
                if (anchorAt(home) !== anchor) write(repaired, home, { sectionAnchor: anchor })
            }
        }
        if (keeps(repaired)) plan = repaired
        else conflict = true
    }

    // A drag neither starts on nor changes a locked slide.
    if ([source, ...Object.keys(plan).map(Number)].some((i) => locked.includes(i))) return refuse("locked")
    return conflict ? refuse("conflict") : { edits: plan }
}
