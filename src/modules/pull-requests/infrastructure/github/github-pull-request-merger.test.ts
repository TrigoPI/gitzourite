import { describe, expect, it } from "vitest"

import { parseCommitSha } from "@/modules/history"
import { branch } from "@/test/branches"
import {
  FAKE_GITHUB_TOKEN,
  FAKE_NAME,
  FAKE_OWNER,
  fakeGitHub,
  fakeSha,
  type FakeGitHubOptions,
} from "@/test/github"

import type { GitHubTokenSource } from "../../application/ports/github-token-source"
import { describePullRequestMergerContract } from "../../application/ports/pull-request-merger.contract"
import { parseGitHubToken } from "../../domain/credentials"
import { parseGitHubRepository } from "../../domain/github-repository"
import type { MergeRequest } from "../../domain/merge"
import { parsePullRequestNumber } from "../../domain/pull-request"
import { GitHubApi } from "./github-api"
import { GitHubPullRequestMerger } from "./github-pull-request-merger"

function fixture<Value>(value: Value | null): Value {
  if (value === null) throw new Error("fixture")
  return value
}

const REPOSITORY = fixture(parseGitHubRepository(FAKE_OWNER, FAKE_NAME))
const TOKEN = fixture(parseGitHubToken(FAKE_GITHUB_TOKEN))

const signedIn: GitHubTokenSource = { token: () => Promise.resolve(TOKEN) }
const signedOut: GitHubTokenSource = { token: () => Promise.resolve(null) }

/** A merge of the fake's pull request `number`, on its current head. */
function request(
  number: number,
  overrides: Partial<MergeRequest> = {}
): MergeRequest {
  return {
    number: fixture(parsePullRequestNumber(number)),
    expectedHead: fixture(parseCommitSha(fakeSha(number))),
    method: "merge",
    message: { title: "Merge pull request #7", body: "Add the sidebar" },
    deleteSourceBranch: null,
    ...overrides,
  }
}

const SIDEBAR = request(7, { deleteSourceBranch: branch("feat/sidebar") })

function mergerOn(options: FakeGitHubOptions = {}, tokens = signedIn) {
  const github = fakeGitHub(options)
  return {
    github,
    merger: new GitHubPullRequestMerger(new GitHubApi(tokens, github.fetch)),
  }
}

describePullRequestMergerContract(() => ({
  merger: mergerOn({ allowSquashMerge: false, allowRebaseMerge: false }).merger,
  settings: {
    repository: REPOSITORY,
    allowed: { merge: true, squash: false, rebase: false },
  },
  mergeable: { repository: REPOSITORY, request: SIDEBAR },
  conflicting: { repository: REPOSITORY, request: request(8) },
  guarded: { repository: REPOSITORY, request: request(9) },
  stale: {
    repository: REPOSITORY,
    request: request(7, { expectedHead: fixture(parseCommitSha(fakeSha(70))) }),
  },
  disallowed: {
    repository: REPOSITORY,
    request: request(7, { method: "squash" }),
  },
  missing: { repository: REPOSITORY, request: request(404) },
  signedOut: mergerOn({}, signedOut).merger,
}))

