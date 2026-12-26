import { describe, expect, it } from "vitest"
import type { SlideData } from "../../../types/Show"
import type { LinkStand } from "./pageLinkEditor"
import type { Route } from "./pageRoutes"
import { repeatKey, emptyRouteState, enteredSong, enterPass, firstPass, followKey, lapOf, lapTotal, levelTags, liveRoute, matchingRoute, passOf, passOrder, pruneState, refusalOf, resetSong, routeBadges, routesFrom, seatedLaps, slideEnded, slideReached, songAt, songPages, sourceNames, takeRoute, tagNames, landingLevels, landingNames, whole } from "./routePlayback"

// Two songs. Pages 0–1 are the first; pages 2–10 the second, numbered 3–11 as the operator counts
// them. The example of the song: page 9 (index 8) continues to page 4 in the first pass and to
// page 10 in the second; page 6 (index 5) goes back to page 4 twice and leaves for page 9 the third time.
const layout = [{ id: "a" }, { id: "a1", parent: "a" }, { id: "s" }, { id: "s3", parent: "s" }, { id: "s4", parent: "s" }, { id: "s5", parent: "s" }, { id: "s6", parent: "s" }, { id: "s7", parent: "s" }, { id: "s8", parent: "s" }, { id: "s9", parent: "s" }, { id: "s10", parent: "s" }] as SlideData[]
const groups = [
    [0, 1],
    [2, 3, 4, 5, 6, 7, 8, 9, 10]
]
const song = "s#0"

const FIRST = "custom:第一遍"
const SECOND = "custom:第二遍"

const first: Route = { id: "r-first", from: 8, to: 3, when: FIRST, next: SECOND, sourceLevels: null, targetLevels: null, repeat: null }
const second: Route = { id: "r-second", from: 8, to: 9, when: SECOND, next: null, sourceLevels: null, targetLevels: null, repeat: null }
const loop: Route = { id: "r-loop", from: 5, to: 8, when: null, next: null, sourceLevels: null, targetLevels: null, repeat: { start: 3, total: 3, levels: null } }
const routes: Route[] = [loop, first, second]

const repeats = [FIRST, SECOND, "custom:第三遍"]
// The song as the player reads it: its passes in order, and the one it is in.
const own = () => routes.filter((route) => songPages(groups, 8).includes(route.from))
const order = () => passOrder(songPages(groups, 8), () => [], own(), repeats)
const passOfState = (state: ReturnType<typeof emptyRouteState>) => passOf(state, song, firstPass(order(), own()))
const entered = (page: number) => enteredSong(groups, layout, routes, page)
// A lap counted on page 6 (index 5), the page the loop leaves from.
const lapped = (n: number) => ({ passes: {}, laps: { "r-loop": n }, seats: { "r-loop": 5 } })

describe("the song a page lies in", () => {
    it("is named by its title and by how many songs of that title come before it", () => {
        expect(songAt(groups, layout, 5)).toBe("s#0")
        expect(songAt(groups, layout, 2)).toBe("s#0")
        expect(songAt(groups, layout, 1)).toBe("a#0")
        // the same song twice in a layout is two
        const twice = [{ id: "a" }, { id: "x", parent: "a" }, { id: "b" }, { id: "a" }, { id: "y", parent: "a" }] as SlideData[]
        const twiceGroups = [[0, 1], [2], [3, 4]]
        expect(songAt(twiceGroups, twice, 1)).toBe("a#0")
        expect(songAt(twiceGroups, twice, 4)).toBe("a#1")
        // no page, no song
        expect(songAt(groups, layout, -1)).toBeNull()
        expect(songAt(groups, layout, 11)).toBeNull()
        expect(songPages(groups, 11)).toEqual([])
    })

    it("is jumped into with the routes its pass governs", () => {
        expect(entered(3)).toEqual({ song, routes: [loop, first, second] })
        expect(entered(0)).toEqual({ song: "a#0", routes: [] })
        expect(entered(40)).toEqual({ song: null, routes: [] })
    })
})

