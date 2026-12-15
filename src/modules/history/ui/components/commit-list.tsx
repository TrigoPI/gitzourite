import { useVirtualizer } from "@tanstack/react-virtual"
import { ArchiveIcon } from "lucide-react"
import {
  useEffect,
  useEffectEvent,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
} from "react"
import { useTranslation } from "react-i18next"

import { assertNever } from "@/shared/domain"
import { ContextMenuActions } from "@/shared/ui/components/context-menu-actions"
import { Button } from "@/shared/ui/components/ui/button"
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuTrigger,
} from "@/shared/ui/components/ui/context-menu"
import {
  useContributedCommitActions,
  type CommitMenuHead,
  type CommitMenuSubject,
} from "@/shared/ui/hooks/use-commit-menu-actions"
import { useBranchCheckout } from "@/shared/ui/hooks/use-branch-checkout"
import type { GraphPinnedRow } from "@/shared/ui/hooks/use-graph-pinned-rows"
import type { GraphStash } from "@/shared/ui/hooks/use-graph-stashes"
import type { MenuEntry } from "@/shared/ui/lib/menu-action"
import { Spinner } from "@/shared/ui/components/ui/spinner"
import { cn } from "@/shared/ui/lib/utils"

import {
  shortSha,
  type CommitSha,
  type CommitSummary,
} from "../../domain/commit"
import { AUTO_GRAPH_WIDTH, graphColumnWidth } from "../../domain/graph-width"
import type { LaneBranch } from "../../domain/lane-branch"
import type { GraphLayout } from "../../domain/lane-layout"
import {
  tipCheckout,
  type BranchesAt,
  type HistoryHead,
  type RefTip,
} from "../../domain/refs"
import { matchParts, shortShaParts } from "../../domain/search-match"
import {
  isSelected,
  rangeSelection,
  singleSelection,
  toggleCommit,
  type CommitSelection,
} from "../../domain/selection"
import { useFormatDate } from "@/shared/ui/hooks/use-format-date"
import { GraphCell, PinnedCell } from "./graph-cell"
import { COMMIT_ROW_GROUP, ROW_HEIGHT, laneColour } from "./graph-geometry"
import { GraphWidthHandle } from "./graph-width-handle"
import type { GraphWidthSetting } from "../hooks/use-graph-width"
import { MatchedText } from "./matched-text"
import { REF_COLUMN_WIDTH, RefColumn } from "./ref-column"
import { TruncatedText } from "@/shared/ui/components/truncated-text"

/** Rows drawn beyond the visible ones, so a fast scroll shows no gap. */
const OVERSCAN = 12
/** How close to the last loaded row the next page is asked for. */
const PREFETCH_ROWS = 40

const NO_TIPS: readonly RefTip[] = []
const NO_BRANCHES: BranchesAt = { local: [], remote: [] }
const NO_BRANCHES_BY_COMMIT: ReadonlyMap<CommitSha, BranchesAt> = new Map()
const NO_TAGS: readonly string[] = []
const NO_TAGS_BY_COMMIT: ReadonlyMap<CommitSha, readonly string[]> = new Map()
const NO_LANE_BRANCHES: ReadonlyMap<CommitSha, LaneBranch> = new Map()
const NO_PINNED_ROWS: readonly GraphPinnedRow[] = []
/** Without a setting given, the graph fits its lanes and stays so. */
const FITTED_GRAPH: GraphWidthSetting = {
  width: AUTO_GRAPH_WIDTH,
  change: () => undefined,
}

/**
 * What identifies a row of the list, whichever kind it is. A pinned row's
 * key cannot be taken for a commit's, which is only hex digits.
 */
type RowKey = string

function pinnedKey(id: string): RowKey {
  return `pinned:${id}`
}

/** What a context menu of the graph acts on. */
type MenuTarget =
  | { readonly kind: "commits"; readonly commits: readonly CommitSummary[] }
  | { readonly kind: "stash"; readonly stash: GraphStash }
  | { readonly kind: "pinned"; readonly row: GraphPinnedRow }

