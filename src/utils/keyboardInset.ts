export type SheetFrame = { y: number; height: number };
export type KeyboardFrame = { screenY: number; height: number };

/**
 * How many points of a container are hidden by the software keyboard.
 *
 * React Native reports the keyboard both as its top edge (`screenY`) and as its height above the
 * navigation bar (`height`). Edge-to-edge Android windows are not resized by the system, so the
 * overlap is measured against the container's real position on screen. If the window *was* resized
 * instead, the container already ends above the keyboard and the overlap is 0, so it is never
 * applied twice.
 */
export function keyboardOverlap(frame: SheetFrame, keyboard: KeyboardFrame | null, screenHeight: number, bottomInset: number, useHeight: boolean): number {
  if (!keyboard || frame.height <= 0) return 0;
  const bottom = frame.y + frame.height;
  const fromTop = keyboard.screenY > 0 && keyboard.screenY < bottom ? bottom - keyboard.screenY : 0;
  const fromHeight = useHeight && keyboard.height > 0 ? bottom - (screenHeight - keyboard.height - bottomInset) : 0;
  const overlap = Math.max(fromTop, fromHeight, 0);
  return Math.round(Math.min(overlap, frame.height * 0.8));
}

/** Sheet height: comfortable when the keyboard is closed, and all space above the keyboard when it is open. */
export function sheetHeight(containerHeight: number, overlap: number, topInset: number, preferredRatio = 0.72): number {
  const available = Math.max(0, containerHeight - overlap - topInset - 12);
  if (overlap > 0) return available;
  return Math.min(available, Math.max(Math.round(containerHeight * preferredRatio), 460));
}

/**
 * Scroll offset that brings a focused field fully into a scroll viewport, or null when it is
 * already visible. A field taller than the viewport is aligned to its top so the caret area shows.
 */
export function revealOffset(target: { y: number; height: number }, viewport: { offset: number; height: number }, margin = 16): number | null {
  if (viewport.height <= 0) return null;
  const top = target.y - margin;
  const bottom = target.y + target.height + margin;
  if (top < viewport.offset) return Math.max(0, top);
  if (bottom > viewport.offset + viewport.height) return Math.max(0, target.height + margin * 2 > viewport.height ? top : bottom - viewport.height);
  return null;
}
