import { parseBranchName, type BranchName } from "@/modules/branches"
import { parseCommitSha, type CommitSha } from "@/modules/history"

import type {
  PullRequestCommit,
  PullRequestFile,
  PullRequestFileStatus,
} from "../../domain/changes"
import { summaryOf } from "../../domain/changes"
import type { Check, CheckState } from "../../domain/checks"
import type { AllowedMergeMethods, MergeRefusal } from "../../domain/merge"
import { fileDiffOf } from "../../domain/patch"
import {
  parsePullRequestNumber,
  type Mergeability,
  type PullRequestDetail,
  type PullRequestNumber,
  type PullRequestState,
  type PullRequestSummary,
} from "../../domain/pull-request"
import type { Review, Reviewer, ReviewState } from "../../domain/reviews"
import type {
  CheckRunDto,
  CommitStatusDto,
  PullRequestCommitDto,
  PullRequestDetailDto,
  PullRequestFileDto,
  PullRequestSummaryDto,
  RepositorySettingsDto,
  RequestedReviewersDto,
  ReviewDto,
} from "./dto"

/** GitHub described something the domain cannot hold. */
export class MalformedAnswer extends Error {
  override readonly name = "MalformedAnswer"
}

function sha(text: string): CommitSha {
  const parsed = parseCommitSha(text)
  if (parsed === null) {
    throw new MalformedAnswer(`Not a full commit id: ${text}`)
  }
  return parsed
}

function branch(text: string): BranchName {
  const parsed = parseBranchName(text)
  if (parsed === null) {
    throw new MalformedAnswer(`Not a branch name: ${text}`)
  }
  return parsed
}

function pullRequestNumber(value: number): PullRequestNumber {
  const parsed = parsePullRequestNumber(value)
  if (parsed === null) {
    throw new MalformedAnswer(`Not a pull request number: ${value}`)
  }
  return parsed
}

/**
 * Whether the source branch lives in another repository: a fork, or one
 * deleted since (GitHub then gives no repository).
 */
function isFromFork({ head, base }: PullRequestSummaryDto): boolean {
  if (head.repo === null || base.repo === null) {
    return true
  }
  // GitHub's names are case-insensitive.
  return head.repo.full_name.toLowerCase() !== base.repo.full_name.toLowerCase()
}

/** Throws MalformedAnswer for a number, a branch or a sha out of shape. */
export function pullRequestSummaryFromDto(
  dto: PullRequestSummaryDto
): PullRequestSummary {
  return {
    number: pullRequestNumber(dto.number),
    title: dto.title,
    author:
      dto.user === null
        ? null
        : { login: dto.user.login, avatarUrl: dto.user.avatar_url },
    source: { branch: branch(dto.head.ref), fromFork: isFromFork(dto) },
    target: branch(dto.base.ref),
    draft: dto.draft ?? false,
    updatedAt: new Date(dto.updated_at),
    htmlUrl: dto.html_url,
  }
}

/**
 * GitHub's `mergeable` and `mergeable_state` in one word. `mergeable` is
 * null while GitHub computes it; a state GitHub may add later is read as
 * blocked, so nothing unknown is offered to merge.
 */
export function mergeabilityFromDto(
  dto: Pick<PullRequestDetailDto, "draft" | "mergeable" | "mergeable_state">
): Mergeability {
  if (dto.draft === true || dto.mergeable_state === "draft") {
    return "draft"
  }
  if (dto.mergeable === null || dto.mergeable_state === "unknown") {
    return "checking"
  }
  if (!dto.mergeable || dto.mergeable_state === "dirty") {
    return "conflicting"
  }
  switch (dto.mergeable_state) {
    // `has_hooks`: clean, with pre-receive hooks that will run.
    case "clean":
    case "has_hooks":
      return "clean"
    case "unstable":
      return "unstable"
    case "behind":
      return "behind"
    default:
      return "blocked"
  }
}

function pullRequestStateOf(dto: PullRequestDetailDto): PullRequestState {
  return dto.merged ? "merged" : dto.state
}

export function pullRequestDetailFromDto(
  dto: PullRequestDetailDto
): PullRequestDetail {
  return {
    ...pullRequestSummaryFromDto(dto),
    body: dto.body === null || dto.body.trim() === "" ? null : dto.body,
    state: pullRequestStateOf(dto),
    headSha: sha(dto.head.sha),
    mergeability: mergeabilityFromDto(dto),
  }
}

/**
 * A check run's state. One still queued or running is pending; a conclusion
 * GitHub may add later reads as neutral, holding nothing up.
 */
function checkRunStateOf({ status, conclusion }: CheckRunDto): CheckState {
  if (status !== "completed" || conclusion === null) {
    return "pending"
  }
  switch (conclusion) {
    case "success":
      return "success"
    case "failure":
    case "timed_out":
    case "action_required":
    case "startup_failure":
      return "failure"
    case "cancelled":
      return "cancelled"
    case "skipped":
      return "skipped"
    default:
      // `neutral`, and `stale`: GitHub gave up waiting on it.
      return "neutral"
  }
}

