import type { FileDiff } from "@/modules/history"
import type { RepositoryPath } from "@/modules/repositories"
import { GatewayError } from "@/shared/application"
import { fail, succeed, type Result } from "@/shared/domain"
import type { MockClock } from "@/shared/infrastructure/mock/mock-clock"
import type { MockGitWorld } from "@/shared/infrastructure/mock/mock-git-world"
import type { MockWorkTree } from "@/shared/infrastructure/mock/mock-work-tree"

import type { WorkingCopy } from "../../application/ports/working-copy"
import type { DiscardFailure } from "../../domain/discard"
import type {
  FileChange,
  WorkingCopyStatus,
  WorkingDiffRequest,
} from "../../domain/working-copy-status"
import { statusOf } from "./mock-changes"

/** As quick as `git status` on a small repository, then as `git add`. */
const MOCK_LATENCY = { read: 120, write: 150 } as const

const NO_CHANGE: FileDiff = { kind: "text", hunks: [], truncated: false }

/** The fictional repositories' working copies, in the shared world. */
export class MockWorkingCopy implements WorkingCopy {
  readonly #world: MockGitWorld
  readonly #clock: MockClock

  constructor(world: MockGitWorld, clock: MockClock) {
    this.#world = world
    this.#clock = clock
  }

  async status(repository: RepositoryPath): Promise<WorkingCopyStatus> {
    await this.#clock.sleep(MOCK_LATENCY.read)
    return statusOf(this.#workTree(repository))
  }

  async stage(repository: RepositoryPath, change: FileChange): Promise<void> {
    await this.#clock.sleep(MOCK_LATENCY.write)
    const workTree = this.#workTree(repository)
    if (workTree.isConflicted(change.path)) {
      throw new GatewayError("conflict", {
        details: `error: ${change.path}: unmerged`,
      })
    }
    workTree.stage(change.path)
  }

  async unstage(repository: RepositoryPath, change: FileChange): Promise<void> {
    await this.#clock.sleep(MOCK_LATENCY.write)
    this.#workTree(repository).unstage(change.path)
  }

  async stageAll(repository: RepositoryPath): Promise<void> {
    await this.#clock.sleep(MOCK_LATENCY.write)
    this.#workTree(repository).stageAll()
  }

  async unstageAll(repository: RepositoryPath): Promise<void> {
    await this.#clock.sleep(MOCK_LATENCY.write)
    this.#workTree(repository).unstageAll()
  }

  async discard(repository: RepositoryPath, change: FileChange): Promise<void> {
    await this.#clock.sleep(MOCK_LATENCY.write)
    const workTree = this.#workTree(repository)
    if (workTree.isConflicted(change.path)) {
      throw new GatewayError("conflict", {
        details: `${change.path} is unmerged`,
      })
    }
    workTree.discardUnstaged(change.path)
  }

  async discardAll(
    repository: RepositoryPath
  ): Promise<Result<void, DiscardFailure>> {
    await this.#clock.sleep(MOCK_LATENCY.write)
    const fictional = this.#world.repository(repository)
    if (fictional.operation !== null) {
      return fail({ kind: "operation-in-progress" })
    }
    if (fictional.workTree.conflicted.length > 0) {
      return fail({ kind: "unmerged-files" })
    }
    fictional.workTree.discardAll()
    return succeed(undefined)
  }

  /** A path with no change on that side has an empty diff, as with git. */
  async diff(
    repository: RepositoryPath,
    { path, side }: WorkingDiffRequest
  ): Promise<FileDiff> {
    await this.#clock.sleep(MOCK_LATENCY.read)
    const area = side === "staged" ? "staged" : "unstaged"
    return this.#workTree(repository).change(area, path)?.diff ?? NO_CHANGE
  }

  #workTree(repository: RepositoryPath): MockWorkTree {
    return this.#world.repository(repository).workTree
  }
}
