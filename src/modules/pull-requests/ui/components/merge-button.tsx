import type { TFunction } from "i18next"
import { ChevronDownIcon, GitMergeIcon } from "lucide-react"
import { useId, useRef } from "react"
import { useTranslation } from "react-i18next"

import { assertNever } from "@/shared/domain"
import { Button } from "@/shared/ui/components/ui/button"
import { ButtonGroup } from "@/shared/ui/components/ui/button-group"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/shared/ui/components/ui/dropdown-menu"
import { Spinner } from "@/shared/ui/components/ui/spinner"

import { MERGE_METHODS, type MergeMethod } from "../../domain/merge"
import { canMerge, type PullRequestDetail } from "../../domain/pull-request"
import { useMergeActions } from "../hooks/use-merge-actions"
import { useAllowedMergeMethods } from "../hooks/use-merge-pull-request"
import type { PullRequestTarget } from "../hooks/use-pull-requests"

type Translate = TFunction<"pullRequests">

interface MergeButtonProps {
  readonly target: PullRequestTarget
  readonly detail: PullRequestDetail
}

/**
 * The merge button, split: the button opens the merge dialog on the
 * repository's preferred method; the arrow beside it picks the method the
 * dialog opens on. Both are greyed while GitHub would not merge it, the
 * section's words above saying why, and stay focusable.
 */
export function MergeButton({ target, detail }: MergeButtonProps) {
  const { t } = useTranslation("pullRequests")
  const { startMerge, merging } = useMergeActions()
  // Read only once the menu could be used; the dialog reads the same.
  const mergeable = detail.state === "open" && canMerge(detail.mergeability)
  const allowed = useAllowedMergeMethods(mergeable ? target : null).data
  const arrow = useRef<HTMLButtonElement>(null)
  const disabled = !mergeable || merging
  const start = (method: MergeMethod | null, opener: HTMLElement | null) => {
    startMerge({ target, pullRequest: detail, method }, opener)
  }

  return (
    <ButtonGroup className="self-start">
      {/* One element whatever the state, so the keyboard comes back to it
          after a merge greys it. */}
      <Button
        disabled={disabled}
        focusableWhenDisabled
        onClick={(event) => {
          start(null, event.currentTarget)
        }}
      >
        {merging ? <Spinner aria-hidden /> : <GitMergeIcon />}
        {t("mergeButton.label")}
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              ref={arrow}
              size="icon"
              aria-label={t("mergeButton.methods")}
              disabled={disabled}
              focusableWhenDisabled
              // Set apart from the main part, both being filled.
              className="border-l border-l-primary-foreground/25"
            >
              <ChevronDownIcon />
            </Button>
          }
        />
        <DropdownMenuContent align="start" className="w-auto min-w-48">
          <DropdownMenuGroup>
            <DropdownMenuLabel>{t("mergeButton.methods")}</DropdownMenuLabel>
            {MERGE_METHODS.map((method) => (
              <MethodItem
                key={method}
                method={method}
                // While the settings are read, or could not be, every
                // method stays open: the dialog reads them too, says why
                // if it cannot, and falls back from a disallowed one.
                disallowed={allowed?.[method] === false}
                onPick={() => {
                  start(method, arrow.current)
                }}
              />
            ))}
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </ButtonGroup>
  )
}

interface MethodItemProps {
  readonly method: MergeMethod
  readonly disallowed: boolean
  readonly onPick: () => void
}

/** One method; greyed, never hidden, when the repository disallows it. */
function MethodItem({ method, disallowed, onPick }: MethodItemProps) {
  const { t } = useTranslation("pullRequests")
  const labelId = useId()
  const hintId = useId()
  return (
    <DropdownMenuItem
      disabled={disallowed}
      aria-labelledby={labelId}
      aria-describedby={disallowed ? hintId : undefined}
      onClick={onPick}
    >
      <span id={labelId}>{methodLabel(method, t)}</span>
      {disallowed && (
        <span id={hintId} className="ml-auto pl-4 text-xs">
          {t("mergeDialog.methodDisallowed")}
        </span>
      )}
    </DropdownMenuItem>
  )
}

function methodLabel(method: MergeMethod, t: Translate): string {
  switch (method) {
    case "merge":
      return t("mergeButton.method.merge")
    case "squash":
      return t("mergeButton.method.squash")
    case "rebase":
      return t("mergeButton.method.rebase")
    default:
      return assertNever(method)
  }
}
