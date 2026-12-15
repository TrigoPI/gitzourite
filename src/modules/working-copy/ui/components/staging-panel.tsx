import {
  CheckCheckIcon,
  MinusIcon,
  PlusIcon,
  Trash2Icon,
  UndoDotIcon,
} from "lucide-react"
import { useId, type ReactNode } from "react"
import { useTranslation } from "react-i18next"

import {
  useActiveRepository,
  type RepositoryPath,
} from "@/modules/repositories"
import { assertNever } from "@/shared/domain"
import { TruncatedText } from "@/shared/ui/components/truncated-text"
import { Badge } from "@/shared/ui/components/ui/badge"
import { Button } from "@/shared/ui/components/ui/button"
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/shared/ui/components/ui/empty"
import { Skeleton } from "@/shared/ui/components/ui/skeleton"
import { Spinner } from "@/shared/ui/components/ui/spinner"
import { useWorkInProgressSections } from "@/shared/ui/hooks/use-work-in-progress-sections"
import { gatewayErrorTextKey } from "@/shared/ui/lib/gateway-error-text"
import { cn } from "@/shared/ui/lib/utils"

import {
  changedFileCount,
  isClean,
  type ConflictedFile,
  type FileChange,
  type StagingArea,
  type WorkingCopyStatus,
} from "../../domain/working-copy-status"
import { useOpenChange } from "../hooks/use-open-change"
import {
  useStagingActions,
  type StagingOperation,
} from "../hooks/use-staging-actions"
import { useWorkingCopyStatus } from "../hooks/use-working-copy"
import type { OpenChange } from "../hooks/working-copy-search"
import { ChangeStatusIcon } from "./change-status-icon"
import { CommitForm } from "./commit-form"
import { GitDetails } from "./git-details"

/**
 * The detail panel of the work in progress: the other modules' sections
 * (the integration's conflicts), the unstaged and staged files, each moved
 * across with its button, the unmerged ones, and the commit form. Choosing
 * a file shows its diff in the centre.
 */
export function StagingPanel() {
  const repository = useActiveRepository()
  return repository === null ? null : (
    <WorkingCopyPanel key={repository.path} repository={repository.path} />
  )
}

function WorkingCopyPanel({
  repository,
}: {
  readonly repository: RepositoryPath
}) {
  const { t } = useTranslation(["workingCopy", "common"])
  const status = useWorkingCopyStatus(repository)
  const sections = useWorkInProgressSections()

  if (status.isPending) {
    return <PanelSkeleton />
  }
  if (status.isError) {
    return (
      <Empty>
        <EmptyHeader>
          <EmptyTitle>
            <h2>{t("panel.failed")}</h2>
          </EmptyTitle>
          <EmptyDescription>
            {t(gatewayErrorTextKey(status.error.kind), { ns: "common" })}
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button
            variant="outline"
            onClick={() => {
              void status.refetch()
            }}
          >
            {t("panel.retry")}
          </Button>
          {status.error.details !== null && (
            <GitDetails details={status.error.details} />
          )}
        </EmptyContent>
      </Empty>
    )
  }
  return (
    <section
      aria-label={t("panel.label")}
      className="flex h-full flex-col overflow-hidden"
    >
      {!isClean(status.data) && <PanelHeader status={status.data} />}
      <div className="min-h-0 flex-1 overflow-auto">
        {sections.map((Section, index) => (
          // The modules' list never changes, so its order is a stable key.
          <Section key={index} />
        ))}
        {isClean(status.data) ? <Clean /> : <Changes status={status.data} />}
      </div>
      {/* Even with nothing to commit, the last commit can be amended. */}
      <CommitForm repository={repository} status={status.data} />
    </section>
  )
}

/** How many files changed, and the button that throws them all away. */
function PanelHeader({ status }: { readonly status: WorkingCopyStatus }) {
  const { t, i18n } = useTranslation("workingCopy")
  const actions = useStagingActions()
  const count = changedFileCount(status)
  return (
    <div className="flex min-h-9 items-center gap-2 border-b px-2">
      <Button
        variant="ghost"
        size="icon-xs"
        aria-label={t("panel.discardAll")}
        disabled={actions.running !== null}
        focusableWhenDisabled
        onClick={actions.requestDiscardAll}
        className="text-destructive hover:text-destructive"
      >
        {actions.running?.kind === "discard-all" ? (
          <Spinner aria-hidden />
        ) : (
          <Trash2Icon />
        )}
      </Button>
      <p className="text-xs text-muted-foreground">
        {t("wip.summary", {
          count,
          formattedCount: new Intl.NumberFormat(i18n.language).format(count),
        })}
      </p>
    </div>
  )
}

