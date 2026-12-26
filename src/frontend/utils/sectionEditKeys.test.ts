/* eslint-disable max-classes-per-file -- a fake DOM needs real classes for instanceof */
import { describe, expect, it, vi } from "vitest"

// No DOM in the node test environment, so this is a minimal tree with the real listener phases
// (capture → target → bubble). The gate only relies on the APIs modelled here.

type Listener = (e: any) => void
type Phase = "capture" | "target" | "bubble"

class FakeEvent {
    type: string
    bubbles: boolean
    detail: unknown
    target: FakeNode | null = null
    defaultPrevented = false
    stopped = false
    stoppedImmediately = false

    constructor(type: string, { bubbles = false, detail = null }: { bubbles?: boolean; detail?: unknown } = {}) {
        this.type = type
        this.bubbles = bubbles
        this.detail = detail
    }
    preventDefault() {
        this.defaultPrevented = true
    }
    stopPropagation() {
        this.stopped = true
    }
    stopImmediatePropagation() {
        this.stopped = this.stoppedImmediately = true
    }
}

class FakeKeyboardEvent extends FakeEvent {
    key = ""
    ctrlKey = false
    shiftKey = false
    altKey = false
    metaKey = false
    isComposing = false
    keyCode = 0

    constructor(type: string, init: Partial<FakeKeyboardEvent> = {}) {
        super(type, { bubbles: true })
        Object.assign(this, init)
    }
}

