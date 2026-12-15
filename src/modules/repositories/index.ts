// The repositories module's public API: what the shell mounts, its
// menu bar entries, and the repository every later module works on.
export { repositoriesModule } from "./module"
export { HeadSelector } from "./ui/components/head-selector"
export { RepositorySelector } from "./ui/components/repository-selector"
export { RepositoryTabs } from "./ui/components/repository-tabs"
export {
  useActiveRepository,
  useOpenRepositories,
} from "./ui/hooks/use-repository"
export {
  useStartRemoveWorktree,
  type RemoveWorktreeRequest,
} from "./ui/hooks/use-start-remove-worktree"
export { useOpenWorktree } from "./ui/hooks/use-open-worktree"
export { useRepositoriesMenuBar } from "./ui/hooks/use-repositories-menu-bar"
export { useWorktrees } from "./ui/hooks/use-worktrees"
export { WorkspacePage } from "./ui/pages/workspace-page"
export {
  folderNameOf,
  parseRepositoryPath,
  type RepositoryPath,
} from "./domain/path"
export type { Worktree } from "./domain/worktree"
export {
  shortSha,
  type Head,
  type KnownRepository,
  type Repository,
} from "./domain/repository"
