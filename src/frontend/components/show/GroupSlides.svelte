<script lang="ts">
    import { get } from "svelte/store"
    import { onDestroy, tick, type ComponentProps } from "svelte"
    import type { Show, SlideData } from "../../../types/Show"
    import { activePopup, activeShow, contextActive, dictionary, guideActive, quickSearchActive, showsCache, slidesOptions, topContextActive } from "../../stores"
    import { translateText } from "../../utils/language"
    import { isTypingTarget } from "../../utils/shortcutsHelper"
    import { history } from "../helpers/history"
    import { getGroupName } from "../helpers/show"
    import T from "../helpers/T.svelte"
    import Slide from "../slide/Slide.svelte"
    import GroupDivider from "./GroupDivider.svelte"
    import { uid } from "uid"
    import { getSlideText } from "../edit/scripts/textStyle"
    import { planSectionBoundary, type BoundaryPlan } from "./sectionBoundary"
    import { absoluteEdits, anchorActions, boundaryPreview, boundarySpan, clampActions, inRange, lockedByBoundary, lockedPositions, rejection, stepPosition, type BoundaryDrag, type BoundaryEdge, type BoundaryOutline, type SectionTool } from "./sectionEditor"
    import { sectionRows, sectionStyle, sectionContrast, sectionText, sectionLinkInnerText, sectionLinkText, type SectionStyles, type SectionRun, formatSection, groupLayout, innerCapLength, parseSection, sectionJoinTargets, sectionKey, sectionLevels, sectionMarks, sectionValue } from "./groupLayout"
    import SectionLayer from "./SectionLayer.svelte"
    import SectionMark from "./SectionMark.svelte"
    import SectionToolbar from "./SectionToolbar.svelte"
    import PageLink from "./PageLink.svelte"
    import PageLinkEditor from "./PageLinkEditor.svelte"
    import PageRoutePlayer from "./PageRoutePlayer.svelte"
    import { planRoute, routeTags, routesOf, type Route } from "./pageRoutes"
    import {
        askRemoveLinkRoute,
        backLinkPick,
        cancelLinkPick,
        confirmLinkRoute,
        convertLinkRoute,
        editLinkRoute,
        emptyLinkPick,
        firstPassOf,
        keepLinkGround,
        layoutTags,
        linkLane,
        linkLaneHeight,
        linkLockedPages,
        linkNotice as linkRefusal,
        linkPage,
        linkPreview,
        linkStand,
        linkStep,
        newLinkRoute,
        nextTags,
        pickLinkEnd,
        pickLinkSource,
        repeatEscapes,
        routesFrom,
        runPage,
        samePages,
        setLinkDraft,
        toggleLinkLevel,
        toggleLinkRepeat,
        whenTags,
        type RouteChoice,
        type LinkError,
        type LinkPick,
        type LinkResult,
        type LinkStand,
        type RoutePlanner
    } from "./pageLinkEditor"

    export let showId: string
    export let show: Show
    export let layoutSlides: SlideData[]
    export let activeSlides: ComponentProps<Slide>["output"][]
    // The layout the view shows, by its id: the one history writes to when it is the active
    // layout of the show, which the stand of every step reads for itself.
    export let activeLayout: string | undefined
    export let columns: number
    export let endIndex: number | null
    export let isLocked: boolean
    export let altKeyPressed: boolean
    export let slideClick: (event: MouseEvent, index: number) => void

    let index: number
    $: groups = groupLayout(layoutSlides)
    $: titles = groups.map((group) => group[0])
    $: liveIndex = activeSlides.findIndex((output) => output && !output.cached)
    $: index = liveIndex >= 0 ? liveIndex : activeSlides.findIndex(Boolean)
    let editTitle: number | null = null
    let level = 0 // the nesting level new labels are applied to
    let extra = 0
    let anchor = -1
    let last = -1
    let selecting = false
    let paint = "" // the armed label: applied by one drag in the select tool, by every drag in the paint tool
    let tool: SectionTool = "select"
    let connecting = false
    let anchored = false // the selection came from a band and shows its own actions
    let clicked = -1 // the band that was clicked
    let notice: { kind: string; text: string } | null = null // an explicit rejection, shown until the next action
    let styling = false
    let boundary: BoundaryDrag | null = null // a handle drag in progress
    let recent: string[] = []
    $: editing = editTitle !== null
    // Page routes have an editor of their own. It is never open with the section labels:
    // the song it browses is what the detail pane shows, and it shares the guard that
    // keeps every key of an editing session from the outputs. A rule is made whole as a
    // draft and written once, when it is confirmed.
    let linking = false
    let linkTitle = -1 // the first page of the song the detail pane shows while picking
    let linkPick: LinkPick = emptyLinkPick // what the next click on a page chooses, and the rule being made
    let linkNotice: { kind: string; text: string } | null = null // an explicit refusal
    let linkSeen = -1 // the song whose pages were last shown from the top
    // The route player, mounted once below the heading: it plays the rules, and tells the lanes
    // which rule the next key takes from the live page and the lap each repeat is in.
    let player: { jump(event: MouseEvent, route: Route): boolean }
    let recommended: Route | null = null
    let laps: Record<string, number> = {}
    // The song the detail pane shows: the one being labelled, the one browsed while page links are picked, else the live one.
    $: shown = editTitle ?? (linking ? linkTitle : null) ?? index
    $: current = groups.find((group) => group.includes(shown)) || (linking ? groups.find((group) => group.includes(index)) : undefined) || groups[0]
    $: title = current[0]
    $: titleSlide = show.slides[layoutSlides[title].id]
    $: name = getGroupName({ show, showId }, layoutSlides[title].id, titleSlide?.group, title)
    $: locked = isLocked || !!titleSlide?.locked
    $: if (editing && (locked || title !== editTitle)) editGroup(null)
    $: selection = current.filter((i) => i >= Math.min(anchor, last) && i <= Math.max(anchor, last))
    $: firstLabel = parseSection(sectionValue(layoutSlides[selection[0]], level)).label
    $: selectedLabel = firstLabel && selection.every((i) => parseSection(sectionValue(layoutSlides[i], level)).label === firstLabel) ? firstLabel : undefined
    $: song = current.map((i) => layoutSlides[i])
    $: styles = layoutSlides[title].sectionStyles || {}
    $: levels = sectionLevels(song, extra)
    $: runs = marks[levels.indexOf(level)]?.runs || []
    $: selectedRun = runs.find((run) => selection.length && run.from <= selection[0] - title && run.to >= selection[selection.length - 1] - title)
    $: destinations = selectedRun && selectedRun.next === undefined ? runs.filter((run) => run.from > selectedRun!.to && !run.joined && !run.pinned && !song.slice(run.from, run.to + 1).some((slide) => show.slides[slide.id]?.locked)) : []
    $: if (connecting && !destinations.length) connecting = false
    $: candidates = editing
        ? sectionJoinTargets(
              runs,
              selection.map((i) => i - title)
          )
        : []
    $: targets = selectedRun ? candidates : candidates.filter((t) => t.joined || t.preferred?.label === t.label)
    $: customLabels = [...new Set([...recent, ...marks.flatMap((m) => m.runs.map((run) => run.label)).filter((label) => label.startsWith("custom:"))])]
    $: lockedIndexes = editing ? lockedPositions(song, show.slides) : [] // local positions
    $: dragged = selecting ? selection : [] // the pages under a drag that has not been released
    $: armed = tool === "erase" ? "" : paint
    $: handles = editing && selectedRun ? { start: title + selectedRun.from, end: title + selectedRun.to } : null
    $: joined = targets.length > 0 && targets.every((t) => t.joined || (t.pinned && !t.sources.length))
    $: if (anchored && !selectedRun) anchored = false

    // The boundary helper plans in local positions. The plan is only shown while
    // dragging and saved once when the handle is released.
    let outline: BoundaryOutline | null = null
    let plan: BoundaryPlan | null = null
    $: if (boundary) outline = boundaryPreview(boundary.from, boundary.to, boundary.edge, boundary.destination)
    $: if (boundary) plan = planSectionBoundary(song, level, boundary.edge === "start" ? boundary.from : boundary.to, boundary.edge, boundary.destination, lockedIndexes)
    $: if (!boundary) {
        outline = null
        plan = null
    }

    // What each tile will show before anything is saved. Svelte only tracks what a
    // reactive statement names, so the drag state is passed in as one object.
    type PreviewView = { boundary: BoundaryDrag | null; outline: BoundaryOutline | null; plan: BoundaryPlan | null; dragged: number[]; locked: number[]; slides: Show["slides"]; layout: SlideData[]; title: number; tool: SectionTool; armed: string; styles: SectionStyles; level: number; groups: Record<string, string> | undefined; run: SectionRun | undefined }
    let view: PreviewView
    $: view = { boundary, outline, plan, dragged, locked: lockedIndexes, slides: show.slides, layout: layoutSlides, title, tool, armed, styles, level, groups: $dictionary.groups, run: selectedRun }
    $: previews = editing ? current.map((i) => tilePreview(i, view)) : []
    // The first page of a previewed range carries the name of the label.
    $: lead = boundary && outline ? title + (outline.gained ?? outline.lost ?? [boundary.destination])[0] : dragged[0]
    $: dragStatus = boundary && outline ? dragText(boundary, outline, plan) : ""

    function tilePreview(i: number, v: PreviewView) {
        const empty = { kind: "", ink: "", name: "" }
        const position = i - v.title
        const slide = v.slides[v.layout[i].id]
        const ink = (label: string) => sectionStyle(label, v.styles).color
        const text = (label: string) => sectionText(parseSection(label).label || "", v.groups)
        if (v.boundary && v.outline && v.run) {
            const { gained, lost } = v.outline
            if (!inRange(gained, position) && !inRange(lost, position) && position !== v.boundary.destination) return empty
            if (slide?.locked) return { kind: "blocked", ink: ink(v.run.label), name: "" }
            const change = v.plan && !v.plan.error ? v.plan.edits[position]?.[sectionKey(v.level)] : undefined
            // Slides handed to a neighbouring run take its label, so show that label.
            if (typeof change === "string") return { kind: "gain", ink: ink(change), name: text(change) }
            if (change === null || inRange(lost, position)) return { kind: "lose", ink: ink(v.run.label), name: text(v.run.label) }
            if (inRange(gained, position)) return { kind: "gain", ink: ink(v.run.label), name: text(v.run.label) }
            return { kind: "target", ink: ink(v.run.label), name: "" }
        }
        if (!v.dragged.includes(i)) return empty
        if (slide?.locked) return { kind: "blocked", ink: "", name: "" }
        if (v.tool === "erase") return { kind: "erase", ink: ink(sectionValue(v.layout[i], v.level) || ""), name: "" }
        return v.armed ? { kind: "paint", ink: ink(v.armed), name: text(v.armed) } : empty
    }

    function dragText(drag: BoundaryDrag, span: BoundaryOutline, result: BoundaryPlan | null) {
        if (result?.error) return translateText("show.section_boundary_" + result.error + "_hint", $dictionary)
        const moved = span.gained ?? span.lost
        const count = moved ? moved[1] - moved[0] + 1 : 0
        const where = translateText(drag.edge === "start" ? "show.section_boundary_start" : "show.section_boundary_end", $dictionary, [String(title + drag.destination + 1)])
        return count ? where + " · " + translateText(span.gained ? "show.section_boundary_add" : "show.section_boundary_drop", $dictionary, [String(count)]) : where
    }

    // The actions of a clicked band open next to its run on the clicked row, and
    // are moved back in when they would leave the pane. Its layer reports how wide they are.
    let detailWidth = 0
    let actionsWidth = 0
    $: tileWidth = detailColumns > 0 && detailWidth > 10 ? (detailWidth - 10) / detailColumns : 0
    $: actions = editing && anchored && selectedRun ? anchorActions([selectedRun.from, selectedRun.to], clicked - title, detailColumns, current.length) : null
    $: placement = actions && tileWidth > 0 ? clampActions(actionsWidth, 5 + (actions.tile % detailColumns) * tileWidth, tileWidth, detailWidth, actions.side) : { left: 0, shift: 0, max: 0 }

    function toggleStyle() {
        styling = !styling
    }
    function startLink() {
        connecting = true
        anchored = false
    }
    function closeActions() {
        anchored = false
    }
    function actionsSized(px: number) {
        actionsWidth = px
    }

    // The links that leave from a page, each with the innermost label of the page it
    // lands on: an inner link is named after its own, an outer one carries it. The
    // levels and the groups are arguments, so that what calls this reacts to them.
    function leaving(at: number, levels: typeof visible, groups: Record<string, string> | undefined) {
        return levels.flatMap((m) =>
            m.links
                .filter((link) => link.from === at)
                .map((link) => {
                    const landed = m.level ? link.innerLabel : link.destination || link.label
                    return { ...link, type: landed ? sectionText(landed, groups) : "" }
                })
        )
    }

    // The inner label a link of an outer level lands on, for the caption of the band
    // it lands on. It is only named where the inner bands show no caption of its own.
    function landingTag(row: ReturnType<typeof sectionRows>[number][number], position: number, bands: typeof inner, groups: Record<string, string> | undefined) {
        if (!row.bands[position]?.title || bands.some((m) => m.bands[position]?.title)) return ""
        const landed = row.links.find((link) => link.to === position)?.innerLabel
        return landed ? sectionText(landed, groups) : ""
    }

    function addLevel() {
        anchored = false
        if (extra && !song.some((slide) => sectionValue(slide, extra))) {
            level = extra
            return
        }
        extra = levels[0] + 1
        level = extra
    }

    function editGroup(start: number | null) {
        // The section labels and the page links are never edited at the same time.
        if (linking) closeLinks()
        cancelDrag()
        recent = []
        editTitle = start
        level = 0
        extra = 0
        tool = "select"
        paint = ""
        connecting = false
        styling = false
        notice = null
        anchored = false
        anchor = last = -1
    }

    function cancelDrag() {
        selecting = false
        boundary = null
        stopScroll()
        pointerId = null
    }

    function deselect() {
        connecting = false
        cancelDrag()
        paint = ""
        anchored = false
        notice = null
        anchor = last = -1
    }

    // Every change of tool starts neutral. An armed label never carries over:
    // back in Select it would otherwise paint the next page that is only clicked.
    function setTool(next: SectionTool) {
        if (tool === next) return
        tool = next
        paint = ""
        connecting = false
        notice = null
        anchored = false
        anchor = last = -1
    }

    function setLevel(option: number) {
        connecting = false
        paint = ""
        anchored = false
        level = option
    }

    function choose(label?: string) {
        notice = null
        // Paint keeps its label armed for the next drag: choosing another label
        // never relabels what an earlier drag painted.
        if (label && tool !== "select") {
            tool = "paint"
            paint = paint === label ? "" : label
            anchored = false
            anchor = last = -1
            return
        }
        if (!selection.length && label) {
            paint = paint === label ? "" : label
            return
        }
        applyLabel(label)
    }

    async function finishPick() {
        if (!selecting) return
        selecting = false
        pointerId = null
        stopScroll()
        // Keyboard clicks update the selection in the same event.
        await tick()
        if (!editing) return
        if (tool === "erase") erase(selection)
        else if (paint && selection.length) applyLabel(paint, true)
    }

    function pickDestination(i: number) {
        const run = destinations.find((run) => run.from <= i - title && run.to >= i - title)
        if (!run || !selectedRun) return
        const [target] = sectionJoinTargets(runs, [run.from])
        if (!target?.sources.includes(selectedRun)) return
        applyJoin(selectedRun, [target])
        connecting = false
        anchored = false
        anchor = title + run.from
        last = title + run.to
    }

    function select(i: number, extend: boolean) {
        if (!extend || anchor < 0) anchor = i
        last = i
    }

    // Clicking a band selects its whole run, on the level the band belongs to.
    // A label armed beforehand is dropped: the click selects, it never paints.
    function selectBand(bandLevel: number, i: number) {
        const run = marks[levels.indexOf(bandLevel)]?.runs.find((run) => run.from <= i - title && run.to >= i - title)
        if (!run) return
        notice = null
        connecting = false
        paint = ""
        level = bandLevel
        anchor = title + run.from
        last = title + run.to
        clicked = i
        anchored = true
    }

    type Edits = Record<number, Record<string, unknown>>

    function save(edits: Edits) {
        if (!editing || locked || $activeShow?.id !== showId) return false
        const pages = Object.keys(edits).map(Number)
        if (!pages.length || pages.some((i) => !current.includes(i) || show.slides[layoutSlides[i].id]?.locked)) return false
        history({ id: "SHOW_LAYOUT", newData: { sectionEdits: edits } })
        return true
    }

    function setLabel(edits: Edits, i: number, value?: string, source?: string) {
        const sources = { ...layoutSlides[i].sectionSources }
        if (source) sources[level] = source
        else delete sources[level]
        edits[i] = { ...edits[i], [sectionKey(level)]: value || null, sectionSources: Object.keys(sources).length ? sources : null }
    }

    // A refused change says so and leaves everything as it was.
    function reject(pages: number[], error?: string) {
        notice = rejection(error, pages, (key, values) => translateText(key, $dictionary, values))
    }

    function blocked(pages: number[]) {
        const lockedPages = pages.filter((i) => show.slides[layoutSlides[i].id]?.locked)
        if (!lockedPages.length) return false
        reject(lockedPages)
        return true
    }

    // `release` is a drag that painted: it applies once and leaves nothing selected.
    function applyLabel(label?: string, release = false) {
        if (!selection.length) return
        if (blocked(selection)) return
        const edits: Edits = {}
        for (const i of selection) {
            if (sectionValue(layoutSlides[i], level) !== label || layoutSlides[i].sectionSources?.[level]) setLabel(edits, i, label)
        }
        save(edits)
        notice = null
        if (label?.startsWith("custom:")) recent = [label, ...recent.filter((item) => item !== label)].slice(0, 4)
        // Keep a new section selected so it can be joined without reselecting.
        if (!label) anchor = last = -1
        else if (release) {
            anchor = last = -1
            if (tool === "select") paint = ""
        }
        if (tool === "select" && !release) paint = ""
    }

    // The eraser stays armed and only clears the level being edited.
    function erase(pages = selection) {
        if (!pages.length) return
        if (blocked(pages)) return
        const edits: Edits = {}
        for (const i of pages) if (sectionValue(layoutSlides[i], level)) setLabel(edits, i, undefined)
        save(edits)
        notice = null
        anchor = last = -1
    }

    function updateStyle(label: string, style?: SectionStyles[string]) {
        const next = { ...styles }
        if (style) next[label] = style
        else delete next[label]
        save({ [title]: { sectionStyles: Object.keys(next).length ? next : null } })
    }

    function applyJoin(chosen?: SectionRun, picked = targets) {
        const joining = !!chosen || !picked.every((t) => t.joined || (t.pinned && !t.sources.length))
        const edits: Edits = {}
        for (const target of picked) {
            if (!chosen && joining && target.joined) continue
            const source = joining ? chosen || target.preferred : undefined
            if (joining && !source) continue
            if (picked.length > 1 && source && source.label !== target.label) continue
            let id: string | undefined
            if (source) {
                const i = title + source.to
                id = layoutSlides[i].sectionAnchor || uid()
                if (!layoutSlides[i].sectionAnchor) edits[i] = { ...edits[i], sectionAnchor: id }
            }
            target.indexes.forEach((i, k) => setLabel(edits, title + i, formatSection(target.label, source?.label === target.label && k === 0), k === 0 ? id : undefined))
        }
        if (blocked(Object.keys(edits).map(Number))) return
        save(edits)
        notice = null
    }

    // Page routes. A rule is picked page by page and choice by choice, and written once, when it
    // is confirmed: a click on a page chooses a page of the rule, never a save.

    function toggleLinks() {
        if (linking) closeLinks()
        else startLinks()
    }

    // The editor opens on the song shown. Only a show that may be edited has links to change.
    function startLinks() {
        if (isLocked || !current.length) return
        editGroup(null)
        linking = true
        linkTitle = title
        linkPick = emptyLinkPick
        linkNotice = null
        linkSeen = -1
    }

    function closeLinks() {
        finishRange(false)
        linking = false
        linkPick = emptyLinkPick
        linkNotice = null
    }

    // A title above shows another song. What was picked so far stays picked, so a link
    // can leave from one song and land in another.
    function browseLinks(i: number) {
        if (!linking) return
        linkTitle = i
        linkNotice = null
    }

    function phrase(key: string, values?: string[]) {
        return translateText(key, $dictionary, values)
    }

    function refuseLink(error: LinkError, pages: number[] = []) {
        linkNotice = linkRefusal(error, pages, phrase)
    }

    // The guards of the section labels: the show is the active one and may be edited. The
    // layout being the one history writes to is read with the stand itself.
    function canSaveLinks() {
        return linking && !isLocked && $activeShow?.id === showId
    }

    // What a step of the editor is made on, read at that moment from the show itself: the
    // layout of the view by its id, never a copy of it. The view brings its copy up to date
    // a moment after every change, so right after a save or an undo it is still the one
    // from before. The copy is named so that the ground is read again whenever a new one comes.
    function stand(): LinkStand {
        return linkStand(activeLayout, get(showsCache)[showId])
    }
    function liveGround(_layout: string | undefined, _copy: SlideData[]) {
        return stand().ground
    }

    // Every step of the editor ends here. One valid plan is one history entry, written
    // through the layout channel the section labels use, whole: a plan may touch a third
    // page to keep its identity apart. A refusal leaves the layout as it was. A plan that
    // changes nothing writes nothing.
    function applyLink(result: LinkResult) {
        if (result.save && !canSaveLinks()) return refuseLink("refused")
        linkPick = result.pick
        if (result.save && Object.keys(result.save).length) history({ id: "SHOW_LAYOUT", newData: { sectionEdits: result.save } })
        linkNotice = result.error ? linkRefusal(result.error, result.pages, phrase) : null
    }

    // A click on a single page: the exact page, labelled or not, or the last or the first page
    // of a band. The page is named by its index in the copy the view holds, so the copy has to
    // list the pages of the show as it is now; and the ground is read again, so a pick made on
    // other pages than these is dropped before anything is written. While a removal waits to
    // be confirmed, no click chooses anything.
    function pickLinkPage(i: number, band: number | null = null) {
        if (!linking || linkPick.removing !== null) return
        linkNotice = null
        const now = stand()
        // The copy is from before a page moved, came or went: it names another page now.
        if (now.ground !== null && !samePages(layoutSlides, now.layout)) return refuseLink("stale")
        applyLink(linkPick.draft ? pickLinkEnd(linkPick, i, now, band) : pickLinkSource(linkPick, i, now, band))
    }

    // A click on a band of any level picks its run: the rule leaves from the last page of the
    // run, and lands on, or comes back to, its first; the level of the band is the tag shown by default.
    function pickLinkBand(bandLevel: number, i: number) {
        const run = marks[levels.indexOf(bandLevel)]?.runs.find((run) => run.from <= i - title && run.to >= i - title)
        if (run) pickLinkPage(title + runPage(linkPick.stage, run), bandLevel)
    }

    // The planner of every step, bound to the layout of the moment: the route helper's, on the
    // pages of the show as it is held now.
    function planRoutes(now: LinkStand): RoutePlanner {
        return (from, editId, draft) => planRoute(now.layout, from, editId, draft, now.locked, uid)
    }

    // The actions of the editor bar. One that writes goes through the step it names, and is
    // one history entry; the choices below change the draft only.
    function confirmLink() {
        if (!linking) return
        linkNotice = null
        const now = stand()
        const from = linkPick.from
        const result = confirmLinkRoute(linkPick, now, planRoutes(now))
        applyLink(result)
        if (from !== null && result.save && canSaveLinks()) {
            const fresh = stand()
            if (fresh.ground !== null && fresh.routes.some((route) => route.from === from)) {
                linkPick = { ...emptyLinkPick, from, ground: fresh.ground }
            }
        }
    }

    function backLink() {
        if (!linking) return
        linkNotice = null
        applyLink(backLinkPick(linkPick, stand()))
    }

    function addLinkRoute() {
        if (!linking) return
        linkNotice = null
        applyLink(newLinkRoute(linkPick, stand()))
    }

    function changeLinkStart() {
        if (!linkPick.draft?.repeat) return
        const draft = linkPick.draft
        linkPick = { ...linkPick, stage: "start", draft: { ...draft, repeat: { ...linkPick.draft.repeat, start: null, levels: null } } }
    }
    function linkBandStart(index: number | null, band: number | null, layout: SlideData[]) {
        if (index === null || band === null || !layout[index]) return null
        let i = index
        const label = parseSection(sectionValue(layout[i], band)).label
        if (!label) return null
        while (i > 0 && layout[i].parent && parseSection(sectionValue(layout[i - 1], band)).label === label) i--
        return i
    }
    $: bandStart = linkBandStart(linkPick.from, linkPick.band, layoutSlides)
    function repeatBand() {
        if (bandStart === null) return
        if (!linkPick.draft) addLinkRoute()
        if (!linkPick.draft || linkPick.draft.repeat) return
        const now = stand()
        const result = pickLinkEnd(toggleLinkRepeat(linkPick), bandStart, now, linkPick.band)
        if (!result.error && result.pick.draft?.to === null) result.pick = setLinkDraft(result.pick, { exit: "next" }, now.layout)
        applyLink(result)
    }
    function copyLink(id: string) {
        const now = stand()
        const original = editLinkRoute(linkPick, id, now)
        if (original.error || !original.pick.draft) return applyLink(original)
        const draft = original.pick.draft
        const free = newLinkRoute(linkPick, now).pick.draft
        const when = free?.when ?? null
        const used = now.routes.some((r) => r.from === linkPick.from && !r.manual && !r.visit && r.when === when)
        linkPick = { ...original.pick, editId: null, draft: { ...draft, manual: (!free?.visit && used) || undefined, when: free?.visit ? null : used ? draft.when : when, visit: free?.visit, next: null, sourceLevels: used ? draft.sourceLevels : (free?.sourceLevels ?? null) } }
        linkNotice = null
    }

    // Dragging creates a draft only. The exit remains selectable until confirmed.
    let rangeDrag: { id: number; from: number; to: number; ground: string | null } | null = null
    let ignoreRangeClick = false
    function startRange(event: PointerEvent, i: number) {
        ignoreRangeClick = false
        if (!event.isPrimary || event.button !== 0 || linkPick.removing !== null || linkPick.draft) return
        const button = event.currentTarget as HTMLElement
        button.setPointerCapture(event.pointerId)
        rangeDrag = { id: event.pointerId, from: i, to: i, ground: stand().ground }
    }
    function moveRange(event: PointerEvent) {
        if (!rangeDrag || event.pointerId !== rangeDrag.id) return
        const local = tileAt(event.clientX, event.clientY)
        if (local >= 0) rangeDrag.to = title + local
        if (rangeDrag.to !== rangeDrag.from) {
            pointer = { x: event.clientX, y: event.clientY }
            edgeScroll()
        }
    }
    function finishRange(commit = false) {
        if (!rangeDrag) return
        const { from, to, ground } = rangeDrag
        rangeDrag = null
        stopScroll()
        if (!commit || from === to || !linking) return
        ignoreRangeClick = true
        const now = stand()
        if (!ground || now.ground !== ground || !samePages(now.layout, layoutSlides)) return refuseLink("stale")
        const start = Math.min(from, to),
            end = Math.max(from, to)
        let result = pickLinkSource(emptyLinkPick, end, now)
        if (!result.error && !result.pick.draft) result = newLinkRoute(result.pick, now)
        if (result.error) return applyLink(result)
        result = pickLinkEnd(toggleLinkRepeat(result.pick), start, now)
        if (!result.error && end + 1 < now.layout.length) result.pick = setLinkDraft(result.pick, { exit: "next" }, now.layout)
        applyLink(result)
    }

    function editLink(id: string) {
        if (!linking) return
        linkNotice = null
        applyLink(editLinkRoute(linkPick, id, stand()))
    }

    function convertLink(id: string) {
        if (!linking) return
        linkNotice = null
        applyLink(convertLinkRoute(linkPick, id, stand()))
    }

    function removeLink(id: string) {
        if (!linking) return
        linkNotice = null
        applyLink(askRemoveLinkRoute(linkPick, id, stand()))
    }

    function chooseLink(choice: RouteChoice) {
        if (!linking) return
        linkNotice = null
        linkPick = setLinkDraft(linkPick, choice, layoutSlides)
    }

    function toggleLinkLevelAt(end: "source" | "target" | "start", level: number) {
        if (!linking) return
        linkPick = toggleLinkLevel(linkPick, end, level, stand())
    }

    function toggleLinkRepeatNow() {
        if (!linking) return
        linkPick = toggleLinkRepeat(linkPick)
    }

    // Esc and Cancel: a removal asked about is forgotten, a rule being made is dropped, and a
    // source is let go of. The editor itself is left with Done.
    function cancelLinkSelection() {
        if (!linking) return
        applyLink(cancelLinkPick(linkPick, stand()))
    }

    // A click on the badge of a rule jumps through the player, which reads the show again at
    // that moment: a rule the copy of the view shows as the show no longer holds it jumps nowhere.
    function jumpRoute(event: MouseEvent, route: Route) {
        if (editing || linking) return
        player?.jump(event, route)
    }

    // The song of every page, named as the headings name it: read once per song, from its
    // first page, as every page of a song shares that name.
    function songNames(groups: number[][], layout: SlideData[], show: Show) {
        const names: string[] = []
        for (const group of groups) {
            const first = layout[group[0]]
            const name = first ? getGroupName({ show, showId }, first.id, show.slides[first.id]?.group, group[0]) : ""
            for (const page of group) names[page] = name === "." ? "" : name || ""
        }
        return names
    }

    // The song of the page a link lands on, named only where it is another song than the
    // one the link leaves: the heading above already names that one.
    function landingSong(from: number, to: number | null, names: string[]) {
        return to === null || names[from] === names[to] ? "" : (names[to] ?? "")
    }

    // A song that is gone from the layout is not browsed any longer.
    $: if (linking) keepLinkView(groups, index)
    function keepLinkView(groups: number[][], live: number) {
        if (!groups.some((group) => group.includes(linkTitle))) linkTitle = groups.find((group) => group.includes(live))?.[0] ?? -1
    }

    // The ground changes under a pick when a save or an undo moves a page, brings a link
    // back or sets a lock: the pick is dropped whole, never carried on, for the pages it
    // was made on are gone. Browsing to another song is no change of the ground, nor is
    // the copy of the same pages that the view brings after every change.
    $: if (linking) keepLinkGroundNow(linkGroundNow)
    function keepLinkGroundNow(ground: string | null) {
        const kept = keepLinkGround(linkPick, ground)
        if (kept === linkPick) return
        linkPick = kept
        refuseLink("stale")
    }

    // Drags over the thumbnails: press, move across tiles and rows, release.
    let pointerId: number | null = null
    let pointer: { x: number; y: number } | null = null
    let scrolling = 0

    function dragStart(event: PointerEvent, i: number) {
        if (event.button !== 0 || connecting) return
        try {
            ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
        } catch {
            // The pointer is gone already; the window still ends the drag.
        }
        pointerId = event.pointerId
        notice = null
        anchored = false
        selecting = true
        select(i, event.shiftKey)
    }

    function dragMove(event: PointerEvent) {
        if (!selecting || event.pointerId !== pointerId) return
        pointer = { x: event.clientX, y: event.clientY }
        const i = tileAt(event.clientX, event.clientY)
        if (i >= 0) select(title + i, true)
        edgeScroll()
    }

    function dragEnd(commit: boolean) {
        if (!selecting) return
        if (!commit) cancelDrag()
        else finishPick()
    }

    function tileAt(x: number, y: number) {
        const tile = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-slide-index]")
        return tile && detail?.contains(tile) ? Number(tile.dataset.slideIndex) - title : -1
    }

    // A drag held against the edge of the pane keeps scrolling it.
    function edgeScroll() {
        if (pointer && !scrolling && overflow(pointer)) scrolling = requestAnimationFrame(step)
    }
    function overflow(at: { x: number; y: number }) {
        const rect = detail?.getBoundingClientRect()
        if (!rect) return 0
        return at.y < rect.top + 32 ? -1 : at.y > rect.bottom - 48 ? 1 : 0
    }
    function step() {
        scrolling = 0
        if ((!selecting && !boundary && !rangeDrag) || !pointer) return
        const over = overflow(pointer)
        if (!over) return
        detail.scrollTop += over * 14
        const i = tileAt(pointer.x, pointer.y)
        if (selecting) {
            if (i >= 0) select(title + i, true)
        } else if (boundary && i >= 0) boundary.destination = i
        else if (rangeDrag && i >= 0) rangeDrag.to = title + i
        scrolling = requestAnimationFrame(step)
    }
    function stopScroll() {
        if (scrolling) cancelAnimationFrame(scrolling)
        scrolling = 0
        pointer = null
    }
    onDestroy(stopScroll)

    function boundaryStart(edge: BoundaryEdge) {
        if (!selectedRun) return
        notice = null
        pointer = null
        boundary = { edge, from: selectedRun.from, to: selectedRun.to, destination: edge === "start" ? selectedRun.from : selectedRun.to }
    }

    function boundaryMove(x: number, y: number) {
        if (!boundary) return
        pointer = { x, y }
        const i = tileAt(x, y)
        if (i >= 0 && i !== boundary.destination) boundary.destination = i
        edgeScroll()
    }

    // One release is one undo step. A refused move changes nothing.
    function boundaryEnd(commit: boolean) {
        if (!boundary) return
        stopScroll()
        const { edge, from, to, destination } = boundary
        const result = plan
        // `outline` is still the preview of this drag until the next update.
        const reach = outline
        boundary = null
        if (!commit) return
        if (result?.error) {
            if (result.error !== "locked") return reject([], result.error)
            // Never saved: the plan without locks only tells which pages the move would have touched.
            const source = edge === "start" ? from : to
            const touched = planSectionBoundary(song, level, source, edge, destination, [])
            return reject(lockedByBoundary(touched, lockedIndexes, source, reach, title), "locked")
        }
        const span = boundarySpan(from, to, edge, destination)
        if (!result || !save(absoluteEdits(result.edits, title))) return
        anchor = title + span.start
        last = title + span.end
        notice = null
    }

    // Task A stops the keys of an editing session before the window and hands
    // the original event over here, so nothing below can move an output.
    function editKeys(node: HTMLElement) {
        const listener = (event: Event) => {
            const original = (event as CustomEvent<KeyboardEvent>).detail
            if (original && handled(original)) original.preventDefault()
        }
        node.addEventListener("sectioneditkey", listener)
        return { destroy: () => node.removeEventListener("sectioneditkey", listener) }
    }

    function handled(event: KeyboardEvent) {
        if (!(editing || linking) || event.ctrlKey || event.metaKey || event.altKey || event.isComposing || event.keyCode === 229) return false
        if (get(activePopup) || get(contextActive) || get(topContextActive) || get(quickSearchActive) || get(guideActive)) return false
        const target = event.target instanceof HTMLElement ? event.target : null
        const control = target?.closest("select, textarea, input, [contenteditable]:not([contenteditable='false']), [role='combobox'], [role='listbox']")
        if (isTypingTarget(target) || control) return false
        // Space never scrolls the editor. A focused button keeps its own activation.
        if (event.key === " ") return !target?.closest("button, a, summary, [role='button'], [role='checkbox'], [role='option']")
        if (event.key === "Escape") return escape()
        if (event.key === "PageUp" || event.key === "PageDown") {
            if (detail) detail.scrollTop += (event.key === "PageUp" ? -1 : 1) * Math.max(40, detail.clientHeight - 70)
            return true
        }
        // The page link editor has no cursor: every other key ends here, so none can move an output.
        if (linking) return true
        if (selecting || boundary) return false
        const from = last >= 0 ? last - title : null
        const to = stepPosition(event.key, from, detailColumns, current.length)
        if (to === null) return false
        // Staying on the edge is still a handled key: the output must not move.
        if (to !== from) {
            select(title + to, event.shiftKey)
            anchored = false
            notice = null
            reveal(detail, title + to, detailColumns, width, detailHeight)
        }
        return true
    }

    // Esc cancels what is in progress first, the selection after it.
    function escape() {
        notice = null
        // A page link pick in progress goes first. The editor itself is left with Done.
        if (linking) {
            if (rangeDrag) {
                finishRange(false)
                return true
            }
            cancelLinkSelection()
            return true
        }
        if (boundary) {
            cancelDrag()
            return true
        }
        if (connecting) {
            connecting = false
            return true
        }
        if (selecting) {
            cancelDrag()
            return true
        }
        if (styling) {
            styling = false
            return true
        }
        if (anchored) {
            anchored = false
            return true
        }
        // An armed label goes first, whichever tool armed it, even above a selection made with the keys.
        if (paint) {
            paint = ""
            return true
        }
        if (anchor >= 0 || last >= 0) {
            anchor = last = -1
            return true
        }
        return true
    }

    let overview: HTMLDivElement
    let detail: HTMLDivElement
    let width = 0
    let height = 0
    let overviewHeight = 0
    let detailHeight = 0
    let preview: number | undefined
    $: split = preview ?? $slidesOptions.groupSplit
    // Leave room for two rows of 16:9 titles and their labels at normal zoom.
    $: titleWidth = Math.max(148, (height * 0.24 - 42) * (16 / 9))
    // The height of the title grid is read from the element whenever it is laid out, so
    // the divider steps from the size on screen. Svelte's own size binding reports
    // through an inner frame, which here reported once and then fell silent.
    function observe(node: HTMLElement) {
        const update = () => (overviewHeight = node.clientHeight)
        const observer = new ResizeObserver(update)
        observer.observe(node)
        update()
        return { destroy: () => observer.disconnect() }
    }
    $: detailColumns = $slidesOptions.groupColumns ?? (columns < 4 ? columns : Math.min(columns + 1, 10))
    $: marks = levels.map((l) => ({
        level: l,
        ...sectionMarks(
            song.map((slide) => sectionValue(slide, l)),
            detailColumns,
            title + 1,
            song,
            l
        )
    }))
    $: visible = marks.filter((m) => editing || m.runs.length)
    // The outer levels are drawn above the thumbnails and the inner level below them.
    // Each side stacks on its own, so no band or line reaches across a thumbnail.
    $: outer = visible.filter((m) => m.level > 0)
    $: inner = visible.filter((m) => m.level === 0)
    $: density = $slidesOptions.sectionDensity ?? 28
    $: outerRows = sectionRows(outer, detailColumns, current.length, density)
    $: innerRows = sectionRows(inner, detailColumns, current.length, density)
    $: liveMarks = visible.map((m) => m.bands[liveIndex - title]).filter(Boolean)
    // The levels and the groups are named here: a link that appears, goes, or lands on
    // another inner label has to reach the cues even while the live page stays the same.
    $: cues = leaving(liveIndex - title, visible, $dictionary.groups)
    // A cue that leaves from the next page is announced one page early. It is only a hint.
    $: upcoming = editing ? [] : leaving(liveIndex - title + 1, visible, $dictionary.groups)

    // Every rule of the layout as the copy of the view holds it, legacy, broken and conditional
    // ones, and the pages of every song that a rule may not be saved on. The arguments are
    // named here, so both follow the layout and the locks. They are what the view shows: a
    // step of the editor reads the show itself, which is a moment ahead of this copy.
    $: routes = routesOf(layoutSlides)
    $: linkLockedList = linkLockedPages(groups, layoutSlides, show.slides)
    $: linkLocked = new Set(linkLockedList)
    // The ground as the show holds it, read again whenever the view brings a new copy of
    // the layout: what tells a pick that the pages changed under it.
    $: linkGroundNow = linking ? liveGround(activeLayout, layoutSlides) : null
    // The step the editor bar and the panes say: the page a click chooses next, a rule that
    // is whole, or a removal that waits to be confirmed.
    $: linkAt = linkStep(linkPick)
    // The lane under the thumbnails of the song shown: what each page shows in it, and how
    // many lines every tile of a row reserves.
    $: lane = linkLane(routes, current, detailColumns)
    // A rule names the page it lands on, also in another song: the song, the section labels
    // and the text of every page, as long as there is a rule or a pick to name. The labels
    // come raw from the route helper, outermost first and without a "=".
    $: linkNames = linking || routes.length ? songNames(groups, layoutSlides, show) : []
    $: linkTexts = linking || routes.length ? layoutSlides.map((slide) => getSlideText(show.slides[slide.id])) : []
    $: linkLabels = linking || routes.length ? layoutSlides.map((slide) => routeTags(slide).map((tag) => sectionText(tag.label, $dictionary.groups))) : []
    // What the editor names: the source, the page the rule lands on, the page a repeat comes
    // back to, and the rules the source already has.
    $: linkSource = linking ? linkPage(linkPick.from, linkNames, linkTexts, linkLabels) : null
    $: linkTarget = linking ? linkPage(linkPick.draft?.to ?? null, linkNames, linkTexts, linkLabels) : null
    $: linkStart = linking ? linkPage(linkPick.draft?.repeat?.start ?? null, linkNames, linkTexts, linkLabels) : null
    $: linkRules = linking && linkPick.from !== null ? routesFrom(routes, linkPick.from).map((route) => ({ route, page: linkPage(route.to, linkNames, linkTexts, linkLabels) })) : []
    // What a rule may be conditional on and may enter, its preview, and the pages inside its
    // repeat that continue elsewhere: read from the copy of the view, which is what the editor shows.
    $: linkView = { layout: layoutSlides, locked: [], ground: "", routes, writable: false } as LinkStand
    $: linkPreviewNow = linking ? linkPreview(linkPick, linkView, (label) => sectionText(label, $dictionary.groups)) : null
    $: linkTagsOf = (index: number | null) => (index !== null && layoutSlides[index] ? routeTags(layoutSlides[index]) : [])
    $: linkTags = { source: linkTagsOf(linkPick.from), target: linkTagsOf(linkPick.draft?.to ?? null), start: linkTagsOf(linkPick.draft?.repeat?.start ?? null) }
    $: linkWhenOptions = linking && linkPick.from !== null ? whenTags(linkTagsOf(linkPick.from)).map((value) => ({ value, name: sectionText(value, $dictionary.groups), taken: linkRules.some(({ route }) => !route.manual && route.when === value && route.id !== linkPick.editId) })) : []
    $: linkNextOptions = nextTags(linkTarget ? linkTagsOf(linkTarget.index) : null, layoutTags(layoutSlides, routeTags)).map((value) => ({ value, name: sectionText(value, $dictionary.groups) }))
    $: linkCanConvert = firstPassOf(linkView, linkPick.from) !== null
    $: linkEscapes = linking && linkPick.from !== null && linkPick.draft?.repeat ? repeatEscapes(routes, linkPick.from, linkPick.draft.repeat.start, linkPick.draft.when) : []
    // Another song is shown from its first page.
    $: if (detail && linking) showFromTop(linkTitle)
    function showFromTop(song: number) {
        if (song === linkSeen) return
        linkSeen = song
        detail.scrollTop = 0
    }
    // The text of each page of the song, at its position inside the song.
    $: texts = song.map((slide) => getSlideText(show.slides[slide.id]))
    $: if (editing && !levels.includes(level)) level = 0
    $: zoomHint = translateText("show.group_zoom", $dictionary)

    // The caps of the inner band rise from the band towards the thumbnail by a length that
    // follows the width of the thumbnails and the density. The pane passes it down as
    // --inner-cap, for the caps, and with the clearance as --inner-gap, the room the marker
    // leaves above the band. --under counts that same room, so the lock of a locked page
    // stays in the corner of its thumbnail whatever the caps are.
    $: innerCap = innerCapLength(tileWidth, density)
    const innerClearance = 4 // between the tips of the inner caps and the thumbnail
    $: innerGap = innerCap + innerClearance

    // A dark swatch vanishes on the dark interface. Labels keep their chosen ink;
    // what has to stand out against the theme (lines, borders, hint text) is lifted.
    function darkInk(color: string) {
        return sectionContrast(color) === "#ffffff"
    }

    function zoom(value?: number) {
        $slidesOptions = { ...$slidesOptions, groupColumns: value }
    }

    // Only scroll the pane that needs to move. Avoid moving the title grid
    // on each lyric change, or scrolling the outer show and its header.
    $: if (overview && preview === undefined) reveal(overview, title, columns, width, overviewHeight)
    $: if (detail && preview === undefined && !editing && !linking) reveal(detail, index, detailColumns, width, detailHeight)
    $: if (detail && editing && title === editTitle) detail.scrollTop = 0
    async function reveal(pane: HTMLElement, target: number, ..._size: number[]) {
        await tick()
        if (target < 0) {
            pane.scrollTop = 0
            return
        }
        const item = pane.querySelector<HTMLElement>(`[data-slide-index="${target}"]`)
        if (!item) return
        const bounds = item.getBoundingClientRect()
        const viewport = pane.getBoundingClientRect()
        const inset = pane === detail ? 52 : 0
        if (bounds.top < viewport.top || bounds.height >= viewport.height - inset) pane.scrollTop += bounds.top - viewport.top
        else if (bounds.bottom > viewport.bottom - inset) pane.scrollTop += bounds.bottom - viewport.bottom + inset
    }
