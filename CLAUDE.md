# GitZourite

GitZourite is a desktop Git client in the spirit of GitKraken: a history graph, commits, branches, merges, cherry-picks and GitHub pull requests. It is a Tauri 2 app with a React 19 + TypeScript + Tailwind v4 + shadcn/ui front end (`base-nova` style, built on `@base-ui/react`). It has no backend of its own: it drives the system `git` CLI from Rust, and talks to the GitHub REST API for pull requests.

The folder layout and the coding rules follow Feelbat's `canopee-client`, adapted to a desktop app.

## Scope of V1

- History: graph of every ref (local branches, remote branches, tags), paged, filterable; commit detail (message, author, parents, changed files) and a unified diff per file.
- Repositories: open a local folder, clone from a URL, recent repositories, several repositories open as tabs. The tabs are reordered by dragging one sideways (Escape puts it back) or from the keyboard (the palette's and the File menu's Move tab left/right, Cmd+Option+Shift+Left/Right), and the order is kept with the rest of the workspace.
- Branches: checkout, create, delete (confirmed), fetch, push. In the sidebar, a remote's folders start closed and every section and folder says how many it holds. A branch with no upstream is pushed with `--set-upstream origin <branch>`. A rejected push may be retried with `--force-with-lease` only after an explicit confirmation naming the branch, and never on `main` or `master`.
- Automatic fetch: every 60 s, the repository of the active tab is fetched silently (all remotes, with prune), only while the window is visible, never while another fetch runs nor without a remote. A failure says nothing and is not retried sooner; a success reads the branches and the graph again. The toolbar's Fetch shows it running.
- Working copy: status, stage/unstage per file, stage all, commit (summary + description), amend the last commit. The state is re-read after each operation, when the window regains focus, on Refresh, and by a debounced file-system watcher on the working tree and `.git/`.
- Integration:
  - Merge a branch into the current one through one dialog: merge commit (`--no-ff`), squash (message editable), or fast-forward (offered only when possible).
  - Pull: the toolbar Pull updates the current branch from its upstream (merge, rebase or fast-forward only); "Pull origin/Y into X" from a branch's context menu. When X is not checked out, only a fast-forward is possible without checking it out.
  - Cherry-pick one or several commits onto the current branch, applied in chronological order; `-x` is an opt-in checkbox.
  - Conflicts: detect the conflicted state, list the conflicted files, open them in the external editor, mark resolved, Continue or Abort. No built-in merge editor in V1.
- Tags: a sidebar section lists the local tags (origin's are not listed). A tag's menu, in the sidebar or on its commit in the graph, deletes it locally (`git tag -d`), on `origin` (`git push --delete`, only once `ls-remote` shows origin holds it), or both (origin first), each confirmed naming the tag and where it goes.
- Stash: the toolbar's Stash stashes every change at once, untracked files included (`git stash push --include-untracked`); Pop pops the newest stash listed. A sidebar section lists the stashes (`stash@{n}` and the message); a stash's menu, in the sidebar or on its row in the graph, applies, pops or drops it, a drop confirmed naming the stash. In the graph each stash is a row of its own in date order, on its own lane, with a dashed node and a dashed edge to its base; the commits git makes for its index and untracked files never show, and a search never matches a stash. Selected, its detail panel shows the message, the base, the date, the actions and its files (untracked ones included) with the same diff viewer. A stash is always named by its commit id, never by `stash@{n}`, which shifts. An apply or a pop that conflicts keeps the stash and lands in the conflicts flow.
- Background: closing the window only hides it, tabs and state kept, as Mail or Slack do; the Dock icon shows it again, and Quit (Cmd+Q) ends the app.
- Menu bar: the app's actions are in the system's menu bar, in the app's language and kept in step with its state: File (open, clone, recent repositories, close the tab), Edit and Window (the system's own), View (command palette, theme, language, full screen), Repository (refresh, fetch, pull and its modes, push, commit, stage, stash, discard), Branch (create, checkout, rename, upstream, merge, and what ends a stopped operation) and History (filter, go to HEAD, work in progress, remote branches, tags). What can do nothing now is greyed, never hidden.
- Pull requests (GitHub only in V1): the repository is derived from the `origin` remote. List open PRs in the sidebar; a PR's detail shows title, author, source and target branches, description (markdown), CI checks, review status, mergeability, commits and changed files (with the same diff viewer). Read only: comments and reviews are V2. Merge a PR as a merge commit, a squash or a rebase, chosen in the merge dialog or from the merge button's menu (methods the GitHub repository disables are greyed out), with an editable message pre-filled from the title and number for a merge commit or a squash (a rebase takes none), and an opt-in "delete the remote branch" checkbox, unchecked by default.

