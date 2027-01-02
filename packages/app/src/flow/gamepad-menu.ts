// Wires #507's gamepad menu navigation to the screens and panels main.ts
// builds: each layer names the root to search, what B does on it, and the
// preferred first button. Topmost layer first -- panels sit at z-index 60
// above the elimination/connection overlay at 50.
import { END_SCREEN_GRACE_MS, GamepadMenuController, type GamepadMenuLayer } from '../ui/gamepad-menu.ts';
import type { FeedbackPanel } from '../ui/feedback-panel.ts';
import type { MoveReferencePanel } from '../ui/move-reference-panel.ts';
import type { SettingsPanel } from '../ui/settings-panel.ts';
import type { MatchOverlay } from '../ui/match-overlay.ts';
import type { ReplayScreen } from '../ui/replay-screen.ts';
import type { SpectateChip } from '../ui/spectate-chip.ts';
import type { WaitingScreen } from '../ui/waiting-screen.ts';
import type { StartScreen } from '../ui/start-screen.ts';
import type { EndScreens } from './end-screens.ts';

export interface GamepadMenuDeps {
  settingsPanel: SettingsPanel;
  movesPanel: MoveReferencePanel;
  feedbackPanel: FeedbackPanel;
  matchOverlay: MatchOverlay;
  endScreens: EndScreens;
  replayScreen: ReplayScreen;
  waitingScreen: WaitingScreen;
  startScreen: StartScreen;
  spectateChip: SpectateChip;
}

/** The menu layers, topmost first. No match layer: while a match owns the
 *  canvas every root below is hidden, so the controller stays idle. */
export function gamepadMenuLayers(deps: GamepadMenuDeps): GamepadMenuLayer[] {
  return [
    { key: 'settings', root: deps.settingsPanel.root, onBack: () => deps.settingsPanel.hide() },
    { key: 'moves', root: deps.movesPanel.root, onBack: () => deps.movesPanel.hide() },
    { key: 'feedback', root: deps.feedbackPanel.root, onBack: () => deps.feedbackPanel.hide() },
    { key: 'overlay', root: deps.matchOverlay.root, graceMs: END_SCREEN_GRACE_MS },
    { key: 'win', root: deps.endScreens.winScreen.root, graceMs: END_SCREEN_GRACE_MS },
    {
      key: 'timed-brawl',
      root: deps.endScreens.timedBrawlEndScreen.root,
      graceMs: END_SCREEN_GRACE_MS,
    },
    {
      // Sits over the match after the player chose to keep watching, so it
      // needs the end-screen grace too: they may still be pressing buttons
      // from the fight when it appears.
      key: 'spectate-chip',
      root: deps.spectateChip.root,
      graceMs: END_SCREEN_GRACE_MS,
    },
    {
      key: 'replay',
      root: deps.replayScreen.root,
      onBack: () =>
        deps.replayScreen.root.querySelector<HTMLButtonElement>('#replay-picker-back-btn')?.click(),
    },
    {
      key: 'waiting',
      root: deps.waitingScreen.root,
      // A hosted lobby opens with Copy link focused (#511). A must press the
      // button that shows the ring, not start the match.
      primary: () => {
        const copyBtn = deps.waitingScreen.root.querySelector<HTMLElement>('#waiting-share-copy');
        if (copyBtn && document.activeElement === copyBtn) return copyBtn;
        return deps.waitingScreen.root.querySelector<HTMLElement>('#waiting-start-btn');
      },
    },
    {
      key: 'title',
      root: deps.startScreen.root,
      primary: () => deps.startScreen.root.querySelector<HTMLElement>('#online-btn'),
    },
  ];
}

/** Builds the layers and starts polling once per animation frame. */
export function installGamepadMenu(deps: GamepadMenuDeps): GamepadMenuController {
  const layers = gamepadMenuLayers(deps);
  const controller = new GamepadMenuController(() => layers);
  controller.start();
  return controller;
}
