import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { CherryIcon } from "lucide-react"
import { createElement } from "react"
import { describe, expect, it, vi } from "vitest"

import {
  CommitMenuActionsContext,
  type CommitMenuActions,
} from "@/shared/ui/hooks/use-commit-menu-actions"
import { BranchCheckoutContext } from "@/shared/ui/hooks/use-branch-checkout"
import { HOVER_OPEN_DELAY_MS } from "@/shared/ui/lib/hover-delay"
import { giveElementsASize } from "@/test/history"

import {
  parseCommitSha,
  type CommitSha,
  type CommitSummary,
} from "../../domain/commit"
import type { BranchesAt, RefTip } from "../../domain/refs"
import { layoutGraph } from "../../domain/lane-layout"
import { CommitList, type NextPage } from "./commit-list"

const NO_NEXT_PAGE: NextPage = {
  exists: false,
  loading: false,
  failed: false,
  load: () => undefined,
}

function sha(digit: number): CommitSha {
  const parsed = parseCommitSha(String(digit).repeat(40))
  if (parsed === null) {
    throw new Error(`not a sha: ${String(digit)}`)
  }
  return parsed
}

function commit(digit: number): CommitSummary {
  const signature = {
    name: "Léa Dubois",
    email: "lea@example.com",
    date: new Date(Date.UTC(2025, 1, 5, 9, digit)),
  }
  return {
    sha: sha(digit),
    parents: [],
    author: signature,
    committer: signature,
    subject: `Commit ${String(digit)}`,
    kind: "commit",
  }
}

const COMMITS = [1, 2, 3, 4, 5].map(commit)

const WIP = {
  id: "wip",
  repository: "/Users/vous/Projets/canopee",
  inGraph: true,
  title: "// WIP",
  summary: "3 changed files",
  detailPanel: createElement("p", null, "staging"),
  menuLabel: "Work in progress actions",
  menuEntries: [],
}

