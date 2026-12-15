import {
  skipToken,
  useInfiniteQuery,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query"

import { useContainer } from "@/composition/container-context"
import type { RepositoryPath } from "@/modules/repositories"

import type { CommitSha } from "../../domain/commit"
import type { DiffRequest } from "../../domain/file-diff"
import type { HistoryQuery } from "../../domain/history-query"
import { historyKeys } from "./query-keys"

/** The history `query` selects, a page at a time, fetched as it scrolls. */
export function useHistoryPages(
  repository: RepositoryPath,
  query: HistoryQuery
) {
  const { history } = useContainer()
  return useInfiniteQuery({
    queryKey: historyKeys.pages(repository, query),
    queryFn: ({ pageParam }) =>
      history.history.page(repository, query, pageParam),
    initialPageParam: 0,
    getNextPageParam: (lastPage, pages) =>
      lastPage.hasMore
        ? pages.reduce((count, page) => count + page.commits.length, 0)
        : undefined,
  })
}

/** The branches, tags and HEAD that label the graph; waits while null. */
export function useRepositoryRefs(repository: RepositoryPath | null) {
  const { history } = useContainer()
  return useQuery({
    queryKey: historyKeys.refs(repository),
    queryFn:
      repository === null ? skipToken : () => history.history.refs(repository),
  })
}

/**
 * Reads the history of `repository` again: its pages and refs. A commit's
 * detail and diffs never change, so they stay.
 */
export function useInvalidateHistory(): (
  repository: RepositoryPath
) => Promise<void> {
  const queryClient = useQueryClient()
  return (repository) =>
    queryClient.invalidateQueries({ queryKey: historyKeys.live(repository) })
}

/** A commit's message and changed files; a commit never changes. */
export function useCommitDetail(repository: RepositoryPath, sha: CommitSha) {
  const { history } = useContainer()
  return useQuery({
    queryKey: historyKeys.detail(repository, sha),
    queryFn: () => history.inspector.detail(repository, sha),
    staleTime: Infinity,
  })
}

/** A file's diff in a commit; a commit never changes. */
export function useFileDiff(repository: RepositoryPath, request: DiffRequest) {
  const { history } = useContainer()
  return useQuery({
    queryKey: historyKeys.diff(repository, request),
    queryFn: () => history.inspector.fileDiff(repository, request),
    staleTime: Infinity,
  })
}
