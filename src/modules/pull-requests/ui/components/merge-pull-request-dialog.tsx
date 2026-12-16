import type { TFunction } from "i18next"
import { CircleAlertIcon } from "lucide-react"
import { useId, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

import type { GatewayError } from "@/shared/application"
import { assertNever } from "@/shared/domain"
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@/shared/ui/components/ui/alert"
import { Button } from "@/shared/ui/components/ui/button"
import { Checkbox } from "@/shared/ui/components/ui/checkbox"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/ui/components/ui/dialog"
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@/shared/ui/components/ui/field"
import { Input } from "@/shared/ui/components/ui/input"
import {
  RadioGroup,
  RadioGroupItem,
} from "@/shared/ui/components/ui/radio-group"
import { Skeleton } from "@/shared/ui/components/ui/skeleton"
import { Spinner } from "@/shared/ui/components/ui/spinner"
import { Textarea } from "@/shared/ui/components/ui/textarea"

import {
  canDeleteSourceBranch,
  chosenMergeMethod,
  editedMergeMessage,
  isWordedMergeMethod,
  MERGE_METHODS,
  mergeRequestOf,
  type AllowedMergeMethods,
  type MergeChoice,
  type MergeMessage,
  type MergeMessageEdits,
  type MergeMethod,
  type MergeRefusal,
  type MergeRequest,
} from "../../domain/merge"
import type { PullRequestDetail } from "../../domain/pull-request"
import { useGitHubErrorText } from "../hooks/github-error-text"
import type { MergeStart } from "../hooks/use-merge-actions"
import { useAllowedMergeMethods } from "../hooks/use-merge-pull-request"
import { GatewayDetails } from "./gateway-details"

type Translate = TFunction<"pullRequests">

const UNTOUCHED: MergeMessageEdits = { title: null, body: null }

interface MergePullRequestDialogProps {
  readonly open: boolean
  /** Kept once closed, so the text stays while the dialog animates out. */
  readonly start: MergeStart | null
  /** Where the keyboard goes back to on close; null: where it was. */
  readonly opener: HTMLElement | null
  readonly running: boolean
  /** Why GitHub refused the last merge sent from this opening, if it did. */
  readonly refusal: MergeRefusal | null
  /** How the last merge sent from this opening failed, if it did. */
  readonly failure: GatewayError | null
  readonly onClose: () => void
  readonly onMerge: (request: MergeRequest) => void
  /** Closes, and reads the pull request again: its branch moved. */
  readonly onReload: () => void
}

/**
 * Merges a pull request on GitHub: as a merge commit, a squash or a rebase
 * (those the repository disallows greyed), starting on the method it was
 * opened with; with an editable message for the two that write a commit,
 * and the remote branch deleted only when asked. While GitHub works the dialog can
 * be neither sent again nor closed; a refusal or a failure stays in it,
 * in words, with GitHub's own folded beneath.
 */
export function MergePullRequestDialog({
  open,
  start,
  opener,
  running,
  refusal,
  failure,
  onClose,
  onMerge,
  onReload,
}: MergePullRequestDialogProps) {
  // The dialog itself takes the keyboard first: the methods may still be
  // loading, and Tab then walks the form from its top.
  const popup = useRef<HTMLDivElement>(null)
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !running) {
          onClose()
        }
      }}
    >
      <DialogContent
        showCloseButton={false}
        className="sm:max-w-lg"
        ref={popup}
        initialFocus={popup}
        finalFocus={() => (opener?.isConnected === true ? opener : true)}
      >
        {start !== null && (
          // Mounted with the dialog, so each opening starts afresh.
          <MergeForm
            start={start}
            running={running}
            refusal={refusal}
            failure={failure}
            onCancel={onClose}
            onMerge={onMerge}
            onReload={onReload}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

interface MergeFormProps {
  readonly start: MergeStart
  readonly running: boolean
  readonly refusal: MergeRefusal | null
  readonly failure: GatewayError | null
  readonly onCancel: () => void
  readonly onMerge: (request: MergeRequest) => void
  readonly onReload: () => void
}

function MergeForm({
  start,
  running,
  refusal,
  failure,
  onCancel,
  onMerge,
  onReload,
}: MergeFormProps) {
  const { t } = useTranslation("pullRequests")
  const { pullRequest } = start
  const allowed = useAllowedMergeMethods(start.target)
  // The method it was opened on stands for a pick: one the repository
  // disallows falls back to the preferred one, as a pick does.
  const [picked, setPicked] = useState<MergeMethod | null>(start.method)
  const [edits, setEdits] = useState(UNTOUCHED)
  const [deleteBranch, setDeleteBranch] = useState(false)

  const method =
    allowed.data === undefined ? null : chosenMergeMethod(picked, allowed.data)
  const choice =
    method === null ? null : choiceOf(pullRequest, method, edits, deleteBranch)
  const request = choice === null ? null : mergeRequestOf(pullRequest, choice)
  // Its branch moved: what would be merged is not what was reviewed.
  const headMoved = refusal?.kind === "head-moved"
  const send = () => {
    if (request !== null && request.ok && !running && !headMoved) {
      onMerge(request.value)
    }
  }
  const { number } = pullRequest

  return (
    <form
      className="flex min-w-0 flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault()
        send()
      }}
    >
      <DialogHeader>
        <DialogTitle>{t("mergeDialog.title", { number })}</DialogTitle>
        <DialogDescription className="break-words">
          {t("mergeDialog.description", {
            title: pullRequest.title,
            source: pullRequest.source.branch,
            target: pullRequest.target,
          })}
        </DialogDescription>
      </DialogHeader>
      <MethodChoice
        allowed={allowed.data ?? null}
        failure={allowed.error}
        method={method}
        running={running}
        onRetry={() => {
          void allowed.refetch()
        }}
        onPick={setPicked}
      />
      {choice !== null && choice.method !== "rebase" && (
        <MessageFields
          message={choice.message}
          titleEmpty={request?.ok === false}
          disabled={running}
          onEdit={(edit) => {
            setEdits((current) => ({ ...current, ...edit }))
          }}
        />
      )}
      <DeleteBranchField
        pullRequest={pullRequest}
        checked={deleteBranch}
        disabled={running}
        onChange={setDeleteBranch}
      />
      {refusal !== null && <RefusalAlert refusal={refusal} />}
      {failure !== null && <FailureAlert failure={failure} onRetry={send} />}
      <DialogFooter>
        <Button
          type="button"
          variant="outline"
          disabled={running}
          onClick={onCancel}
        >
          {t("mergeDialog.cancel")}
        </Button>
        {headMoved ? (
          <Button type="button" onClick={onReload}>
            {t("mergeDialog.reload", { number })}
          </Button>
        ) : (
          <Button
            type="submit"
            disabled={request === null || !request.ok || running}
            focusableWhenDisabled
          >
            {running && <Spinner aria-hidden />}
            {running
              ? t("mergeDialog.submitting", { number })
              : submitText(method, number, t)}
          </Button>
        )}
      </DialogFooter>
    </form>
  )
}

