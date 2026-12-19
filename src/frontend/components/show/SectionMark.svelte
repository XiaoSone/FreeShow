<script lang="ts">
    import { dictionary } from "../../stores"
    import { sectionPresets } from "./groupLayout"

    export let label: string
    export let start = true
    export let end = true
    export let continuation = false
    export let sample = false

    $: preset = sectionPresets.includes(label)
    $: text = preset ? $dictionary.groups?.[label] || label : label.replace(/^custom:/, "")
</script>

<div class="mark" class:start class:end class:sample data-style={preset ? label : "custom"} title={text}>
    {#if start}
        <div class="caption">{continuation ? "↳ " : ""}{text}</div>
    {/if}
    <div class="strip"></div>
</div>

<style>
    .mark {
        --ink: #9aaeff;
        --cap-length: 8px;
        --pattern: repeating-linear-gradient(90deg, var(--ink) 0 16px, transparent 16px 19px, var(--ink) 19px 23px, transparent 23px 26px);
        margin-inline: -2px;
        padding-top: 3px;
        padding-bottom: var(--cap-length);
        font-size: 0.82rem;
        font-weight: 600;
    }
    .caption {
        overflow: hidden;
        white-space: nowrap;
        text-overflow: ellipsis;
        line-height: 19px;
        text-align: start;
        padding-inline: 2px;
    }
    .strip {
        position: relative;
        background: var(--pattern);
        height: 8px;
    }
    .start:not(.sample) .strip::before,
    .end:not(.sample) .strip::after {
        content: "";
        position: absolute;
        inset-block: 0 calc(-1 * var(--cap-length));
        width: 4px;
        background: var(--ink);
    }
    .start .strip::before {
        inset-inline-start: 0;
        border-start-start-radius: 3px;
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
        border-start-start-radius: 3px;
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
        text-align: center;
    }
    .sample .strip {
        height: 6px;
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
