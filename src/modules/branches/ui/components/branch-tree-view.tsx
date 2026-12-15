import {
  ArrowDownIcon,
  ArrowUpIcon,
  CheckIcon,
  ChevronRightIcon,
  CloudIcon,
  CloudOffIcon,
  LaptopIcon,
  TreePineIcon,
  type LucideIcon,
} from "lucide-react"
import {
  Fragment,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react"
import { useTranslation } from "react-i18next"

import type { RepositoryPath } from "@/modules/repositories"
import { assertNever } from "@/shared/domain"
import { Badge } from "@/shared/ui/components/ui/badge"
import { Button } from "@/shared/ui/components/ui/button"
import {
  Collapsible,
  CollapsibleContent,
} from "@/shared/ui/components/ui/collapsible"
import { Skeleton } from "@/shared/ui/components/ui/skeleton"
import { cn } from "@/shared/ui/lib/utils"

import {
  remoteBranchLabel,
  type BranchList,
  type LocalBranch,
} from "../../domain/branch"
import { BranchMenu } from "./branch-menu"
import {
  nestRows,
  parentRowOf,
  treeRows,
  walkedRows,
  type BranchRow,
  type Folds,
  type ParentKind,
  type SectionLabels,
  type TreeNode,
  type TreeRow,
  type WorktreeRow,
  type WorktreesState,
} from "./branch-tree-rows"
import { WorktreeMenu } from "./worktree-menu"

const INDENT_PIXELS = 12

/** A folder has none: its chevron tells it from a branch. */
const PARENT_ICONS: Readonly<Record<ParentKind, LucideIcon | null>> = {
  "local-section": LaptopIcon,
  "worktrees-section": TreePineIcon,
  "remote-section": CloudIcon,
  remote: CloudIcon,
  folder: null,
}

interface BranchTreeViewProps {
  readonly list: BranchList
  readonly worktrees: WorktreesState
  readonly filter: string
  /** Selects the branch's tip in the graph. */
  readonly onShowTip: (row: BranchRow) => void
  /** Checks the branch out: Enter or a double click. */
  readonly onCheckout: (row: BranchRow) => void
  /** Shows the work tree in a tab: Enter or a double click. */
  readonly onOpenWorktree: (path: RepositoryPath) => void
  /** Reads the work trees again, after they could not be. */
  readonly onRetryWorktrees: () => void
}

/** Whether the keys open the focused row's context menu, as on a PC. */
function opensMenu(event: KeyboardEvent): boolean {
  return event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey)
}

/**
 * The branches and work trees as a tree the keyboard walks (WAI-ARIA tree
 * view): arrows move and open folders, Enter or a double click checks a
 * branch out or opens a work tree, and Shift+F10 opens its menu, as a
 * right click does.
 */
