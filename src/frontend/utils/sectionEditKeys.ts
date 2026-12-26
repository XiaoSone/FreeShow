import { isFormField, isTypingTarget } from "./shortcutsHelper"

/// SECTION EDITOR KEYS /////

// The group section editor sets data-section-editing="true" on .group-panes while it is open.
// Until it closes, keydown events anywhere in the document stop before the window listeners
// (global shortcuts, output controls...), so no key can move an output. Element listeners and
// native behaviour are untouched. The keys the editor needs are delivered once as this
// non-bubbling event on the .group-panes element, with the original keydown as detail.
export const SECTION_EDIT_KEY_EVENT = "sectioneditkey"
export type SectionEditKeyEvent = CustomEvent<KeyboardEvent>

const EDITOR = '.group-panes[data-section-editing="true"]'
// focused buttons keep Enter/Space for native activation
const BUTTON_KEYS = ["Escape", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End", "PageUp", "PageDown"]
const SURFACE_KEYS = [...BUTTON_KEYS, " "]
const BUTTONS = "button, a[href], summary, [role='button']"

type SectionEditKeyContext = {
    // popups, menus and quick search keep priority over the editor
    suspended?: () => boolean
    // global shortcuts that keep working while editing
    allowed?: (e: KeyboardEvent) => boolean
}

// undo, redo and save: exactly Ctrl or Cmd (AltGr sends Ctrl+Alt), and Shift only with Z
export function isSectionEditShortcut(key: string, e: Pick<KeyboardEvent, "ctrlKey" | "metaKey" | "altKey" | "shiftKey">) {
    const normalized = key.toLowerCase()
    return e.ctrlKey !== e.metaKey && !e.altKey && (normalized === "z" || (!e.shiftKey && ["y", "s"].includes(normalized)))
}

let installed = false

export function initSectionEditKeys(context: SectionEditKeyContext = {}) {
    if (installed) return
    installed = true

    document.addEventListener("keydown", (e) => {
        // IME composition (e.g. Enter to confirm a candidate) belongs to the text field
        if (e.isComposing || e.keyCode === 229) return

        const editor = document.querySelector<HTMLElement>(EDITOR)
        if (!editor || context.suspended?.()) return

        const target = e.target instanceof Element ? e.target : null
        const inside = !!target && editor.contains(target)
        const page = target === document.body || target === document.documentElement
        // a local listener already handled it
        const consumed = e.defaultPrevented

        // undo / redo / save stay global while the user is not typing
        if (!consumed && !isTypingTarget(target) && context.allowed?.(e)) return

        // wherever the key comes from, nothing reaches the global shortcuts
        e.stopPropagation()

        // a control elsewhere in the app keeps its keys to itself
        if (consumed || (!inside && !page)) return

        const keys = inside && target ? editorKeys(target) : SURFACE_KEYS
        // plain keys and Shift variants only
        if (e.ctrlKey || e.metaKey || e.altKey || !keys.includes(e.key)) return

        editor.dispatchEvent(new CustomEvent<KeyboardEvent>(SECTION_EDIT_KEY_EVENT, { detail: e }))
    })
}

// keys the editor needs from a focused element inside it: none from native controls, and not the activation keys from buttons
function editorKeys(target: Element) {
    if (isTypingTarget(target) || isFormField(target) || target.closest("select")) return []
    return target.closest(BUTTONS) ? BUTTON_KEYS : SURFACE_KEYS
}
