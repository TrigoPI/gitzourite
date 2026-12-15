import { LanguagesIcon } from "lucide-react"
import { useTranslation } from "react-i18next"

import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
} from "@/shared/ui/components/ui/command"
import { useTheme } from "@/shared/ui/hooks/use-theme"
import { SUPPORTED_LANGUAGES } from "@/shared/ui/i18n/languages"
import type { PaletteSection } from "@/shared/ui/module"

import { THEME_ENTRIES } from "./theme-entries"

interface CommandPaletteProps {
  readonly open: boolean
  readonly onOpenChange: (open: boolean) => void
  /** The modules' entries, above the shell's own. */
  readonly sections: readonly PaletteSection[]
}

/**
 * Cmd/Ctrl+K: every screen and useful action, reachable by keyboard: the
 * modules' entries, then the theme and the language.
 */
export function CommandPalette({
  open,
  onOpenChange,
  sections,
}: CommandPaletteProps) {
  const { t, i18n } = useTranslation()
  const { theme, setTheme } = useTheme()

  const run = (command: () => void) => () => {
    command()
    onOpenChange(false)
  }

  return (
    <CommandDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t("palette.title")}
      description={t("palette.description")}
    >
      <Command>
        <CommandInput placeholder={t("palette.search")} />
        <CommandList>
          <CommandEmpty>{t("palette.empty")}</CommandEmpty>
          {sections.map(({ heading, commands }) => (
            <CommandGroup key={heading} heading={heading}>
              {commands.map(
                ({ id, label, icon: Icon, shortcut, run: command }) => (
                  <CommandItem
                    key={id}
                    value={id}
                    keywords={[label]}
                    onSelect={run(command)}
                  >
                    <Icon />
                    {label}
                    {shortcut !== undefined && (
                      // Only macOS is built (CLAUDE.md, Scope of V1).
                      <CommandShortcut>
                        ⌘{shortcut.toUpperCase()}
                      </CommandShortcut>
                    )}
                  </CommandItem>
                )
              )}
            </CommandGroup>
          ))}
          <CommandGroup heading={t("palette.theme")}>
            {THEME_ENTRIES.map(({ theme: entry, label, Icon }) => (
              <CommandItem
                key={entry}
                data-checked={entry === theme}
                onSelect={run(() => {
                  setTheme(entry)
                })}
              >
                <Icon />
                {t(label)}
              </CommandItem>
            ))}
          </CommandGroup>
          <CommandGroup heading={t("palette.language")}>
            {SUPPORTED_LANGUAGES.map((language) => (
              <CommandItem
                key={language}
                data-checked={language === i18n.language}
                onSelect={run(() => {
                  void i18n.changeLanguage(language)
                })}
              >
                <LanguagesIcon />
                {t(`language.${language}`)}
              </CommandItem>
            ))}
          </CommandGroup>
        </CommandList>
      </Command>
    </CommandDialog>
  )
}
