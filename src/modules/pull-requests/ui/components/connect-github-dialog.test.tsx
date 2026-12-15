import { screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"

import { MOCK_REPOSITORIES } from "@/modules/repositories/infrastructure/mock/mock-machine"
import { GatewayError } from "@/shared/application"
import { succeed } from "@/shared/domain"
import { instantClock } from "@/shared/infrastructure/mock/mock-clock"
import { renderWithPullRequests } from "@/test/pull-requests"

import { MockGitHub } from "../../infrastructure/mock/mock-github"
import { MockGitHubAccount } from "../../infrastructure/mock/mock-github-account"
import { MockPullRequestHost } from "../../infrastructure/mock/mock-pull-request-host"

const { gitzourite } = MOCK_REPOSITORIES

const TOKEN = "ghp_pastedToken123"

/** The fictional GitHub with no token, and its mocks to spy on. */
function signedOut() {
  const github = new MockGitHub({ keychain: false })
  const account = new MockGitHubAccount(github, instantClock)
  const host = new MockPullRequestHost(github, instantClock)
  return { github, account, host }
}

async function section(): Promise<HTMLElement> {
  return screen.findByRole("region", { name: "Pull requests" })
}

async function connectButton(): Promise<HTMLElement> {
  return within(await section()).findByRole("button", {
    name: "Se connecter à GitHub…",
  })
}

async function openFromSection(): Promise<HTMLElement> {
  await userEvent.click(await connectButton())
  return screen.findByRole("dialog", { name: "Se connecter à GitHub" })
}

function tokenField(dialog: HTMLElement): HTMLElement {
  return within(dialog).getByLabelText("Jeton")
}

function submitButton(dialog: HTMLElement): HTMLElement {
  return within(dialog).getByRole("button", { name: "Enregistrer le jeton" })
}

async function dialogGone(): Promise<void> {
  await vi.waitFor(() => {
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
  })
}

describe("ConnectGitHubDialog", () => {
  it("opens from the signed-out section, explaining both ways", async () => {
    const { account, host } = signedOut()
    renderWithPullRequests(gitzourite, { pullRequests: { account, host } })

    const dialog = await openFromSection()

    expect(
      within(dialog).getByRole("region", { name: "Avec la CLI gh" })
    ).toHaveTextContent("gh auth login")
    expect(dialog).toHaveTextContent("Classic : repo.")
    expect(tokenField(dialog)).toHaveAttribute("type", "password")
  })

  it("keeps a pasted token, then lists the pull requests", async () => {
    const { account, host } = signedOut()
    const save = vi.spyOn(account, "save")
    renderWithPullRequests(gitzourite, { pullRequests: { account, host } })
    const dialog = await openFromSection()

    await userEvent.type(tokenField(dialog), TOKEN)
    await userEvent.click(submitButton(dialog))

    expect(await screen.findByText("Jeton enregistré.")).toBeInTheDocument()
    await dialogGone()
    expect(
      await screen.findByRole("list", { name: "Pull requests ouvertes" })
    ).toBeInTheDocument()
    expect(save).toHaveBeenCalledWith(TOKEN)
    expect(
      within(
        await screen.findByRole("region", { name: "Compte GitHub" })
      ).getByText("Connecté par jeton.")
    ).toBeInTheDocument()
    // Its opener is gone with the sign-in: the keyboard stays in the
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

  it("shows a refused token on the field, and keeps nothing", async () => {
    const { github, account, host } = signedOut()
    renderWithPullRequests(gitzourite, { pullRequests: { account, host } })
    const dialog = await openFromSection()

    await userEvent.type(tokenField(dialog), "ghp_abc def{Enter}")

    const field = tokenField(dialog)
    await vi.waitFor(() => {
      expect(field).toHaveAttribute("aria-invalid", "true")
    })
    // Sent with Enter, the keyboard stays on the field to correct it.
    expect(field).toHaveFocus()
    expect(field).toHaveAccessibleDescription(
      expect.stringContaining("Jeton invalide.")
    )
    expect(dialog).toBeInTheDocument()
    expect(github.signIn).toEqual({ kind: "signed-out" })

    await userEvent.type(field, "x")
    expect(field).toHaveAttribute("aria-invalid", "false")
  })

  it("sends once, and stays open, while the Keychain works", async () => {
    const { account, host } = signedOut()
    // The Keychain never answers.
    const save = vi
      .spyOn(account, "save")
      .mockReturnValue(new Promise(() => undefined))
    renderWithPullRequests(gitzourite, { pullRequests: { account, host } })
    const dialog = await openFromSection()
    await userEvent.type(tokenField(dialog), TOKEN)

    await userEvent.click(submitButton(dialog))
    const running = await within(dialog).findByRole("button", {
      name: "Enregistrement du jeton…",
    })
    expect(running).toHaveAttribute("aria-disabled", "true")
    await userEvent.click(running)
    await userEvent.keyboard("{Enter}")
    await userEvent.keyboard("{Escape}")

    expect(save).toHaveBeenCalledTimes(1)
    expect(screen.getByRole("dialog")).toBe(dialog)
  })

  it("says the Keychain failed, and tries again", async () => {
    const { account, host } = signedOut()
    const save = vi
      .spyOn(account, "save")
      .mockRejectedValueOnce(
        new GatewayError("failed", {
          details: "User interaction is not allowed.",
        })
      )
      .mockResolvedValueOnce(succeed(null))
    renderWithPullRequests(gitzourite, { pullRequests: { account, host } })
    const dialog = await openFromSection()
    await userEvent.type(tokenField(dialog), TOKEN)

    await userEvent.click(submitButton(dialog))
    expect(
      await within(dialog).findByText("Le jeton n’a pas pu être enregistré.")
    ).toBeInTheDocument()
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Réessayer" })
    )

    await dialogGone()
    expect(save).toHaveBeenCalledTimes(2)
  })

  it("drops the token typed as it closes", async () => {
    const { account, host } = signedOut()
    renderWithPullRequests(gitzourite, { pullRequests: { account, host } })
    const first = await openFromSection()
    await userEvent.type(tokenField(first), TOKEN)

    await userEvent.click(
      within(first).getByRole("button", { name: "Annuler" })
    )
    await dialogGone()
    const second = await openFromSection()

    expect(tokenField(second)).toHaveValue("")
  })

  it("gives the keyboard back to the button that opened it", async () => {
    const { account, host } = signedOut()
    renderWithPullRequests(gitzourite, { pullRequests: { account, host } })
    const button = await connectButton()

    await userEvent.click(button)
    await screen.findByRole("dialog")
    await userEvent.keyboard("{Escape}")

    await dialogGone()
    await vi.waitFor(() => {
      expect(button).toHaveFocus()
    })
  })

  it("is offered when GitHub refuses the token", async () => {
    const github = new MockGitHub()
    const host = new MockPullRequestHost(github, instantClock)
    vi.spyOn(host, "openPullRequests").mockRejectedValue(
      new GatewayError("unauthorized", { details: "Bad credentials" })
    )
    renderWithPullRequests(gitzourite, { pullRequests: { host } })

    const failure = await within(await section()).findByRole("status", {
      name: "Les pull requests n’ont pas pu être lues.",
    })
    await userEvent.click(
      within(failure).getByRole("button", { name: "Se reconnecter à GitHub…" })
    )

    expect(
      await screen.findByRole("dialog", { name: "Se connecter à GitHub" })
    ).toBeInTheDocument()
  })

  it("says gh's login comes before a pasted token", async () => {
    const github = new MockGitHub({ gh: true })
    const host = new MockPullRequestHost(github, instantClock)
    vi.spyOn(host, "openPullRequests").mockRejectedValue(
      new GatewayError("unauthorized")
    )
    renderWithPullRequests(gitzourite, {
      pullRequests: {
        account: new MockGitHubAccount(github, instantClock),
        host,
      },
    })

    await userEvent.click(
      await within(await section()).findByRole("button", {
        name: "Se reconnecter à GitHub…",
      })
    )

    expect(
      await screen.findByText(/gh est connecté : son jeton passe en premier/)
    ).toBeInTheDocument()
  })
})