/**
 * What the form would send: a method that writes a commit carries the
 * message as shown; a rebase carries none, its edits left aside for a
 * switch back.
 */
function choiceOf(
  pullRequest: PullRequestDetail,
  method: MergeMethod,
  edits: MergeMessageEdits,
  deleteSourceBranch: boolean
): MergeChoice {
  return isWordedMergeMethod(method)
    ? {
        method,
        message: editedMergeMessage(pullRequest, method, edits),
        deleteSourceBranch,
      }
    : { method, deleteSourceBranch }
}

/** The confirm button, naming what it does. */
function submitText(
  method: MergeMethod | null,
  number: number,
  t: Translate
): string {
  switch (method) {
    case null:
    case "merge":
      return t("mergeDialog.submit.merge", { number })
    case "squash":
      return t("mergeDialog.submit.squash", { number })
    case "rebase":
      return t("mergeDialog.submit.rebase", { number })
    default:
      return assertNever(method)
  }
}

interface MethodChoiceProps {
  readonly allowed: AllowedMergeMethods | null
  readonly failure: GatewayError | null
  readonly method: MergeMethod | null
  readonly running: boolean
  readonly onRetry: () => void
  readonly onPick: (method: MergeMethod) => void
}

/** Merge commit, squash or rebase; those the repository disallows greyed. */
function MethodChoice({
  allowed,
  failure,
  method,
  running,
  onRetry,
  onPick,
}: MethodChoiceProps) {
  const { t } = useTranslation("pullRequests")
  const gitHubErrorText = useGitHubErrorText()
  const legendId = useId()
  if (failure !== null) {
    return (
      <div role="alert" className="flex flex-col items-start gap-2">
        <p>{t("mergeDialog.methodsFailed")}</p>
        <p className="text-muted-foreground">{gitHubErrorText(failure.kind)}</p>
        <Button type="button" variant="outline" size="sm" onClick={onRetry}>
          {t("mergeDialog.retry")}
        </Button>
      </div>
    )
  }
  if (allowed === null) {
    return (
      <div
        role="status"
        aria-label={t("mergeDialog.readingMethods")}
        className="flex flex-col gap-2"
      >
        {MERGE_METHODS.map((kind) => (
          <Skeleton key={kind} className="h-9 w-full" />
        ))}
      </div>
    )
  }
  if (method === null) {
    return (
      <Alert variant="destructive">
        <CircleAlertIcon />
        <AlertTitle className="whitespace-normal">
          {t("mergeDialog.noMethod")}
        </AlertTitle>
      </Alert>
    )
  }
  return (
    <FieldSet disabled={running}>
      <FieldLegend id={legendId} variant="label">
        {t("mergeDialog.method")}
      </FieldLegend>
      <RadioGroup
        aria-labelledby={legendId}
        value={method}
        onValueChange={(value) => {
          const kind = MERGE_METHODS.find((candidate) => candidate === value)
          if (kind !== undefined) {
            onPick(kind)
          }
        }}
      >
        {MERGE_METHODS.map((kind) => (
          <MethodOption key={kind} method={kind} allowed={allowed[kind]} />
        ))}
      </RadioGroup>
    </FieldSet>
  )
}

