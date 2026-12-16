import {
  CircleCheckIcon,
  CircleDotIcon,
  CircleXIcon,
  ExternalLinkIcon,
  LoaderIcon,
  type LucideIcon,
} from "lucide-react"
import { useId, type ReactNode } from "react"
import { useTranslation } from "react-i18next"

import { assertNever } from "@/shared/domain"
import { TruncatedText } from "@/shared/ui/components/truncated-text"
import { Button } from "@/shared/ui/components/ui/button"
import { Separator } from "@/shared/ui/components/ui/separator"
import { Skeleton } from "@/shared/ui/components/ui/skeleton"
import { cn } from "@/shared/ui/lib/utils"

import type { PullRequestFile } from "../../domain/changes"
import { rollUpChecks } from "../../domain/checks"
import {
  canMerge,
  type Mergeability,
  type PullRequestDetail,
} from "../../domain/pull-request"
import { reviewerStatuses, rollUpReviews } from "../../domain/reviews"
import { useOpenPullRequest } from "../hooks/use-open-pull-request"
import type { PullRequestShown } from "../hooks/use-pull-request-target"
import {
  usePullRequest,
  usePullRequestChecks,
  usePullRequestFiles,
  usePullRequestReviews,
  type PullRequestTarget,
} from "../hooks/use-pull-requests"
import { ExternalLink } from "./external-link"
import { MergeButton } from "./merge-button"
import { PartFailure } from "./read-failure"
import { CheckStateIcon, FileStatusIcon, VerdictIcon } from "./status-icons"

/** A pull request open in the address, whatever became of reading it. */
type OpenPullRequestShown = Exclude<PullRequestShown, { readonly kind: "none" }>

/**
 * The detail panel while a pull request is open: whether it can be merged,
 * its checks, its reviews and the files it changes, whose diffs open in
 * the centre panel, as a commit's do. The centre panel says why when the
 * pull request cannot be read; this panel then stays quiet.
 */
export function PullRequestDetailPanel({
  shown,
}: {
  readonly shown: OpenPullRequestShown
}) {
  switch (shown.kind) {
    case "reading":
      return <PanelSkeleton />
    case "shown":
      return <PanelContent target={shown.target} openFile={shown.file} />
    // The centre panel says why, with its retry.
    case "origin-failed":
    case "not-on-github":
      return <Unreadable />
    default:
      return assertNever(shown)
  }
}

function Unreadable() {
  const { t } = useTranslation("pullRequests")
  return <p className="p-4 text-muted-foreground">{t("panel.unreadable")}</p>
}

function PanelSkeleton() {
  const { t } = useTranslation("pullRequests")
  return (
    <div
      role="status"
      aria-label={t("panel.reading")}
      className="flex flex-col gap-3 p-4"
    >
      <Skeleton className="h-5 w-1/2" />
      <Skeleton className="h-4 w-full" />
      <Skeleton className="mt-4 h-4 w-2/3" />
      <Skeleton className="h-4 w-2/3" />
    </div>
  )
}

interface PanelContentProps {
  readonly target: PullRequestTarget
  readonly openFile: string | null
}

function PanelContent({ target, openFile }: PanelContentProps) {
  const { t } = useTranslation("pullRequests")
  const detail = usePullRequest(target)
  if (detail.isPending) {
    return <PanelSkeleton />
  }
  if (detail.isError) {
    // The centre panel shows the failure, and its retry.
    return <Unreadable />
  }
  return (
    <section
      aria-label={t("panel.label")}
      className="flex h-full flex-col overflow-auto"
    >
      <MergeSection target={target} detail={detail.data} />
      <Separator />
      <ChecksSection target={target} detail={detail.data} />
      <Separator />
      <ReviewsSection target={target} />
      <Separator />
      <FilesSection target={target} openFile={openFile} />
    </section>
  )
}

/** A part of the panel: a heading, and what it says. */
function PanelPart({
  heading,
  children,
}: {
  readonly heading: string
  readonly children: ReactNode
}) {
  const headingId = useId()
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-2 p-4">
      <h3 id={headingId} className="text-sm font-medium">
        {heading}
      </h3>
      {children}
    </section>
  )
}

