import { assertNever } from "@/shared/domain"

import type {
  MockChange,
  MockChangeStatus,
  MockConflict,
  MockConflictKind,
  MockFileDiff,
  MockWorkingCopySeed,
} from "./mock-git-types"

function byPath<Entry extends { readonly path: string }>(
  left: Entry,
  right: Entry
): number {
  return left.path < right.path ? -1 : left.path > right.path ? 1 : 0
}

/** Two diffs of one file one after the other, as git would show them combined. */
function joinDiffs(first: MockFileDiff, second: MockFileDiff): MockFileDiff {
  if (first.kind === "binary" || second.kind === "binary") {
    return { kind: "binary" }
  }
  return {
    kind: "text",
    hunks: [...first.hunks, ...second.hunks],
    truncated: first.truncated || second.truncated,
  }
}

/** What a staged change is once unstaged: a new file is untracked again. */
function unstagedStatusOf(status: MockChangeStatus): MockChangeStatus {
  switch (status) {
    case "added":
    case "renamed":
    case "copied":
      return "untracked"
    default:
      return status
  }
}

/**
 * How a resolved file is staged against HEAD: a file HEAD lacks (their
 * addition, or ours deleted) is added, one both sides deleted is deleted.
 */
function resolvedStatusOf(kind: MockConflictKind): MockChangeStatus {
  switch (kind) {
    case "both-deleted":
      return "deleted"
    case "added-by-them":
    case "deleted-by-us":
      return "added"
    case "added-by-us":
    case "both-added":
    case "deleted-by-them":
    case "both-modified":
      return "modified"
    default:
      return assertNever(kind)
  }
}

/**
 * The index and the work tree of a fictional repository: what is staged,
 * what is not, and what is unmerged. Every list comes by path, as `git
 * status` gives it. A file partly staged is on both sides.
 */
export class MockWorkTree {
  readonly #staged: Map<string, MockChange>
  readonly #unstaged: Map<string, MockChange>
  readonly #conflicted: Map<string, MockConflict>

  constructor(seed: MockWorkingCopySeed) {
    this.#staged = new Map(seed.staged.map((change) => [change.path, change]))
    this.#unstaged = new Map(
      seed.unstaged.map((change) => [change.path, change])
    )
    this.#conflicted = new Map(
      seed.conflicted.map((conflict) => [conflict.path, conflict])
    )
  }

  get staged(): readonly MockChange[] {
    return [...this.#staged.values()].sort(byPath)
  }

  get unstaged(): readonly MockChange[] {
    return [...this.#unstaged.values()].sort(byPath)
  }

  get conflicted(): readonly MockConflict[] {
    return [...this.#conflicted.values()].sort(byPath)
  }

  isConflicted(path: string): boolean {
    return this.#conflicted.has(path)
  }

  /** The change of `path` on one side, if it has one there. */
  change(side: "staged" | "unstaged", path: string): MockChange | undefined {
    return (side === "staged" ? this.#staged : this.#unstaged).get(path)
  }

  /** Moves the unstaged change of `path` to the index, as `git add -A`. */
  stage(path: string): void {
    const change = this.#unstaged.get(path)
    if (change === undefined) {
      return
    }
    this.#unstaged.delete(path)
    const before = this.#staged.get(path)
    const status = change.status === "untracked" ? "added" : change.status
    if (before === undefined) {
      this.#staged.set(path, { ...change, status })
    } else if (before.status === "added" && status === "deleted") {
      // Added, then deleted before the commit: nothing left to commit.
      this.#staged.delete(path)
    } else {
      this.#staged.set(path, {
        ...before,
        status: status === "deleted" ? "deleted" : before.status,
        diff: joinDiffs(before.diff, change.diff),
      })
    }
  }

  /**
   * Moves the staged change of `path` back to the work tree, as `git
   * restore --staged`: a staged rename leaves its old path deleted and its
   * new one untracked.
   */
  unstage(path: string): void {
    const change = this.#staged.get(path)
    if (change === undefined) {
      return
    }
    this.#staged.delete(path)
    if (change.status === "renamed" && change.oldPath !== null) {
      this.#putUnstaged({
        status: "deleted",
        path: change.oldPath,
        oldPath: null,
        diff: { kind: "text", hunks: [], truncated: false },
      })
    }
    this.#putUnstaged({
      status: unstagedStatusOf(change.status),
      path,
      oldPath: null,
      diff: change.diff,
    })
  }

  /** Stages every change but the unmerged files. */
  stageAll(): void {
    for (const { path } of this.unstaged) {
      this.stage(path)
    }
  }

  unstageAll(): void {
    for (const { path } of this.staged) {
      this.unstage(path)
    }
  }

  /** What a commit takes from the index, which it leaves as HEAD. */
  takeStaged(): readonly MockChange[] {
    const staged = this.staged
    this.#staged.clear()
    return staged
  }

  /** The files an operation left unmerged, in place of any before. */
  setConflicts(conflicts: readonly MockConflict[]): void {
    this.#conflicted.clear()
    for (const conflict of conflicts) {
      this.#conflicted.set(conflict.path, conflict)
    }
  }

  /**
   * Marks the unmerged `path` resolved, as `git add` does: it is staged as
   * it is in the work tree, a deletion included.
   */
  resolve(path: string): void {
    const conflict = this.#conflicted.get(path)
    if (conflict === undefined) {
      return
    }
    this.#conflicted.delete(path)
    this.#unstaged.delete(path)
    this.#staged.set(path, {
      status: resolvedStatusOf(conflict.kind),
      path,
      oldPath: null,
      diff: { kind: "text", hunks: [], truncated: false },
    })
  }

  /** What an abort leaves: no unmerged file. */
  clearConflicts(): void {
    this.#conflicted.clear()
  }

  /** A change made outside the app, such as a file saved in an editor. */
  write(change: MockChange): void {
    this.#putUnstaged(change)
  }

  /**
   * A change put in the index without passing by the work tree, as a soft
   * reset leaves what the commits it undid brought in.
   */
  writeStaged(change: MockChange): void {
    const before = this.#staged.get(change.path)
    this.#staged.set(
      change.path,
      before === undefined
        ? change
        : { ...before, diff: joinDiffs(before.diff, change.diff) }
    )
  }

  /**
   * What a hard reset leaves: no staged change, no change to a tracked
   * file, no unmerged file. Untracked files stay, as git leaves them.
   */
  discardTracked(): void {
    this.#staged.clear()
    this.#conflicted.clear()
    for (const { status, path } of this.unstaged) {
      if (status !== "untracked") {
        this.#unstaged.delete(path)
      }
    }
  }

  /**
   * Throws away the unstaged change of `path`, as `git restore --worktree`
   * (or `git clean` for an untracked file): what is staged of it stays.
   */
  discardUnstaged(path: string): void {
    this.#unstaged.delete(path)
  }

  /**
   * What discarding every change leaves: nothing staged, nothing changed,
   * no untracked file, as `reset --hard` then `clean -fd` do.
   */
  discardAll(): void {
    this.#staged.clear()
    this.#unstaged.clear()
    this.#conflicted.clear()
  }

  /** The change of `path` with what the work tree already had of it. */
  #putUnstaged(change: MockChange): void {
    const existing = this.#unstaged.get(change.path)
    this.#unstaged.set(
      change.path,
      existing === undefined
        ? change
        : {
            ...change,
            status:
              existing.status === "deleted" ? existing.status : change.status,
            diff: joinDiffs(change.diff, existing.diff),
          }
    )
  }
}
