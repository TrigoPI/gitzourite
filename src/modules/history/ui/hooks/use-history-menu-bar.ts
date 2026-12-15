import { useTranslation } from "react-i18next"
import { useNavigate, useSearchParams } from "react-router"

import { useActiveRepository } from "@/modules/repositories"
import type { MenuBarCommand } from "@/shared/application"

import { focusGraphState } from "./graph-focus"
import {
  queryFromSearch,
  withFile,
  withQuery,
  withSelection,
} from "./history-search"
import { useFilterField } from "./use-filter-focus"
import { useRepositoryRefs } from "./use-history"

/** The address of the history's screen (module.tsx, its index route). */
const HISTORY_PATHNAME = "/"

interface HistoryMenuBar {
  readonly filter: MenuBarCommand
  readonly goToHead: MenuBarCommand
  readonly showRemotes: MenuBarCommand
  readonly showTags: MenuBarCommand
}

/**
 * The menu bar's history entries. Each brings the graph back first when
 * another screen, or a diff, shows in its place: chosen from outside the
 * window, it must be seen to do something.
 */
export function useHistoryMenuBar(): HistoryMenuBar {
  const { t } = useTranslation("history")
  const repository = useActiveRepository()
  const refs = useRepositoryRefs(repository?.path ?? null).data
  const filterField = useFilterField()
  const navigate = useNavigate()
  const [search] = useSearchParams()
  const query = queryFromSearch(search)
  const open = repository !== null
  const headSha =
    refs === undefined || refs.head.kind === "unborn" ? null : refs.head.sha

  const showGraph = (next: URLSearchParams, focusGraph: boolean) => {
    void navigate(
      { pathname: HISTORY_PATHNAME, search: withFile(next, null).toString() },
      {
        // The field or the row to focus is there once this returns.
        flushSync: true,
        replace: true,
        ...(focusGraph && { state: focusGraphState }),
      }
    )
  }

  return {
    filter: {
      kind: "command",
      id: "history:filter",
      label: t("palette.filter"),
      enabled: open,
      shortcut: { letter: "F", shift: false },
      run: () => {
        if (filterField.current === null) {
          showGraph(search, false)
        }
        // A dialog closing gives focus back to where it was; the field
        // takes it once the dialog is gone.
        requestAnimationFrame(() => {
          filterField.current?.focus()
        })
      },
    },
    goToHead: {
      kind: "command",
      id: "history:go-to-head",
      label: t("menuBar.goToHead"),
      enabled: open && headSha !== null,
      shortcut: { letter: "H", shift: true },
      run: () => {
        if (repository !== null && headSha !== null) {
          showGraph(withSelection(search, repository.path, headSha), true)
        }
      },
    },
    showRemotes: {
      kind: "command",
      id: "history:remotes",
      label: t("filter.remotes"),
      enabled: open,
      checked: query.remotes,
      run: () => {
        showGraph(
          withQuery(search, { ...query, remotes: !query.remotes }),
          false
        )
      },
    },
    showTags: {
      kind: "command",
      id: "history:tags",
      label: t("filter.tags"),
      enabled: open,
      checked: query.tags,
      run: () => {
        showGraph(withQuery(search, { ...query, tags: !query.tags }), false)
      },
    },
  }
}
