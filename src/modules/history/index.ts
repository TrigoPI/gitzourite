// The history module's public API: what the shell mounts, the diff viewer
// and the status icon the pull requests, the working copy and the stashes
// show their files with, a changed file and its diff as Rust sends them, the commit ids the
// branches point at, how a screen shown in the graph's place clears its
// selection on closing, how a module reads and moves the selection, and
// its menu bar entries.
export { historyModule } from "./module"
export { DiffViewer } from "./ui/components/diff-viewer"
export { FileStatusIcon } from "./ui/components/file-status-icon"
export { focusGraphState } from "./ui/hooks/graph-focus"
export { withoutSelection } from "./ui/hooks/history-search"
export {
  useFocusGraph,
  useReplaceSelection,
  useSelectCommit,
  useSelectedCommit,
} from "./ui/hooks/use-select-commit"
export { useHistoryMenuBar } from "./ui/hooks/use-history-menu-bar"
export { useSelectPinnedRow } from "./ui/hooks/use-select-pinned-row"
export { parseCommitSha, shortSha, type CommitSha } from "./domain/commit"
export type { ChangedFile } from "./domain/commit-detail"
export type { DiffRequest, FileDiff } from "./domain/file-diff"
export { changedFileDto, fileDiffDto } from "./infrastructure/tauri/dto"
export { fileDiffFromDto } from "./infrastructure/tauri/mapper"