describe("the pass a song is in", () => {
    it("starts in the first pass its routes ask for, by the order of the song", () => {
        expect(order()).toEqual([FIRST, SECOND])
        expect(passOfState(emptyRouteState())).toBe(FIRST)
    })

    it("takes the first pass before the second where the two overlap at one page", () => {
        // the second pass is named first by the routes, and both leave from the same page
        const swapped = [second, first]
        const list = passOrder([8], () => [], swapped, repeats)
        expect(list).toEqual([FIRST, SECOND])
        expect(firstPass(list, swapped)).toBe(FIRST)
        // both tags on one page, the second on the outer level
        expect(passOrder([8], () => [SECOND, FIRST], [], repeats)).toEqual([FIRST, SECOND])
        // names that are no repeat label keep the order they come in
        expect(passOrder([8], () => ["custom:乙", "custom:甲"], [], repeats)).toEqual(["custom:乙", "custom:甲"])
    })

    it("follows the pages of the song where the tags are on them", () => {
        const tags = (page: number) => (page === 3 ? [FIRST] : page === 9 ? [SECOND] : [])
        expect(passOrder([3, 4, 8, 9], tags, [], repeats)).toEqual([FIRST, SECOND])
        // the first pass on a later page comes second, whatever it is called
        const later = (page: number) => (page === 9 ? [FIRST] : page === 3 ? [SECOND] : [])
        expect(passOrder([3, 4, 8, 9], later, [], repeats)).toEqual([SECOND, FIRST])
        // a tag on a page of the song comes before one a later page's route names
        expect(passOrder([3, 9], tags, [{ ...second, from: 9 }], repeats)).toEqual([FIRST, SECOND])
    })

    it("names every pass a route asks for or enters, and the one a song is in is the one it entered", () => {
        // at one page the repeat label comes before a name that is none
        expect(passOrder([8], () => ["custom:尾声"], [{ ...first, next: null }], repeats)).toEqual([FIRST, "custom:尾声"])
        expect(passOrder([8], () => [], [first], [])).toEqual([FIRST, SECOND])
        // a pass a song entered by hand is the one it is in, not the first one
        const chosen = enterPass(emptyRouteState(), entered(8), SECOND)
        expect(passOfState(chosen)).toBe(SECOND)
        // a song without routes that ask for a pass is in none
        expect(passOf(emptyRouteState(), song, null)).toBeNull()
        expect(passOf(emptyRouteState(), null, FIRST)).toBe(FIRST)
    })

    it("continues a page by the route asking for the pass of its song, before the default one", () => {
        const fallback: Route = { ...loop, id: "r-default", from: 8, to: 4, repeat: null }
        const all = [...routes, fallback]
        expect(matchingRoute(all, 8, FIRST)).toBe(first)
        expect(matchingRoute(all, 8, SECOND)).toBe(second)
        // a pass no route of the page asks for: the default one
        expect(matchingRoute(all, 8, "custom:第三遍")).toBe(fallback)
        expect(matchingRoute(all, 8, null)).toBe(fallback)
        // only the default one is there
        expect(matchingRoute([fallback], 8, FIRST)).toBe(fallback)
        // nothing leaves the page
        expect(matchingRoute(all, 4, FIRST)).toBeNull()
        expect(routesFrom(all, 8)).toEqual([first, second, fallback])
        expect(whole({ ...first, to: null })).toBe(false)
        expect(whole(null)).toBe(false)
    })

    it("never takes the default one in the place of the route of the pass where that one is broken", () => {
        const fallback: Route = { ...loop, id: "r-default", from: 8, to: 4, repeat: null }
        const broken: Route = { ...first, to: null, error: "missing" }
        // the page continues by the broken one, which is shown and says so; the default one stays a choice of its own
        expect(matchingRoute([broken, fallback], 8, FIRST)).toBe(broken)
        expect(matchingRoute([broken], 8, FIRST)).toBe(broken)
        // the second pass has its whole route, and a pass nothing asks for the default one
        expect(matchingRoute([broken, second, fallback], 8, SECOND)).toBe(second)
        expect(matchingRoute([broken, fallback], 8, "custom:第三遍")).toBe(fallback)
        // a default one that is broken is the route of the page all the same, and broken
        const brokenDefault: Route = { ...fallback, to: null, error: "missing" }
        expect(matchingRoute([brokenDefault], 8, null)).toBe(brokenDefault)
        expect(matchingRoute([brokenDefault], 8, "custom:第三遍")).toBe(brokenDefault)
        expect(routeBadges([brokenDefault], 8, null, emptyRouteState(), layout.length).map((badge) => [badge.match, badge.broken])).toEqual([[true, true]])
        // shown as the match, and as broken
        const badges = routeBadges([broken, fallback], 8, FIRST, emptyRouteState(), layout.length)
        expect(badges.map((badge) => [badge.match, badge.broken, badge.to])).toEqual([
            [true, true, null],
            [false, false, 4]
        ])
    })
})

