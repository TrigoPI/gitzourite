/** Where a tab sat along the row when a drag began, in pixels. */
export interface TabSlot {
  readonly left: number
  readonly width: number
}

/**
 * The place a dragged tab would take if dropped now: as many places from
 * the start as there are other tabs whose middle its own middle has passed.
 * `offset` is how far the pointer has gone since the drag began.
 */
export function tabDropIndex(
  slots: readonly TabSlot[],
  fromIndex: number,
  offset: number
): number {
  const dragged = slots[fromIndex]
  if (dragged === undefined) {
    return fromIndex
  }
  const draggedMiddle = middleOf(dragged) + offset
  return slots.filter(
    (slot, index) => index !== fromIndex && middleOf(slot) < draggedMiddle
  ).length
}

/**
 * How far the tab at `index` moves aside while the tab at `fromIndex` hovers
 * over `toIndex`: the dragged tab's width and the gap after it, towards the
 * place it left, for each tab between the two; nothing for the others.
 */
export function tabShift(
  slots: readonly TabSlot[],
  index: number,
  fromIndex: number,
  toIndex: number
): number {
  if (index === fromIndex) {
    return 0
  }
  const step = slotStep(slots, fromIndex)
  if (fromIndex < index && index <= toIndex) {
    return -step
  }
  if (toIndex <= index && index < fromIndex) {
    return step
  }
  return 0
}

function middleOf({ left, width }: TabSlot): number {
  return left + width / 2
}

/** The room a tab takes in the row: its width, and the gap to a neighbour. */
function slotStep(slots: readonly TabSlot[], index: number): number {
  const slot = slots[index]
  if (slot === undefined) {
    return 0
  }
  const [first, second] = slots
  const gap =
    first === undefined || second === undefined
      ? 0
      : second.left - (first.left + first.width)
  return slot.width + gap
}
