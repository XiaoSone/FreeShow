<script lang="ts">
    import { dictionary, slidesOptions } from "../../stores"
    import { translateText } from "../../utils/language"

    export let height: number
    export let overviewHeight: number
    export let preview: number | undefined = undefined

    let drag: { id: number; y: number; initial: number } | null = null
    // The last step a key made, until the title grid is seen at that size. Keys that
    // come faster than the screen follows still step one at a time.
    let stepped: number | null = null
    const clamp = (value: number) => Math.max(12, Math.min(74, Math.round(value)))
    $: percent = height ? Math.round((100 * overviewHeight) / height) : 48
    $: hint = translateText("show.group_resize", $dictionary)
    $: if (stepped !== null && Math.abs(percent - stepped) <= 1) stepped = null

    function start(event: PointerEvent) {
        if (event.button !== 0 || !event.isPrimary || drag || !height) return
        const handle = event.currentTarget as HTMLElement
        // No mousedown follows, so nothing that moves under the pointer once the panes
        // shift can start a native drag of its own. Click and double click still come.
        event.preventDefault()
        // The focus mousedown would have given stays, without scrolling.
        handle.focus({ preventScroll: true })
        handle.setPointerCapture(event.pointerId)
        stepped = null
        drag = { id: event.pointerId, y: event.clientY, initial: overviewHeight }
    }

    function move(event: PointerEvent) {
        if (drag?.id !== event.pointerId || !height) return
        preview = clamp(((drag.initial + event.clientY - drag.y) * 100) / height)
    }

    function commit(value?: number) {
        $slidesOptions = { ...$slidesOptions, groupSplit: value }
    }

    function finish(event: PointerEvent) {
        if (drag?.id !== event.pointerId) return
        if (event.type === "pointerup" && preview !== undefined) commit(preview)
        preview = undefined
        drag = null
    }

    // The keys of the divider stay here: nothing below it, and no output, sees them.
    function keydown(event: KeyboardEvent) {
        if (!["ArrowUp", "ArrowDown", "Enter"].includes(event.key)) return
        event.preventDefault()
        event.stopPropagation()
        if (event.key === "Enter") {
            stepped = null
            return commit()
        }
        stepped = clamp((stepped ?? percent) + (event.key === "ArrowDown" ? 5 : -5))
        commit(stepped)
    }
</script>

<div class="divider" class:dragging={!!drag} role="separator" aria-orientation="horizontal" aria-label={hint} aria-valuemin={12} aria-valuemax={74} aria-valuenow={percent} tabindex="0" title={hint} on:pointerdown={start} on:pointermove={move} on:pointerup={finish} on:lostpointercapture={finish} on:dblclick={() => commit()} on:keydown={keydown}></div>

<style>
    .divider {
        display: grid;
        place-items: center;
        min-width: 44px;
        flex: 1;
        align-self: stretch;
        cursor: row-resize;
        touch-action: none;
    }
    .divider::after {
        content: "";
        width: min(76px, 84%);
        height: 3px;
        border-block: 2px solid currentColor;
        opacity: 0.45;
    }
    .divider:hover::after,
    .divider.dragging::after {
        color: var(--secondary);
        opacity: 1;
    }
</style>
