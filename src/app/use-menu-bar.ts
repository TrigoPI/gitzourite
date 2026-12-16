import { useEffect, useEffectEvent, useReducer } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"

import { useContainer } from "@/composition/container-context"
import { useBranchesMenuBar } from "@/modules/branches"
import { useHistoryMenuBar } from "@/modules/history"
import { useIntegrationMenuBar } from "@/modules/integration"
import {
  useActiveRepository,
  useRepositoriesMenuBar,
} from "@/modules/repositories"
import { useStashesMenuBar } from "@/modules/stashes"
import { useWorkingCopyMenuBar } from "@/modules/working-copy"
import {
  commandsOf,
  withChoice,
  type MenuBarCommand,
  type MenuBarMenu,
  type MenuBarSubmenu,
  type MenuBarSystemEntry,
  type SystemCommand,
} from "@/shared/application"
import { useReloadRepository } from "@/shared/ui/hooks/use-reload-repository"
import { useTheme } from "@/shared/ui/hooks/use-theme"
import { SUPPORTED_LANGUAGES } from "@/shared/ui/i18n/languages"

import { THEME_ENTRIES } from "./theme-entries"

interface MenuBarPalette {
  readonly toggle: () => void
  /** Closes it, if it is open: a command chosen elsewhere takes over. */
  readonly close: () => void
}

/**
 * Keeps the system's menu bar in step with the app: its language, what is
 * open, and what can be done now. Each entry calls the same handler as the
 * toolbar, the sidebar or the palette.
 */
export function useMenuBar(palette: MenuBarPalette): void {
  const { t } = useTranslation()
  const { menuBar } = useContainer()
  const menus = useMenus(palette.toggle)
  // The system flips a check mark as its entry is chosen, even when the
  // choice changes nothing: each one draws the menus again.
  const [choices, countChoice] = useReducer((count: number) => count + 1, 0)

  // Runs the entry of the last render: the menus are drawn again only when
  // what they show changes, and a handler changes more often.
  const choose = useEffectEvent((id: string) => {
    const command = commandsOf(menus).find((entry) => entry.id === id)
    if (command === undefined) {
      return
    }
    if (command.id !== PALETTE_COMMAND) {
      palette.close()
    }
    command.run()
    if (command.checked !== undefined) {
      countChoice()
    }
  })
  const show = useEffectEvent(() => {
    menuBar
      .show(
        withChoice(menus, (id) => {
          choose(id)
        })
      )
      .catch(() => {
        toast.error(t("menuBar.failed"))
      })
  })

  // The menu bar is the system's, outside React's tree. Functions leave no
  // trace in JSON: this is what the menus show, and nothing else.
  const shown = JSON.stringify(menus)
  useEffect(() => {
    show()
  }, [menuBar, shown, choices])
}

const PALETTE_COMMAND = "shell:palette"

/**
 * The bar, from what the modules offer: the menus macOS expects where it
 * expects them, and between them the repository, its branches and its
 * history, from the widest to the narrowest.
 */
