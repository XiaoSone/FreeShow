<script lang="ts">
    import type { SlideData } from "../../../types/Show"
    import { dictionary } from "../../stores"
    import { translateText } from "../../utils/language"
    import { sectionText, groupLayout } from "./groupLayout"
    import type { Route } from "./pageRoutes"
    import { routeSegments } from "./routeDisplay"
    import { traceRoutes, missedRoutes } from "./routePreview"

    export let layout: SlideData[]
    export let routes: Route[]
    export let origin: number
    export let open: boolean
    export let pending: boolean
    let all = false
    $: t = (key: string, values: string[] = []) => translateText("show." + key, $dictionary, values)
    $: scope = groupLayout(layout).find((group) => group.includes(origin)) ?? groupLayout(layout)[0] ?? []
    $: start = scope[0] ?? 0
    $: entire = all && open
    $: trace = traceRoutes(
        layout,
        routes,
        entire ? 0 : start,
        [1, 2, 3].map((n) => "custom:" + t("section_repeat_" + n)),
        entire
    )
    $: missed = missedRoutes(trace, routes, entire ? undefined : scope)
    $: issue = missed.length > 0 || trace.status === "loop" || trace.status === "broken" || trace.status === "limit"
    $: status = t("route_trace_" + trace.status, [String((trace.at ?? 0) + 1)])
    // The trace includes the first page outside the song or the loop
    // sentinel for diagnostics. Neither is a step on the live strip.
    $: steps = trace.status === "outside" || trace.status === "loop" || trace.status === "manual" ? trace.pages.slice(0, -1) : trace.pages
    $: runs = routeSegments(layout, steps, trace, $dictionary.groups, t("route_view_title"))
</script>

{#if open || issue}
    <div class="trace" class:issue data-route-trace={trace.status}>
        <div class="heading">
            {#if open}
                <button type="button" aria-pressed={!all} on:click={() => (all = false)}>{t("route_song")}</button>
                <button type="button" aria-pressed={all} on:click={() => (all = true)}>{t("route_full")}</button>
                <span>{t("route_trace_stats", [String(steps.length), String(trace.jumps)])}</span>
            {/if}
            <strong role="status">{issue ? "⚠" : "✓"} {pending ? t("route_draft") + " · " : ""}{status}{trace.status === "outside" ? " → #" + (trace.pages[trace.pages.length - 1] + 1) : ""}</strong>
        </div>
        {#if missed.length}
            <div class="missed" data-route-missed={missed.length} role="status">
                <b>{t("route_not_taken")}</b>
                {#each missed as r}
                    <span>#{r.from + 1} · {r.visit ? t("route_visit_n", [String(r.visit)]) : r.when ? sectionText(r.when, $dictionary.groups) : t("route_default")} → {r.exit === "clear" ? t("route_end_clear") : r.exit === "hold" ? t("route_hold") : r.to === null ? "?" : r.to + 1}</span>
                {/each}
            </div>
        {/if}
        {#if open}
            <div class="path" data-route-path>
                {#each runs as run, i}
                    <div class="segment" class:loop={trace.status === "loop" && i === runs.length - 1} style:--ink={run.ink}>
                        {#if run.direction !== "normal"}<b>{run.direction === "back" ? "↶" : "→"}</b>{/if}
                        {#if run.name}<strong title={run.name}>{run.name}</strong>{/if}
                        <span>{run.first + 1}{run.first === run.last ? "" : "–" + (run.last + 1)}</span>
                        {#if run.event}
                            <span class="visit" data-trace-visit={run.event.visit}>{t("route_visit_n", [String(run.event.visit)])} → {run.event.clear ? t("route_end_clear") : run.event.to === null ? t("route_hold") : run.event.to + 1}</span>
                        {/if}
                        {#if run.final}<span class="visit finish" data-trace-ending={run.last + 1}>⚑ {t("route_end_" + run.final.action)}</span>{/if}
                    </div>
                {/each}
            </div>
            <small>{t("route_trace_note")}</small>
        {/if}
    </div>
{/if}

<style>
    .trace {
        border-inline-start: 3px solid var(--accent);
        padding: 4px 9px;
        background: var(--primary);
        border-radius: 4px;
        font-variant-numeric: tabular-nums;
    }
    .missed {
        display: flex;
        gap: 4px 12px;
        flex-wrap: wrap;
        color: #ffc565;
        max-height: 4em;
        overflow: auto;
    }
    .path .visit {
        padding-inline-start: 6px;
        border-inline-start: 1px solid color-mix(in srgb, var(--ink) 45%, transparent);
        font-weight: 600;
        white-space: nowrap;
        color: var(--text);
    }
    .trace.issue {
        border-color: #ffc565;
        background: color-mix(in srgb, #ffc565 8%, var(--primary));
    }
    .heading,
    .path {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 5px 8px;
    }
    button {
        border: 0;
        color: inherit;
        font: inherit;
        line-height: 1.25;
        background: var(--primary-lighter);
        padding: 3px 7px;
        border-radius: 4px;
    }
    button {
        cursor: pointer;
    }
    button[aria-pressed="true"] {
        box-shadow: inset 0 0 0 1px var(--accent);
    }
    .path {
        margin: 7px 0;
        max-height: 8em;
        overflow: auto;
        gap: 5px;
    }
    .segment {
        display: flex;
        flex-wrap: wrap;
        gap: 4px 6px;
        align-items: center;
        max-width: 100%;
        border-radius: 5px;
        box-sizing: border-box;
        border-inline-start: 3px solid var(--ink);
        padding: 5px 8px;
        background: color-mix(in srgb, var(--ink) 9%, var(--primary));
    }
    .segment b,
    .segment strong,
    .path .finish {
        color: var(--ink);
    }
    .segment strong {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        max-width: 13em;
    }
    .segment b {
        font-size: 16px;
        line-height: 1;
    }
    .segment.loop {
        box-shadow: inset 0 0 0 1px #ffc565;
    }
    small {
        opacity: 0.78;
    }
</style>