describe("taking a route", () => {
    it("jumps to its page, and that is its exit", () => {
        const plan = takeRoute(emptyRouteState(), second, entered(9))!
        expect(plan).toMatchObject({ to: 9, lap: 1, total: 1, final: true })
        expect(plan.state).toEqual(emptyRouteState())
        expect(takeRoute(emptyRouteState(), { ...first, to: null }, entered(9))).toBeNull()
    })

    it("goes back to its start until the last lap, then takes its exit and stays finished until reset", () => {
        let state = emptyRouteState()
        const one = takeRoute(state, loop, entered(3))!
        expect(one).toMatchObject({ to: 3, lap: 1, total: 3, final: false })
        expect(one.state.laps).toEqual({ "r-loop": 2 })
        expect(one.state.seats).toEqual({ "r-loop": 5 })
        expect(state).toEqual(emptyRouteState()) // nothing is changed by the step itself
        state = one.state
        const two = takeRoute(state, loop, entered(3))!
        expect(two).toMatchObject({ to: 3, lap: 2, final: false })
        expect(two.state.laps).toEqual({ "r-loop": 3 })
        state = two.state
        // the third time it leaves for page 9, and nothing is counted any more
        const three = takeRoute(state, loop, entered(8))!
        expect(three).toMatchObject({ to: 8, lap: 3, final: true })
        expect(three.state).toEqual({ ...emptyRouteState(), finished: [repeatKey(loop)] })
        // a lap set past the last one is the last one
        expect(takeRoute(emptyRouteState(), loop, entered(8), { lap: 7 })).toMatchObject({ to: 8, lap: 3, final: true })
        expect(takeRoute(emptyRouteState(), loop, entered(3), { lap: 0 })).toMatchObject({ to: 3, lap: 1 })
        expect(lapOf(lapped(3), loop)).toBe(3)
        expect(lapOf(lapped(9), loop)).toBe(3)
        expect(lapOf(lapped(0), loop)).toBe(1)
    })

    it("lets the operator take the exit early", () => {
        const early = takeRoute(lapped(2), loop, entered(8), { now: true })!
        expect(early).toMatchObject({ to: 8, lap: 2, final: true })
        expect(early.state).toEqual({ ...emptyRouteState(), finished: [repeatKey(loop)] })
    })

    it("enters the pass it names on its exit only", () => {
        // page 9 in the first pass: back to page 4, which enters the second pass
        const back = takeRoute(emptyRouteState(), first, entered(3))!
        expect(back).toMatchObject({ to: 3, final: true })
        expect(back.state.passes).toEqual({ [song]: SECOND })
        // a route that names none keeps the pass
        const kept = takeRoute(back.state, second, entered(9))!
        expect(kept.to).toBe(9)
        expect(kept.state.passes).toEqual({ [song]: SECOND })
        expect(kept.state.laps).toEqual({})
    })

    it("counts each pass on its own", () => {
        // the loop is gone round twice in the first pass, and the pass changes under it
        const round = takeRoute(takeRoute(emptyRouteState(), loop, entered(3))!.state, loop, entered(3))!.state
        expect(round.laps).toEqual({ "r-loop": 3 })
        const changed = takeRoute(round, first, entered(3))!.state
        expect(changed).toEqual({ passes: { [song]: SECOND }, laps: {}, seats: {} })
        expect(takeRoute(changed, loop, entered(3))).toMatchObject({ to: 3, lap: 1 })
        // a repeat that does not name a pass leaves the laps as they are
        const roundTrip: Route = { ...loop, id: "r-trip", repeat: { start: 3, total: 2, levels: null }, next: null }
        const twice = takeRoute(takeRoute(emptyRouteState(), roundTrip, entered(3))!.state, roundTrip, entered(3))
        expect(twice).toMatchObject({ to: 8, final: true })
        expect(twice!.state).toEqual({ ...emptyRouteState(), finished: [repeatKey(roundTrip)] })
        // another route taken by hand leaves the lap of the loop where it is
        const elsewhere = takeRoute(round, first, { song, routes: [first] })!.state
        expect(elsewhere).toEqual({ passes: { [song]: SECOND }, laps: { "r-loop": 3 }, seats: { "r-loop": 5 } })
    })

    it("goes round a single page", () => {
        const self: Route = { ...loop, id: "r-self", from: 6, to: 7, repeat: { start: 6, total: 2, levels: null } }
        const once = takeRoute(emptyRouteState(), self, entered(6))!
        expect(once).toMatchObject({ to: 6, lap: 1, final: false })
        expect(once.state).toMatchObject({ laps: { "r-self": 2 }, seats: { "r-self": 6 } })
        expect(takeRoute(once.state, self, entered(6))).toMatchObject({ to: 7, lap: 2, final: true })
    })

    it("counts one lap where the repeat has no start to return to", () => {
        const noStart: Route = { ...loop, repeat: { start: null, total: 3, levels: null } }
        expect(lapTotal(noStart)).toBe(1)
        expect(takeRoute(emptyRouteState(), noStart, entered(8))).toMatchObject({ to: 8, lap: 1, final: true })
        expect(lapTotal({ ...loop, repeat: { start: 3, total: 1, levels: null } })).toBe(1)
        expect(lapTotal({ ...loop, repeat: { start: 3, total: 0, levels: null } })).toBe(1)
        expect(lapTotal({ ...loop, repeat: { start: 3, total: 2.7, levels: null } })).toBe(2)
        expect(lapTotal({ ...loop, to: null })).toBe(1)
        expect(lapTotal(second)).toBe(1)
    })

    it("hands back a page out of the layout for the caller to refuse", () => {
        expect(takeRoute(emptyRouteState(), { ...second, to: 40 }, entered(40))).toMatchObject({ to: 40 })
        // the song entered is none, so no pass is entered
        const far: Route = { ...first, to: 40 }
        expect(takeRoute(emptyRouteState(), far, entered(40))!.state).toEqual(emptyRouteState())
    })

    it("never carries a lap over to a copy of the route under the same id on another page", () => {
        // the song was copied further down the layout: its loop keeps the id, on another page
        const copy: Route = { ...loop, from: 15, to: 18, repeat: { start: 13, total: 3, levels: null } }
        // the first one is gone round once: its second lap is counted for page 6 alone
        const state = takeRoute(emptyRouteState(), loop, entered(3))!.state
        expect(lapOf(state, copy)).toBe(1)
        expect(routeBadges([loop, copy], 15, FIRST, state, 30)[0]).toMatchObject({ lap: 1, to: 13 })
        expect(seatedLaps(state, [loop])).toEqual({ "r-loop": 2 })
        expect(seatedLaps(state, [copy])).toEqual({})
        // the copy is gone round from its own first lap: the lap becomes its own, and the first one starts over
        const once = takeRoute(state, copy, { song: "s#1", routes: [copy] })!
        expect(once).toMatchObject({ to: 13, lap: 1 })
        expect(once.state).toEqual({ passes: {}, laps: { "r-loop": 2 }, seats: { "r-loop": 15 } })
        expect(lapOf(once.state, loop)).toBe(1)
        expect(routeBadges([loop, copy], 5, FIRST, once.state, 30)[0]).toMatchObject({ lap: 1, to: 3 })
        expect(seatedLaps(once.state, [loop, copy])).toEqual({ "r-loop": 2 })
    })
})

