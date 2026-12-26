<script lang="ts">
    import { createEventDispatcher } from "svelte"
    import { dictionary } from "../../stores"
    import { translateText } from "../../utils/language"
    import type { BoundaryEdge } from "./sectionEditor"

    // A grip on the first or last page of the selected run. It owns the pointer
    // from press to release, so the drag survives leaving the tile or the row.
    export let edge: BoundaryEdge
    export let ink: string
    export let lead = 0 // the indent of the band it sits on
    export let name = ""
    export let inner = false // the band sits under the thumbnails, so the handle does too

    const dispatch = createEventDispatcher()
    let captured: number | null = null

    $: hint = translateText(edge === "start" ? "show.section_boundary_start_hint" : "show.section_boundary_end_hint", $dictionary) + (name ? " · " + name : "")

    function down(event: PointerEvent) {
        if (event.button !== 0 || captured !== null) return
        captured = event.pointerId
        ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
        dispatch("start")
    }

    function move(event: PointerEvent) {
        if (event.pointerId !== captured) return
        dispatch("move", { x: event.clientX, y: event.clientY })
    }

    // Also fires without a pointerup when the capture is lost: nothing is applied then.
    function up(event: PointerEvent) {
        if (event.pointerId !== captured) return
        captured = null
        dispatch("end", { commit: event.type === "pointerup" })
    }
</script>

<span class="handle" class:inner data-boundary={edge} style="--ink:{ink};--lead:{lead}px" title={hint} aria-hidden="true" on:pointerdown={down} on:pointermove={move} on:pointerup={up} on:pointercancel={up} on:lostpointercapture={up}></span>

<style>
    .handle {
        position: absolute;
        z-index: 9;
        bottom: 0;
        width: 10px;
        height: var(--band-height);
        border-radius: 3px;
        cursor: ew-resize;
        touch-action: none;
        background: color-mix(in srgb, var(--ink) 55%, var(--text));
        box-shadow:
            0 0 0 1px var(--primary-darkest),
            inset 0 0 0 1px rgb(255 255 255 / 40%);
    }
    .handle[data-boundary="start"] {
        left: calc(var(--lead) - 3px);
    }
    .handle[data-boundary="end"] {
        right: -3px;
    }
    .handle.inner {
        top: 0;
        bottom: auto;
    }
    .handle:hover {
        background: var(--text);
        box-shadow: 0 0 0 1px var(--ink);
    }
</style>
