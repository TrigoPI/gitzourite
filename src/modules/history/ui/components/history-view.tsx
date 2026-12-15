import { GitCommitVerticalIcon, SearchXIcon } from "lucide-react"
import { useMemo } from "react"
import { useTranslation } from "react-i18next"
import { useLocation } from "react-router"

import {
  useWorktrees,
  type Repository,
  type Worktree,
} from "@/modules/repositories"
import type { GatewayError } from "@/shared/application"
import { Alert, AlertDescription } from "@/shared/ui/components/ui/alert"
import { Button } from "@/shared/ui/components/ui/button"
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/shared/ui/components/ui/empty"
import { Skeleton } from "@/shared/ui/components/ui/skeleton"
import {
  usePinnedRows,
  type GraphPinnedRow,
} from "@/shared/ui/hooks/use-graph-pinned-rows"
import {
  useGraphStashes,
  type GraphStash,
} from "@/shared/ui/hooks/use-graph-stashes"
import { gatewayErrorTextKey } from "@/shared/ui/lib/gateway-error-text"

import type { CommitSha } from "../../domain/commit"
import {
  isSearch,
  type HistoryPage,
  type HistoryQuery,
} from "../../domain/history-query"
import { laneBranchByCommit, type LaneBranch } from "../../domain/lane-branch"
import { layoutGraph } from "../../domain/lane-layout"
import {
  branchesByCommit,
  tagsByCommit,
  tipsByCommit,
  type BranchesAt,
  type RefTip,
  type WorktreesByBranch,
} from "../../domain/refs"
import {
  useHistoryPages,
  useInvalidateHistory,
  useRepositoryRefs,
} from "../hooks/use-history"
import { asksToFocusGraph } from "../hooks/graph-focus"
import { useFilterText } from "../hooks/use-filter-text"
import { useGraphWidth } from "../hooks/use-graph-width"
import { useHistorySearch } from "../hooks/use-history-search"
import { CommitList, type NextPage } from "./commit-list"
import { FileDiffView } from "./file-diff-view"
import { GitDetails } from "./git-details"
import { HistoryFilterBar } from "./history-filter-bar"

/**
 * The centre panel of an open repository: its filtered history, or the
 * diff of a file of the selected commit. The filter's text outlives a trip
 * to a diff.
 */
export function HistoryView({
  repository,
}: {
  readonly repository: Repository
}) {
  const search = useHistorySearch(repository.path)
  const filter = useFilterText(search.query, search.setQuery)
  // A navigation that asks for the graph's focus is one request: back
  // from a diff (this view's own, or one shown in its place), or an
  // operation ended elsewhere. The next navigation carries no state.
  const location = useLocation()
  const focusRequest = asksToFocusGraph(location.state) ? location.key : null
  if (search.file !== null && search.selected !== null) {
    return (
      <FileDiffView
        repository={repository}
        sha={search.selected}
        file={search.file}
        onClose={search.closeFile}
      />
    )
  }
  return (
    <div className="flex h-full flex-col">
      <HistoryFilterBar
        query={search.query}
        onQueryChange={filter.setQuery}
        text={filter.text}
        onTextChange={filter.typeText}
      />
      <HistoryBody
        repository={repository}
        query={search.query}
        onQueryChange={filter.setQuery}
        focusRequest={focusRequest}
      />
    </div>
  )
}

interface HistoryBodyProps {
  readonly repository: Repository
  readonly query: HistoryQuery
  readonly onQueryChange: (query: HistoryQuery) => void
  readonly focusRequest: string | null
}

