<script lang="ts">
    import { onDestroy, tick } from "svelte"
    import type { SlideData } from "../../../types/Show"
    import { dictionary } from "../../stores"
    import { translateText } from "../../utils/language"
    import type { SongRoute } from "./routeNavigation"
    import type { RouteBadge } from "./routePlayback"
    import { nextEnabled } from "./pageRoutes"
    import { parseSection, sectionText } from "./groupLayout"
    import { routeSegments, routeDestination } from "./routeDisplay"

    export let route: SongRoute
    export let layout: SlideData[]
    export let position: number
    export let current: number
    export let match: RouteBadge | undefined = undefined
    export let loopLap = 0
    export let ending = false
    export let choose: (index: number) => void
    export let locked: boolean

    let folded = false
    let overview = false
    let strip: HTMLDivElement
    let width = 0
    let before = false
    let after = false
    let away = false
    $: t = (key: string, values: string[] = []) => translateText("show." + key, $dictionary, values)
    $: steps = routeSegments(
        layout,
        route.points.map((p) => p.page),
        route,
        $dictionary.groups,
        t("route_view_title")
    )
    $: active = steps.find((s) => s.start <= position && position <= s.end)
    $: incomplete = route.status === "loop" || route.status === "limit" || route.status === "broken"
    $: progress = position >= 0 && route.status === "manual" ? (loopLap ? t("route_round", [String(loopLap)]) : position + 1 + " / ∞") : position < 0 ? t("route_off_path") : position + 1 + " / " + route.points.length + (incomplete ? "…" : "")
    $: destination = routeDestination(route, position, layout, match, ending)
    $: nextIndex = destination.page !== undefined && route.points[position + 1]?.page === destination.page ? position + 1 : -1
    $: nextPart = nextIndex < 0 ? undefined : steps.find((s) => s.start <= nextIndex && nextIndex <= s.end)
    $: arrival = destination.page === undefined ? "" : parseSection(layout[destination.page]?.sectionLabel).label
    $: nextName = nextPart?.name || (destination.page === nextEnabled(layout, route.pages[route.pages.length - 1]) ? t("route_view_next_song") : arrival ? sectionText(arrival, $dictionary.groups) : "")
    // A refresh of the same layout must not undo manual browsing.
    $: pathKey = JSON.stringify(steps.map(({ first, last, name, event, final }) => [first, last, name, event, final]))
    $: if (!folded && strip && width && pathKey) follow(strip, position, overview)

    function measure(el: HTMLDivElement) {
        const observer = new ResizeObserver(() => {
            width = el.clientWidth
        })
        observer.observe(el)
        return { destroy: () => observer.disconnect() }
    }
    // A clipped "14" must never look like a clickable "4". Keep the layout
    // rectangle so scrolling and keyboard focus can reveal the entire button.
    let visibility: IntersectionObserver | undefined
    function keepWhole(el: HTMLElement) {
        visibility ??= new IntersectionObserver(
            (entries) => {
                for (const item of entries) item.target.toggleAttribute("data-clipped", item.intersectionRatio < 0.99)
            },
            { threshold: [0, 0.99, 1] }
        )
        visibility.observe(el)
        return { destroy: () => visibility?.unobserve(el) }
    }
    onDestroy(() => visibility?.disconnect())

    function edges() {
        if (!strip) return
        before = strip.scrollLeft > 1
        after = strip.scrollWidth - strip.clientWidth - strip.scrollLeft > 1
        const now = strip.querySelector<HTMLElement>('[aria-current="step"]')
        const view = strip.getBoundingClientRect()
        const box = now?.getBoundingClientRect()
        away = !!box && (box.left < view.left - 1 || box.right > view.right + 1 || box.top < view.top - 1 || box.bottom > view.bottom + 1)
    }
    // Scroll only the navigator. Scrolling a route must not pan the slide pane.
    async function follow(el: HTMLDivElement, index: number, all: boolean) {
        await tick()
        if (!el.isConnected || el !== strip) return
        const here = el.querySelector<HTMLElement>('[data-route-step="' + (index + 1) + '"]')
        if (!here) {
            edges()
            return
        }
        const view = el.getBoundingClientRect()
        const page = here.getBoundingClientRect()
        const part = here.closest(".part")!.getBoundingClientRect()
        const next = el.querySelector<HTMLElement>(".page.next")
        if (all) {
            const row = part.height <= view.height ? part : page
            if (row.top < view.top || row.bottom > view.bottom) el.scrollTop += row.top - view.top - (view.height - row.height) / 2
        } else {
            // Keep the whole current section and its next destination in view
            // when possible. Very long sections follow the actual page instead.
            const following = next?.closest(".part")?.getBoundingClientRect()
            let left = part.left,
                right = part.right
            if (following && following.right - left <= view.width - 10) right = following.right
            if (right - left > view.width - 10) {
                left = page.left
                right = page.right
            }
            if (left < view.left + 3 || right > view.right - 3) el.scrollLeft += left - view.left - (view.width - (right - left)) * 0.42
        }
        edges()
    }
    function scrollByPart(direction: number) {
        strip.scrollBy({ left: direction * Math.max(76, strip.clientWidth * 0.72) })
        edges()
    }
    function wheel(event: WheelEvent) {
        if (overview || event.ctrlKey || event.shiftKey || event.deltaX || !event.deltaY) return
        if (event.deltaY > 0 ? !after : !before) return
        event.preventDefault()
        strip.scrollBy({ left: event.deltaY * (event.deltaMode === 1 ? 16 : 1) })
    }
