import { ArchiveIcon, ChevronRightIcon } from "lucide-react"
import { useId, useState } from "react"
import { useTranslation } from "react-i18next"

import { useSelectCommit } from "@/modules/history"
import { useActiveRepository, type Repository } from "@/modules/repositories"
import { Button } from "@/shared/ui/components/ui/button"
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/shared/ui/components/ui/collapsible"
import { Skeleton } from "@/shared/ui/components/ui/skeleton"
import { cn } from "@/shared/ui/lib/utils"

import { useStashList } from "../hooks/use-stashes"
import { StashList } from "./stash-list"

const SKELETON_ROWS = 2

/**
 * The sidebar's stashes, below the branches, newest first, with how many
 * there are. Its heading folds it away, as the tags' does.
 */
export function StashesSection() {
  const repository = useActiveRepository()
  const [expanded, setExpanded] = useState(true)
  const headingId = useId()

  return (
    <Collapsible
      open={expanded}
      onOpenChange={setExpanded}
      render={
        <section aria-labelledby={headingId} className="flex flex-col gap-2" />
      }
    >
      <h2 id={headingId} className="px-1">
        <SectionTrigger expanded={expanded} repository={repository} />
      </h2>
      <CollapsibleContent className="flex flex-col gap-2">
        {repository !== null && <SectionBody repository={repository} />}
      </CollapsibleContent>
    </Collapsible>
  )
}

interface SectionTriggerProps {
  readonly expanded: boolean
  readonly repository: Repository | null
}

/** The heading's row, with how many stashes there are once they are read. */
function SectionTrigger({ expanded, repository }: SectionTriggerProps) {
  const { t, i18n } = useTranslation("stashes")
  const stashes = useStashList(repository?.path ?? null)
  return (
    <CollapsibleTrigger className="flex h-7 w-full min-w-0 items-center gap-1.5 rounded-md pr-2 pl-3 outline-none select-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-ring/50">
      <ChevronRightIcon
        aria-hidden
        className={cn(
          "size-3.5 shrink-0 text-muted-foreground transition-transform",
          expanded && "rotate-90"
        )}
      />
      <ArchiveIcon
        aria-hidden
        className="size-3.5 shrink-0 text-muted-foreground"
      />
      <span className="truncate text-xs font-medium tracking-wide text-muted-foreground uppercase">
        {t("section.label")}
      </span>
      {stashes.isSuccess && stashes.data.length > 0 && (
        // The list says how many it holds to a screen reader.
        <span
          aria-hidden
          className="ml-auto text-xs text-muted-foreground tabular-nums"
        >
          {new Intl.NumberFormat(i18n.language).format(stashes.data.length)}
        </span>
      )}
    </CollapsibleTrigger>
  )
}

function SectionBody({ repository }: { readonly repository: Repository }) {
  const { t } = useTranslation("stashes")
  const stashes = useStashList(repository.path)
  const selectCommit = useSelectCommit()

  if (stashes.isPending) {
    return (
      <div
        role="status"
        aria-label={t("section.reading")}
        className="flex flex-col gap-1.5 px-3"
      >
        {Array.from({ length: SKELETON_ROWS }, (_, index) => (
          <Skeleton key={index} className="h-5 w-full" />
        ))}
      </div>
    )
  }
  if (stashes.isError) {
    return (
      <div role="alert" className="flex flex-col items-start gap-2 px-3">
        <p className="text-muted-foreground">{t("section.failed")}</p>
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            void stashes.refetch()
          }}
        >
          {t("section.retry")}
        </Button>
      </div>
    )
  }
  if (stashes.data.length === 0) {
    return <p className="px-3 text-muted-foreground">{t("section.empty")}</p>
  }
  return (
    <StashList
      repository={repository.path}
      stashes={stashes.data}
      onShow={(stash) => {
        selectCommit(repository.path, stash.sha)
      }}
    />
  )
}
