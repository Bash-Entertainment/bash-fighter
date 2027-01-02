// #467: the victory sound plays when a human seat on THIS screen wins the
// match -- not when they lose, on a draw, while watching, or after being
// knocked out earlier. The old 'victory' EffectEvent only fired on
// placement 1, which no match mode ever set, so nobody heard it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { localPlayerWon } from '../src/flow/victory-sound.ts';
import { OnlineMatchFlow, type OnlineMatchContext } from '../src/flow/online-match.ts';
import { MatchSession } from '../src/flow/match-session.ts';
import { createRendererFailureHandling } from '../src/flow/renderer-failure.ts';
import type { NetMatch, NetMatchEvents } from '../src/net-match.ts';
import type { MatchOverlay } from '../src/ui/match-overlay.ts';

function noopWidget(): never {
  return new Proxy({}, { get: (_target, key) => (key === 'then' ? undefined : () => undefined) }) as never;
}

test('localPlayerWon: win, loss, draw, spectator', () => {
  assert.equal(localPlayerWon(0, [0]), true, 'online local seat wins');
  assert.equal(localPlayerWon(1, [0]), false, 'someone else wins');
  assert.equal(localPlayerWon(null, [0]), false, 'draw / no winner');
  assert.equal(localPlayerWon(0, []), false, 'spectator has no seat');
  assert.equal(localPlayerWon(1, [0, 1]), true, 'local two-player: P2 wins');
  assert.equal(localPlayerWon(0, [0, 1]), true, 'local two-player: P1 wins');
  assert.equal(localPlayerWon(2, [0, 1]), false, 'local two-player: a bot wins');
});

function createOnlineHarness(localSlot: number) {
  const played: string[] = [];
  const matchOverlay = { show: () => undefined, hide: () => undefined, announceWinner: () => undefined } as unknown as MatchOverlay;
  const session = new MatchSession();
  const ctx: OnlineMatchContext = {
    session,
    canvasRoot: { innerHTML: '' } as HTMLDivElement,
    audio: {
      play: (name: string) => { played.push(name); },
      playVictory: () => { played.push('playVictory'); },
      stopLobbyMusic: () => undefined,
      startLobbyMusic: () => undefined,
    } as unknown as OnlineMatchContext['audio'],
    hud: noopWidget(),
    isTouchActive: () => false,
    titleScreen: {
      leave: () => undefined,
      startScreen: { playerName: 'Tester', selectedCharacterId: 'placeholder' },
    } as unknown as OnlineMatchContext['titleScreen'],
    preferences: { applyBindings: () => undefined, controllerVibration: true, phoneVibration: true } as unknown as OnlineMatchContext['preferences'],
    touchControls: noopWidget(),
    inMatchButtons: noopWidget(),
    endScreens: {
      winScreen: { hide: () => undefined, show: () => undefined, autoContinueEnabled: false, otherFighter: noopWidget() },
      timedBrawlEndScreen: { hide: () => undefined, show: () => undefined, autoContinueEnabled: false, otherFighter: noopWidget() },
      visit: noopWidget(),
    } as unknown as OnlineMatchContext['endScreens'],
    spectatorBanner: noopWidget(),
    itemPickupCaption: noopWidget(),
    controlsHint: noopWidget(),
    matchOverlay,
    rendererFailure: createRendererFailureHandling(matchOverlay),
    spectateChip: noopWidget(),
    eliminationRatingOffer: noopWidget(),
    eliminationRatingPanel: noopWidget(),
    matchIntro: noopWidget(),
    startCountdown: noopWidget(),
    attackHint: noopWidget(),
    netStatus: noopWidget(),
    waitingScreen: noopWidget(),
    feedbackPanel: noopWidget(),
  };

  let events: NetMatchEvents | undefined;
  const flow = new OnlineMatchFlow(ctx, (_url, evs) => {
    events = evs;
    return {
      input: {},
      renderer: { destroy: () => undefined },
      init: () => Promise.resolve(),
      connect: () => undefined,
      stop: () => undefined,
      nameFor: (slot: number) => `#${slot + 1}`,
      localSlot: () => localSlot,
      localCharacterId: () => 'placeholder',
      hasGivenInput: () => true,
      localInputTicks: () => 1,
      currentSnapshots: () => [],
    } as unknown as NetMatch;
  });

  const g = globalThis as Record<string, unknown>;
  const savedLoc = Object.getOwnPropertyDescriptor(globalThis, 'location');
  const savedRaf = g.requestAnimationFrame;
  Object.defineProperty(globalThis, 'location', {
    configurable: true,
    value: { protocol: 'http:', host: 'localhost:3000', search: '', origin: 'http://localhost:3000' },
  });
  g.requestAnimationFrame = () => 1;

  const restore = (): void => {
    if (savedLoc) Object.defineProperty(globalThis, 'location', savedLoc);
    else delete g.location;
    g.requestAnimationFrame = savedRaf;
  };
  return { flow, played, events: () => events, restore };
}

async function runOnlineMatchOver(
  localSlot: number,
  call: (events: NetMatchEvents) => void,
): Promise<string[]> {
  const h = createOnlineHarness(localSlot);
  try {
    await h.flow.begin(false);
    assert.ok(h.events());
    call(h.events()!);
    return h.played;
  } finally {
    h.restore();
  }
}

test('online: victory sound plays when the local seat wins', async () => {
  const played = await runOnlineMatchOver(2, (e) => e.onMatchOver?.(2, true, [2, 0, 1], undefined));
  assert.ok(played.includes('match_end'));
  assert.ok(played.includes('playVictory'));
});

test('online: no victory sound when someone else wins', async () => {
  const played = await runOnlineMatchOver(2, (e) => e.onMatchOver?.(0, true, [0, 2, 1], undefined));
  assert.ok(played.includes('match_end'));
  assert.ok(!played.includes('playVictory'));
});

test('online: no victory sound on a draw (no winner)', async () => {
  const played = await runOnlineMatchOver(2, (e) => e.onMatchOver?.(null, true, [2, 0, 1], undefined));
  assert.ok(!played.includes('playVictory'));
});

test('online: no victory sound while spectating', async () => {
  const played = await runOnlineMatchOver(-1, (e) => e.onMatchOver?.(0, true, [0, 1, 2], undefined));
  assert.ok(!played.includes('playVictory'));
});

test('online: no victory sound for a player knocked out earlier', async () => {
  const played = await runOnlineMatchOver(0, (e) => {
    e.onEliminated?.(5, 20);
    e.onMatchOver?.(null, true, [1, 2, 0], undefined);
  });
  assert.ok(!played.includes('playVictory'));
  const won = await runOnlineMatchOver(0, (e) => {
    e.onEliminated?.(5, 20);
    e.onMatchOver?.(0, true, [0, 1, 2], undefined);
  });
  assert.ok(!won.includes('playVictory'), 'eliminated branch never replays the victory sound');
});

test('both flows gate playVictory on localPlayerWon next to match_end (#467)', () => {
  for (const [name, rel] of [
    ['local', '../src/flow/local-match.ts'],
    ['online', '../src/flow/online-match.ts'],
  ] as const) {
    const src = readFileSync(new URL(rel, import.meta.url), 'utf8');
    assert.match(src, /play\(\s*['"]match_end['"]\s*\)[\s\S]{0,240}localPlayerWon\([\s\S]{0,80}playVictory\(\)/, `${name} must call playVictory() gated on localPlayerWon right after match_end`);
  }
});
