import { act, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"

import { parseCommitSha } from "@/modules/history"
import { MOCK_REPOSITORIES } from "@/modules/repositories/infrastructure/mock/mock-machine"
import type { MockClock } from "@/shared/infrastructure/mock/mock-clock"
import { openRemoteFolder } from "@/test/branches"
import { giveElementsASize } from "@/test/history"
import { instantMocks, renderApp } from "@/test/render-app"
import { instantRepositories, known } from "@/test/repositories"

import { MockBranchOperations } from "../../infrastructure/mock/mock-branch-operations"
import {
  CHECKOUT_PROGRESS_DELAY_MS,
  CheckoutProgressDialog,
} from "./checkout-progress-dialog"

const { gitzourite } = MOCK_REPOSITORIES

/** Longer than the delay, so a dialog due to show has shown. */
const PAST_THE_DELAY_MS = CHECKOUT_PROGRESS_DELAY_MS + 200

/** A clock whose waits last until released, holding a checkout running. */
function heldClock(): { clock: MockClock; release: () => void } {
  const waiting: (() => void)[] = []
  return {
    clock: {
      sleep: () =>
        new Promise<void>((resolve) => {
          waiting.push(resolve)
        }),
    },
    release: () => {
      for (const resolve of waiting.splice(0)) {
        resolve()
      }
    },
  }
}

/**
 * The app with gitzourite open; its checkouts run until released when
 * `held`, and end at once otherwise.
 */
function renderGitzourite({ held }: { held: boolean }) {
  giveElementsASize()
  const mocks = instantMocks()
  const hold = heldClock()
  const operations = new MockBranchOperations(
    mocks.world,
    held ? hold.clock : mocks.clock
  )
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
      branches: { operations },
    },
    mocks
  )
  return { operations, release: hold.release }
}

async function branchItem(name: RegExp): Promise<HTMLElement> {
  const tree = await screen.findByRole("tree", { name: "Branches" })
  return within(tree).findByRole("treeitem", { name })
}

function waitPastTheDelay(): Promise<void> {
  return act(
    () =>
      new Promise<void>((resolve) => {
        setTimeout(resolve, PAST_THE_DELAY_MS)
      })
  )
}

describe("CheckoutProgressDialog", () => {
  it("shows a long checkout of a branch double-clicked, then closes", async () => {
    const { release } = renderGitzourite({ held: true })

    await userEvent.dblClick(await branchItem(/^main$/))

    const dialog = await screen.findByRole("dialog", {
      name: "Checkout de main…",
    })
    expect(dialog).toHaveAttribute("aria-busy", "true")
    expect(dialog).toHaveAccessibleDescription(
      "Un checkout ne peut pas être interrompu."
    )
    expect(within(dialog).queryByRole("button")).not.toBeInTheDocument()

    act(release)

    expect(await screen.findByText("main checkoutée.")).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    })
  })

  it("takes focus while the checkout runs, and gives it back to the row", async () => {
    const { release } = renderGitzourite({ held: true })
    const main = await branchItem(/^main$/)
    main.focus()

    await userEvent.keyboard("{Enter}")
    const dialog = await screen.findByRole("dialog", {
      name: "Checkout de main…",
    })
    await waitFor(() => {
      expect(dialog).toHaveFocus()
    })
    act(release)

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    })
    await waitFor(() => {
      expect(main).toHaveFocus()
    })
  })

  it("names the remote branch and the local one checked out through it", async () => {
    const { release } = renderGitzourite({ held: true })

    await openRemoteFolder("feat")
    await userEvent.dblClick(await branchItem(/^origin\/feat\/export-pdf$/))

    expect(
      await screen.findByRole("dialog", {
        name: "Checkout de feat/export-pdf depuis origin/feat/export-pdf…",
      })
    ).toBeInTheDocument()
    act(release)
  })

  it("stays open on Escape and on a click outside while the checkout runs", async () => {
    const { release } = renderGitzourite({ held: true })
    await userEvent.dblClick(await branchItem(/^main$/))
    const dialog = await screen.findByRole("dialog", {
      name: "Checkout de main…",
    })

    await userEvent.keyboard("{Escape}")
    await userEvent.click(document.body)

    expect(dialog).toBeInTheDocument()
    act(release)
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    })
  })

  it("sends one checkout when the branch is double-clicked again while it runs", async () => {
    const { operations, release } = renderGitzourite({ held: true })
    const checkout = vi.spyOn(operations, "checkout")
    const main = await branchItem(/^main$/)

    await userEvent.dblClick(main)
    await userEvent.dblClick(main)

    expect(checkout).toHaveBeenCalledTimes(1)
    act(release)
  })

  it("is not shown for a checkout that ends before the delay", async () => {
    renderGitzourite({ held: false })

    await userEvent.dblClick(await branchItem(/^main$/))
    expect(await screen.findByText("main checkoutée.")).toBeInTheDocument()
    await waitPastTheDelay()

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
  })

  it("names a commit checked out by its short sha", async () => {
    const sha = parseCommitSha("8f3c2a1b9d4e5f60718293a4b5c6d7e8f9012345")
    if (sha === null) throw new Error("not a sha")
    render(<CheckoutProgressDialog running={{ kind: "commit", sha }} />)

    expect(
      await screen.findByRole("dialog", {
        name: "Checkout du commit 8f3c2a1…",
      })
    ).toBeInTheDocument()
  })
})
