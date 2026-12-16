import {
  ArrowLeftToLineIcon,
  ArrowRightToLineIcon,
  FolderDownIcon,
  FolderOpenIcon,
  HistoryIcon,
  XIcon,
  type LucideIcon,
} from "lucide-react"
import { useTranslation } from "react-i18next"

import type { PaletteCommand, PaletteSection } from "@/shared/ui/module"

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

interface TabMove {
  readonly direction: TabDirection
  readonly label: "actions.moveTabLeft" | "actions.moveTabRight"
  readonly icon: LucideIcon
}

const TAB_MOVES: readonly TabMove[] = [
  {
    direction: "left",
    label: "actions.moveTabLeft",
    icon: ArrowLeftToLineIcon,
  },
  {
    direction: "right",
    label: "actions.moveTabRight",
    icon: ArrowRightToLineIcon,
  },
]

/**
 * The palette's repository entries: open one, clone one, open each recent,
 * move the tab shown either way it can go, and close it. Cmd+O and Cmd+W
 * run the first and the last.
 */
export function useRepositoryPalette(): PaletteSection {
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

  const openCommand: PaletteCommand = {
    id: "repositories:open",
    label: t("actions.open"),
    icon: FolderOpenIcon,
    shortcut: "o",
    run: () => {
      openIfIdle({ kind: "pick" })
    },
  }
  const cloneCommand: PaletteCommand = {
    id: "repositories:clone",
    label: t("actions.clone"),
    icon: FolderDownIcon,
    run: startClone,
  }
  const recents = (workspace.data?.recents ?? []).map(
    (recent): PaletteCommand => ({
      id: `repositories:recent:${recent.path}`,
      label: t("actions.openRecent", { name: recent.name }),
      icon: HistoryIcon,
      run: () => {
        openIfIdle({ kind: "recent", recent })
      },
    })
  )
  const current = workspace.data ?? EMPTY_WORKSPACE
  const moveCommands = TAB_MOVES.filter(({ direction }) =>
    canMoveActiveTab(current, direction)
  ).map(({ direction, label, icon }): PaletteCommand => ({
    id: `repositories:move-tab-${direction}`,
    label: t(label),
    icon,
    run: () => {
      moveActiveTab(direction)
    },
  }))
  const activePath = current.activePath
  const closeCommands: readonly PaletteCommand[] =
    activePath === null
      ? []
      : [
          {
            id: "repositories:close-tab",
            label: t("actions.closeTab"),
            icon: XIcon,
            shortcut: "w",
            run: () => {
              close(activePath)
            },
          },
        ]

  return {
    heading: t("palette.heading"),
    commands: [
      openCommand,
      cloneCommand,
      ...recents,
      ...moveCommands,
      ...closeCommands,
    ],
  }
}
