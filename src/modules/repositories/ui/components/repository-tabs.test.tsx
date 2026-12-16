import { act, fireEvent, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"

import { commandsOf } from "@/shared/application"
import { MockMenuBar } from "@/shared/infrastructure/mock/mock-menu-bar"

import { renderApp } from "@/test/render-app"
import { instantRepositories, known } from "@/test/repositories"

import { folderOfRepository } from "../../domain/path"
import { MOCK_REPOSITORIES } from "../../infrastructure/mock/mock-machine"
import { MockWorkspaceStore } from "../../infrastructure/mock/mock-workspace-store"

const { gitzourite, canopee, lanterne } = MOCK_REPOSITORIES

function threeTabs(active: typeof gitzourite) {
  return {
    tabs: [known(gitzourite), known(canopee), known(lanterne)],
    activePath: active.path,
    recents: [],
  }
}

/** The tabs' names, in the order they show. */
function tabOrder(): readonly string[] {
  return screen.getAllByRole("tab").map((tab) => tab.textContent)
}

// Each tab, close button included, is 120 px wide with 4 px between them.
const TAB_WIDTH = 120
const TAB_GAP = 4

/** Lays the tabs out as a browser would: jsdom places nothing. */
function layOutTabs(): void {
  screen.getAllByRole("tab").forEach((tab, index) => {
    const slot = tab.parentElement
    if (slot === null) throw new Error("A tab sits in no slot")
    vi.spyOn(slot, "getBoundingClientRect").mockReturnValue(
      DOMRect.fromRect({
        x: index * (TAB_WIDTH + TAB_GAP),
        y: 0,
        width: TAB_WIDTH,
        height: 28,
      })
    )
  })
}

/** Presses a tab with the main button, at `x`. */
function pressTab(tab: HTMLElement, x: number): void {
  fireEvent.pointerDown(tab, { pointerId: 1, button: 0, clientX: x })
}

/** Presses Cmd+`letter` as the window would, and says if it was taken. */
function pressCommand(letter: string): boolean {
  const event = new KeyboardEvent("keydown", {
    key: letter,
    metaKey: true,
    bubbles: true,
    cancelable: true,
  })
  act(() => {
    document.body.dispatchEvent(event)
  })
  return event.defaultPrevented
}

describe("RepositoryTabs", () => {
  it("shows a tab when it is clicked, and its HEAD in the toolbar", async () => {
    renderApp("/", {
      repositories: instantRepositories({ kept: threeTabs(gitzourite) }),
    })

    await userEvent.click(await screen.findByRole("tab", { name: "canopee" }))

    expect(
      screen.getByRole("tab", { name: "canopee", selected: true })
    ).toBeInTheDocument()
    const toolbar = screen.getByRole("toolbar", { name: "Actions du dépôt" })
    expect(
      await within(toolbar).findByRole("button", { name: "feat/onglets" })
    ).toBeInTheDocument()
  })

  it("focuses a repository already open rather than opening it twice", async () => {
    renderApp("/", {
      repositories: instantRepositories({
        kept: threeTabs(lanterne),
        picks: { "open-repository": [folderOfRepository(canopee.path)] },
      }),
    })
    await screen.findByRole("tab", { name: "lanterne", selected: true })

    // From the keyboard: see repository-selector.test.tsx.
    screen.getByRole("button", { name: "lanterne" }).focus()
    await userEvent.keyboard("{Enter}")
    await userEvent.click(
      await screen.findByRole("menuitem", { name: /Ouvrir un dépôt…/ })
    )

    expect(
      await screen.findByRole("tab", { name: "canopee", selected: true })
    ).toBeInTheDocument()
    expect(screen.getAllByRole("tab")).toHaveLength(3)
  })

  it("closing the tab shown shows its neighbour to the right", async () => {
    renderApp("/", {
      repositories: instantRepositories({ kept: threeTabs(canopee) }),
    })
    await screen.findByRole("tab", { name: "canopee", selected: true })

    await userEvent.click(
      screen.getByRole("button", { name: "Fermer canopee" })
    )

    expect(
      screen.getByRole("tab", { name: "lanterne", selected: true })
    ).toBeInTheDocument()
    expect(
      screen.queryByRole("tab", { name: "canopee" })
    ).not.toBeInTheDocument()
  })

  it("closing the last tab on the right shows the one to its left", async () => {
    renderApp("/", {
      repositories: instantRepositories({ kept: threeTabs(lanterne) }),
    })
    await screen.findByRole("tab", { name: "lanterne", selected: true })

    await userEvent.click(
      screen.getByRole("button", { name: "Fermer lanterne" })
    )

    expect(
      screen.getByRole("tab", { name: "canopee", selected: true })
    ).toBeInTheDocument()
  })

  it("closes the tab shown on Cmd+W, keeping the window open", async () => {
    renderApp("/", {
      repositories: instantRepositories({ kept: threeTabs(gitzourite) }),
    })
    await screen.findByRole("tab", { name: "gitzourite", selected: true })

    expect(pressCommand("w")).toBe(true)

    expect(
      await screen.findByRole("tab", { name: "canopee", selected: true })
    ).toBeInTheDocument()
    expect(screen.getAllByRole("tab")).toHaveLength(2)
  })

  it("leaves Cmd+W to the window once no tab is open", async () => {
    renderApp()
    await screen.findByRole("heading", { name: "Aucun dépôt ouvert" })

    expect(pressCommand("w")).toBe(false)
  })

  it("comes back to the empty state once every tab is closed", async () => {
    renderApp("/", {
      repositories: instantRepositories({
        kept: { tabs: [known(canopee)], activePath: canopee.path, recents: [] },
      }),
    })

    await userEvent.click(
      await screen.findByRole("button", { name: "Fermer canopee" })
    )

    expect(
      await screen.findByRole("heading", { name: "Aucun dépôt ouvert" })
    ).toBeInTheDocument()
    expect(screen.queryByRole("tablist")).not.toBeInTheDocument()
  })

  it("moves a tab dragged past its neighbours, and keeps the new order", async () => {
    const store = new MockWorkspaceStore(threeTabs(gitzourite))
    renderApp("/", {
      repositories: { ...instantRepositories(), workspace: store },
    })
    const dragged = await screen.findByRole("tab", { name: "gitzourite" })
    layOutTabs()

    pressTab(dragged, 60)
    fireEvent.pointerMove(dragged, { pointerId: 1, clientX: 120 })
    fireEvent.pointerMove(dragged, { pointerId: 1, clientX: 330 })
    fireEvent.pointerUp(dragged, { pointerId: 1, clientX: 330 })

    await waitFor(() => {
      expect(tabOrder()).toEqual(["canopee", "lanterne", "gitzourite"])
    })
    const kept = await store.load()
    expect(kept.tabs.map((tab) => tab.name)).toEqual([
      "canopee",
      "lanterne",
      "gitzourite",
    ])
  })

  it("puts a dragged tab back on Escape", async () => {
    renderApp("/", {
      repositories: instantRepositories({ kept: threeTabs(gitzourite) }),
    })
    const dragged = await screen.findByRole("tab", { name: "gitzourite" })
    layOutTabs()

    pressTab(dragged, 60)
    fireEvent.pointerMove(dragged, { pointerId: 1, clientX: 260 })
    fireEvent.keyDown(document.body, { key: "Escape" })
    fireEvent.pointerUp(dragged, { pointerId: 1, clientX: 260 })

    expect(tabOrder()).toEqual(["gitzourite", "canopee", "lanterne"])
    expect(dragged.parentElement).not.toHaveStyle({
      transform: "translateX(200px)",
    })
  })

  it("puts a dragged tab back when the pointer is cancelled", async () => {
    renderApp("/", {
      repositories: instantRepositories({ kept: threeTabs(gitzourite) }),
    })
    const dragged = await screen.findByRole("tab", { name: "gitzourite" })
    layOutTabs()

    pressTab(dragged, 60)
    fireEvent.pointerMove(dragged, { pointerId: 1, clientX: 260 })
    fireEvent.pointerCancel(dragged, { pointerId: 1 })

    expect(tabOrder()).toEqual(["gitzourite", "canopee", "lanterne"])
  })

  it("shows a tab pressed without moving past the threshold", async () => {
    renderApp("/", {
      repositories: instantRepositories({ kept: threeTabs(gitzourite) }),
    })
    const pressed = await screen.findByRole("tab", { name: "lanterne" })
    layOutTabs()

    pressTab(pressed, 300)
    fireEvent.pointerMove(pressed, { pointerId: 1, clientX: 302 })
    fireEvent.pointerUp(pressed, { pointerId: 1, clientX: 302 })
    fireEvent.click(pressed)

    expect(
      await screen.findByRole("tab", { name: "lanterne", selected: true })
    ).toBeInTheDocument()
    expect(tabOrder()).toEqual(["gitzourite", "canopee", "lanterne"])
  })

  it("moves the tab shown from the palette, offering only the ways it can go", async () => {
    renderApp("/", {
      repositories: instantRepositories({ kept: threeTabs(gitzourite) }),
    })
    await screen.findByRole("tab", { name: "gitzourite", selected: true })
    await userEvent.keyboard("{Meta>}k{/Meta}")
    await screen.findByRole("dialog", { name: "Palette de commandes" })

    expect(
      screen.queryByRole("option", { name: "Déplacer l’onglet à gauche" })
    ).not.toBeInTheDocument()
    await userEvent.click(
      screen.getByRole("option", { name: "Déplacer l’onglet à droite" })
    )

    await waitFor(() => {
      expect(tabOrder()).toEqual(["canopee", "gitzourite", "lanterne"])
    })
    expect(
      screen.getByRole("tab", { name: "gitzourite", selected: true })
    ).toBeInTheDocument()
  })

  it("moves the tab shown from the menu bar, greyed at the end", async () => {
    const menuBar = new MockMenuBar()
    renderApp("/", {
      menuBar,
      repositories: instantRepositories({ kept: threeTabs(canopee) }),
    })
    await screen.findByRole("tab", { name: "canopee", selected: true })
    const enabled = (id: string) =>
      commandsOf(menuBar.menus).find((entry) => entry.id === id)?.enabled
    await waitFor(() => {
      expect(enabled("repositories:move-tab-left")).toBe(true)
    })

    act(() => {
      menuBar.choose("repositories:move-tab-left")
    })

    await waitFor(() => {
      expect(tabOrder()).toEqual(["canopee", "gitzourite", "lanterne"])
    })
    await waitFor(() => {
      expect(enabled("repositories:move-tab-left")).toBe(false)
    })
    expect(enabled("repositories:move-tab-right")).toBe(true)
  })
})
