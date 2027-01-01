import { shouldIgnoreKeydown } from '@bash-fighter/input';
import { BINDING_FIELDS, type KeyBinding } from '@bash-fighter/input';
import type { MoveReferencePanel } from '../ui/move-reference-panel.ts';
import type { SettingsPanel } from '../ui/settings-panel.ts';
import type { FeedbackPanel } from '../ui/feedback-panel.ts';
import type { MatchSession } from './match-session.ts';

/** True when a keystroke belongs to whatever the player is typing into, so
 * no global shortcut may act on it.
 *
 * From real player feedback, 2026-09-14: "Writing on the feedback form
 * still toggles the (C)ontrol window". Typing "camera" into the feedback
 * box opened the Controls panel on the c, and an m opened the move
 * reference -- while the player was in the middle of telling us what was
 * wrong with the game. The fighter's own inputs already knew to stand
 * aside for text entry (`shouldIgnoreKeydown`); these window-level
 * shortcuts did not. */
function isTypingKeystroke(e: KeyboardEvent): boolean {
  return shouldIgnoreKeydown(e.target, e.code);
}

function isKeyBoundToAny(code: string, expectedCode: string, bindings: readonly KeyBinding[]): boolean {
  return bindings.some((b) => BINDING_FIELDS.some((f) => b[f] === code || b[f] === expectedCode));
}

function localPlayerBindings(session: MatchSession, settingsPanel: SettingsPanel): KeyBinding[] {
  const { p1, p2 } = settingsPanel.current();
  return session.isLocalMatchRunning() ? [p1, p2] : [p1];
}

/** True when a C/M panel shortcut should fire: unmodified (no Ctrl/Cmd/Alt)
 * and not bound to an action of a local player (#325). */
export function shouldTriggerPanelShortcut(
  e: Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'metaKey' | 'altKey'>,
  letter: string,
  expectedCode: string,
  localBindings: readonly KeyBinding[],
): boolean {
  if (e.ctrlKey || e.metaKey || e.altKey) return false;
  if (e.key.toLowerCase() !== letter) return false;
  return !isKeyBoundToAny(e.code, expectedCode, localBindings);
}

/** Window-level shortcuts: C (Controls), M (move reference), and the
 * developer keys F3 (debug overlay), TAB (cycle survivors) and O (overview)
 * while spectating a local match. Controls and Moves never stack (#477):
 * opening one closes the other, and both stand aside while Feedback is
 * open so nobody loses typed feedback. */
export function installShortcuts(
  session: MatchSession,
  settingsPanel: SettingsPanel,
  movesPanel: MoveReferencePanel,
  feedbackPanel?: Pick<FeedbackPanel, 'isOpen'>,
): void {
  window.addEventListener('keydown', (e) => {
    if (isTypingKeystroke(e)) return;
    if (feedbackPanel?.isOpen) return;
    if (shouldTriggerPanelShortcut(e, 'c', 'KeyC', localPlayerBindings(session, settingsPanel))) {
      if (settingsPanel.isOpen) settingsPanel.hide();
      else if (movesPanel.isOpen) {
        session.withPanelSwitch(() => {
          movesPanel.hide();
          settingsPanel.show(session.isLocalMatchRunning());
        });
      } else settingsPanel.show(session.isLocalMatchRunning());
    }
  });

  window.addEventListener('keydown', (e) => {
    if (isTypingKeystroke(e)) return;
    if (feedbackPanel?.isOpen) return;
    if (shouldTriggerPanelShortcut(e, 'm', 'KeyM', localPlayerBindings(session, settingsPanel))) {
      if (movesPanel.isOpen) movesPanel.hide();
      else if (settingsPanel.isOpen) {
        session.withPanelSwitch(() => {
          settingsPanel.hide();
          movesPanel.show(undefined, session.isLocalMatchRunning());
        });
      } else movesPanel.show(undefined, session.isLocalMatchRunning());
    }
  });

  window.addEventListener('keydown', (e) => {
    if (isTypingKeystroke(e)) return;
    const spectator = session.spectator;
    if (e.code === 'F3') {
      e.preventDefault();
      session.match?.toggleDebug();
      session.netMatch?.toggleDebug();
    } else if (e.code === 'Tab' && spectator?.isActive) {
      e.preventDefault();
      spectator.cycleNext();
    } else if (e.code === 'KeyO' && spectator?.isActive) {
      e.preventDefault();
      spectator.toggleOverview();
    }
  });
}