function MethodOption({
  method,
  allowed,
}: {
  readonly method: MergeMethod
  readonly allowed: boolean
}) {
  const { t } = useTranslation("pullRequests")
  const id = useId()
  const descriptionId = useId()
  return (
    <Field orientation="horizontal" data-disabled={!allowed}>
      <RadioGroupItem
        id={id}
        value={method}
        disabled={!allowed}
        aria-describedby={descriptionId}
      />
      <FieldContent>
        <FieldLabel htmlFor={id}>{methodName(method, t)}</FieldLabel>
        <FieldDescription id={descriptionId}>
          {allowed ? methodHint(method, t) : t("mergeDialog.methodDisallowed")}
        </FieldDescription>
      </FieldContent>
    </Field>
  )
}

function methodName(method: MergeMethod, t: Translate): string {
  switch (method) {
    case "merge":
      return t("mergeDialog.methods.merge")
    case "squash":
      return t("mergeDialog.methods.squash")
    case "rebase":
      return t("mergeDialog.methods.rebase")
    default:
      return assertNever(method)
  }
}

function methodHint(method: MergeMethod, t: Translate): string {
  switch (method) {
    case "merge":
      return t("mergeDialog.methods.mergeHint")
    case "squash":
      return t("mergeDialog.methods.squashHint")
    case "rebase":
      return t("mergeDialog.methods.rebaseHint")
    default:
      return assertNever(method)
  }
}

interface MessageFieldsProps {
  readonly message: MergeMessage
  readonly titleEmpty: boolean
  readonly disabled: boolean
  readonly onEdit: (edit: Partial<MergeMessageEdits>) => void
}

