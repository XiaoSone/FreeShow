<script lang="ts">
    import { createEventDispatcher } from "svelte"
    import { dictionary } from "../../stores"
    import { translateText } from "../../utils/language"
    import { sectionStyle, sectionContrast, sectionText, type SectionStyles, type SectionMarkData } from "./groupLayout"

    export let mark: SectionMarkData | null = null
    export let styles: SectionStyles = {}
    export let active = false
    export let label = "" // sample swatches
    export let depth = 0 // levels drawn further out on the same side of the thumbnails
    export let below = 0 // levels drawn between this one and the thumbnails
    export let inner = false // drawn under the thumbnails: the band hangs below them and its caps point up
    export let innerTag = "" // the inner label of the page a link lands on, when the inner band shows none there
    export let sample = false
    export let compact = false
    export let level = 0 // the nesting level the band belongs to
    export let editable = false // while labeling: click to select the whole run on this level
    export let dimmed = false // another level than the one being labeled
    export let selected = false
    export let locked = false // its slide may not be labeled

    const dispatch = createEventDispatcher()

    $: name = mark?.label ?? label
    $: text = sectionText(name, $dictionary.groups)
    $: swatch = sectionStyle(name, styles)
    $: range = mark?.range ?? ""
    $: details = (mark?.title && innerTag ? "· " + innerTag + (range ? " · " : "") : "") + range
    $: hint = editable ? text + (details ? " · " + details : "") + " — " + translateText("show.section_band_hint", $dictionary) : details && !sample ? text + " · " + details : text
    // Above the thumbnails the caps reach through the levels below the band to 4px short of
    // the thumbnail. Below them they rise by --inner-cap, which the editor sets from the width
    // of the thumbnails: the room it leaves above the band is that and the same clearance.
    $: capLength = inner ? "var(--inner-cap, 10px)" : below + 8 + "px"

    function key(event: KeyboardEvent) {
        if (event.key === "Enter" || event.key === " ") {
            event.preventDefault()
            dispatch("select")
        }
    }
</script>

<div
    class="mark"
    class:start={mark?.start}
    class:end={mark?.end}
    class:active
    class:outgoing={mark?.outgoing}
    class:band={!!mark}
    class:sample
    class:compact
    class:inner
    class:editable
    class:dimmed
    class:selected
    class:locked
    data-style={name.startsWith("custom:") ? "custom" : name}
    data-level={mark ? level : undefined}
    data-pattern={swatch.pattern}
    role={editable ? "button" : undefined}
    tabindex="-1"
    title={hint}
    style="--ink:{swatch.color};--contrast:{sectionContrast(swatch.color)};--lead: {depth * 6}px; --cap-length: {capLength}"
    on:click={editable ? () => dispatch("select") : undefined}
    on:keydown={editable ? key : undefined}
