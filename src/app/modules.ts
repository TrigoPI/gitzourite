import { branchesModule } from "@/modules/branches"
import { historyModule } from "@/modules/history"
import { integrationModule } from "@/modules/integration"
import { pullRequestsModule } from "@/modules/pull-requests"
import { repositoriesModule } from "@/modules/repositories"
import { stashesModule } from "@/modules/stashes"
import { tagsModule } from "@/modules/tags"
import { workingCopyModule } from "@/modules/working-copy"
import type { GitZouriteModule } from "@/shared/ui/module"

/**
 * Every module, in the order the palette lists their entries and the
 * sidebar stacks their sections: branches, stashes, tags, then pull
 * requests. Registering one is one line here.
 */
export const GITZOURITE_MODULES: readonly GitZouriteModule[] = [
  repositoriesModule,
  historyModule,
  branchesModule,
  workingCopyModule,
  integrationModule,
  stashesModule,
  tagsModule,
  pullRequestsModule,
]