describe("passes and laps held by hand", () => {
    it("enter a pass by hand, with every lap of the song starting over", () => {
        const round = takeRoute(emptyRouteState(), loop, entered(3))!.state
        const chosen = enterPass(round, entered(8), SECOND)
        expect(chosen).toEqual({ passes: { [song]: SECOND }, laps: {}, seats: {} })
        expect(passOfState(chosen)).toBe(SECOND)
        expect(matchingRoute(routes, 8, passOfState(chosen))).toBe(second)
        // nothing entered where there is no song
        expect(enterPass(round, { song: null, routes: [loop] }, SECOND)).toEqual(emptyRouteState())
    })

    it("start a song over: no pass chosen, no lap counted", () => {
        const round = takeRoute(takeRoute(emptyRouteState(), loop, entered(3))!.state, first, entered(3))!.state
        expect(resetSong(round, song, own())).toEqual(emptyRouteState())
        expect(passOfState(resetSong(round, song, own()))).toBe(FIRST)
        // another song keeps what it holds
        const elsewhere = { passes: { a: SECOND, [song]: SECOND }, laps: { "r-loop": 2, "r-other": 3 }, seats: { "r-loop": 5, "r-other": 1 } }
        expect(resetSong(elsewhere, song, own())).toEqual({ passes: { a: SECOND }, laps: { "r-other": 3 }, seats: { "r-other": 1 } })
    })

    it("drop what is held about routes and songs that are gone, and keep the very state otherwise", () => {
        const state = { passes: { [song]: SECOND, gone: FIRST }, laps: { "r-loop": 2, "r-old": 1 }, seats: { "r-loop": 5, "r-old": 9, "r-seen": 3 } }
        const kept = pruneState(state, routes, [song, "a#0"])
        expect(kept).toEqual({ passes: { [song]: SECOND }, laps: { "r-loop": 2 }, seats: { "r-loop": 5 } })
        expect(kept).not.toBe(state)
        expect(pruneState(kept, routes, [song, "a#0"])).toBe(kept)
    })
})

describe("the song as it is played", () => {
    it("goes page 6 back to page 4 twice and out to page 9, then page 9 back to page 4 into the second pass, which leaves for page 10", () => {
        let state = emptyRouteState()
        // page 9 is reached and left again many times: that alone moves nothing
        expect(matchingRoute(routes, 8, passOfState(state))).toBe(first)
        // the loop at page 6
        state = takeRoute(state, matchingRoute(routes, 5, passOfState(state))!, entered(3))!.state
        state = takeRoute(state, matchingRoute(routes, 5, passOfState(state))!, entered(3))!.state
        expect(routeBadges(routes, 5, passOfState(state), state, layout.length)[0]).toMatchObject({ to: 8, lap: 3, final: true })
        state = takeRoute(state, matchingRoute(routes, 5, passOfState(state))!, entered(8))!.state
        expect(state).toEqual({ ...emptyRouteState(), finished: [repeatKey(loop)] })
        expect(matchingRoute(routes, 5, passOfState(state), 1, state)).toBeNull()
        // page 9 in the first pass
        const back = matchingRoute(routes, 8, passOfState(state))!
        expect(back).toBe(first)
        state = takeRoute(state, back, entered(3))!.state
        expect(passOfState(state)).toBe(SECOND)
        // page 9 in the second pass
        const out = matchingRoute(routes, 8, passOfState(state))!
        expect(out).toBe(second)
        expect(takeRoute(state, out, entered(9))).toMatchObject({ to: 9, final: true })
    })

    it("moves nothing by reading the song over again", () => {
        const state = takeRoute(emptyRouteState(), loop, entered(3))!.state
        const before = structuredClone(state)
        for (let visit = 0; visit < 5; visit++) {
            expect(passOfState(state)).toBe(FIRST)
            expect(matchingRoute(routes, 8, passOfState(state))).toBe(first)
            expect(routeBadges(routes, 5, passOfState(state), state, layout.length)[0]).toMatchObject({ to: 3, lap: 2 })
        }
        expect(state).toEqual(before)
    })

    it("is overridden by hand: a pass chosen by hand is the one continued by, until the song starts over", () => {
        let state = enterPass(emptyRouteState(), entered(8), SECOND)
        expect(matchingRoute(routes, 8, passOfState(state))).toBe(second)
        state = resetSong(state, song, own())
        expect(matchingRoute(routes, 8, passOfState(state))).toBe(first)
    })
})

