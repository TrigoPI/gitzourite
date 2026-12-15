# Changelog

Every release of GitZourite is listed here, newest first. A `vX.Y.Z` tag on
`main` builds the app and publishes it as a GitHub release.

## [0.2.0] - 2026-12-15

### Added

- **Menu bar.** The app's actions are in the macOS menu bar, grouped by what
  they act on: File, Edit, View, Repository, Branch, History, Window and Help.
  Entries follow the app's language, are greyed when they can do nothing, and
  call the same handlers as the buttons. The theme can be chosen from
  View › Theme. ([#4])
- **New shortcuts:** ⇧⌘O Clone, ⌘R Refresh, ⇧⌘T Fetch, ⇧⌘P Pull, ⌘P Push,
  ⇧⌘S Stash, ⇧⌘N Create a branch, ⇧⌘M Merge, ⌘F Filter commits, ⇧⌘H Go to
  HEAD. ⌘W closes the tab, then the window once no tab is left. ([#4])
- Every section and folder of the sidebar shows how many items it holds. ([#5])

### Changed

- A remote's branch folders start closed in the sidebar; local folders still
  start open, and a filter still opens everything. ([#5])
- Sidebar rows no longer repeat a branch, folder or worktree icon, so names
  line up; a worktree takes two lines, its folder then its branch. ([#5])

### Fixed

- The chosen language is kept across restarts, as the theme already was.
  French stays the default until another language is picked. ([#6])

## [0.1.0] - 2026-12-14

First release: history graph, commits, branches, merges, cherry-picks, stash,
conflicts, tags and GitHub pull requests, packaged as a zip of
`GitZourite.app` (signed ad hoc, not notarized). ([#1], [#2], [#3])

[0.2.0]: https://github.com/TrigoPI/gitzourite/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/TrigoPI/gitzourite/commits/v0.1.0
[#1]: https://github.com/TrigoPI/gitzourite/pull/1
[#2]: https://github.com/TrigoPI/gitzourite/pull/2
[#3]: https://github.com/TrigoPI/gitzourite/pull/3
[#4]: https://github.com/TrigoPI/gitzourite/pull/4
[#5]: https://github.com/TrigoPI/gitzourite/pull/5
[#6]: https://github.com/TrigoPI/gitzourite/pull/6
