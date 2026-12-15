import { screen, within } from "@testing-library/react"
import { describe, expect, it } from "vitest"

import { MOCK_REPOSITORIES } from "@/modules/repositories/infrastructure/mock/mock-machine"
import { renderApp } from "@/test/render-app"
import { instantRepositories, known } from "@/test/repositories"

describe("AppLayout with no repository open", () => {
  it("says no repository is open, and offers to open one", async () => {
    renderApp()

    expect(
      await screen.findByRole("heading", { name: "Aucun dépôt ouvert" })
    ).toBeInTheDocument()
    expect(
      screen.getByRole("button", { name: "Ouvrir un dépôt" })
    ).toBeEnabled()
  })

  it("keeps every action that needs a repository disabled, yet reachable by keyboard", async () => {
    renderApp()
    const toolbar = await screen.findByRole("toolbar", {
      name: "Actions du dépôt",
    })

    for (const name of [
      "Aucune branche",
      "Pull",
      "Push",
      "Branch",
      "Fetch",
      "Actualiser",
    ]) {
      const action = within(toolbar).getByRole("button", { name })
      expect(action).toHaveAttribute("aria-disabled", "true")
      expect(action).not.toHaveAttribute("disabled")
    }
  })

  it("says the data is fictional when it runs on the mocks", async () => {
    renderApp()

    expect(await screen.findByText("Données fictives")).toBeInTheDocument()
  })

  it("keeps the shell around an address that matches no screen", async () => {
    renderApp("/nowhere")

    expect(
      await screen.findByRole("heading", { name: "Page introuvable" })
    ).toBeInTheDocument()
    expect(
      screen.getByRole("toolbar", { name: "Actions du dépôt" })
    ).toBeInTheDocument()
  })
})

describe("AppLayout with a repository open", () => {
  it("stacks the sidebar's sections: branches, stashes, tags, then pull requests", async () => {
    const { gitzourite } = MOCK_REPOSITORIES
    renderApp("/", {
      repositories: instantRepositories({
        kept: {
          tabs: [known(gitzourite)],
          activePath: gitzourite.path,
          recents: [],
        },
      }),
    })
    const sidebar = await screen.findByRole("complementary", {
      name: "Barre latérale",
    })

    const headings = await within(sidebar).findAllByRole("heading", {
      level: 2,
    })

    expect(headings.map((heading) => heading.textContent)).toEqual([
      "Branches",
      expect.stringMatching(/^Stashes/),
      expect.stringMatching(/^Tags/),
      expect.stringMatching(/^Pull requests/),
    ])
  })
})
