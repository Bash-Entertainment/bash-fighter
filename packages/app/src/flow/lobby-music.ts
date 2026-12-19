import type { AudioManager } from '@bash-fighter/audio';

// Mobile browsers only count pointerup/touchend (not a touch pointerdown)
// as a user activation, so a context created on the first touch
// pointerdown stays suspended. Keyboard-only visitors never send a
// pointer event at all. So: listen to every activation-capable event,
// and keep re-trying resume() until the context actually runs (it can
// also be suspended later, e.g. iOS interrupting it for a phone call).
const UNLOCK_EVENTS = ['pointerdown', 'pointerup', 'touchend', 'keydown'] as const;

/** Unlocks audio on user gestures anywhere on the page (autoplay
 * policy); safe to call init multiple times. */
export function unlockAudioOnFirstGesture(audio: AudioManager): void {
  let lobbyStarted = false;
  const onGesture = (): void => {
    if (audio.isRunning) return;
    audio.initOnGesture();
    if (lobbyStarted) return;
    lobbyStarted = true;
    // Autoplay decision: the lobby loop starts on the first gesture, not
    // behind a further explicit "play music" click; a second dedicated
    // click would mean most visitors -- who click straight into a match
    // -- never hear it. Mute preference still applies (AudioManager's
    // isMuted default), and pauseLobbyMusic guarantees it never survives
    // into a match. Only the first gesture starts it: a later gesture
    // that merely resumes a suspended context must not restart the loop
    // in the middle of a match.
    audio.startLobbyMusic();
  };
  for (const type of UNLOCK_EVENTS) window.addEventListener(type, onGesture, { capture: true });
}

// Pre-match lobby music is owned entirely by screen state, never by sim
// state -- see the presentation-only rule in packages/audio/src/index.ts.
// Both call sites are a single line so it is obvious nothing here reads
// or writes anything simulation-related.
export function pauseLobbyMusic(audio: AudioManager): void {
  audio.stopLobbyMusic();
}
export function resumeLobbyMusic(audio: AudioManager): void {
  audio.startLobbyMusic();
}

// In-match music follows the same rule: started and stopped from the
// match flow's own events (begin, announced start, match over, teardown),
// never from sim state. Both calls are idempotent.
export function startMatchMusic(audio: AudioManager): void {
  audio.startMatchMusic();
}
export function stopMatchMusic(audio: AudioManager): void {
  audio.stopMatchMusic();
}
