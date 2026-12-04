/**
 * In-chat sounds (like WhatsApp): a short "pop" when YOU send a message, a soft two-note chime when a message arrives while the chat
 * window is open. Used by the organisation chat (1:1 and group) and the Live Chat with support.
 *
 * One implementation for Android, iOS and the web (expo-audio plays on all three). The two tones are original files made for Clockyn
 * (assets/sounds, 13 KB and 33 KB), not anyone else's sound.
 *
 * Rules (so it feels right and never gets in the way):
 *  - never throws: a sound problem must not break sending or receiving a message;
 *  - respects the phone's silent / vibrate mode (`playsInSilentMode: false`) and mixes with music or a call instead of stopping it;
 *  - plays only while the app is in the foreground (a message that arrives in the background is the push notification's job);
 *  - a minimum gap per sound, so a burst of messages is one chime, not machine-gun noise;
 *  - `setChatSoundsEnabled(false)` mutes it (for a future "conversation tones" setting).
 */
import { AppState, Platform } from 'react-native';
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';

export type ChatSound = 'send' | 'receive';

const SOURCES: Record<ChatSound, number> = {
  send: require('../../../assets/sounds/message-send.wav'),
  receive: require('../../../assets/sounds/message-receive.wav'),
};

/** Shortest time between two plays of the same sound. */
export const MIN_GAP_MS: Record<ChatSound, number> = { send: 120, receive: 300 };

let enabled = true;
let configured = false;
const players: Partial<Record<ChatSound, AudioPlayer>> = {};
const lastPlayedAt: Partial<Record<ChatSound, number>> = {};

export function setChatSoundsEnabled(on: boolean): void {
  enabled = on;
}

export function chatSoundsEnabled(): boolean {
  return enabled;
}

function configureOnce(): void {
  if (configured) return;
  configured = true;
  void setAudioModeAsync({ playsInSilentMode: false, interruptionMode: 'mixWithOthers', shouldPlayInBackground: false }).catch(() => undefined);
}

/** Plays the sound once. Fire and forget. */
export function playChatSound(kind: ChatSound): void {
  try {
    if (!enabled) return;
    if (Platform.OS !== 'web' && AppState.currentState !== 'active') return;
    const now = Date.now();
    if (now - (lastPlayedAt[kind] ?? 0) < MIN_GAP_MS[kind]) return;
    lastPlayedAt[kind] = now;
    configureOnce();
    const player = (players[kind] ??= createAudioPlayer(SOURCES[kind]));
    void Promise.resolve(player.seekTo(0)).catch(() => undefined);
    player.play();
  } catch {
    // no sound is better than a broken chat
  }
}

/** Test helper: forget the players and the timers. */
export function resetChatSoundsForTests(): void {
  enabled = true;
  configured = false;
  for (const k of Object.keys(players) as ChatSound[]) delete players[k];
  for (const k of Object.keys(lastPlayedAt) as ChatSound[]) delete lastPlayedAt[k];
}