function PartSkeleton({ label }: { readonly label: string }) {
  return (
    <div role="status" aria-label={label} className="flex flex-col gap-1.5">
      <Skeleton className="h-4 w-3/4" />
      <Skeleton className="h-4 w-1/2" />
    </div>
  )
}

interface MergeStanding {
  readonly Icon: LucideIcon
  readonly tone: string
}

function standingOf(mergeability: Mergeability): MergeStanding {
  if (mergeability === "checking") {
    return { Icon: LoaderIcon, tone: "text-muted-foreground" }
  }
  return canMerge(mergeability)
    ? { Icon: CircleCheckIcon, tone: "text-diff-addition-strong" }
    : { Icon: CircleXIcon, tone: "text-diff-deletion-strong" }
}

/** Whether GitHub would merge it now, in words, and the way to merge it. */
function MergeSection({
  target,
  detail,
}: {
  readonly target: PullRequestTarget
  readonly detail: PullRequestDetail
}) {
  const { t } = useTranslation("pullRequests")
  const { Icon, tone } =
    detail.state === "open"
      ? standingOf(detail.mergeability)
      : { Icon: CircleDotIcon, tone: "text-muted-foreground" }
  const standing = t(
    detail.state === "open"
      ? `mergeability.${detail.mergeability}`
      : `mergeability.${detail.state}`
  )
  return (
    <PanelPart heading={t("mergeability.heading")}>
      <p role="status" className="flex items-start gap-2">
        <Icon aria-hidden className={cn("mt-0.5 size-4 shrink-0", tone)} />
        <span>{standing}</span>
      </p>
      <MergeButton target={target} detail={detail} />
    </PanelPart>
  )
}

