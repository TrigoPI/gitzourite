import { clearMocks, mockIPC } from "@tauri-apps/api/mocks"
import { afterEach, describe, expect, it } from "vitest"

import type { RepositoryPath } from "@/modules/repositories"
import { parseRepositoryPath } from "@/modules/repositories/domain/path"
import { commandArgument, tauriRejection } from "@/test/tauri-ipc"

import { describeCommitHistoryContract } from "../../application/ports/commit-history.contract"
import { parseCommitSha, type CommitSha } from "../../domain/commit"
import { DEFAULT_HISTORY_QUERY } from "../../domain/history-query"
import type { CommitSummaryDto, RepositoryRefsDto } from "./dto"
import { TauriCommitHistory } from "./tauri-commit-history"

function repositoryPath(text: string): RepositoryPath {
  const path = parseRepositoryPath(text)
  if (path === null) throw new Error("fixture")
  return path
}

const CANOPEE = "/Users/vous/Projets/canopee"
const EMPTY = "/Users/vous/Projets/brouillon"
const PAGE_SIZE = 200
const LOCAL_COMMITS = 250

function shaText(index: number): string {
  return index.toString(16).padStart(40, "0")
}

function sha(index: number): CommitSha {
  const parsed = parseCommitSha(shaText(index))
  if (parsed === null) throw new Error("fixture")
  return parsed
}

function commit(index: number, subject: string): CommitSummaryDto {
  const signature = {
    name: "Léa",
    email: "lea@example.com",
    date: 1_700_000_000 + index,
  }
  return {
    sha: shaText(index),
    parents: index === 1 ? [] : [shaText(index - 1)],
    author: signature,
    committer: signature,
    subject,
    kind: "commit",
  }
}

// Newest first: a line of local commits, and one only origin/feat reaches.
const LOCAL = Array.from({ length: LOCAL_COMMITS }, (_, offset) =>
  commit(
    LOCAL_COMMITS - offset,
    offset === 7 ? "Speed up the graph" : `Commit ${offset}`
  )
)
const REMOTE_ONLY = commit(LOCAL_COMMITS + 1, "Remote work")
// Stashed on the fifth commit from the top, shown just above it.
const STASH_BASE = 4
const STASH: CommitSummaryDto = {
  ...commit(LOCAL_COMMITS + 2, "WIP on main: 00000f6 Commit 4"),
  parents: [shaText(LOCAL_COMMITS - STASH_BASE)],
  kind: "stash",
}
const ROWS = LOCAL.toSpliced(STASH_BASE, 0, STASH)
const REFS: RepositoryRefsDto = {
  head: { kind: "branch", name: "main", sha: shaText(LOCAL_COMMITS) },
  refs: [
    {
      kind: "local-branch",
      name: "main",
      target: shaText(LOCAL_COMMITS),
      upstream: { remote: "origin", name: "main" },
    },
    {
      kind: "remote-branch",
      name: "origin/feat",
      target: REMOTE_ONLY.sha,
      remote: "origin",
      branch: "feat",
    },
  ],
}

function filterOf(args: unknown) {
  const filter = commandArgument(args, "filter")
  const remotes = commandArgument(filter, "remotes")
  const text = commandArgument(filter, "text")
  if (typeof remotes !== "boolean" || typeof text !== "string") {
    throw new Error("malformed filter")
  }
  return { remotes, text }
}

/** Stands for src-tauri: one repository with a remote branch, one empty. */
function fakeRust(): void {
  mockIPC((command, args) => {
    const path = commandArgument(args, "path")
    if (command === "history_refs") {
      return path === CANOPEE
        ? REFS
        : { head: { kind: "unborn", branch: "main" }, refs: [] }
    }
    if (command === "history_page") {
      const skip = commandArgument(args, "skip")
      if (typeof skip !== "number") throw new Error("malformed skip")
      const { remotes, text } = filterOf(args)
      const selected =
        path !== CANOPEE ? [] : remotes ? [REMOTE_ONLY, ...ROWS] : ROWS
      const searched = text.trim().toLowerCase()
      // As Rust: a search lists commits only.
      const matching =
        searched === ""
          ? selected
          : selected.filter(
              ({ subject, kind }) =>
                kind === "commit" && subject.toLowerCase().includes(searched)
            )
      return {
        commits: matching.slice(skip, skip + PAGE_SIZE),
        hasMore: matching.length > skip + PAGE_SIZE,
        matchCount: searched === "" ? null : matching.length,
      }
    }
    return tauriRejection(`command ${command} not found`)
  })
}

