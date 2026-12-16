import { useTranslation } from "react-i18next"

import type { MenuBarCommand, MenuBarSubmenu } from "@/shared/application"

import {
  canMoveActiveTab,
  EMPTY_WORKSPACE,
  type TabDirection,
} from "../../domain/workspace"
import { useStartClone } from "./use-start-clone"
import {
  useCloseRepository,
  useMoveActiveTab,
  useOpenRepository,
  useWorkspace,
} from "./use-workspace"

interface RepositoriesMenuBar {
  readonly open: MenuBarCommand
  readonly clone: MenuBarCommand
  readonly recents: MenuBarSubmenu
  /** Greyed at the end the tab shown would move past, or with no tab. */
  readonly moveTabLeft: MenuBarCommand
  readonly moveTabRight: MenuBarCommand
  /** Null while no tab is open: there is nothing to close but the window. */
  readonly closeTab: MenuBarCommand | null
}

const MOVE_TAB_LABELS = {
  left: "actions.moveTabLeft",
  right: "actions.moveTabRight",
} as const satisfies Record<TabDirection, string>

// Cmd+Option+Shift and an arrow: Cmd+Option and an arrow switch tabs in
// browsers, and Cmd+Shift and an arrow select text in a field.
const MOVE_TAB_KEYS = {
  left: "Left",
  right: "Right",
} as const satisfies Record<TabDirection, string>

/** The menu bar's repository entries, as the toolbar's selector offers them. */
export function useRepositoriesMenuBar(): RepositoriesMenuBar {
  const { t } = useTranslation("repositories")
  const workspace = useWorkspace()
  const open = useOpenRepository()
  const close = useCloseRepository()
  const moveActiveTab = useMoveActiveTab()
  const startClone = useStartClone()

  // An open already running owns the picker: a second one would stack.
  const openIfIdle: typeof open.mutate = (...args) => {
    if (!open.isPending) {
      open.mutate(...args)
    }
  }
  const recents = workspace.data?.recents ?? []
  const activePath = workspace.data?.activePath ?? null
  const moveTab = (direction: TabDirection): MenuBarCommand => ({
    kind: "command",
    id: `repositories:move-tab-${direction}`,
    label: t(MOVE_TAB_LABELS[direction]),
    enabled: canMoveActiveTab(workspace.data ?? EMPTY_WORKSPACE, direction),
    shortcut: { letter: MOVE_TAB_KEYS[direction], shift: true, alt: true },
    run: () => {
      moveActiveTab(direction)
    },
  })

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
    moveTabLeft: moveTab("left"),
    moveTabRight: moveTab("right"),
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