function Clean() {
  const { t } = useTranslation("workingCopy")
  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <CheckCheckIcon />
        </EmptyMedia>
        <EmptyTitle>
          <h2>{t("panel.cleanTitle")}</h2>
        </EmptyTitle>
      </EmptyHeader>
    </Empty>
  )
}

function Changes({ status }: { readonly status: WorkingCopyStatus }) {
  const { t } = useTranslation("workingCopy")
  const actions = useStagingActions()
  const { open, openChange } = useOpenChange()
  return (
    <div className="flex flex-col gap-1 py-2">
      <ChangeGroup
        area="unstaged"
        title={t("panel.unstaged")}
        changes={status.unstaged}
        empty={t("panel.noUnstaged")}
        bulk={{
          label: t("panel.stageAll"),
          icon: <PlusIcon />,
          running: actions.running?.kind === "stage-all",
          run: actions.stageAll,
        }}
        open={open}
        onOpen={openChange}
      />
      <ChangeGroup
        area="staged"
        title={t("panel.staged")}
        changes={status.staged}
        empty={t("panel.noStaged")}
        bulk={{
          label: t("panel.unstageAll"),
          icon: <UndoDotIcon />,
          running: actions.running?.kind === "unstage-all",
          run: actions.unstageAll,
        }}
        open={open}
        onOpen={openChange}
      />
      {status.conflicted.length > 0 && (
        <ConflictGroup conflicts={status.conflicted} />
      )}
    </div>
  )
}

/** The button that moves every file of a group across. */
interface BulkAction {
  readonly label: string
  readonly icon: ReactNode
  readonly running: boolean
  readonly run: () => void
}

interface ChangeGroupProps {
  readonly area: StagingArea
  readonly title: string
  readonly changes: readonly FileChange[]
  readonly empty: string
  readonly bulk: BulkAction
  readonly open: OpenChange | null
  readonly onOpen: (change: OpenChange) => void
}

