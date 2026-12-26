<script lang="ts">
    import { dictionary } from "../../stores"
    import { translateText } from "../../utils/language"
    import T from "../helpers/T.svelte"
    import { sectionText } from "./groupLayout"
    import { endingOptions, endingSteps, endingIndex } from "./routeEnding"
    import { validEnding, endingPage, exitPage, type Ending, endsRoute, staysHere, type Route } from "./pageRoutes"
    import type { SlideData } from "../../../types/Show"
    import RouteTrace from "./RouteTrace.svelte"
    import { suggestPass } from "./routePreview"
    import { passOrder, type RouteChoice } from "./pageLinkEditor"
    import { parseTotal, whole, type LinkDraft, type LinkPage, type LinkPreview, type LinkStep, type LinkTag } from "./pageLinkEditor"
    import { pageList } from "./sectionEditor"

    // The bar of the route editor, under the heading of the song. It says what the next click
    // on a page chooses, shows the rule being made as it stands and the rules the chosen
    // source already has, and holds the choices of a rule: when it applies, what it enters,
    // which tags either end shows and the repeat. Nothing is saved here: the editor above
    // plans a whole rule, and writes it as one history entry when it is confirmed.
    export let routes: Route[]
    export let layoutSlides: SlideData[]
    export let editingId: string | null
    export let songStart: number
    export let changeStart: () => void
    export let bandStart: number | null
    export let repeatBand: () => void
    export let duplicate: (id: string) => void
    export let step: LinkStep // what the bar says about the step in progress
    export let source: LinkPage | null // the chosen source page
    export let target: LinkPage | null // where the rule lands, or where it leaves to once a repeat is sung
    export let start: LinkPage | null // where a repeat comes back to
    export let draft: LinkDraft | null // the rule being made; null while the rules of the source are listed
    export let preview: LinkPreview | null // the same, as the editor names it
    export let removing: string | null // the rule a pressed Remove asks about, by its id
    export let rules: { route: Route; page: LinkPage | null }[] // the rules of the chosen source
    export let tags: { source: LinkTag[]; target: LinkTag[]; start: LinkTag[] } // the tags of each page, outermost first
    export let options: { when: { value: string; name: string; taken: boolean }[]; next: { value: string; name: string }[] } // what the rule may be conditional on, and enter
    export let canConvert = false // the page carries a first pass a legacy link can be made a rule for
    export let escapes: number[] = [] // pages inside the repeat that continue elsewhere by a rule of their own
    export let notice: { kind: string; text: string } | null = null // an explicit refusal
    export let add: () => void
    export let edit: (id: string) => void
    export let convert: (id: string) => void
    export let remove: (id: string) => void
    export let confirm: () => void
    export let back: () => void
    export let cancel: () => void
    export let done: () => void
    export let choose: (choice: RouteChoice) => void
    export let toggleLevel: (end: "source" | "target" | "start", level: number) => void
    export let toggleRepeat: () => void

    // A word of the dictionary, with its $1, $2… replaced.
    $: t = (key: string, values: string[] = []) => translateText("show." + key, $dictionary, values)

    $: label = t("page_link_editor")
    $: cancelHint = t("page_link_cancel")
    $: doneHint = t("page_link_done")
    $: convertHint = canConvert ? t("route_convert_hint") : t("route_convert_none")

    // What the bar says of the step in progress: a refusal first, then what the next click chooses.
    $: state = notice ? notice.text : step === "delete" ? t("route_remove_ask") : step === "confirm" ? t("route_ready") : !source ? t("route_selection") : !draft ? t("route_list") : step === "start" ? t("route_pick_start") : draft.repeat && start ? t("route_pick_exit") : t("page_link_pick_target")

    // The full name of a page is its accessible name and its tooltip: a narrow bar cuts the visible one.
    function describe(page: LinkPage) {
        return [page.name, page.labels.join(" › "), page.text].filter(Boolean).join(" · ")
    }

    // The song a chip names: the first chip does, and the next only where it is another song, so
    // that one song is not said three times. The full name of every page stays in its tooltip.
    function song(page: LinkPage | null, before: LinkPage | null) {
        return page && (!before || page.name !== before.name) ? page.name : ""
    }

    const positions = ["section", "page", "step", "manual"] as const
    const afterActions = ["song", "hold", "linear", "clear"] as const
    const actions = ["coda", "linear", "finish", "song", "hold", "clear"] as const
    function destination(r: LinkDraft, page: string | undefined, tr: typeof t) {
        if (endsRoute(r.exit)) return tr("route_end_" + r.exit) + (page && !staysHere(r.exit) ? " → #" + page : "")
        return page ? "→ #" + page : tr("page_link_missing")
    }
    // What a rule of the source comes to, in a few words: its condition, its repeat and where it lands.
    let showTrace = false
    let showTags = false
    function summary(route: Route, page: LinkPage | null, tr: typeof t, names: Record<string, string> | undefined) {
        const trigger = route.visit ? tr("route_visit_n", [String(route.visit)]) : route.when ? sectionText(route.when, names) : route.legacy ? tr("route_legacy") : route.manual ? "" : tr("route_all")
        const range = route.repeat && route.repeat.start !== null ? repeatText(route.from, route.repeat.start, route.repeat.total, tr, route.continuous) : ""
        const next = route.next ? tr("route_next") + " " + sectionText(route.next, names) : ""
        return [route.manual ? tr("route_manual") : "", trigger, range, destination(route, page?.number, tr), next].filter(Boolean).join(" · ")
    }
    function repeatText(end: number, begin: number, total: number, tr: typeof t, continuous = false) {
        if (continuous) return "#" + (begin + 1) + "–" + (end + 1) + " ↻ " + tr("route_until")
        return end === begin ? tr("route_repeat_one", [String(end + 1), String(total)]) : tr("route_repeat_text", [String(begin + 1), String(end + 1), String(total)])
    }
    $: startIndex = source ? source.index : songStart
    $: other = rules.map((r) => r.route).filter((r) => r.id !== editingId && !r.manual)
    $: conflict = draft && !draft.manual && other.some((r) => (r.visit || null) === (draft?.visit || null) && r.when === draft?.when)
    $: unconditional = !other.length ? t("route_all") : t("route_default")
    $: suggestion = draft && !draft.next && !endsRoute(draft.exit) ? suggestPass(layoutSlides, startIndex, draft.to, draft.when) : null
    $: freeVisit = Array.from({ length: other.length + 1 }, (_, i) => i + 1).find((n) => !other.some((r) => r.visit === n)) || 1
    $: presets = options.when.filter((o) => passOrder(o.value) !== null)
    $: custom = options.when.filter((o) => passOrder(o.value) === null && (o.value.startsWith("custom:") || o.value === draft?.when))
    $: visitBad = draft?.visit !== undefined && (!Number.isSafeInteger(draft.visit) || draft.visit < 1)
    let end: Ending | undefined
    $: end = draft?.ending
    $: to = draft?.to ?? null
    $: optionsEnd = endingOptions(layoutSlides, to ?? -1)
    $: stepsEnd =
        draft?.exit === "coda" && to !== null
            ? endingSteps(
                  layoutSlides,
                  routes,
                  { ...draft, id: editingId || "preview", from: startIndex },
                  [1, 2, 3].map((n) => "custom:" + t("section_repeat_" + n))
              )
            : []
    $: endIndex = end ? endingIndex(end, optionsEnd.bands, stepsEnd) : -1
    $: last = end ? endingPage(layoutSlides, to, end) : null
    $: invalidEnd = draft?.exit === "coda" && to !== null && (!end || endIndex < 0 || !validEnding(layoutSlides, to, end))
    function changeEnd(kind: Ending["kind"], index = 0) {
        if (to === null || !end) return
        const action = end.action
        if (kind === "section") {
            const b = optionsEnd.bands[index]
            if (b) choose({ ending: { kind, action, page: b.page, level: b.level, label: b.label } })
        } else if (kind === "step") {
            const p = stepsEnd[index]
            if (p) choose({ ending: { kind, action, page: p.page, visit: p.visit } })
        } else choose({ ending: { kind, action, page: kind === "manual" ? to : index || to } })
    }
    function changeKind(event: Event) {
        const kind = (event.currentTarget as HTMLSelectElement).value as Ending["kind"]
        changeEnd(kind, kind === "page" ? (to ?? 0) : 0)
    }
    function changeAction(event: Event) {
        if (end) choose({ ending: { ...end, action: (event.currentTarget as HTMLSelectElement).value as Ending["action"] } })
    }
    function changePosition(event: Event) {
        if (end) changeEnd(end.kind, Number((event.currentTarget as HTMLSelectElement).value))
    }
    $: complete = !invalidEnd && !!draft && whole(draft) && !countBad && !visitBad && !conflict
    $: simulated = complete && draft ? [...routes.filter((r) => r.from !== startIndex || r.id !== editingId), { ...draft, id: editingId || "preview", from: startIndex }] : routes
    $: sentence =
        preview?.from && draft
            ? [
                  draft.manual ? t("route_manual") : draft.visit ? t("route_visit_n", [String(draft.visit)]) : preview.when || unconditional,
                  draft.repeat && start ? repeatText(startIndex, start.index, draft.repeat.total, t, draft.continuous) : "#" + preview.from.number + " " + preview.from.tags.filter((x) => x !== preview?.when).join(" / "),
                  endsRoute(draft.exit) || preview.to ? destination(draft, preview.to?.number, t) + (preview.to && !staysHere(draft.exit) ? " " + preview.to.tags.join(" / ") : "") : "",
                  end && last !== null ? (end.kind === "manual" ? t("route_coda_manual") : "⚑ " + (end.label ? sectionText(end.label, $dictionary.groups) + " " : "") + "#" + (last + 1) + (end.visit ? " " + t("route_visit_n", [String(end.visit)]) : "") + " → " + t("route_end_" + end.action)) : "",
                  preview.next ? t("route_next") + " " + preview.next : ""
              ]
                  .filter(Boolean)
                  .join(" · ")
            : ""
    function setVisit(event: Event) {
        const value = (event.currentTarget as HTMLInputElement).valueAsNumber
        choose({ visit: Number.isFinite(value) ? value : 0, manual: false, when: null })
    }
    function setExit(event: Event) {
        choose({ exit: (event.currentTarget as HTMLSelectElement).value as RouteChoice["exit"] })
    }
    function triggerMode(value: string) {
        if (draft && value === (draft.manual ? "manual" : draft.visit !== undefined ? "visit" : draft.when ? "pass" : "direct")) return
        const when = value === "pass" ? (options.when.find((o) => !o.taken && (passOrder(o.value) !== null || o.value.startsWith("custom:")))?.value ?? null) : null
        choose({ manual: value === "manual", visit: value === "visit" ? freeVisit : null, when })
    }

    // The count as typed. The text is what is edited, so that a number of several digits can be
    // typed: a text that is no count leaves the count the rule had and holds the confirmation
    // back until it is one. Nothing is made of a blank, a one or a fraction.
    let typed = ""
    let seen: LinkDraft | null = null
    $: if (draft !== seen) {
        seen = draft
        typed = draft?.repeat ? String(draft.repeat.total) : ""
    }
    $: countBad = !!draft?.repeat && !draft.continuous && parseTotal(typed) === null
    function typeTotal(event: Event) {
        typed = (event.currentTarget as HTMLInputElement).value
        const count = parseTotal(typed)
        if (count !== null) choose({ total: count })
    }

    // A select names its choice by its value; an empty one is the default condition, or keeping the pass.
    function choseWhen(event: Event) {
        choose({ when: (event.currentTarget as HTMLSelectElement).value || null, visit: null })
    }
    function choseNext(event: Event) {
        choose({ next: (event.currentTarget as HTMLSelectElement).value || null })
    }

    // Whether a level is among those a rule shows of a page: every level where none were chosen in particular.
    const pressed = (levels: number[] | null | undefined, level: number) => (levels === null || levels === undefined ? true : levels.includes(level))
