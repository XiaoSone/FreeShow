import { describe, expect, it, vi } from "vitest"

// PowerPointHelper pulls in Svelte stores via textStyle/array; stub the heavy collaborators so the
// pure OPC/relationship logic can run under node.
vi.mock("../../components/edit/scripts/textStyle", () => ({ getItemText: () => [] }))
vi.mock("../../components/helpers/array", () => ({ clone: (v: any) => JSON.parse(JSON.stringify(v)) }))
vi.mock("../../components/helpers/color", () => ({ hexToHSL: () => ({}), hexToRgb: () => ({}), hslToHex: () => "#000000" }))
vi.mock("./powerpointShapes", () => ({ getCustomShapePath: () => "", getPresetShapePath: () => "", getPresetShapePaths: () => [], scalePath: () => "" }))

import { PowerPointPackage } from "./PowerPointHelper"
import { getEmbeddedFonts } from "./embeddedFonts"

// Synthetic XML fixture with one single-style family and one regular/bold pair.
const presentationJson = [
    {
        "p:presentation": [
            { ":@": { saveSubsetFonts: "1", autoCompressPictures: "0" } },
            {
                "p:embeddedFontLst": [
                    {
                        "p:embeddedFont": [{ "p:font": [{ ":@": { typeface: "Example Serif (Display)" } }] }, { "p:regular": [{ ":@": { "r:id": "rId3" } }] }]
                    },
                    {
                        "p:embeddedFont": [{ "p:font": [{ ":@": { typeface: "Example Sans" } }] }, { "p:regular": [{ ":@": { "r:id": "rId4" } }] }, { "p:bold": [{ ":@": { "r:id": "rId5" } }] }]
                    }
                ]
            },
            { "p:sldIdLst": [{ "p:sldId": [{ ":@": { id: "256", "r:id": "rId2" } }] }] }
        ]
    }
]
const relsJson = [
    {
        Relationships: [
            { ":@": { Id: "rId2", Type: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide", Target: "slides/slide1.xml" } },
            { ":@": { Id: "rId3", Type: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/font", Target: "fonts/font1.fntdata" } },
            { ":@": { Id: "rId4", Type: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/font", Target: "fonts/font2.fntdata" } },
            { ":@": { Id: "rId5", Type: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/font", Target: "fonts/font3.fntdata" } }
        ]
    }
]
const slideJson = [{ "p:sld": [{ ":@": {} }, { "p:cSld": [{ "p:spTree": [] }] }] }]

const contentPaths = {
    "ppt/media/image1.png": "/fixtures/image1.png",
    "ppt/fonts/font1.fntdata": "/fixtures/font1.fntdata",
    "ppt/fonts/font2.fntdata": "/fixtures/font2.fntdata",
    "ppt/fonts/font3.fntdata": "/fixtures/font3.fntdata"
}

function makeContent() {
    return {
        "ppt/presentation.xml": presentationJson,
        "ppt/_rels/presentation.xml.rels": relsJson,
        "ppt/slides/slide1.xml": slideJson,
        contentPaths
    }
}

describe("PowerPoint embedded fonts", () => {
    it("reads the real font names from <p:embeddedFontLst> and maps r:id to the extracted file", () => {
        const pkg = new PowerPointPackage(makeContent())
        const fonts = getEmbeddedFonts(pkg)
        expect(fonts).toEqual([
            { type: "local", name: "Example Serif (Display)", path: "/fixtures/font1.fntdata" },
            { type: "local", name: "Example Sans", path: "/fixtures/font2.fntdata" },
            { type: "local", name: "Example Sans", path: "/fixtures/font3.fntdata" }
        ])
    })

    it("skips fonts whose relationship target was not extracted (no contentPath)", () => {
        const content: any = makeContent()
        delete content.contentPaths["ppt/fonts/font1.fntdata"]
        const fonts = getEmbeddedFonts(new PowerPointPackage(content))
        expect(fonts.map((f) => f.name)).toEqual(["Example Sans", "Example Sans"])
    })

    it("returns [] when the presentation has no embedded fonts", () => {
        const content: any = makeContent()
        content["ppt/presentation.xml"] = [{ "p:presentation": [{ ":@": {} }, { "p:sldIdLst": [{ "p:sldId": [{ ":@": { id: "256", "r:id": "rId2" } }] }] }] }]
        expect(getEmbeddedFonts(new PowerPointPackage(content))).toEqual([])
    })
})
