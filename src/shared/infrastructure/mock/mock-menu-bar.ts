import {
  commandsOf,
  type MenuBar,
  type MenuBarMenu,
} from "@/shared/application"

/**
 * A browser's window has no menu bar of ours: the menus are only kept, for
 * a test to read and choose from.
 */
export class MockMenuBar implements MenuBar {
  #menus: readonly MenuBarMenu[] = []

  /** The menus last shown. */
  get menus(): readonly MenuBarMenu[] {
    return this.#menus
  }

  show(menus: readonly MenuBarMenu[]): Promise<void> {
    this.#menus = menus
    return Promise.resolve()
  }

  /** Chooses an entry as the system would: never one that is greyed. */
  choose(id: string): void {
    const command = commandsOf(this.#menus).find((entry) => entry.id === id)
    if (command?.enabled !== true) {
      throw new Error(`The menu bar offers no "${id}"`)
    }
    command.run()
  }
}
