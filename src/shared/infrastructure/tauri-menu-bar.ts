import {
  Menu,
  type CheckMenuItemOptions,
  type MenuItemOptions,
  type PredefinedMenuItemOptions,
  type SubmenuOptions,
} from "@tauri-apps/api/menu"

import {
  GatewayError,
  type MenuBar,
  type MenuBarCommand,
  type MenuBarEntry,
  type MenuBarMenu,
  type MenuBarSections,
  type MenuBarShortcut,
  type SystemCommand,
} from "@/shared/application"
import { assertNever } from "@/shared/domain"

type TauriEntry =
  | MenuItemOptions
  | CheckMenuItemOptions
  | PredefinedMenuItemOptions
  | SubmenuOptions

/**
 * The ids by which Tauri hands a menu to macOS as the one it lists the
 * windows in, and the one it puts the search of every menu in (tauri's
 * WINDOW_SUBMENU_ID and HELP_SUBMENU_ID).
 */
const SYSTEM_MENU_IDS: Partial<Record<MenuBarMenu["id"], string>> = {
  window: "__tauri_window_menu__",
  help: "__tauri_help_menu__",
}

const SYSTEM_ITEMS: Record<SystemCommand, PredefinedMenuItemOptions["item"]> = {
  // null: the name and version of tauri.conf.json.
  about: { About: null },
  services: "Services",
  hide: "Hide",
  "hide-others": "HideOthers",
  "show-all": "ShowAll",
  quit: "Quit",
  "close-window": "CloseWindow",
  undo: "Undo",
  redo: "Redo",
  cut: "Cut",
  copy: "Copy",
  paste: "Paste",
  "select-all": "SelectAll",
  "full-screen": "Fullscreen",
  minimize: "Minimize",
  zoom: "Maximize",
  "bring-all-to-front": "BringAllToFront",
}

/** The native menu bar, through Tauri's menu API. */
export class TauriMenuBar implements MenuBar {
  #latest: readonly MenuBarMenu[] = []
  #shown: Menu | null = null
  /** The replacement under way: two at once could end in either order. */
  #turn: Promise<void> = Promise.resolve()

  show(menus: readonly MenuBarMenu[]): Promise<void> {
    this.#latest = menus
    const turn = this.#turn.then(() =>
      // Menus a later call replaced meanwhile are not worth drawing.
      this.#latest === menus ? this.#replace(menus) : undefined
    )
    // The caller hears of a failure; the next call runs all the same.
    this.#turn = turn.catch(() => undefined)
    return turn
  }

  async #replace(menus: readonly MenuBarMenu[]): Promise<void> {
    try {
      const menu = await Menu.new({
        items: menus.map(({ id, label, sections }) => ({
          ...systemMenuId(id),
          text: label,
          items: tauriEntries(sections),
        })),
      })
      const replaced = await menu.setAsAppMenu()
      const previous = this.#shown
      this.#shown = menu
      // Both name the menu replaced, which Rust keeps until each is closed.
      await Promise.all([replaced?.close(), previous?.close()])
    } catch (cause: unknown) {
      throw new GatewayError("unavailable", { cause })
    }
  }
}

function systemMenuId(id: MenuBarMenu["id"]): { readonly id?: string } {
  const systemId = SYSTEM_MENU_IDS[id]
  return systemId === undefined ? {} : { id: systemId }
}

/** The sections one after the other, a separator between two with entries. */
function tauriEntries(sections: MenuBarSections): TauriEntry[] {
  return sections
    .filter((entries) => entries.length > 0)
    .flatMap((entries, index) => [
      ...(index === 0 ? [] : [{ item: "Separator" } as const]),
      ...entries.map(tauriEntry),
    ])
}

function tauriEntry(entry: MenuBarEntry): TauriEntry {
  switch (entry.kind) {
    case "command":
      return tauriCommand(entry)
    case "submenu":
      return {
        text: entry.label,
        enabled: entry.enabled,
        items: tauriEntries(entry.sections),
      }
    case "system":
      return { item: SYSTEM_ITEMS[entry.command], text: entry.label }
    default:
      return assertNever(entry)
  }
}

/**
 * Sent without its id, so Tauri makes one: it keeps the handlers by id, and
 * as it drops the menu replaced, it would take with it the handler the new
 * one registered under the same id.
 */
function tauriCommand({
  label,
  enabled,
  checked,
  shortcut,
  run,
}: MenuBarCommand): MenuItemOptions | CheckMenuItemOptions {
  return {
    text: label,
    enabled,
    ...(checked !== undefined && { checked }),
    ...(shortcut !== undefined && { accelerator: acceleratorOf(shortcut) }),
    action: () => {
      run()
    },
  }
}

function acceleratorOf({ letter, shift, alt }: MenuBarShortcut): string {
  return [
    "CmdOrCtrl",
    ...(alt === true ? ["Alt"] : []),
    ...(shift ? ["Shift"] : []),
    letter,
  ].join("+")
}
