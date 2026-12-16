import type { TFunction } from "i18next"
import { useRef, useState, type ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"

import { assertNever } from "@/shared/domain"

import type { MergedPullRequest, MergeMethod } from "../../domain/merge"
import {
  AccountActionsContext,
  type AccountActions,
} from "../hooks/use-account-actions"
import {
  ListExpansionContext,
  ListSectionContext,
  type ListExpansion,
} from "../hooks/use-list-focus"
import {
  MergeActionsContext,
  type MergeActions,
  type MergeStart,
} from "../hooks/use-merge-actions"
import {
  useMergePullRequest,
  useReloadPullRequest,
  type MergeOrder,
} from "../hooks/use-merge-pull-request"
import { ConnectGitHubDialog } from "./connect-github-dialog"
import { ForgetTokenDialog } from "./forget-token-dialog"
import { MergePullRequestDialog } from "./merge-pull-request-dialog"

type Translate = TFunction<"pullRequests">

/** One of the account's dialogs: whether it shows, and who opened it. */
interface AccountDialog {
  readonly open: boolean
  readonly opener: HTMLElement | null
}

const CLOSED: AccountDialog = { open: false, opener: null }

/**
 * What the sidebar section, the detail panel and the palette entries
 * share: the section, the one merge dialog of the window, and the GitHub
 * account's dialogs.
 */
export function PullRequestsProvider({
  children,
}: {
  readonly children: ReactNode
}) {
  const { t } = useTranslation("pullRequests")
  const section = useRef<HTMLElement>(null)
  // Here rather than in the section, so the palette can open it.
  const [listExpanded, setListExpanded] = useState(true)
  const listExpansion: ListExpansion = {
    expanded: listExpanded,
    setExpanded: setListExpanded,
  }
  const merge = useMergePullRequest()
  const reload = useReloadPullRequest()
  const [dialog, setDialog] = useState<{
    readonly open: boolean
    /** Kept once closed, so the text stays while the dialog animates out. */
    readonly start: MergeStart | null
    readonly opener: HTMLElement | null
  }>({ open: false, start: null, opener: null })
  const close = () => {
    setDialog((current) => ({ ...current, open: false }))
  }
  const [connecting, setConnecting] = useState(CLOSED)
  const [forgetting, setForgetting] = useState(CLOSED)
  const account: AccountActions = {
    connect: (opener) => {
      setConnecting({ open: true, opener })
    },
    forget: (opener) => {
      setForgetting({ open: true, opener })
    },
  }

  const actions: MergeActions = {
    startMerge: (start, opener) => {
      if (merge.isPending) {
        return
      }
      // A refusal or a failure belongs to the opening it happened in.
      merge.reset()
      setDialog({ open: true, start, opener })
    },
    merging: merge.isPending,
  }

  const outcome = merge.data
  return (
    <ListSectionContext value={section}>
      <ListExpansionContext value={listExpansion}>
        <AccountActionsContext value={account}>
          <MergeActionsContext value={actions}>
            {children}
            <MergePullRequestDialog
              open={dialog.open}
              start={dialog.start}
              opener={dialog.opener}
              running={merge.isPending}
              refusal={
                outcome !== undefined && !outcome.ok ? outcome.error : null
              }
              failure={merge.error}
              onClose={close}
              onMerge={(request) => {
                const { start } = dialog
                // One merge at a time: a second would be refused as merged.
                if (start === null || merge.isPending) {
                  return
                }
                merge.mutate(
                  { target: start.target, request },
                  {
                    onSuccess: (result, order) => {
                      if (result.ok) {
                        close()
                        showMerged(result.value, order, t)
                      }
                    },
                  }
                )
              }}
              onReload={() => {
                if (dialog.start !== null) {
                  void reload(dialog.start.target)
                }
                close()
              }}
            />
            <ConnectGitHubDialog
              open={connecting.open}
              opener={connecting.opener}
              fallback={section}
              onClose={() => {
                setConnecting((current) => ({ ...current, open: false }))
              }}
            />
            <ForgetTokenDialog
              open={forgetting.open}
              opener={forgetting.opener}
              fallback={section}
              onClose={() => {
                setForgetting((current) => ({ ...current, open: false }))
              }}
            />
          </MergeActionsContext>
        </AccountActionsContext>
      </ListExpansionContext>
    </ListSectionContext>
  )
}

/** Says in toasts that it is merged, and if its branch outlived it. */
function showMerged(
  merged: MergedPullRequest,
  { target: { number }, request }: MergeOrder,
  t: Translate
): void {
  // The local repository sees the merge only once a fetch brings it.
  toast.success(mergedText(request.method, number, t), {
    description: t("mergeDialog.outcome.fetch"),
  })
  if (
    request.deleteSourceBranch !== null &&
    merged.sourceBranch === "not-deleted"
  ) {
    toast.warning(
      t("mergeDialog.outcome.branchKept", {
        branch: request.deleteSourceBranch,
      })
    )
  }
}

function mergedText(method: MergeMethod, number: number, t: Translate): string {
  switch (method) {
    case "merge":
      return t("mergeDialog.outcome.merged", { number })
    case "squash":
      return t("mergeDialog.outcome.squashed", { number })
    case "rebase":
      return t("mergeDialog.outcome.rebased", { number })
    default:
      return assertNever(method)
  }
}
