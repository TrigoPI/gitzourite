import { fireEvent, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it } from "vitest"

import { MOCK_REPOSITORIES } from "@/modules/repositories/infrastructure/mock/mock-machine"
import { GatewayError } from "@/shared/application"
import { openRemoteFolder, renderWithRepository } from "@/test/branches"
import { giveElementsASize } from "@/test/history"
import { instantMocks, renderApp } from "@/test/render-app"
import { instantRepositories, known } from "@/test/repositories"

import type { Merger } from "../../application/ports/merger"
import { MockMerger } from "../../infrastructure/mock/mock-merger"

const { canopee, gitzourite, lanterne } = MOCK_REPOSITORIES

async function tree(): Promise<HTMLElement> {
  return screen.findByRole("tree", { name: "Branches" })
}

/** Opens the menu of the sidebar's branch named so. */
async function openMenu(name: RegExp): Promise<HTMLElement> {
  fireEvent.contextMenu(
    await within(await tree()).findByRole("treeitem", { name })
  )
  return screen.findByRole("menu")
}

/** Opens the merge dialog of `branch` from its menu. */
async function mergeFromMenu(
  branch: RegExp,
  item: string
): Promise<HTMLElement> {
  const menu = await openMenu(branch)
  await userEvent.click(within(menu).getByRole("menuitem", { name: item }))
  return screen.findByRole("dialog")
}

async function graph(): Promise<HTMLElement> {
  return screen.findByRole("listbox", { name: "Historique des commits" })
}