// "tag", ".class", "[attr]", "[attr=value]" and combinations or lists of them
const PARTS = /^[a-z]+|\.[\w-]+|\[[^\]]+\]/gi
function matchesCompound(node: FakeElement, compound: string) {
    const parts = compound.match(PARTS) || []
    if (!parts.length || parts.join("") !== compound) return false

    return parts.every((part) => {
        if (part[0] === ".") return node.classList.contains(part.slice(1))
        if (part[0] === "[") {
            const [name, value] = part.slice(1, -1).split(/=['"]?/)
            return value === undefined ? name in node.attrs : node.attrs[name] === value.replace(/['"]$/, "")
        }
        return node.nodeName === part.toUpperCase()
    })
}

class FakeNode {
    parentNode: FakeNode | null = null
    children: FakeNode[] = []
    listeners: { type: string; listener: Listener; capture: boolean }[] = []

    appendChild(...nodes: FakeNode[]) {
        for (const node of nodes) {
            if (node.parentNode) node.parentNode.children.splice(node.parentNode.children.indexOf(node), 1)
            node.parentNode = this
            this.children.push(node)
        }
    }
    addEventListener(type: string, listener: Listener, capture: boolean | { capture?: boolean } = false) {
        this.listeners.push({ type, listener, capture: typeof capture === "object" ? !!capture.capture : capture })
    }
    dispatchEvent(event: FakeEvent) {
        event.target = this
        // ancestors from the root down to the parent, as in the DOM event path
        const path: FakeNode[] = []
        for (let node = this.parentNode; node; node = node.parentNode) path.unshift(node)

        for (const node of path) if (!this.invoke(node, event, "capture")) return
        this.invoke(this, event, "target")
        if (event.bubbles) for (let i = path.length - 1; i >= 0; i--) if (!this.invoke(path[i], event, "bubble")) return
    }
    invoke(node: FakeNode, event: FakeEvent, phase: Phase) {
        for (const { type, listener, capture } of node.listeners.slice()) {
            if (type !== event.type) continue
            if (phase !== "target" && capture !== (phase === "capture")) continue

            listener.call(node, event)
            if (event.stoppedImmediately) break
        }
        return !event.stopped
    }
    contains(node: FakeNode | null) {
        for (let current = node; current; current = current.parentNode) if (current === this) return true
        return false
    }
}

class FakeElement extends FakeNode {
    nodeName = "DIV"
    className = ""
    attrs: Record<string, string> = {}
    isContentEditable = false

    get classList() {
        return { contains: (name: string) => this.className.split(/\s+/).includes(name) }
    }
    matches(selector: string) {
        return selector.split(/\s*,\s*/).some((compound) => matchesCompound(this, compound))
    }
    removeAttribute(name: string) {
        delete this.attrs[name]
    }
    closest(selector: string): FakeElement | null {
        if (this.matches(selector)) return this
        const parent = this.parentNode
        return parent instanceof FakeElement ? parent.closest(selector) : null
    }
}

class HTMLInputElement extends FakeElement {
    nodeName = "INPUT"
    type = "text"
    selectionStart = 0
}
class HTMLTextAreaElement extends FakeElement {
    nodeName = "TEXTAREA"
    selectionStart = 0
}

function el(tag: string, attrs: Record<string, string> = {}, parent?: FakeNode) {
    const node = tag === "input" ? new HTMLInputElement() : tag === "textarea" ? new HTMLTextAreaElement() : new FakeElement()
    node.nodeName = tag.toUpperCase()
    node.attrs = attrs
    node.className = attrs.class || ""
    if (node instanceof HTMLInputElement && attrs.type) node.type = attrs.type
    if (parent) parent.appendChild(node)
    return node
}

const elements = (node: FakeNode): FakeElement[] => node.children.flatMap((child) => (child instanceof FakeElement ? [child, ...elements(child)] : elements(child)))

class FakeDocument extends FakeNode {
    nodeName = "#document"
    documentElement = el("html", { lang: "en" })
    body = el("body", {}, this.documentElement)

    constructor() {
        super()
        this.appendChild(this.documentElement)
    }
    querySelector(selector: string) {
        return elements(this).find((node) => node.matches(selector)) || null
    }
}

const NAVIGATION = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End", "PageUp", "PageDown", "Escape"]

async function setup(editing = true, imeGuard = true) {
    vi.resetModules()
    const { initSectionEditKeys, isSectionEditShortcut, SECTION_EDIT_KEY_EVENT } = await import("./sectionEditKeys")

    const window = new FakeNode()
    const document = new FakeDocument()
    window.appendChild(document)

    const main = el("div", {}, document.body)
    const panes = el("div", { class: "group-panes svelte-abc", "data-section-editing": editing ? "true" : "false" }, main)
    const toolbar = el("div", { class: "section-toolbar" }, panes)
    const pick = el("button", { class: "pick" }, panes)
    const button = el("button", { type: "button" }, toolbar)
    const input = el("input", {}, toolbar)
    const select = el("select", {}, toolbar)
    const color = el("input", { type: "color" }, toolbar)
    const tile = el("div", { class: "tile" }, panes)
    // focused controls elsewhere in the app
    const search = el("input", { class: "drawer_search" }, main)
    const clear = el("button", {}, main)

    Object.assign(globalThis, { window, document, Element: FakeElement, HTMLInputElement, HTMLTextAreaElement, CustomEvent: FakeEvent })

    // window listeners in mount order: App (shortcuts.ts) first, then the guards, then Preview
    const reached: string[] = []
    const captured: string[] = []
    window.addEventListener("keydown", () => reached.push("shortcuts.ts"))
    if (imeGuard) window.addEventListener("keydown", (e) => e.isComposing && e.stopImmediatePropagation(), true)
    window.addEventListener("keydown", (e) => captured.push(e.key), true)
    window.addEventListener("keydown", () => reached.push("Preview"))

    const delivered: (FakeEvent & { detail: FakeKeyboardEvent })[] = []
    panes.addEventListener(SECTION_EDIT_KEY_EVENT, (e) => delivered.push(e))

    const suspended = vi.fn(() => false)
    // the allow list exactly as initSectionEditGuard() wires it, minus the keyboard layout normalization
    const allowed = (e: { key: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean }) => isSectionEditShortcut(e.key, e)
    const install = () => initSectionEditKeys({ suspended, allowed })
    install()

    const pressed: FakeKeyboardEvent[] = []
    const press = (target: FakeNode, init: Partial<FakeKeyboardEvent> = {}, type = "keydown") => {
        const event = new FakeKeyboardEvent(type, init)
        pressed.push(event)
        target.dispatchEvent(event)
        return event
    }
    // what the last pressed key delivered to the editor
    const lastDelivery = () => delivered.filter((event) => event.detail === pressed[pressed.length - 1])

    return { window, document, panes, pick, button, input, select, color, tile, search, clear, reached, captured, delivered, suspended, install, press, lastDelivery }
}

const BOTH = ["shortcuts.ts", "Preview"]
const times = (count: number, list: string[]) => [].concat(...Array(count).fill(list))

describe("section editor key isolation", () => {
    it("leaves every key alone while the editor is closed", async () => {
        const app = await setup(false)
        for (const key of ["Escape", " ", "ArrowRight", "Delete", "a"]) app.press(app.document.body, { key })

        expect(app.reached).toEqual(times(5, BOTH))
        expect(app.delivered).toEqual([])
    })

    it("keeps every key of the unfocused page away from the window shortcuts without cancelling native behaviour", async () => {
        const app = await setup()
        const keys = ["Escape", " ", "Enter", "Delete", "Backspace", ...NAVIGATION.filter((key) => key !== "Escape"), "Tab", "1", "a", "F2", "F5", ".", "Shift", "Control"]
        for (const key of keys) expect(app.press(app.document.body, { key }).defaultPrevented).toBe(false)

        expect(app.reached).toEqual([])
        // window capture listeners still run first, as before
        expect(app.captured).toEqual(keys)
    })

    it("delivers the navigation keys of the unfocused page exactly once, also with Shift", async () => {
        const app = await setup()
        const leaked: unknown[] = []
        app.window.addEventListener("sectioneditkey", (e) => leaked.push(e))
        app.document.addEventListener("sectioneditkey", (e) => leaked.push(e))

        for (const shiftKey of [false, true]) {
            for (const key of [...NAVIGATION, " "]) {
                const original = app.press(app.document.body, { key, shiftKey })
                expect(app.lastDelivery()).toHaveLength(1)
                expect(app.lastDelivery()[0]).toMatchObject({ type: "sectioneditkey", bubbles: false, target: app.panes, detail: original })
            }
        }

        expect(leaked).toEqual([])
        expect(app.reached).toEqual([])
    })

    it("delivers no other keys and no Ctrl, Alt or Meta combinations", async () => {
        const app = await setup()
        for (const key of ["Enter", "Delete", "Backspace", "a", "1", "F2", "Tab"]) app.press(app.document.body, { key })
        for (const modifier of [{ ctrlKey: true }, { altKey: true }, { metaKey: true }]) {
            for (const key of [...NAVIGATION, " "]) app.press(app.document.body, { key, ...modifier })
        }

        expect(app.delivered).toEqual([])
        expect(app.reached).toEqual([])
    })

    it("passes Esc and the arrows of focused buttons to the editor, but keeps Enter and Space for native activation", async () => {
        const app = await setup()
        for (const button of [app.pick, app.button]) {
            for (const key of ["Enter", " "]) expect(app.press(button, { key }).defaultPrevented).toBe(false)
            expect(app.delivered).toHaveLength(0)

            for (const key of NAVIGATION) app.press(button, { key, shiftKey: true })
            expect(app.delivered.map((event) => event.detail.key)).toEqual(NAVIGATION)
            app.delivered.length = 0
        }

        expect(app.reached).toEqual([])
    })

    it("delivers Space and the navigation keys from the editor surface itself, but not Enter", async () => {
        const app = await setup()
        for (const key of [...NAVIGATION, " "]) app.press(app.tile, { key })
        app.press(app.panes, { key: " " })
        app.press(app.tile, { key: "Enter" })

        expect(app.delivered.map((event) => event.detail.key)).toEqual([...NAVIGATION, " ", " "])
        expect(app.reached).toEqual([])
    })

    it("keeps text fields native and out of the global shortcuts, including undo and save", async () => {
        const app = await setup()
        for (const key of ["a", " ", "ArrowLeft", "Enter", "Escape", "z", "s"]) {
            const event = app.press(app.input, { key, ctrlKey: ["z", "s"].includes(key) })
            expect(event.defaultPrevented).toBe(false)
        }

        expect(app.delivered).toEqual([])
        expect(app.reached).toEqual([])
    })

    it("leaves IME composition to the text field", async () => {
        const guarded = await setup()
        guarded.press(guarded.input, { key: "Enter", isComposing: true })
        expect(guarded.reached).toEqual([])
        expect(guarded.delivered).toEqual([])

        // without the guard installed composition flows on as it always did, the editor never takes it
        const unguarded = await setup(true, false)
        unguarded.press(unguarded.input, { key: "Enter", isComposing: true })
        unguarded.press(unguarded.input, { key: "Process", keyCode: 229 })
        expect(unguarded.reached).toEqual(times(2, BOTH))
        expect(unguarded.delivered).toEqual([])
    })

    it("keeps selects and other native inputs in control of their keys", async () => {
        const app = await setup()
        for (const control of [app.select, app.color]) {
            for (const key of ["ArrowDown", "Enter", "Escape", " "]) expect(app.press(control, { key }).defaultPrevented).toBe(false)
        }

        expect(app.delivered).toEqual([])
        expect(app.reached).toEqual([])
    })

    it("keeps exactly Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z, Ctrl/Cmd+Y and Ctrl/Cmd+S global outside text fields", async () => {
        const app = await setup()
        const allowed = [
            { key: "z", ctrlKey: true },
            { key: "z", ctrlKey: true, shiftKey: true },
            { key: "y", ctrlKey: true },
            { key: "s", ctrlKey: true },
            { key: "z", metaKey: true },
            { key: "Z", metaKey: true, shiftKey: true },
            { key: "y", metaKey: true },
            { key: "s", metaKey: true }
        ]
        // from the page, from a button of the editor and from an external button
        for (const target of [app.document.body, app.pick, app.clear]) for (const init of allowed) app.press(target, init)
        expect(app.reached).toEqual(times(allowed.length * 3, BOTH))

        // not with Shift+S or Shift+Y, not with Alt or AltGr (Ctrl+Alt), not with both Ctrl and Cmd, and not without them
        const rejected = [{ key: "s", ctrlKey: true, shiftKey: true }, { key: "y", ctrlKey: true, shiftKey: true }, { key: "z", ctrlKey: true, altKey: true }, { key: "s", ctrlKey: true, altKey: true }, { key: "z", metaKey: true, altKey: true }, { key: "z", ctrlKey: true, metaKey: true }, { key: "z", altKey: true }, { key: "s", shiftKey: true }, { key: "z" }, { key: "y" }, { key: "s" }]
        for (const init of rejected) app.press(app.document.body, init)
        // and no other global shortcut
        for (const key of ["a", "c", "v", "x", "d", "n", "e", "i", "o", "t", "m", "h", "f"]) app.press(app.document.body, { key, ctrlKey: true })
        app.press(app.document.body, { key: "d", ctrlKey: true, shiftKey: true })
        app.press(app.document.body, { key: "Enter", altKey: true })

        expect(app.reached).toEqual(times(allowed.length * 3, BOTH))
        expect(app.delivered).toEqual([])
    })

    it("keeps undo and save native inside text fields, inside and outside the editor", async () => {
        const app = await setup()
        for (const field of [app.input, app.search]) {
            for (const init of [
                { key: "z", ctrlKey: true },
                { key: "s", ctrlKey: true }
            ])
                expect(app.press(field, init).defaultPrevented).toBe(false)
        }

        expect(app.reached).toEqual([])
        expect(app.delivered).toEqual([])
    })

    it("gives popups, menus and quick search priority", async () => {
        const app = await setup()
        app.suspended.mockReturnValue(true)
        for (const key of ["Escape", " ", "ArrowRight", "Delete"]) app.press(app.document.body, { key })
        app.press(app.input, { key: "a" })

        expect(app.reached).toEqual(times(5, BOTH))
        expect(app.delivered).toEqual([])
    })

    it("honors keys a local listener already consumed", async () => {
        const app = await setup()
        app.pick.addEventListener("keydown", (e) => e.preventDefault())
        expect(app.press(app.pick, { key: "ArrowRight" }).defaultPrevented).toBe(true)
        // GroupDivider handles its own arrow and Enter keys
        const divider = el("div", { role: "separator", tabindex: "0" }, app.panes)
        divider.addEventListener("keydown", (e) => (["ArrowUp", "Enter"].includes(e.key) ? (e.preventDefault(), e.stopPropagation()) : null))
        app.press(divider, { key: "ArrowUp" })
        // an undo a control handles itself is not undone again globally
        app.search.addEventListener("keydown", (e) => e.key === "z" && e.preventDefault())
        app.press(app.search, { key: "z", ctrlKey: true })

        expect(app.delivered).toEqual([])
        expect(app.reached).toEqual([])
    })

    it("keeps the keys of external controls native, away from the global shortcuts and from the editor", async () => {
        const app = await setup()
        // Tab moves the focus out of the editor, e.g. to a button of the output controls or to the drawer search
        for (const key of ["ArrowRight", "Escape", " ", "Enter"]) expect(app.press(app.clear, { key }).defaultPrevented).toBe(false)
        for (const key of ["ArrowDown", "Enter", "Escape", "F1", "F5"]) expect(app.press(app.search, { key }).defaultPrevented).toBe(false)
        app.press(app.search, { key: "d", ctrlKey: true })

        expect(app.reached).toEqual([])
        expect(app.delivered).toEqual([])
    })

    it("keeps the element listeners of external controls working", async () => {
        const app = await setup()
        let handled = 0
        app.search.addEventListener("keydown", (e) => {
            if (e.key !== "ArrowDown") return
            handled++
            e.preventDefault()
        })
        app.press(app.search, { key: "ArrowDown" })
        app.press(app.search, { key: "ArrowUp" })

        expect(handled).toBe(1)
        expect(app.reached).toEqual([])
        expect(app.delivered).toEqual([])
    })

    it("restores the global shortcuts when the editor closes", async () => {
        const app = await setup()
        app.panes.removeAttribute("data-section-editing")

        app.press(app.clear, { key: "ArrowRight" })
        app.press(app.search, { key: "F1" })
        app.press(app.document.body, { key: " " })
        expect(app.reached).toEqual(times(3, BOTH))
        expect(app.delivered).toEqual([])
    })

    it("does not depend on the order the window listeners were registered in", async () => {
        const app = await setup()
        const all = [...BOTH, "Drawer", "Timeline"]
        app.window.addEventListener("keydown", () => app.reached.push("Drawer"))
        app.window.addEventListener("keydown", () => app.reached.push("Timeline"))

        app.press(app.document.body, { key: " " })
        app.press(app.pick, { key: "Escape" })
        expect(app.reached).toEqual([])

        app.press(app.document.body, { key: "z", ctrlKey: true })
        expect(app.reached).toEqual(all)
    })

    it("does not touch keyup, and keeps the keys of a second, closed editor away from the window as well", async () => {
        const app = await setup()
        // Space released on a focused button still activates it natively, keyup is never gated
        app.window.addEventListener("keyup", () => app.reached.push("keyup"))
        app.press(app.pick, { key: " " }, "keyup")
        expect(app.reached).toEqual(["keyup"])

        const other = el("div", { class: "group-panes", "data-section-editing": "false" }, app.document.body)
        app.press(el("button", {}, other), { key: " " })
        expect(app.reached).toEqual(["keyup"])
        expect(app.delivered).toEqual([])
    })

    it("delivers once even if installed twice", async () => {
        const app = await setup()
        app.install()
        app.press(app.document.body, { key: "ArrowRight" })

        expect(app.lastDelivery()).toHaveLength(1)
    })
})
