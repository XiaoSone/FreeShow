import { describe, expect, it, vi } from "vitest"

vi.mock("../../components/edit/scripts/textStyle", () => ({ getItemText: () => [] }))
vi.mock("../../components/helpers/array", () => ({ clone: (v: any) => JSON.parse(JSON.stringify(v)) }))
vi.mock("../../components/helpers/color", () => ({ hexToHSL: () => ({}), hexToRgb: () => ({}), hslToHex: () => "#000000" }))
vi.mock("./powerpointShapes", () => ({ getCustomShapePath: () => "", getPresetShapePath: () => "", getPresetShapePaths: () => [], scalePath: () => "" }))

import { PowerPointPackage } from "./PowerPointHelper"

// Regression test for alignment inherited from a layout placeholder.
//
// PowerPoint keeps a placeholder's paragraph alignment in the LAYOUT's list style:
//     <p:sp><p:txBody><a:lstStyle><a:lvl1pPr algn="ctr" .../>
// and the slide's own paragraphs carry no algn at all. The slide's placeholder is matched to the
// layout's by <p:ph idx="1"/>. The converter must resolve algn from the a:lvl1pPr NODE of the layout.
//
// Fixture shapes follow fast-xml-parser preserveOrder output with attributeNamePrefix "" and
// allowBooleanAttributes: a leaf element is { "tag": [], ":@": { attrs } } (attributes as a sibling key).
const txt = (t: string) => ({ "a:t": [{ "#text": t }] })
const run = (t: string) => ({ "a:r": [{ "a:rPr": [], ":@": { sz: "4000" } }, txt(t)] })

// slide: a body placeholder (idx=1) with one paragraph, NO algn on the slide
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
                                    { "p:nvSpPr": [{ "p:cNvPr": [], ":@": { id: "2", name: "Content Placeholder 1" } }, { "p:cNvSpPr": [] }, { "p:nvPr": [{ "p:ph": [], ":@": { idx: "1" } }] }] },
                                    { "p:spPr": [{ "a:xfrm": [{ "a:off": [], ":@": { x: "1000000", y: "1000000" } }, { "a:ext": [], ":@": { cx: "6000000", cy: "2000000" } }] }] },
                                    { "p:txBody": [{ "a:bodyPr": [] }, { "a:lstStyle": [] }, { "a:p": [{ "a:pPr": [] }, run("Sample text")] }] }
                                ]
                            }
                        ]
                    }
                ]
            }
        ]
    }
]
// layout: the matching placeholder (idx=1) whose list style centres level 1
const layoutJson = [
    {
        "p:sldLayout": [
            { ":@": {} },
            {
                "p:cSld": [
                    {
                        "p:spTree": [
                            { ":@": {} },
                            {
                                "p:sp": [
                                    { "p:nvSpPr": [{ "p:cNvPr": [], ":@": { id: "2", name: "Content Placeholder 1" } }, { "p:cNvSpPr": [] }, { "p:nvPr": [{ "p:ph": [], ":@": { idx: "1" } }] }] },
                                    { "p:spPr": [{ "a:xfrm": [{ "a:off": [], ":@": { x: "1000000", y: "1000000" } }, { "a:ext": [], ":@": { cx: "6000000", cy: "2000000" } }] }] },
                                    { "p:txBody": [{ "a:bodyPr": [] }, { "a:lstStyle": [{ "a:lvl1pPr": [], ":@": { marL: "0", indent: "0", algn: "ctr" } }] }, { "a:p": [{ "a:endParaRPr": [], ":@": { lang: "en-US" } }] }] }
                                ]
                            }
                        ]
                    }
                ]
            }
        ]
    }
]
const rel = (id: string, type: string, target: string) => ({ Relationship: [], ":@": { Id: id, Type: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/" + type, Target: target } })
const masterJson = [{ "p:sldMaster": [{ ":@": {} }, { "p:cSld": [{ "p:spTree": [{ ":@": {} }] }] }, { "p:txStyles": [] }] }]
const themeJson = [{ "a:theme": [{ "a:themeElements": [{ "a:clrScheme": [] }, { "a:fontScheme": [{ "a:majorFont": [{ "a:latin": [], ":@": { typeface: "Calibri Light" } }] }, { "a:minorFont": [{ "a:latin": [], ":@": { typeface: "Calibri" } }] }] }, { "a:fmtScheme": [] }] }] }]

function contentWith(layoutAlgn: string) {
    const layout = JSON.parse(JSON.stringify(layoutJson))
    layout[0]["p:sldLayout"][1]["p:cSld"][0]["p:spTree"][1]["p:sp"][2]["p:txBody"][1]["a:lstStyle"][0][":@"].algn = layoutAlgn
    return {
        "ppt/presentation.xml": [{ "p:presentation": [{ "p:sldMasterIdLst": [{ "p:sldMasterId": [], ":@": { id: "2147483648", "r:id": "rId1" } }] }, { "p:sldIdLst": [{ "p:sldId": [], ":@": { id: "256", "r:id": "rId2" } }] }, { "p:sldSz": [], ":@": { cx: "12192000", cy: "6858000" } }] }],
        "ppt/_rels/presentation.xml.rels": [{ Relationships: [rel("rId1", "slideMaster", "slideMasters/slideMaster1.xml"), rel("rId2", "slide", "slides/slide1.xml")] }],
        "ppt/slides/slide1.xml": slideJson,
        "ppt/slides/_rels/slide1.xml.rels": [{ Relationships: [rel("rId1", "slideLayout", "../slideLayouts/slideLayout1.xml")] }],
        "ppt/slideLayouts/slideLayout1.xml": layout,
        "ppt/slideLayouts/_rels/slideLayout1.xml.rels": [{ Relationships: [rel("rId1", "slideMaster", "../slideMasters/slideMaster1.xml")] }],
        "ppt/slideMasters/slideMaster1.xml": masterJson,
        "ppt/slideMasters/_rels/slideMaster1.xml.rels": [{ Relationships: [rel("rId1", "theme", "../theme/theme1.xml")] }],
        "ppt/theme/theme1.xml": themeJson
    }
}

const lineAligns = (content: any) =>
    (new PowerPointPackage(content).getSlides()[0]?.items || [])
        .filter((i: any) => i.type === "text")
        .flatMap((i: any) => i.lines.map((l: any) => l.align))

describe("PowerPoint paragraph alignment inherited from the layout", () => {
    it("uses the layout placeholder's a:lvl1pPr algn when the slide paragraph has none (ctr → FreeShow default, no text-align)", () => {
        const aligns = lineAligns(contentWith("ctr"))
        expect(aligns.length).toBeGreaterThan(0)
        expect(aligns.every((a: string) => a === "")).toBe(true) // "" = centred in FreeShow (its default)
    })

    it("maps right- and left-aligned layouts to the matching CSS", () => {
        expect(lineAligns(contentWith("r"))[0]).toBe("text-align: right;")
        expect(lineAligns(contentWith("l"))[0]).toBe("text-align: left;")
    })

    it("lets an algn on the slide's own paragraph win over the layout", () => {
        const content: any = contentWith("ctr")
        content["ppt/slides/slide1.xml"] = JSON.parse(JSON.stringify(slideJson))
        content["ppt/slides/slide1.xml"][0]["p:sld"][1]["p:cSld"][0]["p:spTree"][1]["p:sp"][2]["p:txBody"][2]["a:p"][0] = { "a:pPr": [], ":@": { algn: "r" } }
        expect(lineAligns(content)[0]).toBe("text-align: right;")
    })
})
