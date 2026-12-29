import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';

import { getString, remove, setString, STORAGE_KEYS, storageKeyFor } from '@/lib/storage';
import { useSession } from '@/store/auth';

/** Show the intro shortly after the home screen has loaded (v1: 1.5 s for admins). */
export const ONBOARDING_DELAY_MS = 1500;

/** Completion flag for one user. Per-user for every role (v1 used one global key for admins). */
export const onboardingKeyFor = (userId: string): string => storageKeyFor(STORAGE_KEYS.permissionsOnboardingDone, userId);

export async function isOnboardingDone(userId: string): Promise<boolean> {
  return (await getString(onboardingKeyFor(userId))) === 'true';
}

export async function markOnboardingDone(userId: string): Promise<void> {
  await setString(onboardingKeyFor(userId), 'true');
}

/**
 * Users whose permission intro is out of the way in this app run: it was finished or skipped just now, or it had already been done. Other
 * parts of the home screen (the metric cards' one-time peek) wait for this so nothing moves behind the dialog.
 */
const settledUsers = new Set<string>();
const settledListeners = new Set<() => void>();
function markSettled(userId: string): void {
  if (!userId || settledUsers.has(userId)) return;
  settledUsers.add(userId);
  settledListeners.forEach((l) => l());
}

/** Forget completion so the intro appears again (e.g. right after a fresh registration). */
export async function resetOnboarding(userId: string): Promise<void> {
  settledUsers.delete(userId);
  await remove(onboardingKeyFor(userId));
}

/**
 * True once the signed-in user has no permission intro waiting or showing: it was already done on this device, or they finished / skipped it
 * a moment ago. False while it is still to come or on screen. The first time (a fresh install) this stays false until the intro is closed.
 */
export function useOnboardingSettled(): boolean {
  const userId = useSession()?.userId ?? '';
  useEffect(() => {
    if (!userId) return undefined;
    let cancelled = false;
    void isOnboardingDone(userId).then((done) => {
      if (!cancelled && done) markSettled(userId);
    });
    return () => {
      cancelled = true;
    };
  }, [userId]);
  return useSyncExternalStore(
    (onChange) => {
      settledListeners.add(onChange);
      return () => void settledListeners.delete(onChange);
    },
    () => !!userId && settledUsers.has(userId),
    () => false,
  );
}

/** Test helper: forget which users' intro is out of the way. */
export function resetOnboardingSettled(): void {
  settledUsers.clear();
}

/**
 * Decides whether `<PermissionOnboarding />` should show for the signed-in user: once per user per device, after a
 * short delay. Call from each home screen: `const { visible, complete } = usePermissionOnboarding();`.
 * Survives sign-out (the key is not session-scoped), so a returning user is not asked twice.
 */
export function usePermissionOnboarding(opts: { delayMs?: number } = {}): { visible: boolean; complete: () => void } {
  const userId = useSession()?.userId ?? '';
  const delayMs = opts.delayMs ?? ONBOARDING_DELAY_MS;
  // The user the intro is currently shown for; a different (or no) user means hidden.
  const [shownFor, setShownFor] = useState<string | null>(null);

  useEffect(() => {
    if (!userId) return undefined;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    void isOnboardingDone(userId).then((done) => {
      if (cancelled || done) return;
      timer = setTimeout(() => {
        if (!cancelled) setShownFor(userId);
      }, delayMs);
    });
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [userId, delayMs]);

  const complete = useCallback(() => {
    setShownFor(null);
    if (userId) {
      void markOnboardingDone(userId);
      markSettled(userId);
    }
  }, [userId]);

  return { visible: !!userId && shownFor === userId, complete };
}
