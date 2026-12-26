<script lang="ts">
    import { dictionary } from "../../stores"
    import { sectionContrast, sectionStyle, sectionText, type SectionRun, type SectionStyles, type sectionRows } from "./groupLayout"
    import type { BoundaryEdge } from "./sectionEditor"
    import SectionActions from "./SectionActions.svelte"
    import SectionArrow from "./SectionArrow.svelte"
    import SectionHandle from "./SectionHandle.svelte"
    import SectionMark from "./SectionMark.svelte"

    // One level of section labels of one display row, inside one tile. The outer
    // levels are drawn above the thumbnail and the inner level below it, by the
    // same layer: `inner` only turns it round.
    // The row carries the level of its marks, which sectionRows keeps.
    export let row: { level: number } & ReturnType<typeof sectionRows>[number][number]
    export let position: number // the page inside the song
    export let inner = false // drawn under the thumbnail
    export let depth = 0 // levels drawn further out on the same side of the thumbnail
    export let styles: SectionStyles = {}
    export let innerTag = "" // the inner label a link lands on, when the inner band shows none there
    export let locked = false // its slide may not be labeled

    export let title = 0 // layout index of the song's first page
    export let live = -1 // layout index of the live page
    export let texts: string[] = [] // the text of each page, at its position inside the song
    export let slideClick: (event: MouseEvent, index: number) => void = () => {}

    export let editing = false
    export let level = 0 // the level being labeled
    export let tool = "select"
    export let connecting = false
    export let selection: number[] = []
    export let selectedRun: SectionRun | undefined
    export let ghost = { kind: "", ink: "", name: "" } // what a drag will do to this page
    export let refused = false // the boundary drag is refused
    export let lead = -1 // layout index of the page whose preview carries the name
    export let handles: { start: number; end: number } | null = null // layout indexes of the selected run's edges
    export let selectBand: (level: number, index: number) => void = () => {}
    export let boundaryStart: (edge: BoundaryEdge) => void = () => {}
    export let boundaryMove: (x: number, y: number) => void = () => {}
    export let boundaryEnd: (commit: boolean) => void = () => {}

    export let actions: { tile: number; side: "after" | "before" | "overlay" } | null = null
    export let placement = { left: 0, shift: 0, max: 0 }
    export let sized: (px: number) => void = () => {} // how wide the actions turned out
    export let joined = false
    export let canLink = false
    export let canJoin = false
    export let compact = false
    export let toggle: () => void = () => {}
    export let link: () => void = () => {}
    export let join: () => void = () => {}
    export let clear: () => void = () => {}
    export let close: () => void = () => {}
    export let pickable = false // page links are being picked: every band is picked as its run, and no arrow jumps

    $: page = title + position
    $: band = row.bands[position]
    $: current = editing && row.level === level
    $: ink = sectionStyle(band?.label ?? selectedRun?.label ?? "", styles).color
    $: name = sectionText(band?.label ?? "", $dictionary.groups)

    function measure(node: HTMLElement) {
        const observer = new ResizeObserver(() => sized(node.offsetWidth))
        observer.observe(node)
        return { destroy: () => observer.disconnect() }
    }
</script>

