import type { PowerPointPackage } from "./PowerPointHelper"
import type { CustomFont } from "../../../types/Show"

const FONT_RELATIONSHIP = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/font"

// PowerPoint stores embedded fonts in <p:embeddedFontLst> (presentation.xml). Each entry names the
// font family and points at the extracted .fntdata files via relationships (one per style).
// Using the real family name here matters: the text runs reference the same name, so the CSS
// font-family written by the converter can match the FontFace loaded from the file.
export function getEmbeddedFonts(pkg: PowerPointPackage): CustomFont[] {
    const presentation = pkg.getPresentation()
    if (!presentation) return []

    const rels = presentation.getRelationships(FONT_RELATIONSHIP)
    if (!rels.length) return []

    // one node per <p:embeddedFont>; its tag value is the list of child nodes (p:font, p:regular, ...)
    const embeddedFonts = getNodes(presentation.json as any, "p:presentation", "p:embeddedFontLst", "p:embeddedFont")

    const fonts: CustomFont[] = []
    embeddedFonts.forEach((embeddedFont) => {
        const children: any[] = Object.values(embeddedFont).find(Array.isArray) as any[]
        const name = getAttribute(getNode(children, "p:font"), "typeface")
        if (!name) return

        for (const style of ["p:regular", "p:bold", "p:italic", "p:boldItalic"]) {
            const rid = getAttribute(getNode(children, style), "r:id")
            if (!rid) continue

            const rel = rels.find((r) => r.id === rid)
            const path = rel ? getTarget(presentation.path, rel) : null
            // only styles whose .fntdata was actually extracted from the zip can be loaded
            if (!path || !pkg.contentPaths[path]) continue
            fonts.push({ type: "local", name, path: pkg.contentPaths[path] })
        }
    })

    return fonts
}

// fast-xml-parser output (preserveOrder, attributeNamePrefix "", allowBooleanAttributes) is a list of
// nodes, each an object with a single tag key plus its attributes as a sibling ":@" key:
//   [ { "p:font": [], ":@": { typeface: "..." } } ]
// The tag's value is the list of child nodes (empty for a leaf). getChild returns the node for a tag.

function getNode(nodes: any[] | undefined, tag: string): any | undefined {
    if (!Array.isArray(nodes)) return undefined
    return nodes.find((n) => n && typeof n === "object" && n.hasOwnProperty(tag))
}

function getValue(data: any[], ...path: string[]): any[] {
    if (!Array.isArray(data)) return []

    let current = data
    for (const key of path) {
        let next: any[] | undefined
        for (const n of current) {
            const node = getNode([n], key)
            next = node ? node[key] : undefined
            if (Array.isArray(next)) break
        }
        if (!Array.isArray(next)) return []
        current = next
    }

    return current
}

// every node matching the last path segment (one per repeated element)
function getNodes(data: any[], ...path: string[]): any[] {
    const lastPath = path.pop()!
    return getValue(data, ...path)
        .map((n: any) => getNode([n], lastPath))
        .filter((node: any) => node !== undefined)
}

// value of an attribute on a node (attributes live on the node itself, or on an attribute-only child)
function getAttribute(node: any | undefined, key: string): string {
    if (!node) return ""
    if (node[":@"]?.[key] !== undefined) return node[":@"][key]
    const children = Object.values(node).find(Array.isArray) as any[] | undefined
    const attrChild = children?.find((c: any) => c?.[":@"] && c[":@"][key] !== undefined)
    return attrChild?.[":@"]?.[key] || ""
}

// normalize a relationship target to a package path (e.g. "ppt/fonts/font2.fntdata")
function getTarget(fromPath: string, rel?: { target: string }): string | null {
    if (!rel?.target) return null

    const t = rel.target.replace(/^\/+/, "")
    const base = fromPath.substring(0, fromPath.lastIndexOf("/") + 1)
    const parts: string[] = []
    for (const p of (base + t).split("/")) {
        if (p === "" || p === ".") continue
        if (p === "..") parts.pop()
        else parts.push(p)
    }
    return parts.join("/")
}
