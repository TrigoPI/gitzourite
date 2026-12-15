import { assertNever } from "@/shared/domain"

import {
  parseCommitSha,
  type CommitSha,
  type CommitSummary,
  type Signature,
} from "../../domain/commit"
import type { CommitDetail } from "../../domain/commit-detail"
import type { FileDiff } from "../../domain/file-diff"
import type { GraphWidth } from "../../domain/graph-width"
import type { HistoryPage } from "../../domain/history-query"
import type { HistoryHead, RepositoryRefs } from "../../domain/refs"
import type {
  CommitDetailDto,
  CommitSummaryDto,
  FileDiffDto,
  GraphWidthDto,
  HistoryPageDto,
  RepositoryRefsDto,
  SignatureDto,
} from "./dto"

/** A field Rust sent that the domain refuses, such as a malformed sha. */
export class MalformedAnswer extends Error {
  override readonly name = "MalformedAnswer"
}

const MILLISECONDS_PER_SECOND = 1000

function sha(text: string): CommitSha {
  const parsed = parseCommitSha(text)
  if (parsed === null) {
    throw new MalformedAnswer(`Rust sent a malformed sha: ${text}`)
  }
  return parsed
}

function signatureFromDto({ name, email, date }: SignatureDto): Signature {
  return { name, email, date: new Date(date * MILLISECONDS_PER_SECOND) }
}

function commitFromDto(dto: CommitSummaryDto): CommitSummary {
  return {
    sha: sha(dto.sha),
    parents: dto.parents.map(sha),
    author: signatureFromDto(dto.author),
    committer: signatureFromDto(dto.committer),
    subject: dto.subject,
    kind: dto.kind,
  }
}

/** Throws MalformedAnswer for a malformed sha. */
export function historyPageFromDto(dto: HistoryPageDto): HistoryPage {
  return {
    commits: dto.commits.map(commitFromDto),
    hasMore: dto.hasMore,
    matchCount: dto.matchCount,
  }
}

function headFromDto(head: RepositoryRefsDto["head"]): HistoryHead {
  switch (head.kind) {
    case "branch":
      return { kind: "branch", name: head.name, sha: sha(head.sha) }
    case "detached":
      return { kind: "detached", sha: sha(head.sha) }
    case "unborn":
      return head
    default:
      return assertNever(head)
  }
}

/** Throws MalformedAnswer for a malformed sha. */
export function refsFromDto(dto: RepositoryRefsDto): RepositoryRefs {
  return {
    head: headFromDto(dto.head),
    refs: dto.refs.map((ref) => ({ ...ref, target: sha(ref.target) })),
  }
}

/** Throws MalformedAnswer for a malformed sha. */
export function commitDetailFromDto(dto: CommitDetailDto): CommitDetail {
  return {
    sha: sha(dto.sha),
    parents: dto.parents.map(sha),
    author: signatureFromDto(dto.author),
    committer: signatureFromDto(dto.committer),
    message: dto.message,
    files: dto.files,
  }
}

/** The domain keeps each hunk's header; git's counts are already in it. */
export function fileDiffFromDto(dto: FileDiffDto): FileDiff {
  if (dto.kind === "binary") {
    return { kind: "binary" }
  }
  return {
    kind: "text",
    truncated: dto.truncated,
    hunks: dto.hunks.map(({ header, lines }) => ({ header, lines })),
  }
}

/** The kept width of the graph's column. */
export function graphWidthFromDto({ width }: GraphWidthDto): GraphWidth {
  switch (width.kind) {
    case "auto":
      return { kind: "auto" }
    case "set":
      return { kind: "set", pixels: width.pixels }
    default:
      return assertNever(width)
  }
}

export function graphWidthToDto(width: GraphWidth): GraphWidthDto {
  switch (width.kind) {
    case "auto":
      return { version: 1, width: { kind: "auto" } }
    case "set":
      return { version: 1, width: { kind: "set", pixels: width.pixels } }
    default:
      return assertNever(width)
  }
}
