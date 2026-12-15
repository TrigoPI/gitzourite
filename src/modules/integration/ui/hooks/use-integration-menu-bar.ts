import { useTranslation } from "react-i18next"

import { useActiveRepository } from "@/modules/repositories"
import type { MenuBarCommand, MenuBarSubmenu } from "@/shared/application"

import { canAbort, continueBlocker } from "../../domain/operation"
import { PULL_MODES } from "../../domain/pull"
import { operationName } from "../components/operation-text"
import { pullCommandLabel } from "../components/pull-text"
import { useIntegrationActions } from "./use-integration-actions"
import { useOperationStatus } from "./use-integration"
import { usePullCurrent } from "./use-pull-current"

interface IntegrationMenuBar {
  readonly pull: MenuBarCommand
  /** Each pulls, and becomes the mode of Pull, as in the toolbar. */
  readonly pullModes: MenuBarSubmenu
  readonly merge: MenuBarCommand
  readonly continueOperation: MenuBarCommand
  readonly abortOperation: MenuBarCommand
  readonly showConflicts: MenuBarCommand
}

/**
 * The menu bar's integration entries: pulling, merging, and what ends the
 * operation stopped in progress, named when there is one.
 */
export function useIntegrationMenuBar(): IntegrationMenuBar {
  const { t } = useTranslation(["integration", "common"])
  const repository = useActiveRepository()
  const actions = useIntegrationActions()
  const pullable = usePullCurrent().kind === "ready"
  const status = useOperationStatus(repository?.path ?? null).data
  const stopped = status?.kind === "in-progress" ? status : null
  const operation = stopped?.operation ?? null
  const name = operation === null ? null : operationName(operation)

  return {
    pull: {
      kind: "command",
      id: "integration:pull",
      label: t("toolbar.pull", { ns: "common" }),
      enabled: pullable,
      shortcut: { letter: "P", shift: true },
      run: () => {
        actions.pull(actions.pullMode)
      },
    },
    pullModes: {
      kind: "submenu",
      id: "integration:pull-modes",
      label: t("pull.toolbar.modes"),
      enabled: pullable,
      sections: [
        PULL_MODES.map((mode) => ({
          kind: "command",
          id: `integration:pull:${mode}`,
          label: pullCommandLabel(mode, t),
          enabled: pullable,
          checked: mode === actions.pullMode,
          run: () => {
            actions.pull(mode)
          },
        })),
      ],
    },
    merge: {
      kind: "command",
      id: "integration:merge",
      label: t("palette.merge"),
      enabled: repository !== null && repository.head.kind !== "unborn",
      shortcut: { letter: "M", shift: true },
      run: () => {
        actions.startMerge(null)
      },
    },
    continueOperation: {
      kind: "command",
      id: "integration:continue",
      label:
        name === null
          ? t("menuBar.continue")
          : t("palette.continue", { operation: name }),
      enabled: stopped !== null && continueBlocker(stopped) === null,
      run: () => {
        if (operation !== null && actions.resolving === null) {
          actions.continueOperation(operation)
        }
      },
    },
    abortOperation: {
      kind: "command",
      id: "integration:abort",
      label:
        name === null
          ? t("menuBar.abort")
          : t("palette.abort", { operation: name }),
      enabled: stopped !== null && canAbort(stopped),
      run: () => {
        if (operation !== null && actions.resolving === null) {
          actions.startAbort(operation)
        }
      },
    },
    showConflicts: {
      kind: "command",
      id: "integration:show-conflicts",
      label: t("palette.showConflicts"),
      enabled:
        stopped !== null ||
        (status !== undefined && status.conflicts.length > 0),
      run: actions.showConflicts,
    },
  }
}
