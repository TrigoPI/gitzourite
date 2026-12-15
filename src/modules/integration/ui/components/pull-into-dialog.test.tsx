import { fireEvent, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it } from "vitest"

import { MOCK_REPOSITORIES } from "@/modules/repositories/infrastructure/mock/mock-machine"
import { openRemoteFolder, renderWithRepository } from "@/test/branches"
import { instantMocks } from "@/test/render-app"

const { gitzourite, lanterne } = MOCK_REPOSITORIES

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

describe("Pull into a branch, from its menu", () => {
  it("fast-forwards a branch not checked out, at once", async () => {
    renderWithRepository(gitzourite)

    const menu = await openMenu(/^feat\/cherry-pick, 2 commits à tirer$/)
    await userEvent.click(
      within(menu).getByRole("menuitem", {
        name: "Puller origin/feat/cherry-pick dans feat/cherry-pick (fast-forward uniquement)",
      })
    )

    expect(
      await screen.findByText(
        "feat/cherry-pick mise à jour depuis origin/feat/cherry-pick."
      )
    ).toBeInTheDocument()
    expect(
      await within(await tree()).findByRole("treeitem", {
        name: "feat/cherry-pick",
      })
    ).toBeInTheDocument()
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
  })

  it("refuses to fast-forward a branch not checked out that diverged", async () => {
    renderWithRepository(gitzourite)

    const menu = await openMenu(/^fix\/cherry-pick/)
    await userEvent.click(
      within(menu).getByRole("menuitem", {
        name: "Puller origin/fix/cherry-pick dans fix/cherry-pick (fast-forward uniquement)",
      })
    )

    expect(
      await screen.findByText(
        "Branches divergentes : choisissez merge ou rebase."
      )
    ).toBeInTheDocument()
  })

  it("asks the mode before pulling into the branch checked out", async () => {
    const mocks = instantMocks()
    const repository = mocks.world.repository(gitzourite.path)
    renderWithRepository(gitzourite, mocks)

    await openRemoteFolder("feat")
    const menu = await openMenu(/^origin\/feat\/cherry-pick$/)
    await userEvent.click(
      within(menu).getByRole("menuitem", {
        name: "Puller origin/feat/cherry-pick dans develop…",
      })
    )
    const dialog = await screen.findByRole("dialog", {
      name: "Puller origin/feat/cherry-pick dans develop",
    })
    expect(within(dialog).getByRole("radio", { name: "Merge" })).toBeChecked()
    await userEvent.click(within(dialog).getByRole("radio", { name: "Rebase" }))
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Puller" })
    )

    expect(
      await screen.findByText(
        "develop mise à jour depuis origin/feat/cherry-pick."
      )
    ).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    })
    expect(repository.commit(repository.headSha ?? "")?.parents).toHaveLength(1)
  })

  it("offers no pull into a detached HEAD, saying why", async () => {
    const mocks = instantMocks()
    const repository = mocks.world.repository(lanterne.path)
    repository.setOperation(null)
    repository.workTree.clearConflicts()
    renderWithRepository(lanterne, mocks)

    const menu = await openMenu(/^origin\/develop$/)

    const pull = within(menu).getByRole("menuitem", {
      name: "Puller origin/develop dans la branche courante…",
    })
    expect(pull).toHaveAttribute("aria-disabled", "true")
    expect(pull).toHaveAccessibleDescription("HEAD détachée : rien à puller.")
  })

  it("offers no pull into the branch checked out while a cherry-pick is in progress", async () => {
    const mocks = instantMocks()
    mocks.world
      .repository(lanterne.path)
      .setHead({ kind: "branch", name: "develop" })
    renderWithRepository(lanterne, mocks)

    const menu = await openMenu(/^develop, branche courante/)

    const pull = within(menu).getByRole("menuitem", {
      name: "Puller origin/develop dans develop…",
    })
    await waitFor(() => {
      expect(pull).toHaveAccessibleDescription("Un cherry-pick est en cours.")
    })
  })
})
