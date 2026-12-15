import { useTranslation } from "react-i18next"

import { useActiveRepository } from "@/modules/repositories"
import { useChangedFileCount } from "@/modules/working-copy"
import type { MenuBarCommand } from "@/shared/application"

import { useStashActions } from "./use-stash-actions"
import { useStashList } from "./use-stashes"

interface StashesMenuBar {
  readonly stash: MenuBarCommand
  readonly pop: MenuBarCommand
}

/** The menu bar's Stash and Pop, offered when the toolbar's are. */
export function useStashesMenuBar(): StashesMenuBar {
  const { t } = useTranslation("stashes")
  const path = useActiveRepository()?.path ?? null
  const actions = useStashActions()
  const changes = useChangedFileCount(path)
  const newest = useStashList(path).data?.[0]

  return {
    stash: {
      kind: "command",
      id: "stashes:stash",
      label: t("toolbar.stash"),
      enabled: changes !== null && changes > 0,
      shortcut: { letter: "S", shift: true },
      run: () => {
        if (path !== null) {
          actions.push(path)
        }
      },
    },
    pop: {
      kind: "command",
      id: "stashes:pop",
      label: t("toolbar.pop"),
      enabled: newest !== undefined,
      run: () => {
        if (path !== null && newest !== undefined) {
          actions.pop({ repository: path, stash: newest })
        }
      },
    },
  }
}
