<script lang="ts">
    import { get } from "svelte/store"
    import { onDestroy, onMount } from "svelte"
    import type { Item, Show, SlideData } from "../../../types/Show"
    import type { Dictionary } from "../../../types/Settings"
    import { activePage, activePopup, activeShow, contextActive, dictionary, guideActive, outLocked, outputs, quickSearchActive, showsCache, topContextActive } from "../../stores"
    import { translateText } from "../../utils/language"
    import { followRoutes } from "../../utils/shortcuts"
    import { isTypingTarget } from "../../utils/shortcutsHelper"
    import { getSlideText } from "../edit/scripts/textStyle"
    import { getActiveOutputs, resolveOutputIds } from "../helpers/output"
    import { getFewestOutputLines, getItemWithMostLines } from "../helpers/showActions"
    import { groupLayout, sectionText } from "./groupLayout"
    import { linkStand } from "./pageLinkEditor"
    import { clearAll } from "../output/clear"
    import { endingPage, staysHere, endsRoute, exitPage, type ExitMode, routeTags, type Route } from "./pageRoutes"
    import { arrival, passOptions, type Visits, type RoutePoint } from "./routePreview"
    import LiveRoute from "./LiveRoute.svelte"
    import { locate, navigationKey, previousPoint, selectPoint, songRoute } from "./routeNavigation"
    import { finaleRule, playingRoutes, playbackAt, matchingRoute, repeatKey, emptyRouteState, enterPass, enteredSong, firstPass, followKey, liveRoute, passOf, pruneState, refusalOf, resetSong, routeBadges, seatedLaps, slideEnded, slideReached, songAt, songPages, sourceNames, takeRoute, tagNames, whole, type Refusal, type RouteBadge, type RouteState } from "./routePlayback"

    // The route player of the grouped show, mounted once by GroupSlides. It says where the live page
    // continues to, takes a route by a click on it, and, while routes are followed, by the next key at
    // the very end of a slide. What it holds is kept for the session: the pass each song is in and the
    // lap each repeat is in (routePlayback.ts). It is hidden and inert while pages are labelled or
    // routes are picked, and stays mounted, so nothing of that is lost.

    export let showId: string
    export let activeLayout: string | undefined
    export let layoutSlides: SlideData[]
    export let routes: Route[]
    export let liveIndex: number
    export let editing = false // while labelling or picking: hidden, and nothing jumps
    export let slideClick: (event: MouseEvent, index: number) => void
    // For the lanes of GroupSlides: the whole route the next key takes from the live page, and the lap
    // each repeat of the live song is in. A route whose page is gone is none to take, so it is not recommended.
    export let recommended: Route | null = null
    export let laps: Record<string, number> = {}

    type Layout = SlideData[]
    type Shown = Show | undefined
    type Labels = Record<string, string> | undefined
    type Stand = ReturnType<typeof linkStand>

    let seen = ""
    let visits: Visits = {}
    let lastPage = -1
    let expanded = false
    let stopped = false
    let menu = false
    let action: ExitMode = "linear"
    let manualTarget: number | null = null
    let queued: string | null = null
    const endings: ExitMode[] = ["linear", "finish", "song", "hold", "clear"]
    $: t = (key: string) => word($dictionary, key, key)
    $: target = exitPage(layoutSlides, liveIndex, action, manualTarget)
    $: linear = !!held.linear?.includes(liveIndex)
    $: loop = held.finale ? undefined : own.find((r) => r.continuous && whole(r) && r.repeat?.start != null && liveIndex >= r.repeat.start && liveIndex <= r.from && matchingRoute(own, r.from, pass, liveIndex === r.from ? visit : arrival(liveVisits, r.from, own)[r.from] || 1, held) === r)
    $: if (queued && (!following || !loop || editing || stopped || repeatKey(loop) !== queued)) queued = null
    $: if (editing || !following || liveIndex < 0) menu = false
    function toggleMenu() {
        action = "linear"
        manualTarget = null
        menu = !menu
    }
    function stopHere(clear: boolean) {
        queued = null
        menu = false
        notice = null
        stopped = true
        if (clear) clearAll(true)
    }
    function endNow() {
        if (!menu || !following || !visible() || liveIndex < 0 || get(outLocked) || watching || suspended()) return
        if (navigationKey(stand().layout) !== version) return void refuse("stale")
        if (staysHere(action)) return stopHere(action === "clear")
        if (target === null || target === liveIndex) return
        queued = null
        navigate({ page: target, state: playbackAt(held, target, action === "finish" ? songPages(groups, target) : pages), visits: arrival(visits, target, routes) })
    }
    let following = false // routes are followed by the next key: off until the operator turns it on
    let state: RouteState = emptyRouteState()
    let root: HTMLElement
    // A jump being made. The outputs tell when the page is reached; until then nothing is counted.
    let watching: (() => void) | null = null
    let after: (() => void) | null = null
    let history: RoutePoint[] = []
    let lastVersion = ""
    let reached = false
    let settling: number | undefined
    let heldUntil = 0 // a press of the next key right after a jump is swallowed, whatever it would do
    const HELD = 300
    // A jump that was refused, and why. It is said until the live page leaves, so that no key dies in silence.
    let notice: Refusal | null = null
    let noticeAt = -1

    interface Words {
        follow: string
        reset: string
        pass: string
        default: string
        lap: string
        exit: string
        earlyExit: string
        next: string
        goto: string
        missing: string
        refusedMissing: string
        refusedStale: string
        refusedDisabled: string
        repeats: string[] // the tags the palette writes for the repeat labels, the first pass first
    }

    const repeatWords: [string, string][] = [
        ["section_repeat_1", "1st time"],
        ["section_repeat_2", "2nd time"],
        ["section_repeat_3", "3rd time"]
    ]
    // A word of the dictionary, and an English one where it has none yet.
    function word(dict: Dictionary, key: string, fallback: string) {
        const full = "show." + key
        const wording = translateText(full, dict, [])
        return wording === full ? fallback : wording
    }
    $: words = {
        follow: word($dictionary, "route_follow", "Follow routes"),
        reset: word($dictionary, "route_reset", "Reset"),
        pass: word($dictionary, "route_pass", "Current pass"),
        default: word($dictionary, "route_default", "Default (every pass)"),
        lap: word($dictionary, "route_lap", "Repeat"),
        exit: word($dictionary, "route_exit", "Exit to"),
        earlyExit: word($dictionary, "route_early_exit", "Exit now"),
        next: word($dictionary, "section_next", "Next"),
        goto: word($dictionary, "section_goto", "Continue to"),
        missing: word($dictionary, "page_link_missing", "Target missing"),
        refusedMissing: word($dictionary, "route_refused_missing", "The page this route goes to is missing. Nothing was jumped: choose a page yourself, or turn Follow routes off."),
        refusedStale: word($dictionary, "route_refused_stale", "This route was changed, or its page is gone. Nothing was jumped: choose a page yourself, or turn Follow routes off."),
        refusedDisabled: word($dictionary, "route_refused_disabled", "The page this route goes to is disabled. Nothing was jumped: choose a page yourself, or turn Follow routes off."),
        repeats: repeatWords.map(([key, fallback]) => "custom:" + word($dictionary, key, fallback))
    }
    $: labels = $dictionary.groups
    $: if (notice && noticeAt !== liveIndex) notice = null

    // What is shown follows the live page and the song it lies in. The song is in the pass it entered,
    // else in the first one its routes ask for; the route a page continues by asks for that pass, else
    // for none. What is held about routes and songs that are gone is not read.
    $: show = $showsCache[showId]
    $: groups = groupLayout(layoutSlides)
    $: pages = songPages(groups, liveIndex)
    $: song = liveIndex >= 0 ? songAt(groups, layoutSlides, liveIndex) : null
    $: own = routes.filter((route) => pages.includes(route.from))
    $: order = passOptions(layoutSlides, pages, own, words.repeats)
    $: available = pass && !order.includes(pass) ? [...order, pass] : order
    $: songs = groups.map((list) => songAt(groups, layoutSlides, list[0])).filter((at): at is string => at !== null)
    $: held = pruneState(state, routes, songs)
    $: pass = passOf(held, song, firstPass(order, own))
    $: version = navigationKey(layoutSlides)
    $: origin = pages[0] ?? -1
    $: timeline = following && origin >= 0 && routes.length ? songRoute(layoutSlides, routes, origin, words.repeats) : null
    // Svelte cannot see that trackPage changes visits inside arrive(). All
    // consumers of this frame must depend on the post-arrival snapshot.
    let liveVisits: Visits = {}
    $: {
        trackPage(liveIndex, routes, held, seen, version, watching !== null)
        liveVisits = visits
    }
    $: position = timeline ? locate(timeline, { page: liveIndex, state: held, visits: liveVisits }) : -1

    function snapshot(): RoutePoint {
        return { page: lastPage, state, visits }
    }

    function arrive(point: RoutePoint, back = false) {
        if (back) history = history.slice(0, -1)
        else if (following && lastPage >= 0 && point.page >= 0) history = [...history.slice(-1023), snapshot()]
        else history = []
        menu = false
        if (back) queued = null
        lastPage = point.page
        expanded = false
        stopped = false
        state = point.state
        visits = point.visits
    }

    function trackPage(index: number, list: Route[], current: RouteState, _scope: string, revision: string, busy: boolean) {
        if (lastVersion !== revision) {
            lastVersion = revision
            queued = null
            menu = false
            history = []
        }
        // Output updates from slideClick are committed exactly once, in settled().
        if (busy || index === lastPage) return
        arrive({ page: index, state: playbackAt(current, index), visits: index >= 0 ? arrival(visits, index, list) : visits })
    }
    $: visit = liveVisits[liveIndex] || 1
    $: currentRules = playingRoutes(layoutSlides, routes, held, liveIndex, visit)
    $: ending = finaleRule(routes, held)
    $: last = ending?.ending ? endingPage(layoutSlides, ending.to, ending.ending) : null
    $: badges = routeBadges(currentRules, liveIndex, pass, held, layoutSlides.length, visit)
    $: recommended = recommend(badges)
    $: alternatives = badges.filter((b) => !b.match).length
    $: normal = following && badges.length > 0 && alternatives === badges.length
    $: laps = seatedLaps(held, own)
    $: cards = [...badges].sort((a, b) => Number(b.match) - Number(a.match)).map((badge) => card(badge, layoutSlides, show, labels, words, $dictionary))
    // The page after the live one announces its route one page early. It is a hint, never a jump.
    $: next = liveIndex >= 0 && pages.includes(liveIndex + 1) ? routeBadges(playingRoutes(layoutSlides, routes, held, liveIndex + 1, arrival(liveVisits, liveIndex + 1, routes)[liveIndex + 1] || 1), liveIndex + 1, pass, held, layoutSlides.length, arrival(liveVisits, liveIndex + 1, routes)[liveIndex + 1] || 1).find((badge) => badge.match) : undefined
    $: ahead = next && whole(next.route) ? card(next, layoutSlides, show, labels, words, $dictionary) : null

    // Another show, or another layout of it, is another song: nothing is counted from before.
    $: if (seen !== showId + "\n" + (activeLayout ?? "")) {
        seen = showId + "\n" + (activeLayout ?? "")
        lastPage = -1
        history = []
        visits = {}
        following = false
        state = emptyRouteState()
    }

    function recommend(badges: RouteBadge[]): Route | null {
        const match = badges.find((badge) => badge.match)?.route ?? null
        return whole(match) ? match : null
    }

    interface Place {
        number: string // the page, counted from one
        names: string[] // the tags of the levels the route chose, outermost first
        text: string // the first lines of the page, for the tooltip
    }

    function place(page: number | null, levels: number[] | null, layout: Layout, show: Shown, labels: Labels): Place | null {
        if (page === null || !layout[page]) return null
        const slide = layout[page]
        const lines = getSlideText(show?.slides?.[slide.id] ?? null)
            .replace(/\s+/g, " ")
            .trim()
        return { number: String(page + 1), names: tagNames(routeTags(slide), levels, (label) => sectionText(label, labels)), text: lines.length > 120 ? lines.slice(0, 119) + "…" : lines }
    }

    interface Card {
        badge: RouteBadge
        when: string // the pass the route asks for, as it reads
        from: string[] // the other tags of the page it leaves from, at the levels chosen for them
        now: Place | null // where it goes from the lap it is in
        exit: Place | null // where it leaves for, offered while it still goes round
        tip: string
    }

    function card(badge: RouteBadge, layout: Layout, show: Shown, labels: Labels, words: Words, dict: Dictionary): Card {
        const route = badge.route
        // Where it goes now carries the tags of the levels chosen for that jump: those of the repeat while it goes round, else those of its exit.
        const now = place(badge.to, badge.levels, layout, show, labels)
        // An operator who leaves a part early takes the exit from any lap, with the levels chosen for the exit.
        const exit = badge.repeat && !badge.final && whole(route) ? place(route.to, route.targetLevels, layout, show, labels) : null
        const when = route.visit ? translateText("show.route_visit_n", dict, [String(route.visit)]) : route.manual ? word(dict, "route_manual", "Manual") + " " + (route.when ? sectionText(route.when, labels) : "") : route.when ? sectionText(route.when, labels) : ""
        const ending = badge.final && endsRoute(route.exit) ? word(dict, "route_end_" + route.exit, "") : ""
        const count = badge.repeat ? (badge.final ? words.exit : words.lap + " " + badge.lap + "/" + (route.continuous ? "∞" : badge.total)) : ""
        // A route that is the one its pass continues by, and is broken, says so first.
        const warning = badge.match && badge.broken ? words.missing : ""
        const head = [warning, when, badge.broken ? (warning ? "" : words.missing) : [count, ending, now && !(badge.final && staysHere(route.exit)) ? words.goto + " " + now.number : ""].filter(Boolean).join(" · ")]
        // The tags of the page it leaves from, the one it is conditional on left out: it is said on its own.
        const from = layout[route.from] ? sourceNames(route, routeTags(layout[route.from]), (label) => sectionText(label, labels)) : []
        const tip = [...head, ...from, ...(exit ? [words.earlyExit + " " + exit.number, ...exit.names] : []), ...(now ? [now.names.join(" / "), now.text] : [])].filter(Boolean).join(" · ")
        return { badge, when, from, now, exit, tip }
    }

    function stand(): Stand {
        return linkStand(activeLayout, get(showsCache)[showId])
    }

    // Every output the next key moves, on the live page and at the very end of it: the lines a style
    // divides the slide into, the items a click reveals, and the lines revealed one by one. Read as
    // the output helper reads them, so the key is taken exactly where it would change the page.
    function ended(now: Stand): boolean {
        const outs = get(outputs)
        const ids = getActiveOutputs(outs, true, false, true)
        if (!ids.length || liveIndex < 0) return false
        const slide = show?.slides?.[now.layout[liveIndex]?.id]
        const items: Item[] = Array.isArray(slide?.items) ? slide.items : []
        const lines = (of: Item[]) => getItemWithMostLines({ items: of })
        const shown = getFewestOutputLines()
        return ids.every((id) => {
            const out = outs[id]?.out?.slide
            if (!out || out.id !== showId || out.layout !== activeLayout || out.index !== liveIndex) return false
            return slideEnded({ line: out.line || 0, shown, lines: slide ? lines(items) : null, click: !!out.itemClickReveal, clicks: items.filter((item) => item?.clickReveal).length, reveal: out.revealCount ?? 0, reveals: lines(items.filter((item) => item?.lineReveal)) })
        })
    }

    function suspended() {
        return !!get(activePopup) || get(contextActive) || get(topContextActive) || get(quickSearchActive) || get(guideActive)
    }

    // The player is on screen: mounted, shown, and not the hidden one of an editing session.
    function visible() {
        return !!root && root.isConnected && root.getClientRects().length > 0 && !editing
    }

    // A route is taken, by the next key or by a click on it. Everything is read again at that moment
    // from the show itself, never from the copy the view holds: a route the show no longer holds under
    // its own id and the way the copy shows it, or whose page is gone, jumps nowhere, and the refusal
    // says which. The next key is strict about a page that is disabled, as the normal next is; a click
    // goes wherever the route says. The click of a slide ignores a locked output and the modifier
    // keys, so such a click is not made at all. Only the outputs the page is given to count, and only
    // once they hold the page anew: then the pass is entered and the lap counted, and not before.
    function attempt(event: MouseEvent, route: Route, now: Stand, strict: boolean, exitNow = false): { made: boolean; refused?: Refusal } {
        if (editing || watching || typeof slideClick !== "function" || get(outLocked) || event.ctrlKey || event.metaKey || event.shiftKey) return { made: false }
        const terminal = !!held.finale && !routes.includes(route)
        if (terminal && navigationKey(now.layout) !== version) return { made: false, refused: "stale" }
        const live = liveRoute(terminal ? { ...now, routes: playingRoutes(now.layout, now.routes, held, liveIndex, visit) } : now, layoutSlides, route)
        const plan = live && live.to !== null ? takeRoute(held, live, enteredSong(groups, layoutSlides, routes, live.to), { now: exitNow || (route.from === liveIndex && queued === repeatKey(route)), sourceRoutes: now.routes, linearPages: songPages(groups, live.exit === "finish" || live.exit === "coda" ? live.to : live.from) }) : null
        const page = plan ? now.layout[plan.to] : undefined
        const refused = refusalOf(live, page && show?.slides?.[page.id] ? page : undefined, strict)
        if (refused || !plan || !page) return { made: false, refused: refused ?? "missing" }
        if (live && staysHere(live.exit) && plan.final) {
            if (live.from !== liveIndex) return { made: false }
            stopHere(live.exit === "clear")
            return { made: true }
        }
        return sendPage(event, plan.to, page, () => {
            if (plan.final && queued === repeatKey(route)) queued = null
            arrive({ page: plan.to, state: plan.state, visits: arrival(visits, plan.to, routes) })
        })
    }

    // A manual location and a previous location carry the full playback state.
    // A change of occurrence on the same slide must not re-trigger slide actions.
    function navigate(point: RoutePoint, back = false): void {
        if (watching || editing || get(outLocked) || suspended()) return
        const now = stand()
        if (now.ground === null || navigationKey(now.layout) !== version) return void refuse("stale")
        const page = now.layout[point.page]
        if (!page || !get(showsCache)[showId]?.slides?.[page.id]) return void refuse("missing")
        if (page.disabled) return void refuse("disabled")
        const apply = () => arrive(point, back)
        if (point.page === liveIndex) {
            apply()
            notice = null
            heldUntil = 0
            return
        }
        const result = sendPage(new MouseEvent("click"), point.page, page, apply)
        if (!result.made) refuse(result.refused)
        // A previous-page key or a manual seek isn't a repeated next key.
        else heldUntil = 0
    }

    function chooseStep(index: number) {
        if (!timeline || !following || index === position) return
        const point = selectPoint(timeline, index, snapshot())
        if (point) {
            queued = null
            navigate(point)
        }
    }

    function sendPage(event: MouseEvent, target: number, page: SlideData, commit: () => void): { made: boolean; refused?: Refusal } {
        // The outputs the click of a slide gives the page to: those the page is bound to, else the active ones.
        const outs = get(outputs)
        const bound = Array.isArray(page.bindings) && page.bindings.length ? resolveOutputIds(page.bindings, outs) : []
        const ids = (bound.length ? bound : getActiveOutputs(outs, true, false, true)).filter((id) => outs[id] && !outs[id].stageOutput)
        // No output to give the page to: the page is as good as gone.
        if (!ids.length) return { made: false, refused: "missing" }
        // What each of them shows now. An update that leaves it shows nothing; one that sets the page is the jump.
        const before = new Map(ids.map((id) => [id, outs[id]?.out?.slide]))
        let started = false
        reached = false
        const scope = seen
        const revision = version
        after = () => {
            if (seen === scope && version === revision) commit()
        }
        watching = outputs.subscribe((current) => {
            // The first telling is the state as it is now.
            if (!started) {
                started = true
                return
            }
            if (ids.some((id) => slideReached(before.get(id), current[id]?.out?.slide, showId, activeLayout, target))) reached = true
        })
        heldUntil = Date.now() + HELD
        try {
            slideClick(event, target)
        } catch {
            // The click was not made: nothing is watched and nothing counted.
            settled()
            return { made: false }
        }
        settling = window.setTimeout(settled, 0)
        return { made: true }
    }

    // The click of a slide is made a moment later; this runs after it. Nothing is counted where the
    // page was not reached: the output was locked, or the jump was refused on the way.
    function settled() {
        settling = undefined
        watching?.()
        watching = null
        if (reached && after) {
            stopped = false
            after()
            notice = null
        }
        reached = false
        after = null
    }

    // A jump was not made. The page stays where it is, and the player says why, until the page moves.
    function refuse(refused: Refusal | undefined) {
        if (refused) {
            notice = refused
            noticeAt = liveIndex
        }
        return true
    }

    // Plain arrows while routes are followed. Says whether the key is the player's
    // own: taken for a jump, or kept. Text fields, selects, editing, popups and menus, a composition,
    // a locked output and every modifier keep their key, and so does a page that no route continues
    // by. A page whose route is broken keeps its page, as does one whose jump the show refuses: the
    // next key neither takes another route nor moves on, and the player says why.
    function followed(event: KeyboardEvent): boolean {
        if (!following || !routes.length || (event.key !== "ArrowRight" && event.key !== "ArrowLeft") || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || event.isComposing || event.keyCode === 229) return false
        if (editing || !visible() || get(activePage) !== "show" || get(activeShow)?.id !== showId || get(outLocked) || suspended()) return false
        const target = event.target instanceof Element ? event.target : null
        if (isTypingTarget(target) || target?.closest("select, textarea, [contenteditable]:not([contenteditable='false']), [role='combobox'], [role='listbox']")) return false
        if (document.querySelector('.group-panes[data-section-editing="true"]')) return false
        if (event.key === "ArrowLeft") {
            if (watching || event.repeat) return true
            const outs = get(outputs)
            const ids = getActiveOutputs(outs, true, false, true)
            // Let FreeShow step back through any reveals on this page first.
            if (
                !ids.length ||
                ids.some((id) => {
                    const s = outs[id]?.out?.slide
                    return !s || s.id !== showId || s.layout !== activeLayout || s.index !== liveIndex || !!s.line || !!s.revealCount || !!s.itemClickReveal
                })
            )
                return false
            const point = previousPoint(history, timeline, snapshot())
            if (!point) return false
            navigate(point, true)
            return true
        }
        const now = stand()
        const answer = followKey(currentRules, liveIndex, pass, { following: true, held: watching !== null || Date.now() < heldUntil, editing: false, ended: ended(now), repeat: event.repeat }, visit, held)
        if (stopped) return true
        if (!answer.swallow) return false
        // The route of the page is broken: the page stays.
        if (answer.refused) return refuse(answer.refused)
        // Held: a press too close after a jump, or the key still down.
        if (!answer.route) return true
        // A route the show no longer holds the way the view shows it is not taken: the page stays, and the key with it.
        const result = attempt(new MouseEvent("click"), answer.route, now, true)
        return result.made || refuse(result.refused)
    }
    onMount(() => followRoutes(followed, true))
    onDestroy(() => {
        if (settling !== undefined) window.clearTimeout(settling)
        watching?.()
        followRoutes(followed, false)
    })

    // A click on a route: from the player, or from a lane of GroupSlides. The event is handed over as
    // it is: the click of a slide reads the modifier keys itself. Says whether the jump was made; where
    // it was refused, the player says why.
    export function jump(event: MouseEvent, route: Route, exitNow = false): boolean {
        const result = attempt(event, route, stand(), false, exitNow)
        if (!result.made) refuse(result.refused)
        return result.made
    }

    function toggleFollow() {
        stopped = false
        queued = null
        menu = false
        history = []
        heldUntil = 0
        following = !following
        notice = null
    }

    function choosePass(event: Event) {
        if (song === null) return
        stopped = false
        queued = null
        menu = false
        history = []
        state = enterPass(held, { song, routes: own }, (event.currentTarget as HTMLSelectElement).value)
    }

    function reset() {
        queued = null
        menu = false
        stopped = false
        notice = null
        history = []
        visits = Object.fromEntries(Object.entries(visits).filter(([page]) => !pages.includes(Number(page))))
        if (liveIndex >= 0) visits = arrival(visits, liveIndex, routes)
        if (song !== null) state = resetSong(held, song, own)
    }
