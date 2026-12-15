import { useTranslation } from "react-i18next"

import { useActiveRepository } from "@/modules/repositories"
import { assertNever } from "@/shared/domain"
import { Button } from "@/shared/ui/components/ui/button"

import type { TokenSource } from "../../domain/credentials"
import { useAccountActions } from "../hooks/use-account-actions"
import { useGitHubAccountOf } from "../hooks/use-github-account"
import { CommandLine, GH_LOGOUT } from "./command-line"

/**
 * Through what the app calls GitHub, at the foot of the sidebar once
 * signed in: it concerns every repository, not the pull requests listed,
 * so it stays in sight whether their section is folded or not.
 */
export function GitHubAccountFooter() {
  const { t } = useTranslation("pullRequests")
  const repository = useActiveRepository()
  const account = useGitHubAccountOf(repository?.path ?? null)
  if (account?.kind !== "signed-in") {
    return null
  }
  return (
    <section
      aria-label={t("account.label")}
      className="border-t border-sidebar-border py-2"
    >
      <AccountLine source={account.source} />
    </section>
  )
}

/**
 * Only a pasted token can be forgotten from here: `gh`'s login is `gh`'s,
 * and is ended in a terminal.
 */
function AccountLine({ source }: { readonly source: TokenSource }) {
  const { t } = useTranslation("pullRequests")
  const { forget } = useAccountActions()
  switch (source) {
    case "gh":
      return (
        <div className="flex flex-col gap-1 px-3 text-xs text-muted-foreground">
          <p>{t("account.throughGh")}</p>
          <p>
            {t("account.ghSignOut")} <CommandLine command={GH_LOGOUT} />
          </p>
        </div>
      )
    case "keychain":
      return (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 px-3 text-xs text-muted-foreground">
          <p>{t("account.throughKeychain")}</p>
          <Button
            variant="ghost"
            size="xs"
            onClick={(event) => {
              forget(event.currentTarget)
            }}
          >
            {t("account.forget")}
          </Button>
        </div>
      )
    default:
      return assertNever(source)
  }
}