</script>

<div class="navigation" use:measure class:narrow={width > 0 && width <= 700} class:tiny={width > 0 && width <= 420} class:folded class:overview={!folded && overview} data-live-route={position + 1} data-route-length={route.points.length} data-route-view={folded ? "compact" : overview ? "overview" : "follow"}>
    <div class="row">
        <button type="button" class="summary" class:away={position < 0} title={t(folded ? "route_view_expand" : "route_view_compact") + " · " + t("route_nav_hint")} aria-expanded={!folded} on:click={() => (folded = !folded)}>
            <span class="head">
                <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true" class:closed={folded}><path d="M3 6l5 5 5-5" /></svg>
                <span>{t("route_nav")}</span>
                <b>{progress}</b>
            </span>
            <span class="readout" aria-live="polite" aria-atomic="true">
                <span class="place"
                    ><i class="play"></i><strong>{current + 1}</strong>{#if active?.name}<span>{active.name}</span>{/if}</span
                >
                {#if destination.page !== undefined || destination.action || destination.warning}
                    <svg viewBox="0 0 20 14" width="18" height="14" aria-hidden="true"><path d="M2 7H17M12 2l5 5-5 5" /></svg>
                    {#if destination.page !== undefined}
                        <span class="place upcoming" data-route-next-page={destination.page + 1}
                            ><strong>{destination.page + 1}</strong>{#if nextName && nextPart !== active}<span>{nextName}</span>{/if}</span
                        >
                    {:else if destination.action}<span>{t("route_end_" + destination.action)}</span>
                    {:else if destination.warning}<span class="warning">{t(destination.warning)}</span>{/if}
                {/if}
            </span>
        </button>
        {#if !folded}
            <div class="track">
                {#if !overview}
                    <button type="button" class="pan" data-route-pan="back" disabled={!before} title={t("route_view_browse_back")} aria-label={t("route_view_browse_back")} on:click={() => scrollByPart(-1)}>
                        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M10 3L5 8l5 5" /></svg>
                    </button>
                {/if}
                <div class="strip" bind:this={strip} on:scroll={edges} on:wheel|nonpassive={wheel}>
                    {#each steps as step}
                        {@const here = active === step}
                        {@const event = step.event}
                        {@const final = step.final}
                        <div class="part" class:here class:past={position > step.end} style:--ink={step.ink}>
                            <div class="caption">
                                {#if step.name}
                                    <button type="button" use:keepWhole class="label" disabled={locked} title={step.name + " · " + t("route_seek", [String(step.start + 1), String(step.first + 1)])} on:click={() => choose(step.start)}>
                                        {#if step.direction !== "normal"}
                                            <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d={step.direction === "back" ? "M6 3L2 7l4 4M2 7h8q4 0 4 4v2" : "M2 3v2q0 4 4 4h8M10 5l4 4-4 4"} /></svg>
                                        {/if}
                                        <span>{step.name}</span>
                                        {#if step.ordinal > 1 && !event && !(here && loopLap)}<small>· {step.ordinal}</small>{/if}
                                    </button>
                                {/if}
                                {#if event}
                                    <span use:keepWhole class="visit" data-live-visit-jump={event.visit} title={t("route_visit_n", [String(event.visit)])}>
                                        {t("route_view_short", [String(event.visit)])} → {event.clear ? t("route_end_clear") : event.to === null ? t("route_hold") : event.to + 1}
                                    </span>
                                {/if}
                                {#if final}<span use:keepWhole class="visit finish" data-live-finish={step.last + 1}>⚑ {t("route_end_" + final.action)}</span>{/if}
                            </div>
                            <div class="numbers">
                                {#each step.pages as page, j}
                                    {@const at = step.start + j}
                                    {@const hint = t("route_seek", [String(at + 1), String(page + 1)])}
                                    <button type="button" use:keepWhole class="page" class:now={position === at} class:next={nextIndex === at} data-route-step={at + 1} data-route-page={page + 1} aria-current={position === at ? "step" : undefined} title={hint} aria-label={hint} disabled={locked} on:click={() => choose(at)}>{page + 1}</button>
                                {/each}
                            </div>
                        </div>
                    {/each}
                    {#if route.status === "manual"}<span class="note">{ending ? t("route_armed") : "↻ " + t("route_until")}</span>{/if}
                    {#if incomplete}<span class="warning">{t("route_nav_" + route.status)}</span>{/if}
                </div>
                {#if !overview}
                    <button type="button" class="pan" data-route-pan="next" disabled={!after} title={t("route_view_browse_next")} aria-label={t("route_view_browse_next")} on:click={() => scrollByPart(1)}>
                        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M6 3l5 5-5 5" /></svg>
                    </button>
                {/if}
            </div>
            <div class="switches">
                {#if away}
                    <button type="button" data-route-recenter title={t("route_view_return")} aria-label={t("route_view_return")} on:click={() => follow(strip, position, overview)}>
                        <svg viewBox="0 0 20 20" width="17" height="17" aria-hidden="true"><circle cx="10" cy="10" r="6" /><circle cx="10" cy="10" r="1" /><path d="M10 1v4M10 15v4M1 10h4M15 10h4" /></svg>
                    </button>
                {/if}
                <button type="button" class="mode" data-route-overview aria-pressed={overview} on:click={() => (overview = !overview)}>
                    <svg viewBox="0 0 18 18" width="16" height="16" aria-hidden="true">
                        {#if overview}<path d="M1 9h4l3-6 3 12 3-6h3" />{:else}<path d="M2 2h5v5H2zM11 2h5v5h-5zM2 11h5v5H2zM11 11h5v5h-5z" />{/if}
                    </svg>
                    {t(overview ? "route_view_follow" : "route_view_overview")}
                </button>
            </div>
        {/if}
    </div>
</div>

<style>
    .navigation {
        min-width: 0;
        max-width: 100%;
        flex: none;
        font-size: 13px;
        font-variant-numeric: tabular-nums;
        margin: 2px 4px;
        background: color-mix(in srgb, var(--primary) 88%, var(--primary-darker));
        border-radius: 8px;
        --quiet: color-mix(in srgb, var(--text) 72%, var(--primary));
        --edge: color-mix(in srgb, var(--text) 12%, transparent);
        --highlight: var(--accent);
    }
    .row,
    .summary,
    .head,
    .place,
    .readout,
    .track,
    .strip,
    .caption,
    .label,
    .numbers,
    .switches,
    .mode {
        display: flex;
        align-items: center;
    }
    .strip :global([data-clipped]:not(:focus-visible)) {
        opacity: 0;
        pointer-events: none;
    }
    .row {
        padding: 5px;
        white-space: nowrap;
        gap: 5px;
    }
    button {
        font: inherit;
        color: inherit;
        background: none;
        padding: 0;
        border: 0;
        border-radius: 5px;
        cursor: pointer;
        line-height: 1.15;
        flex: none;
    }
    button:hover:not(:disabled) {
        background: var(--edge);
    }
    button:focus-visible {
        outline: 2px solid var(--text);
        outline-offset: -2px;
    }
    button:disabled {
        cursor: default;
    }
    svg {
        fill: none;
        stroke: currentColor;
        stroke-width: 1.7;
        stroke-linecap: round;
        stroke-linejoin: round;
        flex: none;
    }
    .summary {
        flex-direction: column;
        justify-content: center;
        align-items: stretch;
        gap: 6px;
        width: 200px;
        height: 52px;
        padding: 3px 9px;
        min-width: 0;
    }
    .head {
        gap: 5px;
        color: var(--quiet);
        font-size: 12px;
    }
    .head b {
        margin-left: auto;
        color: var(--text);
        font-size: 13px;
    }
    .head svg.closed {
        transform: rotate(-90deg);
    }
    .readout {
        gap: 7px;
        font-size: 13px;
    }
    .readout svg {
        color: var(--quiet);
    }
    .place {
        min-width: 0;
        gap: 5px;
    }
    .place span,
    .label span {
        overflow: hidden;
        text-overflow: ellipsis;
    }
    .place strong {
        font-size: 17px;
        font-weight: 700;
    }
    .place.upcoming {
        color: var(--accent);
    }
    .play {
        border: solid transparent;
        border-width: 5px 0 5px 7px;
        border-left-color: var(--accent);
    }
    .folded .summary {
        width: auto;
        max-width: 100%;
        flex-direction: row;
        align-items: center;
        height: 22px;
        gap: 16px;
    }
    .folded .head {
        gap: 8px;
    }
    .folded .place strong {
        font-size: 14px;
    }
    .folded .readout {
        min-width: 0;
    }
    .warning,
    .away b {
        color: #ffc565;
    }
    .track {
        min-width: 0;
        flex: 1;
        border-left: 1px solid var(--edge);
    }
    .pan {
        height: 50px;
        width: 21px;
        color: var(--quiet);
    }
    .pan:disabled {
        opacity: 0.25;
    }
    .strip {
        flex: 1;
        min-width: 0;
        overflow-x: auto;
        scrollbar-width: none;
        gap: 5px;
        overscroll-behavior: contain;
    }
    .strip::-webkit-scrollbar {
        display: none;
    }
    .part {
        flex: none;
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        background: color-mix(in srgb, var(--ink) 7%, var(--primary));
        padding: 2px 5px 4px;
        border-radius: 6px;
        position: relative;
        gap: 1px;
        min-height: 46px;
        justify-content: center;
    }
    .part.here {
        background: color-mix(in srgb, var(--ink) 15%, var(--primary));
        box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--ink) 46%, transparent);
    }
    .caption {
        gap: 5px;
        color: var(--ink);
        height: 22px;
        align-self: stretch;
        justify-content: space-between;
    }
    .caption:empty {
        display: none;
    }
    .label {
        flex: 0 1 auto;
        gap: 4px;
        height: 100%;
        font-size: 12px;
        font-weight: 600;
        min-width: 0;
        padding: 0 4px;
    }
    .label:before {
        display: block;
        content: "";
        height: 10px;
        width: 3px;
        border-radius: 4px;
        background: currentColor;
        flex: none;
    }
    .label span {
        max-width: 9em;
    }
    .label small {
        font-size: 12px;
        font-weight: 500;
    }
    .visit {
        font-size: 12px;
        font-weight: 500;
        color: var(--text);
        padding-right: 3px;
    }
    .finish {
        color: var(--ink);
    }
    .numbers {
        gap: 1px;
    }
    .page {
        min-width: 28px;
        height: 26px;
        padding: 0 4px;
        font-size: 14px;
        font-weight: 500;
    }
    .part.past:not(:hover):not(:focus-within) {
        background: color-mix(in srgb, var(--text) 4%, transparent);
        color: var(--quiet);
    }
    .past:not(:hover) .caption {
        opacity: 0.78;
    }
    .page.next {
        box-shadow: inset 0 0 0 1.5px var(--accent);
        color: var(--accent);
    }
    .page.now,
    .page.now:hover:not(:disabled) {
        font-weight: 750;
        color: #121827;
        background: var(--highlight);
    }
    .note,
    .warning {
        padding: 0 6px;
    }
    .switches {
        flex: none;
        flex-direction: column;
        justify-content: center;
        min-width: 48px;
    }
    .switches button {
        padding: 3px 6px;
        min-height: 24px;
        font-size: 12px;
        color: var(--quiet);
    }
    .switches .mode {
        flex-direction: column;
        gap: 4px;
    }
    .switches .mode[aria-pressed="true"] {
        color: var(--accent);
    }
    .switches button:hover {
        color: var(--text);
    }
    .overview .strip {
        flex-wrap: wrap;
        max-height: 119px;
        overflow-y: auto;
        scrollbar-width: thin;
        gap: 4px;
        padding-left: 8px;
    }
    .overview .part {
        flex-direction: row;
        flex-wrap: wrap;
        min-height: 0;
        align-items: center;
        gap: 4px;
        max-width: 100%;
        box-sizing: border-box;
        justify-content: flex-start;
        padding: 3px;
    }
    .overview .caption {
        height: 25px;
        max-width: 100%;
    }
    .overview .numbers {
        max-width: 100%;
        flex-wrap: wrap;
    }
    .overview .page {
        height: 25px;
        min-width: 25px;
        font-size: 13px;
    }
    .narrow .row {
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto;
        row-gap: 3px;
    }
    .narrow .summary,
    .narrow.folded .summary {
        width: auto;
        flex-direction: row;
        align-items: center;
        justify-content: flex-start;
        gap: 12px;
        padding: 0 4px;
        height: 25px;
    }
    .narrow .head {
        gap: 6px;
    }
    .narrow .readout {
        min-width: 0;
    }
    .narrow .place strong {
        font-size: 14px;
    }
    .narrow .track {
        grid-row: 2;
        grid-column: 1/-1;
        border: 0;
    }
    .narrow .switches,
    .narrow .switches .mode {
        flex-direction: row;
    }
    .narrow .switches {
        grid-column: 2;
        grid-row: 1;
    }
    .narrow.overview .strip {
        padding-left: 0;
    }
    .narrow.overview .part {
        align-items: flex-start;
    }
    .tiny .head span,
    .tiny .place span {
        display: none;
    }
    .tiny .readout {
        gap: 4px;
    }
    .tiny .summary {
        gap: 6px;
    }
    .tiny .pan {
        width: 16px;
    }
    .tiny .switches button {
        padding: 2px;
    }
    .tiny .switches .mode svg {
        display: none;
    }
</style>