describe("the next key while routes are followed", () => {
    const on = { following: true, held: false, editing: false, ended: true, repeat: false }
    const none = { route: null, swallow: false }

    it("takes the route the page continues by", () => {
        expect(followKey(routes, 8, FIRST, on)).toEqual({ route: first, swallow: true })
        expect(followKey(routes, 5, FIRST, on)).toEqual({ route: loop, swallow: true })
    })

    it("is left alone while routes are not followed, while editing, and before the end of the slide", () => {
        expect(followKey(routes, 8, FIRST, { ...on, following: false })).toEqual(none)
        expect(followKey(routes, 8, FIRST, { ...on, editing: true })).toEqual(none)
        expect(followKey(routes, 8, FIRST, { ...on, ended: false })).toEqual(none)
        // a page that continues by no route the pass asks for
        expect(followKey(routes, 4, FIRST, on)).toEqual(none)
        expect(followKey(routes, 8, null, on)).toEqual(none)
    })

    it("is swallowed right after a jump, and held at the end of a page that continues by a route", () => {
        const held = { route: null, swallow: true }
        expect(followKey(routes, 8, FIRST, { ...on, held: true })).toEqual(held)
        expect(followKey(routes, 4, FIRST, { ...on, held: true })).toEqual(held)
        expect(followKey(routes, 8, FIRST, { ...on, repeat: true })).toEqual(held)
        // held where no route continues the page, or before the end of the slide: the normal next
        expect(followKey(routes, 4, FIRST, { ...on, repeat: true })).toEqual(none)
        expect(followKey(routes, 8, FIRST, { ...on, repeat: true, ended: false })).toEqual(none)
    })

    it("keeps the page where the route of it is broken, and takes nothing in its place", () => {
        const broken: Route = { ...first, to: null, error: "missing" }
        const fallback: Route = { ...loop, id: "r-default", from: 8, to: 4, repeat: null }
        const kept = { route: null, swallow: true, refused: "missing" }
        // the route of the pass is broken: the page stays, and neither the default route nor the normal next is taken
        expect(followKey([broken, fallback, second], 8, FIRST, on)).toEqual(kept)
        expect(followKey([broken], 8, FIRST, on)).toEqual(kept)
        // held: the same
        expect(followKey([broken, fallback, second], 8, FIRST, { ...on, repeat: true })).toEqual(kept)
        // a default one that is broken keeps the page the same way
        expect(followKey([{ ...fallback, to: null, error: "missing" }], 8, null, on)).toEqual(kept)
        expect(followKey([{ ...fallback, to: null, error: "missing" }], 8, "custom:第三遍", on)).toEqual(kept)
        // the second pass is whole, and a pass nothing asks for goes by the whole default one
        expect(followKey([broken, fallback, second], 8, SECOND, on)).toEqual({ route: second, swallow: true })
        expect(followKey([broken, fallback, second], 8, "custom:第三遍", on)).toEqual({ route: fallback, swallow: true })
    })

    it("leaves the key to the normal next where no route continues the page, or where routes are not followed", () => {
        // a page whose only routes ask for another pass, with no default one
        expect(followKey([second], 8, FIRST, on)).toEqual(none)
        expect(followKey([second], 8, null, on)).toEqual(none)
        // a page with no route at all
        expect(followKey(routes, 4, FIRST, on)).toEqual(none)
        // routes not followed: a whole route or a broken one changes nothing
        expect(followKey([first], 8, FIRST, { ...on, following: false })).toEqual(none)
        expect(followKey([{ ...first, to: null }], 8, FIRST, { ...on, following: false })).toEqual(none)
        // before the end of the slide the key reveals, as it always does
        expect(followKey([{ ...first, to: null }], 8, FIRST, { ...on, ended: false })).toEqual(none)
    })
})

describe("a jump the show does not hold as the view shows it", () => {
    const page = { id: "s3", parent: "s" } as SlideData

    it("is refused as stale where the show no longer holds the route, or holds it broken", () => {
        expect(refusalOf(null, page, false)).toBe("stale")
        expect(refusalOf({ ...first, to: null }, page, false)).toBe("stale")
    })

    it("is refused as missing where the page it would go to is gone", () => {
        expect(refusalOf(first, undefined, false)).toBe("missing")
        expect(refusalOf(first, page, false)).toBeNull()
    })

    it("is made, unless the next key finds the page disabled: a click is not strict", () => {
        const disabled = { ...page, disabled: true } as SlideData
        expect(refusalOf(first, disabled, true)).toBe("disabled")
        expect(refusalOf(first, disabled, false)).toBeNull()
        expect(refusalOf(first, { ...page, disabled: false }, true)).toBeNull()
    })
})

