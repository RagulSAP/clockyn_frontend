// Global jest setup for Clockyn unit tests.
// Native modules are mocked per-test or in `src/test/mocks`; keep this file minimal.

// The app has no default backend address (src/config/env.ts); tests use a fixed local one.
process.env.EXPO_PUBLIC_API_BASE_URL = process.env.EXPO_PUBLIC_API_BASE_URL || 'http://localhost:8080';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

// Chat sounds need the native audio module, which does not exist under jest: every test gets a silent stand-in.
// A test that checks the sounds themselves asks for the real module: jest.requireActual('@/lib/platform/chatSounds').
jest.mock('@/lib/platform/chatSounds', () => ({
  playChatSound: jest.fn(),
  setChatSoundsEnabled: jest.fn(),
  chatSoundsEnabled: jest.fn(() => true),
  resetChatSoundsForTests: jest.fn(),
  MIN_GAP_MS: { send: 120, receive: 300 },
}));