/** The commit's message, pre-filled for the method, editable. */
function MessageFields({
  message,
  titleEmpty,
  disabled,
  onEdit,
}: MessageFieldsProps) {
  const { t } = useTranslation("pullRequests")
  const titleId = useId()
  const bodyId = useId()
  return (
    <FieldSet disabled={disabled}>
      <Field data-invalid={titleEmpty}>
        <FieldLabel htmlFor={titleId}>
          {t("mergeDialog.commitTitle")}
        </FieldLabel>
        <Input
          id={titleId}
          autoComplete="off"
          spellCheck
          aria-invalid={titleEmpty}
          value={message.title}
          onChange={(event) => {
            onEdit({ title: event.target.value })
          }}
        />
        {titleEmpty && <FieldError>{t("mergeDialog.titleEmpty")}</FieldError>}
      </Field>
      <Field>
        <FieldLabel htmlFor={bodyId}>{t("mergeDialog.commitBody")}</FieldLabel>
        <Textarea
          id={bodyId}
          spellCheck
          className="max-h-40 min-h-16 font-mono text-xs md:text-xs"
          value={message.body}
          onChange={(event) => {
            onEdit({ body: event.target.value })
          }}
        />
      </Field>
    </FieldSet>
  )
}

interface DeleteBranchFieldProps {
  readonly pullRequest: PullRequestDetail
  readonly checked: boolean
  readonly disabled: boolean
  readonly onChange: (checked: boolean) => void
}

/** Opt-in; greyed for a fork's branch, which is not this repository's. */
function DeleteBranchField({
  pullRequest,
  checked,
  disabled,
  onChange,
}: DeleteBranchFieldProps) {
  const { t } = useTranslation("pullRequests")
  const id = useId()
  const hintId = useId()
  const deletable = canDeleteSourceBranch(pullRequest)
  const off = disabled || !deletable
  return (
    <Field orientation="horizontal" data-disabled={off}>
      <Checkbox
        id={id}
        checked={deletable && checked}
        disabled={off}
        aria-describedby={hintId}
        onCheckedChange={onChange}
      />
      <FieldContent>
        <FieldLabel htmlFor={id} className="break-all">
          {t("mergeDialog.deleteBranch", {
            branch: pullRequest.source.branch,
          })}
        </FieldLabel>
        <FieldDescription id={hintId}>
          {deletable
            ? t("mergeDialog.deleteBranchHint")
            : t("mergeDialog.deleteBranchFork")}
        </FieldDescription>
      </FieldContent>
    </Field>
  )
}

function RefusalAlert({ refusal }: { readonly refusal: MergeRefusal }) {
  const { t } = useTranslation("pullRequests")
  return (
    <Alert variant="destructive">
      <CircleAlertIcon />
      <AlertTitle className="whitespace-normal">
        {refusalText(refusal, t)}
      </AlertTitle>
      {refusal.details !== null && (
        <AlertDescription>
          <GatewayDetails details={refusal.details} />
        </AlertDescription>
      )}
    </Alert>
  )
}

function refusalText(refusal: MergeRefusal, t: Translate): string {
  switch (refusal.kind) {
    case "not-mergeable":
      return t("mergeDialog.refusal.notMergeable")
    case "head-moved":
      return t("mergeDialog.refusal.headMoved")
    case "method-not-allowed":
      return t("mergeDialog.refusal.methodNotAllowed")
    case "branch-protected":
      return t("mergeDialog.refusal.branchProtected")
    default:
      return assertNever(refusal)
  }
}

function FailureAlert({
  failure,
  onRetry,
}: {
  readonly failure: GatewayError
  readonly onRetry: () => void
}) {
  const { t } = useTranslation("pullRequests")
  const gitHubErrorText = useGitHubErrorText()
  return (
    <Alert variant="destructive">
      <CircleAlertIcon />
      <AlertTitle className="whitespace-normal">
        {t("mergeDialog.failed")}
      </AlertTitle>
      <AlertDescription className="flex flex-col items-start gap-2">
        <p>{gitHubErrorText(failure.kind)}</p>
        <Button type="button" variant="outline" size="sm" onClick={onRetry}>
          {t("mergeDialog.retry")}
        </Button>
        {failure.details !== null && (
          <GatewayDetails details={failure.details} />
        )}
      </AlertDescription>
    </Alert>
  )
}