const NO_STASH = (): GraphStash | null => null

/** Whether the keys open the context menu, as on a PC. */
function opensMenu(event: KeyboardEvent): boolean {
  return event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey)
}

/** Where a menu opened from the keyboard stands, left of the row's text. */
const MENU_INSET_PIXELS = 48

/**
 * Several commits picked with Cmd-click or Shift-click. The address keeps
 * only the primary: the others live here, and go as soon as the address
 * shows another commit than the one they were picked with.
 */
interface PickedSelection {
  readonly selection: CommitSelection
  /**
   * The primary they were picked with, while the address has not caught
   * up with a primary moved by a Cmd-click; the selection's own after.
   */
  readonly from: CommitSha
}

type Translate = ReturnType<typeof useTranslation<"history">>["t"]

/** How the menu is named: after its commit, or how many. */
function menuLabel(commits: readonly CommitSummary[], t: Translate): string {
  const [only] = commits
  return commits.length === 1 && only !== undefined
    ? t("graph.menuOne", { sha: shortSha(only.sha) })
    : t("graph.menuMany", { count: commits.length })
}

/** HEAD as a menu tells other modules; unknown before the refs are read. */
function menuHeadOf(head: HistoryHead | null): CommitMenuHead {
  switch (head?.kind) {
    case "branch":
      return { kind: "branch", name: head.name }
    case "detached":
      return { kind: "detached" }
    default:
      // An unborn branch has no commit to open a menu on.
      return { kind: "unknown" }
  }
}

/**
 * The commits of a menu, with their branches and tags, as other modules
 * read them.
 */
function menuSubjectOf(
  commits: readonly CommitSummary[],
  branches: ReadonlyMap<CommitSha, BranchesAt>,
  tags: ReadonlyMap<CommitSha, readonly string[]>,
  head: HistoryHead | null
): CommitMenuSubject {
  const headSha = head === null || head.kind === "unborn" ? null : head.sha
  return {
    commits: commits.map(({ sha, subject, parents, committer }) => {
      const { local, remote } = branches.get(sha) ?? NO_BRANCHES
      return {
        sha,
        subject,
        parents,
        committedAt: committer.date,
        isHead: sha === headSha,
        localBranches: local,
        remoteBranches: remote,
        tags: tags.get(sha) ?? NO_TAGS,
      }
    }),
    head: menuHeadOf(head),
  }
}

export interface NextPage {
  readonly exists: boolean
  readonly loading: boolean
  readonly failed: boolean
  readonly load: () => void
}

interface CommitListProps {
  readonly commits: readonly CommitSummary[]
  /** Null for a search's flat list. */
  readonly layout: GraphLayout | null
  /** What the search looks for, lit in each row; blank lights nothing. */
  readonly searched?: string
  readonly tips: ReadonlyMap<CommitSha, readonly RefTip[]>
  /**
   * The branch each commit's lane belongs to, shown on an unlabelled row
   * while hovered or selected; none in a search's flat list.
   */
  readonly laneBranches?: ReadonlyMap<CommitSha, LaneBranch>
  /** The branches on each commit, for the menu; none while unread. */
  readonly branches?: ReadonlyMap<CommitSha, BranchesAt>
  /** The tags on each commit, for the menu; none while unread. */
  readonly tags?: ReadonlyMap<CommitSha, readonly string[]>
  /** What HEAD points at, for the menu; null while unread. */
  readonly head?: HistoryHead | null
  readonly selected: CommitSha | null
  readonly onSelect: (sha: CommitSha) => void
  /**
   * A request to take the keyboard, as when coming back from a diff or
   * once an operation ends: the list takes the focus each time it changes
   * to a new request, and on mount when one is given. Null asks nothing.
   */
  readonly focusRequest: string | null
  readonly nextPage: NextPage
  /** Rows other modules pin above the commits, as the work in progress. */
  readonly pinnedRows?: readonly GraphPinnedRow[]
  /** The pinned row selected, in place of a commit. */
  readonly selectedPinned?: string | null
  readonly onSelectPinned?: (id: string) => void
  /** The graph column of HEAD, where a pinned row's node sits. */
  readonly pinnedColumn?: number
  /**
   * The stash a row stands for, whose menu its module gives; null for a
   * commit, or a stash no module knows, which then opens no menu.
   */
  readonly stashOf?: (sha: CommitSha) => GraphStash | null
  /** How wide the graph is, which the line right of it changes. */
  readonly graphWidth?: GraphWidthSetting
}

