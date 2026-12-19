<script lang="ts">
    import { tick, type ComponentProps } from "svelte"
    import type { Show, SlideData } from "../../../types/Show"
    import { activeShow, dictionary, slidesOptions } from "../../stores"
    import { translateText } from "../../utils/language"
    import { history } from "../helpers/history"
    import { getGroupName } from "../helpers/show"
    import T from "../helpers/T.svelte"
    import Slide from "../slide/Slide.svelte"
    import GroupDivider from "./GroupDivider.svelte"
    import { formatSection, groupLayout, parseSection, sectionJoinTargets, sectionKey, sectionLevels, sectionMarks, sectionValue } from "./groupLayout"
    import SectionMark from "./SectionMark.svelte"
    import SectionToolbar from "./SectionToolbar.svelte"

    export let showId: string
    export let show: Show
    export let layoutSlides: SlideData[]
    export let activeSlides: ComponentProps<Slide>["output"][]
    export let columns: number
    export let endIndex: number | null
    export let isLocked: boolean
    export let altKeyPressed: boolean
    export let slideClick: (event: MouseEvent, index: number) => void

    let index: number
    $: groups = groupLayout(layoutSlides)
    $: titles = groups.map((group) => group[0])
    $: liveIndex = activeSlides.findIndex((output) => output && !output.cached)
    $: index = liveIndex >= 0 ? liveIndex : activeSlides.findIndex(Boolean)
    let editTitle: number | null = null
    let level = 0 // the nesting level new labels are applied to
    let anchor = -1
    let last = -1
    let selecting = false
    $: editing = editTitle !== null
    $: current = groups.find((group) => group.includes(editTitle ?? index)) || groups[0]
    $: title = current[0]
    $: titleSlide = show.slides[layoutSlides[title].id]
    $: name = getGroupName({ show, showId }, layoutSlides[title].id, titleSlide?.group, title)
    $: locked = isLocked || !!titleSlide?.locked
    $: if (editing && (locked || title !== editTitle)) editGroup(null)
    $: selection = current.filter((i) => i >= Math.min(anchor, last) && i <= Math.max(anchor, last))
    $: firstLabel = parseSection(sectionValue(layoutSlides[selection[0]], level)).label
    $: selectedLabel = firstLabel && selection.every((i) => parseSection(sectionValue(layoutSlides[i], level)).label === firstLabel) ? firstLabel : undefined
    $: targets = editing
        ? sectionJoinTargets(
              current.map((i) => sectionValue(layoutSlides[i], level)),
              selection.map((i) => i - title)
          )
        : []

    function editGroup(start: number | null) {
        editTitle = start
        level = 0
        anchor = last = -1
        selecting = false
    }

    function select(i: number, extend: boolean) {
        if (!extend || anchor < 0) anchor = i
        last = i
    }

    function applyLabel(label?: string) {
        if (!editing || locked || $activeShow?.id !== showId || !selection.length) return
        if (selection.some((i) => show.slides[layoutSlides[i].id]?.locked)) return
        if (selection.some((i) => sectionValue(layoutSlides[i], level) !== label)) {
            history({ id: "SHOW_LAYOUT", newData: { key: sectionKey(level), data: label, indexes: selection } })
        }
        anchor = last = -1
    }

    // Join every run that starts in the selection to the earlier run with the same label, or part them again.
    function applyJoin() {
        if (!editing || locked || $activeShow?.id !== showId || !targets.length) return
        if (targets.some((target) => target.indexes.some((i) => show.slides[layoutSlides[title + i].id]?.locked))) return
        const joining = !targets.every((target) => target.joined)
        const writes = new Map<string, number[]>()
        targets.forEach((target) => {
            const value = formatSection(target.label, joining)
            writes.set(value, [...(writes.get(value) || []), ...target.indexes.map((i) => title + i)])
        })
        writes.forEach((indexes, data) => history({ id: "SHOW_LAYOUT", newData: { key: sectionKey(level), data, indexes } }))
        anchor = last = -1
    }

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
    // one entry per level of sectionLevels, outermost first
    $: marks = sectionLevels.map((level) =>
        sectionMarks(
            current.map((i) => sectionValue(layoutSlides[i], level)),
            detailColumns,
            title + 1
        )
    )
    $: used = marks.map((m) => m.bands.some(Boolean) || m.links.some(Boolean))
    // only the levels in use take height; editing reserves all of them
    $: rows = marks.map((_, k) => k).filter((k) => editing || used[k])
    $: liveMarks = marks
        .filter((_, l) => used[l])
        .map((m) => m.bands[liveIndex - title])
        .filter(Boolean)
    $: marked = editing || rows.length > 0
    $: zoomHint = translateText("show.group_zoom", $dictionary)

    function zoom(value?: number) {
        $slidesOptions = { ...$slidesOptions, groupColumns: value }
    }

    // Only scroll the pane that needs to move. Avoid moving the title grid
    // on each lyric change, or scrolling the outer show and its header.
    $: if (overview && preview === undefined) reveal(overview, title, columns, width, overviewHeight)
    $: if (detail && preview === undefined && !editing) reveal(detail, index, detailColumns, width, detailHeight)
    $: if (detail && editing && title === editTitle) detail.scrollTop = 0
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

<svelte:window on:pointerup={() => (selecting = false)} on:pointercancel={() => (selecting = false)} on:blur={() => (selecting = false)} />

