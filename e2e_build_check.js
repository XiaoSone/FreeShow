// Check the compiled 1.6.7 converter with an extracted test presentation.
const fs = require("fs"), path = require("path")
const { XMLParser } = require("fast-xml-parser")
const bundle = fs.readFileSync(path.join(__dirname, "public/build/bundle.js"), "utf8")

// locate the converter region in THIS build: from the OpcPart base class to the next module's string literal
const start = bundle.indexOf("class ov{")
const end = bundle.indexOf('"Double-click to edit"', start)
if (start < 0 || end < 0) { console.log("region markers not found", start, end); process.exit(1) }
console.log("converter region:", start, "->", end, `(${((end - start) / 1024).toFixed(0)} KB)`)
const region = bundle.slice(start, end)
const cls = /class (\w+)\{constructor\((\w+)\)\{\w+\(this,"parts",new Map\);/.exec(region)
if (!cls) { console.log("PowerPointPackage class not found in region"); process.exit(1) }
console.log("PowerPointPackage class in this build:", cls[1])
// module-scope helpers the converter region closes over: extract their REAL definitions from the bundle at
// runtime (balanced-brace scan), so nothing is hand-stubbed and no template literal is spliced through a string.
function grabFn(name) {
    const i = bundle.indexOf("function " + name + "(")
    if (i < 0) throw new Error("helper not in bundle: " + name)
    let depth = 0, k = bundle.indexOf("{", i)
    for (;; k++) {
        const c = bundle[k]
        if (c === "{") depth++
        else if (c === "}" && --depth === 0) break
    }
    return bundle.slice(i, k + 1)
}
const helpers = ["Ee", "ag", "ec", "Sd", "e9t", "qi", "yt"].map(grabFn).join("\n")
const stubs = `
var Ze=(o,k,v)=>{Object.defineProperty(o,k,{value:v,enumerable:true,configurable:true,writable:true});return v};
var getItemText=()=>[], hexToHSL=()=>({}), hexToRgb=()=>({}), hslToHex=()=>"#000";
var getCustomShapePath=()=>"", getPresetShapePath=()=>"", getPresetShapePaths=()=>[], scalePath=()=>"", xAt=()=>"";
var W=(s)=>(typeof s==="function"?s():s), Vo=(k)=>k, me=(k)=>k, ts=(s)=>s, Ds=class{}, wo=()=>{}, Yn={set(){}}, lt={set(){}};
var Hi={subscribe(){return ()=>{}}}, zn={subscribe(){return ()=>{}}}, In={};`
const fnSrc = helpers + stubs + "\n" + region + "\nmod.Package=" + cls[1] + ";"
const mod2 = {}
new Function("mod", fnSrc)(mod2)

const ROOT = process.env.PPTX_EXTRACT_DIR
const opts = { ignoreAttributes: false, attributeNamePrefix: "", preserveOrder: true, allowBooleanAttributes: true, ignoreDeclaration: true, trimValues: false }
const p = new XMLParser(opts)
const content = { contentPaths: {} }
const add = (r) => content[r] = p.parse(fs.readFileSync(path.join(ROOT, r), "utf8"))
add("ppt/presentation.xml"); add("ppt/_rels/presentation.xml.rels")
for (const d of fs.readdirSync(path.join(ROOT, "ppt/slides/_rels"))) add("ppt/slides/_rels/" + d)
for (const d of fs.readdirSync(path.join(ROOT, "ppt/slides"))) if (d.endsWith(".xml")) add("ppt/slides/" + d)
for (const d of fs.readdirSync(path.join(ROOT, "ppt/slideLayouts/_rels"))) add("ppt/slideLayouts/_rels/" + d)
for (const d of fs.readdirSync(path.join(ROOT, "ppt/slideLayouts"))) if (d.endsWith(".xml")) add("ppt/slideLayouts/" + d)
for (const d of fs.readdirSync(path.join(ROOT, "ppt/slideMasters/_rels"))) add("ppt/slideMasters/_rels/" + d)
for (const d of fs.readdirSync(path.join(ROOT, "ppt/slideMasters"))) if (d.endsWith(".xml")) add("ppt/slideMasters/" + d)
for (const d of fs.readdirSync(path.join(ROOT, "ppt/theme"))) if (d.endsWith(".xml")) add("ppt/theme/" + d)
for (const f of fs.readdirSync(path.join(ROOT, "ppt/fonts"))) content.contentPaths["ppt/fonts/" + f] = path.join(ROOT, "ppt/fonts", f)

const origLog = console.log; console.log = () => {}
let slides
try { slides = new mod2.Package(content).getSlides() } catch (e) { console.log = origLog; console.log("PIPELINE ERROR:", e.message); process.exit(1) }
console.log = origLog

const families = []
const alignments = []
for (const slide of slides) {
    for (const item of slide?.items || []) {
        if (item.type !== "text") continue
        for (const line of item.lines || []) {
            alignments.push(line.align || "text-align: center;")
            for (const run of line.text || []) {
                const family = run.style.match(/font-family:\s*([^;]+);/)?.[1]
                if (family) families.push(family)
            }
        }
    }
}
const declRe = /^font-family:\s*(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|[A-Za-z_\u0080-\uFFFF][\w\u0080-\uFFFF-]*)(\s*,\s*(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|[A-Za-z_\u0080-\uFFFF][\w\u0080-\uFFFF-]*))*\s*;?$/
const expectedFont = process.env.PPTX_EXPECTED_FONT
const expectedAlignment = process.env.PPTX_EXPECTED_ALIGNMENT
const valid = families.length > 0 && families.every((css) => declRe.test("font-family: " + css + ";"))
const matched = !expectedFont || families.some((css) => css.includes(expectedFont))
const aligned = !expectedAlignment || (alignments.length > 0 && alignments.every((css) => css.includes(expectedAlignment)))
console.log("Slides:", slides.length, "Font declarations:", families.length, "Valid CSS:", valid)
if (expectedFont) console.log("Expected font found:", matched)
if (expectedAlignment) console.log("Expected alignment:", aligned)
process.exit(valid && matched && aligned ? 0 : 1)