describe("CommitList", () => {
  it("moves from the last row it asked for when keys outrun the selection", () => {
    giveElementsASize()
    const onSelect = vi.fn()
    // The selection comes back through the address a render later: until
    // then the list is still told the first commit is selected.
    render(
      <CommitList
        commits={COMMITS}
        layout={null}
        tips={new Map()}
        selected={sha(1)}
        onSelect={onSelect}
        focusRequest={null}
        nextPage={NO_NEXT_PAGE}
      />
    )
    const list = screen.getByRole("listbox")

    fireEvent.keyDown(list, { key: "ArrowDown" })
    fireEvent.keyDown(list, { key: "ArrowDown" })
    fireEvent.keyDown(list, { key: "ArrowDown" })

    expect(onSelect.mock.calls).toEqual([[sha(2)], [sha(3)], [sha(4)]])
  })

  it("keeps the last row asked for while the address shows an older one", () => {
    giveElementsASize()
    const onSelect = vi.fn()
    const props = {
      commits: COMMITS,
      layout: null,
      tips: new Map(),
      onSelect,
      focusRequest: null,
      nextPage: NO_NEXT_PAGE,
    }
    const { rerender } = render(<CommitList {...props} selected={sha(1)} />)
    fireEvent.keyDown(screen.getByRole("listbox"), { key: "ArrowDown" })
    fireEvent.keyDown(screen.getByRole("listbox"), { key: "ArrowDown" })
    // Only the first of the two navigations has landed.
    rerender(<CommitList {...props} selected={sha(2)} />)

    fireEvent.keyDown(screen.getByRole("listbox"), { key: "ArrowDown" })

    expect(onSelect).toHaveBeenLastCalledWith(sha(4))
  })

  it("forgets the burst once the address has caught up", () => {
    giveElementsASize()
    const onSelect = vi.fn()
    const props = {
      commits: COMMITS,
      layout: null,
      tips: new Map(),
      onSelect,
      focusRequest: null,
      nextPage: NO_NEXT_PAGE,
    }
    const { rerender } = render(<CommitList {...props} selected={sha(1)} />)
    fireEvent.keyDown(screen.getByRole("listbox"), { key: "ArrowDown" })
    fireEvent.keyDown(screen.getByRole("listbox"), { key: "ArrowDown" })
    rerender(<CommitList {...props} selected={sha(3)} />)
    // A parent link selects a commit the burst went through.
    rerender(<CommitList {...props} selected={sha(2)} />)

    fireEvent.keyDown(screen.getByRole("listbox"), { key: "ArrowDown" })

    expect(onSelect).toHaveBeenLastCalledWith(sha(3))
  })

  it("moves from a selection changed elsewhere", () => {
    giveElementsASize()
    const onSelect = vi.fn()
    const props = {
      commits: COMMITS,
      layout: null,
      tips: new Map(),
      onSelect,
      focusRequest: null,
      nextPage: NO_NEXT_PAGE,
    }
    const { rerender } = render(<CommitList {...props} selected={sha(1)} />)
    fireEvent.keyDown(screen.getByRole("listbox"), { key: "ArrowDown" })
    // A parent link in the detail panel selects another commit.
    rerender(<CommitList {...props} selected={sha(4)} />)

    fireEvent.keyDown(screen.getByRole("listbox"), { key: "ArrowUp" })

    expect(onSelect).toHaveBeenLastCalledWith(sha(3))
  })

  it("lists the pinned rows above the commits, as options of one list", () => {
    giveElementsASize()
    render(
      <CommitList
        commits={COMMITS}
        layout={null}
        tips={new Map()}
        selected={null}
        onSelect={vi.fn()}
        focusRequest={null}
        nextPage={NO_NEXT_PAGE}
        pinnedRows={[WIP]}
        selectedPinned="wip"
        onSelectPinned={vi.fn()}
      />
    )

    const options = screen.getAllByRole("option")
    expect(options[0]).toHaveAccessibleName("// WIP 3 changed files")
    expect(options[0]).toHaveAttribute("aria-selected", "true")
    expect(options[1]).toHaveTextContent(/Commit 1/)
  })

  it("moves between a pinned row and the commits with the arrow keys", () => {
    giveElementsASize()
    const onSelect = vi.fn()
    const onSelectPinned = vi.fn()
    const props = {
      commits: COMMITS,
      layout: null,
      tips: new Map(),
      onSelect,
      focusRequest: null,
      nextPage: NO_NEXT_PAGE,
      pinnedRows: [WIP],
      onSelectPinned,
    }
    const { rerender } = render(
      <CommitList {...props} selected={null} selectedPinned="wip" />
    )

    fireEvent.keyDown(screen.getByRole("listbox"), { key: "ArrowDown" })
    rerender(<CommitList {...props} selected={sha(1)} selectedPinned={null} />)
    fireEvent.keyDown(screen.getByRole("listbox"), { key: "ArrowUp" })

    expect(onSelect.mock.calls).toEqual([[sha(1)]])
    expect(onSelectPinned.mock.calls).toEqual([["wip"]])
  })

  it("selects a pinned row on click", () => {
    giveElementsASize()
    const onSelectPinned = vi.fn()
    render(
      <CommitList
        commits={COMMITS}
        layout={null}
        tips={new Map()}
        selected={sha(2)}
        onSelect={vi.fn()}
        focusRequest={null}
        nextPage={NO_NEXT_PAGE}
        pinnedRows={[WIP]}
        onSelectPinned={onSelectPinned}
      />
    )

    fireEvent.click(screen.getAllByRole("option")[0] ?? document.body)

    expect(onSelectPinned).toHaveBeenCalledWith("wip")
  })
})

/** The list's rows' selection, in order: which commits show selected. */
function selectedRows(): readonly string[] {
  // Hidden ones too: an open menu hides the rest of the window.
  return screen
    .getAllByRole("option", { hidden: true })
    .filter((row) => row.getAttribute("aria-selected") === "true")
    .map((row) => row.textContent)
    .map((text) => /Commit \d/.exec(text)?.[0] ?? text)
}

function row(digit: number): HTMLElement {
  return screen.getByRole("option", {
    name: new RegExp(`Commit ${String(digit)}`),
  })
}

const LIST_PROPS = {
  commits: COMMITS,
  layout: null,
  tips: new Map(),
  focusRequest: null,
  nextPage: NO_NEXT_PAGE,
}

