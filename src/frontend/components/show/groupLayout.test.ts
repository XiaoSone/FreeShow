import { describe, expect, it } from "vitest"
import { groupLayout } from "./groupLayout"

describe("group layout", () => {
    it("keeps slide numbers across repeated groups, disabled slides and standalone titles", () => {
        const song = [{ id: "title" }, { id: "verse", parent: "title", disabled: true }, { id: "background", parent: "title" }]
        const groups = groupLayout([...song, { id: "break" }, ...song])
        expect(groups).toEqual([[0, 1, 2], [3], [4, 5, 6]])
    })

    it("keeps a single song together and handles an empty layout", () => {
        expect(groupLayout([{ id: "intro" }, { id: "verse", parent: "intro" }])).toEqual([[0, 1]])
        expect(groupLayout([])).toEqual([])
    })
})