function HistoryBody({
  repository,
  query,
  onQueryChange,
  focusRequest,
}: HistoryBodyProps) {
  const { t } = useTranslation("history")
  const { selected, select, pinned, selectPinned } = useHistorySearch(
    repository.path
  )
  const pages = useHistoryPages(repository.path, query)
  const refs = useRepositoryRefs(repository.path)
  const worktrees = useWorktrees(repository.path)
  const invalidate = useInvalidateHistory()
  const stashes = useGraphStashes()
  // A search lists the commits that match it, and nothing else.
  const pinnedRows = usePinnedRows().filter(
    (row) =>
      row.repository === repository.path && row.inGraph && !isSearch(query)
  )

  if (pages.isPending) {
    return <GraphSkeleton />
  }
  if (pages.isError) {
    return (
      <HistoryProblem
        error={pages.error}
        onRetry={() => {
          void pages.refetch()
        }}
      />
    )
  }
  if (
    pinnedRows.length === 0 &&
    pages.data.pages.every((page) => page.commits.length === 0)
  ) {
    return isSearch(query) ? (
      <Empty className="h-full">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <SearchXIcon />
          </EmptyMedia>
          <EmptyTitle>
            <h2>{t("graph.noMatchesTitle")}</h2>
          </EmptyTitle>
        </EmptyHeader>
        <EmptyContent>
          <Button
            variant="outline"
            onClick={() => {
              onQueryChange({ ...query, text: "" })
            }}
          >
            {t("graph.clearFilter")}
          </Button>
        </EmptyContent>
      </Empty>
    ) : (
      <Empty className="h-full">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <GitCommitVerticalIcon />
          </EmptyMedia>
          <EmptyTitle>
            <h2>{t("graph.noCommitsTitle")}</h2>
          </EmptyTitle>
        </EmptyHeader>
        <EmptyContent>
          <Button
            variant="outline"
            onClick={() => {
              void invalidate(repository.path)
            }}
          >
            {t("graph.refresh")}
          </Button>
        </EmptyContent>
      </Empty>
    )
  }
  return (
    <LoadedHistory
      pages={pages.data.pages}
      query={query}
      refs={refs}
      worktrees={worktrees.data}
      selected={selected}
      onSelect={select}
      pinnedRows={pinnedRows}
      selectedPinned={pinned}
      onSelectPinned={selectPinned}
      stashOf={(sha) => stashes(repository.path, sha)}
      focusRequest={focusRequest}
      nextPage={{
        exists: pages.hasNextPage,
        loading: pages.isFetchingNextPage,
        failed: pages.isFetchNextPageError,
        load: () => {
          void pages.fetchNextPage()
        },
      }}
    />
  )
}

interface LoadedHistoryProps {
  readonly pages: readonly HistoryPage[]
  readonly query: HistoryQuery
  readonly refs: ReturnType<typeof useRepositoryRefs>
  /** The repository's work trees; until they are read, no label says one. */
  readonly worktrees: readonly Worktree[] | undefined
  readonly selected: CommitSha | null
  readonly onSelect: (sha: CommitSha) => void
  readonly pinnedRows: readonly GraphPinnedRow[]
  readonly selectedPinned: string | null
  readonly onSelectPinned: (id: string) => void
  /** The stash a row stands for, with its panel and menu; null for a commit. */
  readonly stashOf: (sha: CommitSha) => GraphStash | null
  readonly focusRequest: string | null
  readonly nextPage: NextPage
}

