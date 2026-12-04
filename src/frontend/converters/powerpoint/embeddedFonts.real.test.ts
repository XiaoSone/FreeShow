import { readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { it, vi, expect } from "vitest"

vi.mock("../../components/edit/scripts/textStyle", () => ({ getItemText: () => [] }))
vi.mock("../../components/helpers/array", () => ({ clone: (v: any) => JSON.parse(JSON.stringify(v)) }))
vi.mock("../../components/helpers/color", () => ({ hexToHSL: () => ({}), hexToRgb: () => ({}), hslToHex: () => "#000000" }))
vi.mock("./powerpointShapes", () => ({ getCustomShapePath: () => "", getPresetShapePath: () => "", getPresetShapePaths: () => [], scalePath: () => "" }))

import { XMLParser } from "fast-xml-parser"
import { PowerPointPackage } from "./PowerPointHelper"
import { getEmbeddedFonts } from "./embeddedFonts"

// Set PPTX_EXTRACT_DIR to test an extracted presentation with embedded fonts.
const ROOT = process.env.PPTX_EXTRACT_DIR
const itReal = ROOT ? it : it.skip
const root = ROOT || "."

itReal("real PPTX: every embedded font is reported under the name the slides reference", () => {
    // same parser options pptToShow.ts uses
    const opts = { ignoreAttributes: false, attributeNamePrefix: "", preserveOrder: true, allowBooleanAttributes: true, ignoreDeclaration: true, trimValues: false }
    const content: any = { contentPaths: {} }
    for (const f of readdirSync(join(root, "ppt/fonts"))) content.contentPaths["ppt/fonts/" + f] = join(root, "ppt/fonts", f)
    for (const rel of ["ppt/presentation.xml", "ppt/_rels/presentation.xml.rels"]) {
        content[rel] = new XMLParser(opts as any).parse(readFileSync(join(root, rel), "utf8"))
    }

    const fonts = getEmbeddedFonts(new PowerPointPackage(content))
    // Read the declared families independently of the importer's ordered XML representation.
    const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "", isArray: (key) => key === "p:embeddedFont" })
    const xml = parser.parse(readFileSync(join(root, "ppt/presentation.xml"), "utf8"))
    const entries = xml["p:presentation"]["p:embeddedFontLst"]["p:embeddedFont"]
    const expected = entries.flatMap((entry: any) =>
        ["p:regular", "p:bold", "p:italic", "p:boldItalic"].filter((style) => entry[style]?.["r:id"]).map(() => entry["p:font"].typeface)
    )
    expect(expected.length).toBeGreaterThan(0)
    expect(fonts.map((font) => font.name).sort()).toEqual(expected.sort())
    expect(new Set(fonts.map((font) => font.path))).toEqual(new Set(Object.values(content.contentPaths)))
    expect(fonts.every((font) => font.type === "local")).toBe(true)
})
