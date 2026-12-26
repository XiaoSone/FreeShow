import type { Show, SlideData } from "../../../types/Show"

// Pure maths for the section label editor. Positions are local to the song being
// edited (0 is its title); history uses absolute layout indexes.

export type SectionTool = "select" | "paint" | "erase"
export const sectionTools: SectionTool[] = ["select", "paint", "erase"]

export type BoundaryEdge = "start" | "end"
export type BoundaryDrag = { edge: BoundaryEdge; from: number; to: number; destination: number }
export type BoundaryPlan = { edits: Record<number, Record<string, unknown>>; error?: string }
export type Range = [number, number]
export type BoundaryOutline = { gained: Range | null; lost: Range | null; crosses: boolean }

export function inRange(range: Range | null | undefined, position: number) {
    return !!range && position >= range[0] && position <= range[1]
}

// Pages that may not be edited.
export function lockedPositions(song: Pick<SlideData, "id">[], slides: Show["slides"] | undefined) {
    return song.flatMap((slide, i) => (slides?.[slide.id]?.locked ? [i] : []))
}

export function pageList(pages: number[]) {
    return pages.map((i) => i + 1).join(", ")
}

function cover(positions: Set<number>, range: Range | null | undefined) {
    if (range) for (let position = range[0]; position <= range[1]; position++) positions.add(position)
}

// The locked pages a refused boundary move names, as absolute layout indexes: the
// page the drag started from, the pages it covered and every page the plan would
// have edited. A new head or a moved anchor can lie outside the covered pages.
export function lockedByBoundary(touched: BoundaryPlan | null, locked: number[], source: number, outline: BoundaryOutline | null, title: number) {
    const positions = new Set<number>([source])
    if (outline) {
        cover(positions, outline.gained)
        cover(positions, outline.lost)
    }
    for (const index of Object.keys(touched?.edits ?? {})) {
        const position = Number(index)
        if (Number.isSafeInteger(position)) positions.add(position)
    }
    return locked
        .filter((position) => positions.has(position))
        .sort((a, b) => a - b)
        .map((position) => title + position)
}

// The notice of a refused change. Locked pages are named when they are known.
export function rejection(error: string | undefined, pages: number[], text: (key: string, values?: string[]) => string) {
    if (error === "invalid" || error === "conflict") return { kind: error, text: text("show.section_boundary_" + error) }
    return { kind: "locked", text: pages.length ? text("show.section_locked", [pageList(pages)]) : text("show.section_locked_generic") }
}

// The keyboard cursor. Returns null for keys that do not navigate.
export function stepPosition(key: string, position: number | null, columns: number, count: number): number | null {
    if (!count) return null
    if (position === null) return key === "ArrowLeft" || key === "ArrowUp" || key === "End" ? count - 1 : 0
    switch (key) {
        case "ArrowLeft":
            return Math.max(0, position - 1)
        case "ArrowRight":
            return Math.min(count - 1, position + 1)
        case "ArrowUp":
            return Math.max(0, position - Math.max(1, columns))
        case "ArrowDown":
            return Math.min(count - 1, position + Math.max(1, columns))
        case "Home":
            return 0
        case "End":
            return count - 1
    }
    return null
}

// planSectionBoundary works in local positions; one history entry needs absolute indexes.
export function absoluteEdits(edits: Record<number, Record<string, unknown>>, title: number) {
    const result: Record<number, Record<string, unknown>> = {}
    for (const [index, edit] of Object.entries(edits)) {
        const local = Number(index)
        const page = title + local
        if (!Number.isSafeInteger(local) || local < 0 || !Number.isSafeInteger(page) || page < 0 || !edit || typeof edit !== "object") continue
        result[page] = edit
    }
    return result
}

// The extent of a run once one of its edges has moved.
export function boundarySpan(from: number, to: number, edge: BoundaryEdge, destination: number) {
    return edge === "start" ? { start: Math.min(destination, to), end: to } : { start: from, end: Math.max(destination, from) }
}

// What a boundary drag will do, known before anything is saved: the pages the run
// gains or gives up. Nothing is returned when the edge did not move.
export function boundaryPreview(from: number, to: number, edge: BoundaryEdge, destination: number): BoundaryOutline {
    const gained: Range | null = edge === "end" ? (destination > to ? [to + 1, destination] : null) : destination < from ? [destination, from - 1] : null
    const lost: Range | null = edge === "end" ? (destination < to ? [Math.max(from, destination + 1), to] : null) : destination > from ? [from, Math.min(to, destination - 1)] : null
    return { gained, lost, crosses: edge === "end" ? destination < from : destination > to }
}

// Where the actions of a selected run open: after its end on the clicked row, before
// its start when the run reaches the end of that row, or over the clicked tile when
// the run fills the row. They never reach the thumbnails below the bands.
export function anchorActions(run: Range, clicked: number, columns: number, count: number) {
    const rowStart = Math.floor(clicked / Math.max(1, columns)) * Math.max(1, columns)
    const rowEnd = Math.min(rowStart + Math.max(1, columns), count) - 1
    const end = Math.min(run[1], rowEnd)
    const start = Math.max(run[0], rowStart)
    if (end < rowEnd) return { tile: end, side: "after" as const }
    if (start > rowStart) return { tile: start, side: "before" as const }
    return { tile: clicked, side: "overlay" as const }
}

// Keeps the actions inside the pane. `left` is relative to the anchor tile, `shift`
// moves them back in when they would run past either edge, and `max` is the width
// the caller has to clip to on a narrow screen.
export function clampActions(width: number, tileLeft: number, tileWidth: number, paneWidth: number, side: "after" | "before" | "overlay", pad = 5, gap = 2) {
    const max = Math.max(0, paneWidth - pad * 2)
    const left = side === "before" ? -gap - width : side === "after" ? tileWidth + gap : 0
    const natural = tileLeft + left
    // Too wide for the pane: keep the start inside instead of chasing both edges.
    const shift = width > max ? Math.max(0, pad - natural) : Math.min(0, paneWidth - pad - (natural + width)) + Math.max(0, pad - natural)
    return { left, shift, max }
}