describe("CommitList's multi-selection", () => {
  it("adds and removes commits with Cmd-click, the address keeping the primary", () => {
    giveElementsASize()
    const onSelect = vi.fn()
    render(<CommitList {...LIST_PROPS} selected={sha(1)} onSelect={onSelect} />)

    fireEvent.click(row(3), { metaKey: true })
    fireEvent.click(row(4), { ctrlKey: true })
    expect(screen.getByRole("listbox")).toHaveAttribute(
      "aria-multiselectable",
      "true"
    )
    expect(selectedRows()).toEqual(["Commit 1", "Commit 3", "Commit 4"])

    fireEvent.click(row(3), { metaKey: true })
    expect(selectedRows()).toEqual(["Commit 1", "Commit 4"])
    expect(onSelect).not.toHaveBeenCalled()
  })

  it("selects the commits from the primary to a Shift-click", () => {
    giveElementsASize()
    render(<CommitList {...LIST_PROPS} selected={sha(4)} onSelect={vi.fn()} />)

    fireEvent.click(row(2), { shiftKey: true })

    expect(selectedRows()).toEqual(["Commit 2", "Commit 3", "Commit 4"])
  })

  it("moves the primary to the nearest commit selected when Cmd-click takes it out", () => {
    giveElementsASize()
    const onSelect = vi.fn()
    const { rerender } = render(
      <CommitList {...LIST_PROPS} selected={sha(3)} onSelect={onSelect} />
    )
    fireEvent.click(row(1), { metaKey: true })
    fireEvent.click(row(5), { metaKey: true })

    fireEvent.click(row(3), { metaKey: true })

    // Two rows away either way: the newer one.
    expect(onSelect).toHaveBeenCalledWith(sha(1))
    expect(selectedRows()).toEqual(["Commit 1", "Commit 5"])
    rerender(
      <CommitList {...LIST_PROPS} selected={sha(1)} onSelect={onSelect} />
    )
    expect(selectedRows()).toEqual(["Commit 1", "Commit 5"])
  })

  it("goes back to one commit on a plain click, a key, or a selection made elsewhere", () => {
    giveElementsASize()
    const onSelect = vi.fn()
    const { rerender } = render(
      <CommitList {...LIST_PROPS} selected={sha(1)} onSelect={onSelect} />
    )
    const pickTwo = () => {
      fireEvent.click(row(2), { metaKey: true })
      expect(selectedRows()).toEqual(["Commit 1", "Commit 2"])
    }

    pickTwo()
    fireEvent.click(row(1))
    expect(selectedRows()).toEqual(["Commit 1"])

    pickTwo()
    fireEvent.keyDown(screen.getByRole("listbox"), { key: "ArrowDown" })
    expect(selectedRows()).toEqual(["Commit 1"])

    pickTwo()
    rerender(
      <CommitList {...LIST_PROPS} selected={sha(4)} onSelect={onSelect} />
    )
    expect(selectedRows()).toEqual(["Commit 4"])
    // Back to where the commits were picked: they stay forgotten.
    rerender(
      <CommitList {...LIST_PROPS} selected={sha(1)} onSelect={onSelect} />
    )
    expect(selectedRows()).toEqual(["Commit 1"])
  })
})

/** A module's entry naming the commits it was offered, newest first. */
function contributor(run = vi.fn()): {
  readonly actions: CommitMenuActions
  readonly run: typeof run
} {
  return {
    run,
    actions: ({ commits }) => [
      {
        kind: "action",
        id: "test:pick",
        label: `Pick ${commits.map(({ subject }) => subject).join(", ")}`,
        icon: CherryIcon,
        disabledReason: null,
        run,
      },
    ],
  }
}

function renderWithMenu(
  actions: CommitMenuActions,
  selected: CommitSha,
  onSelect = vi.fn()
) {
  giveElementsASize()
  render(
    <CommitMenuActionsContext value={actions}>
      <CommitList {...LIST_PROPS} selected={selected} onSelect={onSelect} />
    </CommitMenuActionsContext>
  )
  return onSelect
}

