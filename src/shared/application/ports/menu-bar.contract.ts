import { describe, expect, it, vi } from "vitest"

import type { MenuBar, MenuBarCommand, MenuBarMenu } from "./menu-bar"

/**
 * An adapter, and the system's side of it: an entry chosen by its id, which
 * these tests also give it as its label.
 */
export interface MenuBarHarness {
  readonly menuBar: MenuBar
  /** Chooses the entry the bar shows under `id`; throws when it shows none. */
  readonly choose: (id: string) => void
}

function command(id: string, run: () => void): MenuBarCommand {
  return { kind: "command", id, label: id, enabled: true, run }
}

function branchMenu(entry: MenuBarCommand): MenuBarMenu {
  return { id: "branch", label: "Branche", sections: [[entry]] }
}

/** What every MenuBar adapter does, whatever draws the menus. */
export function describeMenuBarContract(createHarness: () => MenuBarHarness) {
  describe("MenuBar contract", () => {
    it("runs the command chosen, and no other", async () => {
      const { menuBar, choose } = createHarness()
      const push = vi.fn()
      const fetch = vi.fn()
      await menuBar.show([
        {
          id: "repository",
          label: "Dépôt",
          sections: [[command("fetch", fetch)], [command("push", push)]],
        },
      ])

      choose("push")

      expect(push).toHaveBeenCalledOnce()
      expect(fetch).not.toHaveBeenCalled()
    })

    it("runs a command of a submenu", async () => {
      const { menuBar, choose } = createHarness()
      const checkout = vi.fn()
      await menuBar.show([
        {
          id: "branch",
          label: "Branche",
          sections: [
            [
              {
                kind: "submenu",
                id: "checkout",
                label: "Checkout",
                enabled: true,
                sections: [[command("checkout:main", checkout)]],
              },
            ],
          ],
        },
      ])

      choose("checkout:main")

      expect(checkout).toHaveBeenCalledOnce()
    })

    it("shows the last menus of several calls in a row", async () => {
      const { menuBar, choose } = createHarness()
      const run = vi.fn()

      await Promise.all([
        menuBar.show([branchMenu(command("old", vi.fn()))]),
        menuBar.show([branchMenu(command("older", vi.fn()))]),
        menuBar.show([branchMenu(command("new", run))]),
      ])

      choose("new")
      expect(run).toHaveBeenCalledOnce()
      expect(() => {
        choose("old")
      }).toThrow()
    })
  })
}
