<script lang="ts">
    import { createEventDispatcher } from "svelte"
    import { tick } from "svelte"
    import { dictionary } from "../../stores"
    import type { SlideData } from "../../../types/Show"
    import type { Route } from "./pageRoutes"
    import { pageLinkGlyphs, pageLinkHeight, pageLinkInk, pageLinkKeeps, pageLinkStage, pageLinkView, type PageLinkParts, type PageLinkStage } from "./pageLinkView"

    // A badge of one manual continuation from one page to another, whatever their labels:
    // on the page it leaves from, where a click jumps, or on the page it lands on. Indexes
    // are absolute and zero based, into the whole layout. A badge tells the branches of one
    // page apart by the pass a rule is conditional on and the tags chosen to be shown.
    export let kind: "source" | "target"
    export let route: Route
    export let layoutSlides: SlideData[]
    export let tagsOf: (slide: SlideData) => { level: number; label: string }[] // the raw tags of a page, outermost first
    export let editing = false // while labeling or picking: the badge only tells, it never jumps
    export let preview = "" // the text of the page the rule lands on, for the tooltip
    export let songName = "" // its song, where that is another one
    export let live = false // the page the badge sits on is the live page
    export let recommended = false // the player takes this rule from the live page now
    export let lap = 0 // the pass a repeat is on, counted from one, where the player knows

    const dispatch = createEventDispatcher<{ jump: MouseEvent }>()

    // The view is read through the dictionary, so a relabel and a change of language both arrive here.
    $: view = pageLinkView(kind, route, layoutSlides, tagsOf, $dictionary, { songName, preview, lap })

    // A badge is shown at the widest stage that fits the room it has. Everything is laid out
    // once at its whole width, measured before the browser paints, and what does not fit is
    // left out: nothing flickers, and nothing is cut that could be left out instead.
    let stage: PageLinkStage = 0
    let counting = false // lays every part out at its whole width once, to measure it
    let core = 0 // the least a badge keeps, whole: the jump and the page, or the icon of a landing mark
    let hiddenNow = false // a landing mark that would cut into the jump beside it
    let settled = -1 // the width the last fit laid out
    let root: HTMLElement
    let probe: HTMLElement
    let on = "#101926" // the ink that reads on the accent, which a theme may make light or dark

    function watch(node: HTMLElement) {
        let queued = 0
        // Nothing is laid out inside the round of the observer, where a badge that changed its
        // own size would be reported as a loop: the fit waits for a task of its own.
        const ask = () => {
            if (queued) return
            queued = window.setTimeout(() => {
                queued = 0
                fit()
            })
        }
        const resize = new ResizeObserver((entries) => {
            // Its own last change is not chased: the width a fit laid out is known.
            if (entries.every((entry) => entry.target === node) && Math.abs(node.getBoundingClientRect().width - settled) < 0.5) return
            ask()
        })
        // The badge is watched with its line: the line for the room it gives, the badge itself
        // for a neighbour that takes some of it away, and that neighbour for giving it back.
        resize.observe(node)
        const lane = node.parentElement
        const beside = new Set<Element>()
        const watchBeside = () => {
            if (!lane) return
            for (const child of Array.from(lane.children)) {
                if (child !== node && !beside.has(child)) {
                    beside.add(child)
                    resize.observe(child)
                }
            }
            for (const child of beside) {
                if (child.parentElement !== lane) {
                    beside.delete(child)
                    resize.unobserve(child)
                }
            }
        }
        // A neighbour that arrives or leaves takes or leaves room behind it.
        const arrivals = new MutationObserver(() => {
            watchBeside()
            ask()
        })
        if (lane) {
            resize.observe(lane)
            watchBeside()
            arrivals.observe(lane, { childList: true })
        }
        // Text set in a font that arrives late is wider than what was measured, and a badge
        // that fills its lane does not change width with it.
        const fonts = () => fit()
        document.fonts.addEventListener("loadingdone", fonts)
        // A theme is set as variables on the root element, which nothing here reacts to.
        const theme = new MutationObserver(() => fit())
        theme.observe(document.documentElement, { attributes: true, attributeFilter: ["style"] })
        return {
            destroy: () => {
                window.clearTimeout(queued)
                resize.disconnect()
                arrivals.disconnect()
                document.fonts.removeEventListener("loadingdone", fonts)
                theme.disconnect()
            }
        }
    }

    // What the lane leaves once everything beside a badge takes what it keeps.
    function roomBeside(box: HTMLElement) {
        const lane = box.parentElement
        if (!lane) return Infinity
        const children = Array.from(lane.children)
        // A badge beside it is counted at what it never gives up: its jump and its page.
        const taken = children.reduce((sum, child) => {
            if (child === box) return sum
            const kept = (child as HTMLElement).style.getPropertyValue("--core")
            return sum + (kept ? parseFloat(kept) || 0 : (child as HTMLElement).getBoundingClientRect().width)
        }, 0)
        return lane.clientWidth - taken - (parseFloat(getComputedStyle(lane).columnGap) || 0) * (children.length - 1)
    }

    async function fit() {
        const box = root
        if (!box || !probe) return
        counting = true
        await tick()
        counting = false
        const style = getComputedStyle(box)
        on = pageLinkInk(getComputedStyle(probe).color)
        const gap = parseFloat(style.columnGap) || 0
        const border = parseFloat(style.borderLeftWidth) + parseFloat(style.borderRightWidth)
        const pad = (name: string) => parseFloat(style.getPropertyValue(name)) || 0
        const width = (part: string) => box.querySelector<HTMLElement>(`[data-part="${part}"]`)?.getBoundingClientRect().width ?? 0
        const parts: PageLinkParts = { when: width("when"), tags: width("tags"), loopArrow: width("loopArrow"), loop: width("loop"), tally: width("tally"), arrow: width("arrow"), page: width("page"), warn: width("warn"), dot: width("dot"), outer: width("outer"), inner: width("inner") }
        const fits = (size: number, room: number) => size <= room + 0.5
        const size = (...shown: (keyof PageLinkParts)[]) => {
            const sizes = shown.map((part) => parts[part] ?? 0).filter((part) => part > 0)
            return sizes.reduce((sum, part) => sum + part, 0) + gap * (sizes.length - 1)
        }
        // Everything is laid out with its full air, so the box is as wide as its lane allows.
        // Where it is narrower than its text, the box is the room; where it is not, everything fits.
        const air = 2 * pad("--pad")
        const whole = box.clientWidth + border
        const room = whole < border + air + size("when", "tags", "loopArrow", "loop", "tally", "arrow", "page", "warn", "dot", "outer", "inner") - 0.5 ? whole - border - air : Infinity
        // A repeat that still goes round: a click on the badge goes back to its start now, and that
        // is the one thing it never gives up for the page it only leaves to after the last pass.
        const round = !!view.loop && !view.final
        // The jump: the loop of a repeat with its count, the way it goes and the page it lands on.
        const heading = round ? size("loopArrow", "loop") : size("loopArrow", "loop", "tally", "arrow", "page", "warn")
        const least = parseFloat(style.fontSize) * 1.8
        if (view.button || view.broken) {
            core = border + 2 * pad(view.broken ? "--pad" : "--core-pad") + heading
            if (view.broken) stage = 0
            else {
                stage = pageLinkStage("source", parts, gap, room, least, round)
                // The stages without names sit closer to the edge: they are judged again by the room that gives.
                if (stage > 2) stage = pageLinkStage("source", parts, gap, whole - border - 2 * pad("--core-pad"), least, round)
            }
        }
        // A landing mark gives up the tags its rule arrives by, then its condition, then its icon,
        // and stays as the number of the page it comes from. It goes only where even that would
        // cut into the jump beside it.
        else {
            core = border + size("arrow", "page") + 2 * pad("--icon-pad")
            hiddenNow = !fits(core, roomBeside(box))
            stage = pageLinkStage("target", parts, gap, room, least)
        }
        await tick()
        settled = box.getBoundingClientRect().width
    }
    // Runs once the badge is in the document, and again on every change of what it shows.
    $: if (root && view) fit()
    // A repeat that still goes round: the page a click goes to now is its start, not the page it leaves to.
    $: round = !!view.loop && !view.final
    // A part is laid out while all are measured, and otherwise as the stage the badge is shown at keeps it.
    $: shown = (part: keyof PageLinkParts) => counting || pageLinkKeeps(kind, stage, round).includes(part)

    // The event is handed over as it is: what jumps reads the modifier keys itself.
    function jump(event: MouseEvent) {
        if (!view.button || editing || event.button !== 0) return
        dispatch("jump", event)
    }
