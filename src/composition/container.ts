import {
  createBranchServices,
  type BranchOverrides,
  type BranchServices,
} from "@/modules/branches/composition"
import {
  createHistoryServices,
  type HistoryOverrides,
  type HistoryServices,
} from "@/modules/history/composition"
import {
  createIntegrationServices,
  type IntegrationOverrides,
  type IntegrationServices,
} from "@/modules/integration/composition"
import {
  createPullRequestServices,
  type PullRequestOverrides,
  type PullRequestServices,
} from "@/modules/pull-requests/composition"
import {
  createStashServices,
  type StashOverrides,
  type StashServices,
} from "@/modules/stashes/composition"
import {
  createTagServices,
  type TagOverrides,
  type TagServices,
} from "@/modules/tags/composition"
import {
  createWorkingCopyServices,
  type WorkingCopyOverrides,
  type WorkingCopyServices,
} from "@/modules/working-copy/composition"
import {
  createRepositoryServices,
  type RepositoryOverrides,
  type RepositoryServices,
} from "@/modules/repositories/composition"

import {
  createMockEnvironment,
  type MockEnvironment,
} from "@/shared/infrastructure/mock/mock-environment"

import type { MenuBar } from "@/shared/application"

import type { AppConfig, DataSource } from "./config"
import { createMenuBar } from "./menu-bar"

/**
 * The composition root: one line per module, each built by its
 * `create<Module>Services(config, overrides)`. No DI container: a single
 * window has no request scope, so one would add indirection without value.
 */
export interface Container {
  /** Where the screens' data comes from, so the shell can say it is fictional. */
  readonly dataSource: DataSource
  readonly menuBar: MenuBar
  readonly repositories: RepositoryServices
  readonly history: HistoryServices
  readonly branches: BranchServices
  readonly workingCopy: WorkingCopyServices
  readonly integration: IntegrationServices
  readonly pullRequests: PullRequestServices
  readonly tags: TagServices
  readonly stashes: StashServices
}

/** Lets a test replace any adapter. */
export interface ContainerOverrides {
  readonly menuBar?: MenuBar
  readonly repositories?: RepositoryOverrides
  readonly history?: HistoryOverrides
  readonly branches?: BranchOverrides
  readonly workingCopy?: WorkingCopyOverrides
  readonly integration?: IntegrationOverrides
  readonly pullRequests?: PullRequestOverrides
  readonly tags?: TagOverrides
  readonly stashes?: StashOverrides
}

export function createContainer(
  config: AppConfig,
  overrides: ContainerOverrides = {},
  // One fictional world for every module's mocks, so what one changes the
  // others show. Unused, and cheap, on the Tauri side: repositories are
  // built on first use.
  mocks: MockEnvironment = createMockEnvironment()
): Container {
  return {
    dataSource: config.dataSource,
    menuBar: overrides.menuBar ?? createMenuBar(config),
    repositories: createRepositoryServices(
      config,
      overrides.repositories,
      mocks
    ),
    history: createHistoryServices(config, overrides.history, mocks),
    branches: createBranchServices(config, overrides.branches, mocks),
    workingCopy: createWorkingCopyServices(
      config,
      overrides.workingCopy,
      mocks
    ),
    integration: createIntegrationServices(
      config,
      overrides.integration,
      mocks
    ),
    pullRequests: createPullRequestServices(
      config,
      overrides.pullRequests,
      mocks
    ),
    tags: createTagServices(config, overrides.tags, mocks),
    stashes: createStashServices(config, overrides.stashes, mocks),
  }
}
