import { screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it } from "vitest"

import { MOCK_REPOSITORIES } from "@/modules/repositories/infrastructure/mock/mock-machine"
import { instantClock } from "@/shared/infrastructure/mock/mock-clock"
import { renderWithPullRequests } from "@/test/pull-requests"

import { MockGitHub } from "../../infrastructure/mock/mock-github"
import { MockGitHubAccount } from "../../infrastructure/mock/mock-github-account"
import { MockPullRequestHost } from "../../infrastructure/mock/mock-pull-request-host"

const { gitzourite } = MOCK_REPOSITORIES

function signedIn(gh: boolean) {
  const github = new MockGitHub({ gh })
  return {
    account: new MockGitHubAccount(github, instantClock),
    host: new MockPullRequestHost(github, instantClock),
  }
}

describe("GitHubAccountFooter", () => {
  it("stays at the sidebar's foot, out of the pull requests, folded or not", async () => {
    renderWithPullRequests(gitzourite, { pullRequests: signedIn(true) })
    const footer = await screen.findByRole("region", { name: "Compte GitHub" })
    const pullRequests = screen.getByRole("region", { name: "Pull requests" })

    await userEvent.click(
      within(pullRequests).getByRole("button", { name: /Pull requests/ })
    )

    expect(within(footer).getByText("Connecté via gh.")).toBeVisible()
    expect(pullRequests).not.toContainElement(footer)
    expect(
      screen.getByRole("complementary", { name: "Barre latérale" })
    ).toContainElement(footer)
  })

  it("says nothing while signed out", async () => {
    const github = new MockGitHub({ keychain: false })
    renderWithPullRequests(gitzourite, {
      pullRequests: {
        account: new MockGitHubAccount(github, instantClock),
        host: new MockPullRequestHost(github, instantClock),
      },
    })

    expect(await screen.findByText("Aucun jeton GitHub.")).toBeInTheDocument()
    expect(
      screen.queryByRole("region", { name: "Compte GitHub" })
    ).not.toBeInTheDocument()
  })
})