</script>

<div class="player" class:hidden={editing || !routes.length} inert={editing ? true : undefined} data-route-player bind:this={root}>
    <button type="button" class="follow" data-route-follow aria-pressed={following} title={words.follow} on:click={toggleFollow}>
        {words.follow}
    </button>
    {#if available.length}
        <!-- Every pass the song knows, by its raw tag: the one it is in is chosen. In no pass, a choice that cannot be made says that the page
             continues by its default route on every pass; it keeps the empty raw value, so that no pass is chosen by itself. -->
        <select class="pass" data-route-pass value={pass ?? ""} aria-label={words.pass} title={words.pass} on:change={choosePass}>
            {#if pass === null}<option value="" disabled>{words.default}</option>{/if}
            {#each available as tag (tag)}<option value={tag}>{sectionText(tag, labels)}</option>{/each}
        </select>
    {/if}
    <button type="button" class="reset" data-route-reset title={words.reset} on:click={reset}>
        {words.reset}
    </button>
    {#if following && liveIndex >= 0}
        <button type="button" data-route-end aria-expanded={menu} on:click={toggleMenu}>{t("route_end")} {menu ? "▴" : "▾"}</button>
        {#if loop && !stopped}
            <button type="button" data-route-arm aria-pressed={!!queued} class:armed={!!queued} on:click={() => (queued = queued || !loop ? null : repeatKey(loop))}>{queued ? t("route_cancel_arm") : t("route_arm")}</button>
            {#if queued}<strong data-route-armed>#{loop.from + 1} → {endsRoute(loop.exit) ? t("route_end_" + loop.exit) : ""} {loop.to !== null && !staysHere(loop.exit) ? "#" + (loop.to + 1) : ""}</strong>{/if}
        {/if}
        {#if ending?.ending && last !== null && !stopped}<strong class="finale" data-live-ending={last + 1}>⚑ {ending.ending.kind === "manual" ? t("route_coda_manual") : "#" + (last + 1) + (ending.ending.visit ? " · " + translateText("show.route_visit_n", $dictionary, [String(ending.ending.visit)]) : "") + " → " + t("route_end_" + ending.ending.action)}</strong>{/if}
        {#if linear}<strong data-route-linear>{t("route_linear")}</strong>{/if}
    {/if}
    {#if liveVisits[liveIndex] && recommended?.visit !== visit && routes.some((r) => r.from === liveIndex && r.visit)}
        <strong data-live-visit={visit}>{translateText("show.route_visit_n", $dictionary, [String(visit)])}</strong>
    {/if}
    {#if stopped}<b class="notice" data-route-held>{word($dictionary, "route_stopped", "Holding · choose another page or turn off Follow")}</b>{/if}
    {#if normal && !stopped}<strong class="normal" data-route-normal>→ {word($dictionary, "route_normal", "Next slide")}</strong>{/if}
    {#if alternatives > 0 && following}
        <button type="button" data-route-more aria-expanded={expanded} on:click={() => (expanded = !expanded)}>{expanded ? "−" : "+"} {word($dictionary, "route_more", "Alternatives")} {alternatives}</button>
    {/if}
    {#if notice}
        <!-- A jump that was refused: why it was not made, and that the page stays where it is. Said until the page moves. -->
        <span class="notice" role="alert" data-route-refused={notice}>{notice === "missing" ? words.refusedMissing : notice === "stale" ? words.refusedStale : words.refusedDisabled}</span>
    {/if}
    {#if cards.length || ahead}
        <div class="routes">
            {#each cards as card (card.badge.route.id)}
                {#if (card.badge.match || expanded || !following) && !(queued === repeatKey(card.badge.route) && card.badge.match) && !stopped}
                    <!-- A route of the live page. The one its pass continues by is marked, broken ones too, so that a missing page is warned of;
                     every whole one is a button, and the others stay choices of their own. -->
                    <button type="button" class="route" class:match={card.badge.match} class:broken={card.badge.broken} data-route-choice={card.badge.route.id} data-from={card.badge.route.from + 1} data-to={card.now?.number} disabled={card.badge.broken} aria-pressed={card.badge.match} title={card.tip} on:click={(e) => jump(e, card.badge.route)}>
                        {#if card.badge.match && following}<strong class="keyhint">→</strong>{/if}
                        {#if card.badge.broken}
                            <span class="warn">!</span>
                            <span>{words.missing}</span>
                        {:else}
                            {#if card.when}<span class="when" data-live-visit={card.badge.match && card.badge.route.visit === visit ? visit : undefined}>{card.when}</span>{/if}
                            <!-- The other tags of this page, at the levels chosen for them. They give way first when the badge is narrow: the page it goes to never does. -->
                            {#if card.from.length}<span class="source" class:alone={!card.when}>{card.from.join(" / ")}</span>{/if}
                            {#if card.badge.repeat}
                                {#if card.badge.final}
                                    <span class="word">{words.exit}</span>
                                {:else}
                                    <span class="word">{words.lap}</span>
                                    <span class="lap" data-route-lap="{card.badge.lap}/{card.badge.route.continuous ? '∞' : card.badge.total}">{card.badge.lap}/{card.badge.route.continuous ? "∞" : card.badge.total}</span>
                                {/if}
                            {/if}
                            {#if card.badge.final && endsRoute(card.badge.route.exit)}<span>{t("route_end_" + card.badge.route.exit)}</span>{/if}
                            {#if !card.badge.final || !staysHere(card.badge.route.exit)}
                                <span class="arrow">{card.badge.repeat && !card.badge.final ? "↶" : "→"}</span>
                                {#if card.now}
                                    <span class="number">{card.now.number}</span>
                                    {#if card.now.names.length}<span class="names">{card.now.names.join(" / ")}</span>{/if}
                                {/if}
                            {/if}
                        {/if}
                    </button>
                    {#if card.exit && !staysHere(card.badge.route.exit)}
                        <!-- Leaving the part early: the exit from this lap, with the tags chosen for the exit. Its own word, apart from the exit of the last lap. -->
                        <button type="button" class="route exit" data-route-exit data-from={card.badge.route.from + 1} data-to={card.exit.number} title={words.earlyExit + " " + card.exit.number + (card.exit.names.length ? " · " + card.exit.names.join(" / ") : "") + (card.exit.text ? "\n" + card.exit.text : "")} on:click={(e) => jump(e, card.badge.route, true)}>
                            <span class="word">{words.earlyExit}</span>
                            <span class="arrow">→</span>
                            <span class="number">{card.exit.number}</span>
                        </button>
                    {/if}
                {/if}
            {/each}
            {#if ahead && !stopped && queued !== repeatKey(ahead.badge.route)}
                <!-- The route of the next page, announced one page early: a hint that cannot be pressed. -->
                <b class="route ahead" role="status" data-route-preview data-from={ahead.badge.route.from + 1} data-to={ahead.now?.number} title={ahead.tip}>
                    <i class="word">{words.next}</i>
                    {#if ahead.when}<span class="when">{ahead.when}</span>{/if}
                    {#if ahead.badge.repeat && !ahead.badge.final}<span class="word">{words.lap}</span><span class="lap">{ahead.badge.lap}/{ahead.badge.route.continuous ? "∞" : ahead.badge.total}</span>{/if}
                    {#if ahead.badge.final && endsRoute(ahead.badge.route.exit)}<span>{t("route_end_" + ahead.badge.route.exit)}</span>{:else}<span class="arrow">→</span>{/if}
                    {#if ahead.now && !(ahead.badge.final && staysHere(ahead.badge.route.exit))}
                        <span class="number">{ahead.now.number}</span>
                        {#if ahead.now.names.length}<span class="names">{ahead.now.names.join(" / ")}</span>{/if}
                    {/if}
                </b>
            {/if}
        </div>
    {/if}
    {#if menu}
        <div class="end-menu">
            <strong>#{liveIndex + 1} · {t("route_end")}</strong>
            <select data-end-action aria-label={t("route_action")} bind:value={action}>
                {#each endings as mode}<option value={mode}>{t("route_end_" + mode)}</option>{/each}
            </select>
            {#if action === "finish"}
                <select data-end-target aria-label={t("page_link_to")} bind:value={manualTarget}>
                    <option value={null} disabled>{t("page_link_to")}</option>
                    {#each layoutSlides as slide, index}
                        {#if index !== liveIndex && !slide.disabled}<option value={index}>#{index + 1} {place(index, null, layoutSlides, show, labels)?.text || ""}</option>{/if}
                    {/each}
                </select>
            {/if}
            {#if target !== null && !staysHere(action)}<b>→ #{target + 1}</b>
            {:else if target === null && action !== "finish"}<span>{t(action === "song" ? "route_no_song" : "route_no_next")}</span>{/if}
            <button type="button" class:danger={action === "clear"} data-end-now disabled={target === null || !!watching || $outLocked} on:click={endNow}>{t(action === "clear" ? "route_confirm_clear" : "route_now")}</button>
            <button type="button" on:click={() => (menu = false)}>{t("page_link_cancel")}</button>
            {#if action === "clear"}<span>{t("route_clear_hint")}</span>{:else if action === "linear" || action === "finish"}<span>{t(action === "finish" ? "route_finish_hint" : "route_linear_hint")}</span>{/if}
        </div>
    {/if}
</div>
{#if timeline && !editing && !(linear && position < 0) && !stopped}
    <LiveRoute match={badges.find((badge) => badge.match)} route={timeline} layout={layoutSlides} {position} current={liveIndex} loopLap={loop ? laps[loop.id] || 1 : 0} ending={!!queued} choose={chooseStep} locked={$outLocked || !!watching} />
{/if}

<style>
    /* A row of its own under the heading, or a part of it: as wide as its content, never wider than the pane. */
    .finale {
        color: var(--accent);
        padding-inline: 4px;
    }
    .normal {
        background: var(--accent);
        color: #121827;
        border-radius: 5px;
        padding: 3px 8px;
    }
    .keyhint {
        border: 1px solid currentColor;
        padding: 0 3px;
        border-radius: 3px;
    }
    .player {
        display: flex;
        flex: 0 0 auto;
        flex-wrap: wrap;
        align-items: center;
        gap: 4px 6px;
        min-width: 0;
        max-width: 100%;
        min-height: 22px;
        font-size: 12px;
        font-variant-numeric: tabular-nums;
    }
    .end-menu {
        display: flex;
        flex: 1 1 100%;
        gap: 6px;
        align-items: center;
        flex-wrap: wrap;
        background: var(--primary-darker);
        border-radius: 6px;
        padding: 6px 8px;
    }
    .player .end-menu select {
        max-width: 16em;
    }
    .player .armed:hover,
    .player .armed,
    .player .end-menu [data-end-now] {
        background: var(--accent);
        color: #121827;
        font-weight: bold;
    }
    .player .end-menu [data-end-now].danger {
        background: #ff947d;
    }
    .player .end-menu [data-end-now]:hover,
    .player .armed:hover {
        filter: brightness(1.12);
    }
    .player .end-menu button:disabled {
        opacity: 0.45;
    }
    .player.hidden {
        display: none;
    }
    .player button,
    .player select {
        height: 22px;
        padding: 0 8px;
        font: inherit;
        font-size: 12px;
        line-height: 1;
        color: inherit;
        background: var(--primary-lighter);
        border: 0;
        border-radius: 4px;
        white-space: nowrap;
        cursor: pointer;
    }
    .player select {
        max-width: 10em;
        padding-inline-end: 4px;
    }
    .player button:hover,
    .player select:hover {
        background: color-mix(in srgb, var(--primary-lighter) 85%, var(--text));
    }
    .player button:disabled {
        cursor: help;
    }
    /* Why a jump was refused: said in the row of the player, in the colour of a missing page, and
       wrapped rather than cut, for it is the only telling of a key that kept the page. */
    .notice {
        flex: 1 1 auto;
        min-width: 0;
        max-width: 100%;
        padding: 0 8px;
        border: 1px solid color-mix(in srgb, #ff7968 70%, transparent);
        border-radius: 4px;
        background: color-mix(in srgb, #ff7968 16%, transparent);
        color: color-mix(in srgb, #ff9a6c 70%, var(--text));
        font-size: 12px;
        line-height: 20px;
        white-space: normal;
    }
    /* Following is a mode, marked as chosen: it keeps its name and its ink, as the modes of the heading do. */
    .follow[aria-pressed="true"],
    .follow[aria-pressed="true"]:hover {
        background: color-mix(in srgb, var(--accent) 16%, var(--primary-lighter));
        color: inherit;
        box-shadow: inset 0 0 0 1px var(--accent);
        font-weight: 600;
    }
    .routes {
        display: flex;
        flex: 1 1 auto;
        flex-wrap: wrap;
        align-items: center;
        gap: 4px;
        min-width: 0;
    }
    /* A route: a quiet badge of the page it goes to, as the page link badges are. What gives way
       when the room runs out are the names, cut cleanly; never the count and the page. */
    .route {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        height: 22px;
        max-width: 100%;
        min-width: 0;
        margin: 0;
        padding: 0 7px;
        border: 0;
        border-radius: 11px;
        background: color-mix(in srgb, var(--primary-darkest) 84%, transparent);
        color: var(--text);
        box-shadow: 0 0 0 1px color-mix(in srgb, var(--text) 40%, transparent);
        font-weight: 600;
        line-height: 1;
        white-space: nowrap;
        overflow: hidden;
        vertical-align: middle;
    }
    .route > span {
        flex: 0 0 auto;
        min-width: 0;
    }
    /* What gives way when a badge is narrow, in this order: the tags of the page itself, then the word
       before the jump, then the names of the page it goes to. What never gives way is the count and the page. */
    .route > .source {
        flex: 0 1000 auto;
        overflow: hidden;
        text-overflow: ellipsis;
        opacity: 0.75;
    }
    .route > .source:not(.alone)::before {
        content: "· ";
    }
    .route > .word {
        flex: 0 10 auto;
        overflow: hidden;
        text-overflow: ellipsis;
    }
    .route > .names {
        flex: 0 1 auto;
        overflow: hidden;
        text-overflow: ellipsis;
    }
    .route > .arrow {
        color: var(--accent);
        font-weight: 700;
    }
    .route > .word {
        opacity: 0.8;
    }
    .route > .lap {
        padding: 0 5px;
        border-radius: 7px;
        background: var(--accent);
        color: #101926;
        font-size: 10px;
        line-height: 14px;
    }
    /* The route the next key takes is the one thing to press now. */
    .route.match,
    .route.match:hover {
        background: var(--accent);
        color: #101926;
        font-weight: 700;
        box-shadow:
            0 0 0 1px var(--primary-darkest),
            0 0 4px color-mix(in srgb, var(--accent) 45%, transparent);
    }
    .route.match > .arrow,
    .route.match > .word {
        color: inherit;
        opacity: 1;
    }
    .route.match > .lap {
        background: #101926;
        color: var(--accent);
    }
    .route.match:enabled:active {
        filter: brightness(1.08);
    }
    .route:focus-visible {
        outline: 2px solid var(--accent);
        outline-offset: 1px;
    }
    /* The exit offered while a part still goes round: a quiet button of its own. */
    .route.exit {
        color: var(--accent);
        box-shadow: 0 0 0 1px color-mix(in srgb, var(--accent) 60%, transparent);
    }
    .route.exit > .arrow {
        color: inherit;
    }
    .route.exit:hover {
        background: var(--accent);
        color: #101926;
    }
    /* The hint of the next page: dashed, unlike a jump, and not a button. */
    .route.ahead {
        padding: 0 6px;
        border: 1px dashed color-mix(in srgb, var(--accent) 60%, var(--text));
        background: color-mix(in srgb, var(--accent) 14%, transparent);
        box-shadow: none;
        cursor: default;
    }
    .route.ahead > .word {
        font-style: normal;
    }
    /* A route whose page is gone is the one thing here that must not be overlooked. */
    .route.broken,
    .route.broken:hover {
        background: repeating-linear-gradient(135deg, #ff7968 0 6px, #ff9a6c 6px 12px);
        color: #101926;
        box-shadow: 0 0 0 1px #101926;
        opacity: 1;
        cursor: help;
    }
    /* One that is also the route its pass continues by is marked as such: it is not taken, and the others are not taken for it. */
    .route.match.broken,
    .route.match.broken:hover {
        font-weight: 700;
        box-shadow:
            0 0 0 2px var(--accent),
            0 0 0 4px #101926;
    }
    .route > .warn {
        min-width: 13px;
        padding: 0 3px;
        border-radius: 7px;
        background: #101926;
        color: #ff7968;
        font-size: 10px;
        line-height: 14px;
        text-align: center;
    }
</style>
