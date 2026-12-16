import { FolderGit2Icon, XIcon } from "lucide-react"
import { useEffect, useRef, useState, type PointerEvent } from "react"
import { useTranslation } from "react-i18next"

import { Button } from "@/shared/ui/components/ui/button"
import { Tabs, TabsList, TabsTrigger } from "@/shared/ui/components/ui/tabs"
import { cn } from "@/shared/ui/lib/utils"

import { parseRepositoryPath, type RepositoryPath } from "../../domain/path"
import type { KnownRepository } from "../../domain/repository"
import { tabDropIndex, tabShift, type TabSlot } from "../../domain/tab-drag"
import {
  useCloseRepository,
  useFocusRepository,
  useMoveRepositoryTab,
  useWorkspace,
} from "../hooks/use-workspace"

/** How far a pressed tab must move before it is dragged rather than clicked. */
const DRAG_THRESHOLD_PX = 4

/** A main-button press on a tab, not yet known to be a click or a drag. */
interface TabPress {
  readonly pointerId: number
  readonly path: RepositoryPath
  readonly startX: number
}

/** A tab being dragged along the row, or just dropped elsewhere. */
interface TabDrag {
  readonly path: RepositoryPath
  readonly fromIndex: number
  /** Where every tab sat when the drag began, in the tabs' order then. */
  readonly slots: readonly TabSlot[]
  readonly offset: number
  /**
   * The tabs when it was dropped elsewhere, null while it is dragged. The
   * row keeps its drop positions until the new order shows, so the tab
   * does not flash back to where it came from meanwhile.
   */
  readonly droppedOn: readonly KnownRepository[] | null
}

/**
 * The open repositories, one tab each, above the toolbar as in GitKraken.
 * A tab is dragged sideways to another place; Escape puts it back. Nothing
 * shows while no repository is open.
 */
export function RepositoryTabs() {
  const { t } = useTranslation("repositories")
  const workspace = useWorkspace()
  const focus = useFocusRepository()
  const close = useCloseRepository()
  const moveTab = useMoveRepositoryTab()
  const press = useRef<TabPress | null>(null)
  const tabElements = useRef(new Map<RepositoryPath, HTMLElement>())
  const [drag, setDrag] = useState<TabDrag | null>(null)

  const tabs = workspace.data?.tabs ?? []
  let shownDrag = drag
  if (drag !== null && drag.droppedOn !== null && drag.droppedOn !== tabs) {
    // The new order is in: each tab is now where it was dropped.
    setDrag(null)
    shownDrag = null
  }
  const dragging = drag !== null && drag.droppedOn === null

  // Escape reaches the document wherever the focus is: WebKit does not
  // focus a pressed button. Taken first, so nothing else closes on it.
  useEffect(() => {
    if (!dragging) {
      return
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault()
        event.stopPropagation()
        press.current = null
        setDrag(null)
      }
    }
    document.addEventListener("keydown", onKeyDown, { capture: true })
    return () => {
      document.removeEventListener("keydown", onKeyDown, { capture: true })
    }
  }, [dragging])

  if (tabs.length === 0) {
    return null
  }

  const measureSlots = (): readonly TabSlot[] | null => {
    const slots = tabs.flatMap((tab) => {
      const element = tabElements.current.get(tab.path)
      if (element === undefined) {
        return []
      }
      const { left, width } = element.getBoundingClientRect()
      return [{ left, width }]
    })
    return slots.length === tabs.length ? slots : null
  }

  const onPointerDown = (
    event: PointerEvent<HTMLElement>,
    path: RepositoryPath
  ) => {
    if (event.button !== 0) {
      return
    }
    press.current = { pointerId: event.pointerId, path, startX: event.clientX }
    // The drag goes on when the pointer leaves the row.
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  const onPointerMove = (event: PointerEvent<HTMLElement>) => {
    const pressed = press.current
    if (pressed?.pointerId !== event.pointerId) {
      return
    }
    const offset = event.clientX - pressed.startX
    if (dragging && drag.path === pressed.path) {
      setDrag({ ...drag, offset })
      return
    }
    if (Math.abs(offset) < DRAG_THRESHOLD_PX) {
      return
    }
    const slots = measureSlots()
    const fromIndex = tabs.findIndex((tab) => tab.path === pressed.path)
    if (slots !== null && fromIndex !== -1) {
      setDrag({ path: pressed.path, fromIndex, slots, offset, droppedOn: null })
    }
  }

  const onPointerUp = (event: PointerEvent<HTMLElement>) => {
    if (press.current?.pointerId !== event.pointerId) {
      return
    }
    press.current = null
    if (!dragging) {
      return
    }
    const toIndex = tabDropIndex(drag.slots, drag.fromIndex, drag.offset)
    if (toIndex === drag.fromIndex) {
      setDrag(null)
      return
    }
    setDrag({ ...drag, droppedOn: tabs })
    moveTab(drag.path, toIndex)
  }

  const onPointerCancel = () => {
    press.current = null
    setDrag(null)
  }

  const toIndex =
    shownDrag === null
      ? null
      : tabDropIndex(shownDrag.slots, shownDrag.fromIndex, shownDrag.offset)
  const shiftOf = (index: number): number => {
    if (shownDrag === null || toIndex === null) {
      return 0
    }
    return index === shownDrag.fromIndex
      ? shownDrag.offset
      : tabShift(shownDrag.slots, index, shownDrag.fromIndex, toIndex)
  }

  return (
    <Tabs
      value={workspace.data?.activePath ?? null}
      onValueChange={(value: unknown) => {
        const path =
          typeof value === "string" ? parseRepositoryPath(value) : null
        if (path !== null) {
          focus(path)
        }
      }}
      className="shrink-0 border-b bg-muted/40 px-2 py-1"
    >
      <TabsList
        aria-label={t("tabs.label")}
        className="h-9 max-w-full justify-start gap-1 overflow-x-auto bg-transparent"
      >
        {tabs.map((tab, index) => {
          const shift = shiftOf(index)
          const isDragged = shownDrag?.path === tab.path
          return (
            <div
              key={tab.path}
              ref={(element) => {
                if (element !== null) {
                  tabElements.current.set(tab.path, element)
                }
                return () => {
                  tabElements.current.delete(tab.path)
                }
              }}
              style={
                shift === 0
                  ? undefined
                  : { transform: `translateX(${shift}px)` }
              }
              className={cn(
                "group/tab flex items-center",
                isDragged && "relative z-10",
                // Only while dragging: once dropped, the tabs take their new
                // places at once instead of sliding back from the old ones.
                dragging &&
                  !isDragged &&
                  "transition-transform duration-150 motion-reduce:transition-none"
              )}
            >
              <TabsTrigger
                value={tab.path}
                className="max-w-48 touch-none pr-1 select-none"
                onPointerDown={(event) => {
                  onPointerDown(event, tab.path)
                }}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerCancel={onPointerCancel}
              >
                <FolderGit2Icon />
                <span className="truncate">{tab.name}</span>
              </TabsTrigger>
              {/* Out of the tab order: Cmd+W and the palette close the tab
                  shown, and a button inside each tab would double every stop. */}
              <Button
                variant="ghost"
                size="icon-xs"
                tabIndex={-1}
                aria-label={t("tabs.close", { name: tab.name })}
                onClick={() => {
                  close(tab.path)
                }}
              >
                <XIcon />
              </Button>
            </div>
          )
        })}
      </TabsList>
    </Tabs>
  )
}