describe("the route as the show holds it now", () => {
    // A stand as linkStand makes one, with every route of the layout; a stand made by hand needs no links and no reader.
    const now: LinkStand = { layout, locked: [], ground: "ground", routes: routes.map((route) => ({ ...route })), writable: true }
    const held = (routes: Route[]): LinkStand => ({ ...now, routes })

    it("is the one the view shows where both say the same", () => {
        expect(liveRoute(now, layout, { ...first })).toEqual(first)
    })

    it("is nothing where the copy of the view names other pages than the show does", () => {
        const moved = [...layout]
        ;[moved[3], moved[4]] = [moved[4], moved[3]]
        expect(liveRoute(held(routes), moved, first)).toBeNull()
        // a copy that lists fewer pages than the show does
        expect(liveRoute(held(routes), layout.slice(1), first)).toBeNull()
        expect(liveRoute({ ...now, ground: null }, layout, first)).toBeNull()
        // what a page refers to is not which page it is
        expect(
            liveRoute(
                now,
                layout.map((slide) => ({ ...slide, sectionPageTarget: "x" })),
                first
            )
        ).toEqual(first)
    })

    it("is nothing where the show no longer holds the jump the copy shows", () => {
        // the route is gone
        expect(liveRoute(held([second, loop]), layout, first)).toBeNull()
        // it goes elsewhere now
        expect(liveRoute(held([{ ...first, to: 4 }, second, loop]), layout, first)).toBeNull()
        expect(liveRoute(held([{ ...loop, repeat: { start: 3, total: 2, levels: null } }, first, second]), layout, loop)).toBeNull()
        expect(liveRoute(held([{ ...loop, repeat: { start: 4, total: 3, levels: null } }, first, second]), layout, loop)).toBeNull()
        expect(liveRoute(held([{ ...first, next: null }, second, loop]), layout, first)).toBeNull()
        // it asks for another pass now
        expect(liveRoute(held([{ ...first, when: SECOND }, second, loop]), layout, first)).toBeNull()
        // its page is gone, in the show or in the copy
        expect(liveRoute(held([{ ...first, to: null, error: "missing" }, second, loop]), layout, first)).toBeNull()
        expect(liveRoute(now, layout, { ...first, to: null })).toBeNull()
    })

    it("is nothing in the place of a rule that was deleted and made anew: another id is another rule", () => {
        expect(liveRoute(held([{ ...first, id: "made-anew" }, second, loop]), layout, first)).toBeNull()
        // nor a rule the copy shows on another page
        expect(liveRoute(held([{ ...first, from: 7 }, second, loop]), layout, first)).toBeNull()
    })

    it("tells the legacy links apart, which are all listed under the one id, by their page", () => {
        const link = (from: number, to: number | null): Route => ({ id: "legacy", from, to, when: null, next: null, sourceLevels: null, targetLevels: null, repeat: null, legacy: true })
        expect(liveRoute(held([link(2, 6), link(5, 3)]), layout, link(5, 3))).toEqual(link(5, 3))
        // the copy shows a link on a page the show has none
        expect(liveRoute(held([link(2, 6)]), layout, link(5, 3))).toBeNull()
        // a legacy link is not an edited rule of the same page
        expect(liveRoute(held([link(8, 3)]), layout, { ...first, id: "legacy" })).toBeNull()
    })
})

describe("the end of a slide", () => {
    const done = { line: 0, shown: 0, lines: null, click: false, clicks: 0, reveal: 0, reveals: 0 }

    it("is reached where nothing divides or reveals the slide", () => {
        expect(slideEnded(done)).toBe(true)
        // lines there are, but no style divides them
        expect(slideEnded({ ...done, lines: 5 })).toBe(true)
        expect(slideEnded({ ...done, lines: 0 })).toBe(true)
    })

    it("waits for the lines a style divides the slide into", () => {
        // five lines, two at a time: the first three parts are not the end
        const split = { ...done, shown: 2, lines: 5 }
        expect(slideEnded({ ...split, line: 0 })).toBe(false)
        expect(slideEnded({ ...split, line: 2 })).toBe(false)
        expect(slideEnded({ ...split, line: 4 })).toBe(true)
        expect(slideEnded({ ...split, line: 8 })).toBe(true)
        // four lines, two at a time: the third part is the end
        expect(slideEnded({ ...split, lines: 4, line: 2 })).toBe(true)
        expect(slideEnded({ ...split, lines: 4, line: 0 })).toBe(false)
    })

    it("waits for a click that reveals, and for the lines revealed one by one", () => {
        expect(slideEnded({ ...done, clicks: 2, click: false })).toBe(false)
        expect(slideEnded({ ...done, clicks: 2, click: true })).toBe(true)
        // no item is revealed by a click: nothing to wait for
        expect(slideEnded({ ...done, click: false })).toBe(true)
        expect(slideEnded({ ...done, reveals: 3, reveal: 2 })).toBe(false)
        expect(slideEnded({ ...done, reveals: 3, reveal: 3 })).toBe(true)
        expect(slideEnded({ ...done, reveals: 0, reveal: 0 })).toBe(true)
        // both: each has to be done
        expect(slideEnded({ ...done, clicks: 1, click: true, reveals: 3, reveal: 1 })).toBe(false)
        expect(slideEnded({ ...done, clicks: 1, click: false, reveals: 3, reveal: 3 })).toBe(false)
        expect(slideEnded({ ...done, clicks: 1, click: true, reveals: 3, reveal: 3 })).toBe(true)
    })
})

