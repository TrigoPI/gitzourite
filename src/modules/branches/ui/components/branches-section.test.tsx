import { fireEvent, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"

import { MOCK_REPOSITORIES } from "@/modules/repositories/infrastructure/mock/mock-machine"
import { GatewayError } from "@/shared/application"
import type { MockEnvironment } from "@/shared/infrastructure/mock/mock-environment"
import { openRemoteFolder } from "@/test/branches"
import { giveElementsASize } from "@/test/history"
import { openBranches } from "@/test/integration"
import { instantMocks, renderApp } from "@/test/render-app"
import { instantRepositories, known } from "@/test/repositories"

import { MockBranchCatalog } from "../../infrastructure/mock/mock-branch-catalog"

const { gitzourite } = MOCK_REPOSITORIES

/** The app with gitzourite open, on instant mocks sharing `mocks`' world. */
function renderGitzourite(mocks: MockEnvironment = instantMocks()) {
  giveElementsASize()
  const catalog = new MockBranchCatalog(mocks.world, mocks.clock)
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
      branches: { catalog },
    },
    mocks
  )
  return { catalog }
}

async function tree(): Promise<HTMLElement> {
  return screen.findByRole("tree", { name: "Branches" })
}

async function branchItem(name: RegExp): Promise<HTMLElement> {
  return within(await tree()).findByRole("treeitem", { name })
}

/** The first row named so: Local's folder before Remote's. */
async function firstItem(name: RegExp): Promise<HTMLElement> {
  const [first] = await within(await tree()).findAllByRole("treeitem", { name })
  if (first === undefined) throw new Error(`no row ${String(name)}`)
  return first
}

async function toolbar(): Promise<HTMLElement> {
  return screen.findByRole("toolbar", { name: "Actions du dépôt" })
}

