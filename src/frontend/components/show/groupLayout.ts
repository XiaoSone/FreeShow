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

// A new row needs its own caption, even when a section wraps onto that row.
export function sectionRuns(labels: (string | undefined)[], columns: number) {
    return labels.map((label, i) => {
        if (!label) return null
        const continued = labels[i - 1] === label
        return {
            label,
            start: !continued || i % columns === 0,
            continuation: continued && i % columns === 0,
            end: labels[i + 1] !== label || (i + 1) % columns === 0
        }
    })
}

export const sectionPresets = ["intro", "verse", "pre_chorus", "chorus", "bridge", "break", "outro", "tag"]