>
    {#if mark?.title || sample || compact}
        <div class="caption">
            {#if mark?.continuation && !compact}<span aria-hidden="true">↳</span>{/if}
            <span class="name">{text}</span>
            {#if mark?.entry && mark.continuation && !compact}<span>← {mark.entry}</span>{/if}
            {#if mark?.title && innerTag && !compact}<span class="tag">· {innerTag}</span>{/if}
            {#if range}<span class="range">{range}</span>{/if}
        </div>
    {/if}
    {#if !compact}<div class="strip"></div>{/if}
</div>

<style>
    .mark {
        --cap-length: 8px;
        --lead: 0px;
        --pattern: repeating-linear-gradient(90deg, var(--ink) 0 16px, transparent 16px 19px, var(--ink) 19px 23px, transparent 23px 26px);
        position: relative;
        height: var(--band-height, 28px);
        margin-inline: -2px;
        font-size: 0.82rem;
        font-weight: 600;
    }
    .caption {
        position: absolute;
        inset-block-start: 0;
        inset-inline-start: 0;
        z-index: 2;
        display: flex;
        align-items: center;
        gap: 5px;
        max-width: 100%;
        padding: 0 8px;
        line-height: min(18px, calc(var(--band-height, 28px) - 7px));
        background: var(--ink);
        color: var(--contrast);
        border-radius: 5px 5px 0 0;
        white-space: nowrap;
    }
    .name {
        overflow: hidden;
        text-overflow: ellipsis;
    }
    .tag {
        flex: 0 0 auto;
        font-size: 0.86em;
        opacity: 0.85;
    }
    .range {
        border-inline-start: 1px solid rgb(16 25 38 / 32%);
        padding-inline-start: 5px;
        font-size: 0.86em;
        line-height: 1.1;
        font-variant-numeric: tabular-nums;
    }
    .strip {
        position: absolute;
        inset-inline: 0;
        bottom: 0;
        height: 6px;
    }
    .band .strip {
        background: var(--pattern);
    }
    .start .strip::before,
    .end .strip::after {
        content: "";
        position: absolute;
        width: 3px;
        background: var(--ink);
    }
    .start .strip::before,
    .end .strip::after {
        inset-block: 0 calc(-1 * var(--cap-length));
    }
    .start .strip::before {
        inset-inline-start: 0;
        border-end-start-radius: 2px;
        border-end-end-radius: 2px;
    }
    .end .strip::after {
        inset-inline-end: 0;
        border-start-end-radius: 3px;
    }
    .start {
        margin-inline-start: calc(2px + var(--lead));
    }
    .end {
        margin-inline-end: calc(2px + var(--lead));
    }
    .start .strip {
        border-end-start-radius: 3px;
    }
    .end .strip {
        border-start-end-radius: 3px;
        border-end-end-radius: 3px;
    }
    /* Under the thumbnails it is the same bracket the other way round: the band hangs
       below them and its caps point up, ending short of the thumbnail. Only the box is
       flipped, so the caption below the band reads upright.
       The band is one element that carries .inner together with .start or .end, so the
       caps are selected on it, not below it. Each rises by --cap-length from the band over
       its whole height to the band's bottom edge, flush with its end: on both ends the
       same rounded tip, in solid ink whatever the pattern of the band, and none where a
       run carries on into the next thumbnail or into a line. */
    .inner .caption {
        inset-block-start: auto;
        inset-block-end: 0;
        border-radius: 0 0 5px 5px;
    }
    .inner .strip {
        top: 0;
        bottom: auto;
    }
    .inner.start .strip::before,
    .inner.end .strip::after {
        inset-block: calc(-1 * var(--cap-length)) 0;
        border-radius: 2px 2px 0 0;
    }
    .sample,
    .compact {
        height: auto;
        margin: 0;
    }
    .sample .caption {
        position: static;
        color: inherit;
        background: transparent;
        padding: 0 3px;
    }
    .sample .strip {
        position: static;
        height: 4px;
        border-radius: 2px;
        background: var(--pattern);
    }
    .compact .caption {
        position: static;
        border-radius: 5px;
    }
    [data-pattern="dash"] {
        --pattern: repeating-linear-gradient(90deg, var(--ink) 0 6px, transparent 6px 9px);
    }
    [data-pattern="solid"] {
        --pattern: var(--ink);
    }
    [data-pattern="stripe"] {
        --pattern: repeating-linear-gradient(60deg, var(--ink) 0 6px, transparent 6px 9px);
    }
    [data-pattern="double"] {
        --pattern: linear-gradient(var(--ink) 0 38%, transparent 38% 62%, var(--ink) 62%);
    }
    [data-pattern="reverse"] {
        --pattern: repeating-linear-gradient(-45deg, var(--ink) 0 7px, transparent 7px 10px);
    }
    [data-pattern="long"] {
        --pattern: repeating-linear-gradient(90deg, var(--ink) 0 16px, transparent 16px 21px);
    }
    .outgoing:not(.compact) {
        margin-inline-end: 13px;
    }
    .active .strip {
        filter: brightness(1.12) drop-shadow(0 0 2px var(--ink));
    }
    .compact {
        min-width: 0;
    }

    /* While labeling */
    .editable {
        z-index: 6;
        cursor: pointer;
    }
    .editable:hover .strip,
    .selected .strip {
        filter: brightness(1.12) drop-shadow(0 0 2px var(--ink));
    }
    .selected .caption {
        box-shadow: 0 0 0 2px var(--text);
    }
    .dimmed {
        opacity: 0.36;
        filter: saturate(0.4);
    }
    .locked:not(.sample) {
        background-image: repeating-linear-gradient(45deg, transparent 0 6px, rgb(255 121 104 / 35%) 6px 8px);
    }
</style>
