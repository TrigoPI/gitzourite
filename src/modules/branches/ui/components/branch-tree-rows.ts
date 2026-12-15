import { folderNameOf, type Worktree } from "@/modules/repositories"
import type { BranchName } from "@/shared/domain"

import {
  remoteBranchesByRemote,
  remoteBranchLabel,
  type BranchList,
  type LocalBranch,
  type RemoteBranch,
} from "../../domain/branch"
import {
  branchTree,
  matchesFilter,
  type BranchTreeNode,
} from "../../domain/branch-tree"

/** What a row of the sidebar's tree opens and closes. */
export type ParentKind =
  "local-section" | "worktrees-section" | "remote-section" | "remote" | "folder"

/** A work tree of the repository shown, as its row in the sidebar shows it. */
export interface WorktreeEntry {
  /** Its root. */
  readonly path: Worktree["path"]
  /** Its folder's name. */
  readonly name: string
  /** The branch checked out there; null when HEAD is detached there. */
  readonly branch: BranchName | null
  /** The repository's main work tree, which is never removed. */
  readonly main: boolean
  /**
   * The root of the main work tree, which git runs from to remove a
   * linked one: never the one removed.
   */
  readonly mainPath: Worktree["path"]
  /** The work tree of the tab shown. */
  readonly current: boolean
}

/** The work trees as the sidebar has them: still read, unreadable, or read. */
export type WorktreesState =
  | { readonly kind: "reading" }
  | { readonly kind: "failed" }
  | { readonly kind: "read"; readonly worktrees: readonly WorktreeEntry[] }

/**
 * The rows of the work trees git lists, the main one first; `shown` is the
 * root of the tab shown.
 */
export function worktreeEntries(
  worktrees: readonly Worktree[],
  shown: Worktree["path"]
): readonly WorktreeEntry[] {
  const [first] = worktrees
  if (first === undefined) {
    return []
  }
  return worktrees.map(({ path, branch }) => ({
    path,
    name: folderNameOf(path),
    branch,
    main: path === first.path,
    mainPath: first.path,
    current: path === shown,
  }))
}

/** The parents the reader opened or closed, by id; the others stand as they start. */
export type Folds = ReadonlyMap<string, boolean>

/** One row of the tree, flattened. */
export type TreeRow =
  | {
      readonly kind: "parent"
      readonly parent: ParentKind
      readonly id: string
      readonly level: number
      readonly label: string
      readonly expanded: boolean
      /** How many branches or work trees it holds; null until they are read. */
      readonly count: number | null
    }
  | {
      readonly kind: "local"
      readonly id: string
      readonly level: number
      readonly label: string
      readonly branch: LocalBranch
    }
  | {
      readonly kind: "remote"
      readonly id: string
      readonly level: number
      readonly label: string
      readonly branch: RemoteBranch
    }
  | {
      readonly kind: "worktree"
      readonly id: string
      readonly level: number
      readonly label: string
      readonly worktree: WorktreeEntry
    }
  | {
      /** Stands for the work trees while they are read, or unreadable. */
      readonly kind: "worktrees-notice"
      readonly id: string
      readonly level: number
      readonly label: string
      readonly notice: "reading" | "failed"
    }

/** A row of a branch, local or remote. */
export type BranchRow = Extract<
  TreeRow,
  { readonly kind: "local" } | { readonly kind: "remote" }
>

/** A row of a work tree. */
export type WorktreeRow = Extract<TreeRow, { readonly kind: "worktree" }>

export interface SectionLabels {
  readonly local: string
  readonly worktrees: string
  readonly remote: string
  readonly worktreesReading: string
  readonly worktreesFailed: string
}

/** Whether a parent is open, given how it starts. */
type IsOpen = (id: string, startsOpen: boolean) => boolean

interface FolderWalk<Leaf> {
  /** What the folders' ids start with: their section or remote. */
  readonly scope: string
  readonly foldersStartOpen: boolean
  readonly isOpen: IsOpen
  readonly leafRow: (label: string, leaf: Leaf, level: number) => TreeRow
}

function leafCount<Leaf>(nodes: readonly BranchTreeNode<Leaf>[]): number {
  return nodes.reduce(
    (count, node) =>
      count + (node.kind === "branch" ? 1 : leafCount(node.children)),
    0
  )
}

function folderRows<Leaf>(
  nodes: readonly BranchTreeNode<Leaf>[],
  level: number,
  walk: FolderWalk<Leaf>
): readonly TreeRow[] {
  return nodes.flatMap((node): readonly TreeRow[] => {
    if (node.kind === "branch") {
      return [walk.leafRow(node.label, node.leaf, level)]
    }
    const id = `${walk.scope}/folder:${node.path}`
    return [
      {
        kind: "parent",
        parent: "folder",
        id,
        level,
        label: node.label,
        expanded: walk.isOpen(id, walk.foldersStartOpen),
        count: leafCount(node.children),
      },
      ...folderRows(node.children, level + 1, walk),
    ]
  })
}

/**
 * The Worktrees group: shown only when the repository has linked work
 * trees, as Remote shows only with remote branches. While they are read,
 * or when they could not be, one row says so, unless a filter is typed.
 * A filter keeps the work trees whose folder or branch it matches.
 */
