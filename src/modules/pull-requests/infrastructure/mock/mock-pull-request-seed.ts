import { parseBranchName, type BranchName } from "@/modules/branches"
import { parseCommitSha, type CommitSha } from "@/modules/history"
import { assertNever } from "@/shared/domain"
import { freshSha } from "@/shared/infrastructure/mock/mock-commits"

import type { PullRequestCommit, PullRequestFile } from "../../domain/changes"
import type { Check } from "../../domain/checks"
import type { AllowedMergeMethods } from "../../domain/merge"
import { fileDiffOf, type PatchedFile } from "../../domain/patch"
import {
  parsePullRequestNumber,
  type Mergeability,
  type PullRequestDetail,
  type PullRequestNumber,
} from "../../domain/pull-request"
import type { Review, Reviewer } from "../../domain/reviews"

/**
 * How a fictional GitHub repository answers, so every state of the pull
 * requests can be seen in `pnpm dev`:
 * - `nominal`: open pull requests in every state of mergeability, checks
 *   and reviews, one from a fork;
 * - `conflict`: merges are refused, one for conflicts, one because its
 *   branch moves when merged; the repository allows squash merges only;
 * - `empty`: no open pull request;
 * - `failing`: GitHub cannot be reached.
 */
type MockPullRequestScenario = "nominal" | "conflict" | "empty" | "failing"

/** Which fictional repositories show which scenario; any other is empty. */
const SCENARIOS_BY_NAME: ReadonlyMap<string, MockPullRequestScenario> = new Map(
  [
    ["gitzourite", "nominal"],
    ["canopee", "conflict"],
    // Every network call of `lanterne` fails, as its fetch and push do.
    ["lanterne", "failing"],
  ]
)

export function scenarioNamed(name: string): MockPullRequestScenario {
  return SCENARIOS_BY_NAME.get(name) ?? "empty"
}

/** The owner of every fictional repository on GitHub. */
export const MOCK_GITHUB_OWNER = "vous"

/** A pull request as it starts on the fictional GitHub. */
export interface MockPullRequestSeed {
  readonly detail: PullRequestDetail
  readonly checks: readonly Check[]
  readonly reviews: readonly Review[]
  readonly requested: readonly Reviewer[]
  readonly commits: readonly PullRequestCommit[]
  readonly files: readonly PullRequestFile[]
  /** Someone pushes to its branch the first time it is merged. */
  readonly movesOnMerge: boolean
}

interface MockGitHubRepositorySeed {
  readonly allowed: AllowedMergeMethods
  readonly pullRequests: readonly MockPullRequestSeed[]
}

function seeded<Value>(value: Value | null, what: string): Value {
  if (value === null) {
    throw new Error(`The mock's ${what} is malformed`)
  }
  return value
}

export function mockSha(text: string): CommitSha {
  return seeded(parseCommitSha(freshSha(0, [], text)), "sha")
}

function branchNamed(name: string): BranchName {
  return seeded(parseBranchName(name), `branch ${name}`)
}

function numbered(value: number): PullRequestNumber {
  return seeded(parsePullRequestNumber(value), `number ${value}`)
}

// A morning of the fictional team's work, in UTC.
function at(hour: number, minute = 0): Date {
  return new Date(Date.UTC(2026, 2, 2, hour, minute))
}

function file(
  path: string,
  changed: PatchedFile,
  previousPath: string | null = null
): PullRequestFile {
  return {
    path,
    previousPath,
    status: changed.status,
    additions: changed.additions,
    deletions: changed.deletions,
    diff: seeded(fileDiffOf(changed), `patch of ${path}`),
  }
}

const SIDEBAR_FILES: readonly PullRequestFile[] = [
  file("src/modules/pull-requests/ui/components/pull-request-list.tsx", {
    status: "added",
    patch: [
      "@@ -0,0 +1,5 @@",
      '+import { useTranslation } from "react-i18next"',
      "+",
      "+export function PullRequestList() {",
      '+  const { t } = useTranslation("pullRequests")',
      "+}",
    ].join("\n"),
    additions: 5,
    deletions: 0,
  }),
  file("src/app/app-layout.tsx", {
    status: "modified",
    patch: [
      "@@ -12,4 +12,5 @@ export function AppLayout() {",
      "   return (",
      "     <Sidebar>",
      "       <BranchList />",
      "+      <PullRequestList />",
      "     </Sidebar>",
      "@@ -40,2 +41,2 @@ function Toolbar() {",
      "-  const width = 240",
      "+  const width = 280",
      "   return null",
    ].join("\n"),
    additions: 2,
    deletions: 1,
  }),
  file("public/pull-request.png", {
    status: "added",
    patch: null,
    additions: 0,
    deletions: 0,
  }),
  file(
    "src/shared/format-date.ts",
    { status: "renamed", patch: null, additions: 0, deletions: 0 },
    "src/lib/dates.ts"
  ),
]

