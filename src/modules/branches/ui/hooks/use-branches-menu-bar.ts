import { useTranslation } from "react-i18next"

import { useActiveRepository } from "@/modules/repositories"
import type { MenuBarCommand, MenuBarSubmenu } from "@/shared/application"

import { headBranch } from "../../domain/branch"
import { headStart } from "../components/head-start"
import { useBranchActions } from "./use-branch-actions"
import { useBranchList } from "./use-branches"

interface BranchesMenuBar {
  readonly fetch: MenuBarCommand
  readonly push: MenuBarCommand
  readonly create: MenuBarCommand
  /** The local branches, the one checked out marked. */
  readonly checkout: MenuBarSubmenu
  readonly rename: MenuBarCommand
  readonly setUpstream: MenuBarCommand
}

/**
 * The menu bar's branch entries, on the branch checked out. An operation
 * running greys none of them: it ignores a second request by itself, and
 * the automatic fetch would redraw the bar every minute.
 */
export function useBranchesMenuBar(): BranchesMenuBar {
  const { t } = useTranslation(["branches", "common"])
  const repository = useActiveRepository()
  const actions = useBranchActions()
  const list = useBranchList(repository?.path ?? null).data
  const current = list === undefined ? null : headBranch(list)
  const start = repository === null ? null : headStart(repository.head, t)
  const local = list?.local ?? []

  return {
    fetch: {
      kind: "command",
      id: "branches:fetch",
      label: t("toolbar.fetch", { ns: "common" }),
      enabled: repository !== null,
      shortcut: { letter: "T", shift: true },
      run: actions.fetch,
    },
    push: {
      kind: "command",
      id: "branches:push",
      label: t("toolbar.push", { ns: "common" }),
      enabled: current !== null,
      shortcut: { letter: "P", shift: false },
      run: () => {
        if (current !== null) {
          actions.push(current.name)
        }
      },
    },
    create: {
      kind: "command",
      id: "branches:create",
      label: t("palette.create"),
      enabled: start !== null,
      shortcut: { letter: "N", shift: true },
      run: () => {
        if (start !== null) {
          actions.startCreate(start)
        }
      },
    },
    checkout: {
      kind: "submenu",
      id: "branches:checkout",
      label: t("menu.checkout"),
      enabled: local.length > 0,
      sections: [
        local.map(({ name, isHead }) => ({
          kind: "command",
          id: `branches:checkout:${name}`,
          label: name,
          enabled: !isHead,
          checked: isHead,
          run: () => {
            actions.checkout({ kind: "local", name })
          },
        })),
      ],
    },
    rename: {
      kind: "command",
      id: "branches:rename",
      label: t("menuBar.rename"),
      enabled: current !== null,
      run: () => {
        if (current !== null) {
          actions.startRename(current.name)
        }
      },
    },
    setUpstream: {
      kind: "command",
      id: "branches:set-upstream",
      label: t("menuBar.setUpstream"),
      enabled: current !== null,
      run: () => {
        if (current !== null) {
          actions.startSetUpstream(current.name)
        }
      },
    },
  }
}
