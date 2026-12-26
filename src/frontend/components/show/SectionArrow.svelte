<script lang="ts">
    import { dictionary } from "../../stores"
    import { tick } from "svelte"
    import { translateText } from "../../utils/language"
    import { laneHeight, sectionStyle, sectionContrast, sectionLinkInnerText, sectionLinkText, sectionText, type SectionStyles, type sectionRows } from "./groupLayout"

    export let segment: ReturnType<typeof sectionRows>[number][number]["segments"][number]
    export let styles: SectionStyles
    export let editing: boolean
    export let inner = false // the inner level, drawn under the thumbnails: the line hangs below the band
    export let active: boolean
    export let preview: string
    export let jump: (e: MouseEvent) => void
    export let dimmed = false // while labeling: a level other than the current one
    export let upcoming = false // the cue leaves from the next page

    $: color = sectionStyle(segment.label, styles).color
    $: dark = sectionContrast(color) === "#ffffff" // a dark swatch, invisible on the dark interface as a line
    $: name = sectionText(segment.label, $dictionary.groups)
    $: destination = segment.destination ? sectionText(segment.destination, $dictionary.groups) : ""
    // The innermost label of the page the link lands on. An inner link already carries it as its own name.
    $: type = inner ? destination || name : segment.innerLabel ? sectionText(segment.innerLabel, $dictionary.groups) : ""
    // It follows the page only where the identifier would not repeat a name it already shows.
    $: suffix = sectionLinkInnerText(segment, $dictionary.groups)
    $: hint = sectionLinkText(segment, $dictionary.groups) + " · " + translateText("show.section_goto", $dictionary) + " " + segment.page + "\n" + preview + (upcoming ? "\n" + translateText("show.section_next", $dictionary) : "")
    $: span = segment.stop - segment.at
    $: short = span === 1 && segment.starts

    // The page and the inner label are what a link is read by. The outer names give
    // way when they do not fit, the name of the source first. Where that hides the
    // name the inner label was left out for, the inner label is shown after all.
    // On a very short line the dot goes, then the arrow, and the label takes the room
    // the line has on each side of its stems.
    let stage = 0 // 0 whole identifier, 1 without the name of the source, 2 without both outer names, 3 without the dot, 4 without the arrow
    let counting = false // lays every part out once, to measure it
    let line: HTMLDivElement
    let text: HTMLButtonElement

    function watch(node: HTMLDivElement) {
        line = node
        const observer = new ResizeObserver(() => fit(destination, suffix))
        observer.observe(node)
        return { destroy: () => observer.disconnect() }
    }

    // The spacing of the last two stages, as in the .route.tight rules.
    const snugGap = 2
    const snugPad = 3

    // Laid out with every part once, measured, and then shown at the widest stage that
    // fits. Both steps run before the browser paints, so nothing flickers: the observer
    // watches the line, whose size the label never changes.
    async function fit(lands: string, repeated: string) {
        stage = 0
        counting = true
        await tick()
        counting = false
        const box = text
        const edge = line
        if (!box || !edge) return
        const gap = parseFloat(getComputedStyle(box).columnGap) || 0
        const width = (selector: string) => box.querySelector(selector)?.getBoundingClientRect().width ?? 0
        const [from, arrow, to, lead, page, tag, dot] = [".from", ".arrow", ".to", ".lead", ".page", ".tag", ".dot"].map(width)
        const whole = (...parts: number[]) => parts.reduce((sum, w) => sum + w, 0) + gap * (parts.length - 1)
        const snug = (...parts: number[]) => parts.reduce((sum, w) => sum + w, 0) + snugGap * (parts.length - 1) + snugPad * 2
        const mixed = lands ? [to, lead] : []
        const label = tag ? [tag] : [] // the inner label after the page
        const bare = tag ? [tag - dot] : [] // the same without its dot
        // A repeated inner label is not shown while the name it repeats is.
        const full = whole(from, arrow, ...mixed, page, ...(repeated ? label : []))
        const lean = whole(arrow, ...mixed, page, ...(repeated || !lands ? label : []))
        const plain = whole(arrow, page, ...label)
        const tight = snug(arrow, page, ...bare)
        const terse = snug(page, ...bare)
        // Everything is laid out, so the box is as wide as the line allows.
        const room = box.clientWidth
        // A short label leaves room for one stem only, or for the arrowhead alone.
        const short = edge.clientWidth - (segment.starts ? 16 : 14)
        stage = full <= room + 1 ? 0 : lean <= room + 1 ? 1 : plain <= room + 1 ? 2 : tight <= short + 1 ? 3 : 4
    }
    $: if (line && text) fit(destination, suffix)
</script>

