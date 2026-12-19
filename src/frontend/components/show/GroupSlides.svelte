<script lang="ts">
    import { tick, type ComponentProps } from "svelte"
    import type { Show, SlideData } from "../../../types/Show"
    import { dictionary, slidesOptions } from "../../stores"
    import { translateText } from "../../utils/language"
    import { getGroupName } from "../helpers/show"
    import Slide from "../slide/Slide.svelte"
    import GroupDivider from "./GroupDivider.svelte"
    import { groupLayout } from "./groupLayout"

    export let showId: string
    export let show: Show
    export let layoutSlides: SlideData[]
    export let activeSlides: ComponentProps<Slide>["output"][]
    export let columns: number
    export let endIndex: number | null
    export let altKeyPressed: boolean
    export let slideClick: (event: MouseEvent, index: number) => void

    let index: number
    $: groups = groupLayout(layoutSlides)
    $: titles = groups.map((group) => group[0])
    $: liveIndex = activeSlides.findIndex((output) => output && !output.cached)
    $: index = liveIndex >= 0 ? liveIndex : activeSlides.findIndex(Boolean)
    $: current = groups.find((group) => group.includes(index)) || groups[0]
    $: title = current[0]
    $: titleSlide = show.slides[layoutSlides[title].id]
    $: name = getGroupName({ show, showId }, layoutSlides[title].id, titleSlide?.group, title)
    let overview: HTMLDivElement
    let detail: HTMLDivElement
    let width = 0
    let height = 0
    let overviewHeight = 0
    let detailHeight = 0
    let preview: number | undefined
    $: split = preview ?? $slidesOptions.groupSplit
    // Leave room for two rows of 16:9 titles and their labels at normal zoom.
    $: titleWidth = Math.max(148, (height * 0.24 - 42) * (16 / 9))
    $: detailColumns = $slidesOptions.groupColumns ?? (columns < 4 ? columns : Math.min(columns + 1, 10))
    $: zoomHint = translateText("show.group_zoom", $dictionary)

    function zoom(value?: number) {
        $slidesOptions = { ...$slidesOptions, groupColumns: value }
    }

    // Only scroll the pane that needs to move. Avoid moving the title grid
    // on each lyric change, or scrolling the outer show and its header.
    $: if (overview && preview === undefined) reveal(overview, title, columns, width, overviewHeight)
    $: if (detail && preview === undefined) reveal(detail, index, detailColumns, width, detailHeight)
    async function reveal(pane: HTMLElement, target: number, ..._size: number[]) {
        await tick()
        if (target < 0) {
            pane.scrollTop = 0
            return
        }
        const item = pane.querySelector<HTMLElement>(`[data-slide-index="${target}"]`)
        if (!item) return
        const bounds = item.getBoundingClientRect()
        const viewport = pane.getBoundingClientRect()
        const inset = pane === detail ? 52 : 0
        if (bounds.top < viewport.top || bounds.height >= viewport.height - inset) pane.scrollTop += bounds.top - viewport.top
        else if (bounds.bottom > viewport.bottom - inset) pane.scrollTop += bounds.bottom - viewport.bottom + inset
    }
</script>

<div class="group-panes" bind:clientWidth={width} bind:clientHeight={height}>
    <div class="overview" bind:this={overview} bind:clientHeight={overviewHeight} style="grid-template-columns: repeat({columns}, minmax(0, 1fr));{split !== undefined ? 'flex-basis: ' + split + '%;max-height: 74%;' : ''}">
        {#each titles as i (i)}
            {@const slide = layoutSlides[i]}
            {#if show.slides[slide.id]}
                <div class="tile" class:current={i === title} data-slide-index={i} style="max-width: {titleWidth}px">
                    <Slide {showId} {show} slide={show.slides[slide.id]} {layoutSlides} layoutSlide={slide} index={i} color={slide.color} {endIndex} {columns} {altKeyPressed} centerPreview on:click={(e) => slideClick(e, i)} />
                </div>
            {/if}
        {/each}
    </div>
    <div class="group-heading">
        <strong>{name === "." ? "" : name}</strong>
        <span>{title + 1} – {current[current.length - 1] + 1}</span>
        <GroupDivider {height} {overviewHeight} bind:preview />
        <div class="zoom" title={zoomHint}>
            <button disabled={detailColumns >= 10} aria-label={translateText("actions.zoomOut", $dictionary)} on:click={() => zoom(detailColumns + 1)}>−</button>
            <button aria-label={translateText("actions.resetZoom", $dictionary)} on:click={() => zoom()}>{detailColumns}</button>
            <button disabled={detailColumns <= 2} aria-label={translateText("actions.zoomIn", $dictionary)} on:click={() => zoom(detailColumns - 1)}>+</button>
        </div>
        {#if current.includes(liveIndex)}
            <span class="progress" style="--output: {activeSlides[liveIndex]?.color || 'var(--secondary)'}">▶ {liveIndex - title + 1} / {current.length}</span>
        {/if}
    </div>
    <div class="detail" bind:this={detail} bind:clientHeight={detailHeight} style="grid-template-columns: repeat({detailColumns}, minmax(0, 1fr));">
        {#each current as i (i)}
            {@const slide = layoutSlides[i]}
            {#if show.slides[slide.id]}
                <div class="tile" data-slide-index={i} aria-current={i === liveIndex ? "true" : undefined}>
                    <Slide {showId} {show} slide={show.slides[slide.id]} {layoutSlides} layoutSlide={slide} index={i} color={slide.color} output={activeSlides[i]} active={!!activeSlides[i]} {endIndex} columns={detailColumns} icons {altKeyPressed} centerPreview on:click={(e) => slideClick(e, i)} />
                </div>
            {/if}
        {/each}
    </div>
</div>

<style>
    .group-panes {
        height: calc(100% - 30px);
        display: flex;
        flex-direction: column;
    }
    .overview,
    .detail {
        align-content: flex-start;
        overflow-y: auto;
        overflow-anchor: none;
        padding: 5px;
    }
    .overview {
        display: grid;
        justify-items: center;
        flex: 0 0 auto;
        max-height: 48%;
    }
    .detail {
        display: grid;
        flex: 1;
        padding-bottom: 60px;
    }
    .tile {
        position: relative;
        display: flex;
        flex-direction: column;
        width: 100%;
        padding: 2px;
    }
    .tile > :global(.main) {
        width: 100% !important;
    }
    .current {
        background: var(--secondary-opacity);
        box-shadow: inset 0 -3px var(--secondary);
    }
    .group-heading {
        display: flex;
        align-items: center;
        gap: 12px;
        flex-shrink: 0;
        padding: 4px 12px;
        background: var(--primary-darker);
        border-block: 1px solid var(--primary-lighter);
        font-size: 0.9em;
        font-variant-numeric: tabular-nums;
    }
    .zoom {
        display: flex;
        gap: 1px;
    }
    .group-heading button {
        background: var(--primary-lighter);
        color: inherit;
        font: inherit;
        border: none;
        border-radius: 4px;
        padding: 4px 8px;
        cursor: pointer;
        white-space: nowrap;
    }
    .group-heading button:hover {
        background: var(--focus);
    }
    .group-heading button:disabled {
        opacity: 0.45;
        cursor: default;
    }
    strong {
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
    }
    span {
        opacity: 0.75;
        white-space: nowrap;
    }
    .progress {
        opacity: 1;
        margin-inline-start: auto;
        font-weight: bold;
        border-inline-start: 3px solid var(--output);
        padding-inline-start: 8px;
    }
</style>
