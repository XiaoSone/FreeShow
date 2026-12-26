import type { SlideData } from "../../../types/Show"

// The same group can occur several times in a layout. Keep the flat playback
// indexes for each occurrence, including the title and any disabled slides.
export function groupLayout(slides: SlideData[]) {
    const groups: number[][] = []
    slides.forEach((slide, index) => {
        if (!slide.parent || !groups.length) groups.push([])
        groups[groups.length - 1].push(index)
    })
    return groups
}

// Section labels are stored on the layout slide, one key per nesting level.
// Level 0 is the innermost band, higher levels wrap the ones below it.
// They are drawn from the outermost level that is in use.
export function sectionKey(level: number): "sectionLabel" | `sectionLabel_${number}` {
    return level ? `sectionLabel_${level}` : "sectionLabel"
}

export function sectionValue(slide: Partial<SlideData> | undefined, level: number) {
    return slide?.[sectionKey(level)]
}

export function sectionLevels(slides: SlideData[], extra: number) {
    const levels = new Set([0, 1])
    for (const slide of slides) {
        for (const key of Object.keys(slide)) {
            const match = /^sectionLabel_(\d+)$/.exec(key)
            if (match && Number.isSafeInteger(+match[1])) levels.add(+match[1])
        }
    }
    if (extra) levels.add(extra)
    return [...levels].sort((a, b) => b - a)
}

// A leading "=" marks a run that continues an earlier run with the same label.
export function parseSection(value?: string) {
    return { label: value?.replace(/^=/, ""), joined: value?.startsWith("=") ?? false }
}

export function formatSection(label: string, joined: boolean) {
    return (joined ? "=" : "") + label
}

export interface SectionMarkData {
    label: string
    range: string // pages of the whole section, joins included
    title: boolean // show the caption
    continuation: boolean // the caption repeats a section that started on an earlier row
    start: boolean // close the band at the left edge of this row
    end: boolean // close the band at the right edge of this row
    head: number
    entry?: number
    outgoing: boolean
}

export interface SectionLink {
    destination?: string // different labels retain their own ranges and colors
    innerLabel?: string // outer levels only: the innermost label on the first page the continuation lands on
    label: string
    from: number
    to: number
    lane: number
    page: number
}

export interface SectionRun {
    from: number
    to: number
    label: string
    joined: boolean
    head: number
    source?: number
    pinned?: string
    next?: number
}

export function sectionChains(values: (string | undefined)[], slides: SlideData[] = [], level = 0) {
    const runs: SectionRun[] = []
    const latest = new Map<string, number>()
    const anchors = new Map<string, number>()
    for (let i = 0; i < values.length; i++) {
        const { label, joined } = parseSection(values[i])
        if (!label) continue
        const from = i
        while (parseSection(values[i + 1]).label === label) i++
        // Legacy "=" joins use the nearest occurrence. Never silently redirect
        // an explicit join when its original source was deleted. Different names require an explicit anchor.
        const pinned = slides[from]?.sectionSources?.[level]
        const previous = pinned ? anchors.get(pinned) : joined ? latest.get(label) : undefined
        const source = previous !== undefined && runs[previous].next === undefined ? previous : undefined
        const index = runs.length
        if (source !== undefined) runs[source].next = index
        runs.push({ from, to: i, label, joined: source !== undefined, source, pinned, head: source === undefined || runs[source].label !== label ? index : runs[source].head })
        latest.set(label, index)
        for (let j = from; j <= i; j++) {
            const anchor = slides[j]?.sectionAnchor
            if (anchor) anchors.set(anchor, index)
        }
    }
    return runs
}

export function sectionRuns(values: (string | undefined)[], columns: number, firstPage = 1) {
    return sectionMarks(values, columns, firstPage).bands
}

export function sectionMarks(values: (string | undefined)[], columns: number, firstPage = 1, slides: SlideData[] = [], level = 0) {
    const runs = sectionChains(values, slides, level)
    const bands: (SectionMarkData | null)[] = Array(values.length).fill(null)
    const links: SectionLink[] = []
    const ends = new Map<number, number>()
    const lanes: number[] = []
    for (const run of runs) ends.set(run.head, run.to)
    for (const run of runs) {
        const first = runs[run.head].from
        const last = ends.get(run.head)!
        const next = run.next === undefined ? undefined : runs[run.next]
        if (next) {
            // Leave both endpoints free for vertical connectors. Reuse a
            // lane only after the preceding arrow has landed.
            let lane = lanes.findIndex((end) => end < run.to)
            if (lane < 0) lane = lanes.length
            lanes[lane] = next.from
            // An outer band lands on an inner one. The tag it lands on is read
            // from the first page of the destination alone, never from the
            // source or from a neighbouring page.
            const inner = level ? parseSection(sectionValue(slides[next.from], 0)).label : undefined
            links.push({ label: run.label, ...(next.label === run.label ? {} : { destination: next.label }), ...(inner ? { innerLabel: inner } : {}), from: run.to, to: next.from, lane, page: firstPage + next.from })
        }
        for (let i = run.from; i <= run.to; i++) {
            const rowStart = i % columns === 0
            const rowEnd = (i + 1) % columns === 0
            bands[i] = {
                label: run.label,
                head: run.head,
                range: last > first ? `${firstPage + first}–${firstPage + last}` : "",
                // An inner band names the page it returns from where it resumes
                // inside a row. Only the caption is added: the band arrives
                // from the line above, so it keeps no cap of its own here.
                title: i === first || rowStart || (!level && i === run.from && run.source !== undefined),
                continuation: i !== first,
                start: rowStart || i === first,
                end: rowEnd || (i === run.to && !next),
                outgoing: !!next && i === run.to && !rowEnd,
                entry: i === run.from && run.source !== undefined ? firstPage + runs[run.source].to : undefined
            }
        }
    }
    return { bands, links, runs }
}