<div class="route" class:inner class:active class:starts={segment.starts} class:lands={segment.lands} class:short class:same={!destination} class:mixed={!!destination} class:dimmed class:upcoming class:dark class:lean={stage > 0} class:bare={stage > 1} class:tight={stage > 2} class:terse={stage > 3} style="--ink:{color};--contrast:{sectionContrast(color)};--lift:{segment.lane * laneHeight}px;--span:{span};" use:watch>
    <!-- The full text is the accessible name: a narrow link may show the jump, the page and the inner label only. -->
    <button type="button" disabled={editing} bind:this={text} data-counting={counting ? "true" : undefined} on:click={jump} title={hint} aria-label={hint}>
        <span class="from">{segment.starts ? "" : "↳ "}{name}</span>
        <span class="arrow">→</span>
        {#if destination}<span class="to">{destination}</span><span class="lead">·</span>{/if}
        <span class="page">{segment.page}</span>
        {#if type}<span class="tag" class:redundant={!suffix}><span class="dot">· </span>{type}</span>{/if}
    </button>
    <i></i>
</div>

<style>
    .route {
        /* --line draws the line, the stems and the arrowhead: the label keeps its ink, a
           dark swatch is lifted towards the theme text so the route stays visible. */
        --line: var(--ink);
        position: absolute;
        z-index: 3;
        pointer-events: none;
        inset-block-end: calc(var(--band-height) + var(--lift) + 8px);
        /* Keep the outgoing stem inside its source. A different link
           can land on the far side of the very same slide boundary. */
        inset-inline-start: calc(100% - 16px);
        width: calc((100% + 4px) * (var(--span) - 1) + 18px);
        color: var(--line);
        border-block-end: 2px solid;
    }
    .route.dark {
        --line: color-mix(in srgb, var(--ink) 40%, var(--text));
    }
    /* Under the thumbnails it is the same link the other way round: the line hangs
       below the band and its stems rise up to it. Nothing moves sideways. */
    .route.inner {
        inset-block-end: auto;
        inset-block-start: calc(var(--band-height) + var(--lift) + 8px);
        border-block-end: 0;
        border-block-start: 2px solid;
    }
    .route:not(.starts),
    .short {
        inset-inline-start: -2px;
        width: calc((100% + 4px) * var(--span));
    }
    .starts::before,
    .lands::after {
        content: "";
        position: absolute;
        top: 0;
        width: 3px;
        height: calc(var(--band-height) + var(--lift) + 7px);
        background: currentColor;
        box-shadow: 0 0 0 1px var(--primary-darkest);
    }
    .starts::before {
        inset-inline-start: 0;
    }
    .short.starts::before {
        inset-inline-start: auto;
        inset-inline-end: 12px;
    }
    .mixed.lands::after {
        inset-inline-end: 2px;
        height: calc(var(--band-height) + var(--lift) + 4px);
    }
    .mixed button {
        gap: 3px;
    }
    .lands::after {
        inset-inline-end: 0;
    }
    .route.inner.starts::before,
    .route.inner.lands::after {
        top: auto;
        bottom: 2px;
    }
    i {
        position: absolute;
        inset-inline-end: 0;
        top: -4px;
        z-index: 1;
        border-block: 5px solid transparent;
        border-inline-start: 9px solid;
    }
    .route.inner i {
        top: auto;
        bottom: -4px;
    }
    button {
        position: absolute;
        top: 1px;
        left: 50%;
        transform: translate(-50%, -50%);
        display: flex;
        gap: 4px;
        align-items: center;

        font-family: inherit;
        font-size: 12px;
        font-weight: 600;
        line-height: 16px;
        background: var(--contrast);
        color: var(--ink);
        border-radius: 6px;
        border: none;
        white-space: nowrap;
        /* As wide as its text, and never wider than the line minus room for its stems. */
        width: max-content;
        max-width: calc(100% - 22px);
        overflow: hidden;
        padding: 0 5px;
        pointer-events: auto;
        cursor: pointer;
    }
    /* Here the line is the top border, so the padding box begins just below it. The
       untransformed top edge goes on the centre of the line, as it does above the band. */
    .route.inner button {
        top: -1px;
    }
    button:disabled {
        pointer-events: none;
        opacity: 1;
    }
    button:enabled:hover,
    button:focus-visible,
    .active button {
        background: var(--ink);
        color: var(--contrast);
    }
    span {
        flex: 0 0 auto;
        overflow: hidden;
        text-overflow: ellipsis;
    }
    /* The inner label is the last thing to give way, and only once nothing else is left. */
    .tag {
        flex: 0 1 auto;
        min-width: 0;
    }
    /* Outer names that do not fit are left out, not cut. */
    .route.lean .from,
    .route.bare .to,
    .route.bare .lead,
    /* An inner label the visible names already show is left out with them only. */
    .route .tag.redundant {
        display: none;
    }
    .route.bare .tag.redundant,
    .route.lean.same .tag.redundant,
    .route button[data-counting] > .tag.redundant {
        display: inline;
    }
    /* Nothing is cut while the parts are measured, so each keeps the width of its whole text. */
    .route button[data-counting] > span {
        flex: 0 0 auto;
    }
    /* A very short line: the page and the inner label still fit. Without the dot and
       with less air, the label also takes the room the line has beside its stems. */
    .route.tight button {
        gap: 2px;
        padding-inline: 3px;
    }
    .route.tight .dot {
        display: none;
    }
    .route.terse .arrow {
        display: none;
    }
    .route.tight.starts button {
        max-width: calc(100% - 16px);
    }
    /* A line that only lands has no stem to start from: its label begins at the edge of the row. */
    .route.tight:not(.starts) button {
        left: 2px;
        transform: translate(0, -50%);
        max-width: calc(100% - 14px);
    }
    .active {
        filter: drop-shadow(0 0 2px var(--ink));
    }
    /* The cue ahead is a heads-up only: marked, but unlike the active jump. */
    .upcoming:not(.active) {
        border-block-end-style: dashed;
    }
    .route.inner.upcoming:not(.active) {
        border-block-start-style: dashed;
    }
    /* The label keeps an opaque backplate in the cue's own colors, so the dashed
       line stops behind the text; a ring sets it apart from an ordinary arrow. */
    .upcoming:not(.active) button {
        background: var(--contrast);
        color: var(--ink);
        box-shadow: inset 0 0 0 1px var(--ink);
    }
    .upcoming:not(.active) button:enabled:hover,
    .upcoming:not(.active) button:focus-visible {
        background: var(--ink);
        color: var(--contrast);
        box-shadow: inset 0 0 0 1px var(--contrast);
    }
    .upcoming:not(.active).starts::before,
    .upcoming:not(.active)::after {
        background: repeating-linear-gradient(180deg, currentColor 0 4px, transparent 4px 7px);
    }
    .dimmed {
        opacity: 0.35;
    }
</style>