export function checkFromRunDto(dto: CheckRunDto): Check {
  return { name: dto.name, state: checkRunStateOf(dto), url: dto.html_url }
}

/** A commit status's state; `error` fails like `failure`. */
function commitStatusStateOf({ state }: CommitStatusDto): CheckState {
  switch (state) {
    case "success":
      return "success"
    case "failure":
    case "error":
      return "failure"
    default:
      return "pending"
  }
}

export function checkFromStatusDto(dto: CommitStatusDto): Check {
  return {
    name: dto.context,
    state: commitStatusStateOf(dto),
    url: dto.target_url,
  }
}

function reviewStateOf(state: string): ReviewState | null {
  switch (state) {
    case "APPROVED":
      return "approved"
    case "CHANGES_REQUESTED":
      return "changes-requested"
    case "COMMENTED":
      return "commented"
    case "DISMISSED":
      return "dismissed"
    default:
      // `PENDING`: the viewer's own review, not submitted yet.
      return null
  }
}

/**
 * A submitted review; null for one still pending, or whose author's
 * account is gone: neither stands for anyone on the pull request.
 */
export function reviewFromDto(dto: ReviewDto): Review | null {
  const state = reviewStateOf(dto.state)
  const submittedAt = dto.submitted_at ?? null
  if (state === null || dto.user === null || submittedAt === null) {
    return null
  }
  return {
    reviewer: dto.user.login,
    state,
    submittedAt: new Date(submittedAt),
  }
}

export function requestedReviewersFromDto(
  dto: RequestedReviewersDto
): readonly Reviewer[] {
  return [
    ...dto.users.map(({ login }): Reviewer => ({ kind: "user", name: login })),
    ...dto.teams.map(({ name }): Reviewer => ({ kind: "team", name })),
  ]
}

export function pullRequestCommitFromDto(
  dto: PullRequestCommitDto
): PullRequestCommit {
  return {
    sha: sha(dto.sha),
    summary: summaryOf(dto.commit.message),
    authorName: dto.commit.author.name,
    date: new Date(dto.commit.author.date),
  }
}

function fileStatusOf(
  status: PullRequestFileDto["status"]
): PullRequestFileStatus {
  switch (status) {
    case "removed":
      return "deleted"
    // GitHub's word for a change of type or mode.
    case "changed":
      return "type-changed"
    default:
      return status
  }
}

/** Throws MalformedAnswer for a patch that is not a unified diff. */
export function pullRequestFileFromDto(
  dto: PullRequestFileDto
): PullRequestFile {
  const status = fileStatusOf(dto.status)
  const diff = fileDiffOf({
    status,
    patch: dto.patch ?? null,
    additions: dto.additions,
    deletions: dto.deletions,
  })
  if (diff === null) {
    throw new MalformedAnswer(`Not a unified diff: ${dto.filename}`)
  }
  return {
    path: dto.filename,
    previousPath: dto.previous_filename ?? null,
    status,
    additions: dto.additions,
    deletions: dto.deletions,
    diff,
  }
}

export function allowedMethodsFromDto(
  dto: RepositorySettingsDto
): AllowedMergeMethods {
  return {
    merge: dto.allow_merge_commit ?? true,
    squash: dto.allow_squash_merge ?? true,
    rebase: dto.allow_rebase_merge ?? true,
  }
}

export function mergedShaFromDto(text: string): CommitSha {
  return sha(text)
}

// `<https://api.github.com/…&page=2>; rel="next", <…>; rel="last"`.
const LINK = /<([^>]*)>\s*;\s*rel="([^"]*)"/g
const NEXT = "next"

/** The next page's URL a Link header names; null on the last page. */
export function nextPageOf(link: string | null): string | null {
  if (link === null) {
    return null
  }
  for (const [, url, relations] of link.matchAll(LINK)) {
    if (url !== undefined && relations?.split(" ").includes(NEXT) === true) {
      return url
    }
  }
  return null
}

const METHOD_NOT_ALLOWED = 405
const CONFLICT = 409
const UNPROCESSABLE = 422

// GitHub says why a merge is refused only in its message: "Merge commits
// are not allowed on this repository.", "At least 1 approving review is
// required…", "Required status check … is expected.", "Repository rule
// violations found".
const DISABLED_METHOD = /not allowed/i
const PROTECTION = /review|status check|protected|rule/i

/**
 * The refusal a failed merge's status and message tell, or null for a
 * failure that is no refusal of the merge (auth, network, not found).
 */
export function mergeRefusalOf(
  status: number,
  message: string | null
): MergeRefusal | null {
  const details = message
  switch (status) {
    case CONFLICT:
      // "Head branch was modified. Review and try the merge again."
      return { kind: "head-moved", details }
    case METHOD_NOT_ALLOWED:
      if (message !== null && DISABLED_METHOD.test(message)) {
        return { kind: "method-not-allowed", details }
      }
      if (message !== null && PROTECTION.test(message)) {
        return { kind: "branch-protected", details }
      }
      return { kind: "not-mergeable", details }
    case UNPROCESSABLE:
      return { kind: "not-mergeable", details }
    default:
      return null
  }
}
