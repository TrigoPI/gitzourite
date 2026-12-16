import { GatewayError } from "@/shared/application"
import { assertNever, fail, succeed, type Result } from "@/shared/domain"

import type { GitHubSignIn } from "../../domain/credentials"
import {
  fullNameOf,
  type GitHubRepository,
} from "../../domain/github-repository"
import type {
  AllowedMergeMethods,
  MergedPullRequest,
  MergeMethod,
  MergeRefusal,
  MergeRequest,
} from "../../domain/merge"
import type {
  PullRequestDetail,
  PullRequestNumber,
} from "../../domain/pull-request"
import {
  mockSha,
  repositorySeedOf,
  scenarioNamed,
  type MockPullRequestSeed,
} from "./mock-pull-request-seed"

/** GitHub's words when a repository's settings disable a method. */
const DISALLOWED_METHOD_DETAILS: Readonly<Record<MergeMethod, string>> = {
  merge: "Merge commits are not allowed on this repository.",
  squash: "Squash merges are not allowed on this repository.",
  rebase: "Rebase merges are not allowed on this repository.",
}

/** A pull request on the fictional GitHub, as merges change it. */
interface MockPullRequest extends MockPullRequestSeed {
  /** Its branch already moved once on a merge. */
  readonly moved: boolean
}

/** A repository on the fictional GitHub. */
interface MockGitHubRepository {
  readonly allowed: AllowedMergeMethods
  pullRequests: readonly MockPullRequest[]
}

interface MockGitHubOptions {
  /** `gh` is logged in on the fictional machine. */
  readonly gh?: boolean
  /** A token was pasted into the Keychain. */
  readonly keychain?: boolean
}

/**
 * The fictional github.com, shared by the pull requests' mocks: who is
 * signed in, and each repository's pull requests, chosen by name through
 * `scenarioNamed`. A merge lands only here; the git world stays as it is
 * until a fetch would bring the merge, which the mocks do not simulate.
 */
export class MockGitHub {
  readonly #gh: boolean
  #keychain: boolean
  readonly #repositories = new Map<string, MockGitHubRepository>()

  /** Signed in with a pasted token, so forgetting it can be tried. */
  constructor({ gh = false, keychain = true }: MockGitHubOptions = {}) {
    this.#gh = gh
    this.#keychain = keychain
  }

  get signIn(): GitHubSignIn {
    if (this.#gh) {
      return { kind: "signed-in", source: "gh" }
    }
    return this.#keychain
      ? { kind: "signed-in", source: "keychain" }
      : { kind: "signed-out" }
  }

  keepToken(): void {
    this.#keychain = true
  }

  forgetToken(): void {
    this.#keychain = false
  }

  /**
   * The repository, as GitHub answers a signed-in call: `unauthorized`
   * without a token, `unavailable` for a failing one.
   */
  repository(repository: GitHubRepository): MockGitHubRepository {
    if (this.signIn.kind === "signed-out") {
      throw new GatewayError("unauthorized", { details: "Bad credentials" })
    }
    const scenario = scenarioNamed(repository.name)
    if (scenario === "failing") {
      throw new GatewayError("unavailable", {
        details: "Could not resolve host: api.github.com",
      })
    }
    const fullName = fullNameOf(repository)
    const existing = this.#repositories.get(fullName)
    if (existing !== undefined) {
      return existing
    }
    const seed = repositorySeedOf(scenario)
    const created: MockGitHubRepository = {
      allowed: seed.allowed,
      pullRequests: seed.pullRequests.map((pullRequest) => ({
        ...pullRequest,
        moved: false,
      })),
    }
    this.#repositories.set(fullName, created)
    return created
  }

  /** One pull request, open or not; `not-found` for none. */
  pullRequest(
    repository: GitHubRepository,
    number: PullRequestNumber
  ): MockPullRequest {
    const found = this.repository(repository).pullRequests.find(
      ({ detail }) => detail.number === number
    )
    if (found === undefined) {
      throw new GatewayError("not-found", { details: "Not Found" })
    }
    return found
  }

  /** Merges as GitHub would, refusing what it refuses. */
  merge(
    repository: GitHubRepository,
    request: MergeRequest
  ): Result<MergedPullRequest, MergeRefusal> {
    const pullRequest = this.pullRequest(repository, request.number)
    const refusal = this.#refusalOf(repository, pullRequest, request)
    if (refusal !== null) {
      return fail(refusal)
    }
    const sha = mockSha(`${fullNameOf(repository)}#${request.number}:merge`)
    this.#replace(repository, {
      ...pullRequest,
      detail: { ...pullRequest.detail, state: "merged" },
    })
    return succeed({
      sha,
      sourceBranch: request.deleteSourceBranch === null ? "kept" : "deleted",
    })
  }

  #refusalOf(
    repository: GitHubRepository,
    pullRequest: MockPullRequest,
    request: MergeRequest
  ): MergeRefusal | null {
    const { detail } = pullRequest
    if (!this.repository(repository).allowed[request.method]) {
      return {
        kind: "method-not-allowed",
        details: DISALLOWED_METHOD_DETAILS[request.method],
      }
    }
    if (pullRequest.movesOnMerge && !pullRequest.moved) {
      this.#replace(repository, {
        ...pullRequest,
        moved: true,
        detail: { ...detail, headSha: mockSha(`${detail.headSha}:pushed`) },
      })
      return headMoved()
    }
    if (request.expectedHead !== detail.headSha) {
      return headMoved()
    }
    return refusalOfState(detail)
  }

  #replace(repository: GitHubRepository, pullRequest: MockPullRequest): void {
    const held = this.repository(repository)
    held.pullRequests = held.pullRequests.map((existing) =>
      existing.detail.number === pullRequest.detail.number
        ? pullRequest
        : existing
    )
  }
}

function headMoved(): MergeRefusal {
  return {
    kind: "head-moved",
    details: "Head branch was modified. Review and try the merge again.",
  }
}

const NOT_MERGEABLE = "Pull Request is not mergeable"

/** What GitHub says of a merge of a pull request in this state. */
function refusalOfState(detail: PullRequestDetail): MergeRefusal | null {
  if (detail.state !== "open") {
    return { kind: "not-mergeable", details: NOT_MERGEABLE }
  }
  switch (detail.mergeability) {
    case "clean":
    case "unstable":
      return null
    case "blocked":
    case "behind":
      return {
        kind: "branch-protected",
        details:
          detail.mergeability === "behind"
            ? "Head branch is not up to date with the base branch."
            : "At least 1 approving review is required by reviewers with write access.",
      }
    case "checking":
    case "conflicting":
    case "draft":
      return { kind: "not-mergeable", details: NOT_MERGEABLE }
    default:
      return assertNever(detail.mergeability)
  }
}
