import { useEffect } from 'react';

import { isRoleBlockedOnPlatform } from '@/features/auth/utils/employeeAccess';
import { goToWelcome } from '@/lib/navigation';
import { signOut, useAuthHydrated, useRole } from '@/store/auth';

/**
 * Only an admin may be signed in on the WEB. A manager / staff session that shows up in a browser (restored after a refresh, a stale session
 * from before this rule, or a typed /staff/... address) is signed out at once and the landing page says why. Phones are never affected
 * (`isRoleBlockedOnPlatform` is false off the web); the browser tests lift the rule with EXPO_PUBLIC_ALLOW_WEB_EMPLOYEE=true.
 */
export function useWebEmployeeBlock(): void {
  const hydrated = useAuthHydrated();
  const role = useRole();
  useEffect(() => {
    if (!hydrated || !isRoleBlockedOnPlatform(role)) return;
    void signOut({ reason: 'mobile_only' })
      .catch(() => undefined)
      .then(() => {
        try {
          goToWelcome();
        } catch {
          // the route guards also redirect once the session is cleared
        }
      });
  }, [hydrated, role]);
}
