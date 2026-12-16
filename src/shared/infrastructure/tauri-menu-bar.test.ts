import { clearMocks, mockIPC } from "@tauri-apps/api/mocks"
import { afterEach, describe, expect, it, vi } from "vitest"
import { z } from "zod"

import type { MenuBarMenu } from "@/shared/application"
import { describeMenuBarContract } from "@/shared/application/ports/menu-bar.contract"
import { tauriRejection } from "@/test/tauri-ipc"

import { TauriMenuBar } from "./tauri-menu-bar"

/** An entry as it crosses to Rust, its handler a channel. */
interface SentEntry {
  readonly id?: string | undefined
  readonly text?: string | undefined
  readonly item?: unknown
  readonly enabled?: boolean | undefined
  readonly checked?: boolean | undefined
  readonly accelerator?: string | undefined
  readonly items?: readonly SentEntry[] | undefined
  readonly handler?: { readonly onmessage: (id: string) => void } | undefined
}

const sentEntry: z.ZodType<SentEntry> = z.lazy(() =>
  z.object({
    id: z.string().optional(),
    text: z.string().optional(),
    item: z.unknown().optional(),
    enabled: z.boolean().optional(),
    checked: z.boolean().optional(),
    accelerator: z.string().optional(),
    items: z.array(sentEntry).optional(),
    handler: z
      .custom<{ onmessage: (id: string) => void }>(
        (value) =>
          typeof value === "object" && value !== null && "onmessage" in value
      )
      .optional(),
  })
)
const newMenuArguments = z.object({
  kind: z.literal("Menu"),
  options: z.object({ items: z.array(sentEntry) }),
})
const menuArguments = z.object({ rid: z.number() })

/**
 * Stands for Tauri's menu plugin: the menus it holds, and the one the bar
 * shows. It starts on the menu Tauri gives every app. Like Rust, it keeps
 * the handlers by their entry's id, and forgets those of a menu once
 * nothing holds it: even one a newer menu registered under the same id.
 */
function fakeMenuPlugin(): {
  shown: () => readonly SentEntry[]
  held: () => readonly number[]
  choose: (label: string) => void
} {
  const held = new Map<number, readonly SentEntry[]>()
  const handlers = new Map<string, (id: string) => void>()
  let lastId = 0
  let shown: readonly SentEntry[] = []
  const nextId = () => {
    lastId += 1
    return lastId
  }
  const hold = (entries: readonly SentEntry[]) => {
    const rid = nextId()
    held.set(rid, entries)
    return [rid, `menu-${rid}`]
  }
  const register = (entries: readonly SentEntry[]): readonly SentEntry[] =>
    entries.map((entry) => {
      const id = entry.id ?? `generated-${nextId()}`
      if (entry.handler !== undefined) {
        handlers.set(id, entry.handler.onmessage)
      }
      return { ...entry, id, items: register(entry.items ?? []) }
    })
  const close = (rid: number) => {
    const entries = held.get(rid)
    held.delete(rid)
    if (
      entries !== undefined &&
      entries !== shown &&
      ![...held.values()].includes(entries)
    ) {
      for (const { id } of flatten(entries)) {
        handlers.delete(id ?? "")
      }
    }
  }
  mockIPC((command, args) => {
    switch (command) {
      case "plugin:menu|new":
        return hold(register(newMenuArguments.parse(args).options.items))
      case "plugin:menu|set_as_app_menu": {
        const replaced = shown
        shown = held.get(menuArguments.parse(args).rid) ?? []
        // As Rust does: the menu replaced comes back under an id of its own.
        return hold(replaced)
      }
      case "plugin:resources|close":
        close(menuArguments.parse(args).rid)
        return null
      default:
        throw new Error(`unexpected ${command}`)
    }
  })
  return {
    shown: () => shown,
    held: () => [...held.keys()],
    choose: (label) => {
      const id = flatten(shown).find(({ text }) => text === label)?.id
      const handler = id === undefined ? undefined : handlers.get(id)
      if (id === undefined || handler === undefined) {
        throw new Error(`Nothing answers to "${label}"`)
      }
      handler(id)
    },
  }
}

