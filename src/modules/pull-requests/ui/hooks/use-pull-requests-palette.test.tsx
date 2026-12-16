import { screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"

import { MOCK_REPOSITORIES } from "@/modules/repositories/infrastructure/mock/mock-machine"
import { instantClock } from "@/shared/infrastructure/mock/mock-clock"
import {
  pullRequestAddress,
  renderWithPullRequests,
} from "@/test/pull-requests"

import type { PullRequestOverrides } from "../../composition"
import { MockGitHub } from "../../infrastructure/mock/mock-github"
import { MockGitHubAccount } from "../../infrastructure/mock/mock-github-account"
import { MockPullRequestHost } from "../../infrastructure/mock/mock-pull-request-host"

const { gitzourite, brouillon, canopee } = MOCK_REPOSITORIES

/** The account's mocks, on a fictional GitHub signed in as `options` say. */
function signedInAs(options: {
  readonly gh?: boolean
  readonly keychain?: boolean
}): PullRequestOverrides {
  const github = new MockGitHub(options)
  return {
    account: new MockGitHubAccount(github, instantClock),
    host: new MockPullRequestHost(github, instantClock),
  }
}

async function openPalette(): Promise<HTMLElement> {
  await userEvent.keyboard("{Meta>}k{/Meta}")
  return screen.findByRole("dialog", { name: "Palette de commandes" })
}

describe("usePullRequestsPalette", () => {
  it("opens a pull request found by its number or title", async () => {
    renderWithPullRequests(gitzourite)
    await screen.findByRole("list", { name: "Pull requests ouvertes" })
    const palette = await openPalette()

    await userEvent.click(
      within(palette).getByRole("option", {
        name: "Ouvrir la pull request #42 : Speed up the file watcher",
      })
    )

    expect(
      await screen.findByRole("article", { name: "Pull request #42" })
    ).toBeInTheDocument()
  })

  it("brings the keyboard to the list", async () => {
    renderWithPullRequests(gitzourite)
    const list = await screen.findByRole("list", {
      name: "Pull requests ouvertes",
    })
    const palette = await openPalette()

    await userEvent.click(
      within(palette).getByRole("option", { name: "Aller aux pull requests" })
    )

    const [first] = within(list).getAllByRole("button")
    await vi.waitFor(() => {
      expect(first).toHaveFocus()
    })
  })

  it("opens the folded list before bringing the keyboard to it", async () => {
    renderWithPullRequests(gitzourite)
    await screen.findByRole("list", { name: "Pull requests ouvertes" })
    const heading = screen.getByRole("button", { name: "Pull requests" })
    await userEvent.click(heading)
    expect(heading).toHaveAttribute("aria-expanded", "false")
    const palette = await openPalette()

    await userEvent.click(
      within(palette).getByRole("option", { name: "Aller aux pull requests" })
    )

    expect(heading).toHaveAttribute("aria-expanded", "true")
    const list = await screen.findByRole("list", {
      name: "Pull requests ouvertes",
    })
    const [first] = within(list).getAllByRole("button")
    await vi.waitFor(() => {
      expect(first).toHaveFocus()
    })
  })

  it("brings the keyboard to the section when nothing is listed", async () => {
    renderWithPullRequests(brouillon)
    await screen.findByText(/Pas de remote origin/)
    const palette = await openPalette()

    expect(
      within(palette).queryByRole("option", { name: /^Ouvrir la pull request/ })
    ).not.toBeInTheDocument()
    await userEvent.click(
      within(palette).getByRole("option", { name: "Aller aux pull requests" })
    )

    await vi.waitFor(() => {
      expect(
        screen.getByRole("region", { name: "Pull requests" })
      ).toHaveFocus()
    })
  })

  it("merges the pull request shown, while GitHub would merge it", async () => {
    renderWithPullRequests(gitzourite, {
      path: pullRequestAddress(gitzourite.path, 48),
    })
    await screen.findByRole("button", { name: "Merger…" })
    const palette = await openPalette()

    await userEvent.click(
      await within(palette).findByRole("option", {
        name: "Merger la pull request #48",
      })
    )

    expect(
      await screen.findByRole("dialog", { name: "Merger la pull request #48" })
    ).toBeInTheDocument()
  })

  it("merges on each method the repository allows", async () => {
    renderWithPullRequests(canopee, {
      path: pullRequestAddress(canopee.path, 11),
    })
    await screen.findByRole("button", { name: "Merger…" })
    const palette = await openPalette()

    const squash = await within(palette).findByRole("option", {
      name: "Squasher et merger la pull request #11",
    })
    // canopee allows squash merges only.
    expect(
      within(palette).queryByRole("option", {
        name: "Rebaser et merger la pull request #11",
      })
    ).not.toBeInTheDocument()
    expect(
      within(palette).queryByRole("option", {
        name: "Merger la pull request #11 avec un merge commit",
      })
    ).not.toBeInTheDocument()
    await userEvent.click(squash)

    const dialog = await screen.findByRole("dialog", {
      name: "Merger la pull request #11",
    })
    expect(
      await within(dialog).findByRole("radio", { name: "Squash" })
    ).toBeChecked()
  })

  it("opens the dialog on a rebase from the palette", async () => {
    renderWithPullRequests(gitzourite, {
      path: pullRequestAddress(gitzourite.path, 48),
    })
    await screen.findByRole("button", { name: "Merger…" })
    const palette = await openPalette()

    await userEvent.click(
      await within(palette).findByRole("option", {
        name: "Rebaser et merger la pull request #48",
      })
    )

    const dialog = await screen.findByRole("dialog", {
      name: "Merger la pull request #48",
    })
    expect(
      await within(dialog).findByRole("radio", { name: "Rebase" })
    ).toBeChecked()
  })

  it("offers no merge of a pull request GitHub would refuse", async () => {
    renderWithPullRequests(gitzourite, {
      path: pullRequestAddress(gitzourite.path, 40),
    })
    await screen.findByRole("button", { name: "Merger…" })
    const palette = await openPalette()

    expect(
      within(palette).getByRole("option", { name: "Aller aux pull requests" })
    ).toBeInTheDocument()
    expect(
      within(palette).queryByRole("option", { name: /^Merger la pull request/ })
    ).not.toBeInTheDocument()
  })

  it("connects to GitHub while there is no token", async () => {
    renderWithPullRequests(gitzourite, {
      pullRequests: signedInAs({ keychain: false }),
    })
    await screen.findByText(/Aucun jeton GitHub/)
    const palette = await openPalette()

    expect(
      within(palette).queryByRole("option", {
        name: "Oublier le jeton GitHub enregistré",
      })
    ).not.toBeInTheDocument()
    await userEvent.click(
      within(palette).getByRole("option", { name: "Se connecter à GitHub" })
    )

    expect(
      await screen.findByRole("dialog", { name: "Se connecter à GitHub" })
    ).toBeInTheDocument()
  })

  it("replaces or forgets the token saved in the Keychain", async () => {
    renderWithPullRequests(gitzourite)
    await screen.findByText("Connecté par jeton.")
    let palette = await openPalette()

    expect(
      within(palette).queryByRole("option", { name: "Se connecter à GitHub" })
    ).not.toBeInTheDocument()
    await userEvent.click(
      within(palette).getByRole("option", {
        name: "Remplacer le jeton GitHub enregistré",
      })
    )
    const dialog = await screen.findByRole("dialog", {
      name: "Se connecter à GitHub",
    })
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Annuler" })
    )
    await vi.waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    })
    palette = await openPalette()
    await userEvent.click(
      within(palette).getByRole("option", {
        name: "Oublier le jeton GitHub enregistré",
      })
    )

    expect(
      await screen.findByRole("alertdialog", {
        name: "Oublier le jeton GitHub enregistré ?",
      })
    ).toBeInTheDocument()
  })

  it("offers no account entry while gh is logged in", async () => {
    renderWithPullRequests(gitzourite, {
      pullRequests: signedInAs({ gh: true }),
    })
    await screen.findByText("Connecté via gh.")
    const palette = await openPalette()

    expect(
      within(palette).queryByRole("option", { name: /jeton GitHub|GitHub$/ })
    ).not.toBeInTheDocument()
  })
})
