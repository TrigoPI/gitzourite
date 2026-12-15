import { ChevronRightIcon, TagIcon } from "lucide-react"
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

import { useTagList } from "../hooks/use-tags"
import { TagList } from "./tag-list"

const SKELETON_ROWS = 4

/**
 * The sidebar's local tags, below the stashes, as GitKraken lists
 * them. Its heading folds it away, as the pull requests' does; origin's
 * tags are not listed, which would take the network.
 */
export function TagsSection() {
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

/** The heading's row, with how many tags there are once they are read. */
function SectionTrigger({ expanded, repository }: SectionTriggerProps) {
  const { t, i18n } = useTranslation("tags")
  const tags = useTagList(repository?.path ?? null)
  return (
    <CollapsibleTrigger className="flex h-7 w-full min-w-0 items-center gap-1.5 rounded-md pr-2 pl-3 outline-none select-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-ring/50">
      <ChevronRightIcon
        aria-hidden
        className={cn(
          "size-3.5 shrink-0 text-muted-foreground transition-transform",
          expanded && "rotate-90"
        )}
      />
      <TagIcon
        aria-hidden
        className="size-3.5 shrink-0 text-muted-foreground"
      />
      <span className="truncate text-xs font-medium tracking-wide text-muted-foreground uppercase">
        {t("section.label")}
      </span>
      {tags.isSuccess && tags.data.length > 0 && (
        // The list says how many it holds to a screen reader.
        <span
          aria-hidden
          className="ml-auto text-xs text-muted-foreground tabular-nums"
        >
          {new Intl.NumberFormat(i18n.language).format(tags.data.length)}
        </span>
      )}
    </CollapsibleTrigger>
  )
}

function SectionBody({ repository }: { readonly repository: Repository }) {
  const { t } = useTranslation("tags")
  const tags = useTagList(repository.path)
  const selectCommit = useSelectCommit()

  if (tags.isPending) {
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
  if (tags.isError) {
    return (
      <div role="alert" className="flex flex-col items-start gap-2 px-3">
        <p className="text-muted-foreground">{t("section.failed")}</p>
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            void tags.refetch()
          }}
        >
          {t("section.retry")}
        </Button>
      </div>
    )
  }
  if (tags.data.length === 0) {
    return <p className="px-3 text-muted-foreground">{t("section.empty")}</p>
  }
  return (
    <TagList
      repository={repository.path}
      tags={tags.data}
      onShowTarget={(tag) => {
        selectCommit(repository.path, tag.target)
      }}
    />
  )
}