describe("a page reached by a jump", () => {
    const page = { id: "s", layout: "main", index: 3 }

    it("is the show, the layout and the page, set on the output now and not before", () => {
        // the slide of an output is a new object each time it is set
        expect(slideReached(undefined, { ...page }, "s", "main", 3)).toBe(true)
        expect(slideReached({ ...page }, { ...page }, "s", "main", 3)).toBe(true)
    })

    it("is not a slide the output held all along, so a page that repeats from itself is jumped to for real", () => {
        const shown = { ...page }
        // an update that touched something else left the same slide object
        expect(slideReached(shown, shown, "s", "main", 3)).toBe(false)
        expect(slideReached(shown, null, "s", "main", 3)).toBe(false)
    })

    it("is not another show, layout or page, whatever was set", () => {
        expect(slideReached(undefined, { ...page, layout: "other" }, "s", "main", 3)).toBe(false)
        expect(slideReached(undefined, { ...page, id: "a" }, "s", "main", 3)).toBe(false)
        expect(slideReached(undefined, { ...page, index: 4 }, "s", "main", 3)).toBe(false)
        // no layout to compare with
        expect(slideReached(undefined, { ...page }, "s", undefined, 3)).toBe(false)
    })
})

describe("what the player shows", () => {
    it("names the tags of the chosen levels only, outermost first", () => {
        const tags = [
            { level: 2, label: "custom:第一遍" },
            { level: 1, label: "chorus" },
            { level: 0, label: "verse" }
        ]
        expect(levelTags(tags, null)).toEqual(["custom:第一遍", "chorus", "verse"])
        expect(levelTags(tags, [1, 0])).toEqual(["chorus", "verse"])
        expect(levelTags(tags, [])).toEqual([])
        expect(tagNames(tags, null, (label) => label.replace(/^custom:/, ""))).toEqual(["第一遍", "chorus", "verse"])
        // a name that repeats right after itself is said once
        expect(
            tagNames(
                [
                    { level: 1, label: "custom:副歌" },
                    { level: 0, label: "chorus" }
                ],
                null,
                () => "副歌"
            )
        ).toEqual(["副歌"])
        expect(
            tagNames(
                [
                    { level: 1, label: "custom:副歌" },
                    { level: 0, label: "verse" },
                    { level: 0, label: "custom:副歌" }
                ],
                null,
                (label) => label.replace(/^custom:/, "")
            )
        ).toEqual(["副歌", "verse", "副歌"])
    })

    it("shows each route leaving a page with where it goes from the lap it is in", () => {
        const fresh = emptyRouteState()
        const atNine = routeBadges(routes, 8, FIRST, fresh, layout.length)
        expect(atNine.map((badge) => [badge.route.id, badge.match, badge.to, badge.number])).toEqual([
            ["r-first", true, 3, "4"],
            ["r-second", false, 9, "10"]
        ])
        // the second pass is entered: the other one is the match
        expect(routeBadges(routes, 8, SECOND, fresh, layout.length).map((badge) => badge.match)).toEqual([false, true])
        // the loop at page 6: back to page 4 in the first two laps, out to page 9 in the last
        const lap = (n: number) => routeBadges(routes, 5, FIRST, lapped(n), layout.length)[0]
        expect(lap(1)).toMatchObject({ match: true, broken: false, to: 3, number: "4", lap: 1, total: 3, repeat: true, final: false, start: 3 })
        expect(lap(3)).toMatchObject({ to: 8, number: "9", lap: 3, final: true })
        expect(routeBadges(routes, 5, FIRST, fresh, layout.length)[0]).toMatchObject({ lap: 1 })
    })

    it("shows a route whose page is gone as broken, and never as the match of a pass it does not ask for", () => {
        const gone: Route = { ...second, to: null, error: "missing" }
        const far: Route = { ...second, id: "r-far", to: 40 }
        const badges = routeBadges([gone, far, first], 8, FIRST, emptyRouteState(), layout.length)
        expect(badges.map((badge) => [badge.match, badge.broken, badge.to, badge.number])).toEqual([
            [false, true, null, ""],
            [false, true, null, ""],
            [true, false, 3, "4"]
        ])
        expect(routeBadges([], 8, null, emptyRouteState(), layout.length)).toEqual([])
    })
})