export function BranchTreeView({
  list,
  worktrees,
  filter,
  onShowTip,
  onCheckout,
  onOpenWorktree,
  onRetryWorktrees,
}: BranchTreeViewProps) {
  const { t, i18n } = useTranslation("branches")
  const [folds, setFolds] = useState<Folds>(new Map())
  const [focusedId, setFocusedId] = useState<string | null>(null)
  const elements = useRef(new Map<string, HTMLElement>())

  const labels: SectionLabels = {
    local: t("section.local"),
    worktrees: t("section.worktrees"),
    remote: t("section.remote"),
    worktreesReading: t("section.worktreesReading"),
    worktreesFailed: t("section.worktreesFailed"),
  }
  // Every row, nested on screen: a folder's rows stay drawn while its
  // panel slides shut, then go with it.
  const drawn = treeRows(list, worktrees, filter, folds, labels)
  const rows = walkedRows(drawn)
  const indexOf = new Map(rows.map(({ id }, index) => [id, index]))
  const countFormat = new Intl.NumberFormat(i18n.language)
  const focusedIndex = Math.max(
    0,
    rows.findIndex(({ id }) => id === focusedId)
  )

  const focusRow = (row: TreeRow | undefined) => {
    if (row !== undefined) {
      setFocusedId(row.id)
      elements.current.get(row.id)?.focus()
    }
  }
  const setExpanded = (id: string, expanded: boolean) => {
    setFolds((current) => new Map(current).set(id, expanded))
  }
  const activate = (row: TreeRow) => {
    switch (row.kind) {
      case "parent":
        setExpanded(row.id, !row.expanded)
        return
      case "local":
      case "remote":
        onCheckout(row)
        return
      case "worktree":
        onOpenWorktree(row.worktree.path)
        return
      case "worktrees-notice":
        if (row.notice === "failed") {
          onRetryWorktrees()
        }
        return
      default:
        assertNever(row)
    }
  }

  const onKeyDown = (event: KeyboardEvent<HTMLElement>, index: number) => {
    const row = rows[index]
    if (row === undefined) {
      return
    }
    if (opensMenu(event)) {
      event.preventDefault()
      openMenuOf(event.currentTarget)
      return
    }
    const parent = row.kind === "parent" ? row : null
    switch (event.key) {
      case "ArrowDown":
        focusRow(rows[index + 1])
        break
      case "ArrowUp":
        focusRow(rows[index - 1])
        break
      case "Home":
        focusRow(rows[0])
        break
      case "End":
        focusRow(rows.at(-1))
        break
      case "ArrowRight":
        if (parent !== null && !parent.expanded) {
          setExpanded(parent.id, true)
        } else if (parent !== null) {
          focusRow(rows[index + 1])
        }
        break
      case "ArrowLeft":
        if (parent?.expanded === true) {
          setExpanded(parent.id, false)
        } else {
          focusRow(parentRowOf(rows, index) ?? undefined)
        }
        break
      case "Enter":
        activate(row)
        break
      default:
        return
    }
    event.preventDefault()
  }

  if (rows.length === 0) {
    return <p className="px-3 text-muted-foreground">{t("section.noMatch")}</p>
  }

  // A row of a folder closing is still drawn while it slides shut, though
  // the keyboard no longer walks it: no index, never the tab stop.
  const renderRow = (row: TreeRow) => {
    const index = indexOf.get(row.id) ?? -1
    const rowProps = {
      role: "treeitem",
      "aria-level": row.level,
      "aria-selected": index === focusedIndex,
      tabIndex: index === focusedIndex ? 0 : -1,
      ref: (element: HTMLElement | null) => {
        if (element === null) {
          elements.current.delete(row.id)
        } else {
          elements.current.set(row.id, element)
        }
      },
      onFocus: () => {
        setFocusedId(row.id)
      },
      onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
        onKeyDown(event, index)
      },
      style: { paddingLeft: row.level * INDENT_PIXELS },
      className: cn(
        "flex min-w-0 items-center gap-1.5 rounded-md pr-2 outline-none select-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-ring/50",
        row.kind === "worktree" ? "h-10" : "h-7",
        index === focusedIndex && "bg-sidebar-accent/60"
      ),
    } as const
    if (row.kind === "parent") {
      const Icon = PARENT_ICONS[row.parent]
      return (
        <div
          key={row.id}
          {...rowProps}
          aria-expanded={row.expanded}
          onClick={() => {
            setExpanded(row.id, !row.expanded)
          }}
        >
          <ChevronRightIcon
            aria-hidden
            className={cn(
              "size-3.5 shrink-0 text-muted-foreground transition-transform",
              row.expanded && "rotate-90"
            )}
          />
          {Icon !== null && (
            <Icon
              aria-hidden
              className="size-3.5 shrink-0 text-muted-foreground"
            />
          )}
          <span
            className={cn(
              "min-w-0 flex-1 truncate",
              row.level === 1 &&
                "text-xs font-medium tracking-wide text-muted-foreground uppercase"
            )}
          >
            {row.label}
          </span>
          {row.count !== null && row.count > 0 && (
            // Beside the name, not in it, as the tags' heading has it.
            <span
              aria-hidden
              className="shrink-0 text-xs text-muted-foreground tabular-nums"
            >
              {countFormat.format(row.count)}
            </span>
          )}
        </div>
      )
    }
    if (row.kind === "worktrees-notice") {
      return (
        <div key={row.id} {...rowProps} aria-label={row.label}>
          {row.notice === "reading" ? (
            <Skeleton className="h-4 flex-1" />
          ) : (
            <>
              <span className="min-w-0 flex-1 truncate text-muted-foreground">
                {row.label}
              </span>
              <Button
                variant="outline"
                size="xs"
                // The row itself takes Enter: one tab stop per row.
                tabIndex={-1}
                onClick={onRetryWorktrees}
              >
                {t("section.retry")}
              </Button>
            </>
          )}
        </div>
      )
    }
    if (row.kind === "worktree") {
      return (
        <WorktreeMenu
          key={row.id}
          row={row}
          {...rowProps}
          aria-label={worktreeLabel(row, t)}
          aria-current={row.worktree.current ? true : undefined}
          onDoubleClick={() => {
            onOpenWorktree(row.worktree.path)
          }}
        >
          <WorktreeRowContent row={row} />
        </WorktreeMenu>
      )
    }
    return (
      <BranchMenu
        key={row.id}
        row={row}
        {...rowProps}
        aria-label={rowLabel(row, t)}
        aria-current={
          row.kind === "local" && row.branch.isHead ? true : undefined
        }
        onClick={() => {
          onShowTip(row)
        }}
        onDoubleClick={() => {
          onCheckout(row)
        }}
      >
        <BranchRowContent row={row} />
      </BranchMenu>
    )
  }

  const renderNodes = (nodes: readonly TreeNode[]): ReactNode =>
    nodes.map(({ row, children }) =>
      row.kind !== "parent" || children.length === 0 ? (
        renderRow(row)
      ) : (
        <Fragment key={row.id}>
          {renderRow(row)}
          <Collapsible open={row.expanded}>
            <CollapsibleContent role="group" className="flex flex-col">
              {renderNodes(children)}
            </CollapsibleContent>
          </Collapsible>
        </Fragment>
      )
    )

  return (
    <div
      role="tree"
      aria-label={t("section.label")}
      className="flex flex-col px-1"
    >
      {renderNodes(nestRows(drawn))}
    </div>
  )
}

