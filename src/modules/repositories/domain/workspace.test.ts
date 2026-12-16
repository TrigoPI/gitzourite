import { describe, expect, it } from "vitest"

import { parseRepositoryPath, type RepositoryPath } from "./path"
import type { KnownRepository } from "./repository"
import {
  activeTab,
  canMoveActiveTab,
  closeInWorkspace,
  createWorkspace,
  EMPTY_WORKSPACE,
  focusInWorkspace,
  forgetRecent,
  moveActiveTab,
  moveTabInWorkspace,
  openInWorkspace,
  RECENT_REPOSITORIES_LIMIT,
  recordRecent,
  type RepositoryWorkspace,
} from "./workspace"

function pathOf(name: string): RepositoryPath {
  const path = parseRepositoryPath(`/Users/vous/Projets/${name}`)
  if (path === null) throw new Error("fixture")
  return path
}

function known(name: string): KnownRepository {
  return { path: pathOf(name), name }
}

function withTabs(
  names: readonly string[],
  active: string | null
): RepositoryWorkspace {
  return {
    tabs: names.map(known),
    activePath: active === null ? null : pathOf(active),
    recents: [],
  }
}

describe("openInWorkspace", () => {
  it("opens a repository in a new tab, shown, and records it", () => {
    const workspace = openInWorkspace(EMPTY_WORKSPACE, known("canopee"))

    expect(workspace).toEqual({
      tabs: [known("canopee")],
      activePath: pathOf("canopee"),
      recents: [known("canopee")],
    })
  })

  it("adds the new tab after the others", () => {
    const workspace = openInWorkspace(
      withTabs(["canopee"], "canopee"),
      known("lanterne")
    )

    expect(workspace.tabs.map((tab) => tab.name)).toEqual([
      "canopee",
      "lanterne",
    ])
    expect(workspace.activePath).toBe(pathOf("lanterne"))
  })

  it("focuses an open repository rather than opening it twice", () => {
    const workspace = openInWorkspace(
      withTabs(["canopee", "lanterne"], "lanterne"),
      known("canopee")
    )

    expect(workspace.tabs.map((tab) => tab.name)).toEqual([
      "canopee",
      "lanterne",
    ])
    expect(workspace.activePath).toBe(pathOf("canopee"))
  })
})

describe("focusInWorkspace", () => {
  it("shows an open tab", () => {
    const workspace = focusInWorkspace(
      withTabs(["canopee", "lanterne"], "lanterne"),
      pathOf("canopee")
    )

    expect(activeTab(workspace)).toEqual(known("canopee"))
  })

  it("changes nothing for a path with no tab", () => {
    const before = withTabs(["canopee"], "canopee")

    expect(focusInWorkspace(before, pathOf("lanterne"))).toBe(before)
  })
})

describe("closeInWorkspace", () => {
  it("shows the tab to the right of the active tab it closes", () => {
    const workspace = closeInWorkspace(
      withTabs(["a", "b", "c"], "b"),
      pathOf("b")
    )

    expect(workspace.tabs.map((tab) => tab.name)).toEqual(["a", "c"])
    expect(workspace.activePath).toBe(pathOf("c"))
  })

  it("shows the tab to the left when the last tab was active", () => {
    const workspace = closeInWorkspace(
      withTabs(["a", "b", "c"], "c"),
      pathOf("c")
    )

    expect(workspace.activePath).toBe(pathOf("b"))
  })

  it("leaves no tab active once the last one is closed", () => {
    const workspace = closeInWorkspace(withTabs(["a"], "a"), pathOf("a"))

    expect(workspace).toEqual({ tabs: [], activePath: null, recents: [] })
  })

  it("keeps the active tab when another one closes", () => {
    const workspace = closeInWorkspace(
      withTabs(["a", "b", "c"], "c"),
      pathOf("a")
    )

    expect(workspace.activePath).toBe(pathOf("c"))
  })

  it("changes nothing for a path with no tab", () => {
    const before = withTabs(["a"], "a")

    expect(closeInWorkspace(before, pathOf("z"))).toBe(before)
  })
})

describe("recordRecent", () => {
  it("puts the repository first, once", () => {
    expect(
      recordRecent([known("a"), known("b"), known("c")], known("b"))
    ).toEqual([known("b"), known("a"), known("c")])
  })

  it(`keeps the ${RECENT_REPOSITORIES_LIMIT} most recent`, () => {
    const eleven = Array.from({ length: 11 }, (_, index) => known(`r${index}`))
    const recents = eleven.reduce<readonly KnownRepository[]>(recordRecent, [])

    expect(recents).toHaveLength(RECENT_REPOSITORIES_LIMIT)
    expect(recents[0]).toEqual(known("r10"))
    expect(recents).not.toContainEqual(known("r0"))
  })
})

