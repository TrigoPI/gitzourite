import { ArchiveIcon } from "lucide-react"
import { useTranslation } from "react-i18next"

import { useActiveRepository } from "@/modules/repositories"
import type { MenuEntry } from "@/shared/ui/lib/menu-action"

import { useStashActions } from "./use-stash-actions"

/**
 * Stash in the work in progress's menu: every change put aside at once,
 * untracked files included, as the toolbar's Stash; disabled while another
 * stash operation runs.
 */
export function useStashesWipMenuActions(): readonly MenuEntry[] {
  const { t } = useTranslation("stashes")
  const repository = useActiveRepository()
  const actions = useStashActions()
  if (repository === null) {
    return []
  }
  return [
    {
      kind: "action",
      id: "stashes:stash",
      label: t("wipMenu.stash"),
      icon: ArchiveIcon,
      disabledReason: actions.running === null ? null : t("menu.running"),
      run: () => {
        actions.push(repository.path)
      },
    },
  ]
}