// Selecting any part of a run offers its entire range. Never link to a
// source already used by a different target.
export function sectionJoinTargets(runs: SectionRun[], indexes: number[]) {
    const picked = new Set(indexes)
    return runs.flatMap((run, r) => {
        const pages = Array.from({ length: run.to - run.from + 1 }, (_, i) => run.from + i)
        if (!pages.some((i) => picked.has(i))) return []
        const sources = runs.slice(0, r).filter((other) => other.next === undefined || other.next === r)
        // Prefer a matching label for the existing quick action.
        const preferred = [...sources].reverse().find((s) => s.label === run.label) || sources[sources.length - 1]
        return sources.length || run.pinned ? [{ ...run, sources, preferred, indexes: pages }] : []
    })
}

// The inner tag at the page a continuation lands on: translated, on its own,
// without a separator. It tells what the target is, so it is left out only
// when the name shown for the target already says it: the destination's, or
// the band's own where a run returns under the same name. The source is never
// compared: the tag at the target does not depend on where the jump leaves.
export function sectionLinkInnerText(link: SectionLink, groups?: Record<string, string>) {
    const inner = link.innerLabel ? sectionText(link.innerLabel, groups) : ""
    const landing = link.destination ? sectionText(link.destination, groups) : sectionText(link.label, groups)
    return inner && inner !== landing ? inner : ""
}

export function sectionLinkText(link: SectionLink, groups?: Record<string, string>) {
    const from = sectionText(link.label, groups)
    const destination = link.destination ? sectionText(link.destination, groups) : ""
    const inner = sectionLinkInnerText(link, groups)
    const type = inner ? ` · ${inner}` : ""
    return destination ? `${from} → ${destination} · ${link.page}${type}` : `${from} → ${link.page}${type}`
}

export const sectionPresets = ["intro", "verse", "pre_chorus", "chorus", "bridge", "break", "outro", "tag"]

export const sectionColors = ["#5bd7a2", "#47b5ff", "#4cdbde", "#ffbb45", "#c895ff", "#f695bd", "#ff7968", "#b7d868", "#9aaeff", "#ffa170"]
export const sectionPatterns = ["dash", "solid", "stripe", "double", "reverse", "long", "solid", "dot", "dot", "double"]
export type SectionStyles = NonNullable<SlideData["sectionStyles"]>

export function sectionStyle(label: string, styles: SectionStyles = {}) {
    const saved = styles[label]
    if (saved && /^#[0-9a-f]{6}$/i.test(saved.color) && sectionPatterns.includes(saved.pattern)) return saved
    let index = sectionPresets.indexOf(label)
    if (index < 0) {
        const name = label.replace(/^custom:/, "")
        const family = [/^(前奏|intro)/i, /^(主歌|verse)/i, /^(预副歌|pre.?chorus)/i, /^(副歌|chorus)/i, /^(桥段|bridge)/i, /^(间奏|break)/i, /^(尾声|outro)/i].findIndex((re) => re.test(name))
        const hash = Array.from(name).reduce((n, c) => (31 * n + c.charCodeAt(0)) >>> 0, 0)
        index = family < 0 ? hash % sectionColors.length : family
        if (family >= 0 && /[2二B]$/i.test(name)) return { color: ["#8af2a2", "#8ed8ff", "#7df1dd", "#ffa170", "#e293ff", "#ff94a1", "#ff917f"][family], pattern: sectionPatterns[index] }
    }
    return { color: sectionColors[index], pattern: sectionPatterns[index] }
}

// Keep the caption legible when the operator picks a dark swatch.
export function sectionContrast(color: string) {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.2 ? "#101926" : "#ffffff"
}

export function sectionText(label: string, groups?: Record<string, string>) {
    return sectionPresets.includes(label) ? groups?.[label] || label : label.replace(/^custom:/, "")
}

export const laneHeight = 20
// Split only at display row boundaries. The destination page and the
// source's style stay the same across all fragments and zoom levels.
// Generic, so a row keeps whatever its marks carried, such as their level.
export function sectionRows<T extends ReturnType<typeof sectionMarks>>(marks: T[], columns: number, count: number, height: number) {
    return Array.from({ length: Math.ceil(count / columns) }, (_, r) => {
        const start = r * columns
        const end = start + columns
        let below = 0
        const rows = marks.map((m) => {
            const segments = m.links
                .filter((link) => link.from < end && link.to > start)
                .map((link) => ({
                    ...link,
                    at: Math.max(start, link.from),
                    stop: Math.min(end, link.to),
                    starts: link.from >= start,
                    lands: link.to < end
                }))
            const lanes = segments.reduce((n, s) => Math.max(n, s.lane + 1), 0)
            return { ...m, segments, space: lanes * laneHeight, below: 0 }
        })
        for (let i = rows.length - 1; i >= 0; i--) {
            rows[i].below = below
            below += height + rows[i].space
        }
        return rows
    })
}

// How far the caps of the inner band rise from the band towards the thumbnail, in whole
// pixels. They follow the width of the thumbnails and the density: about 10px at five
// columns of an ordinary pane at the standard density, two less or more at the compact or
// the spacious one, and never stubs under 6 or poles over 14. The room the marker leaves
// above the band is this and the clearance, so the tips stop short of the thumbnail.
export function innerCapLength(tileWidth: number, density: number) {
    // Until the pane has been measured there is no width to follow: the usual size.
    if (tileWidth <= 0) return 10
    return Math.min(14, Math.max(6, Math.round(tileWidth * 0.045 + (density - 28) / 3)))
}
