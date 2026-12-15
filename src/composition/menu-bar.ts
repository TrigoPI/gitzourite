import type { MenuBar } from "@/shared/application"
import { assertNever } from "@/shared/domain"
import { MockMenuBar } from "@/shared/infrastructure/mock/mock-menu-bar"
import { TauriMenuBar } from "@/shared/infrastructure/tauri-menu-bar"

import type { AppConfig } from "./config"

/** The shell's own service: the only code that names its adapters. */
export function createMenuBar({ dataSource }: AppConfig): MenuBar {
  switch (dataSource) {
    case "tauri":
      return new TauriMenuBar()
    case "mock":
      return new MockMenuBar()
    default:
      return assertNever(dataSource)
  }
}
