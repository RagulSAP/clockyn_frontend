/** The in-chat sounds: what plays when, and that a sound problem can never break a chat. (jest.setup.ts mocks the module for every other test.) */
import { AppState } from 'react-native';
import { createAudioPlayer, setAudioModeAsync } from 'expo-audio';

jest.mock('expo-audio', () => ({
  createAudioPlayer: jest.fn(),
  setAudioModeAsync: jest.fn(() => Promise.resolve()),
}));

const real = jest.requireActual('../chatSounds') as typeof import('../chatSounds');
const mockCreate = createAudioPlayer as unknown as jest.Mock;
const mockMode = setAudioModeAsync as unknown as jest.Mock;

type FakePlayer = { seekTo: jest.Mock; play: jest.Mock };
const players: FakePlayer[] = [];
const setAppState = (state: string) => Object.defineProperty(AppState, 'currentState', { value: state, configurable: true });

beforeEach(() => {
  jest.useFakeTimers();
  jest.setSystemTime(new Date('2026-12-04T10:00:00Z'));
  players.length = 0;
  mockCreate.mockReset().mockImplementation(() => {
    const p: FakePlayer = { seekTo: jest.fn(() => Promise.resolve()), play: jest.fn() };
    players.push(p);
    return p;
  });
  mockMode.mockClear();
  real.resetChatSoundsForTests();
  setAppState('active');
});
afterEach(() => jest.useRealTimers());

const later = (ms: number) => jest.setSystemTime(Date.now() + ms);

describe('playChatSound', () => {
  it('plays the sent tone from the start', () => {
    real.playChatSound('send');
    expect(mockCreate).toHaveBeenCalledTimes(1);
    expect(players[0].seekTo).toHaveBeenCalledWith(0);
    expect(players[0].play).toHaveBeenCalledTimes(1);
  });

  it('keeps one player per sound and replays it (no new player per message)', () => {
    real.playChatSound('receive');
    later(1000);
    real.playChatSound('receive');
    expect(mockCreate).toHaveBeenCalledTimes(1);
    expect(players[0].play).toHaveBeenCalledTimes(2);
  });

  it('is silent mode friendly: respects the silent switch and mixes with music, set up once', () => {
    real.playChatSound('send');
    later(1000);
    real.playChatSound('receive');
    expect(mockMode).toHaveBeenCalledTimes(1);
    expect(mockMode).toHaveBeenCalledWith({ playsInSilentMode: false, interruptionMode: 'mixWithOthers', shouldPlayInBackground: false });
  });

  it('a burst is one chime: the same sound twice inside its minimum gap plays once', () => {
    real.playChatSound('receive');
    real.playChatSound('receive');
    later(real.MIN_GAP_MS.receive - 1);
    real.playChatSound('receive');
    expect(players[0].play).toHaveBeenCalledTimes(1);
    later(2);
    real.playChatSound('receive');
    expect(players[0].play).toHaveBeenCalledTimes(2);
  });

  it('sending and receiving do not hold each other back', () => {
    real.playChatSound('send');
    real.playChatSound('receive');
    expect(players).toHaveLength(2);
    expect(players.every((p) => p.play.mock.calls.length === 1)).toBe(true);
  });

  it('can be muted and un-muted', () => {
    real.setChatSoundsEnabled(false);
    expect(real.chatSoundsEnabled()).toBe(false);
    real.playChatSound('send');
    expect(mockCreate).not.toHaveBeenCalled();
    real.setChatSoundsEnabled(true);
    real.playChatSound('send');
    expect(players[0].play).toHaveBeenCalledTimes(1);
  });

  it('plays nothing while the app is in the background (that is the push notification\'s job)', () => {
    setAppState('background');
    real.playChatSound('receive');
    expect(mockCreate).not.toHaveBeenCalled();
    setAppState('active');
    real.playChatSound('receive');
    expect(players[0].play).toHaveBeenCalledTimes(1);
  });

  it('never throws, whatever the audio system does (a sound must not break a chat)', () => {
    mockCreate.mockImplementationOnce(() => {
      throw new Error('no audio device');
    });
    expect(() => real.playChatSound('send')).not.toThrow();
    later(1000);
    mockCreate.mockImplementation(() => ({ seekTo: () => Promise.reject(new Error('seek failed')), play: () => { throw new Error('play failed'); } }));
    expect(() => real.playChatSound('send')).not.toThrow();
    mockMode.mockImplementationOnce(() => Promise.reject(new Error('mode failed')));
    real.resetChatSoundsForTests();
    expect(() => real.playChatSound('receive')).not.toThrow();
  });
});
