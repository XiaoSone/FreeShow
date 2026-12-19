<script lang="ts">
    import { dictionary } from "../../stores"
    import { sectionPresets, type SectionLink, type SectionMarkData } from "./groupLayout"

    export let mark: SectionMarkData | null = null
    export let link: SectionLink | null = null
    export let label = "" // sample swatches
    export let depth = 0 // levels drawn above this one
    export let below = 0 // levels drawn below this one
    export let sample = false
    export let compact = false

    $: name = mark?.label ?? link?.label ?? label
    $: preset = sectionPresets.includes(name)
    $: text = preset ? $dictionary.groups?.[name] || name : name.replace(/^custom:/, "")
    $: range = mark?.range ?? ""
</script>

<div class="mark" class:start={mark?.start} class:end={mark?.end} class:linked={mark?.linked} class:joined={mark?.joined} class:open={mark?.open} class:band={!!mark} class:line={!!link} class:arrow={link?.arrow} class:sample class:compact data-style={preset ? name : "custom"} title={range && !sample ? text + " · " + range : text} style="--lead: {depth * 6}px; --cap-length: {below * 28 + 8}px">
    {#if mark?.title || sample || compact}
        <div class="caption">
            {#if mark?.continuation}<span aria-hidden="true">↳</span>{/if}
            <span class="name">{text}</span>
            {#if range}<span class="range">{range}</span>{/if}
        </div>
    {/if}
    {#if link?.named}<span class="jump">{text}{link.page ? " →" + link.page : ""}</span>{/if}
    {#if !compact}<div class="strip"></div>{/if}
</div>

<style>
    .mark {
        --ink: #9aaeff;
        --cap-length: 8px;
        --lead: 0px;
        --rise: 5px;
        --pattern: repeating-linear-gradient(90deg, var(--ink) 0 16px, transparent 16px 19px, var(--ink) 19px 23px, transparent 23px 26px);
        position: relative;
        height: 28px;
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
        line-height: 18px;
        background: var(--ink);
        color: #101926;
        border-radius: 5px 5px 0 0;
        white-space: nowrap;
    }
    .name {
        overflow: hidden;
        text-overflow: ellipsis;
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
    .end .strip::after,
    .joined .strip::before,
    .open .strip::after {
        content: "";
        position: absolute;
        width: 3px;
        background: var(--ink);
    }
    .start .strip::before,
    .end .strip::after {
        inset-block: 0 calc(-1 * var(--cap-length));
    }
    /* caps of a joined section reach up to its line */
    .linked .strip::before,
    .linked .strip::after {
        inset-block-start: calc(-1 * var(--rise));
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
    /* where a run joins, the band turns up to the line instead of closing */
    .joined .strip::before,
    .open .strip::after {
        inset-block: calc(-1 * var(--rise)) 0;
    }
    .joined .strip::before {
        inset-inline-start: 0;
    }
    .open .strip::after {
        inset-inline-end: 0;
    }
    /* the line keeps a joined section whole, and lands as an arrow on the next run */
    .line::after {
        content: "";
        position: absolute;
        inset-inline: 0;
        inset-block-end: 9px;
        height: 2px;
        background: var(--ink);
    }
    .arrow::before {
        content: "";
        position: absolute;
        inset-inline-end: 0;
        inset-block-end: 6px;
        border-block: 4px solid transparent;
        border-inline-start: 9px solid var(--ink);
        border-inline-end: 0;
    }
    .jump {
        position: absolute;
        inset-inline-start: 6px;
        inset-block-end: 15px;
        z-index: 3;
        max-width: calc(100% - 12px);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        font-size: 0.74rem;
        line-height: 1;
        color: var(--ink);
    }
    .arrow .jump {
        max-width: calc(100% - 24px);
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
    [data-style="intro"] {
        --ink: #5bd7a2;
        --pattern: repeating-linear-gradient(90deg, var(--ink) 0 6px, transparent 6px 9px);
    }
    [data-style="verse"] {
        --ink: #47b5ff;
        --pattern: var(--ink);
    }
    [data-style="pre_chorus"] {
        --ink: #4cdbde;
        --pattern: repeating-linear-gradient(60deg, var(--ink) 0 6px, transparent 6px 9px);
    }
    [data-style="chorus"] {
        --ink: #ffbb45;
        --pattern: linear-gradient(var(--ink) 0 38%, transparent 38% 62%, var(--ink) 62%);
    }
    [data-style="bridge"] {
        --ink: #c895ff;
        --pattern: repeating-linear-gradient(-45deg, var(--ink) 0 7px, transparent 7px 10px);
    }
    [data-style="break"] {
        --ink: #f695bd;
        --pattern: repeating-linear-gradient(90deg, var(--ink) 0 16px, transparent 16px 21px);
    }
    [data-style="outro"] {
        --ink: #ff7968;
        --pattern: var(--ink);
    }
    [data-style="tag"] {
        --ink: #b7d868;
    }
</style>
