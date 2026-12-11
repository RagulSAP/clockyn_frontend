import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, renderHook, waitFor } from '@testing-library/react-native';

import { authApi } from '@/api';
import { useWebEmployeeBlock } from '@/components/layout/bootstrap/useWebEmployeeBlock';
import { toast } from '@/components/ui';
import { goToWelcome } from '@/lib/navigation';
import { queryClient } from '@/lib/query/queryClient';
import { STORAGE_KEYS, setString, storageKeyFor } from '@/lib/storage';
import { getSession, useAuthStore } from '@/store/auth';
import { signOutNoticeMessage, useUiStore } from '@/store/ui';
import type { DeviceVerifyResult, LoginResult } from '@/types/api/auth';

import { useLoginFlow } from '../hooks/useLoginFlow';
import { EMPLOYEE_MOBILE_ONLY_MESSAGE, isRoleBlockedOnPlatform } from '../utils/employeeAccess';

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: jest.fn(() => true), dismissAll: jest.fn() };
let mockWeb = false;

jest.mock('expo-router', () => ({ useRouter: () => mockRouter, router: mockRouter }));
jest.mock('@/lib/navigation', () => ({ ...jest.requireActual('@/lib/navigation'), goToWelcome: jest.fn() }));
// The jest platform is iOS: behave as the production web build (no browser-test override) when `mockWeb` is on.
jest.mock('../utils/employeeAccess', () => {
  const actual = jest.requireActual('../utils/employeeAccess');
  return {
    ...actual,
    isRoleBlockedOnPlatform: (roleId: unknown) => actual.isRoleBlockedOnPlatform(roleId, mockWeb ? 'web' : 'ios', false),
  };
});
jest.mock('@/api', () => ({
  authApi: { verifyDeviceToken: jest.fn(), requestOtp: jest.fn(), verifyOtp: jest.fn(), login: jest.fn() },
  homeApi: { getDashboardStats: jest.fn().mockResolvedValue({}), getBranches: jest.fn().mockResolvedValue([]) },
  companyApi: { getCompanyDetails: jest.fn().mockRejectedValue(new Error('none')) },
  attendanceApi: { getToday: jest.fn().mockResolvedValue({}) },
  faceApi: { isFaceRegistered: jest.fn().mockResolvedValue(true) },
}));
jest.mock('@/components/layout/bootstrap/pushToken', () => ({ refreshPushToken: jest.fn().mockResolvedValue(undefined) }));
jest.mock('@/lib/platform/notifications', () => ({ registerForPush: jest.fn().mockResolvedValue(null) }));

const api = authApi as jest.Mocked<typeof authApi>;
const MOBILE = '9876543210';
const tokenKey = storageKeyFor(STORAGE_KEYS.deviceToken, MOBILE);
const verifyResult = (over: Partial<DeviceVerifyResult> = {}): DeviceVerifyResult => ({
  success: true,
  skipOtp: true,
  deleted: false,
  inactive: false,
  deviceChangeApproved: false,
  sessionExpired: false,
  deviceMismatch: false,
  requestPending: false,
  message: '',
  ...over,
});
const lookup = (raw: Record<string, unknown>) => ({ raw: { success: true, ...raw } }) as unknown as LoginResult;
const base = { org_id: 'orgA', org_name: 'Alpha' };

const sessionFor = (roleId: 1 | 2 | 3) =>
  ({ userId: `u${roleId}`, orgId: 'orgA', orgName: 'Alpha', roleId, accessToken: 't' }) as unknown as NonNullable<ReturnType<typeof getSession>>;

let errorToast: jest.SpyInstance;

beforeEach(async () => {
  jest.clearAllMocks();
  mockWeb = false;
  useAuthStore.setState({ session: null, hydrated: true });
  useUiStore.setState({ signOutNotice: null });
  await AsyncStorage.clear();
  errorToast = jest.spyOn(toast, 'error').mockImplementation(() => undefined as never);
});
afterEach(() => queryClient.clear());

describe('isRoleBlockedOnPlatform (the real rule)', () => {
  const real = jest.requireActual('../utils/employeeAccess').isRoleBlockedOnPlatform as typeof isRoleBlockedOnPlatform;
  it('on the web only an admin may sign in; managers and staff are blocked', () => {
    expect(real(1, 'web', false)).toBe(false);
    expect(real(2, 'web', false)).toBe(true);
    expect(real(3, 'web', false)).toBe(true);
    expect(real('3', 'web', false)).toBe(true);
  });
  it('on Android and iOS nobody is blocked', () => {
    for (const os of ['android', 'ios']) for (const r of [1, 2, 3]) expect(real(r, os, false)).toBe(false);
  });
  it('the browser-test build lifts the rule, and unknown roles are not blocked', () => {
    expect(real(3, 'web', true)).toBe(false);
    expect(real(null, 'web', false)).toBe(false);
    expect(real(undefined, 'web', false)).toBe(false);
  });
});

