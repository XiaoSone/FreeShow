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
export const sectionLevels = [1, 0]

export function sectionKey(level: number) {
    return level ? "sectionLabel_1" : "sectionLabel"
}

export function sectionValue(slide: Partial<SlideData> | undefined, level: number) {
    return level ? slide?.sectionLabel_1 : slide?.sectionLabel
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
    linked: boolean // the section has joins, so its caps reach up to the join line
    joined: boolean // the band resumes an earlier run here
    open: boolean // a later run continues this band here
}

export interface SectionLink {
    label: string
    named?: boolean // show the name where the band jumps off
    page?: number // the run it lands on starts on a later row
    arrow?: boolean // the line ends in an arrow here, on the edge where the next run begins
}

interface SectionRun {
    from: number
    to: number
    label: string
    joined: boolean
    head: number // index of the first run of the section
}

// Adjacent identical labels form a run. A joined run attaches to the nearest
// earlier run with the same label, and is kept apart when there is none.
function sectionChains(values: (string | undefined)[]) {
    const runs: SectionRun[] = []
    const latest = new Map<string, number>()
    for (let i = 0; i < values.length; i++) {
        const { label, joined } = parseSection(values[i])
        if (!label) continue
        const from = i
        while (parseSection(values[i + 1]).label === label) i++
        const previous = latest.get(label)
        const attach = joined && previous !== undefined
        runs.push({ from, to: i, label, joined: attach, head: attach ? runs[previous!].head : runs.length })
        latest.set(label, runs.length - 1)
    }
    return runs
}

// The section's page range stays the same when zooming changes the row breaks.
export function sectionRuns(values: (string | undefined)[], columns: number, firstPage = 1) {
    return sectionMarks(values, columns, firstPage).bands
}

// Joins keep a section whole: one caption and range for all of its runs, and a
// line above the band that turns into a named arrow wherever the band breaks off.
export function sectionMarks(values: (string | undefined)[], columns: number, firstPage = 1) {
    const runs = sectionChains(values)
    const sections = new Map<number, SectionRun[]>()
    runs.forEach((run) => sections.set(run.head, [...(sections.get(run.head) || []), run]))

    const bands: (SectionMarkData | null)[] = Array(values.length).fill(null)
    const links: (SectionLink | null)[] = Array(values.length).fill(null)
    runs.forEach((run) => {
        const section = sections.get(run.head)!
        const next = section[section.indexOf(run) + 1]
        const first = section[0].from
        const last = section[section.length - 1].to
        const linked = section.length > 1
        for (let i = run.from; i <= run.to; i++) {
            const rowStart = i % columns === 0
            const rowEnd = (i + 1) % columns === 0
            bands[i] = {
                label: run.label,
                range: last > first ? `${firstPage + first}–${firstPage + last}` : "",
                title: i === first || rowStart,
                continuation: i !== first,
                start: rowStart || (i === run.from && !run.joined),
                end: rowEnd || (i === run.to && !next),
                linked,
                joined: run.joined && i === run.from && !rowStart,
                open: !!next && i === run.to && !rowEnd
            }
        }
    })
    // every band is known before the line looks for a free tile in the gaps
    runs.forEach((run) => {
        const section = sections.get(run.head)!
        const next = section[section.indexOf(run) + 1]
        if (section.length < 2) return
        const first = section[0].from
        const last = section[section.length - 1].to
        for (let i = first; i <= last; i++) links[i] = links[i] || { label: run.label }
        if (!next) return

        // name the jump on the first free tile of the gap, and follow the band across rows
        const page = Math.floor(next.from / columns) > Math.floor(run.to / columns) ? firstPage + next.from : undefined
        for (let i = run.to + 1; i < next.from; i++) {
            if (bands[i]?.title) continue
            links[i] = { label: run.label, named: true, page }
            break
        }
        // the arrow lands at the end of the gap, on the edge where the next run begins
        links[next.from - 1] = { ...(links[next.from - 1] || { label: run.label }), arrow: true }
    })
    return { bands, links }
}

// Runs that start inside the selection and have an earlier run with the same label to join.
export function sectionJoinTargets(values: (string | undefined)[], indexes: number[]) {
    const runs = sectionChains(values)
    const picked = new Set(indexes)
    return runs.filter((run, r) => picked.has(run.from) && runs.some((other, k) => k < r && other.label === run.label)).map((run) => ({ ...run, indexes: Array.from({ length: run.to - run.from + 1 }, (_, i) => run.from + i) }))
}

export const sectionPresets = ["intro", "verse", "pre_chorus", "chorus", "bridge", "break", "outro", "tag"]
