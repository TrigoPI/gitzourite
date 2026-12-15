import { z } from "zod"

/** `Signature` in src-tauri/src/git/commit.rs; `date` in Unix seconds. */
const signatureDto = z.object({
  name: z.string(),
  email: z.string(),
  date: z.number().int(),
})

export type SignatureDto = z.infer<typeof signatureDto>

/**
 * `HistoryRow` in src-tauri/src/git/history.rs: `CommitSummary` in
 * commit.rs, and what the row stands for.
 */
const commitSummaryDto = z.object({
  sha: z.string(),
  parents: z.array(z.string()),
  author: signatureDto,
  committer: signatureDto,
  subject: z.string(),
  kind: z.enum(["commit", "stash"]),
})

export type CommitSummaryDto = z.infer<typeof commitSummaryDto>

/** `HistoryPage` in src-tauri/src/git/history.rs. */
export const historyPageDto = z.object({
  commits: z.array(commitSummaryDto),
  hasMore: z.boolean(),
  matchCount: z.number().int().nullable(),
})

export type HistoryPageDto = z.infer<typeof historyPageDto>

/** `RepositoryRefs` in src-tauri/src/git/refs.rs. */
export const repositoryRefsDto = z.object({
  head: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("branch"), name: z.string(), sha: z.string() }),
    z.object({ kind: z.literal("detached"), sha: z.string() }),
    z.object({ kind: z.literal("unborn"), branch: z.string() }),
  ]),
  refs: z.array(
    z.discriminatedUnion("kind", [
      z.object({
        kind: z.literal("local-branch"),
        name: z.string(),
        target: z.string(),
        upstream: z.object({ remote: z.string(), name: z.string() }).nullable(),
      }),
      z.object({
        kind: z.literal("remote-branch"),
        name: z.string(),
        target: z.string(),
        remote: z.string(),
        branch: z.string(),
      }),
      z.object({
        kind: z.literal("tag"),
        name: z.string(),
        target: z.string(),
      }),
    ])
  ),
})

export type RepositoryRefsDto = z.infer<typeof repositoryRefsDto>

/** `ChangedFile` in src-tauri/src/git/changes.rs. */
export const changedFileDto = z.object({
  status: z.enum([
    "added",
    "modified",
    "deleted",
    "renamed",
    "copied",
    "type-changed",
  ]),
  path: z.string(),
  oldPath: z.string().nullable(),
  additions: z.number().int().nullable(),
  deletions: z.number().int().nullable(),
})

/** `CommitDetail` in src-tauri/src/git/commit.rs, files from changes.rs. */
export const commitDetailDto = z.object({
  sha: z.string(),
  parents: z.array(z.string()),
  author: signatureDto,
  committer: signatureDto,
  message: z.string(),
  files: z.array(changedFileDto),
})

export type CommitDetailDto = z.infer<typeof commitDetailDto>

/** `FileDiff` in src-tauri/src/git/diff.rs. */
export const fileDiffDto = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("binary") }),
  z.object({
    kind: z.literal("text"),
    hunks: z.array(
      z.object({
        header: z.string(),
        oldStart: z.number().int(),
        oldLines: z.number().int(),
        newStart: z.number().int(),
        newLines: z.number().int(),
        lines: z.array(
          z.object({
            kind: z.enum(["context", "addition", "deletion"]),
            content: z.string(),
            oldNumber: z.number().int().nullable(),
            newNumber: z.number().int().nullable(),
            noNewline: z.boolean(),
          })
        ),
      })
    ),
    truncated: z.boolean(),
  }),
])

export type FileDiffDto = z.infer<typeof fileDiffDto>

/**
 * The graph's width as the preferences file keeps it. Versioned, so a later
 * shape can tell an old file from a corrupt one. Zod numbers are finite.
 */
export const graphWidthDto = z.object({
  version: z.literal(1),
  width: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("auto") }),
    z.object({ kind: z.literal("set"), pixels: z.number().positive() }),
  ]),
})

export type GraphWidthDto = z.infer<typeof graphWidthDto>
