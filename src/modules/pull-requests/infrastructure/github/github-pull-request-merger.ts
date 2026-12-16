import type { BranchName } from "@/modules/branches"
import { GatewayError } from "@/shared/application"
import { fail, succeed, type Result } from "@/shared/domain"
import {
  failureMessageOf,
  gatewayErrorOfResponse,
  isSuccess,
  parseBody,
} from "@/shared/infrastructure/http-client"

import type { PullRequestMerger } from "../../application/ports/pull-request-merger"
import type { GitHubRepository } from "../../domain/github-repository"
import type {
  AllowedMergeMethods,
  MergedPullRequest,
  MergeLanding,
  MergeRefusal,
  MergeRequest,
  SourceBranchFate,
} from "../../domain/merge"
import { mergedDto, repositorySettingsDto } from "./dto"
import {
  escapedPath,
  pullRequestPath,
  repositoryPath,
  toDomain,
  type GitHubApi,
  type GitHubSession,
} from "./github-api"
import {
  allowedMethodsFromDto,
  mergedShaFromDto,
  mergeRefusalOf,
} from "./mapper"

// GitHub answers 422 "Reference does not exist" for a branch already gone.
const REFERENCE_GONE = 422

/** Merges pull requests through the GitHub REST API. */
export class GitHubPullRequestMerger implements PullRequestMerger {
  readonly #api: GitHubApi

  constructor(api: GitHubApi) {
    this.#api = api
  }

  async allowedMethods(
    repository: GitHubRepository
  ): Promise<AllowedMergeMethods> {
    const session = await this.#api.session()
    const dto = await session.read(
      repositoryPath(repository),
      repositorySettingsDto
    )
    return allowedMethodsFromDto(dto)
  }

  async merge(
    repository: GitHubRepository,
    request: MergeRequest
  ): Promise<Result<MergedPullRequest, MergeRefusal>> {
    const session = await this.#api.session()
    const response = await session.send(
      "PUT",
      `${pullRequestPath(repository, request.number)}/merge`,
      {
        ...messageFieldsOf(request),
        merge_method: request.method,
        // GitHub refuses with 409 if the head moved since the user saw it.
        sha: request.expectedHead,
      }
    )
    if (!isSuccess(response)) {
      const refusal = mergeRefusalOf(
        response.status,
        failureMessageOf(response)
      )
      if (refusal === null) {
        throw gatewayErrorOfResponse(response)
      }
      return fail(refusal)
    }
    const merged = parseBody(response, mergedDto)
    if (!merged.merged) {
      return fail({ kind: "not-mergeable", details: null })
    }
    const sha = toDomain(merged.sha, mergedShaFromDto)
    const sourceBranch =
      request.deleteSourceBranch === null
        ? "kept"
        : await deleteBranch(session, repository, request.deleteSourceBranch)
    return succeed({ sha, sourceBranch })
  }
}

/**
 * The commit's message, for a method that writes one; a rebase sends none,
 * GitHub having no commit of its own to word for it.
 */
function messageFieldsOf(
  landing: MergeLanding
): Readonly<Partial<Record<"commit_title" | "commit_message", string>>> {
  return landing.method === "rebase"
    ? {}
    : {
        commit_title: landing.message.title,
        commit_message: landing.message.body,
      }
}

/**
 * Deletes the merged branch. The merge is done whatever happens here, so a
 * refusal or an unreachable GitHub is told as `not-deleted`, not thrown.
 */
async function deleteBranch(
  session: GitHubSession,
  repository: GitHubRepository,
  branch: BranchName
): Promise<SourceBranchFate> {
  try {
    const response = await session.send(
      "DELETE",
      `${repositoryPath(repository)}/git/refs/heads/${escapedPath(branch)}`
    )
    return isSuccess(response) || response.status === REFERENCE_GONE
      ? "deleted"
      : "not-deleted"
  } catch (error: unknown) {
    if (error instanceof GatewayError) {
      return "not-deleted"
    }
    throw error
  }
}