const SMALL_FIX_FILES: readonly PullRequestFile[] = [
  file("src/shared/format-date.ts", {
    status: "modified",
    patch: [
      "@@ -1,3 +1,3 @@",
      " export function formatDate(date: Date): string {",
      "-  return date.toLocaleString()",
      '+  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(date)',
      " }",
      "\\ No newline at end of file",
    ].join("\n"),
    additions: 1,
    deletions: 1,
  }),
]

function commits(
  branch: string,
  summaries: readonly string[],
  author: string
): readonly PullRequestCommit[] {
  return summaries.map((summary, index) => ({
    sha: mockSha(`${branch}:${index}`),
    summary,
    authorName: author,
    date: at(7, index * 10),
  }))
}

function check(name: string, state: Check["state"]): Check {
  return {
    name,
    state,
    url: `https://ci.example.com/${encodeURIComponent(name)}`,
  }
}

const GREEN: readonly Check[] = [
  check("build", "success"),
  check("lint", "success"),
  check("test", "success"),
]

function user(login: string): Reviewer {
  return { kind: "user", name: login }
}

function review(
  reviewer: string,
  state: Review["state"],
  minute: number
): Review {
  return { reviewer, state, submittedAt: at(8, minute) }
}

/** What a seed leaves out takes these. */
interface SeedShape {
  readonly repository: string
  readonly number: number
  readonly title: string
  readonly author: string | null
  readonly branch: string
  readonly target?: string
  readonly fromFork?: boolean
  readonly draft?: boolean
  readonly updatedAt: Date
  readonly body?: string | null
  readonly mergeability: Mergeability
  readonly checks?: readonly Check[]
  readonly reviews?: readonly Review[]
  readonly requested?: readonly Reviewer[]
  readonly summaries?: readonly string[]
  readonly files?: readonly PullRequestFile[]
  readonly movesOnMerge?: boolean
}

function pullRequest(shape: SeedShape): MockPullRequestSeed {
  const fullName = `${MOCK_GITHUB_OWNER}/${shape.repository}`
  const authorName = shape.author ?? "Ancien compte"
  return {
    detail: {
      number: numbered(shape.number),
      title: shape.title,
      author:
        shape.author === null
          ? null
          : {
              login: shape.author,
              // A host that never resolves (RFC 2606): the avatar falls back to
              // the initial, and no real account sharing a fictional login is
              // fetched.
              avatarUrl: `https://avatars.example.invalid/${shape.author}`,
            },
      source: {
        branch: branchNamed(shape.branch),
        fromFork: shape.fromFork ?? false,
      },
      target: branchNamed(shape.target ?? "develop"),
      draft: shape.draft ?? false,
      updatedAt: shape.updatedAt,
      htmlUrl: `https://github.com/${fullName}/pull/${shape.number}`,
      body: shape.body ?? null,
      state: "open",
      headSha: mockSha(`${fullName}#${shape.number}`),
      mergeability: shape.mergeability,
    },
    checks: shape.checks ?? GREEN,
    reviews: shape.reviews ?? [],
    requested: shape.requested ?? [],
    commits: commits(
      shape.branch,
      shape.summaries ?? [shape.title],
      authorName
    ),
    files: shape.files ?? SMALL_FIX_FILES,
    movesOnMerge: shape.movesOnMerge ?? false,
  }
}