describe("CommitList's stash rows", () => {
  // A stash on commit 2, newer than it.
  const STASH: CommitSummary = {
    ...commit(9),
    parents: [sha(2)],
    subject: "WIP on main: 2222222 Commit 2",
    kind: "stash",
  }
  const WITH_STASH = [commit(1), STASH, commit(2)]

  it("says a row is a stash and draws it apart, off its base", () => {
    giveElementsASize()
    const { container } = render(
      <CommitList
        {...LIST_PROPS}
        commits={WITH_STASH}
        layout={layoutGraph(WITH_STASH)}
        selected={null}
        onSelect={vi.fn()}
      />
    )

    expect(
      screen.getByRole("option", { name: /^Stash :\s*WIP on main/ })
    ).toBeInTheDocument()
    expect(container.querySelectorAll("svg:not(.lucide) rect")).toHaveLength(1)
    expect(container.querySelectorAll("svg:not(.lucide) circle")).toHaveLength(
      2
    )
  })

  it("leaves a stash out of the commits a menu acts on", async () => {
    const { actions } = contributor()
    giveElementsASize()
    render(
      <CommitMenuActionsContext value={actions}>
        <CommitList
          {...LIST_PROPS}
          commits={WITH_STASH}
          selected={sha(1)}
          onSelect={vi.fn()}
        />
      </CommitMenuActionsContext>
    )
    const stash = screen.getByRole("option", { name: /^Stash/ })
    fireEvent.click(stash, { metaKey: true })

    fireEvent.contextMenu(row(1))

    const menu = await screen.findByRole("menu", {
      name: "Actions sur le commit 1111111",
    })
    expect(
      within(menu).getByRole("menuitem", { name: "Pick Commit 1" })
    ).toBeInTheDocument()
  })

  it("opens no commit menu on a stash alone", () => {
    const { actions } = contributor()
    giveElementsASize()
    render(
      <CommitMenuActionsContext value={actions}>
        <CommitList
          {...LIST_PROPS}
          commits={WITH_STASH}
          selected={sha(1)}
          onSelect={vi.fn()}
        />
      </CommitMenuActionsContext>
    )

    fireEvent.contextMenu(screen.getByRole("option", { name: /^Stash/ }))

    expect(screen.queryByRole("menu")).not.toBeInTheDocument()
  })
  it("opens the stash's own menu on a stash alone, from its module", async () => {
    const pop = vi.fn()
    giveElementsASize()
    render(
      <CommitList
        {...LIST_PROPS}
        commits={WITH_STASH}
        selected={sha(1)}
        onSelect={vi.fn()}
        stashOf={(id) =>
          id === STASH.sha
            ? {
                label: "stash@{0}",
                detailPanel: <p>stash</p>,
                menuEntries: [
                  {
                    kind: "action",
                    id: "test:pop",
                    label: "Pop",
                    icon: CherryIcon,
                    disabledReason: null,
                    run: pop,
                  },
                ],
              }
            : null
        }
      />
    )

    fireEvent.contextMenu(screen.getByRole("option", { name: /^Stash/ }))

    const menu = await screen.findByRole("menu", { name: "stash@{0}" })
    await userEvent.click(within(menu).getByRole("menuitem", { name: "Pop" }))
    expect(pop).toHaveBeenCalledOnce()
  })
})

describe("CommitList's pinned row menu", () => {
  function renderWithPinnedMenu(selectedPinned: string | null) {
    const stash = vi.fn()
    const onSelectPinned = vi.fn()
    giveElementsASize()
    render(
      <CommitList
        {...LIST_PROPS}
        selected={selectedPinned === null ? sha(1) : null}
        selectedPinned={selectedPinned}
        onSelect={vi.fn()}
        onSelectPinned={onSelectPinned}
        pinnedRows={[
          {
            ...WIP,
            menuEntries: [
              {
                kind: "action",
                id: "test:stash",
                label: "Stash",
                icon: CherryIcon,
                disabledReason: null,
                run: stash,
              },
            ],
          },
        ]}
      />
    )
    return { stash, onSelectPinned }
  }

  it("opens the pinned row's own menu on a right click, and selects it", async () => {
    const { stash, onSelectPinned } = renderWithPinnedMenu(null)

    fireEvent.contextMenu(screen.getByRole("option", { name: /^\/\/ WIP/ }))

    const menu = await screen.findByRole("menu", {
      name: "Work in progress actions",
    })
    expect(onSelectPinned).toHaveBeenCalledWith("wip")
    await userEvent.click(within(menu).getByRole("menuitem", { name: "Stash" }))
    expect(stash).toHaveBeenCalledOnce()
  })

  it("opens it from the keyboard while the pinned row is selected", async () => {
    renderWithPinnedMenu("wip")

    fireEvent.keyDown(screen.getByRole("listbox"), {
      key: "F10",
      shiftKey: true,
    })

    expect(
      await screen.findByRole("menu", { name: "Work in progress actions" })
    ).toBeInTheDocument()
  })

  it("opens no menu on a pinned row with no entries", () => {
    giveElementsASize()
    render(
      <CommitList
        {...LIST_PROPS}
        selected={sha(1)}
        onSelect={vi.fn()}
        pinnedRows={[WIP]}
        onSelectPinned={vi.fn()}
      />
    )

    fireEvent.contextMenu(screen.getByRole("option", { name: /^\/\/ WIP/ }))

    expect(screen.queryByRole("menu")).not.toBeInTheDocument()
  })
})

