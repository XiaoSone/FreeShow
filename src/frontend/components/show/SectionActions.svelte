<script lang="ts">
    import { dictionary } from "../../stores"
    import { translateText } from "../../utils/language"
    import T from "../helpers/T.svelte"
    import { sectionContrast } from "./groupLayout"

    // Actions of the run that was clicked, anchored to its band. It is laid out
    // by the editor inside the band's own row, so it never reaches the lyrics.
    export let name: string
    export let pages: string
    export let ink: string
    export let joined = false
    export let canLink = false
    export let canJoin = false
    export let compact = false // the pane is too narrow for every action
    export let toggle: () => void
    export let link: () => void
    export let join: () => void
    export let clear: () => void
    export let close: () => void

    $: contrast = sectionContrast(ink)
    $: label = translateText("show.section_actions", $dictionary)
    $: joinHint = translateText("show.section_join_hint", $dictionary)
    $: closeHint = translateText("actions.close", $dictionary)
</script>

<div class="strip" data-section-actions class:compact style="--ink:{ink};--contrast:{contrast}" role="group" aria-label={label}>
    <button type="button" class="strip-close" title={closeHint} aria-label={closeHint} on:click={close}>×</button>
    <span class="name" title="{name} · {pages}">{name}</span>
    {#if canJoin}
        <button type="button" class="strip-join" aria-pressed={joined} title={joinHint} on:click={join}
            >{#if joined}<T id="show.section_unlink" />{:else}<T id="show.section_join" />{/if}</button
        >
    {/if}
    <button type="button" class="strip-clear" on:click={clear}><T id="show.section_clear" /></button>
    {#if !compact}
        <button type="button" class="strip-style" on:click={toggle}><T id="show.section_style" /></button>
        {#if canLink}
            <button type="button" class="strip-link" on:click={link}>↗ <T id="show.section_link_to" /></button>
        {/if}
    {/if}
</div>

<style>
    .strip {
        display: flex;
        align-items: center;
        gap: 2px;
        height: 100%;
        padding: 2px;
        border: 1px solid var(--ink);
        border-radius: 5px;
        background: var(--primary-darkest);
        box-shadow: 0 2px 8px rgb(0 0 0 / 45%);
        font-size: 11.5px;
        line-height: 1;
        white-space: nowrap;
        overflow: hidden;
    }
    .name {
        max-width: 9em;
        padding: 0 6px;
        border-radius: 3px;
        overflow: hidden;
        text-overflow: ellipsis;
        background: var(--ink);
        color: var(--contrast);
        font-weight: 600;
    }
    button {
        flex: 0 0 auto;
        height: 100%;
        padding: 0 6px;
        border: 0;
        border-radius: 3px;
        background: transparent;
        color: inherit;
        font: inherit;
        font-weight: 600;
        cursor: pointer;
    }
    button:hover,
    button:focus-visible {
        background: var(--hover);
        box-shadow: inset 0 0 0 1px var(--accent);
    }
    .strip-close {
        min-width: 18px;
        padding: 0 2px;
        font-size: 14px;
    }
    .strip-join[aria-pressed="true"] {
        color: var(--ink);
    }
    .compact .name {
        max-width: 6em;
    }
</style>
