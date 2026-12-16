import { describe, expect, it } from "vitest"

import { instantClock } from "@/shared/infrastructure/mock/mock-clock"

import { describePullRequestMergerContract } from "../../application/ports/pull-request-merger.contract"
import type { GitHubRepository } from "../../domain/github-repository"
import { parseGitHubRepository } from "../../domain/github-repository"
import type { MergeRequest } from "../../domain/merge"
import { parsePullRequestNumber } from "../../domain/pull-request"
import { MockGitHub } from "./mock-github"
import { MockPullRequestHost } from "./mock-pull-request-host"
import { MockPullRequestMerger } from "./mock-pull-request-merger"

function fixture<Value>(value: Value | null): Value {
  if (value === null) throw new Error("fixture")
  return value
}

const NOMINAL = fixture(parseGitHubRepository("vous", "gitzourite"))
const CONFLICT = fixture(parseGitHubRepository("vous", "canopee"))

/** A merge of `number` on the head the fictional GitHub shows now. */
async function requestFor(
  github: MockGitHub,
  repository: GitHubRepository,
  number: number,
  overrides: Partial<MergeRequest> = {}
): Promise<MergeRequest> {
  const detail = await new MockPullRequestHost(
    github,
    instantClock
  ).pullRequest(repository, fixture(parsePullRequestNumber(number)))
  return {
    number: detail.number,
    expectedHead: detail.headSha,
    method: "merge",
    message: { title: `Merge pull request #${number}`, body: detail.title },
    deleteSourceBranch: detail.source.branch,
    ...overrides,
  }
}

function merger(github: MockGitHub): MockPullRequestMerger {
  return new MockPullRequestMerger(github, instantClock)
}

// The contract builds its fixture at once: the requests are read from the
// seeds, with which the fictional GitHub starts.
const github = new MockGitHub()
const SIDEBAR = await requestFor(github, NOMINAL, 48)
const CONFLICTING = await requestFor(github, NOMINAL, 40)
const GUARDED = await requestFor(github, NOMINAL, 44, {
  deleteSourceBranch: null,
})
const OTHER_HEAD = (await requestFor(github, NOMINAL, 47)).expectedHead

describePullRequestMergerContract(() => ({
  merger: merger(new MockGitHub()),
  settings: {
    repository: CONFLICT,
    allowed: { merge: false, squash: true, rebase: false },
  },
  mergeable: { repository: NOMINAL, request: SIDEBAR },
  conflicting: { repository: NOMINAL, request: CONFLICTING },
  guarded: { repository: NOMINAL, request: GUARDED },
  stale: {
    repository: NOMINAL,
    request: { ...SIDEBAR, expectedHead: OTHER_HEAD },
  },
  disallowed: {
    repository: CONFLICT,
    request: { ...SIDEBAR, number: fixture(parsePullRequestNumber(11)) },
  },
  missing: {
    repository: NOMINAL,
    request: { ...SIDEBAR, number: fixture(parsePullRequestNumber(4040)) },
  },
  signedOut: merger(new MockGitHub({ keychain: false })),
}))

describe("MockPullRequestMerger", () => {
  it("takes a merged pull request off the open list", async () => {
    const world = new MockGitHub()
    const request = await requestFor(world, NOMINAL, 48)

    await merger(world).merge(NOMINAL, request)

    const open = await new MockPullRequestHost(
      world,
      instantClock
    ).openPullRequests(NOMINAL)
    expect(open.map(({ number }) => number)).not.toContain(48)
  })

  it("rebases where the repository allows it, refuses it where not", async () => {
    const world = new MockGitHub()
    const sidebar = await requestFor(world, NOMINAL, 48)

    expect(
      await merger(world).merge(NOMINAL, {
        number: sidebar.number,
        expectedHead: sidebar.expectedHead,
        method: "rebase",
        deleteSourceBranch: null,
      })
    ).toMatchObject({ ok: true, value: { sourceBranch: "kept" } })
    const tabs = await requestFor(world, CONFLICT, 11)
    expect(
      await merger(world).merge(CONFLICT, {
        number: tabs.number,
        expectedHead: tabs.expectedHead,
        method: "rebase",
        deleteSourceBranch: null,
      })
    ).toEqual({
      ok: false,
      error: {
        kind: "method-not-allowed",
        details: "Rebase merges are not allowed on this repository.",
      },
    })
  })

  it("refuses to merge a pull request twice", async () => {
    const world = new MockGitHub()
    const request = await requestFor(world, NOMINAL, 48)
    await merger(world).merge(NOMINAL, request)

    expect(await merger(world).merge(NOMINAL, request)).toMatchObject({
      ok: false,
      error: { kind: "not-mergeable" },
    })
  })

  it("moves the branch of the conflict scenario's mergeable pull request once", async () => {
    const world = new MockGitHub()
    const first = await requestFor(world, CONFLICT, 11, { method: "squash" })

    expect(await merger(world).merge(CONFLICT, first)).toMatchObject({
      ok: false,
      error: { kind: "head-moved" },
    })
    const again = await requestFor(world, CONFLICT, 11, { method: "squash" })
    expect(again.expectedHead).not.toBe(first.expectedHead)
    expect(await merger(world).merge(CONFLICT, again)).toMatchObject({
      ok: true,
      value: { sourceBranch: "deleted" },
    })
  })
})