function useMenus(togglePalette: () => void): readonly MenuBarMenu[] {
  const { t } = useTranslation()
  const system = useSystemEntry()
  const repositoryOpen = useActiveRepository() !== null
  const reload = useReloadRepository()
  const repositories = useRepositoriesMenuBar()
  const branches = useBranchesMenuBar()
  const integration = useIntegrationMenuBar()
  const stashes = useStashesMenuBar()
  const workingCopy = useWorkingCopyMenuBar()
  const history = useHistoryMenuBar()
  const theme = useThemeMenu()
  const language = useLanguageMenu()

  const openPalette: MenuBarCommand = {
    kind: "command",
    id: PALETTE_COMMAND,
    label: t("palette.title"),
    enabled: true,
    shortcut: { letter: "K", shift: false },
    run: togglePalette,
  }
  const refresh: MenuBarCommand = {
    kind: "command",
    id: "shell:refresh",
    label: t("toolbar.refresh"),
    enabled: repositoryOpen,
    shortcut: { letter: "R", shift: false },
    run: () => {
      void reload()
    },
  }

  return [
    {
      id: "application",
      // macOS shows the application's own name there, whatever this says.
      label: APPLICATION_NAME,
      sections: [
        [system("about")],
        [system("services")],
        [system("hide"), system("hide-others"), system("show-all")],
        [system("quit")],
      ],
    },
    {
      id: "file",
      label: t("menuBar.menus.file"),
      sections: [
        [repositories.open, repositories.clone, repositories.recents],
        [repositories.moveTabLeft, repositories.moveTabRight],
        // Both answer to Cmd+W: the window's turn comes with the last tab.
        [repositories.closeTab ?? system("close-window")],
      ],
    },
    {
      // The clipboard's shortcuts work in the window's fields only while
      // this menu holds them.
      id: "edit",
      label: t("menuBar.menus.edit"),
      sections: [
        [system("undo"), system("redo")],
        [system("cut"), system("copy"), system("paste"), system("select-all")],
      ],
    },
    {
      id: "view",
      label: t("menuBar.menus.view"),
      sections: [[openPalette], [theme, language], [system("full-screen")]],
    },
    {
      id: "repository",
      label: t("menuBar.menus.repository"),
      sections: [
        [refresh, branches.fetch],
        [integration.pull, integration.pullModes, branches.push],
        [workingCopy.commit, workingCopy.stageAll, workingCopy.unstageAll],
        [stashes.stash, stashes.pop],
        [workingCopy.discardAll],
      ],
    },
    {
      id: "branch",
      label: t("menuBar.menus.branch"),
      sections: [
        [branches.create, branches.checkout],
        [branches.rename, branches.setUpstream],
        [integration.merge],
        [
          integration.showConflicts,
          integration.continueOperation,
          integration.abortOperation,
        ],
      ],
    },
    {
      id: "history",
      label: t("menuBar.menus.history"),
      sections: [
        [history.filter],
        [history.goToHead, workingCopy.show],
        [history.showRemotes, history.showTags],
      ],
    },
    {
      id: "window",
      label: t("menuBar.menus.window"),
      sections: [
        [system("minimize"), system("zoom")],
        [system("bring-all-to-front")],
      ],
    },
    {
      // The system's search of every menu, and nothing of ours.
      id: "help",
      label: t("menuBar.menus.help"),
      sections: [],
    },
  ]
}

const APPLICATION_NAME = "GitZourite"

const SYSTEM_LABELS = {
  about: "menuBar.system.about",
  services: "menuBar.system.services",
  hide: "menuBar.system.hide",
  "hide-others": "menuBar.system.hideOthers",
  "show-all": "menuBar.system.showAll",
  quit: "menuBar.system.quit",
  "close-window": "menuBar.system.closeWindow",
  undo: "menuBar.system.undo",
  redo: "menuBar.system.redo",
  cut: "menuBar.system.cut",
  copy: "menuBar.system.copy",
  paste: "menuBar.system.paste",
  "select-all": "menuBar.system.selectAll",
  "full-screen": "menuBar.system.fullScreen",
  minimize: "menuBar.system.minimize",
  zoom: "menuBar.system.zoom",
  "bring-all-to-front": "menuBar.system.bringAllToFront",
} as const satisfies Record<SystemCommand, string>

function useSystemEntry(): (command: SystemCommand) => MenuBarSystemEntry {
  const { t } = useTranslation()
  return (command) => ({
    kind: "system",
    command,
    label: t(SYSTEM_LABELS[command]),
  })
}

function useThemeMenu(): MenuBarSubmenu {
  const { t } = useTranslation()
  const { theme: current, setTheme } = useTheme()
  return {
    kind: "submenu",
    id: "shell:theme",
    label: t("palette.theme"),
    enabled: true,
    sections: [
      THEME_ENTRIES.map(({ theme, label }) => ({
        kind: "command",
        id: `shell:theme:${theme}`,
        label: t(label),
        enabled: true,
        checked: theme === current,
        run: () => {
          setTheme(theme)
        },
      })),
    ],
  }
}

function useLanguageMenu(): MenuBarSubmenu {
  const { t, i18n } = useTranslation()
  return {
    kind: "submenu",
    id: "shell:language",
    label: t("palette.language"),
    enabled: true,
    sections: [
      SUPPORTED_LANGUAGES.map((language) => ({
        kind: "command",
        id: `shell:language:${language}`,
        label: t(`language.${language}`),
        enabled: true,
        checked: language === i18n.language,
        run: () => {
          void i18n.changeLanguage(language)
        },
      })),
    ],
  }
}
