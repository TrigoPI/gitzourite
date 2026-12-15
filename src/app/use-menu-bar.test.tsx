import { act, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"

import type { KnownRepository } from "@/modules/repositories"
import { MOCK_REPOSITORIES } from "@/modules/repositories/infrastructure/mock/mock-machine"
import {
  commandsOf,
  GatewayError,
  type MenuBarCommand,
} from "@/shared/application"
import { MockMenuBar } from "@/shared/infrastructure/mock/mock-menu-bar"
import { renderApp } from "@/test/render-app"
import { instantRepositories, known } from "@/test/repositories"
import { htmlThemeClasses } from "@/test/system-theme"

const { gitzourite, canopee, lanterne } = MOCK_REPOSITORIES

interface RenderOptions {
  /** The repository in the only tab; null for no tab. */
  readonly repository?: KnownRepository | null
  readonly path?: string
}

/** The app and its menu bar, once it has read what is open. */
async function renderWithMenuBar({
  repository = gitzourite,
  path = "/",
}: RenderOptions = {}) {
  const menuBar = new MockMenuBar()
  renderApp(path, {
    menuBar,
    repositories: instantRepositories({
      kept: {
        tabs: repository === null ? [] : [known(repository)],
        activePath: repository?.path ?? null,
        recents: [known(canopee)],
      },
    }),
  })
  const command = (id: string): MenuBarCommand => {
    const found = commandsOf(menuBar.menus).find((entry) => entry.id === id)
    if (found === undefined) {
      throw new Error(`No "${id}" in the menu bar`)
    }
    return found
  }
  const choose = (id: string) => {
    act(() => {
      menuBar.choose(id)
    })
  }
  await screen.findByRole("toolbar", { name: "Actions du dépôt" })
  await waitFor(() => {
    expect(command(`repositories:recent:${canopee.path}`).enabled).toBe(true)
  })
  if (repository !== null) {
    await waitFor(() => {
      expect(command("history:go-to-head").enabled).toBe(true)
    })
  }
  return { menuBar, command, choose }
}

function menuLabels(menuBar: MockMenuBar): readonly string[] {
  return menuBar.menus.map(({ label }) => label)
}

describe("The menu bar", () => {
  it("groups the app's actions between the menus macOS expects", async () => {
    const { menuBar } = await renderWithMenuBar()

    expect(menuLabels(menuBar)).toEqual([
      "GitZourite",
      "Fichier",
      "Édition",
      "Présentation",
      "Dépôt",
      "Branche",
      "Historique",
      "Fenêtre",
      "Aide",
    ])
  })

  it("gives each command an id and a shortcut of its own", async () => {
    const { menuBar } = await renderWithMenuBar()
    const commands = commandsOf(menuBar.menus)
    const ids = commands.map(({ id }) => id)
    const shortcuts = commands.flatMap(({ shortcut }) =>
      shortcut === undefined ? [] : [JSON.stringify(shortcut)]
    )

    expect(new Set(ids).size).toBe(ids.length)
    expect(new Set(shortcuts).size).toBe(shortcuts.length)
  })

  it("greys what needs a repository while none is open", async () => {
    const { menuBar, command } = await renderWithMenuBar({ repository: null })

    const enabled = commandsOf(menuBar.menus)
      .filter((entry) => entry.enabled)
      .map(({ id }) => id)

    expect(enabled).toEqual([
      "repositories:open",
      "repositories:clone",
      `repositories:recent:${canopee.path}`,
      "shell:palette",
      "shell:theme:dark",
      "shell:theme:light",
      "shell:theme:system",
      "shell:language:fr",
      "shell:language:en",
    ])
    expect(command("shell:refresh").enabled).toBe(false)
  })

  it("gives Cmd+W to the window once no tab is left to close", async () => {
    const { menuBar, choose } = await renderWithMenuBar()
    const fileEntries = () =>
      menuBar.menus.find(({ id }) => id === "file")?.sections.flat() ?? []
    expect(fileEntries()).not.toContainEqual(
      expect.objectContaining({ command: "close-window" })
    )

    choose("repositories:close-tab")

    await waitFor(() => {
      expect(fileEntries()).toContainEqual(
        expect.objectContaining({ command: "close-window" })
      )
    })
  })

  it("switches the theme, and marks the one chosen", async () => {
    const { command, choose } = await renderWithMenuBar({ repository: null })
    expect(command("shell:theme:dark").checked).toBe(true)

    choose("shell:theme:light")

    expect(htmlThemeClasses()).toEqual(["light"])
    expect(command("shell:theme:light").checked).toBe(true)
    expect(command("shell:theme:dark").checked).toBe(false)
  })

  it("draws the menus again when the choice changes nothing, for the mark the system took off", async () => {
    const { menuBar, choose } = await renderWithMenuBar({ repository: null })
    const show = vi.spyOn(menuBar, "show")

    choose("shell:theme:dark")

    expect(show).toHaveBeenCalledOnce()
  })

  it("speaks the language of the app", async () => {
    const { menuBar, choose } = await renderWithMenuBar({ repository: null })

    choose("shell:language:en")

    await waitFor(() => {
      expect(menuLabels(menuBar)).toContain("Repository")
    })
    expect(menuLabels(menuBar)).toContain("View")
  })

  it("closes the palette for a command chosen outside it", async () => {
    const { choose } = await renderWithMenuBar()
    choose("shell:palette")
    await screen.findByRole("dialog", { name: "Palette de commandes" })

    choose("branches:create")

    expect(
      await screen.findByRole("dialog", { name: "Créer une branche" })
    ).toBeInTheDocument()
    await waitFor(() => {
      expect(
        screen.queryByRole("dialog", { name: "Palette de commandes" })
      ).not.toBeInTheDocument()
    })
  })

  it("lists the local branches, and checks one out", async () => {
    const { menuBar, choose } = await renderWithMenuBar()
    const branches = commandsOf(menuBar.menus).filter(({ id }) =>
      id.startsWith("branches:checkout:")
    )
    const current = branches.find(({ checked }) => checked === true)
    const other = branches.find(({ checked }) => checked !== true)
    if (current === undefined || other === undefined) {
      throw new Error("fixture: a branch checked out, and another")
    }
    expect(current.enabled).toBe(false)

    choose(other.id)

    expect(
      await screen.findByText(new RegExp(`^${other.label} .*checkoutée`))
    ).toBeInTheDocument()
  })

  it("pulls in the mode chosen, which Pull then keeps", async () => {
    const { command, choose } = await renderWithMenuBar()
    await waitFor(() => {
      expect(command("integration:pull").enabled).toBe(true)
    })

    choose("integration:pull:rebase")

    await waitFor(() => {
      expect(command("integration:pull:rebase").checked).toBe(true)
    })
    expect(command("integration:pull:merge").checked).toBe(false)
  })

  it("hides the tags from the graph, and shows them again", async () => {
    const { command, choose } = await renderWithMenuBar()
    const toggle = await screen.findByRole("button", {
      name: "Tags",
      pressed: true,
    })

    choose("history:tags")

    expect(toggle).toHaveAttribute("aria-pressed", "false")
    expect(command("history:tags").checked).toBe(false)
  })

  it("brings the graph back to filter it, from another screen", async () => {
    const { choose } = await renderWithMenuBar({ path: "/nowhere" })
    expect(
      screen.queryByRole("searchbox", { name: "Filtrer les commits" })
    ).not.toBeInTheDocument()

    choose("history:filter")

    await waitFor(() => {
      expect(
        screen.getByRole("searchbox", { name: "Filtrer les commits" })
      ).toHaveFocus()
    })
  })

  it("selects HEAD's commit in the graph", async () => {
    const { choose } = await renderWithMenuBar()

    choose("history:go-to-head")

    expect(
      await screen.findByRole("complementary", { name: "Détail" })
    ).toBeInTheDocument()
  })

  it("offers to stage, then to unstage, as the working copy changes", async () => {
    const { command, choose } = await renderWithMenuBar({ repository: canopee })
    await waitFor(() => {
      expect(command("working-copy:stage-all").enabled).toBe(true)
    })

    choose("working-copy:stage-all")

    await waitFor(() => {
      expect(command("working-copy:stage-all").enabled).toBe(false)
    })
    expect(command("working-copy:unstage-all").enabled).toBe(true)
  })

  it("asks before discarding everything", async () => {
    const { command, choose } = await renderWithMenuBar({ repository: canopee })
    await waitFor(() => {
      expect(command("working-copy:discard-all").enabled).toBe(true)
    })

    choose("working-copy:discard-all")

    const dialog = await screen.findByRole("alertdialog")
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Annuler" })
    )
    expect(command("working-copy:discard-all").enabled).toBe(true)
  })

  it("names the operation stopped on conflicts, to abort and not yet to continue", async () => {
    const { command, choose } = await renderWithMenuBar({
      repository: lanterne,
    })
    await waitFor(() => {
      expect(command("integration:abort")).toMatchObject({
        label: "Abandonner le cherry-pick…",
        enabled: true,
      })
    })
    expect(command("integration:continue").enabled).toBe(false)
    expect(command("integration:show-conflicts").enabled).toBe(true)

    choose("integration:abort")

    expect(await screen.findByRole("alertdialog")).toBeInTheDocument()
  })

  it("says so when the system refuses the menus", async () => {
    const menuBar = new MockMenuBar()
    vi.spyOn(menuBar, "show").mockRejectedValue(new GatewayError("unavailable"))
    renderApp("/", { menuBar })

    expect(
      await screen.findByText("La barre de menus n’a pas pu être mise à jour.")
    ).toBeInTheDocument()
  })
})
