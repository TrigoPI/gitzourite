import { fileDiffDto, fileDiffFromDto, type FileDiff } from "@/modules/history"
import type { RepositoryPath } from "@/modules/repositories"
import { fail, succeed, type Result } from "@/shared/domain"
import {
  gatewayErrorOf,
  invokeCommand,
  type CommandFailure,
} from "@/shared/infrastructure/tauri-invoke"

import type { WorkingCopy } from "../../application/ports/working-copy"
import type { DiscardFailure } from "../../domain/discard"
import type {
  FileChange,
  WorkingCopyStatus,
  WorkingDiffRequest,
} from "../../domain/working-copy-status"
import { askRust } from "./answer"
import { nothingDto, workingCopyStatusDto } from "./dto"

const nothing = (): void => undefined

/** The file a staging command names, as Rust's `StagingTarget`. */
function target({ path, oldPath }: FileChange) {
  return { path, oldPath }
}

/** Reads and stages the working copy through src-tauri/src/commands.rs. */
export class TauriWorkingCopy implements WorkingCopy {
  status(repository: RepositoryPath): Promise<WorkingCopyStatus> {
    return askRust(
      "working_copy_status",
      { path: repository },
      workingCopyStatusDto,
      (dto) => dto
    )
  }

  stage(repository: RepositoryPath, change: FileChange): Promise<void> {
    return askRust(
      "stage_file",
      { path: repository, file: target(change) },
      nothingDto,
      nothing
    )
  }

  unstage(repository: RepositoryPath, change: FileChange): Promise<void> {
    return askRust(
      "unstage_file",
      { path: repository, file: target(change) },
      nothingDto,
      nothing
    )
  }

  stageAll(repository: RepositoryPath): Promise<void> {
    return askRust("stage_all", { path: repository }, nothingDto, nothing)
  }

  unstageAll(repository: RepositoryPath): Promise<void> {
    return askRust("unstage_all", { path: repository }, nothingDto, nothing)
  }

  discard(repository: RepositoryPath, { path }: FileChange): Promise<void> {
    return askRust(
      "discard_file_changes",
      { path: repository, file: path },
      nothingDto,
      nothing
    )
  }

  async discardAll(
    repository: RepositoryPath
  ): Promise<Result<void, DiscardFailure>> {
    const outcome = await invokeCommand(
      "discard_all_changes",
      { path: repository },
      nothingDto
    )
    return outcome.ok
      ? succeed(undefined)
      : fail(discardFailureOf(outcome.error))
  }

  diff(
    repository: RepositoryPath,
    { path, oldPath, side }: WorkingDiffRequest
  ): Promise<FileDiff> {
    return askRust(
      "working_file_diff",
      { path: repository, file: { path, oldPath, side } },
      fileDiffDto,
      fileDiffFromDto
    )
  }
}

/** The refusals a discard expects; any other failure is a GatewayError. */
function discardFailureOf(failure: CommandFailure): DiscardFailure {
  switch (failure.kind) {
    case "operation-in-progress":
    case "unmerged-files":
      return { kind: failure.kind }
    default:
      throw gatewayErrorOf(failure)
  }
}