/** Opens a row's context menu from the keyboard, where a right click would. */
function openMenuOf(element: HTMLElement): void {
  const box = element.getBoundingClientRect()
  element.dispatchEvent(
    new MouseEvent("contextmenu", {
      bubbles: true,
      cancelable: true,
      clientX: box.left + INDENT_PIXELS,
      clientY: box.bottom,
    })
  )
}

type Translate = ReturnType<typeof useTranslation<"branches">>["t"]

/** The full name and how the branch stands, for a screen reader. */
function rowLabel(row: BranchRow, t: Translate): string {
  if (row.kind === "remote") {
    return remoteBranchLabel(row.branch)
  }
  return [row.branch.name, ...localStatus(row.branch, t)].join(", ")
}

/** The folder, its branch and what it is, for a screen reader. */
function worktreeLabel({ worktree }: WorktreeRow, t: Translate): string {
  return [
    worktree.name,
    worktree.branch ?? t("worktree.detached"),
    ...(worktree.main ? [t("worktree.main")] : []),
    ...(worktree.current ? [t("worktree.current")] : []),
  ].join(", ")
}

function localStatus(branch: LocalBranch, t: Translate): readonly string[] {
  const status: string[] = []
  if (branch.isHead) {
    status.push(t("status.current"))
  }
  const state = branch.upstream?.state
  switch (state?.kind) {
    case undefined:
      break
    case "gone":
      status.push(t("status.gone"))
      break
    case "tracking":
      if (state.ahead > 0) {
        status.push(t("status.ahead", { count: state.ahead }))
      }
      if (state.behind > 0) {
        status.push(t("status.behind", { count: state.behind }))
      }
      break
    default:
      return assertNever(state)
  }
  return status
}

/**
 * The check of the branch or work tree in use. The others keep its room
 * empty, under the folders' chevrons, so every name starts on one line.
 */
function CurrentMark({ current }: { readonly current: boolean }): ReactNode {
  return (
    <span aria-hidden className="size-3.5 shrink-0">
      {current && <CheckIcon className="size-3.5 text-primary" />}
    </span>
  )
}

function BranchRowContent({ row }: { readonly row: BranchRow }): ReactNode {
  const current = row.kind === "local" && row.branch.isHead
  const state = row.kind === "local" ? row.branch.upstream?.state : undefined
  return (
    <>
      <CurrentMark current={current} />
      <span
        className={cn("min-w-0 flex-1 truncate", current && "font-semibold")}
      >
        {row.label}
      </span>
      {state?.kind === "tracking" && state.ahead > 0 && (
        <span
          aria-hidden
          className="flex items-center text-xs text-muted-foreground tabular-nums"
        >
          <ArrowUpIcon className="size-3" />
          {state.ahead}
        </span>
      )}
      {state?.kind === "tracking" && state.behind > 0 && (
        <span
          aria-hidden
          className="flex items-center text-xs text-muted-foreground tabular-nums"
        >
          <ArrowDownIcon className="size-3" />
          {state.behind}
        </span>
      )}
      {state?.kind === "gone" && (
        <CloudOffIcon
          aria-hidden
          className="size-3.5 shrink-0 text-muted-foreground"
        />
      )}
    </>
  )
}

/** The folder, then its branch below: side by side, both would be cut. */
function WorktreeRowContent({ row }: { readonly row: WorktreeRow }): ReactNode {
  const { t } = useTranslation("branches")
  const { branch, main, current } = row.worktree
  return (
    <span className="flex min-w-0 flex-1 flex-col">
      <span className="flex items-center gap-1.5">
        <CurrentMark current={current} />
        <span
          className={cn("min-w-0 flex-1 truncate", current && "font-semibold")}
        >
          {row.label}
        </span>
      </span>
      {/* Under the name: past the check's room and the gap. */}
      <span aria-hidden className="flex items-center gap-1.5 pl-5">
        <span
          className={cn(
            "min-w-0 flex-1 truncate text-xs text-muted-foreground",
            branch === null && "italic"
          )}
        >
          {branch ?? t("worktree.detached")}
        </span>
        {main && (
          <Badge variant="outline" className="h-4 px-1.5">
            {t("worktree.main")}
          </Badge>
        )}
      </span>
    </span>
  )
}
