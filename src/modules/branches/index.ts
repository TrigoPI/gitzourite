// The branches module's public API: what the shell mounts, the toolbar's
// Push, Branch and Fetch, its menu bar entries, and the branches the
// integration merges and pulls.
export { branchesModule } from "./module"
export {
  BranchToolbarActions,
  FetchToolbarAction,
} from "./ui/components/branch-toolbar-actions"
export { useBranchesMenuBar } from "./ui/hooks/use-branches-menu-bar"
export { useBranchList } from "./ui/hooks/use-branches"
export { parseBranchName, type BranchName } from "./domain/branch-name"
export { headBranch, remoteBranchLabel } from "./domain/branch"
