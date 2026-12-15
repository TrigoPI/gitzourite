import { useEffect, useEffectEvent, useState } from "react"
import { Outlet, useMatches } from "react-router"

import { RepositoryTabs, useActiveRepository } from "@/modules/repositories"
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@/shared/ui/components/ui/resizable"
import { matchedScreen } from "@/shared/ui/module"

import { AppSidebar } from "./app-sidebar"
import { AppToolbar } from "./app-toolbar"
import { CommandPalette } from "./command-palette"
import { GITZOURITE_MODULES } from "./modules"
import { ScreenDetailPanel } from "./screen-detail-panel"
import { useMenuBar } from "./use-menu-bar"
import { useModulePalette } from "./use-module-palette"

// The sidebar in pixels, the centre in percent of the window: the graph
// takes what the side panels leave.
const SIDEBAR = { defaultSize: 260, minSize: 180, maxSize: 420 }
const CENTRE_MIN_SIZE = "30%"

const PALETTE_LETTER = "k"

// The registry is a fixed list: its banners never change.
const BANNERS = GITZOURITE_MODULES.flatMap(({ Banner }) =>
  Banner === undefined ? [] : [Banner]
)

/** The letter pressed with Cmd (or Ctrl), lowercased, or null. */
function shortcutLetter(event: KeyboardEvent): string | null {
  return (event.metaKey || event.ctrlKey) && !event.altKey
    ? event.key.toLowerCase()
    : null
}

/**
 * GitKraken's layout: the toolbar, then the sidebar, the screen in the centre
 * and the detail panel, resizable against each other. The detail panel
 * shows only while the screen has something selected.
 */
export function AppLayout() {
  const [paletteOpen, setPaletteOpen] = useState(false)
  const sections = useModulePalette()
  const repository = useActiveRepository()
  const screen = matchedScreen(useMatches())
  const togglePalette = () => {
    setPaletteOpen((open) => !open)
  }
  const closePalette = () => {
    setPaletteOpen(false)
  }
  useMenuBar({ toggle: togglePalette, close: closePalette })

  // Reads the entries of the render the key arrives in.
  const runShortcut = useEffectEvent((event: KeyboardEvent) => {
    const letter = shortcutLetter(event)
    if (letter === null) {
      return
    }
    if (letter === PALETTE_LETTER) {
      event.preventDefault()
      togglePalette()
      return
    }
    const command = sections
      .flatMap((section) => section.commands)
      .find((entry) => entry.shortcut === letter)
    if (command !== undefined) {
      // Cmd+W closes the window too; a tab closed by it must not take the
      // window with it. A letter no entry serves keeps its usual effect.
      event.preventDefault()
      closePalette()
      command.run()
    }
  })

  // The shortcuts are a document-wide key listener, outside React's tree.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      runShortcut(event)
    }
    document.addEventListener("keydown", onKeyDown)
    return () => {
      document.removeEventListener("keydown", onKeyDown)
    }
  }, [])

  return (
    <div className="flex h-svh flex-col">
      <RepositoryTabs />
      <AppToolbar
        onOpenPalette={() => {
          setPaletteOpen(true)
        }}
      />
      <ResizablePanelGroup orientation="horizontal" className="min-h-0 flex-1">
        <ResizablePanel id="sidebar" {...SIDEBAR}>
          <AppSidebar />
        </ResizablePanel>
        <ResizableHandle />
        <ResizablePanel id="screen" minSize={CENTRE_MIN_SIZE}>
          <div className="flex h-full flex-col">
            {repository !== null &&
              BANNERS.map((Banner, index) => (
                // The list never changes, so its order is a stable key.
                <Banner key={index} />
              ))}
            <main className="min-h-0 flex-1 overflow-auto">
              <Outlet />
            </main>
          </div>
        </ResizablePanel>
        {screen !== null && (
          // Another screen's hook is another component's.
          <ScreenDetailPanel key={screen.id} screen={screen.handle} />
        )}
      </ResizablePanelGroup>
      <CommandPalette
        open={paletteOpen}
        onOpenChange={setPaletteOpen}
        sections={sections}
      />
    </div>
  )
}
