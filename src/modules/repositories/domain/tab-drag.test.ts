import { describe, expect, it } from "vitest"

import { tabDropIndex, tabShift, type TabSlot } from "./tab-drag"

// Three tabs 100 px wide with 4 px between them; the last one is wider.
const SLOTS: readonly TabSlot[] = [
  { left: 0, width: 100 },
  { left: 104, width: 100 },
  { left: 208, width: 140 },
]

describe("tabDropIndex", () => {
  it("keeps the tab in its place until its middle passes a neighbour's", () => {
    expect(tabDropIndex(SLOTS, 0, 0)).toBe(0)
    expect(tabDropIndex(SLOTS, 0, 100)).toBe(0)
    expect(tabDropIndex(SLOTS, 0, 110)).toBe(1)
  })

  it("follows the pointer to the right, up to the last place", () => {
    expect(tabDropIndex(SLOTS, 0, 240)).toBe(2)
    expect(tabDropIndex(SLOTS, 0, 2000)).toBe(2)
  })

  it("follows the pointer to the left, down to the first place", () => {
    expect(tabDropIndex(SLOTS, 2, -40)).toBe(2)
    expect(tabDropIndex(SLOTS, 2, -130)).toBe(1)
    expect(tabDropIndex(SLOTS, 2, -2000)).toBe(0)
  })

  it("leaves an unknown tab where it is", () => {
    expect(tabDropIndex(SLOTS, 7, 300)).toBe(7)
  })
})

describe("tabShift", () => {
  it("moves the tabs passed towards the place left, by the tab and a gap", () => {
    expect(tabShift(SLOTS, 1, 0, 2)).toBe(-104)
    expect(tabShift(SLOTS, 2, 0, 2)).toBe(-104)
    expect(tabShift(SLOTS, 0, 2, 0)).toBe(144)
    expect(tabShift(SLOTS, 1, 2, 0)).toBe(144)
  })

  it("leaves the dragged tab and the tabs not passed where they are", () => {
    expect(tabShift(SLOTS, 0, 0, 2)).toBe(0)
    expect(tabShift(SLOTS, 2, 0, 1)).toBe(0)
    expect(tabShift(SLOTS, 1, 1, 1)).toBe(0)
  })
})
