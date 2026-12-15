// The working-copy module's public API: what the shell mounts, the kinds
// of unmerged files the integration resolves, the id of the work in
// progress's row, whose panel shows them, how a commit's message is read
// and checked, which rewording a commit shares, and how many files the
// working copy changes, which the stash's toolbar action waits for.
export { workingCopyModule } from "./module"
export { WIP_ROW } from "./ui/hooks/use-wip-row"
export { useWorkingCopyMenuBar } from "./ui/hooks/use-working-copy-menu-bar"
export { useChangedFileCount } from "./ui/hooks/use-working-copy"
export type { ConflictKind } from "./domain/working-copy-status"
export {
  messageFields,
  parseCommitMessage,
  type CommitMessage,
} from "./domain/commit-message"
