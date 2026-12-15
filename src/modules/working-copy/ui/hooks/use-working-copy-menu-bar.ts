import { useTranslation } from "react-i18next"

import { useSelectPinnedRow } from "@/modules/history"
import { useActiveRepository } from "@/modules/repositories"
import type { MenuBarCommand } from "@/shared/application"

import { isClean } from "../../domain/working-copy-status"
import { useCommitActions } from "./use-commit-actions"
import { useStagingActions } from "./use-staging-actions"
import { WIP_ROW } from "./use-wip-row"
import { useWorkingCopyStatus } from "./use-working-copy"

interface WorkingCopyMenuBar {
  readonly show: MenuBarCommand
  readonly commit: MenuBarCommand
  readonly stageAll: MenuBarCommand
  readonly unstageAll: MenuBarCommand
  readonly discardAll: MenuBarCommand
}

/** The menu bar's working-copy entries, as the palette offers them. */
export function useWorkingCopyMenuBar(): WorkingCopyMenuBar {
  const { t } = useTranslation("workingCopy")
  const repository = useActiveRepository()
  const status = useWorkingCopyStatus(repository?.path ?? null).data
  const staging = useStagingActions()
  const committing = useCommitActions()
  const selectPinned = useSelectPinnedRow()
  const showWip = () => {
    if (repository !== null) {
      selectPinned(repository.path, WIP_ROW)
    }
  }

  return {
    show: {
      kind: "command",
      id: "working-copy:show",
      label: t("palette.show"),
      enabled: repository !== null,
      run: showWip,
    },
    commit: {
      kind: "command",
      id: "working-copy:commit",
      label: t("palette.commit"),
      enabled: repository !== null,
      run: () => {
        showWip()
        committing.focusSummary()
      },
    },
    stageAll: {
      kind: "command",
      id: "working-copy:stage-all",
      label: t("palette.stageAll"),
      enabled: status !== undefined && status.unstaged.length > 0,
      run: staging.stageAll,
    },
    unstageAll: {
      kind: "command",
      id: "working-copy:unstage-all",
      label: t("palette.unstageAll"),
      enabled: status !== undefined && status.staged.length > 0,
      run: staging.unstageAll,
    },
    discardAll: {
      kind: "command",
      id: "working-copy:discard-all",
      label: t("palette.discardAll"),
      enabled: status !== undefined && !isClean(status),
      run: staging.requestDiscardAll,
    },
  }
}