</script>

<svelte:window
    on:pointerup={() => dragEnd(true)}
    on:pointercancel={() => dragEnd(false)}
    on:blur={() => {
        finishRange(false)
        dragEnd(false)
    }}
/>

<!-- While page links are picked, the panes say what the next click on a page chooses. -->
<!-- The page that is live now, counted from one, is said here whatever song is browsed; a cached output is not the live page. -->
<div class="group-panes" use:editKeys data-section-editing={editing || linking ? "true" : undefined} data-page-link-pick={linking ? (linkAt === "confirm" ? linkPick.stage : linkAt) : undefined} data-live-page={liveIndex >= 0 ? liveIndex + 1 : undefined} bind:clientWidth={width} bind:clientHeight={height}>
    <div class="overview" bind:this={overview} use:observe style="grid-template-columns: repeat({columns}, minmax(0, 1fr));{split !== undefined ? 'flex-basis: ' + split + '%;max-height: 74%;' : ''}">
        {#each titles as i (i)}
            {@const slide = layoutSlides[i]}
            {#if show.slides[slide.id]}
                <div class="tile" class:current={i === title} data-slide-index={i} style="max-width: {titleWidth}px">
                    <Slide {showId} {show} slide={show.slides[slide.id]} {layoutSlides} layoutSlide={slide} index={i} color={slide.color} {endIndex} {columns} {altKeyPressed} centerPreview on:click={(e) => !editing && !linking && slideClick(e, i)} />
                    {#if editing}
                        <button class="pick" class:locked={!!show.slides[slide.id].locked} aria-label={show.slides[slide.id].group || String(i + 1)} disabled={show.slides[slide.id].locked} on:click={() => editGroup(i)}></button>
                    {:else if linking}
                        <!-- A title browses its song, a locked one too: only its pages refuse a link. -->
                        <button class="pick" class:linking class:chosen={i === linkTitle} aria-label={(show.slides[slide.id].group || String(i + 1)) + " · " + translateText("show.page_link_browse", $dictionary)} aria-pressed={i === linkTitle} title={translateText("show.page_link_browse", $dictionary)} on:click={() => browseLinks(i)}></button>
                    {/if}
                </div>
            {/if}
        {/each}
    </div>
    <div class="group-heading" class:narrow={width < 680} class:tiny={width < 420}>
        <strong>{name === "." ? "" : name}</strong>
        <span>{title + 1} – {current[current.length - 1] + 1}</span>
        {#if liveMarks.length && !editing && !linking}
            <div class="live-label">
                {#each liveMarks as liveMark, l (l)}<SectionMark mark={liveMark} {styles} compact />{/each}
            </div>
        {/if}
        {#if !editing && !linking}
            {#each cues as cue}
                {@const ink = sectionStyle(cue.label, styles).color}
                {@const repeated = !!sectionLinkInnerText(cue, $dictionary.groups)}
                <!-- The full text is the accessible name: a narrow heading may show the jump, the page and the inner label only. -->
                <button class="cue" class:tagged={!!cue.type} class:redundant={!repeated} data-dark={darkInk(ink) ? "true" : undefined} style="--ink:{ink};--contrast:{sectionContrast(ink)}" title={getSlideText(show.slides[song[cue.to].id])} aria-label={sectionLinkText(cue, $dictionary.groups)} on:click={(e) => slideClick(e, title + cue.to)}>
                    <span class="names">
                        <span class="name">{sectionText(cue.label, $dictionary.groups)}</span>
                        {#if cue.destination}
                            <span class="arrow">→</span>
                            <span class="name">{sectionText(cue.destination, $dictionary.groups)}</span>
                        {/if}
                    </span>
                    {#if cue.destination}
                        <span class="target"><span class="sep">· </span><span class="jump">→ </span>{cue.page}</span>
                    {:else}
                        <span class="target">→ {cue.page}</span>
                    {/if}
                    {#if cue.type}<span class="type">· {cue.type}</span>{/if}
                </button>
            {/each}
            {#each upcoming as cue}
                {@const ink = sectionStyle(cue.label, styles).color}
                {@const repeated = !!sectionLinkInnerText(cue, $dictionary.groups)}
                {@const text = translateText("show.section_next", $dictionary) + " " + sectionLinkText(cue, $dictionary.groups)}
                <b class="cue-upcoming" class:tagged={!!cue.type} class:redundant={!repeated} role="status" data-dark={darkInk(ink) ? "true" : undefined} style="--ink:{ink};--contrast:{sectionContrast(ink)}" title={getSlideText(show.slides[song[cue.to].id])} aria-label={text}>
                    <span class="names">
                        <i><T id="show.section_next" /></i>
                        <span class="name">{sectionText(cue.label, $dictionary.groups)}</span>
                        {#if cue.destination}
                            <span class="arrow">→</span>
                            <span class="name">{sectionText(cue.destination, $dictionary.groups)}</span>
                        {/if}
                    </span>
                    {#if cue.destination}
                        <span class="target"><span class="sep">· </span><span class="jump">→ </span>{cue.page}</span>
                    {:else}
                        <span class="target">→ {cue.page}</span>
                    {/if}
                    {#if cue.type}<span class="type">· {cue.type}</span>{/if}
                </b>
            {/each}
        {/if}
        <GroupDivider {height} {overviewHeight} bind:preview />
        <select class="density" aria-label={translateText("show.section_density", $dictionary)} title={translateText("show.section_density", $dictionary)} value={density} on:change={(e) => ($slidesOptions = { ...$slidesOptions, sectionDensity: Number(e.currentTarget.value) })}>
            <option value={22}><T id="show.section_compact" /></option>
            <option value={28}><T id="show.section_standard" /></option>
            <option value={34}><T id="show.section_spacious" /></option>
        </select>
        <div class="zoom" title={zoomHint}>
            <button disabled={detailColumns >= 10} aria-label={translateText("actions.zoomOut", $dictionary)} on:click={() => zoom(detailColumns + 1)}>−</button>
            <button aria-label={translateText("actions.resetZoom", $dictionary)} on:click={() => zoom()}>{detailColumns}</button>
            <button disabled={detailColumns <= 2} aria-label={translateText("actions.zoomIn", $dictionary)} on:click={() => zoom(detailColumns - 1)}>+</button>
        </div>
        <button class="toggle" aria-pressed={editing} disabled={locked || !!linkPick.draft || linkPick.removing !== null} on:click={() => editGroup(editing ? null : title)}>
            {#if editing}<T id="show.section_done" />{:else}<T id="show.section_labels" />{/if}
        </button>
        <!-- Page links are picked in their own editor. The button is that mode, on or off: it keeps its name, a
             pressed state marks it as chosen, its tooltip says what a press does now, and while the editor is open
             a press ends it, whatever song is browsed. The one primary button is the editor's own Done. -->
        <button class="toggle mode" data-page-link-mode aria-pressed={linking} disabled={(!linking && isLocked) || !!linkPick.draft || linkPick.removing !== null} title={translateText(linking ? "show.page_link_done" : "show.page_link_mode", $dictionary)} on:click={toggleLinks}>
            <T id="show.page_link_mode" />
        </button>
        {#if current.includes(liveIndex)}
            <span class="progress" style="--output: {activeSlides[liveIndex]?.color || 'var(--secondary)'}">▶ {liveIndex - title + 1} / {current.length}</span>
        {/if}
    </div>
    <!-- The route player is mounted once, whatever else is open: what it holds is kept for the
         session. While pages are labelled or routes are picked it is hidden and inert. It is told
         the page that is live, and none where only a cached output is shown. -->
    <PageRoutePlayer bind:this={player} {showId} {activeLayout} {layoutSlides} {routes} {liveIndex} editing={editing || linking} {slideClick} bind:recommended bind:laps />
    {#if editing}
        <SectionToolbar indexes={selection} {selectedLabel} {level} {levels} {setLevel} {addLevel} {targets} {runs} {styles} {updateStyle} {customLabels} {title} {tool} {setTool} {notice} {dragStatus} apply={choose} join={applyJoin} bind:paint bind:connecting bind:styling canLink={destinations.length > 0} {deselect} single={!!selectedRun} />
    {:else if linking}
        <PageLinkEditor
            {bandStart}
            {repeatBand}
            changeStart={changeLinkStart}
            {layoutSlides}
            {routes}
            editingId={linkPick.editId}
            songStart={title}
            duplicate={copyLink}
            step={linkAt}
            source={linkSource}
            target={linkTarget}
            start={linkStart}
            draft={linkPick.draft}
            preview={linkPreviewNow}
            removing={linkPick.removing}
            rules={linkRules}
            tags={linkTags}
            options={{ when: linkWhenOptions, next: linkNextOptions }}
            canConvert={linkCanConvert}
            escapes={linkEscapes}
            notice={linkNotice}
            add={addLinkRoute}
            edit={editLink}
            convert={convertLink}
            remove={removeLink}
            confirm={confirmLink}
            back={backLink}
            cancel={cancelLinkSelection}
            done={closeLinks}
            choose={chooseLink}
            toggleLevel={toggleLinkLevelAt}
            toggleRepeat={toggleLinkRepeatNow}
        />
    {/if}
    <div class="detail" bind:this={detail} bind:clientWidth={detailWidth} bind:clientHeight={detailHeight} data-boundary-error={boundary && plan?.error ? "true" : undefined} style="--inner-cap:{innerCap}px;--inner-gap:{innerGap}px;grid-template-columns: repeat({detailColumns}, minmax(0, 1fr));">
        {#each current as i, position (i)}
            {@const slide = layoutSlides[i]}
            {#if show.slides[slide.id]}
                {@const ghost = previews[position] || { kind: "", ink: "", name: "" }}
                {@const pageLocked = !!show.slides[slide.id].locked || (linking && linkLocked.has(i))}
                {@const bandRow = Math.floor(position / detailColumns)}
                {@const cell = lane.cells[position]}
                {@const under = (inner.length ? innerGap + innerRows[bandRow][0].space + density : 0) + lane.rows[bandRow] * linkLaneHeight}
                {@const layer = {
                    position,
                    styles,
                    locked: pageLocked,
                    editing,
                    pickable: linking,
                    level,
                    tool,
                    connecting,
                    selection,
                    selectedRun,
                    ghost,
                    refused: !!(boundary && plan?.error),
                    lead,
                    handles,
                    title,
                    live: liveIndex,
                    texts,
                    slideClick,
                    selectBand: linking ? pickLinkBand : selectBand,
                    boundaryStart,
                    boundaryMove,
                    boundaryEnd,
                    actions,
                    placement,
                    joined,
                    canLink: destinations.length > 0,
                    canJoin: targets.length > 0,
                    compact: placement.max < 320,
                    toggle: toggleStyle,
                    link: startLink,
                    join: () => applyJoin(),
                    clear: () => applyLabel(),
                    close: closeActions,
                    sized: actionsSized
                }}
                <!-- The lock of a locked page sits in the corner of the thumbnail, above the inner bands and above the lane of the page links. -->
                <div class="tile" data-slide-index={i} aria-current={i === liveIndex ? "true" : undefined} style="--under:{under}px">
                    {#if outer.length}
                        <div class="marker outer" style="--band-height:{density}px">
                            {#each outerRows[bandRow] as row, r (r)}
                                <SectionLayer {...layer} {row} depth={r} innerTag={landingTag(row, position, inner, $dictionary.groups)} />
                            {/each}
                        </div>
                    {/if}
                    <Slide {showId} {show} slide={show.slides[slide.id]} {layoutSlides} layoutSlide={slide} index={i} color={slide.color} output={activeSlides[i]} active={!!activeSlides[i]} {endIndex} columns={detailColumns} icons {altKeyPressed} centerPreview on:click={(e) => !editing && !linking && slideClick(e, i)} />
                    {#if inner.length}
                        <div class="marker inner" style="--band-height:{density}px">
                            <SectionLayer {...layer} row={innerRows[bandRow][0]} inner />
                        </div>
                    {/if}
                    {#if lane.rows[bandRow]}
                        <!-- Page routes have a lane of their own under the bands. A row reserves as many lines as its fullest tile
                             needs, and every tile of the row reserves them all: the thumbnails of the row stay level, and no badge
                             covers a lyric, a lock, a band or an arrow. The rules that land come first, then those that leave, one badge each. -->
                        <div class="link-lane" style="height:{lane.rows[bandRow] * linkLaneHeight}px" data-page-link-lane={cell ? (cell.sources.length ? "source" : "target") : "empty"} data-page-link-source={cell?.sources.length ? "true" : undefined} data-page-link-target={cell?.arrivals.length ? "true" : undefined}>
                            {#each cell?.arrivals ?? [] as route, r (route.id + ":" + r)}
                                <div class="lane-row"><PageLink kind="target" {route} {layoutSlides} tagsOf={routeTags} editing={editing || linking} preview={linkTexts[i] ?? ""} live={i === liveIndex} /></div>
                            {/each}
                            {#each cell?.sources ?? [] as route, r (route.id + ":" + r)}
                                <div class="lane-row"><PageLink kind="source" {route} {layoutSlides} tagsOf={routeTags} editing={editing || linking} preview={route.to === null ? "" : (linkTexts[route.to] ?? "")} songName={landingSong(i, route.to, linkNames)} live={i === liveIndex} recommended={recommended?.id === route.id && recommended.from === i} lap={laps[route.id] ?? 0} on:jump={(e) => jumpRoute(e.detail, route)} /></div>
                            {/each}
                        </div>
                    {/if}
                    {#if editing}
                        {@const eligible = connecting && destinations.some((run) => run.from <= position && run.to >= position)}
                        <button
                            class="pick"
                            class:eligible
                            class:locked={pageLocked}
                            class:painting={!!armed}
                            class:erasing={tool === "erase"}
                            aria-label={String(i + 1)}
                            aria-pressed={selection.includes(i)}
                            disabled={pageLocked || (connecting && !eligible)}
                            on:pointerdown={(e) => dragStart(e, i)}
                            on:pointermove={dragMove}
                            on:pointerup={() => dragEnd(true)}
                            on:pointercancel={() => dragEnd(false)}
                            on:lostpointercapture={() => dragEnd(false)}
                            on:pointerenter={(e) => {
                                if (selecting && e.buttons === 1) select(i, true)
                            }}
                            on:click={(e) => {
                                if (connecting) pickDestination(i)
                                else if (!e.detail) {
                                    select(i, e.shiftKey)
                                    selecting = true
                                    finishPick()
                                }
                            }}
                        ></button>
                    {:else if linking}
                        <!-- A click picks the exact page, labelled or not. A locked page picks nothing, wherever its song lies. -->
                        <!-- The source, the page the rule lands on and the page a repeat comes back to are marked, each its own way. -->
                        <button
                            class="pick"
                            class:linking
                            class:locked={pageLocked}
                            class:chosen={i === linkPick.from}
                            class:replacing={i !== linkPick.from && i === linkPick.draft?.to}
                            class:returning={i !== linkPick.from && i === linkPick.draft?.repeat?.start}
                            aria-label={translateText("show.page_link_pick_hint", $dictionary) + " " + (i + 1)}
                            aria-pressed={i === linkPick.from}
                            disabled={pageLocked}
                            class:inrange={rangeDrag && i >= Math.min(rangeDrag.from, rangeDrag.to) && i <= Math.max(rangeDrag.from, rangeDrag.to)}
                            on:pointerdown={(e) => startRange(e, i)}
                            on:pointermove={moveRange}
                            on:pointerup={() => finishRange(true)}
                            on:pointercancel={() => finishRange(false)}
                            on:lostpointercapture={() => finishRange(false)}
                            on:click={(e) => {
                                if (!ignoreRangeClick || !e.detail) pickLinkPage(i)
                                ignoreRangeClick = false
                            }}
                        ></button>
                    {/if}
                </div>
            {/if}
        {/each}
    </div>
</div>

<style>
    .group-panes {
        height: calc(100% - 30px);
        display: flex;
        flex-direction: column;
    }
    .overview,
    .detail {
        align-content: flex-start;
        overflow-y: auto;
        overflow-anchor: none;
        padding: 5px;
    }
    .group-panes[data-page-link-pick] .overview {
        max-height: 26% !important;
    }
    .overview {
        display: grid;
        justify-items: center;
        flex: 0 0 auto;
        max-height: 48%;
    }
    .detail {
        display: grid;
        flex: 1;
        padding-bottom: 60px;
    }
    .tile {
        position: relative;
        display: flex;
        flex-direction: column;
        width: 100%;
        padding: 2px;
    }
    .marker {
        position: relative;
        display: flex;
        flex-direction: column;
    }
    /* The room between a band and its thumbnail is where the caps end: 8px of it, leaving a clear gap. */
    .marker.outer {
        padding-bottom: 12px;
    }
    /* Below the thumbnail the caps rise by --inner-cap, which follows the width of the
       thumbnails; the room is that and the same clear 4px. */
    .marker.inner {
        padding-top: var(--inner-gap);
    }
    /* The tile of the live page, pointed at from whichever side has bands. */
    .tile[aria-current="true"] .marker::after {
        content: "";
        position: absolute;
        inset-inline-start: 50%;
        border-inline: 5px solid transparent;
        border-top: 7px solid var(--secondary);
        bottom: 2px;
    }
    .tile[aria-current="true"] .marker.inner::after {
        top: 2px;
        bottom: auto;
        border-top: 0;
        border-bottom: 7px solid var(--secondary);
    }
    /* --line is what has to stand out against the heading itself: the label keeps
       its chosen ink, and a dark swatch is lifted towards the theme text. */
    .group-heading .cue,
    .group-heading .cue:hover {
        --line: var(--ink);
        /* A grid, not a flex row: the names have a column of their own that may close
           entirely, so a cue can never be narrower than the page and the inner label. */
        display: inline-grid;
        grid-template-columns: minmax(0, max-content) max-content max-content;
        align-items: center;
        overflow: hidden;
        min-width: min-content;
        max-width: max(20%, 5em);
        background: var(--ink);
        color: var(--contrast);
        font-weight: bold;
        box-shadow: inset 0 0 0 1px var(--line);
    }
    .group-heading .cue[data-dark],
    .group-heading .cue-upcoming[data-dark] {
        --line: color-mix(in srgb, var(--ink) 40%, var(--text));
    }
    /* The outer names give way, cut cleanly; the page and the inner label never do. */
    .group-heading .cue .names,
    .group-heading .cue-upcoming .names {
        display: flex;
        align-items: center;
        gap: 4px;
        min-width: 0;
        overflow: hidden;
        padding-inline-end: 4px;
    }
    .group-heading .cue .name {
        flex: 0 1 auto;
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
    }
    .group-heading .cue .arrow,
    .group-heading .cue-upcoming .arrow,
    .group-heading .cue-upcoming i {
        flex: 0 0 auto;
    }
    /* Each keeps its own column, whether or not the names are shown. */
    .group-heading .cue .target,
    .group-heading .cue-upcoming .target {
        grid-column: 2;
    }
    .group-heading .cue .type,
    .group-heading .cue-upcoming .type {
        grid-column: 3;
        padding-inline-start: 4px;
    }
    .group-heading .cue.redundant .type,
    .group-heading .cue-upcoming.redundant .type {
        display: none;
    }
    /* A cue that names an inner label needs the room for it. */
    .group-heading .cue.tagged {
        max-width: max(30%, 8em);
    }
    .group-heading .cue-upcoming.tagged {
        max-width: max(34%, 9em);
    }
    /* Shown instead of the separator once the labels are hidden. */
    .group-heading .cue .jump,
    .group-heading .cue-upcoming .jump {
        display: none;
    }
    .group-heading .cue span {
        opacity: 1;
    }
    /* The cue ahead is announced one page early, as a dashed outline and not as the jump itself. */
    .group-heading .cue-upcoming {
        --line: var(--ink);
        display: inline-grid;
        grid-template-columns: minmax(0, max-content) max-content max-content;
        align-items: center;
        min-width: min-content;
        max-width: max(22%, 5.5em);
        padding: 0 6px;
        border: 1px dashed var(--line);
        border-radius: 4px;
        background: color-mix(in srgb, var(--ink) 12%, transparent);
        color: var(--line);
        font-size: 0.9em;
        font-weight: 600;
        white-space: nowrap;
    }
    /* Its names are cut cleanly with an ellipsis, as the ones of the cue are. */
    .group-heading .cue-upcoming .name {
        flex: 0 1 auto;
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
    }
    .group-heading .cue-upcoming span {
        opacity: 1;
    }
    .cue-upcoming i {
        font-style: normal;
        opacity: 0.8;
    }
    /* The target number is the point of the hint: it never gives way to a label. */
    .group-heading .cue-upcoming .target {
        overflow: visible;
        padding: 0 4px;
        border-radius: 3px;
        background: var(--ink);
        color: var(--contrast);
        box-shadow: 0 0 0 1px var(--line);
        font-variant-numeric: tabular-nums;
    }
    .group-heading.narrow .cue-upcoming i {
        display: none;
    }
    /* Narrow: the cues may take more of the heading, so labels are cut cleanly and never sliced. */
    .group-heading.narrow .cue {
        max-width: max(36%, 5em);
    }
    .group-heading.narrow .cue-upcoming {
        max-width: max(36%, 5.5em);
    }
    .group-heading.narrow .cue.tagged {
        max-width: max(44%, 8em);
    }
    .group-heading.narrow .cue-upcoming.tagged {
        max-width: max(48%, 9em);
    }
    /* Tiny: both cues shrink to the jump, its number and the inner label. The outer
       names go with their column; the full text stays as the accessible name. */
    .group-heading.tiny .cue .names,
    .group-heading.tiny .cue .sep,
    .group-heading.tiny .cue-upcoming .names,
    .group-heading.tiny .cue-upcoming .sep {
        display: none;
    }
    .group-heading.tiny .cue .jump,
    .group-heading.tiny .cue-upcoming .jump {
        display: inline;
    }
    /* The cues keep the page and the inner label, so a tiny heading gives up its
       air and its title first. The progress is the last thing to be cut. */
    .group-heading.tiny {
        gap: 6px;
        padding-inline: 6px;
    }
    .group-heading.tiny .progress {
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
    }
    /* With the outer names gone, the jump keeps the page and the inner label it lands on. */
    .group-heading.tiny .cue.redundant .type,
    .group-heading.tiny .cue-upcoming.redundant .type {
        display: inline;
    }
    .group-heading.tiny .cue.tagged {
        max-width: max(40%, 5em);
    }
    .group-heading.tiny .cue-upcoming.tagged {
        max-width: max(40%, 5.5em);
    }
    .density {
        font: inherit;
        color: inherit;
        background: var(--primary-lighter);
        border: 0;
        border-radius: 5px;
        padding: 4px;
    }
    .pick {
        position: absolute;
        inset: 0;
        z-index: 5;
        background: transparent;
        border: 0;
        cursor: pointer;
        /* A horizontal drag selects, a vertical one still scrolls the pane. */
        touch-action: pan-y;
    }
    .pick.painting {
        cursor: crosshair;
        touch-action: none;
    }
    .pick.erasing {
        cursor: cell;
        touch-action: none;
    }
    .pick.locked:disabled {
        cursor: not-allowed;
    }
    /* A locked page refuses every change, so it is marked before anything is tried.
       It sits in the corner of the thumbnail, above the inner bands. */
    .pick.locked::before {
        content: "";
        position: absolute;
        right: 6px;
        bottom: calc(6px + var(--under, 0px));
        width: 8px;
        height: 7px;
        transform: translateY(-5px);
        border: 2px solid rgb(240 240 255 / 80%);
        border-bottom: 0;
        border-radius: 5px 5px 0 0;
    }
    .pick.locked::after {
        content: "";
        position: absolute;
        right: 6px;
        bottom: calc(6px + var(--under, 0px));
        width: 14px;
        height: 11px;
        border-radius: 2px;
        background: rgb(240 240 255 / 80%);
        box-shadow: 0 0 0 1px rgb(16 25 38 / 70%);
    }
    .pick.eligible {
        border-radius: 6px;
        box-shadow: inset 0 0 0 2px var(--accent);
        background: color-mix(in srgb, var(--accent) 10%, transparent);
    }
    .pick.eligible:hover {
        background: color-mix(in srgb, var(--accent) 24%, transparent);
    }
    .pick:hover {
        box-shadow: inset 0 0 0 2px var(--accent);
    }
    .pick[aria-pressed="true"] {
        border-radius: 5px;
        box-shadow: inset 0 0 0 2px var(--accent);
        background: color-mix(in srgb, var(--accent) 9%, transparent);
    }
    /* While page links are picked, every page that may be chosen answers the pointer.
       The chosen source is marked, and so is the target a replacement takes over from. */
    .pick.linking.inrange {
        background: color-mix(in srgb, var(--accent) 24%, transparent);
        box-shadow: inset 0 0 0 3px var(--accent);
    }
    .pick.linking {
        cursor: pointer;
    }
    .pick.chosen {
        border-radius: 5px;
        box-shadow: inset 0 0 0 2px var(--accent);
        background: color-mix(in srgb, var(--accent) 12%, transparent);
    }
    .pick.chosen:hover {
        background: color-mix(in srgb, var(--accent) 22%, transparent);
    }
    .pick.replacing {
        outline: 2px dashed var(--accent);
        outline-offset: -4px;
    }
    /* The page a repeat comes back to is marked apart from the page the rule lands on. */
    .pick.returning {
        outline: 2px dotted var(--accent);
        outline-offset: -4px;
    }
    /* Page routes get a lane of its own under the bands, outside every marker. A row shows
       as many lines as its fullest tile needs, and every tile of that row keeps the same
       height. Each line follows the width of its tile: what a badge shows gives way, and
       never the grid. */
    .link-lane {
        flex: 0 0 auto;
        display: flex;
        flex-direction: column;
        justify-content: center;
        min-width: 0;
        overflow: hidden;
    }
    .link-lane > .lane-row {
        display: flex;
        align-items: center;
        flex: 0 0 auto;
        gap: 2px;
        height: 24px;
        min-width: 0;
        overflow: hidden;
    }
    .tile > :global(.main) {
        width: 100% !important;
    }
    /* The song being shown, among the titles above. Nothing else shares this class. */
    .overview .tile.current {
        background: var(--secondary-opacity);
        box-shadow: inset 0 -3px var(--secondary);
    }

    .group-heading {
        display: flex;
        align-items: center;
        gap: 12px;
        flex-shrink: 0;
        padding: 4px 12px;
        background: var(--primary-darker);
        border-block: 1px solid var(--primary-lighter);
        font-size: 0.9em;
        font-variant-numeric: tabular-nums;
    }
    .live-label {
        display: flex;
        gap: 6px;
        min-width: 0;
        max-width: 24%;
    }
    .zoom {
        display: flex;
        border-radius: 6px;
        overflow: hidden;
        gap: 1px;
    }
    .zoom button {
        min-width: 28px;
        border-radius: 0;
    }
    .group-heading button {
        background: var(--primary-lighter);
        color: inherit;
        font: inherit;
        border: none;
        border-radius: 4px;
        padding: 4px 8px;
        cursor: pointer;
        white-space: nowrap;
    }
    .group-heading button:hover {
        background: color-mix(in srgb, var(--primary-lighter) 85%, var(--text));
    }
    .group-heading button:disabled {
        opacity: 0.45;
        cursor: default;
    }
    .toggle[aria-pressed="true"] {
        background: var(--accent);
        color: #101926;
        font-weight: 600;
    }
    /* Done keeps its dark text, so it also needs a light background while hovered. */
    .group-heading .toggle[aria-pressed="true"]:hover {
        background: color-mix(in srgb, var(--accent) 75%, #ffffff);
        color: #101926;
    }
    /* The page link mode is a mode, not the action that ends it: on, it is marked as chosen and keeps both its
       name and its ink. Done, the one primary button, is the editor's own. */
    .toggle.mode[aria-pressed="true"],
    .group-heading .toggle.mode[aria-pressed="true"]:hover {
        background: color-mix(in srgb, var(--accent) 16%, var(--primary-lighter));
        color: inherit;
        box-shadow: inset 0 0 0 1px var(--accent);
    }
    strong {
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
    }
    span {
        opacity: 0.75;
        white-space: nowrap;
    }
    .progress {
        opacity: 1;
        margin-inline-start: auto;
        font-weight: bold;
        border-inline-start: 3px solid var(--output);
        padding-inline-start: 8px;
    }
    .group-heading.narrow .live-label,
    .group-heading.narrow .density {
        display: none;
    }
    .group-heading.narrow > span:not(.progress) {
        display: none;
    }
    .group-heading.tiny .zoom {
        display: none;
    }
</style>
