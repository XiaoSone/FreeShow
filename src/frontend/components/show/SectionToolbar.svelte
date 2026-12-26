<script lang="ts">
    import { tick } from "svelte"
    import { dictionary } from "../../stores"
    import { translateText } from "../../utils/language"
    import T from "../helpers/T.svelte"
    import { sectionText, sectionStyle, sectionPatterns, sectionPresets, type SectionStyles, type SectionRun, type sectionJoinTargets } from "./groupLayout"
    import { sectionTools, type SectionTool } from "./sectionEditor"
    import SectionMark from "./SectionMark.svelte"

    export let indexes: number[]
    export let connecting: boolean
    export let paint: string // the armed label
    export let tool: SectionTool
    export let setTool: (tool: SectionTool) => void
    export let notice: { kind: string; text: string } | null = null // an explicit rejection
    export let dragStatus = "" // what a boundary drag will do
    export let canLink: boolean
    export let single: boolean
    export let deselect: () => void
    export let styling = false
    export let selectedLabel: string | undefined
    export let level: number
    export let levels: number[]
    export let setLevel: (level: number) => void
    export let addLevel: () => void
    export let title: number
    export let targets: ReturnType<typeof sectionJoinTargets>
    export let customLabels: string[]
    export let runs: SectionRun[] = [] // the runs of the level being labelled: they let its own labels come first
    export let styles: SectionStyles
    export let updateStyle: (label: string, style?: SectionStyles[string]) => void
    export let apply: (label?: string) => void
    export let join: (source?: SectionRun) => void
    let custom = ""
    let set: "sections" | "repeats" = "sections" // the labels the palette shows
    let shown = -1 // the level the palette was last opened for
    // How the first row is laid out. "line": everything on one row. "two": the sets and
    // the chips on a row of their own. "stack": the sets, the chips and the input each on a row.
    let mode: "line" | "two" | "stack" = "line"
    let reserve = 0 // rows the section chips take on a row of their own, kept free for the repeat chips too
    let row: HTMLDivElement
    let chipWidths: number[] = [] // the section chips, the wider set, at their natural width
    let chipHeight = 28

    $: joined = targets.length > 0 && targets.every((t) => t.joined || (t.pinned && !t.sources.length))
    $: target = single && targets.length === 1 ? targets[0] : undefined
    $: if (!selectedLabel || connecting) styling = false
    $: active = paint || selectedLabel
    $: first = target?.preferred
    $: disabled = !indexes.length || tool !== "select"
    $: currentStyle = sectionStyle(selectedLabel || "", styles)
    $: hint = translateText("show.section_custom", $dictionary)
    $: joinHint = translateText("show.section_join_hint", $dictionary)
    $: clearHint = translateText(tool === "select" ? "show.section_clear_hint" : "show.section_clear_select_hint", $dictionary)
    $: toolLabel = translateText("show.section_tool", $dictionary)
    $: toolHints = sectionTools.map((option) => translateText("show.section_tool_" + option + "_hint", $dictionary))

    // Level 0 is the inner level, its bands below the thumbnails. Every higher
    // level is outer, stacked above them, and keeps its own number.
    $: outer = levels.filter((option) => option > 0)
    $: levelsLabel = translateText("show.section_levels", $dictionary)
    $: outerLabel = translateText("show.section_levels_outer", $dictionary)
    $: innerName = translateText("show.section_level_inner", $dictionary)
    $: innerHint = translateText("show.section_level_inner_hint", $dictionary)
    function outerName(option: number) {
        return translateText("show.section_level_outer", $dictionary) + " " + option
    }
    function outerHint(option: number) {
        return translateText("show.section_level_outer_hint", $dictionary, [String(option)])
    }

    // Repeat labels are ordinary custom labels, written in the language of the interface.
    const repeatPresets: [string, string][] = [
        ["show.section_repeat_1", "1st time"],
        ["show.section_repeat_2", "2nd time"],
        ["show.section_repeat_3", "3rd time"]
    ]
    $: repeats = repeatPresets.map(([key, fallback]) => {
        const text = translateText(key, $dictionary)
        return "custom:" + (text === key ? fallback : text)
    })
    $: setLabel = translateText("show.section_set", $dictionary)
    $: sectionsHint = translateText("show.section_set_sections_hint", $dictionary)
    $: repeatsHint = translateText("show.section_set_repeats_hint", $dictionary)
    $: repeatHint = translateText("show.section_repeat_hint", $dictionary)
    // The palette opens on the set that suits the level: repeats above, parts below. Either set stays one click away.
    $: if (level !== shown) {
        shown = level
        set = level ? "repeats" : "sections"
    }
    // A label armed from a set is dropped with the set: hidden, it must not paint the next click.
    function chooseSet(next: "sections" | "repeats") {
        if (set === next) return
        set = next
        paint = ""
    }

    const gap = 5 // between the controls of the first row, as in the style
    // Whether one row holds everything is measured once the bar is laid out. It depends on the
    // language and on the number of levels, so no width can be fixed for it.
    function fit(node: HTMLDivElement) {
        const width = (selector: string) => node.querySelector(selector)?.getBoundingClientRect().width ?? 0
        const chips = [...node.querySelectorAll<HTMLElement>(".presets > button")]
        if (set === "sections" && chips.length) {
            chipWidths = chips.map((chip) => chip.getBoundingClientRect().width)
            chipHeight = chips[0].getBoundingClientRect().height
        }
        const wider = chipWidths.reduce((sum, w) => sum + w, 0) + 4 * (chipWidths.length - 1)
        const lead = [".tools", ".levels", ".palette"].reduce((sum, selector) => sum + width(selector), 0)
        const tail = width("form") + width('[data-section="clear"]')
        const room = node.clientWidth
        const next = room >= lead + wider + tail + 5 * gap - 0.5 ? "line" : room >= lead + tail + 4 * gap - 0.5 ? "two" : "stack"
        // The rows the section chips need on a row of their own, counted a pixel short to be sure.
        const span = next === "two" ? room - Math.max(width(".tools"), width(".palette")) - gap - 1 : room - 1
        let rows = 0
        let used = Infinity
        for (const w of chipWidths) {
            if (used + 4 + w > span) {
                rows++
                used = w
            } else used += 4 + w
        }
        if (next === "line") rows = 0
        if (mode !== next) mode = next
        if (reserve !== rows) reserve = rows
    }
    // The bar is measured again whenever its width, its language, its levels or its set change.
    function watch(node: HTMLDivElement) {
        const observer = new ResizeObserver(() => fit(node))
        observer.observe(node)
        return { destroy: () => observer.disconnect() }
    }
    $: if (row && set && $dictionary && levels.length) tick().then(() => row && fit(row))

    // The labels met on a level of a song while editing. Until the parent passes
    // the runs of the level, they are what tells its own labels from the others.
    let met: Record<string, string[]> = {}
    function meet(key: string, label?: string) {
        const known = met[key]
        if (!label || known?.includes(label)) return
        met = { ...met, [key]: [...(known || []), label] }
    }
    $: {
        const key = title + ":" + level
        meet(key, selectedLabel)
        for (const t of targets) {
            meet(key, t.label)
            for (const s of t.sources || []) meet(key, s.label)
        }
    }
    // The custom labels already on this level come first. The rest stay reusable.
    $: own = [...new Set([...(runs || []).map((run) => run.label), ...(met[title + ":" + level] || [])])].filter((label) => customLabels.includes(label))
    $: reusable = [...own, ...customLabels.filter((label) => !own.includes(label))]
    $: others = reusable.filter((label) => !own.includes(label))
    $: ownLabel = translateText("show.section_own", $dictionary)
    $: otherLabel = translateText("show.section_other", $dictionary)

    const patterns = [...new Set(sectionPatterns)]
    const examples: Record<string, string> = { solid: "━━━━", double: "════", stripe: "//////", reverse: "╲╲╲", dash: "┅┅┅┅", long: "━━ ━━", dot: "━ · ━ ·" }

    function submit() {
        if (!custom.trim()) return
        apply("custom:" + custom.trim())
        custom = ""
    }

    function pages(run: SectionRun) {
        return "#" + (title + run.from + 1) + (run.to === run.from ? "" : "–" + (title + run.to + 1))
    }
