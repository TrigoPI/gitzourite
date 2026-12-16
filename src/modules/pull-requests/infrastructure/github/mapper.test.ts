import { describe, expect, it } from "vitest"

import {
  allowedMethodsFromDto,
  checkFromRunDto,
  checkFromStatusDto,
  mergeabilityFromDto,
  mergeRefusalOf,
  nextPageOf,
  pullRequestFileFromDto,
  pullRequestSummaryFromDto,
  reviewFromDto,
  MalformedAnswer,
} from "./mapper"
import type { PullRequestSummaryDto } from "./dto"

const SUMMARY: PullRequestSummaryDto = {
  number: 7,
  title: "Add the sidebar",
  user: { login: "ada", avatar_url: "https://avatars.example/ada.png" },
  head: {
    ref: "feat/sidebar",
    sha: "a".repeat(40),
    repo: { full_name: "octo/hello" },
  },
  base: { ref: "main", sha: "b".repeat(40), repo: { full_name: "octo/hello" } },
  updated_at: "2026-03-05T10:00:00Z",
  html_url: "https://github.com/octo/hello/pull/7",
}

describe("pullRequestSummaryFromDto", () => {
  it("reads a branch of the repository itself", () => {
    expect(pullRequestSummaryFromDto(SUMMARY)).toMatchObject({
      source: { branch: "feat/sidebar", fromFork: false },
      draft: false,
    })
  })

  it("compares the repositories' names case-insensitively", () => {
    expect(
      pullRequestSummaryFromDto({
        ...SUMMARY,
        head: { ...SUMMARY.head, repo: { full_name: "Octo/Hello" } },
      }).source.fromFork
    ).toBe(false)
  })

  it("reads a fork's branch", () => {
    expect(
      pullRequestSummaryFromDto({
        ...SUMMARY,
        head: { ...SUMMARY.head, repo: { full_name: "lea/hello" } },
      }).source.fromFork
    ).toBe(true)
  })

  it("reads a branch of a deleted fork as a fork's", () => {
    expect(
      pullRequestSummaryFromDto({
        ...SUMMARY,
        head: { ...SUMMARY.head, repo: null },
      }).source.fromFork
    ).toBe(true)
  })

  it("reads a deleted author as none", () => {
    expect(pullRequestSummaryFromDto({ ...SUMMARY, user: null }).author).toBe(
      null
    )
  })

  it("refuses a branch name git would refuse", () => {
    expect(() =>
      pullRequestSummaryFromDto({
        ...SUMMARY,
        head: { ...SUMMARY.head, ref: "bad..name" },
      })
    ).toThrow(MalformedAnswer)
  })

  it("refuses a number that is no pull request's", () => {
    expect(() => pullRequestSummaryFromDto({ ...SUMMARY, number: 0 })).toThrow(
      MalformedAnswer
    )
  })
})

describe("mergeabilityFromDto", () => {
  it.each([
    [false, true, "clean", "clean"],
    [false, true, "has_hooks", "clean"],
    [false, true, "unstable", "unstable"],
    [false, true, "behind", "behind"],
    [false, true, "blocked", "blocked"],
    [false, false, "dirty", "conflicting"],
    [false, false, "blocked", "conflicting"],
    [false, null, "unknown", "checking"],
    [false, true, "unknown", "checking"],
    [true, true, "clean", "draft"],
    [false, true, "draft", "draft"],
    [false, true, "something_new", "blocked"],
  ] as const)(
    "reads draft %s, mergeable %s, state %s as %s",
    (draft, mergeable, state, expected) => {
      expect(
        mergeabilityFromDto({ draft, mergeable, mergeable_state: state })
      ).toBe(expected)
    }
  )
})

describe("checkFromRunDto", () => {
  it.each([
    ["queued", null, "pending"],
    ["in_progress", null, "pending"],
    ["completed", null, "pending"],
    ["completed", "success", "success"],
    ["completed", "failure", "failure"],
    ["completed", "timed_out", "failure"],
    ["completed", "action_required", "failure"],
    ["completed", "startup_failure", "failure"],
    ["completed", "cancelled", "cancelled"],
    ["completed", "skipped", "skipped"],
    ["completed", "neutral", "neutral"],
    ["completed", "stale", "neutral"],
  ] as const)("reads %s %s as %s", (status, conclusion, state) => {
    expect(
      checkFromRunDto({ name: "ci", status, conclusion, html_url: null })
    ).toEqual({ name: "ci", state, url: null })
  })
})

describe("checkFromStatusDto", () => {
  it.each([
    ["success", "success"],
    ["failure", "failure"],
    ["error", "failure"],
    ["pending", "pending"],
  ] as const)("reads %s as %s", (state, expected) => {
    expect(
      checkFromStatusDto({
        context: "deploy",
        state,
        target_url: "https://ci.example/1",
      })
    ).toEqual({ name: "deploy", state: expected, url: "https://ci.example/1" })
  })
})

