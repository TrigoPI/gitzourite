import { screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"

import { MOCK_REPOSITORIES } from "@/modules/repositories/infrastructure/mock/mock-machine"
import { GatewayError } from "@/shared/application"
import { instantClock } from "@/shared/infrastructure/mock/mock-clock"
import { renderWithPullRequests } from "@/test/pull-requests"

import { MockGitHub } from "../../infrastructure/mock/mock-github"
import { MockGitHubAccount } from "../../infrastructure/mock/mock-github-account"
import { MockPullRequestHost } from "../../infrastructure/mock/mock-pull-request-host"

const { gitzourite } = MOCK_REPOSITORIES

/** The fictional GitHub, signed in with a token saved in the Keychain. */
function throughKeychain() {
  const github = new MockGitHub()
  const account = new MockGitHubAccount(github, instantClock)
  const host = new MockPullRequestHost(github, instantClock)
  return { github, account, host }
}

async function section(): Promise<HTMLElement> {
  return screen.findByRole("region", { name: "Pull requests" })
}

/** Through what the app calls GitHub, at the foot of the sidebar. */
async function accountFooter(): Promise<HTMLElement> {
  return screen.findByRole("region", { name: "Compte GitHub" })
}

async function forgetButton(): Promise<HTMLElement> {
  return within(await accountFooter()).findByRole("button", {
    name: "Oublier le jeton…",
  })
}

async function openConfirmation(): Promise<HTMLElement> {
  await userEvent.click(await forgetButton())
  return screen.findByRole("alertdialog", {
    name: "Oublier le jeton GitHub enregistré ?",
  })
}

describe("ForgetTokenDialog", () => {
  it("names what it removes, and keeps the token on cancel", async () => {
    const { github, account, host } = throughKeychain()
    renderWithPullRequests(gitzourite, { pullRequests: { account, host } })
    const button = await forgetButton()
    const dialog = await openConfirmation()

    expect(dialog).toHaveAccessibleDescription(
      expect.stringContaining("supprimé du trousseau macOS")
    )
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Garder le jeton" })
    )

    await vi.waitFor(() => {
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument()
    })
    expect(github.signIn).toEqual({ kind: "signed-in", source: "keychain" })
    expect(
      screen.getByRole("list", { name: "Pull requests ouvertes" })
    ).toBeInTheDocument()
    await vi.waitFor(() => {
      expect(button).toHaveFocus()
    })
  })

  it("forgets it, and the section falls back to signed out", async () => {
    const { account, host } = throughKeychain()
    renderWithPullRequests(gitzourite, { pullRequests: { account, host } })
    const dialog = await openConfirmation()

    await userEvent.click(
      within(dialog).getByRole("button", { name: "Oublier le jeton" })
    )

    expect(await screen.findByText("Jeton oublié.")).toBeInTheDocument()
    expect(await screen.findByText("Aucun jeton GitHub.")).toBeInTheDocument()
    expect(
      within(await section()).getByRole("button", {
        name: "Se connecter à GitHub…",
      })
    ).toBeInTheDocument()
    expect(
      screen.queryByRole("list", { name: "Pull requests ouvertes" })
    ).not.toBeInTheDocument()
    // Its opener is gone with the token: the keyboard stays in the
    // section.
    const region = await section()
    await vi.waitFor(() => {
      expect(region).toContainElement(
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null
      )
    })
  })

  it("says the Keychain failed, and tries again from the dialog", async () => {
    const { account, host } = throughKeychain()
    const forget = vi
      .spyOn(account, "forget")
      .mockRejectedValueOnce(new GatewayError("failed"))
    renderWithPullRequests(gitzourite, { pullRequests: { account, host } })
    const dialog = await openConfirmation()

    await userEvent.click(
      within(dialog).getByRole("button", { name: "Oublier le jeton" })
    )
    expect(
      await within(dialog).findByText("Le jeton n’a pas pu être oublié.")
    ).toBeInTheDocument()
    await userEvent.click(
      within(dialog).getByRole("button", {
        name: "Réessayer d’oublier le jeton",
      })
    )

    expect(await screen.findByText("Jeton oublié.")).toBeInTheDocument()
    expect(forget).toHaveBeenCalledTimes(2)
  })

  it("forgets once, and stays open, while the Keychain works", async () => {
    const { account, host } = throughKeychain()
    const forget = vi
      .spyOn(account, "forget")
      .mockReturnValue(new Promise(() => undefined))
    renderWithPullRequests(gitzourite, { pullRequests: { account, host } })
    const dialog = await openConfirmation()

    await userEvent.click(
      within(dialog).getByRole("button", { name: "Oublier le jeton" })
    )
    const running = await within(dialog).findByRole("button", {
      name: "Suppression du jeton…",
    })
    expect(running).toHaveAttribute("aria-disabled", "true")
    await userEvent.click(running)
    await userEvent.keyboard("{Escape}")

    expect(forget).toHaveBeenCalledTimes(1)
    expect(screen.getByRole("alertdialog")).toBe(dialog)
  })

  it("is not offered for gh's login, which ends in a terminal", async () => {
    const github = new MockGitHub({ gh: true })
    renderWithPullRequests(gitzourite, {
      pullRequests: {
        account: new MockGitHubAccount(github, instantClock),
        host: new MockPullRequestHost(github, instantClock),
      },
    })

    const region = await accountFooter()
    expect(
      await within(region).findByText("Connecté via gh.")
    ).toBeInTheDocument()
    expect(region).toHaveTextContent("Pour vous déconnecter : gh auth logout")
    expect(
      within(region).queryByRole("button", { name: /Oublier/ })
    ).not.toBeInTheDocument()
  })
})