describe("MergeDialog", () => {
  it("merges a branch with a merge commit from its menu, and the graph follows", async () => {
    renderWithRepository(gitzourite)

    const dialog = await mergeFromMenu(
      /^feat\/cherry-pick,/,
      "Merger feat/cherry-pick dans develop…"
    )

    expect(dialog).toHaveAccessibleName("Merger feat/cherry-pick dans develop")
    expect(
      await within(dialog).findByRole("radio", { name: "Merge commit" })
    ).toBeChecked()
    expect(dialog).toHaveTextContent("Apporte 2 commits de feat/cherry-pick.")
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Merger" })
    )

    expect(
      await screen.findByText("feat/cherry-pick mergée dans develop.")
    ).toBeInTheDocument()
    expect(
      await within(await graph()).findByRole("option", {
        name: /Merge branch 'feat\/cherry-pick'/,
      })
    ).toBeInTheDocument()
  })

  it("greys out the fast-forward when the current branch has commits of its own, saying why", async () => {
    renderWithRepository(gitzourite)

    const dialog = await mergeFromMenu(
      /^feat\/cherry-pick,/,
      "Merger feat/cherry-pick dans develop…"
    )

    const fastForward = await within(dialog).findByRole("radio", {
      name: "Fast-forward",
    })
    expect(fastForward).toHaveAttribute("aria-disabled", "true")
    expect(fastForward).toHaveAccessibleDescription("develop a divergé.")
  })

  it("fast-forwards the branch behind its remote, which then has nothing left to pull", async () => {
    const mocks = instantMocks()
    mocks.world
      .repository(gitzourite.path)
      .setHead({ kind: "branch", name: "feat/cherry-pick" })
    renderWithRepository(gitzourite, mocks)

    await openRemoteFolder("feat")
    const dialog = await mergeFromMenu(
      /^origin\/feat\/cherry-pick$/,
      "Merger origin/feat/cherry-pick dans feat/cherry-pick…"
    )
    await userEvent.click(
      await within(dialog).findByRole("radio", { name: "Fast-forward" })
    )
    expect(dialog).toHaveTextContent("feat/cherry-pick avance de 2 commits.")
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Merger" })
    )

    expect(
      await screen.findByText(
        "feat/cherry-pick avancée jusqu’à origin/feat/cherry-pick."
      )
    ).toBeInTheDocument()
    expect(
      await within(await tree()).findByRole("treeitem", {
        name: "feat/cherry-pick, branche courante",
      })
    ).toBeInTheDocument()
  })

  it("squashes with the message as edited", async () => {
    const mocks = instantMocks()
    const repository = mocks.world.repository(gitzourite.path)
    renderWithRepository(gitzourite, mocks)

    await openRemoteFolder("feat")
    const dialog = await mergeFromMenu(
      /^origin\/feat\/export-pdf$/,
      "Merger origin/feat/export-pdf dans develop…"
    )
    await userEvent.click(
      await within(dialog).findByRole("radio", { name: "Squash" })
    )
    const summary = within(dialog).getByRole("textbox", {
      name: "Message du commit",
    })
    expect(summary).toHaveValue(
      "Squash branch 'origin/feat/export-pdf' into develop"
    )
    await userEvent.clear(summary)
    expect(
      within(dialog).getByRole("button", { name: "Merger" })
    ).toHaveAttribute("aria-disabled", "true")
    await userEvent.paste("Exporter en PDF")
    await userEvent.click(
      within(dialog).getByRole("textbox", { name: "Description" })
    )
    await userEvent.paste("Le bouton et le rendu.")
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Merger" })
    )

    expect(
      await screen.findByText("origin/feat/export-pdf squashée dans develop.")
    ).toBeInTheDocument()
    const head = repository.commit(repository.headSha ?? "")
    expect(head).toMatchObject({
      subject: "Exporter en PDF",
      body: "Le bouton et le rendu.",
    })
    expect(head?.parents).toHaveLength(1)
  })

  it("says the merge stopped on conflicts, and blocks the next merge", async () => {
    const mocks = instantMocks()
    const repository = mocks.world.repository(gitzourite.path)
    const main = repository.localBranch("main")
    if (main === undefined) throw new Error("fixture")
    repository.setLocalBranch({ ...main, name: "feat/conflit-css" })
    renderWithRepository(gitzourite, mocks)

    const dialog = await mergeFromMenu(
      /^feat\/conflit-css$/,
      "Merger feat/conflit-css dans develop…"
    )
    await within(dialog).findByRole("radio", { name: "Merge commit" })
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Merger" })
    )

    expect(
      await screen.findByText("Merge arrêté : 2 conflits.")
    ).toBeInTheDocument()
    await waitFor(async () => {
      const menu = await openMenu(/^main$/)
      expect(
        within(menu).getByRole("menuitem", {
          name: "Merger main dans develop…",
        })
      ).toHaveAccessibleDescription("Un merge est en cours.")
    })
  })

  it("refuses to overwrite local changes, with git's words", async () => {
    renderWithRepository(canopee)

    const dialog = await mergeFromMenu(
      /^fix\/onglets/,
      "Merger fix/onglets dans feat/onglets…"
    )
    await within(dialog).findByRole("radio", { name: "Merge commit" })
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Merger" })
    )

    expect(
      await screen.findByText(
        "Vos modifications locales seraient écrasées : commitez-les d’abord."
      )
    ).toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: "Détails" }))
    expect(
      await screen.findByText(/would be overwritten by merge/)
    ).toBeInTheDocument()
  })

  it("offers no merge while a cherry-pick is in progress, saying why", async () => {
    renderWithRepository(lanterne)

    const menu = await openMenu(/^develop/)

    const merge = await within(menu).findByRole("menuitem", {
      name: "Merger develop dans HEAD…",
    })
    await waitFor(() => {
      expect(merge).toHaveAccessibleDescription("Un cherry-pick est en cours.")
    })
    expect(merge).toHaveAttribute("aria-disabled", "true")
  })

  it("offers no merge of the current branch into itself", async () => {
    renderWithRepository(gitzourite)

    const menu = await openMenu(/^develop,/)

    const merge = within(menu).getByRole("menuitem", {
      name: "Merger develop dans develop…",
    })
    expect(merge).toHaveAttribute("aria-disabled", "true")
    expect(merge).toHaveAccessibleDescription("Déjà la branche courante.")
  })

  it("says when there is nothing to merge", async () => {
    renderWithRepository(gitzourite)

    const dialog = await mergeFromMenu(
      /^fix\/onglets/,
      "Merger fix/onglets dans develop…"
    )

    expect(
      await within(dialog).findByText("develop contient déjà fix/onglets.")
    ).toBeInTheDocument()
    expect(
      within(dialog).getByRole("radio", { name: "Merge commit" })
    ).toHaveAttribute("aria-disabled", "true")
    expect(
      within(dialog).getByRole("button", { name: "Merger" })
    ).toHaveAttribute("aria-disabled", "true")
  })

  it("offers to retry what the merge would bring when it could not be worked out", async () => {
    giveElementsASize()
    const mocks = instantMocks()
    const real = new MockMerger(mocks.world, mocks.clock)
    let failures = 1
    const merger: Merger = {
      preview: (repository, source) => {
        if (failures > 0) {
          failures -= 1
          return Promise.reject(
            new GatewayError("failed", { details: "fatal: bad object" })
          )
        }
        return real.preview(repository, source)
      },
      merge: (repository, source, mode) => real.merge(repository, source, mode),
    }
    renderApp(
      "/",
      {
        repositories: instantRepositories({
          kept: {
            tabs: [known(gitzourite)],
            activePath: gitzourite.path,
            recents: [],
          },
        }),
        integration: { merger },
      },
      mocks
    )

    const dialog = await mergeFromMenu(
      /^feat\/cherry-pick,/,
      "Merger feat/cherry-pick dans develop…"
    )
    expect(
      await within(dialog).findByText("Aperçu indisponible.")
    ).toBeInTheDocument()
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Réessayer" })
    )

    expect(
      await within(dialog).findByRole("radio", { name: "Merge commit" })
    ).toBeChecked()
  })

  it("merges a branch picked in the dialog the palette opens", async () => {
    renderWithRepository(gitzourite)
    await tree()
    await userEvent.keyboard("{Control>}k{/Control}")
    await userEvent.click(
      await screen.findByRole("option", { name: "Merger une branche…" })
    )

    const dialog = await screen.findByRole("dialog", {
      name: "Merger une branche dans develop",
    })
    await userEvent.click(
      await within(dialog).findByRole("combobox", { name: "Branche à merger" })
    )
    expect(
      screen.queryByRole("option", { name: "develop" })
    ).not.toBeInTheDocument()
    await userEvent.click(
      await screen.findByRole("option", { name: "feat/cherry-pick" })
    )
    expect(dialog).toHaveAccessibleName("Merger feat/cherry-pick dans develop")
    await within(dialog).findByRole("radio", { name: "Merge commit" })
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Merger" })
    )

    expect(
      await screen.findByText("feat/cherry-pick mergée dans develop.")
    ).toBeInTheDocument()
  })
})
