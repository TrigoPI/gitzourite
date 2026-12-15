import { fireEvent, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi, type MockInstance } from "vitest"

import type { Worktrees } from "@/modules/repositories/application/ports/worktrees"
import { MOCK_REPOSITORIES } from "@/modules/repositories/infrastructure/mock/mock-machine"
import {
  parseFolderPath,
  parseRepositoryPath,
} from "@/modules/repositories/domain/path"
import { GatewayError } from "@/shared/application"
import type { MockEnvironment } from "@/shared/infrastructure/mock/mock-environment"
import { giveElementsASize } from "@/test/history"
import { instantMocks, renderApp } from "@/test/render-app"
import {
  instantRepositories,
  known,
  withLinkedWorktree,
} from "@/test/repositories"

const { gitzourite } = MOCK_REPOSITORIES
const WORKTREE = "/Users/vous/Projets/gitzourite-revue"
const BRANCH = "fix/onglets"

interface RenderOptions {
  /** Runs on the work trees' adapter before the app renders. */
  readonly prepare?: (
    worktrees: Worktrees,
    mocks: MockEnvironment
  ) => void | Promise<void>
  /** The linked work tree is open in a tab too, behind gitzourite's. */
  readonly tabOpen?: boolean
}

/** gitzourite shown, with fix/onglets checked out in a linked work tree. */
async function renderWithLinkedWorktree({
  prepare = () => {},
  tabOpen = false,
}: RenderOptions = {}): Promise<Worktrees> {
  const mocks = instantMocks()
  const linked = await withLinkedWorktree(mocks, {
    repository: gitzourite,
    worktree: WORKTREE,
    branch: BRANCH,
  })
  const { worktrees } = linked
  if (worktrees === undefined) throw new Error("fixture")
  await prepare(worktrees, mocks)
  const worktreePath = parseRepositoryPath(WORKTREE)
  if (worktreePath === null) throw new Error("fixture")
  const worktreeTab = { path: worktreePath, name: "gitzourite-revue" }
  giveElementsASize()
  renderApp(
    "/",
    {
      repositories: {
        ...instantRepositories({
          kept: {
            tabs: tabOpen
              ? [known(gitzourite), worktreeTab]
              : [known(gitzourite)],
            activePath: gitzourite.path,
            recents: [],
          },
        }),
        ...linked,
      },
    },
    mocks
  )
  return worktrees
}

async function tree(): Promise<HTMLElement> {
  return screen.findByRole("tree", { name: "Branches" })
}

async function linkedRow(): Promise<HTMLElement> {
  return within(await tree()).findByRole("treeitem", {
    name: `gitzourite-revue, ${BRANCH}`,
  })
}