describe("CommitList's context menu", () => {
  it("opens on a right click with the selection's entries, in the graph's order", async () => {
    const { actions, run } = contributor()
    renderWithMenu(actions, sha(3))
    fireEvent.click(row(1), { metaKey: true })

    fireEvent.contextMenu(row(3))

    const menu = await screen.findByRole("menu", {
      name: "Actions sur 2 commits",
    })
    await userEvent.click(
      within(menu).getByRole("menuitem", { name: "Pick Commit 1, Commit 3" })
    )
    expect(run).toHaveBeenCalledOnce()
  })

  it("selects a row outside the selection alone before opening its menu", async () => {
    const { actions } = contributor()
    const onSelect = renderWithMenu(actions, sha(1))
    fireEvent.click(row(2), { metaKey: true })

    fireEvent.contextMenu(row(4))

    const menu = await screen.findByRole("menu", {
      name: "Actions sur le commit 4444444",
    })
    expect(
      within(menu).getByRole("menuitem", { name: "Pick Commit 4" })
    ).toBeInTheDocument()
    expect(onSelect).toHaveBeenCalledWith(sha(4))
    expect(selectedRows()).toEqual(["Commit 1"])
  })

  it("opens with Shift+F10 on the list, and Escape gives the focus back", async () => {
    const { actions } = contributor()
    renderWithMenu(actions, sha(2))
    const list = screen.getByRole("listbox")
    fireEvent.click(row(3), { shiftKey: true })
    expect(list).toHaveFocus()

    await userEvent.keyboard("{Shift>}{F10}{/Shift}")

    const menu = await screen.findByRole("menu", {
      name: "Actions sur 2 commits",
    })
    expect(
      within(menu).getByRole("menuitem", { name: "Pick Commit 2, Commit 3" })
    ).toBeInTheDocument()
    await userEvent.keyboard("{Escape}")
    await waitFor(() => {
      expect(screen.queryByRole("menu")).not.toBeInTheDocument()
    })
    expect(list).toHaveFocus()
  })

  it("opens with the menu key too", async () => {
    const { actions } = contributor()
    renderWithMenu(actions, sha(5))
    screen.getByRole("listbox").focus()

    fireEvent.keyDown(screen.getByRole("listbox"), { key: "ContextMenu" })

    expect(
      await screen.findByRole("menu", { name: "Actions sur le commit 5555555" })
    ).toBeInTheDocument()
  })

  it("tells the modules each commit's branches and tags, and where HEAD is", async () => {
    const actions = vi.fn<CommitMenuActions>(() => [
      {
        kind: "action",
        id: "test:look",
        label: "Look",
        icon: CherryIcon,
        disabledReason: null,
        run: vi.fn(),
      },
    ])
    giveElementsASize()
    render(
      <CommitMenuActionsContext value={actions}>
        <CommitList
          {...LIST_PROPS}
          branches={
            new Map([
              [
                sha(2),
                {
                  local: [
                    {
                      name: "main",
                      isHead: true,
                      upstream: { remote: "origin", name: "main" },
                    },
                  ],
                  remote: [{ remote: "origin", name: "main" }],
                },
              ],
            ])
          }
          tags={new Map([[sha(2), ["v1.0"]]])}
          head={{ kind: "branch", name: "main", sha: sha(2) }}
          selected={sha(2)}
          onSelect={vi.fn()}
        />
      </CommitMenuActionsContext>
    )

    fireEvent.contextMenu(row(2))
    await screen.findByRole("menu")

    expect(actions).toHaveBeenLastCalledWith({
      head: { kind: "branch", name: "main" },
      commits: [
        {
          sha: sha(2),
          subject: "Commit 2",
          parents: [],
          committedAt: COMMITS[1]?.committer.date,
          isHead: true,
          localBranches: [
            {
              name: "main",
              isHead: true,
              upstream: { remote: "origin", name: "main" },
            },
          ],
          remoteBranches: [{ remote: "origin", name: "main" }],
          tags: ["v1.0"],
        },
      ],
    })
  })

  it("tells the modules HEAD is unknown before the refs are read", async () => {
    const actions = vi.fn<CommitMenuActions>(() => [
      {
        kind: "action",
        id: "test:look",
        label: "Look",
        icon: CherryIcon,
        disabledReason: null,
        run: vi.fn(),
      },
    ])
    renderWithMenu(actions, sha(1))

    fireEvent.contextMenu(row(1))
    await screen.findByRole("menu")

    expect(actions).toHaveBeenLastCalledWith(
      expect.objectContaining({
        head: { kind: "unknown" },
        commits: [
          expect.objectContaining({
            isHead: false,
            localBranches: [],
            remoteBranches: [],
            tags: [],
          }),
        ],
      })
    )
  })

  it("opens no menu when no module adds an entry", () => {
    giveElementsASize()
    render(<CommitList {...LIST_PROPS} selected={sha(1)} onSelect={vi.fn()} />)

    fireEvent.contextMenu(row(1))

    expect(screen.queryByRole("menu")).not.toBeInTheDocument()
  })
})