describe('sign-out notice', () => {
  it('explains that employees use the mobile app', () => {
    expect(signOutNoticeMessage('mobile_only')).toMatch(/mobile app on Android and iOS/);
  });
});

describe('signing in on the web', () => {
  async function loginAs(portal: 'admin' | 'staff', raw: Record<string, unknown>) {
    await setString(tokenKey, 'dev-1');
    api.verifyDeviceToken.mockResolvedValue(verifyResult());
    api.login.mockResolvedValue(lookup(raw));
    const { result } = await renderHook(() => useLoginFlow(portal));
    await act(async () => result.current.setMobile(MOBILE));
    await waitFor(() => expect(result.current.action).toBe('continue'));
    await act(async () => result.current.submit());
    return result;
  }

  it('a staff account gets NO session in a browser and is told to use the app', async () => {
    mockWeb = true;
    const result = await loginAs('staff', { ...base, user_id: 's1', role_id: 3 });
    await waitFor(() => expect(errorToast).toHaveBeenCalledWith(EMPLOYEE_MOBILE_ONLY_MESSAGE));
    expect(getSession()).toBeNull();
    expect(mockRouter.replace).not.toHaveBeenCalled();
    expect(result.current.state.loading).toBe(false);
  });

  it('a manager account gets NO session in a browser either', async () => {
    mockWeb = true;
    await loginAs('staff', { ...base, user_id: 'm1', role_id: 2 });
    await waitFor(() => expect(errorToast).toHaveBeenCalledWith(EMPLOYEE_MOBILE_ONLY_MESSAGE));
    expect(getSession()).toBeNull();
  });

  it('an admin still signs in on the web', async () => {
    mockWeb = true;
    await loginAs('admin', { ...base, user_id: 'u1', role_id: 1 });
    await waitFor(() => expect(getSession()?.roleId).toBe(1));
    expect(mockRouter.replace).toHaveBeenCalledWith('/admin/home');
  });

  it('a staff account still signs in on a phone', async () => {
    mockWeb = false;
    await loginAs('staff', { ...base, user_id: 's1', role_id: 3 });
    await waitFor(() => expect(getSession()?.roleId).toBe(3));
    expect(mockRouter.replace).toHaveBeenCalledWith('/staff/home');
  });
});

describe('a manager / staff session found in the browser', () => {
  it.each([2, 3] as const)('role %i is signed out, the landing page gets the reason, and the welcome screen opens', async (role) => {
    mockWeb = true;
    useAuthStore.setState({ session: sessionFor(role), hydrated: true });
    await renderHook(() => useWebEmployeeBlock());
    await waitFor(() => expect(getSession()).toBeNull());
    await waitFor(() => expect(goToWelcome).toHaveBeenCalled());
    expect(useUiStore.getState().signOutNotice).toBe('mobile_only');
  });

  it('an admin session is left alone on the web', async () => {
    mockWeb = true;
    useAuthStore.setState({ session: sessionFor(1), hydrated: true });
    await renderHook(() => useWebEmployeeBlock());
    await act(async () => undefined);
    expect(getSession()?.roleId).toBe(1);
    expect(goToWelcome).not.toHaveBeenCalled();
  });

  it('a staff session is left alone on a phone', async () => {
    mockWeb = false;
    useAuthStore.setState({ session: sessionFor(3), hydrated: true });
    await renderHook(() => useWebEmployeeBlock());
    await act(async () => undefined);
    expect(getSession()?.roleId).toBe(3);
    expect(goToWelcome).not.toHaveBeenCalled();
  });

  it('waits for the saved session to load before deciding', async () => {
    mockWeb = true;
    useAuthStore.setState({ session: sessionFor(3), hydrated: false });
    await renderHook(() => useWebEmployeeBlock());
    await act(async () => undefined);
    expect(getSession()?.roleId).toBe(3);
    await act(async () => useAuthStore.setState({ hydrated: true }));
    await waitFor(() => expect(getSession()).toBeNull());
  });
});
