import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
  type UseQueryResult,
} from "@tanstack/react-query"
import i18n from "i18next"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"

import { useContainer } from "@/composition/container-context"
import type { GatewayError } from "@/shared/application"
import { assertNever, succeed, type Result } from "@/shared/domain"
import { useReloadRepository } from "@/shared/ui/hooks/use-reload-repository"
import { gatewayErrorTextKey } from "@/shared/ui/lib/gateway-error-text"

import type {
  CloneFailure,
  CloneRequest,
} from "../../application/ports/repository-locator"
import type { WorktreeFailure } from "../../application/ports/worktrees"
import {
  cloneRepository,
  createWorktree,
  openRepository,
  restoreWorkspace,
  type Opened,
  type WorkspacePorts,
} from "../../application/use-cases/workspace-use-cases"
import {
  folderOfRepository,
  type FolderPath,
  type RepositoryPath,
} from "../../domain/path"
import type { KnownRepository } from "../../domain/repository"
import {
  closeInWorkspace,
  EMPTY_WORKSPACE,
  focusInWorkspace,
  forgetRecent,
  moveActiveTab,
  moveTabInWorkspace,
  type RepositoryWorkspace,
  type TabDirection,
} from "../../domain/workspace"
import type { WorktreeRequest } from "../../domain/worktree"
import { repositoriesKeys } from "./query-keys"

function useWorkspacePorts(): WorkspacePorts {
  const { repositories } = useContainer()
  return { locator: repositories.locator, store: repositories.workspace }
}

/**
 * The workspace of the last launch, restored once: tabs whose repository is
 * gone since are dropped, each with a toast that says so.
 */
export function useWorkspace(): UseQueryResult<RepositoryWorkspace> {
  const { t } = useTranslation("repositories")
  const ports = useWorkspacePorts()
  const queryClient = useQueryClient()
  return useQuery({
    queryKey: repositoriesKeys.workspace(),
    queryFn: async () => {
      const restored = await restoreWorkspace(ports)
      for (const repository of restored.repositories) {
        queryClient.setQueryData(
          repositoriesKeys.repository(repository.path),
          succeed(repository)
        )
      }
      for (const { name } of restored.dropped) {
        toast.warning(t("restore.dropped", { name }))
      }
      return restored.workspace
    },
    // Only this window changes the workspace, and it writes the cache itself.
    staleTime: Infinity,
  })
}

function currentWorkspace(queryClient: QueryClient): RepositoryWorkspace {
  return (
    queryClient.getQueryData<RepositoryWorkspace>(
      repositoriesKeys.workspace()
    ) ?? EMPTY_WORKSPACE
  )
}

/**
 * What an open was asked for: a folder to pick, a recent repository, or a
 * work tree of the repository shown.
 */
export type OpenTarget =
  | { readonly kind: "pick" }
  | { readonly kind: "recent"; readonly recent: KnownRepository }
  | { readonly kind: "worktree"; readonly path: RepositoryPath }

type OpenOutcome =
  | { readonly kind: "cancelled" }
  | { readonly kind: "opened"; readonly opened: Opened }
  | { readonly kind: "not-a-repository"; readonly folder: FolderPath }

/** Shows a GatewayError as the sentence its kind maps to. */
export function toastGatewayError(error: GatewayError): void {
  toast.error(i18n.t(gatewayErrorTextKey(error.kind)), {
    ...(error.details === null ? {} : { description: error.details }),
  })
}

/** Puts what an open or a clone gave into the cache. */
export function useShowOpened(): (opened: Opened) => void {
  const queryClient = useQueryClient()
  return ({ repository, workspace }) => {
    queryClient.setQueryData(repositoriesKeys.workspace(), workspace)
    queryClient.setQueryData(
      repositoriesKeys.repository(repository.path),
      succeed(repository)
    )
  }
}

/**
 * Opens a repository in a tab, or shows its tab: from the folder picker,
 * or from the recents. A folder in no repository says so; a recent that is
 * gone offers to be removed.
 */
export function useOpenRepository() {
  const { t } = useTranslation("repositories")
  const { repositories } = useContainer()
  const ports = useWorkspacePorts()
  const queryClient = useQueryClient()
  const showOpened = useShowOpened()
  const updateWorkspace = useUpdateWorkspace()

  return useMutation({
    mutationFn: async (target: OpenTarget): Promise<OpenOutcome> => {
      let folder: FolderPath
      switch (target.kind) {
        case "pick": {
          const choice = await repositories.folders.choose(
            "open-repository",
            t("open.pickerTitle")
          )
          if (choice.kind === "cancelled") {
            return { kind: "cancelled" }
          }
          folder = choice.folder
          break
        }
        case "recent":
          folder = folderOfRepository(target.recent.path)
          break
        case "worktree":
          folder = folderOfRepository(target.path)
          break
        default:
          return assertNever(target)
      }
      const outcome = await openRepository(
        ports,
        currentWorkspace(queryClient),
        folder
      )
      return outcome.ok
        ? { kind: "opened", opened: outcome.value }
        : { kind: "not-a-repository", folder }
    },
    onSuccess: (outcome, target) => {
      switch (outcome.kind) {
        case "cancelled":
          return
        case "opened":
          showOpened(outcome.opened)
          return
        case "not-a-repository":
          if (target.kind === "recent") {
            const { recent } = target
            toast.error(t("recent.gone", { name: recent.name }), {
              description: recent.path,
              action: {
                label: t("recent.remove"),
                onClick: () => {
                  updateWorkspace((workspace) =>
                    forgetRecent(workspace, recent.path)
                  )
                },
              },
            })
          } else {
            toast.error(t("open.notARepository"), {
              description: outcome.folder,
            })
          }
      }
    },
    onError: toastGatewayError,
  })
}

