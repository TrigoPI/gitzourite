import { describe, expect, it } from "vitest"

import {
  parseRepositoryPath,
  type RepositoryPath,
} from "@/modules/repositories"
import { parseBranchName, type BranchName } from "@/shared/domain"

import { commitSha } from "@/test/integration"

import type { BranchList } from "../../domain/branch"
import {
  nestRows,
  treeRows,
  walkedRows,
  worktreeEntries,
  type Folds,
  type SectionLabels,
  type TreeNode,
  type TreeRow,
  type WorktreesState,
} from "./branch-tree-rows"

function path(text: string): RepositoryPath {
  const parsed = parseRepositoryPath(text)
  if (parsed === null) throw new Error("fixture")
  return parsed
}

function branch(text: string): BranchName {
  const parsed = parseBranchName(text)
  if (parsed === null) throw new Error("fixture")
  return parsed
}

const MAIN = path("/p/repo")
const LINKED = path("/p/repo-feat")
const DETACHED = path("/p/repo-review")
const NO_BRANCHES: BranchList = { local: [], remote: [] }
const LABELS: SectionLabels = {
  local: "Local",
  worktrees: "Worktrees",
  remote: "Remote",
  worktreesReading: "Reading",
  worktreesFailed: "Failed",
}

const ENTRIES = worktreeEntries(
  [
    { path: MAIN, branch: branch("main") },
    { path: LINKED, branch: branch("feat/x") },
    { path: DETACHED, branch: null },
  ],
  LINKED
)
const READ: WorktreesState = { kind: "read", worktrees: ENTRIES }

/** What a row is called, for a parent, or which work tree it shows. */
function labels(state: WorktreesState, filter = "", folds: Folds = new Map()) {
  return walkedRows(treeRows(NO_BRANCHES, state, filter, folds, LABELS)).map(
    (row) => (row.kind === "worktree" ? row.worktree.path : row.label)
  )
}

describe("worktreeEntries", () => {
  it("names each work tree by its folder, the first one main", () => {
    const [main, linked] = ENTRIES

    expect(main).toEqual({
      path: MAIN,
      name: "repo",
      branch: "main",
      main: true,
      mainPath: MAIN,
      current: false,
    })
    expect(linked).toMatchObject({
      name: "repo-feat",
      main: false,
      mainPath: MAIN,
      current: true,
    })
  })
})

describe("treeRows' work trees", () => {
  it("lists them after Local, the main one first", () => {
    expect(labels(READ)).toEqual(["Local", "Worktrees", MAIN, LINKED, DETACHED])
  })

  it("leaves the group out when only the main work tree exists", () => {
    expect(
      labels({
        kind: "read",
        worktrees: worktreeEntries([{ path: MAIN, branch: null }], MAIN),
      })
    ).toEqual(["Local"])
  })

  it("keeps only the group's row when it is collapsed", () => {
    expect(labels(READ, "", new Map([["worktrees", false]]))).toEqual([
      "Local",
      "Worktrees",
    ])
  })

  it("keeps the work trees a filter matches by folder or branch", () => {
    expect(labels(READ, "review")).toEqual(["Worktrees", DETACHED])
    expect(labels(READ, "feat/")).toEqual(["Worktrees", LINKED])
    expect(labels(READ, "nothing")).toEqual([])
  })

  it("says while they are read, or when they could not be, unless filtering", () => {
    expect(labels({ kind: "reading" })).toEqual([
      "Local",
      "Worktrees",
      "Reading",
    ])
    expect(labels({ kind: "failed" })).toEqual(["Local", "Worktrees", "Failed"])
    expect(labels({ kind: "failed" }, "feat")).toEqual([])
  })
})

describe("treeRows' branches", () => {
  const tip = commitSha("a".repeat(40))
  const list: BranchList = {
    local: [
      { name: branch("fix/a"), tip, isHead: false, upstream: null },
      { name: branch("main"), tip, isHead: true, upstream: null },
    ],
    remote: ["chore/ci/b", "chore/c", "main"].map((name) => ({
      remote: "origin",
      name: branch(name),
      tip,
    })),
  }

  function walked(filter = "", folds: Folds = new Map()) {
    return walkedRows(
      treeRows(list, { kind: "reading" }, filter, folds, LABELS)
    )
  }

  it("starts with Local's folders open and a remote's closed", () => {
    expect(walked().map(({ id }) => id)).toEqual([
      "local",
      "local/folder:fix",
      "local:fix/a",
      "local:main",
      "worktrees",
      "worktrees:notice",
      "remote",
      "remote:origin",
      "remote:origin/folder:chore",
      "remote-branch:origin/main",
    ])
  })

  it("opens and closes what the reader did", () => {
    const ids = walked(
      "",
      new Map([
        ["local/folder:fix", false],
        ["remote:origin/folder:chore", true],
      ])
    ).map(({ id }) => id)

    expect(ids).not.toContain("local:fix/a")
    expect(ids).toContain("remote-branch:origin/chore/c")
    // The folder inside starts closed too.
    expect(ids).toContain("remote:origin/folder:chore/ci")
    expect(ids).not.toContain("remote-branch:origin/chore/ci/b")
  })

  it("opens every folder while a filter is typed", () => {
    expect(walked("ci/b").map(({ id }) => id)).toContain(
      "remote-branch:origin/chore/ci/b"
    )
  })

  it("counts the branches under each parent, however deep", () => {
    const counts = new Map(
      walked().flatMap((row) =>
        row.kind === "parent" ? [[row.id, row.count]] : []
      )
    )

    expect(counts).toEqual(
      new Map([
        ["local", 2],
        ["local/folder:fix", 1],
        ["worktrees", null],
        ["remote", 3],
        ["remote:origin", 3],
        ["remote:origin/folder:chore", 2],
      ])
    )
  })
})

describe("nestRows", () => {
  function parent(id: string, level: number): TreeRow {
    return {
      kind: "parent",
      parent: "folder",
      id,
      level,
      label: id,
      expanded: true,
      count: null,
    }
  }

  function ids(nodes: readonly TreeNode[]): unknown {
    return nodes.map(({ row, children }) =>
      children.length === 0 ? row.id : { [row.id]: ids(children) }
    )
  }

  it("nests each row under the nearest row a level up", () => {
    const rows = [
      parent("local", 1),
      parent("feat", 2),
      parent("feat/a", 3),
      parent("main", 2),
      parent("remote", 1),
      parent("origin", 2),
    ]

    expect(ids(nestRows(rows))).toEqual([
      { local: [{ feat: ["feat/a"] }, "main"] },
      { remote: ["origin"] },
    ])
  })

  it("nests nothing in no rows", () => {
    expect(nestRows([])).toEqual([])
  })
})
