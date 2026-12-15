import { describe, expect, it, vi } from "vitest"

import { describeMenuBarContract } from "@/shared/application/ports/menu-bar.contract"

import { MockMenuBar } from "./mock-menu-bar"

describeMenuBarContract(() => {
  const menuBar = new MockMenuBar()
  return {
    menuBar,
    choose: (id) => {
      menuBar.choose(id)
    },
  }
})

describe("MockMenuBar", () => {
  it("refuses an entry that is greyed, as the system does", async () => {
    const menuBar = new MockMenuBar()
    const run = vi.fn()
    await menuBar.show([
      {
        id: "repository",
        label: "Dépôt",
        sections: [
          [{ kind: "command", id: "push", label: "Push", enabled: false, run }],
        ],
      },
    ])

    expect(() => {
      menuBar.choose("push")
    }).toThrow()
    expect(run).not.toHaveBeenCalled()
  })
})
