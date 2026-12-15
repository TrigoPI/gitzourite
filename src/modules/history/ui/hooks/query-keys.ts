import type { RepositoryPath } from "@/modules/repositories"

import type { CommitSha } from "../../domain/commit"
import type { DiffRequest } from "../../domain/file-diff"
import type { HistoryQuery } from "../../domain/history-query"

/** The history module's query keys; Refresh invalidates through it. */
export const historyKeys = {
  all: () => ["history"] as const,
  /** The width the graph's column was given, for every repository. */
  graphWidth: () => [...historyKeys.all(), "graph-width"] as const,
  repository: (path: RepositoryPath | null) =>
    [...historyKeys.all(), path] as const,
  /** What moves when the repository does: its pages and refs. */
  live: (path: RepositoryPath | null) =>
    [...historyKeys.repository(path), "live"] as const,
  pages: (path: RepositoryPath, query: HistoryQuery) =>
    [...historyKeys.live(path), "pages", query] as const,
  refs: (path: RepositoryPath | null) =>
    [...historyKeys.live(path), "refs"] as const,
  /** A commit never changes: its detail is read once. */
  detail: (path: RepositoryPath, sha: CommitSha) =>
    [...historyKeys.repository(path), "detail", sha] as const,
  diff: (path: RepositoryPath, request: DiffRequest) =>
    [
      ...historyKeys.repository(path),
      "diff",
      request.sha,
      request.path,
      request.oldPath,
    ] as const,
}