</script>

<!-- The full text is the accessible name: a narrow badge may show the jump and the page only. -->
<svelte:element
    this={view.button ? "button" : "span"}
    type={view.button ? "button" : undefined}
    class="page-link"
    class:jump={view.button}
    class:live
    class:recommended
    class:landing={kind === "target"}
    class:back={view.back}
    class:broken={view.broken}
    data-page-link={kind}
    data-route-id={route.id}
    data-when={route.when ?? undefined}
    data-from={view.from}
    data-to={view.to}
    data-route-start={view.start}
    data-next={view.next === null ? undefined : String(view.next + 1)}
    data-stage={stage}
    data-counting={counting ? "true" : undefined}
    hidden={!counting && hiddenNow ? true : undefined}
    disabled={view.button && editing ? true : undefined}
    title={view.title}
    aria-label={view.title}
    style="--on:{on};--height:{pageLinkHeight}px;--core:{core}px"
    bind:this={root}
    use:watch
    on:click={view.button ? jump : undefined}
>
    <!-- The condition of a rule, and the other tags chosen to be shown of the page it leaves from. -->
    {#if view.when}<span class="when" data-part="when" hidden={!shown("when")}>{view.when}</span>{/if}
    {#if view.tags}<span class="tags" data-part="tags" hidden={!shown("tags")}>{view.tags}</span>{/if}
    {#if view.loop}
        <span class="arrow" data-part="loopArrow" hidden={!shown("loopArrow")}>{pageLinkGlyphs.loop}</span>
        <span class="number" data-part="loop" hidden={!shown("loop")}>{view.loop}</span>
    {/if}
    {#if view.tally}<span class="tally" data-part="tally" hidden={!shown("tally")}>{view.tally}</span>{/if}
    <span class="arrow" data-part="arrow" hidden={!shown("arrow")}>{view.arrow}</span>
    {#if view.broken}
        <span class="warn" data-part="warn">!</span>
    {:else}
        <!-- While a repeat goes round and the lane is at its narrowest, the loop and its start are the badge. -->
        <span class="number" data-part="page" hidden={!shown("page")}>{view.number}</span>
        <!-- A landing mark stays compact: what it lands on is the page it sits on. -->
        {#if kind === "source" && (view.outer || view.inner)}
            <span class="dot" data-part="dot" hidden={!shown("dot")}>·</span>
            {#if view.outer}<span class="outer" data-part="outer" hidden={!shown("outer")}>{view.outer}{view.inner ? " / " : ""}</span>{/if}
            {#if view.inner}<span class="inner" data-part="inner" hidden={!shown("inner")}>{view.inner}</span>{/if}
        {/if}
    {/if}
    <i class="probe" aria-hidden="true" bind:this={probe}></i>
</svelte:element>

<style>
    .page-link {
        --surface: var(--primary-darkest);
        --edge: color-mix(in srgb, var(--text) 40%, transparent);
        --back: color-mix(in srgb, var(--surface) 84%, transparent);
        --tint: var(--accent);
        /* The air around the text: less where a badge shows its jump and its page alone. The fit reads both. */
        --pad: 7px;
        --core-pad: 4px;
        position: relative;
        display: inline-flex;
        align-items: center;
        gap: 4px;
        box-sizing: border-box;
        /* As wide as its text, never wider than its lane, and never so wide that it
           squeezes the title of the header it may sit in. */
        width: max-content;
        max-width: min(100%, 16em);
        height: var(--height);
        max-height: var(--height);
        margin: 0;
        padding: 0 var(--pad);
        border: 0;
        border-radius: 11px;
        background: var(--back);
        color: var(--text);
        box-shadow: 0 0 0 1px var(--edge);
        font-family: inherit;
        font-size: 12px;
        font-weight: 600;
        font-variant-numeric: tabular-nums;
        line-height: 1;
        white-space: nowrap;
        overflow: hidden;
        vertical-align: middle;
        -webkit-tap-highlight-color: transparent;
    }
    .page-link[hidden] {
        display: none;
    }
    /* What gives way when a lane is too narrow, in this order: the tags a rule arrives by and
       the condition of a landing mark, then the names of a jump, then the other tags of its
       page, then the text around them. What is never given up is the jump and the page of a
       badge, whole: a landing mark keeps no more than its number, so the jump beside it is
       never the one that is cut. */
    .page-link[data-page-link] {
        flex-shrink: 1;
        min-width: min(var(--core, 0px), 100%);
    }
    .page-link[data-page-link].landing {
        flex-shrink: 1000;
    }
    .page-link > span {
        flex: 0 0 auto;
        min-width: 0;
    }
    .page-link > span[hidden] {
        display: none;
    }
    /* While the parts are measured, each keeps the width of its whole text. */
    .page-link[data-counting] > span {
        flex: 0 0 auto;
    }
    .page-link > .arrow {
        color: var(--tint);
        font-weight: 700;
    }
    /* The names of the page it lands on are cut with an ellipsis while a piece of them still
       fits. The dot goes after them. */
    .page-link > .inner {
        flex: 0 1 auto;
        overflow: hidden;
        text-overflow: ellipsis;
    }
    .page-link > .dot {
        flex: 0 0.01 auto;
        overflow: hidden;
        opacity: 0.65;
    }
    /* The condition and the tags of the page a rule leaves from read quieter than the jump. */
    .page-link > .when,
    .page-link > .tags {
        overflow: hidden;
        text-overflow: ellipsis;
    }
    .page-link > .tags {
        flex: 0 1 auto;
        opacity: 0.8;
    }
    .page-link.landing > .tags {
        flex: 0 1 auto;
    }
    /* Reads the accent of the theme as a color, to know which ink goes on it. */
    .page-link > .probe {
        position: absolute;
        width: 0;
        height: 0;
        color: var(--tint);
    }

    /* A page that continues elsewhere: a quiet badge that turns into the button it is. */
    .page-link.jump {
        transition:
            background-color 0.12s ease,
            color 0.12s ease,
            box-shadow 0.12s ease;
    }
    /* The jump and the page alone sit closer to the edge: they fit where the names did not. */
    .page-link.jump[data-stage="3"],
    .page-link.jump[data-stage="4"],
    .page-link.jump[data-stage="5"] {
        padding: 0 var(--core-pad);
    }
    .page-link.jump:enabled {
        cursor: pointer;
    }
    .page-link.jump:enabled:hover,
    .page-link.jump:enabled:focus-visible {
        background: var(--tint);
        color: var(--on);
        box-shadow:
            inset 0 0 0 2px var(--on),
            0 0 0 1px var(--surface);
    }
    .page-link.jump:enabled:hover > .arrow,
    .page-link.jump:enabled:focus-visible > .arrow {
        color: inherit;
    }
    /* The ring sits inside: the badge stays 22px in its lane, focused or not. */
    .page-link.jump:focus-visible {
        outline: none;
    }
    .page-link.jump:disabled {
        cursor: default;
        opacity: 0.7;
    }

    /* The live page: a jump there is the one to look at, and the one the player takes now
       is the one thing to press. */
    .page-link.live {
        border-color: var(--tint);
        box-shadow:
            0 0 0 1px var(--tint),
            0 0 0 2px var(--edge);
    }
    .page-link.live.recommended {
        background: var(--tint);
        color: var(--on);
        font-weight: 700;
        box-shadow:
            0 0 0 1px var(--surface),
            0 0 4px color-mix(in srgb, var(--tint) 45%, transparent);
    }
    .page-link.live.recommended > .arrow {
        color: inherit;
    }
    .page-link.live.recommended:enabled:active {
        filter: brightness(1.08);
    }
    .page-link.live.recommended > .tags {
        opacity: 0.9;
    }

    /* Where a rule lands: a small tag that names the page it comes from, and not a button.
       Alone in a narrow lane it is a number: the fit reads the air it keeps then. */
    .page-link.landing {
        --pad: 4px;
        --icon-pad: 2px;
        border-radius: 6px;
        cursor: default;
    }
    .page-link.landing[data-stage="3"] {
        padding: 0 var(--icon-pad);
    }
    .page-link > .tally {
        padding: 0 4px;
        border-radius: 7px;
        background: var(--tint);
        color: var(--on);
        font-size: 10px;
        line-height: 14px;
    }
    .page-link.live.recommended > .tally {
        background: var(--on);
        color: var(--tint);
    }

    /* A rule whose page is gone is the one thing here that must not be overlooked. */
    .page-link.broken {
        border-radius: 6px;
        background: repeating-linear-gradient(135deg, #ff7968 0 6px, #ff9a6c 6px 12px);
        color: #101926;
        font-weight: 700;
        box-shadow: 0 0 0 1px #101926;
        cursor: help;
    }
    .page-link.broken > .arrow {
        color: inherit;
    }
    .page-link > .warn {
        min-width: 13px;
        padding: 0 3px;
        border-radius: 7px;
        background: #101926;
        color: #ff7968;
        font-size: 10px;
        line-height: 14px;
        text-align: center;
    }

    /* While the parts are measured, the badge has its full air, whatever stage it is shown
       at: every stage is judged by the same measure. It comes last, after the stages that
       take some of that air away. */
    .page-link[data-page-link][data-counting] {
        padding: 0 var(--pad);
    }

    @media (prefers-reduced-motion: reduce) {
        .page-link.jump {
            transition: none;
        }
    }
</style>