<div class="group-panes" bind:clientWidth={width} bind:clientHeight={height}>
    <div class="overview" bind:this={overview} bind:clientHeight={overviewHeight} style="grid-template-columns: repeat({columns}, minmax(0, 1fr));{split !== undefined ? 'flex-basis: ' + split + '%;max-height: 74%;' : ''}">
        {#each titles as i (i)}
            {@const slide = layoutSlides[i]}
            {#if show.slides[slide.id]}
                <div class="tile" class:current={i === title} data-slide-index={i} style="max-width: {titleWidth}px">
                    <Slide {showId} {show} slide={show.slides[slide.id]} {layoutSlides} layoutSlide={slide} index={i} color={slide.color} {endIndex} {columns} {altKeyPressed} centerPreview on:click={(e) => !editing && slideClick(e, i)} />
                    {#if editing}
                        <button class="pick" aria-label={show.slides[slide.id].group || String(i + 1)} disabled={show.slides[slide.id].locked} on:click={() => editGroup(i)}></button>
                    {/if}
                </div>
            {/if}
        {/each}
    </div>
    <div class="group-heading">
        <strong>{name === "." ? "" : name}</strong>
        <span>{title + 1} – {current[current.length - 1] + 1}</span>
        {#if liveMarks.length && !editing}
            <div class="live-label">
                {#each liveMarks as liveMark, l (l)}<SectionMark mark={liveMark} compact />{/each}
            </div>
        {/if}
        <GroupDivider {height} {overviewHeight} bind:preview />
        <div class="zoom" title={zoomHint}>
            <button disabled={detailColumns >= 10} aria-label={translateText("actions.zoomOut", $dictionary)} on:click={() => zoom(detailColumns + 1)}>−</button>
            <button aria-label={translateText("actions.resetZoom", $dictionary)} on:click={() => zoom()}>{detailColumns}</button>
            <button disabled={detailColumns <= 2} aria-label={translateText("actions.zoomIn", $dictionary)} on:click={() => zoom(detailColumns - 1)}>+</button>
        </div>
        <button class="toggle" aria-pressed={editing} disabled={locked} on:click={() => editGroup(editing ? null : title)}>
            {#if editing}<T id="show.section_done" />{:else}<T id="show.section_labels" />{/if}
        </button>
        {#if current.includes(liveIndex)}
            <span class="progress" style="--output: {activeSlides[liveIndex]?.color || 'var(--secondary)'}">▶ {liveIndex - title + 1} / {current.length}</span>
        {/if}
    </div>
    {#if editing}
        <SectionToolbar indexes={selection} {selectedLabel} bind:level canJoin={targets.length > 0} joined={targets.length > 0 && targets.every((target) => target.joined)} apply={applyLabel} join={applyJoin} />
    {/if}
    <div class="detail" bind:this={detail} bind:clientHeight={detailHeight} style="grid-template-columns: repeat({detailColumns}, minmax(0, 1fr));">
        {#each current as i, position (i)}
            {@const slide = layoutSlides[i]}
            {#if show.slides[slide.id]}
                <div class="tile" data-slide-index={i} aria-current={i === liveIndex ? "true" : undefined}>
                    {#if marked}
                        <div class="marker" style="--rows: {rows.length}">
                            {#each rows as row, r (row)}
                                {@const band = marks[row].bands[position]}
                                {@const link = marks[row].links[position]}
                                {#if band || link}
                                    <SectionMark mark={band} {link} depth={r} below={rows.length - 1 - r} />
                                {:else}
                                    <div class="blank"></div>
                                {/if}
                            {/each}
                        </div>
                    {/if}
                    <Slide {showId} {show} slide={show.slides[slide.id]} {layoutSlides} layoutSlide={slide} index={i} color={slide.color} output={activeSlides[i]} active={!!activeSlides[i]} {endIndex} columns={detailColumns} icons {altKeyPressed} centerPreview on:click={(e) => !editing && slideClick(e, i)} />
                    {#if editing}
                        <button
                            class="pick"
                            aria-label={String(i + 1)}
                            aria-pressed={selection.includes(i)}
                            disabled={show.slides[slide.id].locked}
                            on:pointerdown={(e) => {
                                if (e.button !== 0) return
                                selecting = true
                                select(i, e.shiftKey)
                            }}
                            on:pointerenter={(e) => {
                                if (selecting && e.buttons === 1) select(i, true)
                            }}
                            on:click={(e) => {
                                if (!e.detail) select(i, e.shiftKey)
                            }}
                        ></button>
                    {/if}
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
    .marker {
        height: calc(var(--rows) * 28px + 12px);
        display: flex;
        flex-direction: column;
    }
    .blank {
        height: 28px;
    }
    .pick {
        position: absolute;
        inset: 0;
        z-index: 5;
        background: transparent;
        border: 0;
        cursor: pointer;
    }
    .pick:hover {
        box-shadow: inset 0 0 0 2px var(--accent);
    }
    .pick[aria-pressed="true"] {
        border-radius: 5px;
        box-shadow: inset 0 0 0 2px var(--accent);
        background: color-mix(in srgb, var(--accent) 9%, transparent);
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
        container-type: inline-size;
    }
    .live-label {
        display: flex;
        gap: 6px;
        min-width: 0;
        max-width: 24%;
    }
    .zoom {
        display: flex;
        border-radius: 6px;
        overflow: hidden;
        gap: 1px;
    }
    .zoom button {
        min-width: 28px;
        border-radius: 0;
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
        background: color-mix(in srgb, var(--primary-lighter) 85%, var(--text));
    }
    .group-heading button:disabled {
        opacity: 0.45;
        cursor: default;
    }
    .toggle[aria-pressed="true"] {
        background: var(--accent);
        color: #101926;
        font-weight: 600;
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
    @container (max-width: 600px) {
        .group-heading > span:not(.progress) {
            display: none;
        }
    }
    @container (max-width: 420px) {
        .live-label,
        .zoom {
            display: none;
        }
    }
</style>