describe("reviewFromDto", () => {
  it.each([
    ["APPROVED", "approved"],
    ["CHANGES_REQUESTED", "changes-requested"],
    ["COMMENTED", "commented"],
    ["DISMISSED", "dismissed"],
  ] as const)("reads %s as %s", (state, expected) => {
    expect(
      reviewFromDto({
        user: { login: "lea" },
        state,
        submitted_at: "2026-03-05T09:00:00Z",
      })
    ).toEqual({
      reviewer: "lea",
      state: expected,
      submittedAt: new Date("2026-03-05T09:00:00Z"),
    })
  })

  it("leaves out a review still pending", () => {
    expect(reviewFromDto({ user: { login: "lea" }, state: "PENDING" })).toBe(
      null
    )
  })

  it("leaves out a review whose author's account is gone", () => {
    expect(
      reviewFromDto({
        user: null,
        state: "APPROVED",
        submitted_at: "2026-03-05T09:00:00Z",
      })
    ).toBeNull()
  })
})

describe("pullRequestFileFromDto", () => {
  it("reads a removed file as deleted", () => {
    expect(
      pullRequestFileFromDto({
        filename: "old.css",
        status: "removed",
        additions: 0,
        deletions: 1,
        patch: "@@ -1 +0,0 @@\n-a",
      })
    ).toMatchObject({ status: "deleted", previousPath: null })
  })

  it("reads a change of mode as type-changed", () => {
    expect(
      pullRequestFileFromDto({
        filename: "scripts/release",
        status: "changed",
        additions: 0,
        deletions: 0,
      })
    ).toMatchObject({ status: "type-changed" })
  })

  it("keeps a renamed file's previous path", () => {
    expect(
      pullRequestFileFromDto({
        filename: "src/b.ts",
        previous_filename: "src/a.ts",
        status: "renamed",
        additions: 0,
        deletions: 0,
      })
    ).toMatchObject({
      path: "src/b.ts",
      previousPath: "src/a.ts",
      diff: { kind: "text", hunks: [], truncated: false },
    })
  })

  it("refuses a patch that is not a unified diff", () => {
    expect(() =>
      pullRequestFileFromDto({
        filename: "a.txt",
        status: "modified",
        additions: 1,
        deletions: 0,
        patch: "garbage",
      })
    ).toThrow(MalformedAnswer)
  })
})

describe("allowedMethodsFromDto", () => {
  it("reads each method the settings name", () => {
    expect(
      allowedMethodsFromDto({
        allow_merge_commit: false,
        allow_squash_merge: true,
        allow_rebase_merge: false,
      })
    ).toEqual({ merge: false, squash: true, rebase: false })
  })

  it("takes a method the settings do not name as allowed", () => {
    expect(allowedMethodsFromDto({ allow_rebase_merge: false })).toEqual({
      merge: true,
      squash: true,
      rebase: false,
    })
  })
})

describe("nextPageOf", () => {
  it("finds the next page among the links", () => {
    expect(
      nextPageOf(
        '<https://api.github.com/x?page=1>; rel="prev", <https://api.github.com/x?page=3>; rel="next", <https://api.github.com/x?page=9>; rel="last"'
      )
    ).toBe("https://api.github.com/x?page=3")
  })

  it("is null on the last page", () => {
    expect(
      nextPageOf(
        '<https://api.github.com/x?page=1>; rel="first", <https://api.github.com/x?page=2>; rel="prev"'
      )
    ).toBeNull()
  })

  it("is null without a Link header", () => {
    expect(nextPageOf(null)).toBeNull()
  })
})

describe("mergeRefusalOf", () => {
  it.each([
    [
      409,
      "Head branch was modified. Review and try the merge again.",
      "head-moved",
    ],
    [
      405,
      "Merge commits are not allowed on this repository.",
      "method-not-allowed",
    ],
    [
      405,
      "Squash merges are not allowed on this repository.",
      "method-not-allowed",
    ],
    [
      405,
      "At least 1 approving review is required by reviewers with write access.",
      "branch-protected",
    ],
    [405, 'Required status check "ci" is expected.', "branch-protected"],
    [405, "Repository rule violations found", "branch-protected"],
    [405, "Pull Request is not mergeable", "not-mergeable"],
    [405, null, "not-mergeable"],
    [422, "Validation Failed", "not-mergeable"],
  ] as const)("reads %d %j as %s", (status, message, kind) => {
    expect(mergeRefusalOf(status, message)).toEqual({ kind, details: message })
  })

  it.each([401, 403, 404, 500])("is no refusal for %d", (status) => {
    expect(mergeRefusalOf(status, "x")).toBeNull()
  })
})