describe("the tags a badge shows for where a route goes", () => {
    // Page 4 (index 3), where the loop returns to, carries the first pass above a break; page 9 (index 8), where it exits, the second pass above an outro.
    const tags = (page: number) =>
        page === 3
            ? [
                  { level: 1, label: FIRST },
                  { level: 0, label: "break" }
              ]
            : page === 8
              ? [
                    { level: 1, label: SECOND },
                    { level: 0, label: "outro" }
                ]
              : []
    const name = (label: string) => label.replace(/^custom:/, "")
    const goes = (start: number[] | null, exit: number[] | null): Route => ({ ...loop, repeat: { start: 3, total: 3, levels: start }, targetLevels: exit })
    const badge = (route: Route, lap: number) => routeBadges([route], 5, FIRST, lapped(lap), layout.length)[0]

    it("are those chosen for the repeat, from the page it returns to, while it still goes round", () => {
        // null: all of them
        const all = badge(goes(null, [0]), 1)
        expect(all).toMatchObject({ to: 3, final: false, levels: null })
        expect(landingNames(all, tags, name)).toEqual([name(FIRST), "break"])
        // []: none
        const none = badge(goes([], [0]), 2)
        expect(none.levels).toEqual([])
        expect(landingNames(none, tags, name)).toEqual([])
        // a level chosen
        expect(landingNames(badge(goes([0], null), 1), tags, name)).toEqual(["break"])
        expect(landingNames(badge(goes([1], null), 1), tags, name)).toEqual([name(FIRST)])
    })

    it("are those chosen for the exit from the lap it exits, whatever was chosen for the repeat", () => {
        const last = badge(goes([0], [1]), 3)
        expect(last).toMatchObject({ to: 8, final: true, levels: [1] })
        expect(landingNames(last, tags, name)).toEqual([name(SECOND)])
        // null: all of them; []: none
        expect(landingNames(badge(goes([], null), 3), tags, name)).toEqual([name(SECOND), "outro"])
        expect(landingNames(badge(goes(null, []), 3), tags, name)).toEqual([])
        // the exit taken early is the exit of the last lap, not the jump of the lap it is in
        const route = goes([0], [1])
        expect(landingLevels(route, 2)).toEqual([0])
        expect(landingLevels(route, lapTotal(route))).toEqual([1])
    })

    it("are those chosen for the exit where the route does not go round", () => {
        const plain: Route = { ...second, from: 5, to: 8, targetLevels: [1] }
        const once = routeBadges([plain], 5, null, emptyRouteState(), layout.length)[0]
        expect(once).toMatchObject({ repeat: false, final: true, levels: [1] })
        expect(landingNames(once, tags, name)).toEqual([name(SECOND)])
        expect(landingLevels({ ...plain, targetLevels: null }, 1)).toBeNull()
        expect(landingLevels({ ...plain, targetLevels: [] }, 1)).toEqual([])
        // a repeat that cannot return counts one lap, and shows the exit from the first
        const stuck = { ...loop, repeat: { start: null, total: 3, levels: [0] }, targetLevels: [1] }
        expect(landingLevels(stuck, 1)).toEqual([1])
    })

    it("are none for a route whose page is gone", () => {
        const gone = routeBadges([{ ...loop, to: 40, targetLevels: null }], 5, FIRST, lapped(3), layout.length)[0]
        expect(gone.broken).toBe(true)
        expect(landingNames(gone, tags, name)).toEqual([])
    })
})

describe("the tags of the page a route leaves from", () => {
    // Page 9 (index 8) carries the first pass on its outer level and a chorus on its inner one.
    const tags = [
        { level: 1, label: FIRST },
        { level: 0, label: "custom:副歌" }
    ]
    const name = (label: string) => label.replace(/^custom:/, "")

    it("are those of the levels chosen for them: all where none in particular was chosen, none for an empty list", () => {
        expect(sourceNames({ ...second, sourceLevels: null }, tags, name)).toEqual([name(FIRST), "副歌"])
        expect(sourceNames({ ...second, sourceLevels: [] }, tags, name)).toEqual([])
        expect(sourceNames({ ...second, sourceLevels: [0] }, tags, name)).toEqual(["副歌"])
        expect(sourceNames({ ...second, sourceLevels: [1] }, tags, name)).toEqual([name(FIRST)])
        // a level the page carries no tag on
        expect(sourceNames({ ...second, sourceLevels: [2] }, tags, name)).toEqual([])
        expect(tagNames(tags, null, name, FIRST)).toEqual(["副歌"])
    })

    it("leave out the tag the route is conditional on, and any other that reads the same", () => {
        // the route of the first pass: its tag is said on its own
        expect(sourceNames({ ...first, sourceLevels: null }, tags, name)).toEqual(["副歌"])
        expect(sourceNames({ ...first, sourceLevels: [1] }, tags, name)).toEqual([])
        // the route of the second pass: the first pass is a name of the page like any other
        expect(sourceNames({ ...second, sourceLevels: null }, tags, name)).toEqual([name(FIRST), "副歌"])
        // another tag that reads as the conditional one is not said twice
        const alike = [
            { level: 1, label: "custom:副歌" },
            { level: 0, label: "chorus" }
        ]
        expect(sourceNames({ ...first, when: "chorus", sourceLevels: null }, alike, () => "副歌")).toEqual([])
        expect(sourceNames({ ...first, when: null, sourceLevels: null }, alike, () => "副歌")).toEqual(["副歌"])
    })
})