const NOMINAL: MockGitHubRepositorySeed = {
  allowed: { merge: true, squash: true, rebase: true },
  pullRequests: [
    pullRequest({
      repository: "gitzourite",
      number: 48,
      title: "Show pull requests in the sidebar",
      author: "camille-martin",
      branch: "feat/pull-requests",
      updatedAt: at(9, 30),
      body: [
        "Lists the open pull requests under the branches, as the [design notes](https://github.com/vous/gitzourite/discussions/12) say.",
        "",
        "- [x] list",
        "- [ ] detail",
        "",
        "| State | Shown |",
        "| --- | --- |",
        "| draft | yes |",
        "",
        "```ts",
        "const PAGE_SIZE = 100",
        "```",
      ].join("\n"),
      mergeability: "clean",
      reviews: [review("hugo-bernard", "approved", 5)],
      requested: [user("lea-dubois")],
      summaries: [
        "Add the pull request list",
        "Show each pull request's checks",
        "Translate the sidebar",
      ],
      files: SIDEBAR_FILES,
    }),
    pullRequest({
      repository: "gitzourite",
      number: 47,
      title: "Format dates with Intl in the commit detail",
      author: "lea-dubois",
      branch: "fix/dates",
      updatedAt: at(8, 10),
      mergeability: "unstable",
      checks: [
        check("build", "success"),
        check("e2e (safari)", "failure"),
        { name: "deploy/preview", state: "pending", url: null },
      ],
      reviews: [review("noah-petit", "commented", 2)],
      requested: [{ kind: "team", name: "Design" }],
    }),
    pullRequest({
      repository: "gitzourite",
      number: 45,
      title: "Rework the graph lanes",
      author: "hugo-bernard",
      branch: "feat/graphe-lanes",
      draft: true,
      updatedAt: at(7, 45),
      mergeability: "draft",
      checks: [check("build", "pending"), check("lint", "skipped")],
    }),
    pullRequest({
      repository: "gitzourite",
      number: 44,
      title: "Translate the settings dialog into German",
      author: "contributeur-externe",
      branch: "i18n/settings-de",
      fromFork: true,
      updatedAt: at(6, 20),
      mergeability: "blocked",
      reviews: [
        review("camille-martin", "approved", 1),
        review("camille-martin", "changes-requested", 15),
      ],
    }),
    pullRequest({
      repository: "gitzourite",
      number: 42,
      title: "Speed up the file watcher",
      author: "ines-moreau",
      branch: "feat/watcher",
      updatedAt: at(5, 5),
      mergeability: "behind",
      reviews: [review("hugo-bernard", "approved", 30)],
    }),
    pullRequest({
      repository: "gitzourite",
      number: 40,
      title: "Rework the diff viewer",
      author: "noah-petit",
      branch: "feat/diff-viewer",
      updatedAt: at(4, 0),
      mergeability: "conflicting",
      checks: [check("build", "failure"), check("deploy", "cancelled")],
    }),
    pullRequest({
      repository: "gitzourite",
      number: 39,
      title: "Bump the dependencies",
      author: null,
      branch: "chore/deps",
      updatedAt: at(3, 0),
      mergeability: "checking",
      checks: [],
    }),
  ],
}

const CONFLICT: MockGitHubRepositorySeed = {
  allowed: { merge: false, squash: true, rebase: false },
  pullRequests: [
    pullRequest({
      repository: "canopee",
      number: 12,
      title: "Add tabs to the toolbar",
      author: "camille-martin",
      branch: "feat/onglets-toolbar",
      updatedAt: at(9, 0),
      mergeability: "conflicting",
      requested: [user("hugo-bernard")],
    }),
    pullRequest({
      repository: "canopee",
      number: 11,
      title: "Keep the open tabs on restart",
      author: "ines-moreau",
      branch: "feat/onglets-persist",
      updatedAt: at(8, 0),
      mergeability: "clean",
      reviews: [review("lea-dubois", "approved", 40)],
      movesOnMerge: true,
    }),
  ],
}

const EMPTY: MockGitHubRepositorySeed = {
  allowed: { merge: true, squash: true, rebase: true },
  pullRequests: [],
}

/** How the fictional repository of a scenario starts; none when failing. */
export function repositorySeedOf(
  scenario: Exclude<MockPullRequestScenario, "failing">
): MockGitHubRepositorySeed {
  switch (scenario) {
    case "nominal":
      return NOMINAL
    case "conflict":
      return CONFLICT
    case "empty":
      return EMPTY
    default:
      return assertNever(scenario)
  }
}