function ChecksSection({
  target,
  detail,
}: {
  readonly target: PullRequestTarget
  readonly detail: PullRequestDetail
}) {
  const { t } = useTranslation("pullRequests")
  const checks = usePullRequestChecks(target, detail.headSha)
  return (
    <PanelPart heading={t("checks.heading")}>
      {checks.isPending ? (
        <PartSkeleton label={t("checks.reading")} />
      ) : checks.isError ? (
        <PartFailure
          text={t("checks.failed")}
          error={checks.error}
          onRetry={() => {
            void checks.refetch()
          }}
        />
      ) : (
        <>
          <p className="text-muted-foreground">
            {t(`checks.rollup.${rollUpChecks(checks.data)}`)}
          </p>
          {checks.data.length > 0 && (
            <ul className="flex flex-col gap-1">
              {checks.data.map((check, index) => (
                // Two tools may report checks of one name.
                <li
                  key={`${check.name}:${index}`}
                  className="flex min-w-0 items-center gap-2"
                >
                  <CheckStateIcon state={check.state} />
                  <TruncatedText text={check.name} className="flex-1" />
                  {check.url !== null && (
                    <ExternalLink
                      href={check.url}
                      aria-label={t("checks.open", { name: check.name })}
                      className="shrink-0 text-muted-foreground"
                    >
                      <ExternalLinkIcon className="size-3.5" />
                    </ExternalLink>
                  )}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </PanelPart>
  )
}

function ReviewsSection({ target }: { readonly target: PullRequestTarget }) {
  const { t } = useTranslation("pullRequests")
  const reviews = usePullRequestReviews(target)
  if (reviews.isPending || reviews.isError) {
    return (
      <PanelPart heading={t("reviews.heading")}>
        {reviews.isPending ? (
          <PartSkeleton label={t("reviews.reading")} />
        ) : (
          <PartFailure
            text={t("reviews.failed")}
            error={reviews.error}
            onRetry={() => {
              void reviews.refetch()
            }}
          />
        )}
      </PanelPart>
    )
  }
  const statuses = reviewerStatuses(
    reviews.data.reviews,
    reviews.data.requested
  )
  return (
    <PanelPart heading={t("reviews.heading")}>
      <p className="text-muted-foreground">
        {t(`reviews.rollup.${rollUpReviews(statuses)}`)}
      </p>
      {statuses.length > 0 && (
        <ul className="flex flex-col gap-1">
          {statuses.map(({ reviewer, verdict }) => (
            <li
              key={`${reviewer.kind}:${reviewer.name}`}
              className="flex min-w-0 items-center gap-2"
            >
              <VerdictIcon verdict={verdict} />
              <TruncatedText
                text={
                  reviewer.kind === "team"
                    ? t("reviews.team", { name: reviewer.name })
                    : reviewer.name
                }
                className="flex-1"
              />
              <span className="shrink-0 text-xs text-muted-foreground">
                {t(`reviews.verdict.${verdict}`)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </PanelPart>
  )
}

function FilesSection({ target, openFile }: PanelContentProps) {
  const { t } = useTranslation("pullRequests")
  const files = usePullRequestFiles(target)
  const { openFile: onOpenFile } = useOpenPullRequest()
  if (files.isPending) {
    return (
      <div className="p-4">
        <PartSkeleton label={t("files.reading")} />
      </div>
    )
  }
  if (files.isError) {
    return (
      <div className="p-4">
        <PartFailure
          text={t("files.failed")}
          error={files.error}
          onRetry={() => {
            void files.refetch()
          }}
        />
      </div>
    )
  }
  const additions = files.data.reduce((sum, file) => sum + file.additions, 0)
  const deletions = files.data.reduce((sum, file) => sum + file.deletions, 0)
  return (
    <section className="flex flex-col gap-2 p-4">
      <h3 className="flex items-center justify-between gap-2 text-sm font-medium">
        {t("files.heading", { count: files.data.length })}
        {files.data.length > 0 && (
          <LineCounts additions={additions} deletions={deletions} />
        )}
      </h3>
      {files.data.length === 0 ? (
        <p className="text-muted-foreground">{t("files.none")}</p>
      ) : (
        <ul className="-mx-2 flex flex-col">
          {files.data.map((file) => (
            <li key={`${file.previousPath ?? ""}→${file.path}`}>
              <FileRow
                file={file}
                isOpen={openFile === file.path}
                onOpen={() => {
                  onOpenFile(file.path)
                }}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

interface FileRowProps {
  readonly file: PullRequestFile
  /** Its diff shows in the centre panel. */
  readonly isOpen: boolean
  readonly onOpen: () => void
}

function FileRow({ file, isOpen, onOpen }: FileRowProps) {
  const { t } = useTranslation("pullRequests")
  return (
    <Button
      variant="ghost"
      aria-current={isOpen ? "true" : undefined}
      aria-label={t("files.open", { path: file.path })}
      onClick={onOpen}
      className="h-auto w-full min-w-0 justify-start gap-2 px-2 py-1 font-normal aria-[current=true]:bg-muted"
    >
      <FileStatusIcon status={file.status} />
      <span className="flex min-w-0 flex-1 flex-col text-left">
        <TruncatedText text={file.path} className="font-mono text-xs" />
        {file.previousPath !== null && (
          <TruncatedText
            text={t("files.renamedFrom", { path: file.previousPath })}
            className="font-mono text-xs text-muted-foreground"
          />
        )}
      </span>
      <LineCounts additions={file.additions} deletions={file.deletions} />
    </Button>
  )
}

function LineCounts({
  additions,
  deletions,
}: {
  readonly additions: number
  readonly deletions: number
}) {
  const { t, i18n } = useTranslation("pullRequests")
  const format = new Intl.NumberFormat(i18n.language)
  return (
    <span className="shrink-0 font-mono text-xs tabular-nums">
      <span aria-hidden>
        <span className="text-diff-addition-strong">
          +{format.format(additions)}
        </span>{" "}
        <span className="text-diff-deletion-strong">
          −{format.format(deletions)}
        </span>
      </span>
      <span className="sr-only">
        {t("files.lines", {
          additions: format.format(additions),
          deletions: format.format(deletions),
        })}
      </span>
    </span>
  )
}