Out of V1: GitLab, creating or pushing tags and listing origin's, undo/redo, hunk or line staging, PR comments and reviews, Windows and Linux builds (nothing macOS-only is written, but only macOS is built and checked).

## Workflow

- No tickets for this project. Work is split into one branch per feature (`chore/scaffold`, `feat/history`, …), merged locally into `main`. Each step that stands alone lands as its own commit.
- The remote is `origin` (GitHub, `TrigoPI/gitzourite`); `main` tracks `origin/main`. Feature branches stay local and are merged into `main`. Never push unless the user asks.
- Large steps are written by sub-agents, one step at a time, and verified by the main session with the Completion Gate below.

## Toolchain

- pnpm, a standalone project (not a monorepo). Prettier: no semicolons, double quotes (`.prettierrc`).
- Rust comes from Homebrew's keg-only `rustup`: `cargo` lives in `$(brew --prefix rustup)/bin`, which must be on `PATH` for `tauri dev` and `tauri build`.
- `src-tauri/` holds the Rust side. The front end runs alone in a browser through `pnpm dev` with the mock adapters, so the UI can be built and tested without Rust.
- Adding a dependency, JS or Rust, needs the user's go-ahead. Agreed so far: the canopee stack, Tauri 2 and its official plugins (dialog, store, opener), `@tanstack/react-virtual`, `react-markdown` + `remark-gfm`, `notify` (file watcher) and `keyring` (macOS Keychain) on the Rust side.

## Architecture: Hexagonal Modules

No screen may know whether its data comes from Tauri, a mock, or something that does not exist yet. Replacing a transport means writing one adapter and changing one `case` in a composition file.

### Folder Layout

```
src/
  app/                    Bootstrap only: main.tsx, providers, router, query client, module registry
  composition/            config.ts (environment parsed once), container.ts, container-context.ts, container-provider.tsx
  modules/<context>/      One capability: repositories, history, branches, working-copy, integration, pull-requests, tags
    domain/               Entities, value objects, branded ids, pure rules, domain errors
    application/
      ports/              What the module needs from outside, in domain words, plus contract suites
      use-cases/          Orchestration that applies a rule; omitted when it would only forward
    infrastructure/
      tauri/              dto.ts (zod schemas), mapper.ts, tauri-<name>.ts (calls `invoke`)
      github/             GitHub REST adapter (pull-requests only)
      mock/               Deterministic in-memory adapter for development and tests
    ui/
      pages/  components/  hooks/   (hooks/query-keys.ts is the module's query key factory)
    locales/              fr.json, en.json
    composition.ts        The only file in the module that names a concrete adapter
    module.tsx            What the module registers: routes, navigation, palette entries
    index.ts              The module's public API; other modules import only from here
  shared/                 The same layers, only for what two or more modules really share
    domain/  application/  infrastructure/
    ui/                   components/ui (shadcn), components, hooks, lib, i18n, styles
src-tauri/
  src/
    git/                  Runs `git`, parses its output into serde structs; one file per capability
    github/               Token lookup (`gh auth token`, then the Keychain)
    commands.rs           The `#[tauri::command]` functions: thin, they call git/ or github/
    lib.rs  main.rs
