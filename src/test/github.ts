import type { Fetch } from "@/shared/infrastructure/http-client"

/** The token the fake GitHub accepts; any other is refused with a 401. */
export const FAKE_GITHUB_TOKEN = "ghp_fakeGitHubToken"

/** The repository the fake holds pull requests in, and one without any. */
export const FAKE_OWNER = "octo"
export const FAKE_NAME = "gitzourite"
export const FAKE_EMPTY_NAME = "vide"

/** Every sha the fake shows: the n-th, 40 hex digits. */
export function fakeSha(seed: number): string {
  return seed.toString(16).padStart(40, "0")
}

/** What the fake knows of one pull request. */
interface FakePullRequest {
  readonly number: number
  readonly title: string
  readonly headRef: string
  readonly headSha: string
  readonly fromFork: boolean
  readonly mergeable: boolean | null
  readonly mergeableState: string
  readonly updatedAt: string
}

const PULL_REQUESTS: readonly FakePullRequest[] = [
  {
    number: 7,
    title: "Add the pull request sidebar",
    headRef: "feat/sidebar",
    headSha: fakeSha(7),
    fromFork: false,
    mergeable: true,
    mergeableState: "clean",
    updatedAt: "2026-03-05T10:00:00Z",
  },
  {
    number: 8,
    title: "Rework the diff viewer",
    headRef: "feat/diff",
    headSha: fakeSha(8),
    fromFork: false,
    mergeable: false,
    mergeableState: "dirty",
    updatedAt: "2026-03-04T10:00:00Z",
  },
  {
    number: 9,
    title: "Translate the settings",
    headRef: "i18n/settings",
    headSha: fakeSha(9),
    fromFork: true,
    mergeable: true,
    mergeableState: "blocked",
    updatedAt: "2026-03-03T10:00:00Z",
  },
]

/** The fake's pages hold this many items, so a list spans two pages. */
const FAKE_PAGE_SIZE = 2

/** A request the fake received. */
interface FakeGitHubRequest {
  readonly method: string
  /** The path and query, as sent. */
  readonly target: string
  readonly headers: Readonly<Record<string, string>>
  readonly body: unknown
}

export interface FakeGitHubOptions {
  /** What the repository's settings allow. */
  readonly allowMergeCommit?: boolean
  readonly allowSquashMerge?: boolean
  readonly allowRebaseMerge?: boolean
  /** Replaces the answer to the requests whose path holds the key. */
  readonly overrides?: Readonly<Record<string, () => Response>>
}

interface FakeGitHub {
  readonly fetch: Fetch
  readonly requests: readonly FakeGitHubRequest[]
}

function json(
  body: unknown,
  status = 200,
  headers: Readonly<Record<string, string>> = {}
) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  })
}

function message(status: number, text: string): Response {
  return json({ message: text }, status)
}

const REPOSITORY = `${FAKE_OWNER}/${FAKE_NAME}`
const API = "https://api.github.com"

function pullRequestDto(pullRequest: FakePullRequest) {
  return {
    number: pullRequest.number,
    title: pullRequest.title,
    user: { login: "ada", avatar_url: "https://avatars.example/ada.png" },
    head: {
      ref: pullRequest.headRef,
      sha: pullRequest.headSha,
      repo: {
        full_name: pullRequest.fromFork ? `lea/${FAKE_NAME}` : REPOSITORY,
      },
    },
    base: { ref: "main", sha: fakeSha(1), repo: { full_name: REPOSITORY } },
    draft: false,
    updated_at: pullRequest.updatedAt,
    html_url: `https://github.com/${REPOSITORY}/pull/${pullRequest.number}`,
    body: "Adds **it**.",
    state: "open",
    merged: false,
    mergeable: pullRequest.mergeable,
    mergeable_state: pullRequest.mergeableState,
  }
}

/** One page of `items`, with the Link header GitHub sends. */
function page(url: URL, items: readonly unknown[]): Response {
  const number = Number(url.searchParams.get("page") ?? "1")
  const start = (number - 1) * FAKE_PAGE_SIZE
  const headers: Record<string, string> = {}
  if (start + FAKE_PAGE_SIZE < items.length) {
    const next = new URL(url)
    next.searchParams.set("page", String(number + 1))
    headers["Link"] = `<${next.href}>; rel="next", <${next.href}>; rel="last"`
  }
  return json(items.slice(start, start + FAKE_PAGE_SIZE), 200, headers)
}

const CHECK_RUNS = {
  total_count: 1,
  check_runs: [
    {
      name: "build",
      status: "completed",
      conclusion: "success",
      html_url: "https://github.com/octo/gitzourite/runs/1",
    },
  ],
}

const COMBINED_STATUS = {
  statuses: [
    {
      context: "deploy/preview",
      state: "pending",
      target_url: null,
    },
  ],
}

const REVIEWS = [
  {
    user: { login: "lea" },
    state: "APPROVED",
    submitted_at: "2026-03-05T09:00:00Z",
  },
  { user: { login: "ada" }, state: "PENDING" },
]

const REQUESTED = { users: [{ login: "noah" }], teams: [{ name: "Design" }] }

const COMMITS = [1, 2, 3].map((index) => ({
  sha: fakeSha(100 + index),
  commit: {
    message: `Step ${index}\n\nDetails.`,
    author: { name: "Ada", date: `2026-03-0${index}T10:00:00Z` },
  },
}))