function worktreeRows(
  state: WorktreesState,
  filter: string,
  isOpen: IsOpen,
  labels: SectionLabels
): readonly TreeRow[] {
  const filtering = filter.trim() !== ""
  const id = "worktrees"
  const section = (count: number | null): TreeRow => ({
    kind: "parent",
    parent: "worktrees-section",
    id,
    level: 1,
    label: labels.worktrees,
    expanded: isOpen(id, true),
    count,
  })
  if (state.kind !== "read") {
    if (filtering) {
      return []
    }
    const notice: TreeRow = {
      kind: "worktrees-notice",
      id: "worktrees:notice",
      level: 2,
      label:
        state.kind === "reading"
          ? labels.worktreesReading
          : labels.worktreesFailed,
      notice: state.kind,
    }
    return [section(null), notice]
  }
  if (state.worktrees.length <= 1) {
    return []
  }
  const shown = state.worktrees.filter(
    ({ name, branch }) =>
      matchesFilter(name, filter) ||
      (branch !== null && matchesFilter(branch, filter))
  )
  if (shown.length === 0) {
    return []
  }
  return [
    section(shown.length),
    ...shown.map((worktree): TreeRow => ({
      kind: "worktree",
      id: `worktree:${worktree.path}`,
      level: 2,
      label: worktree.name,
      worktree,
    })),
  ]
}

/**
 * Every row of the tree, those under a closed parent included: Local, then
 * the work trees, then Remote by remote, branches in folders by prefix. A
 * remote's folders start closed, since it holds everyone's branches; the
 * rest starts open. A filter keeps only the branches and work trees it
 * matches, every parent open, and drops empty sections.
 */
export function treeRows(
  list: BranchList,
  worktrees: WorktreesState,
  filter: string,
  folds: Folds,
  labels: SectionLabels
): readonly TreeRow[] {
  const filtering = filter.trim() !== ""
  const isOpen: IsOpen = (id, startsOpen) =>
    filtering || (folds.get(id) ?? startsOpen)
  const rows: TreeRow[] = []
  const local = list.local.filter(({ name }) => matchesFilter(name, filter))
  const remote = list.remote.filter((branch) =>
    matchesFilter(remoteBranchLabel(branch), filter)
  )

  if (local.length > 0 || !filtering) {
    const id = "local"
    rows.push(
      {
        kind: "parent",
        parent: "local-section",
        id,
        level: 1,
        label: labels.local,
        expanded: isOpen(id, true),
        count: local.length,
      },
      ...folderRows(
        branchTree(local, ({ name }) => name),
        2,
        {
          scope: id,
          foldersStartOpen: true,
          isOpen,
          leafRow: (label, branch, level) => ({
            kind: "local",
            id: `local:${branch.name}`,
            level,
            label,
            branch,
          }),
        }
      )
    )
  }
  rows.push(...worktreeRows(worktrees, filter, isOpen, labels))
  if (remote.length > 0) {
    const id = "remote"
    rows.push({
      kind: "parent",
      parent: "remote-section",
      id,
      level: 1,
      label: labels.remote,
      expanded: isOpen(id, true),
      count: remote.length,
    })
    for (const group of remoteBranchesByRemote(remote)) {
      const groupId = `remote:${group.remote}`
      rows.push(
        {
          kind: "parent",
          parent: "remote",
          id: groupId,
          level: 2,
          label: group.remote,
          expanded: isOpen(groupId, true),
          count: group.branches.length,
        },
        ...folderRows(
          branchTree(group.branches, ({ name }) => name),
          3,
          {
            scope: groupId,
            foldersStartOpen: false,
            isOpen,
            leafRow: (label, branch, level) => ({
              kind: "remote",
              id: `remote-branch:${remoteBranchLabel(branch)}`,
              level,
              label,
              branch,
            }),
          }
        )
      )
    }
  }
  return rows
}

/** The rows the keyboard walks: those under a closed parent left out. */
export function walkedRows(rows: readonly TreeRow[]): readonly TreeRow[] {
  const walked: TreeRow[] = []
  let closedLevel = Infinity
  for (const row of rows) {
    if (row.level > closedLevel) {
      continue
    }
    walked.push(row)
    closedLevel = row.kind === "parent" && !row.expanded ? row.level : Infinity
  }
  return walked
}

/** The row a row sits under, for Left: the nearest one a level up. */
export function parentRowOf(
  rows: readonly TreeRow[],
  index: number
): TreeRow | null {
  const level = rows[index]?.level ?? 1
  for (let candidate = index - 1; candidate >= 0; candidate -= 1) {
    const row = rows[candidate]
    if (row !== undefined && row.level < level) {
      return row
    }
  }
  return null
}

/** A row with the rows under it, as the tree nests them on screen. */
export interface TreeNode {
  readonly row: TreeRow
  readonly children: readonly TreeNode[]
}

/**
 * The rows nested under their parents by level: each row holds the rows
 * after it that sit deeper, up to the next one at its level or above.
 */
export function nestRows(rows: readonly TreeRow[]): readonly TreeNode[] {
  const nodes: TreeNode[] = []
  let index = 0
  while (index < rows.length) {
    const row = rows[index]
    if (row === undefined) {
      break
    }
    let end = index + 1
    while ((rows[end]?.level ?? 0) > row.level) {
      end += 1
    }
    nodes.push({ row, children: nestRows(rows.slice(index + 1, end)) })
    index = end
  }
  return nodes
}
