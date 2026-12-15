import { useMutation } from "@tanstack/react-query"
import { useRef, useState, type ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"

import { useContainer } from "@/composition/container-context"
import { useSelectCommit } from "@/modules/history"
import {
  shortSha,
  useActiveRepository,
  type RepositoryPath,
} from "@/modules/repositories"
import { assertNever } from "@/shared/domain"
import { useReloadRepository } from "@/shared/ui/hooks/use-reload-repository"

import type { CommitFailure, CommitRequest } from "../../domain/commit"
import { EMPTY_DRAFT, type CommitDraft } from "../../domain/commit-draft"
import type { FileChange } from "../../domain/working-copy-status"
import { CommitActionsContext } from "../hooks/use-commit-actions"
import { useInvalidateWorkingCopy } from "../hooks/use-working-copy"
import {
  StagingActionsContext,
  type StagingOperation,
} from "../hooks/use-staging-actions"
import { DiscardAllDialog } from "./discard-all-dialog"
import { DiscardFileDialog } from "./discard-file-dialog"
import { toastFailure, toastGatewayError } from "./outcome-toasts"
import { RepositoryWatchers } from "./repository-watchers"

/**
 * What changes one file, or moves changes in or out of the index; a
 * discard of everything runs apart.
 */
type IndexOperation = Exclude<
  StagingOperation,
  { readonly kind: "discard-all" }
>

interface StagingRequest {
  readonly repository: RepositoryPath
  readonly operation: IndexOperation
  /** The change a one-file operation moves. */
  readonly change: FileChange | null
}

interface CommitOrder {
  readonly repository: RepositoryPath
  readonly request: CommitRequest
  readonly cleanAfter: boolean
}

/**
 * The working copy's operations on the repository shown, for the staging
 * panel and the palette alike, and the commit form's drafts. Staging only
 * changes the working copy, so only it is read again; a commit reads the
 * whole repository again, in every module, as a change made outside the
 * app does once the watcher reports it.
 */
export function WorkingCopyProvider({
  children,
}: {
  readonly children: ReactNode
}) {
  const { t } = useTranslation("workingCopy")
  const { workingCopy } = useContainer()
  const repository = useActiveRepository()
  const invalidate = useInvalidateWorkingCopy()
  const reload = useReloadRepository()
  const selectCommit = useSelectCommit()
  const [drafts, setDrafts] = useState<
    ReadonlyMap<RepositoryPath, CommitDraft>
  >(new Map())
  const [discardAsked, setDiscardAsked] = useState(false)
  const [fileDiscardAsked, setFileDiscardAsked] = useState<FileChange | null>(
    null
  )
  const summaryField = useRef<HTMLInputElement>(null)
  const focusRequested = useRef(false)

  const setDraft = (path: RepositoryPath, draft: CommitDraft) => {
    setDrafts((current) => new Map(current).set(path, draft))
  }

  const staging = useMutation({
    mutationFn: ({ repository: path, operation, change }: StagingRequest) => {
      const port = workingCopy.workingCopy
      switch (operation.kind) {
        case "stage":
          return change === null ? Promise.resolve() : port.stage(path, change)
        case "unstage":
          return change === null
            ? Promise.resolve()
            : port.unstage(path, change)
        case "stage-all":
          return port.stageAll(path)
        case "unstage-all":
          return port.unstageAll(path)
        case "discard":
          return change === null
            ? Promise.resolve()
            : port.discard(path, change)
        default:
          return assertNever(operation)
      }
    },
    onSuccess: (_outcome, { operation }) => {
      // Moving a change across says so in the lists; a discarded one only
      // vanishes, which is worth confirming.
      if (operation.kind === "discard") {
        toast.success(t("discardFile.done", { path: operation.path }))
      }
    },
    onError: toastGatewayError,
    // Read again either way: a failure may have staged part of it.
    onSettled: (_outcome, _error, { repository: path, operation }) => {
      if (operation.kind === "discard") {
        setFileDiscardAsked(null)
      }
      return invalidate(path)
    },
  })

  const discard = useMutation({
    mutationFn: (path: RepositoryPath) =>
      workingCopy.workingCopy.discardAll(path),
    onSuccess: (outcome) => {
      if (outcome.ok) {
        toast.success(t("discard.done"))
      } else {
        toastFailure(t(`discard.failed.${outcome.error.kind}`), null)
      }
    },
    onError: toastGatewayError,
    // Read again either way: a failure may have reset part of it.
    onSettled: (_outcome, _error, path) => {
      setDiscardAsked(false)
      return invalidate(path)
    },
  })

  const showCommitFailure = (failure: CommitFailure) => {
    switch (failure.kind) {
      case "nothing-to-commit":
      case "nothing-to-amend":
      case "unmerged-files":
        toastFailure(t(`commit.failed.${failure.kind}`), null)
        return
      case "hook-failed":
      case "identity-unknown":
        toastFailure(t(`commit.failed.${failure.kind}`), failure.details)
        return
      default:
        assertNever(failure)
    }
  }

  const commit = useMutation({
    mutationFn: async ({ repository: path, request }: CommitOrder) =>
      workingCopy.committer.commit(path, request),
    onSuccess: async (outcome, { repository: path, request, cleanAfter }) => {
      if (!outcome.ok) {
        showCommitFailure(outcome.error)
        return
      }
      const sha = shortSha(outcome.value.sha)
      setDraft(path, EMPTY_DRAFT)
      toast.success(
        request.amend ? t("commit.amended", { sha }) : t("commit.done", { sha })
      )
      await reload()
      if (cleanAfter) {
        selectCommit(path, outcome.value.sha)
      }
    },
    onError: toastGatewayError,
  })

  // One at a time, on the repository shown.
  const busy = staging.isPending || discard.isPending
  const run = (operation: IndexOperation, change: FileChange | null) => {
    if (repository !== null && !busy) {
      staging.mutate({ repository: repository.path, operation, change })
    }
  }
  const running: StagingOperation | null = staging.isPending
    ? staging.variables.operation
    : discard.isPending
      ? { kind: "discard-all" }
      : null

  return (
    <StagingActionsContext
      value={{
        stage: (change) => {
          run({ kind: "stage", path: change.path }, change)
        },
        unstage: (change) => {
          run({ kind: "unstage", path: change.path }, change)
        },
        stageAll: () => {
          run({ kind: "stage-all" }, null)
        },
        unstageAll: () => {
          run({ kind: "unstage-all" }, null)
        },
        requestDiscard: (change) => {
          if (repository !== null && !busy) {
            setFileDiscardAsked(change)
          }
        },
        requestDiscardAll: () => {
          if (repository !== null && !busy) {
            setDiscardAsked(true)
          }
        },
        running,
      }}
    >
      <CommitActionsContext
        value={{
          draftOf: (path) => drafts.get(path) ?? EMPTY_DRAFT,
          setDraft,
          commit: (path, request, cleanAfter) => {
            if (!commit.isPending) {
              commit.mutate({ repository: path, request, cleanAfter })
            }
          },
          committing: commit.isPending,
          summaryField,
          focusSummary: () => {
            focusRequested.current = true
            // The palette gives focus back as it closes; the field takes it
            // once the dialog is gone, or when the form mounts.
            requestAnimationFrame(() => {
              if (summaryField.current !== null) {
                focusRequested.current = false
                summaryField.current.focus()
              }
            })
          },
          takeFocusRequest: () => {
            const requested = focusRequested.current
            focusRequested.current = false
            return requested
          },
        }}
      >
        {children}
        <RepositoryWatchers />
        <DiscardFileDialog
          change={fileDiscardAsked}
          discarding={
            staging.isPending && staging.variables.operation.kind === "discard"
          }
          onClose={() => {
            setFileDiscardAsked(null)
          }}
          onConfirm={(change) => {
            run({ kind: "discard", path: change.path }, change)
          }}
        />
        <DiscardAllDialog
          repository={repository?.path ?? null}
          open={discardAsked}
          discarding={discard.isPending}
          onClose={() => {
            setDiscardAsked(false)
          }}
          onConfirm={() => {
            if (repository !== null && !discard.isPending) {
              discard.mutate(repository.path)
            }
          }}
        />
      </CommitActionsContext>
    </StagingActionsContext>
  )
}