const FILES = [
  {
    filename: "src/sidebar.tsx",
    status: "modified",
    additions: 1,
    deletions: 1,
    patch: "@@ -1 +1 @@\n-old\n+new",
  },
  {
    filename: "public/logo.png",
    status: "added",
    additions: 0,
    deletions: 0,
  },
]

/** The fake's merge: what GitHub answers to `PUT …/merge`. */
function merge(
  pullRequest: FakePullRequest,
  body: unknown,
  options: FakeGitHubOptions
): Response {
  const request = new Map<string, unknown>(
    typeof body === "object" && body !== null ? Object.entries(body) : []
  )
  const method = request.get("merge_method")
  if (method === "merge" && options.allowMergeCommit === false) {
    return message(405, "Merge commits are not allowed on this repository.")
  }
  if (method === "squash" && options.allowSquashMerge === false) {
    return message(405, "Squash merges are not allowed on this repository.")
  }
  if (method === "rebase" && options.allowRebaseMerge === false) {
    return message(405, "Rebase merges are not allowed on this repository.")
  }
  if (request.get("sha") !== pullRequest.headSha) {
    return message(
      409,
      "Head branch was modified. Review and try the merge again."
    )
  }
  switch (pullRequest.mergeableState) {
    case "clean":
      return json({
        sha: fakeSha(1000 + pullRequest.number),
        merged: true,
        message: "Pull Request successfully merged",
      })
    case "blocked":
      return message(
        405,
        "At least 1 approving review is required by reviewers with write access."
      )
    default:
      return message(405, "Pull Request is not mergeable")
  }
}

function parseJson(text: string): unknown {
  return JSON.parse(text) as unknown
}

/**
 * A GitHub REST API in memory, answering as api.github.com does for the
 * calls the pull-requests adapters make, in pages of two, and recording
 * them.
 */
export function fakeGitHub(options: FakeGitHubOptions = {}): FakeGitHub {
  const requests: FakeGitHubRequest[] = []
  const branches = new Set(PULL_REQUESTS.map(({ headRef }) => headRef))

  const route = (method: string, url: URL, body: unknown): Response => {
    const path = decodeURIComponent(url.pathname)
    const override = Object.entries(options.overrides ?? {}).find(([key]) =>
      `${path}${url.search}`.includes(key)
    )
    if (override !== undefined) {
      return override[1]()
    }
    if (path === `/repos/${FAKE_OWNER}/${FAKE_EMPTY_NAME}/pulls`) {
      return page(url, [])
    }
    const prefix = `/repos/${REPOSITORY}`
    if (!path.startsWith(prefix)) {
      return message(404, "Not Found")
    }
    const rest = path.slice(prefix.length)
    if (rest === "" && method === "GET") {
      return json({
        full_name: REPOSITORY,
        ...(options.allowMergeCommit === undefined
          ? {}
          : { allow_merge_commit: options.allowMergeCommit }),
        ...(options.allowSquashMerge === undefined
          ? {}
          : { allow_squash_merge: options.allowSquashMerge }),
        ...(options.allowRebaseMerge === undefined
          ? {}
          : { allow_rebase_merge: options.allowRebaseMerge }),
      })
    }
    if (rest === "/pulls" && method === "GET") {
      return page(url, PULL_REQUESTS.map(pullRequestDto))
    }
    const ref = /^\/git\/refs\/heads\/(.+)$/.exec(rest)
    if (ref?.[1] !== undefined && method === "DELETE") {
      return branches.delete(ref[1])
        ? new Response(null, { status: 204 })
        : message(422, "Reference does not exist")
    }
    if (/^\/commits\/[0-9a-f]{40}\/check-runs$/.test(rest)) {
      return json(CHECK_RUNS)
    }
    if (/^\/commits\/[0-9a-f]{40}\/status$/.test(rest)) {
      return json(COMBINED_STATUS)
    }
    const pull = /^\/pulls\/(\d+)(\/[a-z_]+)?$/.exec(rest)
    const pullRequest = PULL_REQUESTS.find(
      ({ number }) => String(number) === pull?.[1]
    )
    if (pullRequest === undefined) {
      return message(404, "Not Found")
    }
    switch (`${method} ${pull?.[2] ?? ""}`) {
      case "GET ":
        return json(pullRequestDto(pullRequest))
      case "GET /reviews":
        return page(url, REVIEWS)
      case "GET /requested_reviewers":
        return json(REQUESTED)
      case "GET /commits":
        return page(url, COMMITS)
      case "GET /files":
        return page(url, FILES)
      case "PUT /merge":
        return merge(pullRequest, body, options)
      default:
        return message(404, "Not Found")
    }
  }

  const fetch: Fetch = (input, init) => {
    const url = new URL(input)
    const headers = Object.fromEntries(new Headers(init.headers).entries())
    const body = typeof init.body === "string" ? parseJson(init.body) : null
    const method = init.method ?? "GET"
    requests.push({
      method,
      target: `${url.pathname}${url.search}`,
      headers,
      body,
    })
    if (url.origin !== API) {
      return Promise.reject(new TypeError("Failed to fetch"))
    }
    if (headers["authorization"] !== `Bearer ${FAKE_GITHUB_TOKEN}`) {
      return Promise.resolve(message(401, "Bad credentials"))
    }
    return Promise.resolve(route(method, url, body))
  }

  return { fetch, requests }
}
