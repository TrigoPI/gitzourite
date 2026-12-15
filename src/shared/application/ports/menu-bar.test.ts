import { describe, expect, it, vi } from "vitest"

import { commandsOf, withChoice, type MenuBarMenu } from "./menu-bar"

const run = vi.fn()

const MENUS: readonly MenuBarMenu[] = [
  {
    id: "file",
    label: "Fichier",
    sections: [
      [{ kind: "command", id: "open", label: "Ouvrir", enabled: true, run }],
      [{ kind: "system", command: "close-window", label: "Fermer" }],
    ],
  },
  {
    id: "view",
    label: "Présentation",
    sections: [
      [
        {
          kind: "submenu",
          id: "theme",
          label: "Thème",
          enabled: true,
          sections: [
            [
              {
                kind: "command",
                id: "dark",
                label: "Sombre",
                enabled: true,
                run,
              },
            ],
          ],
        },
      ],
    ],
  },
]

describe("commandsOf", () => {
  it("lists the commands of every menu and submenu, not the system's", () => {
    expect(commandsOf(MENUS).map(({ id }) => id)).toEqual(["open", "dark"])
  })
})

describe("withChoice", () => {
  it("hands each command's id over instead of running it", () => {
    const choose = vi.fn()

    for (const command of commandsOf(withChoice(MENUS, choose))) {
      command.run()
    }

    expect(choose.mock.calls).toEqual([["open"], ["dark"]])
    expect(run).not.toHaveBeenCalled()
  })
})
