import { describe, expect, it, vi } from "vitest"

vi.mock("../../components/edit/scripts/textStyle", () => ({ getItemText: () => [] }))
vi.mock("../../components/helpers/array", () => ({ clone: (v: any) => JSON.parse(JSON.stringify(v)) }))
vi.mock("../../components/helpers/color", () => ({ hexToHSL: () => ({}), hexToRgb: () => ({}), hslToHex: () => "#000000" }))
vi.mock("./powerpointShapes", () => ({ getCustomShapePath: () => "", getPresetShapePath: () => "", getPresetShapePaths: () => [], scalePath: () => "" }))

import { PowerPointPackage } from "./PowerPointHelper"

// fast-xml-parser (preserveOrder, attributeNamePrefix "") shape, as pptToShow.ts produces it.
// A single text box on the slide whose run names a typeface with parentheses — the exact case that
// produced an invalid `font-family` declaration and a dropped font in Chromium.
const typeface = "Example Serif (Display)"
// a:r's child a:rPr: attrs (sz) on the a:rPr node itself, a:latin as its child leaf with a sibling ":@".
const rPr = { "a:rPr": [{ "a:latin": [], ":@": { typeface } }], ":@": { sz: "4000", lang: "zh-CN" } }
const slideJson = [
    {
        "p:sld": [
            { ":@": {} },
            {
                "p:cSld": [
                    {
                        "p:spTree": [
                            { ":@": {} },
                            {
                                "p:sp": [
                                    { "p:nvSpPr": [{ "p:cNvPr": [], ":@": { id: "2", name: "TextBox 1" } }, { "p:cNvSpPr": [] }, { "p:nvPr": [] }] },
                                    {
                                        "p:spPr": [
                                            {
                                                "a:xfrm": [
                                                    { "a:off": [], ":@": { x: "1000000", y: "1000000" } },
                                                    { "a:ext": [], ":@": { cx: "6000000", cy: "2000000" } }
                                                ]
                                            }
                                        ]
                                    },
                                    { "p:txBody": [{ "a:bodyPr": [], ":@": { wrap: "square" } }, { "a:lstStyle": [] }, { "a:p": [{ "a:pPr": [] }, { "a:r": [rPr, { "a:t": [{ "#text": "Sample text" }] }] }] }] }
                                ]
                            }
                        ]
                    }
                ]
            }
        ]
    }
]
const relsJson = [{ Relationships: [{ Relationship: [], ":@": { Id: "rId1", Type: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout", Target: "../slideLayouts/slideLayout1.xml" } }] }]
const layoutJson = [{ "p:sldLayout": [{ ":@": {} }, { "p:cSld": [{ "p:spTree": [{ ":@": {} }] }] }] }]
const layoutRels = [{ Relationships: [{ Relationship: [], ":@": { Id: "rId1", Type: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster", Target: "../slideMasters/slideMaster1.xml" } }] }]
const masterJson = [{ "p:sldMaster": [{ ":@": {} }, { "p:cSld": [{ "p:spTree": [{ ":@": {} }] }] }, { "p:txStyles": [] }] }]
const masterRels = [{ Relationships: [{ Relationship: [], ":@": { Id: "rId1", Type: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme", Target: "../theme/theme1.xml" } }] }]
const themeJson = [{ "a:theme": [{ "a:themeElements": [{ "a:clrScheme": [] }, { "a:fontScheme": [{ "a:majorFont": [{ "a:latin": [], ":@": { typeface: "Calibri Light" } }] }, { "a:minorFont": [{ "a:latin": [], ":@": { typeface: "Calibri" } }] }] }, { "a:fmtScheme": [] }] }] }]
const presRels = [
    {
        Relationships: [
            { Relationship: [], ":@": { Id: "rId1", Type: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster", Target: "slideMasters/slideMaster1.xml" } },
            { Relationship: [], ":@": { Id: "rId2", Type: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide", Target: "slides/slide1.xml" } }
        ]
    }
]
const presJson = [
    {
        "p:presentation": [{ "p:sldMasterIdLst": [{ "p:sldMasterId": [], ":@": { id: "2147483648", "r:id": "rId1" } }] }, { "p:sldIdLst": [{ "p:sldId": [], ":@": { id: "256", "r:id": "rId2" } }] }, { "p:sldSz": [], ":@": { cx: "12192000", cy: "6858000" } }]
    }
]

const content = {
    "ppt/presentation.xml": presJson,
    "ppt/_rels/presentation.xml.rels": presRels,
    "ppt/slides/slide1.xml": slideJson,
    "ppt/slides/_rels/slide1.xml.rels": relsJson,
    "ppt/slideLayouts/slideLayout1.xml": layoutJson,
    "ppt/slideLayouts/_rels/slideLayout1.xml.rels": layoutRels,
    "ppt/slideMasters/slideMaster1.xml": masterJson,
    "ppt/slideMasters/_rels/slideMaster1.xml.rels": masterRels,
    "ppt/theme/theme1.xml": themeJson
}

// A CSS <custom-ident> may not be unquoted when it contains parentheses, commas, or leading digits.
// This is the rule Chromium applies when it silently drops the declaration.
const validUnquotedIdent = /^[A-Za-z_\u0080-\uFFFF][\w\u0080-\uFFFF-]*$/

describe("PowerPoint font-family emission", () => {
    const pkg = new PowerPointPackage(content)
    const items = pkg.getSlides()[0]?.items || []
    const styles = items.filter((i: any) => i.type === "text").flatMap((i: any) => i.lines.flatMap((l: any) => l.text.map((t: any) => t.style)))

    it("quotes a typeface that is not a valid unquoted CSS custom-ident", () => {
        expect(styles.length).toBeGreaterThan(0)
        const fam = /font-family:\s*([^;]+);/.exec(styles[0])?.[1]
        expect(fam).toBe(`"${typeface}", Calibri`)
        // the quoted form parses as a CSS string; the raw name does not parse as a bare ident
        expect(validUnquotedIdent.test(typeface)).toBe(false)
        expect(fam!.startsWith('"') && fam!.includes('", Calibri')).toBe(true)
    })

    it("leaves simple typefaces working (quoted form still resolves the same face)", () => {
        const simple = new PowerPointPackage({ ...content, "ppt/slides/slide1.xml": JSON.parse(JSON.stringify(slideJson).replaceAll(typeface, "Arial")) })
        const s = (simple.getSlides()[0]?.items || []).filter((i: any) => i.type === "text").flatMap((i: any) => i.lines.flatMap((l: any) => l.text.map((t: any) => t.style)))
        expect(/font-family:\s*([^;]+);/.exec(s[0])?.[1]).toBe('"Arial", Calibri')
    })
})
