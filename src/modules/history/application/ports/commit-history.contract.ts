import { describe, expect, it } from "vitest"

import type { RepositoryPath } from "@/modules/repositories"

import type { CommitSha, CommitSummary } from "../../domain/commit"
import {
  DEFAULT_HISTORY_QUERY,
  type HistoryQuery,
} from "../../domain/history-query"
import type { CommitHistory } from "./commit-history"

export interface CommitHistoryFixture {
  readonly history: CommitHistory
  /** A repository with more commits than one page holds. */
  readonly repository: RepositoryPath
  /** A repository with no commit yet. */
  readonly empty: RepositoryPath
  /** A commit only a remote branch reaches. */
  readonly remoteOnly: CommitSha
  /** A word in one commit's message, and that commit. */
  readonly search: { readonly text: string; readonly sha: CommitSha }
  /** The branch HEAD is on in `repository`. */
  readonly headBranch: string
  /** A stash of `repository`, and the message it shows. */
  readonly stash: { readonly sha: CommitSha; readonly message: string }
}

const LOCAL_ONLY: HistoryQuery = {
  remotes: false,
  tags: false,
  text: "",
}

/** What every CommitHistory must do, whatever reads git behind it. */
export function describeCommitHistoryContract(
  createFixture: () => CommitHistoryFixture
): void {
  describe("CommitHistory contract", () => {
    it("reads the history a page at a time, without overlap", async () => {
      const { history, repository } = createFixture()

      const first = await history.page(repository, DEFAULT_HISTORY_QUERY, 0)
      const second = await history.page(
        repository,
        DEFAULT_HISTORY_QUERY,
        first.commits.length
      )

      expect(first.hasMore).toBe(true)
      expect(first.commits.length).toBeGreaterThan(0)
      expect(second.commits.length).toBeGreaterThan(0)
      const firstShas = new Set(first.commits.map(({ sha }) => sha))
      expect(second.commits.some(({ sha }) => firstShas.has(sha))).toBe(false)
    })

    it("follows the remote branches only when asked to", async () => {
      const { history, repository, remoteOnly } = createFixture()
      const everything = async (query: HistoryQuery) => {
        const shas: CommitSha[] = []
        for (let more = true; more;) {
          const page = await history.page(repository, query, shas.length)
          shas.push(...page.commits.map(({ sha }) => sha))
          more = page.hasMore
        }
        return shas
      }

      expect(await everything(LOCAL_ONLY)).not.toContain(remoteOnly)
      expect(await everything({ ...LOCAL_ONLY, remotes: true })).toContain(
        remoteOnly
      )
    })

    it("shows a stash as a row on its base alone, above that base", async () => {
      const { history, repository, stash } = createFixture()
      const rows: CommitSummary[] = []
      for (let more = true; more;) {
        const page = await history.page(
          repository,
          DEFAULT_HISTORY_QUERY,
          rows.length
        )
        rows.push(...page.commits)
        more = page.hasMore
      }

      const index = rows.findIndex(({ sha }) => sha === stash.sha)
      const row = rows[index]
      expect(row).toMatchObject({ kind: "stash", subject: stash.message })
      expect(row?.parents).toHaveLength(1)
      const base = rows.findIndex(({ sha }) => sha === row?.parents[0])
      expect(base).toBeGreaterThan(index)
    })

    it("searches the commits only, never a stash", async () => {
      const { history, repository, stash } = createFixture()

      const page = await history.page(
        repository,
        { ...DEFAULT_HISTORY_QUERY, text: stash.message },
        0
      )

      expect(page.commits.map(({ sha }) => sha)).not.toContain(stash.sha)
    })

    it("finds a commit by a word of its message, in any case", async () => {
      const { history, repository, search } = createFixture()

      const page = await history.page(
        repository,
        { ...DEFAULT_HISTORY_QUERY, text: search.text.toUpperCase() },
        0
      )

      expect(page.commits.map(({ sha }) => sha)).toContain(search.sha)
    })

    it("counts every match of a search, whichever page is read", async () => {
      const { history, repository, search } = createFixture()
      const query = { ...DEFAULT_HISTORY_QUERY, text: search.text }

      const first = await history.page(repository, query, 0)
      const past = await history.page(repository, query, first.commits.length)

      expect(first.hasMore).toBe(false)
      expect(first.matchCount).toBe(first.commits.length)
      expect(past).toEqual({
        commits: [],
        hasMore: false,
        matchCount: first.commits.length,
      })
    })

    it("counts nothing when it is not a search", async () => {
      const { history, repository } = createFixture()

      const page = await history.page(repository, DEFAULT_HISTORY_QUERY, 0)

      expect(page.matchCount).toBeNull()
    })

    it("reads no commit in a repository that has none", async () => {
      const { history, empty } = createFixture()

      expect(await history.page(empty, DEFAULT_HISTORY_QUERY, 0)).toEqual({
        commits: [],
        hasMore: false,
        matchCount: null,
      })
    })

    it("names HEAD's branch among the refs", async () => {
      const { history, repository, headBranch } = createFixture()

      const { head, refs } = await history.refs(repository)

      expect(head).toMatchObject({ kind: "branch", name: headBranch })
      expect(refs).toContainEqual(
        expect.objectContaining({ kind: "local-branch", name: headBranch })
      )
    })
  })
}