function LoadedHistory({
  pages,
  query,
  refs,
  worktrees,
  selected,
  onSelect,
  pinnedRows,
  selectedPinned,
  onSelectPinned,
  stashOf,
  focusRequest,
  nextPage,
}: LoadedHistoryProps) {
  const { t, i18n } = useTranslation("history")
  const graphWidth = useGraphWidth()
  const searching = isSearch(query)
  // Every page of a search says how many commits it matches in all.
  const matchCount = pages[0]?.matchCount ?? null
  // Laid out again only when a page arrives, not on every selection.
  const { commits, layout } = useMemo(() => {
    const loaded = pages.flatMap((page) => page.commits)
    return { commits: loaded, layout: searching ? null : layoutGraph(loaded) }
  }, [pages, searching])
  const head = refs.data?.head
  const headSha =
    head?.kind === "branch" || head?.kind === "detached" ? head.sha : null
  const headIndex = commits.findIndex(({ sha }) => sha === headSha)
  // The pinned rows stand above HEAD's lane, when HEAD is loaded.
  const pinnedColumn = layout?.rows[headIndex]?.column ?? 0
  const tips = useMemo(
    () =>
      refs.data === undefined
        ? new Map<CommitSha, readonly RefTip[]>()
        : tipsByCommit(refs.data, query, worktreesByBranch(worktrees ?? [])),
    [refs.data, query, worktrees]
  )
  // A search's flat list has no lanes to name.
  const laneBranches = useMemo(
    () =>
      searching
        ? new Map<CommitSha, LaneBranch>()
        : laneBranchByCommit(commits, tips),
    [searching, commits, tips]
  )
  const branches = useMemo(
    () =>
      refs.data === undefined
        ? new Map<CommitSha, BranchesAt>()
        : branchesByCommit(refs.data, query),
    [refs.data, query]
  )
  const tags = useMemo(
    () =>
      refs.data === undefined
        ? new Map<CommitSha, readonly string[]>()
        : tagsByCommit(refs.data, query),
    [refs.data, query]
  )
  return (
    <>
      {matchCount !== null && (
        <p
          role="status"
          className="shrink-0 border-b px-3 py-1 text-xs text-muted-foreground"
        >
          {t("filter.found", {
            count: matchCount,
            formattedCount: new Intl.NumberFormat(i18n.language).format(
              matchCount
            ),
          })}
        </p>
      )}
      {refs.isError && (
        <Alert className="m-2 w-auto shrink-0">
          <AlertDescription className="flex items-center justify-between gap-2">
            {t("graph.refsFailed")}
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                void refs.refetch()
              }}
            >
              {t("graph.retry")}
            </Button>
          </AlertDescription>
        </Alert>
      )}
      <CommitList
        commits={commits}
        layout={layout}
        searched={query.text}
        tips={tips}
        laneBranches={laneBranches}
        branches={branches}
        tags={tags}
        head={head ?? null}
        selected={selected}
        onSelect={onSelect}
        pinnedRows={pinnedRows}
        selectedPinned={selectedPinned}
        onSelectPinned={onSelectPinned}
        pinnedColumn={pinnedColumn}
        stashOf={stashOf}
        focusRequest={focusRequest}
        nextPage={nextPage}
        graphWidth={graphWidth}
      />
    </>
  )
}

/** The shape of the history to come: rows of a graph and text. */
function GraphSkeleton() {
  const { t } = useTranslation("history")
  return (
    <div
      role="status"
      aria-label={t("graph.reading")}
      className="flex flex-col gap-2 p-3"
    >
      {Array.from({ length: 12 }, (_, row) => (
        <div key={row} className="flex items-center gap-3">
          <Skeleton className="size-3 rounded-full" />
          <Skeleton className="h-4 flex-1" />
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-4 w-28" />
        </div>
      ))}
    </div>
  )
}

interface HistoryProblemProps {
  readonly error: GatewayError
  readonly onRetry: () => void
}

function HistoryProblem({ error, onRetry }: HistoryProblemProps) {
  const { t } = useTranslation("history")
  return (
    <Empty className="h-full">
      <EmptyHeader>
        <EmptyTitle>
          <h2>{t("graph.failed")}</h2>
        </EmptyTitle>
        <EmptyDescription>
          {t(gatewayErrorTextKey(error.kind), { ns: "common" })}
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button onClick={onRetry}>{t("graph.retry")}</Button>
        {error.details !== null && <GitDetails details={error.details} />}
      </EmptyContent>
    </Empty>
  )
}

/** The root of the work tree checking out each branch, by its name. */
function worktreesByBranch(worktrees: readonly Worktree[]): WorktreesByBranch {
  return new Map(
    worktrees.flatMap(({ path, branch }) =>
      branch === null ? [] : [[branch, path] as const]
    )
  )
}
