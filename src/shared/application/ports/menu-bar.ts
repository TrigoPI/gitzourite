import { assertNever } from "@/shared/domain"

/** Cmd and a key, with Shift or not, and Option: Cmd is implied. */
export interface MenuBarShortcut {
  /** An uppercase letter, "P", or an arrow, "Left" or "Right". */
  readonly letter: string
  readonly shift: boolean
  /** Left out by a shortcut without Option. */
  readonly alt?: boolean
}

/** An entry that does something in the app when chosen. */
export interface MenuBarCommand {
  readonly kind: "command"
  /** Unique across the menu bar, stable across renders. */
  readonly id: string
  readonly label: string
  /** False when it does nothing now: it stays listed, greyed. */
  readonly enabled: boolean
  /** Whether it carries a check mark; left out by one that never does. */
  readonly checked?: boolean
  readonly shortcut?: MenuBarShortcut
  readonly run: () => void
}

/** An entry that opens more entries. */
export interface MenuBarSubmenu {
  readonly kind: "submenu"
  readonly id: string
  readonly label: string
  readonly enabled: boolean
  readonly sections: MenuBarSections
}

/**
 * What the system does by itself, on its own shortcut: the clipboard, the
 * window, the application.
 */
export type SystemCommand =
  | "about"
  | "services"
  | "hide"
  | "hide-others"
  | "show-all"
  | "quit"
  | "close-window"
  | "undo"
  | "redo"
  | "cut"
  | "copy"
  | "paste"
  | "select-all"
  | "full-screen"
  | "minimize"
  | "zoom"
  | "bring-all-to-front"

export interface MenuBarSystemEntry {
  readonly kind: "system"
  readonly command: SystemCommand
  readonly label: string
}

export type MenuBarEntry = MenuBarCommand | MenuBarSubmenu | MenuBarSystemEntry

/** Entries that belong together, a separator between one section and the next. */
export type MenuBarSections = readonly (readonly MenuBarEntry[])[]

/**
 * A menu of the bar. The system adds its own entries to two of them: the
 * list of windows to `window`, the search of every menu to `help`.
 */
export interface MenuBarMenu {
  readonly id:
    | "application"
    | "file"
    | "edit"
    | "view"
    | "repository"
    | "branch"
    | "history"
    | "window"
    | "help"
  readonly label: string
  readonly sections: MenuBarSections
}

/** The menus at the top of the screen, outside the window. */
export interface MenuBar {
  /**
   * Replaces the whole bar. Of several calls in a row, the last one wins.
   * The system may flip a check mark as its entry is chosen: showing the
   * menus again puts it right.
   */
  show(menus: readonly MenuBarMenu[]): Promise<void>
}

/** Every command of `menus`, those of their submenus included. */
export function commandsOf(
  menus: readonly MenuBarMenu[]
): readonly MenuBarCommand[] {
  return menus.flatMap(({ sections }) => commandsIn(sections))
}

function commandsIn(sections: MenuBarSections): readonly MenuBarCommand[] {
  return sections.flat().flatMap((entry) => {
    switch (entry.kind) {
      case "command":
        return [entry]
      case "submenu":
        return commandsIn(entry.sections)
      case "system":
        return []
      default:
        return assertNever(entry)
    }
  })
}

/** `menus` with every command handed to `choose` instead of run. */
export function withChoice(
  menus: readonly MenuBarMenu[],
  choose: (id: string) => void
): readonly MenuBarMenu[] {
  return menus.map((menu) => ({
    ...menu,
    sections: sectionsWithChoice(menu.sections, choose),
  }))
}

function sectionsWithChoice(
  sections: MenuBarSections,
  choose: (id: string) => void
): MenuBarSections {
  return sections.map((entries) =>
    entries.map((entry) => {
      switch (entry.kind) {
        case "command":
          return {
            ...entry,
            run: () => {
              choose(entry.id)
            },
          }
        case "submenu":
          return {
            ...entry,
            sections: sectionsWithChoice(entry.sections, choose),
          }
        case "system":
          return entry
        default:
          return assertNever(entry)
      }
    })
  )
}
