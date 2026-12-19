<script lang="ts">
    import { dictionary } from "../../stores"
    import { translateText } from "../../utils/language"
    import T from "../helpers/T.svelte"
    import { sectionLevels, sectionPresets } from "./groupLayout"
    import SectionMark from "./SectionMark.svelte"

    export let indexes: number[]
    export let selectedLabel: string | undefined
    export let level: number
    export let canJoin: boolean
    export let joined: boolean
    export let apply: (label?: string) => void
    export let join: () => void
    let custom = ""
    $: disabled = !indexes.length
    $: hint = translateText("show.section_custom", $dictionary)
    $: joinHint = translateText("show.section_join_hint", $dictionary)
</script>

<div class="section-toolbar">
    <div class="levels">
        {#each sectionLevels as option (option)}
            <button type="button" data-level={option} aria-pressed={option === level} on:click={() => (level = option)}>
                {#if option}<T id="show.section_level_outer" />{:else}<T id="show.section_level_inner" />{/if}
            </button>
        {/each}
    </div>
    {#each sectionPresets as label}
        <button type="button" {disabled} data-section={label} aria-pressed={label === selectedLabel} on:click={() => apply(label)}>
            <SectionMark {label} sample />
        </button>
    {/each}
    <form on:submit|preventDefault={() => !disabled && custom.trim() && apply("custom:" + custom.trim())}>
        <input bind:value={custom} aria-label={hint} placeholder={hint} maxlength="24" />
        <button type="submit" disabled={disabled || !custom.trim()} aria-label={hint}>✓</button>
    </form>
    <button type="button" class="join" disabled={!canJoin} aria-pressed={joined} title={joinHint} on:click={join}><span aria-hidden="true">─▶</span> <T id="show.section_join" /></button>
    <button type="button" {disabled} data-section="clear" on:click={() => apply()}><T id="show.section_clear" /></button>
    <span class="selection" aria-live="polite">
        {#if disabled}
            <T id="show.section_select" />
        {:else}
            <strong>#{indexes[0] + 1}{indexes.length > 1 ? "–" + (indexes[indexes.length - 1] + 1) : ""}</strong>
        {/if}
    </span>
</div>

<style>
    .section-toolbar {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 6px;
        padding: 7px 12px;
        background: var(--primary-darkest);
        flex: 0 0 auto;
        max-height: 35%;
        overflow-y: auto;
        white-space: nowrap;
        font-size: 0.84em;
    }
    .levels {
        display: flex;
        border-radius: 6px;
        overflow: hidden;
        gap: 1px;
        margin-inline-end: 2px;
    }
    .levels button {
        border-radius: 0;
    }
    .selection {
        flex: 1 1 23em;
        line-height: 1.6;
        white-space: normal;
        opacity: 0.85;
        font-variant-numeric: tabular-nums;
        margin-inline-start: 4px;
    }
    strong {
        background: var(--accent);
        color: #101926;
        border-radius: 4px;
        padding: 2px 8px;
    }
    button,
    input {
        font: inherit;
        color: inherit;
        background: var(--primary-lighter);
        border: none;
        border-radius: 6px;
        padding: 4px 9px;
        height: 35px;
    }
    button {
        cursor: pointer;
        min-width: 42px;
    }
    button:disabled {
        opacity: 0.65;
        cursor: default;
    }
    button:enabled:hover,
    button:focus-visible,
    input:focus-visible {
        box-shadow: inset 0 0 0 1px var(--accent);
    }
    button[aria-pressed="true"] {
        box-shadow: inset 0 0 0 2px var(--accent);
        background: color-mix(in srgb, var(--accent) 18%, var(--primary-lighter));
    }
    .join span {
        color: var(--accent);
    }
    form {
        display: flex;
        gap: 1px;
        margin-inline-start: 4px;
    }
    form button {
        min-width: 32px;
        border-start-start-radius: 0;
        border-end-start-radius: 0;
    }
    input {
        width: 8em;
        border-start-end-radius: 0;
        border-end-end-radius: 0;
        user-select: text;
    }
    input::placeholder {
        color: inherit;
        opacity: 0.7;
    }
</style>
