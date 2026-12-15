import type { ParseKeys } from "i18next"
import { MonitorIcon, MoonIcon, SunIcon } from "lucide-react"

import type { Theme } from "@/shared/ui/hooks/use-theme"

/** The themes to choose from, in the order the palette and the menu bar list them. */
export const THEME_ENTRIES = [
  { theme: "dark", label: "palette.themeDark", Icon: MoonIcon },
  { theme: "light", label: "palette.themeLight", Icon: SunIcon },
  { theme: "system", label: "palette.themeSystem", Icon: MonitorIcon },
] as const satisfies readonly {
  readonly theme: Theme
  readonly label: ParseKeys
  readonly Icon: typeof MoonIcon
}[]
