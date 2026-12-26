import type { SlideData } from "../../../types/Show"
import { parseSection } from "./groupLayout"

// Manual continuations from one page to another, whatever their songs, section
// levels or legacy joins. A page that continues elsewhere carries the identity of
// the page it lands on (sectionPageTarget), and a page that is landed on carries
// an identity of its own (sectionPageId). Both live on the layout entry, nested
// children included. Positions are absolute indexes of the flattened layout, and
// nothing is ever resolved by position or by slide ID: a destination that is
// gone, or that is there more than once, stays broken until it is repaired.

export type PageLink = { from: number; to: number | null; error?: string }
// error: "missing" when no page carries the identity, "ambiguous" when several
// do, "self" when the link lands on its own page. A broken link never has a `to`.

export type PageLinkError = "invalid" | "locked" | "ambiguous"
export type PageLinkPlan = { edits: Record<number, Record<string, unknown>>; error?: PageLinkError }

const refuse = (error: PageLinkError): PageLinkPlan => ({ edits: {}, error })

const isPage = (slide: unknown): slide is SlideData => !!slide && typeof slide === "object"
const isText = (value: unknown): value is string => typeof value === "string" && !!value

// The pages carrying each identity.
function identities(slides: SlideData[]) {
    const pages = new Map<string, number[]>()
    slides.forEach((slide, i) => {
        if (!isPage(slide) || !isText(slide.sectionPageId)) return
        pages.set(slide.sectionPageId, [...(pages.get(slide.sectionPageId) || []), i])
    })
    return pages
}

// An identity nothing in the layout carries or refers to, so that a new link can
// never wake a reference whose destination is gone.
function freshId(slides: SlideData[], makeId: () => string) {
    const used = new Set<string>()
    for (const slide of slides) {
        if (!isPage(slide)) continue
        if (isText(slide.sectionPageId)) used.add(slide.sectionPageId)
        if (isText(slide.sectionPageTarget)) used.add(slide.sectionPageTarget)
    }
    for (let attempt = 0; attempt < 8; attempt++) {
        const id = makeId()
        if (isText(id) && !used.has(id)) return id
    }
    return undefined
}

// Every page with an outgoing link, whole or broken, in page order.
export function pageLinks(slides: SlideData[]): PageLink[] {
    if (!Array.isArray(slides)) return []
    const pages = identities(slides)
    const links: PageLink[] = []
    slides.forEach((slide, from) => {
        if (!isPage(slide) || slide.sectionPageTarget === undefined) return
        const found = isText(slide.sectionPageTarget) ? pages.get(slide.sectionPageTarget) || [] : []
        // One page of that identity, and not the page the link leaves.
        if (found.length === 1 && found[0] !== from) links.push({ from, to: found[0] })
        else links.push({ from, to: null, error: found.length > 1 ? "ambiguous" : found.length ? "self" : "missing" })
    })
    return links
}

// Link one page to another, or clear its link with null. The two ends are edited: the
// source always, the destination when it needs an identity of its own. A destination
// whose identity is shared by copies gets a new one, and the copy that would be left
// with the old one loses it there, so that no link of another page comes alive on a
// page nobody picked. The identity is opaque and comes from makeId, which is called
// only when one has to be made.
export function planPageLink(slides: SlideData[], from: number, to: number | null, locked: number[], makeId: () => string): PageLinkPlan {
    if (!Array.isArray(slides) || !Array.isArray(locked)) return refuse("invalid")
    const page = (i: unknown) => Number.isSafeInteger(i) && (i as number) >= 0 && (i as number) < slides.length && isPage(slides[i as number])
    if (!page(from) || (to !== null && !page(to)) || to === from) return refuse("invalid")
    if (locked.includes(from) || (to !== null && locked.includes(to))) return refuse("locked")

    const source = slides[from]
    if (to === null) return source.sectionPageTarget === undefined ? { edits: {} } : { edits: { [from]: { sectionPageTarget: null } } }

    // The pages carrying the identity of the destination, itself included. One it carries alone is kept.
    const id = slides[to].sectionPageId
    const holders = isText(id) ? identities(slides).get(id) || [] : []
    if (holders.length === 1) return source.sectionPageTarget === id ? { edits: {} } : { edits: { [from]: { sectionPageTarget: id } } }

    if (typeof makeId !== "function") return refuse("invalid")
    // Copies that keep the old identity. Left with a single one, every other link to that
    // identity would come alive on it, a page nobody picked: the identity is retired on that
    // copy, which keeps those links broken until they are repaired themselves. With two or
    // more they stay ambiguous, and with no other link referring to it the copy is left alone.
    const kept = holders.filter((i) => i !== to)
    const retire = kept.length === 1 && slides.some((slide, i) => i !== from && isPage(slide) && slide.sectionPageTarget === id) ? kept[0] : undefined
    if (retire !== undefined && locked.includes(retire)) return refuse("ambiguous") // a copy that may not be edited is in the way
    const fresh = freshId(slides, makeId)
    if (fresh === undefined) return refuse("ambiguous")
    const edits: PageLinkPlan["edits"] = { [to]: { sectionPageId: fresh }, [from]: { sectionPageTarget: fresh } }
    // The copy may be the source itself, which loses its identity in the same edit.
    if (retire !== undefined) edits[retire] = { ...edits[retire], sectionPageId: null }
    return { edits }
}

// The labels a page carries, from its outermost level down to the innermost one,
// as they are stored: without the "=" of a legacy join, with the "custom:" of a
// custom name. Read from this page alone, never from its source or neighbours.
export function pageLinkLabels(slide: SlideData): string[] {
    if (!isPage(slide)) return []
    const labels: [number, string][] = []
    for (const key of Object.keys(slide)) {
        const match = /^sectionLabel(?:_([0-9]+))?$/.exec(key)
        // As the renderer reads them: level 0 is the plain key, a suffixed key is 1 or more.
        if (!match || (match[1] !== undefined && (!Number.isSafeInteger(Number(match[1])) || Number(match[1]) < 1))) continue
        const value = match[1] === undefined ? slide.sectionLabel : slide[`sectionLabel_${Number(match[1])}`]
        const { label } = parseSection(isText(value) ? value : undefined)
        if (label) labels.push([match[1] === undefined ? 0 : Number(match[1]), label])
    }
    return labels.sort((a, b) => b[0] - a[0]).map(([, label]) => label)
}