describe("GitHubPullRequestMerger", () => {
  it("merges on the head the user saw, then deletes the branch", async () => {
    const { github, merger } = mergerOn()

    await merger.merge(REPOSITORY, SIDEBAR)

    expect(
      github.requests.map(({ method, target, body }) => ({
        method,
        target,
        body,
      }))
    ).toEqual([
      {
        method: "PUT",
        target: "/repos/octo/gitzourite/pulls/7/merge",
        body: {
          commit_title: "Merge pull request #7",
          commit_message: "Add the sidebar",
          merge_method: "merge",
          sha: fakeSha(7),
        },
      },
      {
        method: "DELETE",
        target: "/repos/octo/gitzourite/git/refs/heads/feat/sidebar",
        body: null,
      },
    ])
  })

  it("rebases with no message, GitHub having no commit to word", async () => {
    const { github, merger } = mergerOn()

    expect(
      await merger.merge(REPOSITORY, {
        number: fixture(parsePullRequestNumber(7)),
        expectedHead: fixture(parseCommitSha(fakeSha(7))),
        method: "rebase",
        deleteSourceBranch: null,
      })
    ).toEqual({ ok: true, value: { sha: fakeSha(1007), sourceBranch: "kept" } })
    expect(github.requests.map(({ body }) => body)).toEqual([
      { merge_method: "rebase", sha: fakeSha(7) },
    ])
  })

  it("refuses a rebase the repository disables", async () => {
    const { merger } = mergerOn({ allowRebaseMerge: false })

    expect(
      await merger.merge(REPOSITORY, {
        number: fixture(parsePullRequestNumber(7)),
        expectedHead: fixture(parseCommitSha(fakeSha(7))),
        method: "rebase",
        deleteSourceBranch: null,
      })
    ).toMatchObject({ ok: false, error: { kind: "method-not-allowed" } })
  })

  it("escapes each part of the branch name in the URL", async () => {
    const { github, merger } = mergerOn()

    await merger.merge(
      REPOSITORY,
      request(7, { deleteSourceBranch: branch("feat/été#1") })
    )

    expect(github.requests[1]?.target).toBe(
      "/repos/octo/gitzourite/git/refs/heads/feat/%C3%A9t%C3%A9%231"
    )
  })

  it("counts a branch already gone as deleted", async () => {
    const { merger } = mergerOn()

    expect(
      await merger.merge(
        REPOSITORY,
        request(7, { deleteSourceBranch: branch("feat/gone") })
      )
    ).toMatchObject({ ok: true, value: { sourceBranch: "deleted" } })
  })

  it("tells a branch GitHub would not delete, the merge done", async () => {
    const { merger } = mergerOn({
      overrides: {
        "/git/refs/heads/": () =>
          new Response(JSON.stringify({ message: "Protected branch" }), {
            status: 403,
          }),
      },
    })

    expect(await merger.merge(REPOSITORY, SIDEBAR)).toEqual({
      ok: true,
      value: { sha: fakeSha(1007), sourceBranch: "not-deleted" },
    })
  })

  it("keeps GitHub's words as the refusal's details", async () => {
    const { merger } = mergerOn()

    expect(await merger.merge(REPOSITORY, request(9))).toEqual({
      ok: false,
      error: {
        kind: "branch-protected",
        details:
          "At least 1 approving review is required by reviewers with write access.",
      },
    })
  })

  it("takes every method as allowed when GitHub does not say", async () => {
    const { merger } = mergerOn()

    expect(await merger.allowedMethods(REPOSITORY)).toEqual({
      merge: true,
      squash: true,
      rebase: true,
    })
  })

  it("reads a rebase the repository disables", async () => {
    const { merger } = mergerOn({ allowRebaseMerge: false })

    expect(await merger.allowedMethods(REPOSITORY)).toMatchObject({
      rebase: false,
    })
  })

  it("throws unavailable when GitHub cannot be reached", async () => {
    const offline = new GitHubPullRequestMerger(
      new GitHubApi(signedIn, () =>
        Promise.reject(new TypeError("Failed to fetch"))
      )
    )

    await expect(offline.merge(REPOSITORY, SIDEBAR)).rejects.toMatchObject({
      kind: "unavailable",
    })
  })

  it("throws invalid-response for a malformed payload", async () => {
    const { merger } = mergerOn({
      overrides: {
        "/pulls/7/merge": () =>
          new Response(JSON.stringify({ sha: "not-a-sha", merged: true })),
      },
    })

    await expect(merger.merge(REPOSITORY, SIDEBAR)).rejects.toMatchObject({
      name: "GatewayError",
      kind: "invalid-response",
    })
  })
})