<div class="layer" class:inner class:active-layer={current} data-level={row.level} style:padding-top={inner ? undefined : row.space + "px"} style:padding-bottom={inner ? row.space + "px" : undefined}>
    <!-- Pages inside the song are local positions; only a click needs the layout index. -->
    {#each row.segments.filter((segment) => segment.at === position) as segment}
        <SectionArrow {segment} {styles} editing={editing || pickable} {inner} active={segment.from === live - title} upcoming={segment.from === live - title + 1} dimmed={editing && row.level !== level} preview={texts[segment.to] ?? ""} jump={(e) => slideClick(e, title + segment.to)} />
    {/each}
    {#if band}
        <SectionMark mark={band} {styles} level={row.level} {depth} below={row.below} {inner} {innerTag} active={band.head === row.bands[live - title]?.head} editable={pickable || (editing && tool === "select" && !connecting)} dimmed={editing && row.level !== level} selected={current && selection.includes(page)} {locked} on:select={() => selectBand(row.level, page)} />
    {:else}
        <div class="blank"></div>
    {/if}
    {#if current}
        {#if ghost.kind}
            <div class="ghost {ghost.kind}" class:refused style="--ink:{ghost.ink};--contrast:{sectionContrast(ghost.ink)}">
                {#if ghost.name && page === lead}<span>{ghost.name}</span>{/if}
            </div>
        {/if}
        {#if handles && position === handles.start - title}
            <SectionHandle edge="start" {ink} {inner} lead={depth * 6} {name} on:start={() => boundaryStart("start")} on:move={(e) => boundaryMove(e.detail.x, e.detail.y)} on:end={(e) => boundaryEnd(e.detail.commit)} />
        {/if}
        {#if handles && position === handles.end - title}
            <SectionHandle edge="end" {ink} {inner} lead={depth * 6} {name} on:start={() => boundaryStart("end")} on:move={(e) => boundaryMove(e.detail.x, e.detail.y)} on:end={(e) => boundaryEnd(e.detail.commit)} />
        {/if}
        {#if selectedRun && actions && position === actions.tile}
            <div class="anchored" use:measure style="left:{placement.left}px;max-width:{placement.max}px;transform:translateX({placement.shift}px)">
                <SectionActions name={sectionText(selectedRun.label, $dictionary.groups)} pages={"#" + (title + selectedRun.from + 1) + (selectedRun.to === selectedRun.from ? "" : "–" + (title + selectedRun.to + 1))} ink={sectionStyle(selectedRun.label, styles).color} {joined} {canLink} {canJoin} {compact} {toggle} {link} {join} {clear} {close} />
            </div>
        {/if}
    {/if}
</div>

<style>
    .layer {
        position: relative;
    }
    /* While labeling, the level being edited gets a thin outline only: an empty slot must never look like a label. */
    .layer.active-layer {
        border-radius: 4px;
        box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent) 32%, transparent);
    }
    .blank {
        height: var(--band-height);
    }
    /* What a drag will do, drawn over the band slot before anything is saved. */
    .ghost {
        position: absolute;
        z-index: 7;
        inset-inline: 2px;
        bottom: 0;
        height: var(--band-height);
        display: flex;
        align-items: center;
        padding: 0 4px;
        border-radius: 4px;
        pointer-events: none;
        font-size: 0.78rem;
        font-weight: 600;
        white-space: nowrap;
    }
    .ghost span {
        max-width: 100%;
        padding: 0 5px;
        border-radius: 3px;
        overflow: hidden;
        text-overflow: ellipsis;
        background: var(--ink);
        color: var(--contrast);
    }
    .ghost.paint,
    .ghost.gain {
        background: color-mix(in srgb, var(--ink) 38%, transparent);
        outline: 2px dashed var(--ink);
        outline-offset: -2px;
    }
    .ghost.erase {
        background: repeating-linear-gradient(45deg, rgb(255 255 255 / 28%) 0 4px, transparent 4px 9px);
        outline: 2px dashed var(--text);
        outline-offset: -2px;
    }
    .ghost.blocked {
        background: repeating-linear-gradient(45deg, rgb(255 121 104 / 50%) 0 5px, transparent 5px 10px);
        outline: 2px solid #ff7968;
        outline-offset: -2px;
    }
    .ghost.lose {
        background: repeating-linear-gradient(135deg, transparent 0 7px, rgb(16 25 38 / 70%) 7px 9px);
        outline: 1px dashed var(--text);
        outline-offset: -1px;
    }
    .ghost.target {
        outline: 2px solid var(--accent);
        outline-offset: -2px;
    }
    /* A refused move is shown in the refusing color. */
    .ghost.refused {
        --ink: #ff7968;
        outline-color: #ff7968;
    }
    /* The actions of a clicked band, kept inside the band's own row. */
    .anchored {
        position: absolute;
        z-index: 8;
        bottom: 0;
        height: var(--band-height);
        overflow: hidden;
    }
    /* Under the thumbnail the band slot is the top of the layer, not the bottom. */
    .layer.inner .ghost,
    .layer.inner .anchored {
        top: 0;
        bottom: auto;
    }
</style>