function ChangeGroup({
  area,
  title,
  changes,
  empty,
  bulk,
  open,
  onOpen,
}: ChangeGroupProps) {
  const { running } = useStagingActions()
  const headingId = useId()
  return (
    <section aria-labelledby={headingId} className="flex flex-col">
      <GroupHeading id={headingId} title={title} count={changes.length}>
        <Button
          variant="ghost"
          size="xs"
          disabled={changes.length === 0 || running !== null}
          focusableWhenDisabled
          onClick={bulk.run}
        >
          {bulk.running ? <Spinner aria-hidden /> : bulk.icon}
          {bulk.label}
        </Button>
      </GroupHeading>
      {changes.length === 0 ? (
        <p className="px-3 pb-2 text-xs text-muted-foreground">{empty}</p>
      ) : (
        <ul className="flex flex-col px-1">
          {changes.map((change) => (
            <li key={change.path}>
              <ChangeRow
                change={change}
                area={area}
                isOpen={open?.area === area && open.path === change.path}
                onOpen={() => {
                  onOpen({ path: change.path, area })
                }}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

interface GroupHeadingProps {
  readonly id: string
  readonly title: string
  readonly count: number
  readonly children?: ReactNode
}

function GroupHeading({ id, title, count, children }: GroupHeadingProps) {
  const { t, i18n } = useTranslation("workingCopy")
  return (
    <div className="flex min-h-8 items-center justify-between gap-2 px-3">
      <h3
        id={id}
        className="flex items-center gap-2 text-xs font-medium tracking-wide text-muted-foreground uppercase"
      >
        {title}
        <Badge variant="secondary">
          {t("panel.count", {
            formattedCount: new Intl.NumberFormat(i18n.language).format(count),
          })}
        </Badge>
      </h3>
      {children}
    </div>
  )
}

interface ChangeRowProps {
  readonly change: FileChange
  readonly area: StagingArea
  /** Its diff shows in the centre panel. */
  readonly isOpen: boolean
  readonly onOpen: () => void
}

/**
 * One file: choosing it opens its diff, its button moves it to the other
 * area. Both are buttons, so Enter and Space work on each.
 */
function ChangeRow({ change, area, isOpen, onOpen }: ChangeRowProps) {
  const { t } = useTranslation("workingCopy")
  const actions = useStagingActions()
  const moving = isMoving(actions.running, area, change.path)
  const discarding =
    actions.running?.kind === "discard" && actions.running.path === change.path
  return (
    <div className="group/change flex items-center gap-1">
      <Button
        variant="ghost"
        aria-current={isOpen ? "true" : undefined}
        aria-label={t("panel.openDiff", { path: change.path })}
        onClick={onOpen}
        className="h-auto min-w-0 flex-1 justify-start gap-2 px-2 py-1 font-normal aria-[current=true]:bg-muted"
      >
        <ChangeStatusIcon status={change.status} />
        <span className="flex min-w-0 flex-1 flex-col text-left">
          <TruncatedText text={change.path} className="font-mono text-xs" />
          {change.oldPath !== null && (
            <TruncatedText
              text={t("panel.renamedFrom", { path: change.oldPath })}
              className="font-mono text-xs text-muted-foreground"
            />
          )}
        </span>
      </Button>
      {area === "unstaged" && (
        // Shown on hover, as GitKraken does, and to the keyboard on focus:
        // it is in the tab order all along.
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label={t("panel.discardFile", { path: change.path })}
          disabled={actions.running !== null}
          focusableWhenDisabled
          onClick={() => {
            actions.requestDiscard(change)
          }}
          className={cn(
            "text-destructive opacity-0 transition-opacity group-hover/change:opacity-100 hover:text-destructive focus-visible:opacity-100",
            discarding && "opacity-100"
          )}
        >
          {discarding ? <Spinner aria-hidden /> : <Trash2Icon />}
        </Button>
      )}
      <Button
        variant="ghost"
        size="icon-xs"
        aria-label={
          area === "unstaged"
            ? t("panel.stage", { path: change.path })
            : t("panel.unstage", { path: change.path })
        }
        disabled={actions.running !== null}
        focusableWhenDisabled
        onClick={() => {
          if (area === "unstaged") {
            actions.stage(change)
          } else {
            actions.unstage(change)
          }
        }}
      >
        {moving ? (
          <Spinner aria-hidden />
        ) : area === "unstaged" ? (
          <PlusIcon />
        ) : (
          <MinusIcon />
        )}
      </Button>
    </div>
  )
}

function isMoving(
  running: StagingOperation | null,
  area: StagingArea,
  path: string
): boolean {
  if (running === null) {
    return false
  }
  switch (running.kind) {
    case "stage":
      return area === "unstaged" && running.path === path
    case "unstage":
      return area === "staged" && running.path === path
    case "stage-all":
      return area === "unstaged"
    case "unstage-all":
      return area === "staged"
    case "discard":
    case "discard-all":
      return false
    default:
      return assertNever(running)
  }
}

/** Unmerged files: listed with how they conflict, never staged here. */
function ConflictGroup({
  conflicts,
}: {
  readonly conflicts: readonly ConflictedFile[]
}) {
  const { t } = useTranslation("workingCopy")
  const headingId = useId()
  return (
    <section aria-labelledby={headingId} className="flex flex-col">
      <GroupHeading
        id={headingId}
        title={t("panel.conflicted")}
        count={conflicts.length}
      />
      <p className="px-3 pb-2 text-xs text-muted-foreground">
        {t("panel.conflictedHint")}
      </p>
      <ul className="flex flex-col px-3">
        {conflicts.map((conflict) => (
          <li
            key={conflict.path}
            className="flex min-w-0 items-center gap-2 py-1"
          >
            <ChangeStatusIcon status="conflicted" />
            <span className="flex min-w-0 flex-1 flex-col">
              <TruncatedText
                text={conflict.path}
                className="font-mono text-xs"
              />
              <span className="text-xs text-muted-foreground">
                {t(`conflict.${conflict.kind}`)}
              </span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}

function PanelSkeleton() {
  const { t } = useTranslation("workingCopy")
  return (
    <div
      role="status"
      aria-label={t("panel.reading")}
      className="flex flex-col gap-3 p-4"
    >
      <Skeleton className="h-4 w-1/3" />
      {Array.from({ length: 4 }, (_, row) => (
        <Skeleton key={row} className="h-4 w-full" />
      ))}
      <Skeleton className="mt-2 h-4 w-1/3" />
      <Skeleton className="h-4 w-2/3" />
    </div>
  )
}
