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