function rustAnswers(answer: unknown, rejects = false): unknown[] {
  const calls: unknown[] = []
  mockIPC((command, args) => {
    calls.push({ command, args })
    return rejects ? tauriRejection(answer) : answer
  })
  return calls
}

afterEach(() => {
  clearMocks()
})

describeCommitHistoryContract(() => {
  fakeRust()
  return {
    history: new TauriCommitHistory(),
    repository: repositoryPath(CANOPEE),
    empty: repositoryPath(EMPTY),
    remoteOnly: sha(LOCAL_COMMITS + 1),
    search: { text: "speed up", sha: sha(LOCAL_COMMITS - 7) },
    headBranch: "main",
    stash: { sha: sha(LOCAL_COMMITS + 2), message: STASH.subject },
  }
})

describe("TauriCommitHistory", () => {
  it("sends the repository, the filter and the offset to history_page", async () => {
    const calls = rustAnswers({ commits: [], hasMore: false, matchCount: null })

    await new TauriCommitHistory().page(
      repositoryPath(CANOPEE),
      { remotes: false, tags: true, text: "fix" },
      200
    )

    expect(calls).toEqual([
      {
        command: "history_page",
        args: {
          path: CANOPEE,
          filter: { remotes: false, tags: true, text: "fix" },
          skip: 200,
        },
      },
    ])
  })

  it("reads the dates as Unix seconds", async () => {
    rustAnswers({
      commits: [commit(1, "Root")],
      hasMore: false,
      matchCount: null,
    })

    const page = await new TauriCommitHistory().page(
      repositoryPath(CANOPEE),
      DEFAULT_HISTORY_QUERY,
      0
    )

    expect(page.commits[0]?.author.date).toEqual(new Date(1_700_000_001_000))
    expect(page.commits[0]?.parents).toEqual([])
  })

  it("throws invalid-response for a malformed payload", async () => {
    rustAnswers({ commits: [{ sha: 7 }], hasMore: "no", matchCount: null })

    await expect(
      new TauriCommitHistory().page(
        repositoryPath(CANOPEE),
        DEFAULT_HISTORY_QUERY,
        0
      )
    ).rejects.toMatchObject({ name: "GatewayError", kind: "invalid-response" })
  })

  it("reads each branch's upstream and remote", async () => {
    rustAnswers(REFS)

    const { refs } = await new TauriCommitHistory().refs(
      repositoryPath(CANOPEE)
    )

    expect(refs).toEqual([
      {
        kind: "local-branch",
        name: "main",
        target: sha(LOCAL_COMMITS),
        upstream: { remote: "origin", name: "main" },
      },
      {
        kind: "remote-branch",
        name: "origin/feat",
        target: sha(LOCAL_COMMITS + 1),
        remote: "origin",
        branch: "feat",
      },
    ])
  })

  it("throws invalid-response for a remote branch with no remote", async () => {
    rustAnswers({
      ...REFS,
      refs: [
        { kind: "remote-branch", name: "origin/feat", target: shaText(1) },
      ],
    })

    await expect(
      new TauriCommitHistory().refs(repositoryPath(CANOPEE))
    ).rejects.toMatchObject({ kind: "invalid-response" })
  })

  it("throws invalid-response for a sha that is not one", async () => {
    rustAnswers({ ...REFS, head: { kind: "detached", sha: "HEAD" } })

    await expect(
      new TauriCommitHistory().refs(repositoryPath(CANOPEE))
    ).rejects.toMatchObject({ kind: "invalid-response" })
  })

  it("throws a repository that is gone as not-found, keeping git's words", async () => {
    rustAnswers(
      {
        kind: "not-a-repository",
        message: "git log failed",
        details: "fatal: not a git repository",
      },
      true
    )

    await expect(
      new TauriCommitHistory().refs(repositoryPath(CANOPEE))
    ).rejects.toMatchObject({
      kind: "not-found",
      details: "fatal: not a git repository",
    })
  })
})
