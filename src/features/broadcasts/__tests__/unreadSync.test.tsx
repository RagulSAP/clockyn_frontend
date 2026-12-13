import React from 'react';
import { AppState } from 'react-native';
import { act, render, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import { homeForRole, routes } from '@/config/routes';
import { areaOfRoute } from '@/components/layout/bootstrap/notificationGlue';
import { ADMIN_AREA_ROLES, resolveAreaGuard, STAFF_AREA_ROLES } from '@/lib/routeGuard';

import { signInTestAdmin } from '../../settings/__tests__/testHelpers';
import { useBroadcastUnreadSync } from '../hooks/useBroadcastUnreadSync';

jest.mock('expo-router', () => ({ useFocusEffect: () => undefined, router: {}, useRouter: () => ({}) }));

const mockUnread = jest.fn();
jest.mock('@/api/broadcasts', () => ({ getUnreadCount: (...a: unknown[]) => mockUnread(...a) }));

function Sync() {
  useBroadcastUnreadSync();
  return null;
}

describe('useBroadcastUnreadSync', () => {
  const listeners: ((s: string) => void)[] = [];
  let spy: jest.SpyInstance;
  let state = 'active';

  beforeEach(() => {
    jest.clearAllMocks();
    listeners.length = 0;
    state = 'active';
    spy = jest.spyOn(AppState, 'addEventListener').mockImplementation(((_: string, fn: (s: string) => void) => {
      listeners.push(fn);
      return { remove: () => listeners.splice(listeners.indexOf(fn), 1) };
    }) as never);
    Object.defineProperty(AppState, 'currentState', { configurable: true, get: () => state });
    mockUnread.mockResolvedValue(1);
    signInTestAdmin();
  });
  afterEach(() => {
    jest.restoreAllMocks();
    Object.defineProperty(AppState, 'currentState', { configurable: true, value: 'active', writable: true });
  });

  const change = async (next: string) => {
    state = next;
    await act(async () => listeners.forEach((l) => l(next)));
  };

  it('loads the count as soon as a session exists and again every time the app returns to the foreground', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
    await render(
      <QueryClientProvider client={client}>
        <Sync />
      </QueryClientProvider>,
    );
    await waitFor(() => expect(mockUnread).toHaveBeenCalledTimes(1));
    expect(mockUnread).toHaveBeenCalledWith('user-1', 'org-1');
    await change('background');
    expect(mockUnread).toHaveBeenCalledTimes(1);
    await change('active');
    await waitFor(() => expect(mockUnread).toHaveBeenCalledTimes(2));
    spy.mockRestore();
  });
});

describe('route guards for the Offers & Updates routes', () => {
  const guard = (allowed: readonly (1 | 2 | 3)[], role: unknown) => resolveAreaGuard({ hydrated: true, role, allowed });

  it('belong to the area of their prefix', () => {
    expect(areaOfRoute(routes.admin.updates.list)).toBe('admin');
    expect(areaOfRoute(routes.admin.updates.detail)).toBe('admin');
    expect(areaOfRoute(routes.staff.updates.list)).toBe('staff');
    expect(areaOfRoute(routes.staff.updates.detail)).toBe('staff');
  });

  it('the admin area lets admins in and sends staff to their own home (and the other way round)', () => {
    expect(guard(ADMIN_AREA_ROLES, 1)).toEqual({ status: 'allow' });
    expect(guard(ADMIN_AREA_ROLES, 3)).toEqual({ status: 'redirect', href: homeForRole(3) });
    expect(guard(STAFF_AREA_ROLES, 2)).toEqual({ status: 'allow' });
    expect(guard(STAFF_AREA_ROLES, 3)).toEqual({ status: 'allow' });
    expect(guard(STAFF_AREA_ROLES, 1)).toEqual({ status: 'redirect', href: homeForRole(1) });
  });

  it('signed-out visitors go to the welcome screen', () => {
    expect(guard(ADMIN_AREA_ROLES, null)).toEqual({ status: 'redirect', href: routes.welcome });
    expect(guard(STAFF_AREA_ROLES, undefined)).toEqual({ status: 'redirect', href: routes.welcome });
  });
});
