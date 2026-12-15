import { fireEvent, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it } from "vitest"

import { MOCK_REPOSITORIES } from "@/modules/repositories/infrastructure/mock/mock-machine"
import type { KnownRepository } from "@/modules/repositories/domain/repository"
import { giveElementsASize } from "@/test/history"
import { instantMocks, renderApp } from "@/test/render-app"
import { instantRepositories, known } from "@/test/repositories"

const { canopee, gitzourite, lanterne } = MOCK_REPOSITORIES

/** The app at `path` with `repository` open in a tab, on instant mocks. */
function renderWith(repository: KnownRepository, path = "/") {
  giveElementsASize()
  const mocks = instantMocks()
  renderApp(
    path,
    {
      repositories: instantRepositories({
        kept: {
          tabs: [known(repository)],
          activePath: repository.path,
          recents: [],
        },
      }),
    },
    mocks
  )
  return mocks
}

async function graph(): Promise<HTMLElement> {
  return screen.findByRole("listbox", { name: "Historique des commits" })
}

async function wipRow(): Promise<HTMLElement> {
  return within(await graph()).findByRole("option", { name: /^\/\/ WIP/ })
}

/** Selects the work in progress, and returns the staging area. */
async function openStaging(): Promise<HTMLElement> {
  await userEvent.click(await wipRow())
  return screen.findByRole("region", { name: "Modifications en cours" })
}

function group(panel: HTMLElement, name: RegExp): HTMLElement {
  return within(panel).getByRole("region", { name })
}

