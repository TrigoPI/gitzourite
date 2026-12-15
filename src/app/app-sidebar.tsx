import { useTranslation } from "react-i18next"

import { useActiveRepository } from "@/modules/repositories"
import { ScrollArea } from "@/shared/ui/components/ui/scroll-area"

import { GITZOURITE_MODULES } from "./modules"

const SECTIONS = GITZOURITE_MODULES.flatMap(({ SidebarSection }) =>
  SidebarSection === undefined ? [] : [SidebarSection]
)

const FOOTERS = GITZOURITE_MODULES.flatMap(({ SidebarFooter }) =>
  SidebarFooter === undefined ? [] : [SidebarFooter]
)

/**
 * The modules' sections, in the registry's order, and their footers pinned
 * below them, while a repository is open; until then, what will show here.
 */
export function AppSidebar() {
  const { t } = useTranslation()
  const repositoryOpen = useActiveRepository() !== null

  return (
    <aside
      aria-label={t("shell.sidebar")}
      className="flex h-full flex-col bg-sidebar text-sm text-sidebar-foreground"
    >
      {repositoryOpen && SECTIONS.length > 0 ? (
        <>
          <ScrollArea className="min-h-0 flex-1">
            <div className="flex flex-col gap-2 py-2">
              {SECTIONS.map((Section, index) => (
                // The registry is a fixed list: its order is a stable key.
                <Section key={index} />
              ))}
            </div>
          </ScrollArea>
          {FOOTERS.map((Footer, index) => (
            <Footer key={index} />
          ))}
        </>
      ) : (
        <p className="p-4 text-muted-foreground">{t("shell.sidebarEmpty")}</p>
      )}
    </aside>
  )
}