describe("CommitList's ref column", () => {
  it("shows a branch once, here and on its remote, and folds the other tips", () => {
    giveElementsASize()
    render(
      <CommitList
        {...LIST_PROPS}
        tips={
          new Map([
            [
              sha(1),
              [
                {
                  kind: "branch",
                  name: "main",
                  isHead: true,
                  local: true,
                  remotes: ["origin/main"],
                },
                { kind: "tag", name: "v1.0" },
              ],
            ],
          ])
        }
        selected={null}
        onSelect={vi.fn()}
      />
    )
    const first = row(1)

    expect(within(first).getAllByText("main")).toHaveLength(1)
    expect(first).toHaveTextContent("HEAD sur la branche main")
    expect(first).toHaveTextContent("Branche distante origin/main")
    expect(within(first).getByText("+1")).toBeInTheDocument()
    expect(first).toHaveTextContent("Tag v1.0")
    expect(row(2)).not.toHaveTextContent("main")
  })

  it("names an unlabelled commit's lane branch, which a double click checks out", async () => {
    giveElementsASize()
    const checkout = vi.fn()
    render(
      <BranchCheckoutContext value={checkout}>
        <CommitList
          {...LIST_PROPS}
          tips={
            new Map([
              [
                sha(1),
                [
                  {
                    kind: "branch",
                    name: "feat/graph",
                    isHead: false,
                    local: true,
                    remotes: [],
                  },
                ],
              ],
            ])
          }
          laneBranches={
            new Map(
              [1, 2].map((digit) => [
                sha(digit),
                {
                  tip: {
                    kind: "branch",
                    name: "feat/graph",
                    isHead: false,
                    local: true,
                    remotes: [],
                  },
                  at: sha(1),
                },
              ])
            )
          }
          selected={null}
          onSelect={vi.fn()}
        />
      </BranchCheckoutContext>
    )

    // The labelled commit keeps its label, with no lane branch besides.
    expect(
      within(row(1)).queryByText("Sur la branche feat/graph")
    ).not.toBeInTheDocument()
    const lane = within(row(2)).getByText("Sur la branche feat/graph")
    expect(within(row(3)).queryByText(/Sur la branche/)).not.toBeInTheDocument()

    await userEvent.dblClick(lane)

    expect(checkout).toHaveBeenCalledExactlyOnceWith({
      kind: "local",
      name: "feat/graph",
    })
  })
})

