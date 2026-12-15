import type { FileDiff } from "@/modules/history"
import type { RepositoryPath } from "@/modules/repositories"
import type { Result } from "@/shared/domain"

import type { DiscardFailure } from "../../domain/discard"
import type {
  FileChange,
  WorkingDiffRequest,
  WorkingCopyStatus,
} from "../../domain/working-copy-status"

/**
 * Reads a repository's working copy and moves its changes in and out of
 * the index. Every method rejects with a GatewayError when git fails; an
 * unmerged file is never staged here (`conflict`).
 */
export interface WorkingCopy {
  status(repository: RepositoryPath): Promise<WorkingCopyStatus>
  /** Stages an unstaged change, a deletion or an untracked file included. */
  stage(repository: RepositoryPath, change: FileChange): Promise<void>
  /** Unstages a staged change; a rename puts both of its paths back. */
  unstage(repository: RepositoryPath, change: FileChange): Promise<void>
  /** Stages every change but the unmerged files. */
  stageAll(repository: RepositoryPath): Promise<void>
  unstageAll(repository: RepositoryPath): Promise<void>
  /**
   * Throws away an unstaged change: a tracked file goes back to what the
   * index holds, so what is staged of it stays; an untracked file is
   * deleted.
   */
  discard(repository: RepositoryPath, change: FileChange): Promise<void>
  /**
   * Puts the index and the work tree back to HEAD and deletes the untracked
   * files; ignored files stay. Refused while an operation is in progress or
   * files are unmerged.
   */
  discardAll(repository: RepositoryPath): Promise<Result<void, DiscardFailure>>
  diff(
    repository: RepositoryPath,
    request: WorkingDiffRequest
  ): Promise<FileDiff>
}
