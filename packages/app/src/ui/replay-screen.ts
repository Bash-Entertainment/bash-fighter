// Replay viewer screen: pick a recorded fixture, watch it play back
// through the real renderer, play/pause/scrub. Reachable from the start
// screen so issue #3 ("no UI to watch one") has an actual, discoverable
// answer rather than a hidden dev page.
import { REPLAY_FIXTURES } from '../replay/fixtures.ts';
import { ReplayViewer } from '../replay/replay-viewer.ts';
import { ReplayLoadGuard } from './replay-load-guard.ts';

export class ReplayScreen {
  readonly root: HTMLDivElement;
  private readonly pickerEl: HTMLDivElement;
  private readonly playerEl: HTMLDivElement;
  private readonly canvasMount: HTMLDivElement;
  private readonly scrubEl: HTMLInputElement;
  private readonly tickLabel: HTMLSpanElement;
  private readonly playBtn: HTMLButtonElement;
  private viewer: ReplayViewer | null = null;
  private readonly loadGuard = new ReplayLoadGuard<HTMLDivElement, ReplayViewer>();
  private rafHandle = 0;
  private previouslyFocused: HTMLElement | null = null;

  constructor(
    parent: HTMLElement,
    private readonly onBack: () => void,
  ) {
    this.root = document.createElement('div');
    this.root.className = 'screen hidden';
    this.root.id = 'replay-screen';
    this.root.innerHTML = `
      <div class="wordmark">REPLAYS</div>
      <div class="subtitle">Watch a recorded match play back. These are the same deterministic fixtures the test suite replays to catch regressions.</div>
      <button class="btn btn-secondary" id="replay-picker-back-btn" aria-label="Back to title">Back</button>
      <div id="replay-picker" class="replay-picker"></div>
      <div id="replay-player" class="replay-player hidden">
        <div id="replay-canvas-mount" class="replay-canvas-mount"></div>
        <div class="replay-controls">
          <button class="btn btn-secondary" id="replay-play-btn">Play</button>
          <input type="range" id="replay-scrub" min="0" max="0" value="0" step="1" aria-label="Replay position" />
          <span id="replay-tick-label" class="replay-tick-label">tick 0 / 0</span>
          <button class="btn btn-secondary" id="replay-back-btn" aria-label="Stop replay and back to title">Back</button>
        </div>
      </div>
    `;
    parent.appendChild(this.root);

    this.pickerEl = this.root.querySelector('#replay-picker') as HTMLDivElement;
    this.playerEl = this.root.querySelector('#replay-player') as HTMLDivElement;
    this.canvasMount = this.root.querySelector('#replay-canvas-mount') as HTMLDivElement;
    this.scrubEl = this.root.querySelector('#replay-scrub') as HTMLInputElement;
    this.tickLabel = this.root.querySelector('#replay-tick-label') as HTMLSpanElement;
    this.playBtn = this.root.querySelector('#replay-play-btn') as HTMLButtonElement;

    for (const fixture of REPLAY_FIXTURES) {
      const card = document.createElement('button');
      card.className = 'btn btn-secondary replay-fixture-card';
      card.innerHTML = `<strong>${fixture.label}</strong><br /><span>${fixture.description}</span>`;
      card.addEventListener('click', () => void this.loadFixture(fixture.id));
      this.pickerEl.appendChild(card);
    }

    this.playBtn.addEventListener('click', () => {
      this.viewer?.togglePlay();
      this.updateScrubA11y();
    });
    this.scrubEl.addEventListener('input', () => {
      this.viewer?.seekTo(Number(this.scrubEl.value));
      this.updateScrubA11y();
    });
    (this.root.querySelector('#replay-back-btn') as HTMLButtonElement).addEventListener('click', () => {
      // The start screen must be visible again before hide() hands focus
      // back to the button that opened the screen.
      this.onBack();
      this.hide();
    });
    (this.root.querySelector('#replay-picker-back-btn') as HTMLButtonElement).addEventListener('click', () => {
      this.onBack();
      this.hide();
    });
  }

  private async loadFixture(id: string): Promise<void> {
    const fixture = REPLAY_FIXTURES.find((f) => f.id === id);
    if (!fixture) return;
    this.stopViewer();
    this.canvasMount.innerHTML = '';
    const loaded = await this.loadGuard.load(
      () => ReplayViewer.create(fixture),
      this.canvasMount,
      (viewer) => {
        this.viewer = viewer;
        this.scrubEl.max = String(viewer.totalTicks - 1);
        this.scrubEl.value = '0';
        this.updateScrubA11y();
        // Hide the fixture picker once a replay is loaded -- otherwise it
        // keeps its full height above the player, pushing the canvas and
        // Play/scrub/Back controls hundreds of pixels below the fold with
        // nothing on screen to tell the player anything happened.
        this.pickerEl.classList.add('hidden');
        this.playerEl.classList.remove('hidden');
        // The picker is gone (and the player is now the thing on screen),
        // so move focus to the control that lets keyboard users act next.
        this.playBtn.focus();
      },
    );
    if (loaded) this.tickUiLoop();
  }

  private tickUiLoop(): void {
    const step = (): void => {
      if (!this.viewer) return;
      this.scrubEl.value = String(this.viewer.currentTick);
      this.tickLabel.textContent = `tick ${this.viewer.currentTick} / ${this.viewer.totalTicks - 1}`;
      // The text is the button's accessible name: only write it when it
      // actually changes, not every frame.
      const playLabel = this.viewer.isPlaying ? 'Pause' : 'Play';
      if (this.playBtn.textContent !== playLabel) this.playBtn.textContent = playLabel;
      this.rafHandle = requestAnimationFrame(step);
    };
    cancelAnimationFrame(this.rafHandle);
    this.rafHandle = requestAnimationFrame(step);
  }

  // The slider's spoken value ("tick N of M", matching the visual label).
  // Refreshed on load, seek and Play/Pause only -- not every frame from
  // tickUiLoop, which would flood a screen reader with a new value 60 times
  // a second during playback. Pausing or seeking brings it up to date.
  private updateScrubA11y(): void {
    if (!this.viewer) return;
    this.scrubEl.setAttribute(
      'aria-valuetext',
      `tick ${this.viewer.currentTick} of ${this.viewer.totalTicks - 1}`,
    );
  }

  private stopViewer(): void {
    this.loadGuard.invalidate();
    cancelAnimationFrame(this.rafHandle);
    this.viewer?.destroy();
    this.viewer = null;
    this.playerEl.classList.add('hidden');
    this.pickerEl.classList.remove('hidden');
  }

  show(opener: HTMLElement | null = null): void {
    // Remember what opened the screen so hide() can hand focus back to it.
    // The opener is passed in rather than read from document.activeElement:
    // by the time this runs, the title screen is already hidden, so the
    // focused "Watch a replay" button is no longer the active element.
    this.previouslyFocused = opener;
    this.root.classList.remove('hidden');
    // Focus the picker's first control once the screen is visible -- a
    // hidden root swallows focus() calls.
    this.pickerEl.querySelector<HTMLButtonElement>('.replay-fixture-card')?.focus();
  }

  hide(): void {
    this.stopViewer();
    this.root.classList.add('hidden');
    const target = this.previouslyFocused;
    this.previouslyFocused = null;
    if (target && target.isConnected && target.style.display !== 'none' && !target.closest('.hidden')) {
      target.focus();
      return;
    }
    document.body.focus();
  }
}
