import { describe, expect, it } from "vitest"

import type { RepositoryPath } from "@/modules/repositories"

import {
  diffRequestOf,
  type FileChange,
  type WorkingCopyStatus,
} from "../../domain/working-copy-status"
import type { WorkingCopy } from "./working-copy"

export interface WorkingCopyFixture {
  readonly workingCopy: WorkingCopy
  readonly repository: RepositoryPath
  /** An unstaged modification of a file with nothing staged. */
  readonly modified: FileChange
  /** A file git does not track. */
  readonly untracked: FileChange
  /** A new file staged, with nothing unstaged. */
  readonly added: FileChange
  /** A staged rename, with nothing unstaged. */
  readonly renamed: FileChange
  /** An unmerged file's path. */
  readonly conflicted: string
  /** Ends the operation in progress and its conflicts, as an abort does. */
  readonly endConflicts: () => void
}

function paths(changes: readonly FileChange[]): readonly string[] {
  return changes.map(({ path }) => path)
}

function find(
  changes: readonly FileChange[],
  path: string
): FileChange | undefined {
  return changes.find((change) => change.path === path)
}

/** What every WorkingCopy must do, whatever runs git behind it. */
export function describeWorkingCopyContract(
  createFixture: () => WorkingCopyFixture
): void {
  describe("WorkingCopy contract", () => {
    it("lists what is staged, unstaged, untracked and unmerged", async () => {
      const fixture = createFixture()

      const status: WorkingCopyStatus = await fixture.workingCopy.status(
        fixture.repository
      )

      expect(status.unstaged).toEqual(
        expect.arrayContaining([fixture.modified, fixture.untracked])
      )
      expect(status.staged).toEqual(
        expect.arrayContaining([fixture.added, fixture.renamed])
      )
      expect(status.conflicted.map(({ path }) => path)).toContain(
        fixture.conflicted
      )
    })

    it("stages an unstaged change", async () => {
      const { workingCopy, repository, modified } = createFixture()

      await workingCopy.stage(repository, modified)

      const status = await workingCopy.status(repository)
      expect(find(status.staged, modified.path)?.status).toBe("modified")
      expect(paths(status.unstaged)).not.toContain(modified.path)
    })

    it("stages an untracked file as a new one", async () => {
      const { workingCopy, repository, untracked } = createFixture()

      await workingCopy.stage(repository, untracked)

      const status = await workingCopy.status(repository)
      expect(find(status.staged, untracked.path)?.status).toBe("added")
    })

    it("unstages a new file back to untracked", async () => {
      const { workingCopy, repository, added } = createFixture()

      await workingCopy.unstage(repository, added)

      const status = await workingCopy.status(repository)
      expect(paths(status.staged)).not.toContain(added.path)
      expect(find(status.unstaged, added.path)?.status).toBe("untracked")
    })

    it("unstages a rename back to both of its paths", async () => {
      const { workingCopy, repository, renamed } = createFixture()

      await workingCopy.unstage(repository, renamed)

      const status = await workingCopy.status(repository)
      expect(paths(status.staged)).not.toContain(renamed.path)
      expect(find(status.unstaged, renamed.oldPath ?? "")?.status).toBe(
        "deleted"
      )
      expect(find(status.unstaged, renamed.path)?.status).toBe("untracked")
    })

    it("stages everything but the unmerged files", async () => {
      const { workingCopy, repository, conflicted } = createFixture()

      await workingCopy.stageAll(repository)

      const status = await workingCopy.status(repository)
      expect(status.unstaged).toEqual([])
      expect(paths(status.staged)).not.toContain(conflicted)
      expect(status.conflicted.map(({ path }) => path)).toContain(conflicted)
    })

    it("unstages everything", async () => {
      const { workingCopy, repository } = createFixture()

      await workingCopy.unstageAll(repository)

      expect((await workingCopy.status(repository)).staged).toEqual([])
    })

    it("refuses to stage an unmerged file", async () => {
      const { workingCopy, repository, conflicted } = createFixture()

      await expect(
        workingCopy.stage(repository, {
          status: "modified",
          path: conflicted,
          oldPath: null,
        })
      ).rejects.toMatchObject({ name: "GatewayError", kind: "conflict" })
    })

    it("discards one unstaged change, and no other", async () => {
      const { workingCopy, repository, modified, untracked } = createFixture()

      await workingCopy.discard(repository, modified)

      const status = await workingCopy.status(repository)
      expect(paths(status.unstaged)).not.toContain(modified.path)
      expect(paths(status.unstaged)).toContain(untracked.path)
    })

    it("discards an untracked file, and nothing staged", async () => {
      const { workingCopy, repository, untracked, added } = createFixture()

      await workingCopy.discard(repository, untracked)

      const status = await workingCopy.status(repository)
      expect(paths(status.unstaged)).not.toContain(untracked.path)
      expect(paths(status.staged)).toContain(added.path)
    })

    it("refuses to discard an unmerged file", async () => {
      const { workingCopy, repository, conflicted } = createFixture()

      await expect(
        workingCopy.discard(repository, {
          status: "modified",
          path: conflicted,
          oldPath: null,
        })
      ).rejects.toMatchObject({ name: "GatewayError", kind: "conflict" })
    })

    it("refuses to discard while files are unmerged", async () => {
      const { workingCopy, repository, modified } = createFixture()

      const outcome = await workingCopy.discardAll(repository)

      expect(outcome.ok).toBe(false)
      if (!outcome.ok) {
        expect(["operation-in-progress", "unmerged-files"]).toContain(
          outcome.error.kind
        )
      }
      expect(paths((await workingCopy.status(repository)).unstaged)).toContain(
        modified.path
      )
    })

    it("discards every change, untracked files included", async () => {
      const { workingCopy, repository, endConflicts } = createFixture()
      endConflicts()

      const outcome = await workingCopy.discardAll(repository)

      expect(outcome.ok).toBe(true)
      expect(await workingCopy.status(repository)).toEqual({
        staged: [],
        unstaged: [],
        conflicted: [],
      })
    })

    it("diffs a change on the side it is listed", async () => {
      const { workingCopy, repository, modified, untracked } = createFixture()

      const changed = await workingCopy.diff(
        repository,
        diffRequestOf(modified, "unstaged")
      )
      const added = await workingCopy.diff(
        repository,
        diffRequestOf(untracked, "unstaged")
      )

      expect(changed.kind).toBe("text")
      if (added.kind !== "text") throw new Error("expected a text diff")
      expect(
        added.hunks
          .flatMap(({ lines }) => lines)
          .every(({ kind }) => kind === "addition")
      ).toBe(true)
    })
  })
}