describe("forgetRecent", () => {
  it("drops one recent and keeps the rest in order", () => {
    const workspace = forgetRecent(
      { ...EMPTY_WORKSPACE, recents: [known("a"), known("b"), known("c")] },
      pathOf("b")
    )

    expect(workspace.recents).toEqual([known("a"), known("c")])
  })
})

describe("createWorkspace", () => {
  it("keeps one tab per path", () => {
    const workspace = createWorkspace(
      [known("a"), known("a"), known("b")],
      pathOf("b"),
      []
    )

    expect(workspace.tabs).toEqual([known("a"), known("b")])
  })

  it("shows the first tab when the active one is not open", () => {
    const workspace = createWorkspace([known("a")], pathOf("z"), [])

    expect(workspace.activePath).toBe(pathOf("a"))
  })

  it("shows no tab when none is open", () => {
    expect(createWorkspace([], pathOf("z"), []).activePath).toBeNull()
  })

  it("drops duplicate recents and those beyond the limit", () => {
    const recents = Array.from({ length: 12 }, (_, index) =>
      known(`r${index % 11}`)
    )

    const workspace = createWorkspace([], null, recents)

    expect(workspace.recents).toHaveLength(RECENT_REPOSITORIES_LIMIT)
    expect(new Set(workspace.recents.map((recent) => recent.path)).size).toBe(
      RECENT_REPOSITORIES_LIMIT
    )
  })
})

function tabNames(workspace: RepositoryWorkspace): readonly string[] {
  return workspace.tabs.map((tab) => tab.name)
}

describe("moveTabInWorkspace", () => {
  const workspace = withTabs(["canopee", "lanterne", "gitzourite"], "canopee")

  it("moves a tab to the right, the others keeping their order", () => {
    const moved = moveTabInWorkspace(workspace, pathOf("canopee"), 2)

    expect(tabNames(moved)).toEqual(["lanterne", "gitzourite", "canopee"])
  })

  it("moves a tab to the left", () => {
    const moved = moveTabInWorkspace(workspace, pathOf("gitzourite"), 0)

    expect(tabNames(moved)).toEqual(["gitzourite", "canopee", "lanterne"])
  })

  it("keeps the tab shown and the recents", () => {
    const moved = moveTabInWorkspace(
      { ...workspace, recents: [known("canopee")] },
      pathOf("lanterne"),
      0
    )

    expect(moved.activePath).toBe(pathOf("canopee"))
    expect(moved.recents).toEqual([known("canopee")])
  })

  it("takes an index past either end as that end", () => {
    expect(
      tabNames(moveTabInWorkspace(workspace, pathOf("canopee"), 99))
    ).toEqual(["lanterne", "gitzourite", "canopee"])
    expect(
      tabNames(moveTabInWorkspace(workspace, pathOf("gitzourite"), -3))
    ).toEqual(["gitzourite", "canopee", "lanterne"])
  })

  it("changes nothing for a tab already there, or a path with no tab", () => {
    expect(moveTabInWorkspace(workspace, pathOf("lanterne"), 1)).toBe(workspace)
    expect(moveTabInWorkspace(workspace, pathOf("ailleurs"), 0)).toBe(workspace)
  })
})

describe("moveActiveTab", () => {
  it("moves the tab shown one place either way", () => {
    const workspace = withTabs(
      ["canopee", "lanterne", "gitzourite"],
      "lanterne"
    )

    expect(tabNames(moveActiveTab(workspace, "left"))).toEqual([
      "lanterne",
      "canopee",
      "gitzourite",
    ])
    expect(tabNames(moveActiveTab(workspace, "right"))).toEqual([
      "canopee",
      "gitzourite",
      "lanterne",
    ])
  })

  it("changes nothing at an end, nor with no tab shown", () => {
    const first = withTabs(["canopee", "lanterne"], "canopee")
    const last = withTabs(["canopee", "lanterne"], "lanterne")

    expect(moveActiveTab(first, "left")).toBe(first)
    expect(moveActiveTab(last, "right")).toBe(last)
    expect(moveActiveTab(EMPTY_WORKSPACE, "right")).toBe(EMPTY_WORKSPACE)
  })
})

describe("canMoveActiveTab", () => {
  it("says which ways the tab shown can move", () => {
    const first = withTabs(["canopee", "lanterne"], "canopee")
    const only = withTabs(["canopee"], "canopee")

    expect(canMoveActiveTab(first, "left")).toBe(false)
    expect(canMoveActiveTab(first, "right")).toBe(true)
    expect(canMoveActiveTab(only, "right")).toBe(false)
    expect(canMoveActiveTab(EMPTY_WORKSPACE, "left")).toBe(false)
  })
})