describe("CommitList's folded tips", () => {
  const TIPS = new Map<CommitSha, readonly RefTip[]>([
    [
      sha(1),
      [
        {
          kind: "branch",
          name: "main",
          isHead: true,
          local: true,
          remotes: ["origin/main"],
        },
        {
          kind: "branch",
          name: "feat/graph",
          isHead: false,
          local: true,
          remotes: [],
        },
        {
          kind: "branch",
          name: "feat/remote",
          isHead: false,
          local: false,
          remotes: ["origin/feat/remote"],
        },
        { kind: "tag", name: "v1.0" },
      ],
    ],
  ])
  const BRANCHES = new Map<CommitSha, BranchesAt>([
    [
      sha(1),
      {
        local: [
          {
            name: "main",
            isHead: true,
            upstream: { remote: "origin", name: "main" },
          },
          { name: "feat/graph", isHead: false, upstream: null },
        ],
        remote: [
          { remote: "origin", name: "main" },
          { remote: "origin", name: "feat/remote" },
        ],
      },
    ],
  ])

  function renderFolded(checkout = vi.fn()) {
    giveElementsASize()
    render(
      <BranchCheckoutContext value={checkout}>
        <CommitList
          {...LIST_PROPS}
          tips={TIPS}
          branches={BRANCHES}
          head={{ kind: "branch", name: "main", sha: sha(1) }}
          selected={sha(1)}
          onSelect={vi.fn()}
        />
      </BranchCheckoutContext>
    )
    return checkout
  }

  function chip(): HTMLElement {
    return screen.getByRole("button", {
      name: "Afficher les 4 branches et tags du commit",
    })
  }

  function entry(name: string): HTMLElement {
    return within(
      screen.getByRole("listbox", { name: "Branches et tags du commit" })
    ).getByRole("option", { name })
  }

  /** Opens the list from the keyboard, as Tab then Enter would. */
  async function openWithKeyboard(): Promise<void> {
    chip().focus()
    await userEvent.keyboard("{Enter}")
    await screen.findByRole("listbox", { name: "Branches et tags du commit" })
  }

  it("opens on hover after a rest, naming every tip", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
      renderFolded()

      await user.hover(chip())
      act(() => {
        vi.advanceTimersByTime(HOVER_OPEN_DELAY_MS - 100)
      })
      expect(
        screen.queryByRole("listbox", { name: "Branches et tags du commit" })
      ).not.toBeInTheDocument()
      act(() => {
        vi.advanceTimersByTime(100)
      })

      const list = await screen.findByRole("listbox", {
        name: "Branches et tags du commit",
      })
      expect(within(list).getAllByRole("option")).toHaveLength(4)
      for (const name of [
        "HEAD sur la branche main, Branche distante origin/main",
        "Branche locale feat/graph",
        "Branche distante origin/feat/remote",
        "Tag v1.0",
      ]) {
        expect(within(list).getByRole("option", { name })).toBeInTheDocument()
      }
    } finally {
      vi.useRealTimers()
    }
  })

  it("opens on a click, leaving the row's selection alone", async () => {
    giveElementsASize()
    const onSelect = vi.fn()
    render(
      <CommitList
        {...LIST_PROPS}
        tips={TIPS}
        selected={sha(2)}
        onSelect={onSelect}
      />
    )

    await userEvent.click(chip())

    expect(
      await screen.findByRole("listbox", { name: "Branches et tags du commit" })
    ).toBeInTheDocument()
    expect(onSelect).not.toHaveBeenCalled()
  })

  it("checks a branch out on a double click of its entry", async () => {
    const checkout = renderFolded()
    await openWithKeyboard()

    await userEvent.dblClick(entry("Branche distante origin/feat/remote"))

    expect(checkout).toHaveBeenCalledExactlyOnceWith({
      kind: "remote",
      remote: "origin",
      name: "feat/remote",
    })
    await waitFor(() => {
      expect(
        screen.queryByRole("listbox", { name: "Branches et tags du commit" })
      ).not.toBeInTheDocument()
    })
  })

  it("does nothing for a tag or the branch checked out", async () => {
    const checkout = renderFolded()
    await openWithKeyboard()

    expect(entry("Tag v1.0")).toHaveAttribute("aria-disabled", "true")
    await userEvent.dblClick(entry("Tag v1.0"))
    await userEvent.dblClick(
      entry("HEAD sur la branche main, Branche distante origin/main")
    )

    expect(checkout).not.toHaveBeenCalled()
  })

  it("moves among the entries with the arrow keys and checks out on Enter", async () => {
    const checkout = renderFolded()
    await openWithKeyboard()
    await waitFor(() => {
      expect(
        entry("HEAD sur la branche main, Branche distante origin/main")
      ).toHaveFocus()
    })

    await userEvent.keyboard("{ArrowDown}")
    expect(entry("Branche locale feat/graph")).toHaveFocus()
    await userEvent.keyboard("{End}{ArrowUp}{Enter}")

    expect(checkout).toHaveBeenCalledExactlyOnceWith({
      kind: "remote",
      remote: "origin",
      name: "feat/remote",
    })
  })

  it("closes on Escape, giving the focus back to the chip", async () => {
    renderFolded()
    await openWithKeyboard()

    await userEvent.keyboard("{Escape}")

    await waitFor(() => {
      expect(
        screen.queryByRole("listbox", { name: "Branches et tags du commit" })
      ).not.toBeInTheDocument()
    })
    expect(chip()).toHaveFocus()
  })
})