/**
 * The commits as a list, one row per commit, below the rows other modules
 * pin above them, rendered only where the eye is. Arrow keys, Home, End,
 * Page Up and Page Down move the selection over both and scroll it into
 * view; nearing the last loaded row asks for the next page.
 *
 * Cmd-click (Ctrl-click) adds a commit to the selection or takes it out,
 * Shift-click selects the commits from the primary one to the row clicked;
 * a plain click, a key, or a commit selected elsewhere goes back to one.
 * A right click, Shift+F10 or the menu key opens the menu of the commits
 * selected, with what other modules add; with nothing added, none opens.
 * On a stash alone, it opens the stash's own menu.
 *
 * The line right of the graph sets how wide it is, for every repository.
 */
export function CommitList({
  commits,
  layout,
  searched = "",
  tips,
  laneBranches = NO_LANE_BRANCHES,
  branches = NO_BRANCHES_BY_COMMIT,
  tags = NO_TAGS_BY_COMMIT,
  head = null,
  selected,
  onSelect,
  focusRequest,
  nextPage,
  pinnedRows = NO_PINNED_ROWS,
  selectedPinned = null,
  onSelectPinned,
  pinnedColumn = 0,
  stashOf = NO_STASH,
  graphWidth = FITTED_GRAPH,
}: CommitListProps) {
  const { t } = useTranslation("history")
  const formatDate = useFormatDate()
  const contributed = useContributedCommitActions()
  const checkoutBranch = useBranchCheckout()
  // The width a drag shows until it ends; the setting's otherwise.
  const [draggedWidth, setDraggedWidth] = useState<number | null>(null)
  const lanes = layout?.columns ?? 1
  const graphPixels = draggedWidth ?? graphColumnWidth(graphWidth.width, lanes)
  const scroller = useRef<HTMLDivElement>(null)
  const idPrefix = useId()
  const pinnedCount = pinnedRows.length
  const rowCount = pinnedCount + commits.length
  const keyAt = (index: number): RowKey | null => {
    const pinned = pinnedRows[index]
    if (pinned !== undefined) {
      return pinnedKey(pinned.id)
    }
    return commits[index - pinnedCount]?.sha ?? null
  }
  const selectedKey: RowKey | null =
    selectedPinned === null ? selected : pinnedKey(selectedPinned)
  const selectedCommit = commits.findIndex(({ sha }) => sha === selected)
  const selectedIndex =
    selectedPinned !== null
      ? pinnedRows.findIndex(({ id }) => id === selectedPinned)
      : selectedCommit === -1
        ? -1
        : selectedCommit + pinnedCount
  // One more row while a next page exists: where it loads, or failed.
  const count = rowCount + (nextPage.exists ? 1 : 0)

  const [picked, setPicked] = useState<PickedSelection | null>(null)
  const current =
    picked !== null &&
    selectedPinned === null &&
    (selected === picked.selection.primary || selected === picked.from)
      ? picked
      : null
  // Adjusted while rendering, as React advises for state that follows a
  // prop: the others are forgotten once the address shows another commit,
  // so coming back to it later finds one commit; and once the address has
  // caught up with a primary moved by a Cmd-click, only it keeps them.
  if (picked !== null && current === null) {
    setPicked(null)
  } else if (
    current !== null &&
    current.from !== current.selection.primary &&
    selected === current.selection.primary
  ) {
    setPicked({ ...current, from: current.selection.primary })
  }
  const selection: CommitSelection | null =
    current?.selection ??
    (selectedPinned === null && selected !== null
      ? singleSelection(selected)
      : null)
  const order = () => commits.map(({ sha }) => sha)
  const selectedCommits = () =>
    selection === null
      ? []
      : commits.filter(({ sha }) => isSelected(selection, sha))

  const loadNearing = (index: number) => {
    if (
      index >= rowCount - PREFETCH_ROWS &&
      nextPage.exists &&
      !nextPage.loading &&
      !nextPage.failed
    ) {
      nextPage.load()
    }
  }

  const virtualizer = useVirtualizer({
    count,
    getScrollElement: () => scroller.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: OVERSCAN,
    // Back from a diff, the selection is where the list opens.
    initialOffset: () =>
      Math.max(
        0,
        selectedIndex * ROW_HEIGHT - (scroller.current?.clientHeight ?? 0) / 2
      ),
    onChange: (instance) => {
      const last = instance.getVirtualItems().at(-1)
      if (last !== undefined) {
        loadNearing(last.index)
      }
    },
  })
  const items = virtualizer.getVirtualItems()

  // Focus is a DOM matter: taken once per request.
  useEffect(() => {
    if (focusRequest !== null) {
      scroller.current?.focus()
    }
  }, [focusRequest])

  // The selection comes back through the address a render or more later,
  // one navigation at a time, so keys pressed faster than that (a held
  // arrow) would start from a stale row. While `selected` is still one of
  // the rows this burst went through, the last row asked for is where the
  // next move starts. Once the address has caught up, or the selection was
  // changed by someone else, `selected` is the truth again.
  const burst = useRef<{
    readonly through: ReadonlySet<RowKey | null>
    readonly last: RowKey
    readonly index: number
  } | null>(null)
  const inBurst = () =>
    burst.current !== null && burst.current.through.has(selectedKey)
  const ask = (index: number) => {
    const key = keyAt(index)
    if (key === null) {
      return
    }
    const through = inBurst()
      ? (burst.current?.through ?? new Set<RowKey | null>())
      : new Set<RowKey | null>([selectedKey])
    burst.current = { through: new Set(through).add(key), last: key, index }
    const pinned = pinnedRows[index]
    const commit = commits[index - pinnedCount]
    if (pinned !== undefined) {
      onSelectPinned?.(pinned.id)
    } else if (commit !== undefined) {
      onSelect(commit.sha)
    }
  }
  const currentIndex = () =>
    inBurst() ? (burst.current?.index ?? selectedIndex) : selectedIndex

  // The router commits navigations outside React's event handlers; the
  // burst ends when the address shows its last row.
  useEffect(() => {
    if (burst.current?.last === selectedKey) {
      burst.current = null
    }
  }, [selectedKey])

  // A selection made elsewhere, such as a branch picked in the sidebar, is
  // scrolled into view; the list's own moves scroll as they go, and while
  // a burst runs `selected` lags behind the row shown.
  // Only a change of selection scrolls: a new page keeps the scroll.
  const revealSelection = useEffectEvent(() => {
    if (selectedIndex !== -1 && !inBurst()) {
      virtualizer.scrollToIndex(selectedIndex, { align: "auto" })
    }
  })
  useEffect(() => {
    revealSelection()
  }, [selectedKey])

  const moveTo = (index: number) => {
    if (rowCount === 0) {
      return
    }
    const targetIndex = Math.min(Math.max(index, 0), rowCount - 1)
    setPicked(null)
    ask(targetIndex)
    virtualizer.scrollToIndex(targetIndex, { align: "auto" })
    loadNearing(targetIndex)
  }

  // A menu the keyboard opens shows the selection, wherever it stands.
  const openedByKeyboard = useRef(false)
  const openMenuFromKeyboard = () => {
    if (
      selectedPinned === null &&
      (selection === null || selectedCommit === -1)
    ) {
      return
    }
    const list = scroller.current
    const row = document.getElementById(optionId(selectedIndex))
    const anchor = row !== null && list?.contains(row) ? row : list
    if (anchor === null) {
      return
    }
    const box = anchor.getBoundingClientRect()
    openedByKeyboard.current = true
    anchor.dispatchEvent(
      new window.MouseEvent("contextmenu", {
        bubbles: true,
        cancelable: true,
        clientX: box.left + MENU_INSET_PIXELS,
        clientY: row === anchor ? box.bottom : box.top,
      })
    )
  }

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (opensMenu(event)) {
      event.preventDefault()
      openMenuFromKeyboard()
      return
    }
    const visibleRows = Math.max(
      1,
      Math.floor((scroller.current?.clientHeight ?? 0) / ROW_HEIGHT) - 1
    )
    const from = currentIndex()
    const moves: Readonly<Record<string, number>> = {
      ArrowDown: from + 1,
      ArrowUp: from === -1 ? 0 : from - 1,
      Home: 0,
      End: rowCount - 1,
      PageDown: from + visibleRows,
      PageUp: from - visibleRows,
    }
    const target = moves[event.key]
    if (target !== undefined) {
      event.preventDefault()
      moveTo(target)
    }
  }

  /**
   * A plain click selects the row alone; Cmd (Ctrl) and Shift add to the
   * commit selected, when it is one of the rows loaded.
   */
  const onCommitClick = (index: number, event: MouseEvent) => {
    const commit = commits[index - pinnedCount]
    if (commit !== undefined && selection !== null && selectedCommit !== -1) {
      if (event.metaKey || event.ctrlKey) {
        pick(toggleCommit(selection, commit.sha, order()))
        return
      }
      if (event.shiftKey) {
        pick(rangeSelection(selection.primary, commit.sha, order()))
        return
      }
    }
    setPicked(null)
    ask(index)
  }

  /** Keeps several commits selected, moving the address's primary if needs be. */
  const pick = (next: CommitSelection) => {
    const from = current?.from ?? selected
    if (from === null) {
      return
    }
    setPicked({ selection: next, from })
    if (next.primary !== selected) {
      burst.current = null
      onSelect(next.primary)
    }
  }

  // What the open menu acts on, read when it opened: a later change of
  // selection does not change what an entry was shown for.
  const [menuTarget, setMenuTarget] = useState<MenuTarget | null>(null)
  const entriesOf = (target: MenuTarget): readonly MenuEntry[] => {
    switch (target.kind) {
      case "stash":
        return target.stash.menuEntries
      case "pinned":
        return target.row.menuEntries
      case "commits":
        return contributed(menuSubjectOf(target.commits, branches, tags, head))
      default:
        return assertNever(target)
    }
  }
  const menuActions = menuTarget === null ? [] : entriesOf(menuTarget)

  /**
   * What a right click acts on: the commits selected, or the row alone.
   * A stash is no commit to act on: alone, its own menu opens; among
   * commits, it is left out. A pinned row's own menu opens on it alone,
   * which it selects.
   */
  const menuTargetAt = (target: EventTarget): MenuTarget | null => {
    const pinned = pinnedRowAt(target)
    if (pinned !== null) {
      return { kind: "pinned", row: pinned }
    }
    const picked = rowsAt(target) ?? []
    const commitsOnly = picked.filter(({ kind }) => kind === "commit")
    if (commitsOnly.length > 0) {
      return { kind: "commits", commits: commitsOnly }
    }
    const [only] = picked
    const stash =
      picked.length === 1 && only !== undefined ? stashOf(only.sha) : null
    return stash === null ? null : { kind: "stash", stash }
  }
  const pinnedRowAt = (target: EventTarget): GraphPinnedRow | null => {
    if (openedByKeyboard.current) {
      if (selectedPinned === null) {
        return null
      }
      openedByKeyboard.current = false
      return pinnedRows.find(({ id }) => id === selectedPinned) ?? null
    }
    const element =
      target instanceof Element ? target.closest("[data-pinned]") : null
    const index = pinnedRows.findIndex(
      ({ id }) => id === element?.getAttribute("data-pinned")
    )
    const row = pinnedRows[index]
    if (row === undefined) {
      return null
    }
    setPicked(null)
    ask(index)
    return row
  }
  const rowsAt = (target: EventTarget): readonly CommitSummary[] | null => {
    if (openedByKeyboard.current) {
      openedByKeyboard.current = false
      const commitsSelected = selectedCommits()
      return commitsSelected.length === 0 ? null : commitsSelected
    }
    const row =
      target instanceof Element ? target.closest("[data-commit]") : null
    const index = commits.findIndex(
      ({ sha }) => sha === row?.getAttribute("data-commit")
    )
    const commit = commits[index]
    if (commit === undefined) {
      return null
    }
    if (selection !== null && isSelected(selection, commit.sha)) {
      return selectedCommits()
    }
    setPicked(null)
    ask(index + pinnedCount)
    return [commit]
  }

  /**
   * What double-clicking a label for `tip`, which points at `sha`, does;
   * nothing for some.
   */
  const checkoutOf = (
    sha: CommitSha,
    tip: RefTip
  ): (() => void) | undefined => {
    const request =
      checkoutBranch === null ? null : tipCheckout(tip, sha, branches, head)
    return request === null
      ? undefined
      : () => {
          checkoutBranch?.(request)
        }
  }

  const optionId = (index: number) => `${idPrefix}-commit-${index}`
  const selectedRendered = items.some((item) => item.index === selectedIndex)

  return (
    <div className="@container relative flex min-h-0 flex-1 flex-col">
      <ContextMenu>
        <ContextMenuTrigger
          ref={scroller}
          role="listbox"
          tabIndex={0}
          aria-label={t("graph.label")}
          aria-multiselectable
          aria-activedescendant={
            selectedRendered ? optionId(selectedIndex) : undefined
          }
          onKeyDown={onKeyDown}
          onContextMenu={(event) => {
            const target = menuTargetAt(event.target)
            // The space below the rows, or a menu with nothing in it: no
            // menu, and not the webview's either.
            if (target === null || entriesOf(target).length === 0) {
              event.preventDefault()
              event.preventBaseUIHandler()
              return
            }
            setMenuTarget(target)
          }}
          className="relative min-h-0 flex-1 overflow-auto outline-none focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset"
        >
          <div
            style={{ height: virtualizer.getTotalSize() }}
            className="relative"
          >
            {items.map((item) => {
              const pinned = pinnedRows[item.index]
              const commit = commits[item.index - pinnedCount]
              const style = {
                height: ROW_HEIGHT,
                transform: `translateY(${item.start}px)`,
              }
              if (pinned !== undefined) {
                const isPinnedSelected = item.index === selectedIndex
                return (
                  <div
                    key={pinnedKey(pinned.id)}
                    id={optionId(item.index)}
                    data-pinned={pinned.id}
                    role="option"
                    // Read as one phrase, not as the two pieces laid out apart.
                    aria-label={`${pinned.title} ${pinned.summary}`}
                    aria-selected={isPinnedSelected}
                    aria-posinset={item.index + 1}
                    aria-setsize={nextPage.exists ? -1 : rowCount}
                    style={style}
                    onClick={() => {
                      ask(item.index)
                      scroller.current?.focus()
                    }}
                    className={cn(
                      "absolute inset-x-0 top-0 flex items-center gap-3 pr-3 text-sm hover:bg-muted/60",
                      isPinnedSelected && "bg-primary/10 hover:bg-primary/15"
                    )}
                  >
                    <span className="flex h-full shrink-0 items-center">
                      <span className={cn("shrink-0", REF_COLUMN_WIDTH)} />
                      <PinnedCell column={pinnedColumn} width={graphPixels} />
                    </span>
                    <span className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden">
                      <span className="shrink-0 font-mono text-muted-foreground">
                        {pinned.title}
                      </span>
                      <TruncatedText text={pinned.summary} />
                    </span>
                  </div>
                )
              }
              if (commit === undefined) {
                return (
                  <div
                    key="next-page"
                    style={style}
                    className="absolute inset-x-0 top-0 flex items-center gap-2 px-3 text-sm text-muted-foreground"
                  >
                    {nextPage.failed ? (
                      <>
                        <span>{t("graph.moreFailed")}</span>
                        <Button
                          variant="link"
                          size="sm"
                          onClick={nextPage.load}
                        >
                          {t("graph.retry")}
                        </Button>
                      </>
                    ) : (
                      <span role="status" className="flex items-center gap-2">
                        <Spinner aria-hidden />
                        {t("graph.loadingMore")}
                      </span>
                    )}
                  </div>
                )
              }
              const commitSelected =
                selection !== null && isSelected(selection, commit.sha)
              const commitTips = tips.get(commit.sha) ?? NO_TIPS
              const graphRow = layout?.rows[item.index - pinnedCount] ?? null
              const colour = laneColour(graphRow?.colour ?? 0)
              const laneBranch =
                commitTips.length === 0
                  ? laneBranches.get(commit.sha)
                  : undefined
              return (
                <div
                  key={commit.sha}
                  id={optionId(item.index)}
                  role="option"
                  data-commit={commit.sha}
                  aria-selected={commitSelected}
                  aria-posinset={item.index + 1}
                  aria-setsize={nextPage.exists ? -1 : rowCount}
                  style={style}
                  onClick={(event) => {
                    onCommitClick(item.index, event)
                    scroller.current?.focus()
                  }}
                  className={cn(
                    "absolute inset-x-0 top-0 flex items-center gap-3 pr-3 text-sm hover:bg-muted/60",
                    COMMIT_ROW_GROUP,
                    commitSelected && "bg-primary/10 hover:bg-primary/15"
                  )}
                >
                  {/* No gap: the label's line runs on into the graph. */}
                  <span className="flex h-full shrink-0 items-center">
                    <RefColumn
                      tips={commitTips}
                      colour={colour}
                      checkoutOf={(tip) => checkoutOf(commit.sha, tip)}
                      tabbable={item.index === selectedIndex}
                      lane={
                        laneBranch && {
                          tip: laneBranch.tip,
                          onCheckout: checkoutOf(laneBranch.at, laneBranch.tip),
                        }
                      }
                    />
                    <GraphCell
                      row={graphRow}
                      width={graphPixels}
                      isMerge={commit.parents.length > 1}
                      tipLine={
                        commitTips.length > 0
                          ? "label"
                          : laneBranch === undefined
                            ? "none"
                            : "lane"
                      }
                    />
                  </span>
                  <span className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden">
                    {commit.kind === "stash" && (
                      <>
                        <ArchiveIcon
                          aria-hidden
                          className="size-3.5 shrink-0 text-muted-foreground"
                        />
                        <span className="sr-only">{`${t("graph.stash")} `}</span>
                      </>
                    )}
                    <MatchedText parts={matchParts(commit.subject, searched)} />
                  </span>
                  <MatchedText
                    parts={matchParts(commit.author.name, searched)}
                    className="hidden w-32 shrink-0 text-muted-foreground @2xl:block"
                  />
                  <time
                    dateTime={commit.author.date.toISOString()}
                    className="hidden w-36 shrink-0 truncate text-muted-foreground tabular-nums @lg:block"
                  >
                    {formatDate(commit.author.date)}
                  </time>
                  <MatchedText
                    parts={shortShaParts(commit.sha, searched)}
                    className="hidden w-16 shrink-0 font-mono text-xs text-muted-foreground @xl:block"
                  />
                </div>
              )
            })}
          </div>
        </ContextMenuTrigger>
        <ContextMenuContent
          aria-label={
            menuTarget === null
              ? undefined
              : menuTarget.kind === "stash"
                ? menuTarget.stash.label
                : menuTarget.kind === "pinned"
                  ? menuTarget.row.menuLabel
                  : menuLabel(menuTarget.commits, t)
          }
          className="min-w-52"
        >
          <ContextMenuActions actions={menuActions} separated={false} />
        </ContextMenuContent>
      </ContextMenu>
      <GraphWidthHandle
        width={graphPixels}
        lanes={lanes}
        onDrag={setDraggedWidth}
        onChange={graphWidth.change}
      />
    </div>
  )
}