</script>

<!-- The first row keeps its height whichever level or set is shown, so the grid below never shifts. -->
<div class="section-toolbar" data-tool={tool}>
    <div class="row primary" data-mode={mode} use:watch bind:this={row}>
        <div class="tools" role="group" aria-label={toolLabel}>
            {#each sectionTools as option, k (option)}
                <button type="button" data-section-tool={option} aria-pressed={option === tool} title={toolHints[k]} on:click={() => setTool(option)}>
                    <T id={"show.section_tool_" + option} />
                </button>
            {/each}
        </div>
        <div class="levels" role="group" aria-label={levelsLabel} data-category={level ? "outer" : "inner"}>
            {#if outer.length}
                <div class="kind" role="group" aria-label={outerLabel}>
                    {#each outer as option (option)}
                        <button type="button" class="level" data-level={option} data-category="outer" aria-pressed={option === level} aria-label={outerName(option)} title={outerHint(option)} on:click={() => setLevel(option)}>
                            <i class="pos" aria-hidden="true">↑</i>
                            <T id="show.section_level_outer" />
                            {option}
                        </button>
                    {/each}
                    <button
                        type="button"
                        class="add"
                        title={translateText("show.section_add", $dictionary)}
                        aria-label={translateText("show.section_add", $dictionary)}
                        on:click={() => {
                            connecting = false
                            paint = ""
                            addLevel()
                        }}>+</button
                    >
                </div>
            {/if}
            {#if levels.includes(0)}
                <button type="button" class="level" data-level={0} data-category="inner" aria-pressed={level === 0} aria-label={innerName} title={innerHint} on:click={() => setLevel(0)}>
                    <i class="pos" aria-hidden="true">↓</i>
                    <T id="show.section_level_inner" />
                </button>
            {/if}
        </div>
        <div class="palette" data-set={set}>
            <div class="sets" role="group" aria-label={setLabel}>
                <button type="button" class="set" data-set="sections" aria-pressed={set === "sections"} title={sectionsHint} on:click={() => chooseSet("sections")}><T id="show.section_set_sections" /></button>
                <button type="button" class="set" data-set="repeats" aria-pressed={set === "repeats"} title={repeatsHint} on:click={() => chooseSet("repeats")}><T id="show.section_set_repeats" /></button>
            </div>
        </div>
        <div class="presets" style={reserve > 1 ? "min-height: " + (reserve * chipHeight + (reserve - 1) * 4) + "px" : null}>
            {#each set === "repeats" ? repeats : sectionPresets as label (label)}
                <button type="button" data-section={label} disabled={connecting} aria-pressed={label === active} title={set === "repeats" ? repeatHint : undefined} on:click={() => apply(label)}>
                    <SectionMark {label} {styles} sample />
                </button>
            {/each}
        </div>
        <form on:submit|preventDefault={submit}>
            <input bind:value={custom} aria-label={hint} placeholder={hint} maxlength="24" disabled={connecting} />
            <button type="submit" disabled={!custom.trim() || connecting} aria-label={hint}>+</button>
        </form>
        <button type="button" {disabled} data-section="clear" title={clearHint} on:click={() => apply()}><T id="show.section_clear" /></button>
    </div>
    <div class="row options">
        <span class="selection" class:rejected={!!notice} class:warning={!!dragStatus} aria-live="polite" title={notice ? notice.text : undefined}>
            <span class="text">
                {#if notice}
                    {notice.text}
                {:else if connecting}
                    <strong><T id="show.section_link_pick" /></strong>
                {:else if dragStatus}
                    {dragStatus}
                {:else if tool === "erase"}
                    <strong><T id="show.section_tool_erase" /></strong> <T id="show.section_erase_hint" />
                {:else if paint}
                    <strong>{sectionText(paint, $dictionary.groups)}</strong>
                    {#if tool === "paint"}<T id="show.section_sustained" />{:else}<T id="show.section_paint" />{/if}
                {:else if tool === "paint"}
                    <T id="show.section_pick_first" />
                {:else if !indexes.length}
                    <T id="show.section_select" />
                {:else}
                    <strong>#{indexes[0] + 1}{indexes.length > 1 ? "–" + (indexes[indexes.length - 1] + 1) : ""}</strong>
                {/if}
            </span>
            {#if paint || indexes.length}
                <button class="deselect" aria-label={translateText("show.section_deselect", $dictionary)} title={translateText("show.section_deselect", $dictionary)} on:click={deselect}>×</button>
            {/if}
            {#if connecting}
                <button class="cancel" on:click={() => (connecting = false)}><T id="show.section_cancel" /></button>
            {/if}
        </span>
        <div class="context">
            {#if styling && selectedLabel}
                <input type="color" aria-label={translateText("show.section_color", $dictionary)} value={currentStyle.color} on:change={(e) => selectedLabel && updateStyle(selectedLabel, { ...currentStyle, color: e.currentTarget.value })} />
                <select class="pattern" aria-label={translateText("show.section_pattern", $dictionary)} value={currentStyle.pattern} on:change={(e) => selectedLabel && updateStyle(selectedLabel, { ...currentStyle, pattern: e.currentTarget.value })}>
                    {#each patterns as pattern}<option value={pattern}>{examples[pattern]}</option>{/each}
                </select>
                <button class="reset" disabled={!styles[selectedLabel]} on:click={() => selectedLabel && updateStyle(selectedLabel)}><T id="show.section_auto" /></button>
            {:else if !connecting}
                {#if selectedLabel}
                    <button type="button" class="style" aria-pressed={styling} on:click={() => (styling = !styling)}><i style="background:{currentStyle.color}"></i><T id="show.section_style" /></button>
                {/if}
                {#if canLink}
                    <button class="link-to" on:click={() => (connecting = true)}>↗ <T id="show.section_link_to" /></button>
                {/if}
                {#if targets.length}
                    <button type="button" class="join" aria-pressed={joined} title={joinHint} on:click={() => join()}>
                        {#if joined}<T id="show.section_unlink" />
                        {:else if first}← <T id="show.section_from" /> {sectionText(first.label, $dictionary.groups)} {pages(first)}
                        {:else}<T id="show.section_join" />{/if}
                    </button>
                {/if}
                {#if target}
                    {#if target.pinned && !target.joined}<span class="missing"><T id="show.section_missing" /></span>{/if}
                    {#if target.sources.length}
                        <select class="source" aria-label={translateText("show.section_source", $dictionary)} value={target.sources.findIndex((s) => s.next !== undefined)} on:change={(e) => target && join(target.sources[Number(e.currentTarget.value)])}>
                            <option value={-1} disabled><T id="show.section_source" /></option>
                            {#each target.sources as source, n}<option value={n}>{sectionText(source.label, $dictionary.groups)} {pages(source)}</option>{/each}
                        </select>
                    {/if}
                    {#if target.indexes.length !== indexes.length}<small><T id="show.section_whole" /> {pages(target)}</small>{/if}
                {/if}
                {#if customLabels.length}
                    <div class="recent">
                        {#each reusable.slice(0, 3) as label (label)}
                            <button data-custom={label} data-own={own.includes(label) ? "true" : undefined} aria-pressed={active === label} on:click={() => apply(label)}><SectionMark {label} {styles} sample /></button>
                        {/each}
                        {#if reusable.length > 3}
                            <select
                                class="reuse"
                                aria-label={translateText("show.section_reuse", $dictionary)}
                                on:change={(e) => {
                                    apply(e.currentTarget.value)
                                    e.currentTarget.selectedIndex = 0
                                }}
                            >
                                <option disabled selected value="">···</option>
                                {#if own.length && others.length}
                                    <optgroup label={ownLabel}>
                                        {#each own as label}<option value={label}>{label.slice(7)}</option>{/each}
                                    </optgroup>
                                    <optgroup label={otherLabel}>
                                        {#each others as label}<option value={label}>{label.slice(7)}</option>{/each}
                                    </optgroup>
                                {:else}
                                    {#each reusable as label}<option value={label}>{label.slice(7)}</option>{/each}
                                {/if}
                            </select>
                        {/if}
                    </div>
                {/if}
            {/if}
        </div>
    </div>
</div>

<style>
    .section-toolbar {
        --tool: var(--accent);
        display: flex;
        flex-direction: column;
        gap: 5px;
        padding: 6px 12px;
        background: var(--primary-darkest);
        border-block-end: 1px solid var(--primary-lighter);
        flex: 0 0 auto;
        font-size: 0.84em;
    }
    /* The mode is the one thing that changes color in the whole bar. */
    .section-toolbar[data-tool="paint"] {
        --tool: #5bd7a2;
    }
    .section-toolbar[data-tool="erase"] {
        --tool: #ff7968;
    }
    .row {
        display: flex;
        align-items: center;
        gap: 6px;
        min-width: 0;
    }
    /* One row holds everything only where it was measured to fit. Else the sets and the chips
       take a row of their own, and where the input no longer fits beside the tools, a row each.
       The chips keep the rows the wider set needs, so neither the level nor the set moves the grid. */
    .primary {
        flex-wrap: wrap;
        gap: 5px;
    }
    .primary > * {
        flex: 0 0 auto;
    }
    .primary[data-mode="two"] {
        display: grid;
        grid-template-columns: max-content max-content 1fr max-content max-content;
        grid-template-areas:
            "tools levels . form clear"
            "palette presets presets presets presets";
    }
    /* At their natural width, whatever the column: the fit of one row is measured from them. */
    .primary[data-mode="two"] > * {
        justify-self: start;
    }
    .primary[data-mode="two"] > .tools {
        grid-area: tools;
    }
    .primary[data-mode="two"] > .levels {
        grid-area: levels;
    }
    .primary[data-mode="two"] > .palette {
        grid-area: palette;
    }
    .primary[data-mode="two"] > .presets {
        grid-area: presets;
    }
    .primary[data-mode="two"] > form {
        grid-area: form;
    }
    .primary[data-mode="two"] > [data-section="clear"] {
        grid-area: clear;
    }
    .primary[data-mode="stack"] > .presets {
        flex: 1 0 100%;
    }
    .options {
        flex-wrap: nowrap;
        padding-top: 5px;
        border-top: 1px solid var(--primary-lighter);
    }
    /* One line that scrolls sideways instead of growing when the selection changes. */
    .context {
        display: flex;
        align-items: center;
        gap: 6px;
        flex: 1 1 0;
        min-width: 0;
        min-height: 28px;
        flex-wrap: nowrap;
        overflow-x: auto;
        overflow-y: hidden;
        scrollbar-width: none;
    }
    .context::-webkit-scrollbar {
        display: none;
    }
    .context > * {
        flex: 0 0 auto;
    }

    button,
    input,
    select {
        height: 28px;
        padding: 0 8px;
        border: 0;
        border-radius: 6px;
        background: var(--primary-lighter);
        color: inherit;
        font: inherit;
    }
    /* The first row is the one that has to fit, so its controls sit closer together. */
    .primary button,
    .primary input {
        padding: 0 6px;
    }
    button {
        min-width: 34px;
        cursor: pointer;
        white-space: nowrap;
    }
    button:disabled {
        opacity: 0.5;
        cursor: default;
    }
    button:enabled:hover,
    button:focus-visible,
    input:focus-visible,
    select:focus-visible {
        box-shadow: inset 0 0 0 1px var(--accent);
    }
    button[aria-pressed="true"] {
        box-shadow: inset 0 0 0 2px var(--accent);
        background: color-mix(in srgb, var(--accent) 18%, var(--primary-lighter));
    }
    .tools button[aria-pressed="true"] {
        box-shadow: inset 0 0 0 2px var(--tool);
        background: color-mix(in srgb, var(--tool) 24%, var(--primary-lighter));
    }

    /* Each group is one pill: the tools, the outer levels with their add button, the label sets. */
    .tools,
    .kind,
    .sets {
        display: flex;
        border-radius: 6px;
        overflow: hidden;
        gap: 1px;
    }
    .tools button,
    .levels button,
    .sets button {
        border-radius: 0;
    }
    .tools button {
        font-weight: 600;
    }

    /* The levels in the order they are drawn: the outer ones above, the inner one below. */
    .levels {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 4px;
    }
    .level {
        display: inline-flex;
        align-items: center;
        gap: 4px;
    }
    /* Where the bands of a level are drawn: above the thumbnails, or below them. */
    .level .pos {
        font-style: normal;
        font-weight: 700;
        opacity: 0.6;
    }
    .level[aria-pressed="true"] .pos {
        opacity: 1;
        color: var(--accent);
    }

    /* The sets open the palette, the chips of the chosen set follow. */
    .palette {
        flex: 0 0 auto;
        padding-inline-start: 7px;
        border-inline-start: 1px solid var(--primary-lighter);
    }

    .presets,
    .recent,
    .selection,
    .style {
        display: flex;
        align-items: center;
        gap: 4px;
    }
    .presets {
        flex-wrap: wrap;
        min-width: 0;
    }
    .presets button,
    .recent button {
        background: transparent;
    }
    .presets button {
        padding: 0 3px;
    }
    .recent {
        margin-inline-start: auto;
    }
    .recent button {
        max-width: 9em;
    }
    .recent button :global(.caption) {
        line-height: 15px;
    }
    .reuse {
        max-width: 10em;
    }

    .selection {
        flex: 0 1 auto;
        max-width: 46%;
        min-width: 0;
        /* A fixed height keeps the row, and so the grid below it, in place. */
        height: 28px;
        white-space: nowrap;
        opacity: 0.85;
        font-variant-numeric: tabular-nums;
    }
    .selection > * {
        flex: 0 0 auto;
    }
    /* A long rejection is cut with an ellipsis instead of pushing the actions away. */
    .selection .text {
        flex: 0 1 auto;
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
    }
    .selection strong {
        background: var(--accent);
        color: #101926;
        border-radius: 4px;
        padding: 2px 8px;
    }
    .selection.rejected {
        color: #ffbb45;
        opacity: 1;
        font-weight: 600;
    }
    .selection.warning {
        color: #ffbb45;
    }
    .selection .deselect {
        min-width: 22px;
        height: 22px;
        padding: 0;
        background: transparent;
        font-size: 16px;
    }
    .selection .cancel,
    .link-to {
        color: var(--accent);
        font-weight: 600;
    }
    .selection .cancel {
        height: 22px;
    }
    .options .missing {
        color: #ffbb45;
    }
    .style i {
        height: 10px;
        width: 10px;
        border-radius: 50%;
    }
    .options .source,
    .options .join {
        max-width: 15em;
        overflow: hidden;
        text-overflow: ellipsis;
    }
    .options input[type="color"] {
        width: 34px;
        padding: 2px;
        cursor: pointer;
    }
    small {
        opacity: 0.75;
        white-space: nowrap;
    }

    form {
        display: flex;
        gap: 1px;
    }
    form button {
        min-width: 30px;
        border-start-start-radius: 0;
        border-end-start-radius: 0;
    }
    .primary input {
        width: 7em;
        border-start-end-radius: 0;
        border-end-end-radius: 0;
        user-select: text;
    }
    input::placeholder {
        color: inherit;
        opacity: 0.7;
    }
</style>
