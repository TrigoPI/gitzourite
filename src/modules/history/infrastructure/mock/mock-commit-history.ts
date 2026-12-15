import type { RepositoryPath } from "@/modules/repositories"
import { GatewayError } from "@/shared/application"

import type { CommitHistory } from "../../application/ports/commit-history"
import type { CommitSha, CommitSummary } from "../../domain/commit"
import type { HistoryPage, HistoryQuery } from "../../domain/history-query"
import type { RepositoryRefs } from "../../domain/refs"
import type { MockClock } from "@/shared/infrastructure/mock/mock-clock"
import type { MockGitWorld } from "@/shared/infrastructure/mock/mock-git-world"

import {
  historyOf,
  refsOf,
  type MockCommit,
  type MockHistory,
} from "./mock-history"

/** As src-tauri/src/git/history.rs pages. */
export const MOCK_PAGE_SIZE = 200

/**
 * A search containing this word fails as git would, so the history's error
 * state can be tried in `pnpm dev`, as a clone URL holding "prive" fails.
 */
export const MOCK_FAILING_SEARCH = "panne"

export interface MockHistoryLatency {
  readonly page: number
  readonly refs: number
}

/** Long enough for the skeleton and the next page's loading to be seen. */
export const MOCK_HISTORY_LATENCY: MockHistoryLatency = { page: 300, refs: 120 }

const SHA_PREFIX = /^[0-9a-f]{4,64}$/

/** The fictional repositories' histories, read as the Rust side reads them. */
export class MockCommitHistory implements CommitHistory {
  readonly #world: MockGitWorld
  readonly #clock: MockClock
  readonly #latency: MockHistoryLatency

  constructor(
    world: MockGitWorld,
    clock: MockClock,
    latency = MOCK_HISTORY_LATENCY
  ) {
    this.#world = world
    this.#clock = clock
    this.#latency = latency
  }

  async page(
    repository: RepositoryPath,
    query: HistoryQuery,
    skip: number
  ): Promise<HistoryPage> {
    await this.#clock.sleep(this.#latency.page)
    const text = query.text.trim().toLowerCase()
    if (text.includes(MOCK_FAILING_SEARCH)) {
      throw new GatewayError("failed", {
        details: "fatal: unable to read tree 3f2a9c1 (simulated)",
      })
    }
    const history = historyOf(this.#world.repository(repository))
    // A search lists commits only, as Rust's does.
    const matching =
      text === ""
        ? withStashes(selectedCommits(history, query, true), history.stashes)
        : search(selectedCommits(history, query, false), text)
    const page = matching.slice(skip, skip + MOCK_PAGE_SIZE)
    return {
      commits: page.map(summaryOf),
      hasMore: matching.length > skip + MOCK_PAGE_SIZE,
      matchCount: text === "" ? null : matching.length,
    }
  }

  async refs(repository: RepositoryPath): Promise<RepositoryRefs> {
    await this.#clock.sleep(this.#latency.refs)
    return refsOf(this.#world.repository(repository))
  }
}

function summaryOf({
  sha,
  parents,
  author,
  committer,
  subject,
  kind,
}: CommitSummary): CommitSummary {
  return { sha, parents, author, committer, subject, kind }
}

/**
 * The commits reachable from the local branches, HEAD, and the remote
 * branches and tags the query follows, and from the stashes' bases when
 * they are shown, newest first.
 */
function selectedCommits(
  { commits, refs, stashes }: MockHistory,
  query: HistoryQuery,
  followStashes: boolean
): readonly MockCommit[] {
  const bySha = new Map(commits.map((commit) => [commit.sha, commit]))
  const tips = refs.refs
    .filter(
      ({ kind }) =>
        kind === "local-branch" ||
        (kind === "remote-branch" && query.remotes) ||
        (kind === "tag" && query.tags)
    )
    .map(({ target }) => target)
  if (refs.head.kind !== "unborn") {
    tips.push(refs.head.sha)
  }
  if (followStashes) {
    tips.push(...stashes.flatMap(({ parents }) => parents))
  }
  const reachable = new Set<CommitSha>()
  const pending = [...tips]
  for (let sha = pending.pop(); sha !== undefined; sha = pending.pop()) {
    if (!reachable.has(sha)) {
      reachable.add(sha)
      pending.push(...(bySha.get(sha)?.parents ?? []))
    }
  }
  return commits.filter(({ sha }) => reachable.has(sha))
}

/**
 * The commits with each stash among them, as `--date-order` places it:
 * before the first commit no newer than it, and always before its base.
 */
function withStashes(
  commits: readonly CommitSummary[],
  stashes: readonly CommitSummary[]
): readonly CommitSummary[] {
  const before = new Map<number, CommitSummary[]>()
  for (const stash of stashes) {
    const [base] = stash.parents
    const found = commits.findIndex(
      ({ sha, committer }) =>
        sha === base ||
        committer.date.getTime() <= stash.committer.date.getTime()
    )
    const index = found === -1 ? commits.length : found
    before.set(index, [...(before.get(index) ?? []), stash])
  }
  return [...commits.keys(), commits.length].flatMap((index) => {
    const commit = commits[index]
    return [
      ...(before.get(index) ?? []),
      ...(commit === undefined ? [] : [commit]),
    ]
  })
}

/** The search semantics of src-tauri/src/git/history.rs. */
function search(
  commits: readonly MockCommit[],
  text: string
): readonly MockCommit[] {
  const named = SHA_PREFIX.test(text)
    ? commits.filter(({ sha }) => sha.startsWith(text))
    : []
  const byId = named.length === 1 ? named[0] : undefined
  const contains = (value: string) => value.toLowerCase().includes(text)
  const matches = commits.filter(
    (commit) =>
      commit !== byId &&
      (contains(commit.subject) ||
        contains(commit.body) ||
        contains(commit.author.name) ||
        contains(commit.author.email))
  )
  return byId === undefined ? matches : [byId, ...matches]
}
