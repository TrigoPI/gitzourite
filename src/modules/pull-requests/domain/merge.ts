import type { BranchName } from "@/modules/branches"
import type { CommitSha } from "@/modules/history"
import { assertNever, fail, succeed, type Result } from "@/shared/domain"

import type {
  PullRequestDetail,
  PullRequestNumber,
  PullRequestSummary,
} from "./pull-request"

/**
 * How GitHub lands a pull request: a merge commit, its changes squashed
 * into one commit, or its commits rebased onto the target one by one.
 */
export type MergeMethod = "merge" | "squash" | "rebase"

/** Every method, in the order the merge dialog and its menu list them. */
export const MERGE_METHODS: readonly MergeMethod[] = [
  "merge",
  "squash",
  "rebase",
]

/**
 * The methods that write a commit of their own, whose message the user
 * words. A rebase replays the pull request's commits as they are: GitHub
 * takes no message for it.
 */
export type WordedMergeMethod = Exclude<MergeMethod, "rebase">

export function isWordedMergeMethod(
  method: MergeMethod
): method is WordedMergeMethod {
  return method !== "rebase"
}

/** Which methods the repository's settings on GitHub allow. */
export type AllowedMergeMethods = Readonly<Record<MergeMethod, boolean>>

/**
 * The method the merge dialog starts on: the first the repository allows,
 * or null when it allows none.
 */
export function preferredMergeMethod(
  allowed: AllowedMergeMethods
): MergeMethod | null {
  return MERGE_METHODS.find((method) => allowed[method]) ?? null
}

/** The commit a merge makes: its first line, and the rest. */
export interface MergeMessage {
  readonly title: string
  readonly body: string
}

/**
 * The message the merge dialog starts with, as GitHub words its own: a
 * merge commit names the pull request and its branch, the title below it;
 * a squash takes the title, the number appended.
 */
export function defaultMergeMessage(
  pullRequest: Pick<PullRequestSummary, "number" | "title" | "source">,
  method: WordedMergeMethod
): MergeMessage {
  const { number, title, source } = pullRequest
  switch (method) {
    case "merge":
      return {
        title: `Merge pull request #${number} from ${source.branch}`,
        body: title,
      }
    case "squash":
      return { title: `${title} (#${number})`, body: "" }
    default:
      return assertNever(method)
  }
}

/**
 * The method the merge dialog is on: the one picked while the repository
 * allows it, else the preferred one (the settings may change under it).
 */
export function chosenMergeMethod(
  picked: MergeMethod | null,
  allowed: AllowedMergeMethods
): MergeMethod | null {
  return picked !== null && allowed[picked]
    ? picked
    : preferredMergeMethod(allowed)
}

/** What the user typed over the default message; null where untouched. */
export interface MergeMessageEdits {
  readonly title: string | null
  readonly body: string | null
}

/**
 * The message the merge dialog shows: each part the user edited as typed,
 * kept across a switch of method; each part untouched follows the method.
 */
export function editedMergeMessage(
  pullRequest: Pick<PullRequestSummary, "number" | "title" | "source">,
  method: WordedMergeMethod,
  edits: MergeMessageEdits
): MergeMessage {
  const preset = defaultMergeMessage(pullRequest, method)
  return {
    title: edits.title ?? preset.title,
    body: edits.body ?? preset.body,
  }
}

/**
 * How a pull request lands: a method that writes a commit carries its
 * message; a rebase carries none, having no commit of its own to word.
 */
export type MergeLanding =
  | { readonly method: WordedMergeMethod; readonly message: MergeMessage }
  | { readonly method: "rebase" }

/** What the user chose in the merge dialog. */
export type MergeChoice = MergeLanding & {
  /** Off unless the user ticks it. */
  readonly deleteSourceBranch: boolean
}

/**
 * A merge, as sent to GitHub. Its message, when its method has one, is
 * trimmed and its title never empty.
 */
export type MergeRequest = MergeLanding & {
  readonly number: PullRequestNumber
  /**
   * The head the user saw: GitHub refuses the merge if the branch moved
   * since, so nothing unseen is merged.
   */
  readonly expectedHead: CommitSha
  /** The source branch to delete once merged; null to keep it. */
  readonly deleteSourceBranch: BranchName | null
}

/** Why a merge cannot be asked for as chosen. */
export type MergeChoiceProblem = { readonly kind: "empty-title" }

/**
 * Whether the source branch may be deleted after the merge: never one
 * from a fork, which belongs to another repository.
 */
export function canDeleteSourceBranch(
  pullRequest: Pick<PullRequestSummary, "source">
): boolean {
  return !pullRequest.source.fromFork
}

/** The merge of `pullRequest` the user chose, ready for GitHub. */
export function mergeRequestOf(
  pullRequest: PullRequestDetail,
  choice: MergeChoice
): Result<MergeRequest, MergeChoiceProblem> {
  const landing = trimmedLanding(choice)
  if (landing === null) {
    return fail({ kind: "empty-title" })
  }
  const deletes =
    choice.deleteSourceBranch && canDeleteSourceBranch(pullRequest)
  return succeed({
    ...landing,
    number: pullRequest.number,
    expectedHead: pullRequest.headSha,
    deleteSourceBranch: deletes ? pullRequest.source.branch : null,
  })
}

/** The landing with its message trimmed; null when its title is blank. */
function trimmedLanding(landing: MergeLanding): MergeLanding | null {
  if (landing.method === "rebase") {
    return { method: landing.method }
  }
  const title = landing.message.title.trim()
  if (title === "") {
    return null
  }
  return {
    method: landing.method,
    message: { title, body: landing.message.body.trim() },
  }
}

/** What became of the source branch after a merge. */
export type SourceBranchFate =
  /** It was not asked to be deleted. */
  | "kept"
  /** It is deleted, or was already gone. */
  | "deleted"
  /**
   * GitHub refused to delete it (a protected branch, missing rights), or
   * could not be reached: the merge itself is done.
   */
  | "not-deleted"

/** A pull request GitHub merged. */
export interface MergedPullRequest {
  /** The commit the merge made on the target branch. */
  readonly sha: CommitSha
  readonly sourceBranch: SourceBranchFate
}

/** GitHub's own words, for the collapsible details. */
type Details = string | null

/** Why GitHub refused a merge, as an outcome the merge dialog explains. */
export type MergeRefusal =
  /** It conflicts with the target, is a draft, or is not mergeable yet. */
  | { readonly kind: "not-mergeable"; readonly details: Details }
  /** Someone pushed to the branch since it was read: review it again. */
  | { readonly kind: "head-moved"; readonly details: Details }
  /** The repository's settings disable this method. */
  | { readonly kind: "method-not-allowed"; readonly details: Details }
  /** A branch protection rule refuses it: a review or a check is missing. */
  | { readonly kind: "branch-protected"; readonly details: Details }
