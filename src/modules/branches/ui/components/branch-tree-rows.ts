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

/** One row of the tree, flattened, as the keyboard walks it. */
export type TreeRow =
  | {
      readonly kind: "parent"
      readonly parent: ParentKind
      readonly id: string
      readonly level: number
      readonly label: string
      readonly expanded: boolean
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

interface Walk {
  readonly isOpen: (id: string) => boolean
  readonly rows: TreeRow[]
}

function walk<Leaf>(
  nodes: readonly BranchTreeNode<Leaf>[],
  scope: string,
  level: number,
  { isOpen, rows }: Walk,
  leafRow: (label: string, leaf: Leaf, level: number) => TreeRow
): void {
  for (const node of nodes) {
    if (node.kind === "branch") {
      rows.push(leafRow(node.label, node.leaf, level))
      continue
    }
    const id = `${scope}/folder:${node.path}`
    const expanded = isOpen(id)
    rows.push({
      kind: "parent",
      parent: "folder",
      id,
      level,
      label: node.label,
      expanded,
    })
    if (expanded) {
      walk(node.children, scope, level + 1, { isOpen, rows }, leafRow)
    }
  }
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
  isOpen: (id: string) => boolean,
  labels: SectionLabels
): readonly TreeRow[] {
  const filtering = filter.trim() !== ""
  const id = "worktrees"
  const section = (expanded: boolean): TreeRow => ({
    kind: "parent",
    parent: "worktrees-section",
    id,
    level: 1,
    label: labels.worktrees,
    expanded,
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
    return isOpen(id) ? [section(true), notice] : [section(false)]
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
  if (!isOpen(id)) {
    return [section(false)]
  }
  return [
    section(true),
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
 * The rows the tree shows: Local, then the work trees, then Remote by
 * remote, branches in folders by prefix, what is collapsed left out. A
 * filter keeps only the branches and work trees it matches, every folder
 * open, and drops empty sections.
 */
export function treeRows(
  list: BranchList,
  worktrees: WorktreesState,
  filter: string,
  collapsed: ReadonlySet<string>,
  labels: SectionLabels
): readonly TreeRow[] {
  const filtering = filter.trim() !== ""
  const isOpen = (id: string) => filtering || !collapsed.has(id)
  const rows: TreeRow[] = []
  const local = list.local.filter(({ name }) => matchesFilter(name, filter))
  const remote = list.remote.filter((branch) =>
    matchesFilter(remoteBranchLabel(branch), filter)
  )

  if (local.length > 0 || !filtering) {
    const id = "local"
    rows.push({
      kind: "parent",
      parent: "local-section",
      id,
      level: 1,
      label: labels.local,
      expanded: isOpen(id),
    })
    if (isOpen(id)) {
      walk(
        branchTree(local, ({ name }) => name),
        "local",
        2,
        { isOpen, rows },
        (label, branch, level) => ({
          kind: "local",
          id: `local:${branch.name}`,
          level,
          label,
          branch,
        })
      )
    }
  }
  rows.push(...worktreeRows(worktrees, filter, isOpen, labels))
  if (remote.length > 0 || (!filtering && list.remote.length > 0)) {
    const id = "remote"
    rows.push({
      kind: "parent",
      parent: "remote-section",
      id,
      level: 1,
      label: labels.remote,
      expanded: isOpen(id),
    })
    if (isOpen(id)) {
      for (const group of remoteBranchesByRemote(remote)) {
        const groupId = `remote:${group.remote}`
        rows.push({
          kind: "parent",
          parent: "remote",
          id: groupId,
          level: 2,
          label: group.remote,
          expanded: isOpen(groupId),
        })
        if (isOpen(groupId)) {
          walk(
            branchTree(group.branches, ({ name }) => name),
            groupId,
            3,
            { isOpen, rows },
            (label, branch, level) => ({
              kind: "remote",
              id: `remote-branch:${remoteBranchLabel(branch)}`,
              level,
              label,
              branch,
            })
          )
        }
      }
    }
  }
  return rows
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
