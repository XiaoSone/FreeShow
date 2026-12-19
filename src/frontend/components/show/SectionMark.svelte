<script lang="ts">
    import { dictionary } from "../../stores"
    import { sectionPresets } from "./groupLayout"

    export let label: string
    export let start = true
    export let end = true
    export let continuation = false
    export let sample = false
    export let compact = false
    export let range = ""

    $: preset = sectionPresets.includes(label)
    $: text = preset ? $dictionary.groups?.[label] || label : label.replace(/^custom:/, "")
</script>

<div class="mark" class:start class:end class:sample class:compact data-style={preset ? label : "custom"} title={range ? text + " · " + range : text}>
    {#if start}
        <div class="caption">
            {#if continuation}<span aria-hidden="true">↳</span>{/if}
            <span class="name">{text}</span>
            {#if range}<span class="range">{range}</span>{/if}
        </div>
    {/if}
    {#if !compact}<div class="strip"></div>{/if}
</div>

<style>
    .mark {
        --ink: #9aaeff;
        --cap-length: 8px;
        --pattern: repeating-linear-gradient(90deg, var(--ink) 0 16px, transparent 16px 19px, var(--ink) 19px 23px, transparent 23px 26px);
        margin-inline: -2px;
        padding-bottom: var(--cap-length);
        font-size: 0.82rem;
        font-weight: 600;
    }
    .caption {
        display: flex;
        align-items: center;
        gap: 5px;
        width: fit-content;
        max-width: 100%;
        padding: 0 8px;
        line-height: 21px;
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
    .compact {
        margin: 0;
        padding: 0;
    }
    .compact .caption {
        border-radius: 5px;
    }
    .strip {
        position: relative;
        background: var(--pattern);
        height: 6px;
    }
    .start:not(.sample) .strip::before,
    .end:not(.sample) .strip::after {
        content: "";
        position: absolute;
        inset-block: 0 calc(-1 * var(--cap-length));
        width: 3px;
        background: var(--ink);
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
        margin-inline-start: 2px;
    }
    .end {
        margin-inline-end: 2px;
    }
    .start .strip {
        border-end-start-radius: 3px;
    }
    .end .strip {
        border-start-end-radius: 3px;
        border-end-end-radius: 3px;
    }
    .sample {
        margin: 0;
        padding: 0;
    }
    .sample .caption {
        margin: auto;
        color: inherit;
        background: transparent;
        padding: 0 3px;
    }
    .sample .strip {
        height: 4px;
        border-radius: 2px;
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