describe("StagingPanel", () => {
  it("pins the work in progress above the commits, with its count", async () => {
    renderWith(canopee)

    const rows = within(await graph()).getAllByRole("option")

    expect(rows[0]).toHaveAccessibleName("// WIP 8 fichiers modifiés")
    expect(rows[0]).toHaveAttribute("aria-selected", "false")
  })

  it("pins nothing above a clean working copy", async () => {
    renderWith(gitzourite)

    const rows = within(await graph()).getAllByRole("option")

    expect(rows[0]).toHaveTextContent("HEAD sur la branche develop")
    // The pinned row, not a stash's "WIP on …".
    expect(
      within(await graph()).queryByRole("option", { name: /^\/\/ WIP/ })
    ).not.toBeInTheDocument()
  })

  it("shows the unstaged and staged files once the work in progress is selected", async () => {
    renderWith(canopee)

    const panel = await openStaging()

    expect(await wipRow()).toHaveAttribute("aria-selected", "true")
    const unstaged = group(panel, /^Unstaged/)
    const staged = group(panel, /^Staged/)
    expect(
      within(unstaged).getByRole("button", {
        name: "Voir le diff de notes/idées à trier.md",
      })
    ).toBeInTheDocument()
    expect(
      within(unstaged).getAllByRole("img", { name: "Non suivi" })[0]
    ).toBeVisible()
    expect(
      within(staged).getByRole("button", {
        name: "Voir le diff de src/shared/format-date.ts",
      })
    ).toHaveTextContent("depuis src/lib/dates.ts")
    // Partly staged: on both sides.
    for (const area of [unstaged, staged]) {
      expect(
        within(area).getByRole("button", {
          name: "Voir le diff de src/app/app-layout.tsx",
        })
      ).toBeInTheDocument()
    }
  })

  it("stages a file, then unstages it", async () => {
    renderWith(canopee)
    const panel = await openStaging()
    const file = "src/shared/ui/i18n/locales/fr.json"

    await userEvent.click(
      within(group(panel, /^Unstaged/)).getByRole("button", {
        name: `Stager ${file}`,
      })
    )
    const unstage = await within(group(panel, /^Staged/)).findByRole("button", {
      name: `Unstager ${file}`,
    })
    await userEvent.click(unstage)

    expect(
      await within(group(panel, /^Unstaged/)).findByRole("button", {
        name: `Stager ${file}`,
      })
    ).toBeInTheDocument()
    expect(
      within(group(panel, /^Staged/)).queryByRole("button", {
        name: `Unstager ${file}`,
      })
    ).not.toBeInTheDocument()
  })

  it("stages everything, then unstages everything", async () => {
    renderWith(canopee)
    const panel = await openStaging()

    await userEvent.click(
      within(panel).getByRole("button", { name: "Tout stager" })
    )
    expect(
      await within(panel).findByText("Aucune modification.")
    ).toBeInTheDocument()
    expect(
      within(panel).getByRole("button", { name: "Tout stager" })
    ).toHaveAttribute("aria-disabled", "true")

    await userEvent.click(
      within(panel).getByRole("button", { name: "Tout unstager" })
    )
    expect(
      await within(group(panel, /^Staged/)).findByText("Rien de stagé.")
    ).toBeInTheDocument()
  })

  it("lists unmerged files apart, with no way to stage them here", async () => {
    renderWith(lanterne)
    const panel = await openStaging()

    const conflicts = group(panel, /^Conflits/)

    expect(conflicts).toHaveTextContent("package.json")
    expect(conflicts).toHaveTextContent("modifié des deux côtés")
    expect(conflicts).toHaveTextContent("À résoudre dans votre éditeur.")
    expect(within(conflicts).queryByRole("button")).not.toBeInTheDocument()
  })

  it("opens a file's diff in place of the graph, and comes back with Escape", async () => {
    renderWith(canopee)
    const panel = await openStaging()

    await userEvent.click(
      within(group(panel, /^Staged/)).getByRole("button", {
        name: "Voir le diff de src/modules/onglets/tab-strip.tsx",
      })
    )

    expect(
      await screen.findByRole("region", {
        name: "Diff de src/modules/onglets/tab-strip.tsx",
      })
    ).toBeInTheDocument()
    expect(
      screen.getByText("Staged", { selector: "[data-slot=badge]" })
    ).toBeVisible()
    expect(
      screen.getByRole("button", {
        name: "Voir le diff de src/modules/onglets/tab-strip.tsx",
      })
    ).toHaveAttribute("aria-current", "true")

    fireEvent.keyDown(document.body, { key: "Escape" })

    expect(await wipRow()).toHaveAttribute("aria-selected", "true")
    // The keyboard picks up in the graph, as after a commit's diff.
    await waitFor(() => {
      expect(
        screen.getByRole("listbox", { name: "Historique des commits" })
      ).toHaveFocus()
    })
  })

  it("shows a binary change as such", async () => {
    renderWith(canopee)
    const panel = await openStaging()

    await userEvent.click(
      within(group(panel, /^Unstaged/)).getByRole("button", {
        name: "Voir le diff de public/logo.png",
      })
    )

    expect(
      await screen.findByRole("heading", { name: /binaire/i })
    ).toBeInTheDocument()
  })

  it("says there is nothing to commit when reached with a clean working copy", async () => {
    renderWith(
      gitzourite,
      `/?repo=${encodeURIComponent(gitzourite.path)}&pinned=wip`
    )

    expect(
      await screen.findByRole("heading", { name: "Rien à commit" })
    ).toBeInTheDocument()
  })

  it("says a file that moved since has nothing left to show", async () => {
    renderWith(
      canopee,
      `/changes?repo=${encodeURIComponent(canopee.path)}&pinned=wip&change=README.md&area=staged`
    )

    expect(
      await screen.findByRole("heading", { name: "Plus de modification ici" })
    ).toBeInTheDocument()
    await userEvent.click(
      screen.getByRole("button", { name: "Retour à l’historique" })
    )
    await waitFor(async () => {
      expect(await wipRow()).toHaveAttribute("aria-selected", "true")
    })
  })
  it("stashes every change from the work in progress's menu", async () => {
    renderWith(canopee)

    fireEvent.contextMenu(await wipRow())
    const menu = await screen.findByRole("menu", {
      name: "Actions sur les modifications en cours",
    })
    await userEvent.click(
      within(menu).getByRole("menuitem", { name: "Stash des modifications" })
    )

    await waitFor(() => {
      expect(
        within(
          screen.getByRole("listbox", { name: "Historique des commits" })
        ).queryByRole("option", { name: /^\/\/ WIP/ })
      ).not.toBeInTheDocument()
    })
  })

  it("asks before discarding every change from the work in progress's menu", async () => {
    renderWith(canopee)

    fireEvent.contextMenu(await wipRow())
    const menu = await screen.findByRole("menu", {
      name: "Actions sur les modifications en cours",
    })
    await userEvent.click(
      within(menu).getByRole("menuitem", {
        name: "Jeter toutes les modifications…",
      })
    )

    expect(
      await screen.findByRole("alertdialog", {
        name: "Jeter toutes les modifications ?",
      })
    ).toBeInTheDocument()
  })

  it("discards one file's unstaged change once confirmed, and keeps what is staged of it", async () => {
    renderWith(canopee)
    const panel = await openStaging()
    const file = "src/app/app-layout.tsx"

    await userEvent.click(
      within(group(panel, /^Unstaged/)).getByRole("button", {
        name: `Jeter les modifications de ${file}`,
      })
    )
    const dialog = await screen.findByRole("alertdialog", {
      name: "Jeter les modifications de ce fichier ?",
    })
    expect(dialog).toHaveAccessibleDescription(
      `${file} revient à ce qui en est stagé, sinon au dernier commit. Irréversible.`
    )
    await userEvent.click(within(dialog).getByRole("button", { name: "Jeter" }))

    expect(
      await screen.findByText(`Modifications de ${file} jetées.`)
    ).toBeInTheDocument()
    expect(
      within(group(panel, /^Unstaged/)).queryByRole("button", {
        name: `Voir le diff de ${file}`,
      })
    ).not.toBeInTheDocument()
    expect(
      within(group(panel, /^Staged/)).getByRole("button", {
        name: `Voir le diff de ${file}`,
      })
    ).toBeInTheDocument()
    expect(
      within(group(panel, /^Unstaged/)).getByRole("button", {
        name: "Voir le diff de notes/idées à trier.md",
      })
    ).toBeInTheDocument()
  })

  it("says an untracked file is deleted, and keeps it when cancelled", async () => {
    renderWith(canopee)
    const panel = await openStaging()
    const file = "notes/idées à trier.md"

    await userEvent.click(
      within(group(panel, /^Unstaged/)).getByRole("button", {
        name: `Jeter les modifications de ${file}`,
      })
    )
    const dialog = await screen.findByRole("alertdialog")
    expect(dialog).toHaveAccessibleDescription(
      `${file} n’est pas suivi : il est supprimé. Irréversible.`
    )
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Annuler" })
    )

    await waitFor(() => {
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument()
    })
    expect(
      within(group(panel, /^Unstaged/)).getByRole("button", {
        name: `Voir le diff de ${file}`,
      })
    ).toBeInTheDocument()
  })

  it("offers to discard only unstaged changes", async () => {
    renderWith(canopee)
    const panel = await openStaging()

    expect(
      within(group(panel, /^Staged/)).queryByRole("button", {
        name: /^Jeter les modifications de /,
      })
    ).not.toBeInTheDocument()
  })

  it("discards every change once confirmed, untracked files included", async () => {
    renderWith(canopee)
    const panel = await openStaging()

    await userEvent.click(
      within(panel).getByRole("button", {
        name: "Jeter toutes les modifications",
      })
    )
    const dialog = await screen.findByRole("alertdialog", {
      name: "Jeter toutes les modifications ?",
    })
    expect(dialog).toHaveTextContent("6 fichiers reviennent au dernier commit.")
    expect(dialog).toHaveTextContent("2 fichiers non suivis supprimés.")
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Tout jeter" })
    )

    expect(
      await screen.findByRole("heading", { name: "Rien à commit" })
    ).toBeInTheDocument()
    expect(await screen.findByText("Modifications jetées.")).toBeInTheDocument()
  })

  it("keeps every change when the discard is cancelled", async () => {
    renderWith(canopee)
    const panel = await openStaging()

    await userEvent.click(
      within(panel).getByRole("button", {
        name: "Jeter toutes les modifications",
      })
    )
    const dialog = await screen.findByRole("alertdialog")
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Annuler" })
    )

    await waitFor(() => {
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument()
    })
    expect(group(panel, /^Unstaged/)).toBeInTheDocument()
  })

  it("refuses to discard while a cherry-pick is stopped on conflicts", async () => {
    renderWith(lanterne)
    const panel = await openStaging()

    await userEvent.click(
      within(panel).getByRole("button", {
        name: "Jeter toutes les modifications",
      })
    )
    await userEvent.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", {
        name: "Tout jeter",
      })
    )

    expect(
      await screen.findByText(/^Une opération est en cours/)
    ).toBeInTheDocument()
    expect(group(panel, /^Conflits/)).toBeInTheDocument()
  })

  it("closes with its panel, the work in progress no longer selected", async () => {
    renderWith(canopee)
    await openStaging()

    await userEvent.click(
      within(screen.getByRole("complementary", { name: "Détail" })).getByRole(
        "button",
        { name: "Fermer le détail" }
      )
    )

    await waitFor(() => {
      expect(
        screen.queryByRole("complementary", { name: "Détail" })
      ).not.toBeInTheDocument()
    })
    expect(await wipRow()).toHaveAttribute("aria-selected", "false")
    expect(await graph()).toHaveFocus()
  })

  it("keeps the panel open on Escape in the commit message", async () => {
    renderWith(canopee)
    const panel = await openStaging()
    within(panel).getByRole("textbox", { name: "Résumé" }).focus()

    await userEvent.keyboard("{Escape}")

    expect(
      screen.getByRole("region", { name: "Modifications en cours" })
    ).toBeInTheDocument()
  })
})