```

Create a folder only when its first file exists.

### Dependency Rule

Dependencies point inward only, enforced by `no-restricted-imports` in `eslint.config.js`:

| Layer            | May import                                                                                      |
| ---------------- | ----------------------------------------------------------------------------------------------- |
| `domain`         | Its own module's `domain`, `shared/domain`, pure libraries. No React, no I/O, no zod, no Tauri. |
| `application`    | `domain`, `shared/application`, `shared/domain`. No React, no `infrastructure`.                 |
| `infrastructure` | `application` (to implement ports), `domain`, `shared/infrastructure`. Never `ui`.              |
| `ui`             | `application` and `domain` of its module, `shared/ui`, `composition/container-context`.         |
| `composition`    | Everything. It is the only place where an adapter meets its port.                               |

- `@tauri-apps/*` is imported only in `infrastructure/tauri/` and `shared/infrastructure/`.
- One module imports another only through that module's `index.ts`. No cycles between modules.

### Ports and Adapters

- Name a port after what the module needs, in domain words: `CommitHistory`, `WorkingCopy`, `BranchOperations`, `PullRequestHost`. Never after a transport.
- A port's signatures contain domain types only. A port method is async and fails by rejecting with a `GatewayError`.
- Keep each port narrow. Every port ships a contract suite, `ports/<port>.contract.ts`, run by every adapter's test.
- Parse everything from outside the program at the boundary with zod schemas in the adapter's `dto.ts`: `invoke` results, GitHub responses, stored settings. Map DTO to domain in a pure, tested `mapper.ts`.
- Turn transport failures into `GatewayError` in one place per transport (`shared/infrastructure/tauri-invoke.ts`, `shared/infrastructure/http-client.ts`).
- A `mock/` adapter is deterministic: seeded fictional repositories, an injected `Clock`, configurable latency, named scenarios (`nominal`, `conflict`, `empty`, `failing`) so every UI state can be seen without Tauri.

### The Rust Side

- Rust runs `git` with `std::process::Command` and an argument array. Never through a shell, never by formatting a command string. Every ref name, path or message from the UI is one argument, and refs are placed after `--` or validated with `git check-ref-format` where git would read them as options.
- Run git with `-C <repo>`, `LC_ALL=C`, `GIT_TERMINAL_PROMPT=0` and no pager, so output is parseable and a missing credential fails instead of hanging. Push, pull, fetch and clone use the user's own configuration (ssh-agent, credential helper); the app never asks for a git password.
- Machine-readable output only: `--porcelain=v2 -z`, `--format` with explicit separators, `-z` wherever paths appear.
- A failing git command returns a typed error (`{ kind, message }`, with kinds such as `not-a-repository`, `conflict`, `rejected`, `auth-failed`, `git-missing`, `failed`) that the Tauri adapter maps to `GatewayError` or to a domain `Result`.
- Parsing is pure and covered by `cargo test`; integration tests run real git in a temporary repository.
- The GitHub token comes from `gh auth token` when `gh` is installed, otherwise from a PAT the user pasted, stored in the macOS Keychain through `keyring`. It never goes to `.env`, `localStorage`, logs or URLs. The front end receives the token only to call the GitHub API (fetch from the webview to `api.github.com`), never stores it.

### Composition

- `composition/config.ts` parses `import.meta.env` once and throws on a bad value. The data source (`tauri` or `mock`) is chosen there: `mock` when the app does not run inside Tauri or when `VITE_DATA_SOURCE=mock`. No secret ever goes in a `VITE_*` value.
- Each module exports `create<Module>Services(config, overrides = {})`, whose one exhaustive `switch` on the data source is the only code that names an adapter. `composition/container.ts` assembles modules, one line per module.
- The UI reaches services through `useContainer()`, wrapped in the module's hooks.

### Server State and UI State

- Repository and GitHub data go through TanStack Query, from module hooks in `ui/hooks/`, with one query-key factory per module. A write invalidates through the factory.
- `GatewayError` is TanStack Query's registered `defaultError`.
- Recent repositories and open tabs persist through the Tauri store plugin behind a port, never `localStorage`.
- Other UI state stays in the component that owns it. No global client store without the user's agreement.
- No `useEffect` to fetch, derive state or sync two states. An effect synchronizes with something outside React: the watcher subscription, a timer, a DOM API.

## Strong Typing

- `strict` plus `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitOverride`, `noImplicitReturns`, `noPropertyAccessFromIndexSignature`. Never relax a flag.
- No `any`, no unchecked `as`, no non-null `!`, no `@ts-ignore`. Brand identifiers: `CommitSha`, `BranchName`, `RepositoryPath`, `PullRequestNumber`, constructed only by a parser.
- Model states with discriminated unions, closed by `assertNever`. Domain data is `readonly`. Exported `domain` and `application` functions declare their return type.
- Rust: no `unwrap()` or `expect()` outside tests; errors are typed with `thiserror`-style enums serialized for the front end.

## Errors

- Expected outcomes are values: a merge that stops on conflicts, a rejected push, a cherry-pick that conflicts return a `Result` whose error is a discriminated union. `throw` is for bugs and for `GatewayError` crossing into TanStack Query.
- `GatewayError` carries a discriminated `kind`. The UI maps each kind to a translated message and an action (retry, open settings). It never shows a raw stack trace; git's own stderr may be shown in a collapsible "details" area, since it is what a developer needs.
- Every route has an error boundary. Never swallow an error.

## Text

- Every user-facing string is translated, French and English, through i18next. French is the default, whatever the system's language, until the user chooses another, which is kept as the theme is; it is also the source: `fr.json` and `en.json` must have the same keys, checked both ways. Keys are typed from `fr.json`. Git vocabulary stays as developers say it (commit, branch, merge, push, pull, cherry-pick, rebase).
- Dates and numbers go through `Intl`, in the reader's language and time zone.

## UI

- Dark theme by default, light theme equal. Layout like GitKraken: a sidebar (local and remote branches, pull requests), the graph in the middle, the detail panel on the right, panels resizable with `react-resizable-panels`; a toolbar with Pull, Push, Branch, Fetch, Refresh.
- The graph is a hand-written SVG lane layout (pure, tested in `history/domain`), rendered in virtualized rows with `@tanstack/react-virtual`.
- shadcn first: use the primitives in `src/shared/ui/components/ui/`; install missing ones with `pnpm dlx shadcn@latest add <name>`. No raw `<button>`, `<input>`, `<dialog>` in feature code.
- Every state is designed: skeletons while loading, empty states with a next action, error states with retry. An action that takes time shows it runs and cannot be sent twice; a destructive action confirms in an `AlertDialog` naming what it destroys.
- No tooltips, and no native `title` attribute in their place: truncated text stays truncated, and an icon-only control carries an `aria-label`.
- Keyboard first: a command palette (Cmd+K) reaches every screen and useful action; dialogs trap and return focus.
- The menu bar is described in `app/use-menu-bar.ts`: each module exports a `use<Module>MenuBar` hook giving its entries, which call the same handlers as its buttons, and the shell alone orders them. macOS runs an entry's shortcut only when the window's own key listener (`app/app-layout.tsx`) leaves it, so a letter both serve runs once. An operation running does not grey its entry, so the automatic fetch does not redraw the bar.
- Markdown (PR descriptions) renders through `react-markdown` + `remark-gfm` with raw HTML disabled. No `dangerouslySetInnerHTML`.

## Code Quality

- Logic lives where it can be tested without a DOM: `domain` and `application`, and pure Rust parsers.
- One job per function and component. Domain names, no `data`/`item`/`temp`. No magic values. Comment the why.
- No leftovers: no `console.*`, `debugger`, commented-out code, `TODO`, `.skip`/`.only`, or disabled lint rules without a reason.
- No dead code: every file, export, locale key and dependency has a live consumer. shadcn primitives are exempt until the first feature ships.
- Every behavior change ships with tests that assert behavior. A bug fix starts with a failing test.

## Testing

- Vitest with Testing Library and `user-event` in jsdom; a test sits next to its file. UI tests render with a container built from mock adapters and query by role and accessible name.
- Adapters run their port's contract suite. The Tauri adapter is tested with `@tauri-apps/api/mocks` (`mockIPC`), including a malformed payload that must end in `GatewayError` of kind `invalid-response`.
- Rust: `cargo test` covers the parsers on recorded git output and runs real git in temporary repositories.

## Completion Gate

All of these must be clean before a change is complete. Report the exact commands and their results; name any skipped gate with the reason.

- `pnpm typecheck`
- `pnpm lint`
- `pnpm test`
- `pnpm build`
- `cargo test` and `cargo clippy -- -D warnings` in `src-tauri/` (with `$(brew --prefix rustup)/bin` on `PATH`)
- The dead-code check: grep each symbol, file and locale key touched or made obsolete.
- UI work is looked at in the running app (`pnpm dev` with mocks, or `pnpm tauri dev`), in dark and light, and with the keyboard.