describe("BranchesSection", () => {
  it("lists local and remote branches, the current one marked", async () => {
    renderGitzourite()

    const develop = await branchItem(/^develop,/)

    expect(develop).toHaveAccessibleName(
      "develop, branche courante, 2 commits à pousser"
    )
    expect(develop).toHaveAttribute("aria-current", "true")
    expect(
      await branchItem(/^feat\/cherry-pick, 2 commits à tirer$/)
    ).toBeInTheDocument()
    expect(
      await branchItem(/^fix\/onglets, branche distante supprimée$/)
    ).toBeInTheDocument()
    expect(await branchItem(/^origin\/main$/)).toBeInTheDocument()
  })

  it("checks a branch out with Enter, and every view follows", async () => {
    renderGitzourite()
    const main = await branchItem(/^main$/)
    main.focus()

    await userEvent.keyboard("{Enter}")

    expect(await screen.findByText("main checkoutée.")).toBeInTheDocument()
    expect(
      await within(await toolbar()).findByRole("button", { name: "main" })
    ).toBeInTheDocument()
    expect(await branchItem(/^main, branche courante$/)).toHaveAttribute(
      "aria-current",
      "true"
    )
  })

  it("checks a remote branch out through a new tracking branch on double click", async () => {
    renderGitzourite()

    await openRemoteFolder("feat")
    await userEvent.dblClick(await branchItem(/^origin\/feat\/export-pdf$/))

    expect(
      await screen.findByText(
        "feat/export-pdf créée depuis origin/feat/export-pdf et checkoutée."
      )
    ).toBeInTheDocument()
    expect(
      await branchItem(/^feat\/export-pdf, branche courante$/)
    ).toBeInTheDocument()
  })

  it("fast-forwards the branch tracking a remote branch it is behind, on double click", async () => {
    const mocks = instantMocks()
    const { behind } = openBranches(mocks.world.repository(gitzourite.path))
    renderGitzourite(mocks)
    expect(
      await branchItem(new RegExp(`^${behind}, 2 commits à tirer$`))
    ).toBeInTheDocument()

    await openRemoteFolder("feat")
    await userEvent.dblClick(await branchItem(new RegExp(`^origin/${behind}$`)))

    expect(
      await screen.findByText(
        `${behind} mise à jour depuis origin/${behind} : 2 commits récupérés.`
      )
    ).toBeInTheDocument()
    expect(
      await branchItem(new RegExp(`^${behind}, branche courante$`))
    ).toBeInTheDocument()
  })

  it("checks out a diverged branch as it is, and pulls it from the toast", async () => {
    const mocks = instantMocks()
    const repository = mocks.world.repository(gitzourite.path)
    const { ahead } = openBranches(repository)
    // What others pushed is fetched: the two now diverge.
    const pushed = repository.remoteServerBranch("origin", ahead)
    if (pushed === undefined) throw new Error("fixture")
    repository.setRemoteBranch(pushed)
    renderGitzourite(mocks)

    await openRemoteFolder(ahead.split("/")[0] ?? "")
    await userEvent.dblClick(await branchItem(new RegExp(`^origin/${ahead}$`)))

    const message = await screen.findByText(
      `${ahead} checkoutée, mais elle a divergé de origin/${ahead} (1 en avance, 1 en retard) : seul un pull peut les réunir.`
    )
    expect(
      await branchItem(new RegExp(`^${ahead}, branche courante`))
    ).toBeInTheDocument()
    const toast = message.closest("li")
    if (!(toast instanceof HTMLElement)) throw new Error("no toast")
    const pull = within(toast).getByRole("button", { name: "Pull" })
    await waitFor(() => {
      expect(pull).toBeEnabled()
    })
    await userEvent.click(pull)

    expect(
      await screen.findByText(`${ahead} mise à jour depuis origin/${ahead}.`)
    ).toBeInTheDocument()
    expect(
      await branchItem(
        new RegExp(`^${ahead}, branche courante, 2 commits à pousser$`)
      )
    ).toBeInTheDocument()
  })

  it("keeps the checkout when the fast-forward would overwrite local changes", async () => {
    const mocks = instantMocks()
    const repository = mocks.world.repository(gitzourite.path)
    const { behind } = openBranches(repository)
    const local = repository.localBranch(behind)
    const remote = repository.remoteBranch("origin", behind)
    const [incoming] = repository.onlyIn(remote?.tip ?? "", local?.tip ?? null)
    const file = incoming?.files[0]
    if (file === undefined) throw new Error("fixture")
    repository.workTree.write({
      status: "modified",
      path: file.path,
      oldPath: null,
      diff: { kind: "binary" },
    })
    renderGitzourite(mocks)

    await openRemoteFolder("feat")
    await userEvent.dblClick(await branchItem(new RegExp(`^origin/${behind}$`)))

    const message = await screen.findByText(
      `${behind} checkoutée, mais le fast-forward depuis origin/${behind} a été refusé : commitez d’abord vos modifications locales.`
    )
    const toast = message.closest("li")
    if (!(toast instanceof HTMLElement)) throw new Error("no toast")
    await userEvent.click(
      within(toast).getByRole("button", { name: "Détails" })
    )
    expect(
      await within(toast).findByText(/would be overwritten by merge/)
    ).toBeInTheDocument()
    expect(
      await branchItem(
        new RegExp(`^${behind}, branche courante, 2 commits à tirer$`)
      )
    ).toBeInTheDocument()
  })

  it("says why a checkout would lose local changes, with git's words", async () => {
    const mocks = instantMocks()
    const repository = mocks.world.repository(gitzourite.path)
    const tip = repository.localBranch("main")?.tip ?? ""
    repository.setLocalBranch({ name: "feat/conflit", tip, upstream: null })
    renderGitzourite(mocks)

    await userEvent.dblClick(await branchItem(/^feat\/conflit$/))

    const message = await screen.findByText(
      /vos modifications locales seraient écrasées/i
    )
    // Toasts of earlier tests may still be listed: this one's details.
    const toast = message.closest("li")
    if (!(toast instanceof HTMLElement)) throw new Error("no toast")
    await userEvent.click(
      within(toast).getByRole("button", { name: "Détails" })
    )
    expect(
      await within(toast).findByText(/would be overwritten by checkout/)
    ).toBeInTheDocument()
  })

  it("names the operation in progress that a checkout must wait for", async () => {
    const mocks = instantMocks()
    const repository = mocks.world.repository(gitzourite.path)
    repository.setOperation({
      kind: "merge",
      theirs: repository.localBranch("main")?.tip ?? "",
      message: { subject: "Merge branch 'main'", body: "" },
      files: [],
    })
    renderGitzourite(mocks)

    await userEvent.dblClick(await branchItem(/^main$/))

    expect(
      await screen.findByText("Un merge est en cours : terminez-le d’abord.")
    ).toBeInTheDocument()
    expect(await branchItem(/^develop, branche courante/)).toHaveAttribute(
      "aria-current",
      "true"
    )
  })

  it("walks the tree with the arrow keys, closing and opening folders", async () => {
    renderGitzourite()
    const local = await branchItem(/^Locales$/)
    local.focus()

    await userEvent.keyboard("{ArrowDown}")
    expect(await firstItem(/^feat$/)).toHaveFocus()

    await userEvent.keyboard("{ArrowLeft}")
    expect(await firstItem(/^feat$/)).toHaveAttribute("aria-expanded", "false")
    expect(
      within(await tree()).queryByRole("treeitem", {
        name: /^feat\/cherry-pick/,
      })
    ).not.toBeInTheDocument()

    await userEvent.keyboard("{ArrowRight}{ArrowRight}")
    expect(await branchItem(/^feat\/cherry-pick/)).toHaveFocus()

    await userEvent.keyboard("{ArrowLeft}")
    expect(await firstItem(/^feat$/)).toHaveFocus()
  })

  it("opens a branch's menu from the keyboard with Shift+F10", async () => {
    renderGitzourite()
    const main = await branchItem(/^main$/)
    main.focus()

    await userEvent.keyboard("{Shift>}{F10}{/Shift}")

    const menu = await screen.findByRole("menu", { name: "Actions sur main" })
    await userEvent.click(
      within(menu).getByRole("menuitem", { name: "Checkout" })
    )
    expect(await screen.findByText("main checkoutée.")).toBeInTheDocument()
  })

  it("offers no checkout of the branch checked out", async () => {
    renderGitzourite()

    fireEvent.contextMenu(await branchItem(/^develop,/))

    const menu = await screen.findByRole("menu", {
      name: "Actions sur develop",
    })
    expect(
      within(menu).getByRole("menuitem", { name: "Checkout" })
    ).toHaveAttribute("aria-disabled", "true")
  })

  it("ends a branch's menu with what other modules add, after its own", async () => {
    renderGitzourite()

    fireEvent.contextMenu(await branchItem(/^main$/))

    const menu = await screen.findByRole("menu", { name: "Actions sur main" })
    const names = within(menu)
      .getAllByRole("menuitem")
      .map((item) => item.getAttribute("aria-label") ?? item.textContent)
    expect(names.indexOf("Merger main dans develop…")).toBeGreaterThan(
      names.indexOf("Supprimer…")
    )
  })

  it("selects a branch's tip in the graph on click", async () => {
    const mocks = instantMocks()
    const tip = mocks.world.repository(gitzourite.path).localBranch("main")?.tip
    renderGitzourite(mocks)

    await userEvent.click(await branchItem(/^main$/))

    const detail = screen.getByRole("complementary", { name: "Détail" })
    expect(
      await within(detail).findByText(tip?.slice(0, 7) ?? "?", { exact: false })
    ).toBeInTheDocument()
  })

  it("starts with a remote's folders closed, and opens them on a click", async () => {
    renderGitzourite()
    await branchItem(/^origin\/main$/)
    const exported = { name: "origin/feat/export-pdf" }

    expect(
      within(await tree()).queryByRole("treeitem", exported)
    ).not.toBeInTheDocument()
    expect(await firstItem(/^feat$/)).toHaveAttribute("aria-expanded", "true")

    await openRemoteFolder("feat")

    expect(
      within(await tree()).getByRole("treeitem", exported)
    ).toBeInTheDocument()
  })

  it("filters the branches by name", async () => {
    renderGitzourite()
    await tree()

    // Focused, not clicked: in jsdom every box is at 0,0, where the
    // resizable panels' handle takes the pointer.
    screen.getByRole("searchbox", { name: "Filtrer les branches" }).focus()
    await userEvent.keyboard("export")

    const items = within(await tree()).getAllByRole("treeitem")
    expect(
      items.map((item) => item.getAttribute("aria-label") ?? item.textContent)
    ).toEqual(["Distantes1", "origin1", "feat1", "origin/feat/export-pdf"])
  })

  it("says the branches failed, and tries again", async () => {
    const mocks = instantMocks()
    const { catalog } = renderGitzourite(mocks)
    // Once the first read is done, so the refresh is the one that fails.
    await within(await tree()).findAllByRole("treeitem")
    const list = vi.spyOn(catalog, "list")
    list.mockRejectedValueOnce(new GatewayError("failed"))
    await userEvent.click(
      within(await toolbar()).getByRole("button", { name: "Actualiser" })
    )

    await userEvent.click(
      await screen.findByRole("button", { name: "Réessayer" })
    )

    await waitFor(() => {
      expect(list).toHaveBeenCalledTimes(2)
    })
    expect(await tree()).toBeInTheDocument()
  })
})
