<script lang="ts">
    import { dictionary } from "../../stores"
    import { translateText } from "../../utils/language"
    import T from "../helpers/T.svelte"
    import { sectionPresets } from "./groupLayout"
    import SectionMark from "./SectionMark.svelte"

    export let indexes: number[]
    export let apply: (label?: string) => void
    let custom = ""
    $: disabled = !indexes.length
    $: hint = translateText("show.section_custom", $dictionary)
</script>

<div class="section-toolbar">
    <span class="selection">
        {#if disabled}
            <T id="show.section_select" />
        {:else}
            {indexes[0] + 1}{indexes.length > 1 ? " – " + (indexes[indexes.length - 1] + 1) : ""}
        {/if}
    </span>
    {#each sectionPresets as label}
        <button type="button" {disabled} data-section={label} on:click={() => apply(label)}>
            <SectionMark {label} sample />
        </button>
    {/each}
    <form on:submit|preventDefault={() => !disabled && custom.trim() && apply("custom:" + custom.trim())}>
        <input bind:value={custom} aria-label={hint} placeholder={hint} maxlength="24" />
        <button type="submit" disabled={disabled || !custom.trim()} aria-label={hint}>✓</button>
    </form>
    <button type="button" {disabled} data-section="clear" on:click={() => apply()}><T id="show.section_clear" /></button>
</div>

<style>
    .section-toolbar {
        display: flex;
        align-items: center;
        gap: 5px;
        padding: 5px 10px;
        background: var(--primary-darkest);
        flex: 0 0 auto;
        overflow-x: auto;
        white-space: nowrap;
        font-size: 0.84em;
    }
    .selection {
        font-variant-numeric: tabular-nums;
        margin-inline-end: 4px;
    }
    button,
    input {
        font: inherit;
        color: inherit;
        background: var(--primary-lighter);
        border: none;
        border-radius: 5px;
        padding: 4px 9px;
        height: 35px;
    }
    button {
        cursor: pointer;
        min-width: 42px;
    }
    button:disabled {
        opacity: 0.55;
        cursor: default;
    }
    button:enabled:hover {
        background: var(--focus);
        box-shadow: inset 0 0 0 1px currentColor;
    }
    form {
        display: flex;
        gap: 2px;
    }
    input {
        width: 8em;
        user-select: text;
    }
    input::placeholder {
        color: inherit;
        opacity: 0.7;
    }
</style>
