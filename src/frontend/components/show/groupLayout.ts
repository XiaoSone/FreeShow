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

export interface SectionMarkData {
    label: string
    range: string
    start: boolean
    continuation: boolean
    end: boolean
}

// The section's page range stays the same when zooming changes the row breaks.
export function sectionRuns(labels: (string | undefined)[], columns: number, firstPage = 1): (SectionMarkData | null)[] {
    let last = -1
    let range = ""
    return labels.map((label, i) => {
        if (!label) return null
        if (i > last) {
            last = i
            while (labels[last + 1] === label) last++
            range = last > i ? `${firstPage + i}–${firstPage + last}` : ""
        }
        const continued = labels[i - 1] === label
        return {
            label,
            range,
            start: !continued || i % columns === 0,
            continuation: continued && i % columns === 0,
            end: i === last || (i + 1) % columns === 0
        }
    })
}

export const sectionPresets = ["intro", "verse", "pre_chorus", "chorus", "bridge", "break", "outro", "tag"]