/**
 * Applies a change to the workspace at once, then keeps it. A failure to
 * keep it leaves the change on screen and says it will not survive a
 * restart.
 */
export function useUpdateWorkspace(): (
  change: (workspace: RepositoryWorkspace) => RepositoryWorkspace
) => void {
  const { repositories } = useContainer()
  const queryClient = useQueryClient()
  const { mutate } = useMutation({
    mutationFn: (workspace: RepositoryWorkspace) =>
      repositories.workspace.save(workspace),
    onError: toastGatewayError,
  })
  return (change) => {
    const next = change(currentWorkspace(queryClient))
    queryClient.setQueryData(repositoriesKeys.workspace(), next)
    mutate(next)
  }
}

/** Shows a tab, and reads its HEAD again: it may have moved meanwhile. */
export function useFocusRepository(): (path: RepositoryPath) => void {
  const queryClient = useQueryClient()
  const updateWorkspace = useUpdateWorkspace()
  return (path) => {
    updateWorkspace((workspace) => focusInWorkspace(workspace, path))
    void queryClient.invalidateQueries({
      queryKey: repositoriesKeys.repository(path),
    })
  }
}

/** Closes a tab; closing the shown one shows its neighbour. */
export function useCloseRepository(): (path: RepositoryPath) => void {
  const queryClient = useQueryClient()
  const updateWorkspace = useUpdateWorkspace()
  return (path) => {
    updateWorkspace((workspace) => closeInWorkspace(workspace, path))
    queryClient.removeQueries({ queryKey: repositoriesKeys.repository(path) })
  }
}

/**
 * Moves a tab to another place among the tabs. The new order shows at once,
 * before it is kept, so a dropped tab never jumps back meanwhile.
 */
export function useMoveRepositoryTab(): (
  path: RepositoryPath,
  toIndex: number
) => void {
  const updateWorkspace = useUpdateWorkspace()
  return (path, toIndex) => {
    updateWorkspace((workspace) => moveTabInWorkspace(workspace, path, toIndex))
  }
}

/** Moves the tab shown one place to the left or the right. */
export function useMoveActiveTab(): (direction: TabDirection) => void {
  const updateWorkspace = useUpdateWorkspace()
  return (direction) => {
    updateWorkspace((workspace) => moveActiveTab(workspace, direction))
  }
}

/**
 * Clones a repository, then opens the clone in a tab. An expected failure
 * comes back as the mutation's data, for the dialog to explain; any other
 * one is its error.
 */
export function useCloneRepository(onOpened: () => void) {
  const ports = useWorkspacePorts()
  const queryClient = useQueryClient()
  const showOpened = useShowOpened()
  return useMutation({
    mutationFn: (
      request: CloneRequest
    ): Promise<Result<Opened, CloneFailure>> =>
      cloneRepository(ports, currentWorkspace(queryClient), request),
    onSuccess: (outcome) => {
      if (outcome.ok) {
        showOpened(outcome.value)
        onOpened()
      }
    },
  })
}

/**
 * Adds a work tree, then opens it in a tab and shows it. An expected
 * refusal comes back as the mutation's data, for the dialog to explain;
 * any other failure is its error. The repository it is linked to is read
 * again: a new branch shows in its graph, and a branch now checked out in
 * the new work tree can no longer be added again. Every list of work trees
 * is read again too.
 */
export function useCreateWorktree(onCreated: (opened: Opened) => void) {
  const { repositories } = useContainer()
  const ports = useWorkspacePorts()
  const queryClient = useQueryClient()
  const showOpened = useShowOpened()
  const reload = useReloadRepository()
  return useMutation({
    mutationFn: (
      request: WorktreeRequest
    ): Promise<Result<Opened, WorktreeFailure>> =>
      createWorktree(
        ports,
        repositories.worktrees,
        currentWorkspace(queryClient),
        request
      ),
    onSuccess: (outcome) => {
      if (outcome.ok) {
        // Before the new tab shows: what reloads is the repository shown.
        void reload()
        void queryClient.invalidateQueries({
          queryKey: repositoriesKeys.allWorktrees(),
        })
        showOpened(outcome.value)
        onCreated(outcome.value)
      }
    },
  })
}
