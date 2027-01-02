import { WinScreen } from '../ui/win-screen.ts';
import { TimedBrawlEndScreen } from '../ui/timed-brawl-end-screen.ts';
import { EndScreenVisit } from '../end-screen-beacon.ts';
import type { FeedbackPanel } from '../ui/feedback-panel.ts';
import type { MatchSession } from './match-session.ts';
import type { NetStatus } from './net-status.ts';

export interface EndScreens {
  winScreen: WinScreen;
  /** Timed Brawl's own end screen (score standings, not "N of 20"
   * placement language) -- see timed-brawl-end-screen.ts. */
  timedBrawlEndScreen: TimedBrawlEndScreen;
  /** Records how each online end screen finished. */
  visit: EndScreenVisit;
}

export interface Rematch {
  online: (autoContinued: boolean) => void;
  local: () => void;
  selectFighter: (characterId: string) => void;
}

/** Both end screens share one rematch route and one feedback route.
 * Rematch must restart *the mode that was actually being played*, not
 * unconditionally the local two-player harness (that was a real bug:
 * winning/finishing an online match and clicking Rematch silently dropped
 * you into local play). */
export function createEndScreens(
  parent: HTMLElement,
  session: MatchSession,
  feedback: { feedbackPanel: FeedbackPanel; netStatus: NetStatus },
  rematch: Rematch,
): EndScreens {
  const visit = new EndScreenVisit();
  window.addEventListener('pagehide', () => visit.finish('left'));
  const onRematch = (autoContinued?: boolean): void => {
    if (session.lastMatchWasOnline) {
      rematch.online(autoContinued === true);
    } else {
      rematch.local();
    }
  };
  const onOpenFeedback = (result: string): void =>
    feedback.feedbackPanel.show({
      mode: feedback.netStatus.modeName || (session.lastMatchWasOnline ? 'online' : 'local'),
      result,
    });
  const winScreen = new WinScreen(parent, onRematch, onOpenFeedback);
  const timedBrawlEndScreen = new TimedBrawlEndScreen(parent, onRematch, onOpenFeedback);
  const onPickFighter = (characterId: string): void => {
    // Ahead of the rematch, which would otherwise record a plain "Play again".
    visit.finish('other-fighter');
    rematch.selectFighter(characterId);
    onRematch();
  };
  winScreen.otherFighter.onPick = onPickFighter;
  timedBrawlEndScreen.otherFighter.onPick = onPickFighter;
  return { winScreen, timedBrawlEndScreen, visit };
}