function flatten(entries: readonly SentEntry[]): readonly SentEntry[] {
  return entries.flatMap((entry) => [entry, ...flatten(entry.items ?? [])])
}

const REPOSITORY_MENU: MenuBarMenu = {
  id: "repository",
  label: "Dépôt",
  sections: [
    [
      {
        kind: "command",
        id: "push",
        label: "Push",
        enabled: false,
        shortcut: { letter: "P", shift: false },
        run: vi.fn(),
      },
    ],
    [],
    [
      {
        kind: "command",
        id: "pull",
        label: "Pull",
        enabled: true,
        checked: true,
        shortcut: { letter: "P", shift: true },
        run: vi.fn(),
      },
      {
        kind: "command",
        id: "move-tab-left",
        label: "Déplacer l’onglet à gauche",
        enabled: true,
        shortcut: { letter: "Left", shift: true, alt: true },
        run: vi.fn(),
      },
    ],
  ],
}

afterEach(() => {
  clearMocks()
})

describeMenuBarContract(() => {
  const plugin = fakeMenuPlugin()
  return { menuBar: new TauriMenuBar(), choose: plugin.choose }
})

describe("TauriMenuBar", () => {
  it("draws each entry, with one separator between two sections", async () => {
    const plugin = fakeMenuPlugin()

    await new TauriMenuBar().show([REPOSITORY_MENU])

    expect(plugin.shown()).toMatchObject([
      {
        text: "Dépôt",
        items: [
          { text: "Push", enabled: false, accelerator: "CmdOrCtrl+P" },
          { item: "Separator" },
          {
            text: "Pull",
            enabled: true,
            checked: true,
            accelerator: "CmdOrCtrl+Shift+P",
          },
          {
            text: "Déplacer l’onglet à gauche",
            accelerator: "CmdOrCtrl+Alt+Shift+Left",
          },
        ],
      },
    ])
    // A check mark's place is kept only for what can carry one.
    expect(plugin.shown()[0]?.items?.[0]).not.toHaveProperty("checked")
  })

  it("leaves the clipboard and the window to the system, under its ids", async () => {
    const plugin = fakeMenuPlugin()

    await new TauriMenuBar().show([
      {
        id: "edit",
        label: "Édition",
        sections: [[{ kind: "system", command: "copy", label: "Copier" }]],
      },
      { id: "window", label: "Fenêtre", sections: [] },
      { id: "help", label: "Aide", sections: [] },
    ])

    expect(plugin.shown()).toMatchObject([
      { text: "Édition", items: [{ item: "Copy", text: "Copier" }] },
      { id: "__tauri_window_menu__", text: "Fenêtre" },
      { id: "__tauri_help_menu__", text: "Aide" },
    ])
  })

  it("keeps in Rust only the menu shown, however often it is replaced", async () => {
    const plugin = fakeMenuPlugin()
    const menuBar = new TauriMenuBar()

    await menuBar.show([REPOSITORY_MENU])
    await menuBar.show([REPOSITORY_MENU])
    await menuBar.show([REPOSITORY_MENU])

    expect(plugin.held()).toHaveLength(1)
  })

  it("still answers once the menus are drawn again, entries unchanged", async () => {
    const plugin = fakeMenuPlugin()
    const menuBar = new TauriMenuBar()
    const run = vi.fn()
    const menus: readonly MenuBarMenu[] = [
      {
        id: "branch",
        label: "Branche",
        sections: [
          [
            {
              kind: "command",
              id: "merge",
              label: "Merger",
              enabled: true,
              run,
            },
          ],
        ],
      },
    ]
    await menuBar.show(menus)
    await menuBar.show(menus)

    plugin.choose("Merger")

    expect(run).toHaveBeenCalledOnce()
  })

  it("throws unavailable when the menus are refused, and tries the next", async () => {
    const menuBar = new TauriMenuBar()
    mockIPC(() => tauriRejection("menu.new not allowed"))

    await expect(menuBar.show([REPOSITORY_MENU])).rejects.toMatchObject({
      name: "GatewayError",
      kind: "unavailable",
    })

    const plugin = fakeMenuPlugin()
    await menuBar.show([REPOSITORY_MENU])
    expect(plugin.shown()).toHaveLength(1)
  })
})