</script>

<div class="page-link-editor" data-page-link-editor data-page-link-stage={step} role="region" aria-label={label}>
    <!-- The step in words, and the actions on it. The actions never give way: the step wraps, and
         goes under them where the bar is too narrow for both. -->
    <div class="row head">
        <span class="state" class:rejected={!!notice} aria-live="polite" title={state}>
            {#if notice}
                {notice.text}
            {:else if step === "delete" || step === "confirm"}
                <strong>{state}</strong>
            {:else}
                {state}
            {/if}
        </span>
        <span class="actions">
            <button type="button" class="trace-toggle" data-route-preview-toggle aria-pressed={showTrace} on:click={() => (showTrace = !showTrace)}>↝ {t("route_trace")}</button>
            {#if removing !== null}
                <button type="button" class="primary danger" data-route-confirm title={t("route_remove_ask")} on:click={confirm}><T id="show.route_delete" /></button>
                <button type="button" data-page-link-cancel title={cancelHint} on:click={cancel}><T id="show.page_link_cancel" /></button>
            {:else if draft}
                <button type="button" class="primary" data-route-confirm disabled={!complete} title={countBad ? t("route_total_bad") : t("route_ready")} on:click={confirm}><T id="show.route_confirm" /></button>
                <button type="button" data-page-link-back title={t("route_back")} on:click={back}><T id="show.route_back" /></button>
                <button type="button" data-page-link-cancel title={cancelHint} on:click={cancel}><T id="show.page_link_cancel" /></button>
            {:else if source}
                <button type="button" data-page-link-cancel title={cancelHint} on:click={cancel}><T id="show.page_link_cancel" /></button>
            {:else}
                <!-- Nothing to press is dimmed and keeps its ground while hovered. -->
                <button type="button" data-page-link-cancel title={cancelHint} disabled><T id="show.page_link_cancel" /></button>
            {/if}
            <button type="button" class="done" data-page-link-done disabled={!!draft || removing !== null} title={draft ? t("route_edit_hint") : doneHint} on:click={done}><T id="show.page_link_done" /></button>
        </span>
    </div>
    <RouteTrace layout={layoutSlides} routes={simulated} origin={startIndex} open={showTrace} pending={!!complete} />
    {#if source}
        <!-- The pages chosen so far, each by its number and, where it is another song than the one
             before it, by its song. The page numbers count from one. -->
        <div class="row steps" data-route-steps>
            <span class="chip from" class:now={step === "source"} data-page-link-from={source.number} title={describe(source)}>
                <b>{t("page_link_from")} #{source.number}</b>
                {#if source.name}<span class="name">{source.name}</span>{/if}
            </span>
            {#if bandStart !== null && !draft?.repeat && removing === null && editingId === null}
                <button type="button" data-route-band on:click={repeatBand}>↻ {t("route_loop_band")} {bandStart + 1}–{source.number}</button>
            {/if}
            {#if !draft && removing === null}
                <button type="button" class="primary" data-route-add on:click={add}>＋ {t("route_add")}</button>
            {/if}
            {#if draft}
                {#if draft.repeat}
                    <span class="arrow" aria-hidden="true">↻</span>
                    <button type="button" on:click={changeStart} class="chip start" class:now={step === "start"} class:empty={!start} data-page-link-start={start ? start.number : "pick"} title={start ? describe(start) : t("route_pick_start")}>
                        <b>{t("route_start")} #{start ? start.number : "·"}</b>
                        {#if song(start, source)}<span class="name">{song(start, source)}</span>{/if}
                    </button>
                {/if}
                <span class="arrow" aria-hidden="true">→</span>
                {#if staysHere(draft.exit)}
                    <span class="chip to">{t("route_end_" + draft.exit)}</span>
                {:else if target}
                    <span class="chip to" class:now={step === "target"} data-page-link-to={target.number} title={describe(target)}>
                        <b>{draft.repeat ? t("route_exit") : t("page_link_to")} #{target.number}</b>
                        {#if song(target, start ?? source)}<span class="name">{song(target, start ?? source)}</span>{/if}
                    </span>
                {:else}
                    <span class="chip to empty" class:now={step === "target"} data-page-link-to="pick"><b>{draft.repeat ? t("route_exit") : t("page_link_to")} · {t("page_link_pick_hint")}</b></span>
                {/if}
            {/if}
        </div>
    {/if}
    {#if draft}
        <!-- The rule as it stands, whole. It wraps rather than be cut, so that all of it stays to be read. -->
        <div class="preview" data-route-preview title={sentence}>{sentence}</div>
    {/if}
    {#if draft}
        <!-- The choices of the rule. Each has its caption beside its control, and the two stay together
             wherever the row breaks. -->
        <div class="row options" data-route-options>
            <span class="modes" role="group" aria-label={t("route_condition")}>
                {#each ["direct", "pass", "visit", "manual"] as mode}
                    <button type="button" data-route-mode={mode} aria-pressed={mode === (draft.manual ? "manual" : draft.visit !== undefined ? "visit" : draft.when ? "pass" : "direct")} title={mode === "visit" ? t("route_visit_hint") : mode === "pass" && !options.when.length ? t("route_choose_pass") : t("route_default_hint")} disabled={mode === "pass" && !options.when.some((o) => !o.taken && (passOrder(o.value) !== null || o.value.startsWith("custom:")))} on:click={() => triggerMode(mode)}
                        >{t(mode === "pass" ? "route_pass_mode" : "route_" + mode)}</button
                    >
                {/each}
            </span>
            {#if draft.visit !== undefined}
                <label class="field total" title={t("route_visit_hint")}>
                    <span>{t("route_visit")}</span>
                    <input type="number" min="1" step="1" data-route-visit value={draft.visit || ""} aria-invalid={visitBad} on:input={setVisit} />
                </label>
            {:else if draft.when}
                {#if presets.length || draft.when || custom.some((o) => o.value.startsWith("custom:"))}
                    <label class="field" title={t("route_when_hint")}>
                        <span class="caption">{t("route_when")}</span>
                        <select data-route-when aria-label={t("route_when")} value={draft.when ?? ""} on:change={choseWhen}>
                            <option value="" disabled={other.some((r) => !r.visit && r.when === null)}>{unconditional}</option>
                            {#each presets as option (option.value)}
                                <option value={option.value} disabled={option.taken}>{option.taken ? t("route_taken", [option.name]) : option.name}</option>
                            {/each}
                            {#if custom.length}
                                <optgroup label={t("route_tag_custom")}
                                    >{#each custom as option (option.value)}
                                        <option value={option.value} disabled={option.taken}>{option.taken ? t("route_taken", [option.name]) : option.name}</option>
                                    {/each}</optgroup
                                >
                            {/if}
                            <!-- A condition the page no longer carries stays visible, for the rule to be repaired. -->
                            {#if draft.when && !options.when.some((option) => option.value === draft?.when)}
                                <option value={draft.when}>{draft.when}</option>
                            {/if}
                        </select>
                    </label>
                {/if}
            {/if}
            <label class="field" title={t("route_repeat_hint")}>
                <input type="checkbox" role="switch" data-route-repeat checked={!!draft.repeat} on:change={toggleRepeat} />
                <span class="caption"><T id="show.route_repeat" /></span>
            </label>
            {#if draft.repeat}
                <label class="field"><input type="checkbox" data-route-until checked={!!draft.continuous} on:change={() => choose({ continuous: !draft?.continuous })} />{t("route_until")}</label>
                {#if !draft.continuous}
                    <label class="field total" title={countBad ? t("route_total_bad") : t("route_total_hint")}>
                        <span class="caption"><T id="show.route_total_before" /></span>
                        <input type="number" inputmode="numeric" min="2" step="1" data-route-total class:bad={countBad} value={typed} aria-invalid={countBad ? "true" : undefined} aria-label={t("route_total", [typed])} title={countBad ? t("route_total_bad") : t("route_total_hint")} on:input={typeTotal} />
                        <span class="caption"><T id="show.route_total_after" /></span>
                    </label>
                {/if}
            {/if}
            <label class="field">
                <span class="caption">{t(draft.repeat ? "route_exit_label" : "route_action")}</span>
                <select data-route-exit-mode value={draft.exit || "page"} on:change={setExit}>
                    <option value="page">{t("route_continue_page")}</option>
                    {#if draft.repeat}<option value="next">{t("route_normal")}</option>{/if}
                    <optgroup label={t("route_end")}>
                        {#each actions as action}
                            <option value={action}>{t("route_end_" + action)}</option>
                        {/each}
                    </optgroup>
                </select>
            </label>
            {#if !target && draft.exit && draft.exit !== "finish" && draft.exit !== "coda"}<span class="warning">{t(draft.exit === "song" ? "route_no_song" : "route_unknown")}</span>{/if}
            {#if draft.exit === "clear"}<span class="warning">{t("route_clear_hint")}</span>{/if}
            {#if draft.exit === "finish" || draft.exit === "linear"}<span class="tip">{t(draft.exit === "finish" ? "route_finish_hint" : "route_linear_hint")}</span>{/if}
            {#if !endsRoute(draft.exit)}
                <label class="field" title={t("route_next_hint")}>
                    <span class="caption">{t("route_next")}</span>
                    <select data-route-next aria-label={t("route_next")} value={draft.next ?? ""} on:change={choseNext}>
                        <option value="">{t("route_keep")}</option>
                        {#each options.next.filter((o) => passOrder(o.value) !== null || o.value === draft?.next || (o.value.startsWith("custom:") && tags.target.some((tag) => tag.label === o.value))) as option (option.value)}
                            <option value={option.value}>{option.name}</option>
                        {/each}
                    </select>
                </label>
                {#if suggestion}<button type="button" class="suggest" data-route-suggest on:click={() => choose({ next: suggestion })}>↪ {t("route_advance", [sectionText(suggestion, $dictionary.groups)])}</button>{/if}
            {/if}
            <button type="button" class="trace-toggle" data-route-display aria-pressed={showTags} on:click={() => (showTags = !showTags)}>{t("route_show_tags")} {showTags ? "▴" : "▾"}</button>
            {#if end && to !== null}
                <div class="row coda" data-route-ending>
                    <label class="field"
                        ><span class="caption">⚑ {t("route_coda_position")}</span>
                        <select data-ending-kind value={end.kind} on:change={changeKind}>
                            {#each positions as k}
                                <option value={k} disabled={(k === "section" && !optionsEnd.bands.length) || (k === "step" && !stepsEnd.length)}>{t("route_coda_" + k)}</option>
                            {/each}
                        </select>
                    </label>
                    {#if end.kind !== "manual"}
                        <select data-ending-position aria-label={t("route_coda_" + end.kind)} value={endIndex} on:change={changePosition}>
                            {#if endIndex < 0}<option disabled value={-1}>{t("route_coda_invalid")}</option>{/if}
                            {#if end.kind === "section"}
                                {#each optionsEnd.bands as band, i}
                                    <option value={i}>{band.level ? t("section_level_outer") + " " + band.level : t("section_level_inner")} · {sectionText(band.label, $dictionary.groups)} · #{band.from + 1}–{band.to + 1}</option>
                                {/each}
                            {:else if end.kind === "page"}
                                {#each optionsEnd.pages as page}<option value={page}>#{page + 1}</option>{/each}
                            {:else}
                                {#each stepsEnd as point, i}<option value={i}>{t("route_coda_order", [String(point.order)])} · #{point.page + 1} · {t("route_visit_n", [String(point.visit)])}</option>{/each}
                            {/if}
                        </select>
                        <label class="field"
                            ><span class="caption">{t("route_coda_after")}</span>
                            <select data-ending-action value={end.action} on:change={changeAction}>
                                {#each afterActions as action}
                                    <option value={action} disabled={last === null || exitPage(layoutSlides, last, action, null) === null}>{t("route_end_" + action)}</option>
                                {/each}
                            </select>
                        </label>
                        {#if end.action === "clear"}<span class="warning">{t("route_clear_hint")}</span>{/if}
                    {/if}
                    {#if invalidEnd}<span class="warning" role="alert">{t("route_coda_invalid")}</span>
                    {:else}<span class="caption">{t(end.kind === "manual" ? "route_coda_wait" : end.kind === "step" ? "route_coda_follow" : "route_coda_ordered")}</span>{/if}
                </div>
            {/if}
            {#if conflict}<span class="warning" role="alert">{t("route_duplicate_trigger")}</span>{/if}
            <!-- Said, never blocking: a rule inside the repeated pages may leave them early. -->
            {#if escapes.length}
                <span class="warning" data-route-warning role="status" title={t("route_escape_warning", [pageList(escapes)])}>{t("route_escape_warning", [pageList(escapes)])}</span>
            {/if}
        </div>
        {#if showTags}
            <div class="row tags-panel">
                <span class="field" data-route-tags="source" role="group" aria-label={t("route_tags_source")} title={t("route_tags_hint")}>
                    <span class="caption">{t("route_tags_source")}</span>
                    <span class="chips">
                        {#each tags.source as tag (tag.level)}
                            <button type="button" class="tag" data-level={tag.level} aria-pressed={pressed(draft.sourceLevels, tag.level)} on:click={() => toggleLevel("source", tag.level)}>{sectionText(tag.label, $dictionary.groups)}</button>
                        {/each}
                        {#if !tags.source.length}<span class="none">{t("route_no_tags")}</span>{/if}
                    </span>
                </span>
                {#if target && !staysHere(draft.exit)}
                    <span class="arrow" aria-hidden="true">→</span>
                    <span class="field" data-route-tags="target" role="group" aria-label={t("route_tags_target")} title={t("route_tags_hint")}>
                        <span class="caption">{t("route_tags_target")}</span>
                        <span class="chips">
                            {#each tags.target as tag (tag.level)}
                                <button type="button" class="tag" data-level={tag.level} aria-pressed={pressed(draft.targetLevels, tag.level)} on:click={() => toggleLevel("target", tag.level)}>{sectionText(tag.label, $dictionary.groups)}</button>
                            {/each}
                            {#if !tags.target.length}<span class="none">{t("route_no_tags")}</span>{/if}
                        </span>
                    </span>
                {/if}
                {#if start && draft.repeat}
                    <span class="field" data-route-tags="start" role="group" aria-label={t("route_tags_start")} title={t("route_tags_hint")}>
                        <span class="caption">{t("route_tags_start")}</span>
                        <span class="chips">
                            {#each tags.start as tag (tag.level)}
                                <button type="button" class="tag" data-level={tag.level} aria-pressed={pressed(draft.repeat.levels, tag.level)} on:click={() => toggleLevel("start", tag.level)}>{sectionText(tag.label, $dictionary.groups)}</button>
                            {/each}
                            {#if !tags.start.length}<span class="none">{t("route_no_tags")}</span>{/if}
                        </span>
                    </span>
                {/if}

                <small>{t("route_tag_note")}</small>
            </div>
        {/if}
    {:else if source && rules.length}
        <!-- The rules the source already has, a legacy or a broken one too: each is edited, converted or removed on its own, and none is replaced by a pick. -->
        <div class="row rules" data-route-rules>
            {#each rules as { route, page } (route.id)}
                <span class="rule" class:legacy={!!route.legacy} class:broken={!!route.error} class:removing={removing === route.id} data-route-id={route.id} data-route-rule>
                    <span class="summary" title={summary(route, page, t, $dictionary.groups)}>{summary(route, page, t, $dictionary.groups)}</span>
                    {#if removing === null}
                        {#if route.legacy}
                            <button type="button" class="convert" data-route-convert data-route-id={route.id} disabled={!canConvert} title={convertHint} on:click={() => convert(route.id)}><T id="show.route_convert" /></button>
                        {/if}
                        <button type="button" data-route-edit data-route-id={route.id} title={t("route_edit")} on:click={() => edit(route.id)}><T id="show.route_edit" /></button>
                        <button type="button" data-route-copy data-route-id={route.id} disabled={!!route.error} on:click={() => duplicate(route.id)}>{t("route_duplicate")}</button>
                        <button type="button" class="remove" data-route-delete data-route-id={route.id} title={t("route_remove_ask")} on:click={() => remove(route.id)}><T id="show.route_delete" /></button>
                    {/if}
                </span>
            {/each}
        </div>
    {/if}
</div>

<style>
    .page-link-editor {
        display: flex;
        flex-direction: column;
        flex-shrink: 0;
        max-height: 48%;
        overflow-y: auto;
        gap: 4px;
        padding: 4px 12px;
        background: var(--primary-darker);
        border-block: 1px solid var(--primary-lighter);
        font-size: 0.9em;
        font-variant-numeric: tabular-nums;
    }
    .row {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 4px 10px;
        min-width: 0;
    }
    /* The step in words takes the room the actions leave, and wraps rather than run under them. */
    .state {
        flex: 1 1 10em;
        min-width: 0;
        line-height: 1.35;
        overflow-wrap: anywhere;
    }
    .state.rejected {
        color: #ff7968;
        font-weight: 600;
    }
    .actions {
        display: inline-flex;
        align-items: center;
        justify-content: flex-end;
        flex-wrap: wrap;
        gap: 4px;
        flex-wrap: wrap;
        flex: 0 0 auto;
        max-width: 100%;
        margin-inline-start: auto;
    }
    .chip {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        min-width: 0;
        max-width: 100%;
        padding: 2px 8px;
        border-radius: 4px;
        background: var(--primary-lighter);
        white-space: nowrap;
    }
    .chip b {
        font-weight: 700;
    }
    /* The step a click chooses now is the one marked; the others sit quiet. */
    .chip.now {
        box-shadow: inset 0 0 0 2px var(--accent);
        background: color-mix(in srgb, var(--accent) 16%, var(--primary-lighter));
    }
    .chip.empty {
        color: var(--accent);
        font-weight: 600;
    }
    /* The song is cut cleanly with an ellipsis; its full name is in the tooltip. */
    .name {
        min-width: 0;
        max-width: 10em;
        overflow: hidden;
        text-overflow: ellipsis;
        font-weight: 600;
    }
    .arrow {
        opacity: 0.75;
    }
    /* The rule as it stands wraps: all of it stays to be read, narrow as the bar may be. */
    .preview {
        flex: 0 0 auto;
        max-width: 100%;
        line-height: 1.4;
        white-space: normal;
        overflow-wrap: anywhere;
        opacity: 0.85;
    }
    button,
    select,
    input {
        background: var(--primary-lighter);
        color: inherit;
        font: inherit;
        border: none;
        border-radius: 4px;
        padding: 4px 8px;
        white-space: nowrap;
    }
    button {
        flex: 0 0 auto;
        cursor: pointer;
    }
    select {
        min-width: 0;
        max-width: 11em;
        cursor: pointer;
    }
    button:enabled:hover,
    button:enabled:focus-visible,
    select:hover,
    select:focus-visible,
    input:focus-visible {
        background: color-mix(in srgb, var(--primary-lighter) 85%, var(--text));
    }
    /* Nothing to press is dimmed and keeps its ground while hovered. */
    button:disabled {
        opacity: 0.45;
        cursor: default;
    }
    /* Confirm keeps its dark text, so it also needs a light background while hovered. */
    .primary {
        background: var(--accent);
        color: #101926;
        font-weight: 600;
    }
    .primary:enabled:hover,
    .primary:enabled:focus-visible {
        background: color-mix(in srgb, var(--accent) 75%, #ffffff);
        color: #101926;
    }
    .primary.danger {
        background: #ff7968;
    }
    .primary.danger:enabled:hover,
    .primary.danger:enabled:focus-visible {
        background: #ff9a6c;
    }
    .remove:hover,
    .remove:focus-visible {
        color: #ff7968;
    }

    /* The choices of a rule. A caption says what the control beside it chooses, and the two stay
       together wherever the row breaks; the chips of a page may wrap inside their own group. */
    .coda {
        flex: 1 0 100%;
        padding: 4px 6px;
        background: var(--primary-darker);
        border-left: 3px solid var(--accent);
        border-radius: 5px;
        box-sizing: border-box;
    }
    .coda select {
        max-width: 22em;
    }
    .options {
        padding-inline-start: 2px;
        row-gap: 6px;
    }
    .field {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        flex: 0 1 auto;
        min-width: 0;
        max-width: 100%;
    }
    .caption {
        flex: 0 0 auto;
        font-size: 0.86em;
        white-space: nowrap;
        opacity: 0.72;
    }
    .chips {
        display: inline-flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 3px;
        min-width: 0;
    }
    /* A tag is shown while it is pressed: filled, edged and ticked, against the quiet outline of one that is not. */
    .tag {
        padding: 2px 7px;
        border-radius: 9px;
        background: transparent;
        box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--text) 34%, transparent);
        font-size: 0.92em;
        opacity: 0.72;
    }
    .tag:enabled:hover {
        background: color-mix(in srgb, var(--primary-lighter) 70%, transparent);
        opacity: 0.9;
    }
    .tag[aria-pressed="true"],
    .tag[aria-pressed="true"]:enabled:hover,
    .tag[aria-pressed="true"]:enabled:focus-visible {
        background: color-mix(in srgb, var(--accent) 46%, var(--primary-lighter));
        box-shadow: inset 0 0 0 1.5px var(--accent);
        color: inherit;
        font-weight: 700;
        opacity: 1;
    }
    .tag[aria-pressed="true"]::before {
        content: "✓" / "";
    }
    .none {
        padding: 2px 6px;
        opacity: 0.6;
    }
    .total {
        white-space: nowrap;
    }
    [data-route-repeat] {
        accent-color: var(--accent);
        cursor: pointer;
    }
    /* The count is typed: a text that is no count is marked and holds the confirmation back. */
    .total input {
        width: 4.5em;
        padding: 2px 4px;
        text-align: center;
        cursor: text;
    }
    .total input.bad {
        box-shadow: inset 0 0 0 2px #ff7968;
        color: #ff7968;
    }
    /* A warning says and never blocks; it wraps rather than be cut. */
    .warning {
        flex: 0 0 auto;
        max-width: 100%;
        padding: 2px 8px;
        border-radius: 4px;
        background: color-mix(in srgb, #ffbb45 22%, transparent);
        box-shadow: inset 0 0 0 1px color-mix(in srgb, #ffbb45 60%, transparent);
        color: inherit;
        line-height: 1.35;
        white-space: normal;
        overflow-wrap: anywhere;
    }

    /* The rules of the source, each on its own with its actions beside it. */
    .rule {
        display: inline-flex;
        align-items: center;
        gap: 2px;
        max-width: 100%;
        padding: 2px 2px 2px 8px;
        border-radius: 4px;
        background: var(--primary-lighter);
    }
    .rule .summary {
        min-width: 0;
        max-width: 22em;
        margin-inline-end: 4px;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }
    .rule.legacy .summary {
        opacity: 0.8;
    }
    /* A rule whose page is gone, or whose condition is no longer met, is the one thing here that must not be overlooked. */
    .rule.broken .summary {
        color: #ff7968;
        font-weight: 600;
    }
    .rule.removing {
        box-shadow: inset 0 0 0 2px #ff7968;
    }
    .page-link-editor > .row {
        flex-shrink: 0;
    }
    button.start {
        border: 1px dashed var(--accent);
    }
    .head {
        position: sticky;
        top: 0;
        z-index: 2;
        background: var(--primary-darker);
        padding: 2px 0;
    }
    .modes {
        display: flex;
        gap: 2px;
        flex-wrap: wrap;
        border-radius: 6px;
        padding: 2px;
        background: var(--primary);
    }
    .modes button {
        background: transparent;
    }
    .modes button[aria-pressed="true"],
    .trace-toggle[aria-pressed="true"],
    button.suggest {
        background: color-mix(in srgb, var(--accent) 19%, var(--primary));
        box-shadow: inset 0 0 0 1px var(--accent);
        font-weight: 600;
    }
    .tags-panel {
        padding: 6px;
        background: var(--primary);
        border-radius: 6px;
    }
    .tags-panel small {
        opacity: 0.75;
    }
    .rules .rule {
        padding: 4px 6px 4px 10px;
        gap: 5px;
        flex-wrap: wrap;
        border-inline-start: 3px solid var(--accent);
    }
    .rules .rule .summary {
        white-space: normal;
        overflow-wrap: anywhere;
    }
    .rules .rule button {
        background: var(--primary);
    }
    .rules .rule button:hover {
        box-shadow: inset 0 0 0 1px var(--accent);
    }
    .preview {
        font-weight: 600;
        letter-spacing: 0.02em;
    }
</style>