describe("The sidebar's work trees", () => {
  it("lists them between Local and Remote, the main one and the current one marked", async () => {
    await renderWithLinkedWorktree()

    const linked = await linkedRow()
    const rows = within(await tree()).getAllByRole("treeitem")
    const section = async (name: string) =>
      rows.indexOf(within(await tree()).getByRole("treeitem", { name }))
    const main = within(await tree()).getByRole("treeitem", {
      name: /^gitzourite, .*, principal, worktree courant$/,
    })

    expect(await section("Locales")).toBeLessThan(await section("Worktrees"))
    expect(await section("Worktrees")).toBeLessThan(rows.indexOf(main))
    expect(rows.indexOf(main)).toBeLessThan(rows.indexOf(linked))
    expect(rows.indexOf(linked)).toBeLessThan(await section("Distantes"))
    expect(main).toHaveAttribute("aria-current", "true")
    expect(linked).not.toHaveAttribute("aria-current")
  })

  it("leaves the group out while only the main work tree exists", async () => {
    giveElementsASize()
    renderApp("/", {
      repositories: instantRepositories({
        kept: {
          tabs: [known(gitzourite)],
          activePath: gitzourite.path,
          recents: [],
        },
      }),
    })

    await within(await tree()).findByRole("treeitem", { name: /^develop,/ })

    expect(
      within(await tree()).queryByRole("treeitem", { name: "Worktrees" })
    ).not.toBeInTheDocument()
  })

  it("opens a work tree in a tab on a double click", async () => {
    await renderWithLinkedWorktree()

    await userEvent.dblClick(await linkedRow())

    expect(
      await screen.findByRole("tab", {
        name: "gitzourite-revue",
        selected: true,
      })
    ).toBeInTheDocument()
  })

  it("opens a work tree in a tab with Enter", async () => {
    await renderWithLinkedWorktree()
    const row = await linkedRow()
    row.focus()

    await userEvent.keyboard("{Enter}")

    expect(
      await screen.findByRole("tab", {
        name: "gitzourite-revue",
        selected: true,
      })
    ).toBeInTheDocument()
  })

  it("shows the tab of a work tree open already", async () => {
    await renderWithLinkedWorktree({ tabOpen: true })
    expect(
      await screen.findByRole("tab", {
        name: "gitzourite-revue",
        selected: false,
      })
    ).toBeInTheDocument()

    await userEvent.dblClick(await linkedRow())

    expect(
      await screen.findByRole("tab", {
        name: "gitzourite-revue",
        selected: true,
      })
    ).toBeInTheDocument()
    expect(
      screen.getAllByRole("tab", { name: "gitzourite-revue" })
    ).toHaveLength(1)
  })

  it("keeps the work trees the filter matches by folder or branch", async () => {
    await renderWithLinkedWorktree()
    await linkedRow()

    // Focused, not clicked: in jsdom every box is at 0,0, where the
    // resizable panels' handle takes the pointer.
    screen.getByRole("searchbox", { name: "Filtrer les branches" }).focus()
    await userEvent.keyboard("revue")

    const rows = within(await tree()).getAllByRole("treeitem")
    expect(
      rows.map((row) => row.getAttribute("aria-label") ?? row.textContent)
    ).toEqual(["Worktrees1", `gitzourite-revue, ${BRANCH}`])
  })

  it("forces a removal once its confirmation names the folder and what is lost", async () => {
    const worktrees = await renderWithLinkedWorktree()
    const remove = vi.spyOn(worktrees, "remove")

    fireEvent.contextMenu(await linkedRow())
    await userEvent.click(
      await screen.findByRole("menuitem", { name: "Forcer la suppression…" })
    )
    const confirm = await screen.findByRole("alertdialog", {
      name: `Forcer la suppression du worktree ${WORKTREE} ?`,
    })
    expect(confirm).toHaveAccessibleDescription(
      /ses modifications non commitées et ses fichiers non suivis sont perdus/
    )
    await userEvent.click(
      within(confirm).getByRole("button", { name: "Forcer la suppression" })
    )

    expect(remove).toHaveBeenCalledWith({
      repository: gitzourite.path,
      worktree: WORKTREE,
      force: true,
    })
    await waitFor(() => {
      expect(
        within(screen.getByRole("tree", { name: "Branches" })).queryByRole(
          "treeitem",
          { name: "Worktrees" }
        )
      ).not.toBeInTheDocument()
    })
  })

  it("removes without force first, from the same menu", async () => {
    const worktrees = await renderWithLinkedWorktree()
    const remove = vi.spyOn(worktrees, "remove")

    fireEvent.contextMenu(await linkedRow())
    await userEvent.click(
      await screen.findByRole("menuitem", { name: "Supprimer…" })
    )
    const confirm = await screen.findByRole("alertdialog", {
      name: `Supprimer le worktree ${WORKTREE} ?`,
    })
    await userEvent.click(
      within(confirm).getByRole("button", { name: "Supprimer" })
    )

    expect(remove).toHaveBeenCalledWith({
      repository: gitzourite.path,
      worktree: WORKTREE,
      force: false,
    })
  })

  it("only opens the main work tree, which is never removed", async () => {
    await renderWithLinkedWorktree()
    await linkedRow()

    fireEvent.contextMenu(
      within(await tree()).getByRole("treeitem", { name: /principal/ })
    )

    expect(
      await screen.findByRole("menuitem", { name: "Ouvrir" })
    ).toBeInTheDocument()
    expect(
      screen.queryByRole("menuitem", { name: "Supprimer…" })
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole("menuitem", { name: "Forcer la suppression…" })
    ).not.toBeInTheDocument()
  })

  it("says the work trees could not be read, and reads them again", async () => {
    // Every list fails until the retry: a row mounting reads them again.
    const lists: MockInstance<Worktrees["list"]>[] = []
    await renderWithLinkedWorktree({
      prepare: (worktrees) => {
        lists.push(
          vi
            .spyOn(worktrees, "list")
            .mockRejectedValue(new GatewayError("failed"))
        )
      },
    })

    const failed = await within(await tree()).findByRole("treeitem", {
      name: "Les worktrees n’ont pas pu être lus.",
    })
    for (const list of lists) {
      list.mockRestore()
    }
    await userEvent.click(
      within(failed).getByRole("button", { name: "Réessayer" })
    )

    expect(await linkedRow()).toBeInTheDocument()
  })

  it("removes a detached work tree, whose confirmation names no branch", async () => {
    const detached = "/Users/vous/Projets/gitzourite-detache"
    const worktrees = await renderWithLinkedWorktree({
      prepare: async (adapter, mocks) => {
        const commit = mocks.world.repository(gitzourite.path).commits.at(-1)
        const destination = parseFolderPath(detached)
        if (commit === undefined || destination === null) {
          throw new Error("fixture")
        }
        await adapter.add({
          repository: gitzourite.path,
          destination,
          start: { kind: "detached", commit: commit.sha },
        })
      },
    })
    const remove = vi.spyOn(worktrees, "remove")

    fireEvent.contextMenu(
      await within(await tree()).findByRole("treeitem", {
        name: "gitzourite-detache, détaché",
      })
    )
    await userEvent.click(
      await screen.findByRole("menuitem", { name: "Supprimer…" })
    )
    const confirm = await screen.findByRole("alertdialog", {
      name: `Supprimer le worktree ${detached} ?`,
    })
    expect(confirm).toHaveAccessibleDescription(
      "Son dossier est supprimé du disque."
    )
    await userEvent.click(
      within(confirm).getByRole("button", { name: "Supprimer" })
    )

    expect(remove).toHaveBeenCalledWith({
      repository: gitzourite.path,
      worktree: detached,
      force: false,
    })
  })
})
