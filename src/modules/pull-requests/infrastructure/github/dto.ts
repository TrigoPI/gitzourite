import { z } from "zod"

// The GitHub REST API's answers, as https://docs.github.com/rest describes
// them, reduced to the fields read. Unknown fields are ignored; an enum
// GitHub may extend is read as a string and mapped with a fallback.

const userDto = z.object({
  login: z.string(),
  avatar_url: z.string(),
})

/** A branch end of a pull request; `repo` is null once a fork is deleted. */
const branchEndDto = z.object({
  ref: z.string(),
  sha: z.string(),
  repo: z.object({ full_name: z.string() }).nullable(),
})

/** `GET /repos/{owner}/{repo}/pulls`, one item. */
export const pullRequestSummaryDto = z.object({
  number: z.number(),
  title: z.string(),
  user: userDto.nullable(),
  head: branchEndDto,
  base: branchEndDto,
  draft: z.boolean().optional(),
  updated_at: z.iso.datetime({ offset: true }),
  html_url: z.string(),
})

export type PullRequestSummaryDto = z.infer<typeof pullRequestSummaryDto>

/** `GET /repos/{owner}/{repo}/pulls/{number}`. */
export const pullRequestDetailDto = pullRequestSummaryDto.extend({
  body: z.string().nullable(),
  state: z.enum(["open", "closed"]),
  merged: z.boolean(),
  /** Null while GitHub computes it. */
  mergeable: z.boolean().nullable(),
  mergeable_state: z.string(),
})

export type PullRequestDetailDto = z.infer<typeof pullRequestDetailDto>

/** `GET /repos/{owner}/{repo}/commits/{ref}/check-runs`. */
export const checkRunsDto = z.object({
  check_runs: z.array(
    z.object({
      name: z.string(),
      status: z.string(),
      conclusion: z.string().nullable(),
      html_url: z.string().nullable(),
    })
  ),
})

export type CheckRunDto = z.infer<typeof checkRunsDto>["check_runs"][number]

/** `GET /repos/{owner}/{repo}/commits/{ref}/status`: the latest per context. */
export const combinedStatusDto = z.object({
  statuses: z.array(
    z.object({
      context: z.string(),
      state: z.string(),
      target_url: z.string().nullable(),
    })
  ),
})

export type CommitStatusDto = z.infer<
  typeof combinedStatusDto
>["statuses"][number]

/** `GET /repos/{owner}/{repo}/pulls/{number}/reviews`, one item. */
export const reviewDto = z.object({
  user: z.object({ login: z.string() }).nullable(),
  state: z.string(),
  /** Absent on the viewer's own review still pending. */
  submitted_at: z.iso.datetime({ offset: true }).nullable().optional(),
})

export type ReviewDto = z.infer<typeof reviewDto>

/** `GET /repos/{owner}/{repo}/pulls/{number}/requested_reviewers`. */
export const requestedReviewersDto = z.object({
  users: z.array(z.object({ login: z.string() })),
  teams: z.array(z.object({ name: z.string() })),
})

export type RequestedReviewersDto = z.infer<typeof requestedReviewersDto>

/** `GET /repos/{owner}/{repo}/pulls/{number}/commits`, one item. */
export const pullRequestCommitDto = z.object({
  sha: z.string(),
  commit: z.object({
    message: z.string(),
    author: z.object({
      name: z.string(),
      date: z.iso.datetime({ offset: true }),
    }),
  }),
})

export type PullRequestCommitDto = z.infer<typeof pullRequestCommitDto>

/** `GET /repos/{owner}/{repo}/pulls/{number}/files`, one item. */
export const pullRequestFileDto = z.object({
  filename: z.string(),
  previous_filename: z.string().optional(),
  status: z.enum([
    "added",
    "removed",
    "modified",
    "renamed",
    "copied",
    "changed",
    "unchanged",
  ]),
  additions: z.number().int().nonnegative(),
  deletions: z.number().int().nonnegative(),
  /** Absent for a binary file, or one whose diff is too large. */
  patch: z.string().optional(),
})

export type PullRequestFileDto = z.infer<typeof pullRequestFileDto>

/**
 * `GET /repos/{owner}/{repo}`: the merge settings come only to those who
 * may push, and are taken as allowed when absent.
 */
export const repositorySettingsDto = z.object({
  allow_merge_commit: z.boolean().optional(),
  allow_squash_merge: z.boolean().optional(),
  allow_rebase_merge: z.boolean().optional(),
})

export type RepositorySettingsDto = z.infer<typeof repositorySettingsDto>

/** `PUT /repos/{owner}/{repo}/pulls/{number}/merge`, on success. */
export const mergedDto = z.object({
  sha: z.string(),
  merged: z.boolean(),
})
