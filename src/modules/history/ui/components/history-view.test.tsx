import { screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"

import { MOCK_REPOSITORIES } from "@/modules/repositories/infrastructure/mock/mock-machine"
import { giveElementsASize, instantHistory } from "@/test/history"
import { instantMocks, renderApp } from "@/test/render-app"
import { instantRepositories, known } from "@/test/repositories"

import { GatewayError } from "@/shared/application"
import type { KnownRepository } from "@/modules/repositories/domain/repository"
import { parseRepositoryPath } from "@/modules/repositories/domain/path"
import type { Worktrees } from "@/modules/repositories/application/ports/worktrees"
import { parseBranchName } from "@/shared/domain"
import { MockBranchOperations } from "@/modules/branches/infrastructure/mock/mock-branch-operations"
import { MOCK_PAGE_SIZE } from "../../infrastructure/mock/mock-commit-history"

/**
 * The app with `repository` open in a tab, on instant mocks; `history`
 * must be built on `mocks`, so it reads the world the others change.
 */
function renderWithOpen(
  repository: KnownRepository,
  mocks = instantMocks(),
  history = instantHistory(mocks)
) {
  giveElementsASize()
  renderApp(
    "/",
    {
      repositories: instantRepositories({
        kept: {
          tabs: [known(repository)],
          activePath: repository.path,
          recents: [],
        },
      }),
      history,
    },
    mocks
  )
  return history
}

/**
 * Types into the filter. Focused first rather than clicked: in jsdom every
 * box is at 0,0, where the resizable panels' handle takes the pointer.
 */
async function typeInFilter(text: string): Promise<HTMLElement> {
  const field = screen.getByRole("searchbox", { name: "Filtrer les commits" })
  field.focus()
  await userEvent.keyboard(text)
  return field
}

/**
 * Gives the filter its whole text at once, so one search runs: typed on a
 * busy machine, every letter can outlast the pause and start its own.
 */
async function pasteInFilter(text: string): Promise<HTMLElement> {
  const field = screen.getByRole("searchbox", { name: "Filtrer les commits" })
  field.focus()
  await userEvent.paste(text)
  return field
}

async function graph(): Promise<HTMLElement> {
  return screen.findByRole("listbox", { name: "Historique des commits" })
}

/** The pieces of text shown as what the search matched. */
function marksIn(list: HTMLElement): (string | null)[] {
  return [...list.querySelectorAll("mark")].map((mark) => mark.textContent)
}

describe("HistoryView", () => {
  it("lists the commits, newest first, with HEAD's branch labelled", async () => {
    renderWithOpen(MOCK_REPOSITORIES.gitzourite)

    const rows = within(await graph()).getAllByRole("option")

    expect(rows.length).toBeGreaterThan(10)
    expect(rows[0]).toHaveTextContent("HEAD sur la branche develop")
    expect(rows[0]).toHaveAttribute("aria-selected", "false")
  })

  it("selects a commit on click", async () => {
    renderWithOpen(MOCK_REPOSITORIES.gitzourite)
    const rows = within(await graph()).getAllByRole("option")
    const third = rows[2]
    if (third === undefined) throw new Error("fixture")

    await userEvent.click(third)

    expect(third).toHaveAttribute("aria-selected", "true")
    expect(await graph()).toHaveFocus()
  })

  it("selects several commits with Cmd-click, the detail keeping the primary one", async () => {
    const mocks = instantMocks()
    const repository = mocks.world.repository(MOCK_REPOSITORIES.gitzourite.path)
    renderWithOpen(MOCK_REPOSITORIES.gitzourite, mocks)
    const rows = within(await graph()).getAllByRole("option")
    const [second, , fourth] = rows
    if (second === undefined || fourth === undefined) throw new Error("fixture")
    await userEvent.click(second)
    await waitFor(() => {
      expect(second).toHaveAttribute("aria-selected", "true")
    })
    const primary = repository.commits.find(({ subject }) =>
      second.textContent.includes(subject)
    )
    if (primary === undefined) throw new Error("fixture")

    // One session, so the click sees the key held.
    const user = userEvent.setup()
    await user.keyboard("{Meta>}")
    await user.click(fourth)
    await user.keyboard("{/Meta}")

    expect(second).toHaveAttribute("aria-selected", "true")
    expect(fourth).toHaveAttribute("aria-selected", "true")
    const detail = screen.getByRole("complementary", { name: "Détail" })
    expect(
      await within(detail).findByText(primary.sha.slice(0, 7), {
        exact: false,
      })
    ).toBeInTheDocument()
  })

  it("moves the selection with the arrow keys, Home and End", async () => {
    renderWithOpen(MOCK_REPOSITORIES.gitzourite)
    const list = await graph()
    list.focus()

    await userEvent.keyboard("{ArrowDown}{ArrowDown}")

    const rows = within(list).getAllByRole("option")
    expect(rows[1]).toHaveAttribute("aria-selected", "true")
    expect(list).toHaveAttribute("aria-activedescendant", rows[1]?.id)

    await userEvent.keyboard("{ArrowUp}")
    expect(rows[0]).toHaveAttribute("aria-selected", "true")
  })

  it("asks for the next page when the selection nears the end", async () => {
    const mocks = instantMocks()
    const history = instantHistory(mocks)
    const page = vi.spyOn(history.history, "page")
    renderWithOpen(MOCK_REPOSITORIES.gitzourite, mocks, history)
    const list = await graph()
    list.focus()

    await userEvent.keyboard("{ArrowDown}{End}")

    await waitFor(() => {
      expect(page).toHaveBeenCalledWith(
        MOCK_REPOSITORIES.gitzourite.path,
        expect.anything(),
        MOCK_PAGE_SIZE
      )
    })
  })

  it("searches once typing pauses, in a flat list", async () => {
    renderWithOpen(MOCK_REPOSITORIES.gitzourite)
    await graph()

    await typeInFilter("vendor the")

    expect(
      await screen.findByText("1 commit trouvé, graphe masqué.")
    ).toBeInTheDocument()
    const rows = within(await graph()).getAllByRole("option")
    expect(rows).toHaveLength(1)
    expect(rows[0]).toHaveTextContent("Vendor the generated GitHub schema")
  })

  it("counts every match, past the page it lists", async () => {
    const mocks = instantMocks()
    const history = renderWithOpen(MOCK_REPOSITORIES.gitzourite, mocks)
    const text = "example.com"
    const { matchCount } = await history.history.page(
      MOCK_REPOSITORIES.gitzourite.path,
      { remotes: true, tags: true, text },
      0
    )
    await graph()

    await pasteInFilter(text)

    expect(matchCount).toBeGreaterThan(MOCK_PAGE_SIZE)
    expect(
      await screen.findByText(
        `${String(matchCount)} commits trouvés, graphe masqué.`
      )
    ).toBeInTheDocument()
  })

  it("marks the searched text in a match's message", async () => {
    renderWithOpen(MOCK_REPOSITORIES.gitzourite)
    await graph()
    expect(marksIn(await graph())).toEqual([])

    await pasteInFilter("VENDOR the")

    await screen.findByText("1 commit trouvé, graphe masqué.")
    expect(marksIn(await graph())).toEqual(["Vendor the"])
  })

  it("marks the searched text in a match's author and id", async () => {
    renderWithOpen(MOCK_REPOSITORIES.gitzourite)
    const [newest] = within(await graph()).getAllByRole("option")
    const sha = newest?.dataset["commit"]
    if (sha === undefined) throw new Error("fixture")

    const field = await pasteInFilter("camille")
    await screen.findByText(/commits trouvés/)
    expect(new Set(marksIn(await graph()))).toEqual(new Set(["Camille"]))

    await userEvent.clear(field)
    await pasteInFilter(sha.slice(0, 5))
    await screen.findByText("1 commit trouvé, graphe masqué.")
    expect(marksIn(await graph())).toEqual([sha.slice(0, 5)])
  })

  it("says when nothing matches, and clears the filter", async () => {
    renderWithOpen(MOCK_REPOSITORIES.gitzourite)
    await graph()
    const field = await typeInFilter("rien de tel")
    const emptyState = await screen.findByRole("heading", {
      name: "Aucun résultat",
    })
    await userEvent.click(
      within(
        emptyState.closest("[data-slot=empty]") ?? document.body
      ).getByRole("button", { name: "Effacer le filtre" })
    )

    expect(field).toHaveValue("")
    expect(within(await graph()).getAllByRole("option").length).toBeGreaterThan(
      10
    )
  })

  it("hides the remote branches' labels when they are toggled off", async () => {
    renderWithOpen(MOCK_REPOSITORIES.gitzourite)
    await graph()
    expect(screen.getAllByText(/^Branche distante /).length).toBeGreaterThan(0)

    await userEvent.click(
      screen.getByRole("button", { name: "Branches distantes" })
    )

    await waitFor(() => {
      expect(screen.queryAllByText(/^Branche distante /)).toHaveLength(0)
    })
  })

  it("says a repository has no commit yet", async () => {
    renderWithOpen(MOCK_REPOSITORIES.brouillon)

    expect(
      await screen.findByRole("heading", { name: "Aucun commit" })
    ).toBeInTheDocument()
  })

  it("says the history failed, and tries again", async () => {
    const mocks = instantMocks()
    const history = instantHistory(mocks)
    const page = vi
      .spyOn(history.history, "page")
      .mockRejectedValueOnce(
        new GatewayError("failed", { details: "fatal: bad tree" })
      )
    renderWithOpen(MOCK_REPOSITORIES.gitzourite, mocks, history)

    await userEvent.click(
      await screen.findByRole("button", { name: "Réessayer" })
    )

    expect(await graph()).toBeInTheDocument()
    expect(page).toHaveBeenCalledTimes(2)
  })

  it("reads the history again on Refresh", async () => {
    const mocks = instantMocks()
    const history = instantHistory(mocks)
    const page = vi.spyOn(history.history, "page")
    renderWithOpen(MOCK_REPOSITORIES.gitzourite, mocks, history)
    await graph()
    const calls = page.mock.calls.length

    await userEvent.click(screen.getByRole("button", { name: "Actualiser" }))

    await waitFor(() => {
      expect(page.mock.calls.length).toBeGreaterThan(calls)
    })
  })

  it("clears the filter with Escape", async () => {
    renderWithOpen(MOCK_REPOSITORIES.gitzourite)
    await graph()

    const field = await typeInFilter("vendor")
    await userEvent.keyboard("{Escape}")

    expect(field).toHaveValue("")
  })

  it("offers to refresh the history and to filter it from the palette", async () => {
    renderWithOpen(MOCK_REPOSITORIES.gitzourite)
    await graph()

    await userEvent.keyboard("{Control>}k{/Control}")

    expect(
      await screen.findByRole("option", { name: "Actualiser l’historique" })
    ).toBeInTheDocument()
    await userEvent.click(
      screen.getByRole("option", { name: "Filtrer les commits" })
    )
    await waitFor(() => {
      expect(
        screen.getByRole("searchbox", { name: "Filtrer les commits" })
      ).toHaveFocus()
    })
  })
})

describe("HistoryView's labels", () => {
  /** The first label of a row, by what a screen reader says of it. */
  async function label(description: string): Promise<HTMLElement> {
    return within(await graph()).findByText(description)
  }

  async function toolbar(): Promise<HTMLElement> {
    return screen.findByRole("toolbar", { name: "Actions du dépôt" })
  }

  it("marks a branch checked out in another work tree with a tree, naming it", async () => {
    const repository = MOCK_REPOSITORIES.gitzourite
    const elsewhere = parseRepositoryPath("/Users/vous/Projets/gitzourite-main")
    const main = parseBranchName("main")
    if (elsewhere === null || main === null) throw new Error("fixture")
    const worktrees: Worktrees = {
      list: () => Promise.resolve([{ path: elsewhere, branch: main }]),
      add: () => Promise.reject(new Error("not in this test")),
      remove: () => Promise.reject(new Error("not in this test")),
    }
    giveElementsASize()
    renderApp("/", {
      repositories: {
        ...instantRepositories({
          kept: {
            tabs: [known(repository)],
            activePath: repository.path,
            recents: [],
          },
        }),
        worktrees,
      },
      history: instantHistory(instantMocks()),
    })

    expect(
      await label(
        "Branche main, checkoutée dans le worktree /Users/vous/Projets/gitzourite-main"
      )
    ).toBeInTheDocument()
  })

  it("checks a local branch out on double click", async () => {
    renderWithOpen(MOCK_REPOSITORIES.gitzourite)

    await userEvent.dblClick(await label("Branche locale main"))

    expect(await screen.findByText("main checkoutée.")).toBeInTheDocument()
    expect(
      await within(await toolbar()).findByRole("button", { name: "main" })
    ).toBeInTheDocument()
    expect(await label("HEAD sur la branche main")).toBeInTheDocument()
  })

  it("checks a remote branch out through a new tracking branch on double click", async () => {
    renderWithOpen(MOCK_REPOSITORIES.gitzourite)

    await userEvent.dblClick(
      await label("Branche distante origin/feat/export-pdf")
    )

    expect(
      await screen.findByText(
        "feat/export-pdf créée depuis origin/feat/export-pdf et checkoutée."
      )
    ).toBeInTheDocument()
    expect(
      await label("HEAD sur la branche feat/export-pdf")
    ).toBeInTheDocument()
  })

  it("does nothing on a double click of the branch checked out", async () => {
    const checkout = vi.spyOn(MockBranchOperations.prototype, "checkout")
    renderWithOpen(MOCK_REPOSITORIES.gitzourite)

    await userEvent.dblClick(await label("HEAD sur la branche develop"))

    expect(checkout).not.toHaveBeenCalled()
    expect(
      within(await toolbar()).getByRole("button", { name: "develop" })
    ).toBeInTheDocument()
  })

  it("says why a checkout would lose local changes", async () => {
    const mocks = instantMocks()
    const repository = mocks.world.repository(MOCK_REPOSITORIES.gitzourite.path)
    const tip = repository.remoteBranch("origin", "feat/export-pdf")?.tip ?? ""
    repository.setLocalBranch({ name: "feat/conflit", tip, upstream: null })
    renderWithOpen(MOCK_REPOSITORIES.gitzourite, mocks)

    await userEvent.dblClick(await label("Branche locale feat/conflit"))

    expect(
      await screen.findByText(/vos modifications locales seraient écrasées/i)
    ).toBeInTheDocument()
  })

  it("names the operation in progress a checkout must wait for", async () => {
    const mocks = instantMocks()
    const repository = mocks.world.repository(MOCK_REPOSITORIES.gitzourite.path)
    repository.setOperation({
      kind: "merge",
      theirs: repository.localBranch("main")?.tip ?? "",
      message: { subject: "Merge branch 'main'", body: "" },
      files: [],
    })
    renderWithOpen(MOCK_REPOSITORIES.gitzourite, mocks)

    await userEvent.dblClick(await label("Branche locale main"))

    expect(
      await screen.findByText("Un merge est en cours : terminez-le d’abord.")
    ).toBeInTheDocument()
    expect(await label("HEAD sur la branche develop")).toBeInTheDocument()
  })
})
