/**
 * Which of our native modal windows (sheets, dialogs: the shared OverlayShell) are open right now, and when the last one closed.
 *
 * Why: iOS cannot present a system picker (photo library, camera, document picker) while another native modal is still on screen
 * or still being dismissed. The picker then never appears, the touch layer of the closing modal stays up, and the screen looks
 * frozen. A menu that closes its sheet and launches the picker in the same tap hits exactly that. `waitForModalsToClose()`
 * lets the picker wait until every sheet is gone and UIKit has had a moment to finish dismissing it.
 */
let open = 0;
let lastClosedAt = 0;

export function modalOpened(): void {
  open += 1;
}

export function modalClosed(): void {
  open = Math.max(0, open - 1);
  lastClosedAt = Date.now();
}

export function openModalCount(): number {
  return open;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Resolves when no modal is open and the last one closed at least `settleMs` ago. Resolves at once when nothing was open
 * recently. Gives up after `timeoutMs` (a modal left open by mistake must not block the picker for ever).
 */
export async function waitForModalsToClose({ settleMs = 450, timeoutMs = 3000 }: { settleMs?: number; timeoutMs?: number } = {}): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (open === 0 && Date.now() - lastClosedAt >= settleMs) return;
    await sleep(40);
  }
}
