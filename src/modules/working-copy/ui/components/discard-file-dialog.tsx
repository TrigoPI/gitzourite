import { useTranslation } from "react-i18next"

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/shared/ui/components/ui/alert-dialog"
import { Spinner } from "@/shared/ui/components/ui/spinner"

import type { FileChange } from "../../domain/working-copy-status"

/**
 * Asks before throwing away one file's unstaged change, naming the file
 * and what becomes of it: back to what is staged or committed of it, or
 * deleted when git does not track it. The discard runs in the provider,
 * which closes the dialog once it ends.
 */
export function DiscardFileDialog({
  change,
  discarding,
  onClose,
  onConfirm,
}: {
  /** The change asked about; null while nothing is. */
  readonly change: FileChange | null
  readonly discarding: boolean
  readonly onClose: () => void
  readonly onConfirm: (change: FileChange) => void
}) {
  const { t } = useTranslation("workingCopy")
  return (
    <AlertDialog
      open={change !== null}
      onOpenChange={(next) => {
        if (!next && !discarding) {
          onClose()
        }
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t("discardFile.title")}</AlertDialogTitle>
          {change !== null && (
            <AlertDialogDescription>
              {change.status === "untracked"
                ? t("discardFile.untracked", { path: change.path })
                : t("discardFile.tracked", { path: change.path })}{" "}
              {t("discard.irreversible")}
            </AlertDialogDescription>
          )}
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={discarding}>
            {t("discard.cancel")}
          </AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={discarding}
            onClick={() => {
              if (change !== null) {
                onConfirm(change)
              }
            }}
          >
            {discarding && <Spinner aria-hidden />}
            {t("discardFile.confirm")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
