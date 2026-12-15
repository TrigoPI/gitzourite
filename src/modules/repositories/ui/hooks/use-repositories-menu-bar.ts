import { useTranslation } from "react-i18next"

import type { MenuBarCommand, MenuBarSubmenu } from "@/shared/application"

import { useStartClone } from "./use-start-clone"
import {
  useCloseRepository,
  useOpenRepository,
  useWorkspace,
} from "./use-workspace"

interface RepositoriesMenuBar {
  readonly open: MenuBarCommand
  readonly clone: MenuBarCommand
  readonly recents: MenuBarSubmenu
  /** Null while no tab is open: there is nothing to close but the window. */
  readonly closeTab: MenuBarCommand | null
}

/** The menu bar's repository entries, as the toolbar's selector offers them. */
export function useRepositoriesMenuBar(): RepositoriesMenuBar {
  const { t } = useTranslation("repositories")
  const workspace = useWorkspace()
  const open = useOpenRepository()
  const close = useCloseRepository()
  const startClone = useStartClone()

  // An open already running owns the picker: a second one would stack.
  const openIfIdle: typeof open.mutate = (...args) => {
    if (!open.isPending) {
      open.mutate(...args)
    }
  }
  const recents = workspace.data?.recents ?? []
  const activePath = workspace.data?.activePath ?? null

  return {
    open: {
      kind: "command",
      id: "repositories:open",
      label: t("actions.openEllipsis"),
      enabled: true,
      shortcut: { letter: "O", shift: false },
      run: () => {
        openIfIdle({ kind: "pick" })
      },
    },
    clone: {
      kind: "command",
      id: "repositories:clone",
      label: t("actions.cloneEllipsis"),
      enabled: true,
      shortcut: { letter: "O", shift: true },
      run: startClone,
    },
    recents: {
      kind: "submenu",
      id: "repositories:recents",
      label: t("menuBar.recents"),
      enabled: recents.length > 0,
      sections: [
        recents.map((recent) => ({
          kind: "command",
          id: `repositories:recent:${recent.path}`,
          label: recent.name,
          enabled: true,
          run: () => {
            openIfIdle({ kind: "recent", recent })
          },
        })),
      ],
    },
    closeTab:
      activePath === null
        ? null
        : {
            kind: "command",
            id: "repositories:close-tab",
            label: t("actions.closeTab"),
            enabled: true,
            shortcut: { letter: "W", shift: false },
            run: () => {
              close(activePath)
            },
          },
  }
}
