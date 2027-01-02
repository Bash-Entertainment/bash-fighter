import type { ServerControlMessage } from '@bash-fighter/net';
import { clearStoredResumeToken, NetMatch, type ConnectionState, type NetMatchEvents } from '../net-match.ts';
import { getMatchesPlayed } from '../matches-played.ts';
import { safeLocalStorage } from '../personal-best.ts';
import { activeTrail, finishMatch, readFinished, trailHintDue } from '../trail-unlocks.ts';
import { isTimedBrawl, ticksRemaining } from '../timed-brawl.ts';
import { buildShareLink } from '../join-link.ts';
import { shareOrigin } from '../portal.ts';
import type { EliminationRatingOffer } from '../elimination-rating.ts';
import type { EliminationRatingPanel } from '../ui/elimination-rating-panel.ts';
import type { SpectateChip } from '../ui/spectate-chip.ts';
import type { StartCountdown } from '../ui/start-countdown.ts';
import type { MatchIntro } from '../ui/match-intro.ts';
import { introGoalText } from '../ui/hud-text.ts';
import type { AttackHint } from '../ui/attack-hint.ts';
import type { FeedbackPanel } from '../ui/feedback-panel.ts';
import type { WaitingScreen } from '../ui/waiting-screen.ts';
import { SPECTATE_OFFER, AUTO_CONTINUE_OFFER, type MatchOverlayContent } from '../ui/match-overlay.ts';
import { PALETTE } from '@bash-fighter/render';
import type { MatchSettings } from '@bash-fighter/sim';
import { pauseLobbyMusic, resumeLobbyMusic } from './lobby-music.ts';
import { hudClockInfo } from './hud-status.ts';
import { isQaSession, requestedArenaId, serverUrl } from './url-params.ts';
import { LOCAL_SLOT, type MatchContext } from './match-context.ts';
import { localPlayerWon } from './victory-sound.ts';
import type { NetStatus } from './net-status.ts';

// Off since 2026-11-13: the hint missed its pre-stated line (zero-attack
// share of first-match leavers 38% vs <=20% keep line, 41% before).
const ATTACK_HINT_ENABLED = false;

// Safety net for the spectator-stall dead end (2026-09-11, see wiki
// "Client Gaps Closed 2026-09-11"): if our own seat is eliminated and we
// choose to keep watching, the ONLY thing that ever brings a control back
// is a later 'matchEnd' arriving through onMatchOver. If the match never
// resolves server-side (or the message is lost to a superseded socket --
// see the comment in net-match.ts's message listener), no such message
// ever comes and the player is left on a frozen last frame forever with
// nothing to click, even though lastEliminationContent already exists.
// This timer guarantees an escape hatch regardless of the root cause on
// the server side: if no matchEnd shows up within SPECTATE_STALL_MS of
// our own elimination, a small 'Play again' chip appears and stays.
// 2026-09-12: it used to re-show the whole placement overlay, repeatedly,
// which threw a panel over the fight a player had explicitly asked to keep
// watching -- and made a click aimed at the game land on a button that had
// just reappeared. The chip keeps the guarantee without the interruption.
const SPECTATE_STALL_MS = 25_000;

/** The 20-slot FFA palette entry for a seat, as a CSS colour -- the same
 *  colour the renderer fills that fighter with, so the intro's swatch and
 *  the fighter on screen are recognisably the same thing. */
function localPlayerColour(slot: number): string {
  const colours = PALETTE.playerColors;
  const c = colours[((slot % colours.length) + colours.length) % colours.length] ?? 0xe8b23c;
  return `#${c.toString(16).padStart(6, '0')}`;
}

/** Builds the NetMatch for one begin(). main.ts uses the default (a real
 *  NetMatch); tests pass a fake to control when its init() settles. */
export type NetMatchFactory = (...args: ConstructorParameters<typeof NetMatch>) => NetMatch;

const newNetMatch: NetMatchFactory = (...args) => new NetMatch(...args);

/** The online-only widgets on top of the shared MatchContext. */
export interface OnlineMatchContext extends MatchContext {
  spectateChip: SpectateChip;
  eliminationRatingOffer: EliminationRatingOffer;
  eliminationRatingPanel: EliminationRatingPanel;
  matchIntro: MatchIntro;
  startCountdown: StartCountdown;
  attackHint: AttackHint;
  netStatus: NetStatus;
  waitingScreen: WaitingScreen;
  feedbackPanel: FeedbackPanel;
}

export type ServerErrorCode = Extract<ServerControlMessage, { t: 'error' }>['code'];

const SERVER_ERROR_MESSAGES: Partial<Record<ServerErrorCode, { title: string; message: string }>> = {
  no_match_to_spectate: {
    title: 'No match to watch right now',
    message: 'There is no active match available to spectate. Jump in and play instead.',
  },
  lobby_closed: {
    title: 'Everyone left this lobby',
    message: 'That waiting room closed because all players left before the match started.',
  },
  resume_seat_taken: {
    title: 'You are already playing in another tab',
    message: 'Another open tab still holds this match seat. Wait a moment and Retry if you closed it, or start a fresh match here.',
  },
  match_full: {
    title: 'This match is full',
    message: 'Every seat in this match is taken right now. Try again in a moment.',
  },
  bad_message: {
    title: 'Connection rejected by the match server',
    message: 'The server could not understand the join request. Try again.',
  },
  server_error: {
    title: 'Match server error',
    message: 'The server ran into a problem handling your request. Try again.',
  },
  resume_invalid: {
    title: 'Previous seat is no longer available',
    message: 'That match seat expired or was already claimed. Start a new match when you are ready.',
  },
  resume_expired: {
    title: 'Previous seat expired',
    message: 'Too much time passed while disconnected, so your seat was released. Start a new match when you are ready.',
  },
};

/** Extracts a known server ErrorMessage code from `onStateChange('error', detail)`. */
export function parseServerErrorCode(detail?: string): ServerErrorCode | undefined {
  if (!detail) return undefined;
  const colon = detail.indexOf(':');
  const raw = (colon >= 0 ? detail.slice(0, colon) : detail).trim() as ServerErrorCode;
  return raw in SERVER_ERROR_MESSAGES || raw === 'protocol_mismatch' ? raw : undefined;
}

/** Overlay copy shown when an online connection fails or drops permanently. */
export function connectionFailureOverlay(state: 'error' | 'disconnected', detail?: string): { title: string; message: string } {
  if (state === 'error') {
    const code = parseServerErrorCode(detail);
    const specific = code ? SERVER_ERROR_MESSAGES[code] : undefined;
    if (specific) return specific;
    return {
      title: 'Could not reach the match server',
      message: 'Check your connection and try again.',
    };
  }
  return {
    title: 'Disconnected from the match',
    message: 'The connection dropped and could not be resumed automatically. Your last match is over, but you can jump straight back into a new one.',
  };
}

/** An online match against the match server: lobby, live play, our own
 * elimination, spectating and the match end, for one NetMatch at a time. */
export class OnlineMatchFlow {
  // Shareable lobby links (see wiki "Shareable lobby links"). requestedJoinCode
  // is what THIS client asked to join/host with on the next hello;
  // currentJoinCode is what the server actually echoed back in 'welcome'
  // for the match now in progress, which is the only value ever shown or
  // put in a link -- see NetMatchEvents.onJoinCode's doc comment.
  private requestedJoinCode: string | undefined;
  private currentJoinCode: string | null = null;
  // Spectate-by-link (see [[Spectate by link]], ?watch=CODE): true for the
  // whole lifetime of a begin() call started from a watch link, false for
  // every ordinary join -- read once, at NetMatch construction, same
  // convention as requestedJoinCode above.
  private requestedSpectate = false;
  // Set by onJoinCode just before onStateChange('spectating') fires for
  // the same welcome (see handleControl's 'welcome' case in net-match.ts,
  // which calls them in that order) -- lets the 'spectating' branch below
  // show the fallback explanation instead of the generic "Spectating"
  // label, exactly once per welcome.
  private spectateFallbackNotice: string | undefined;
  // Set by followInviteLink when ?join= carried an invalid code so the
  // explanation stays visible across connecting/waiting until the match
  // starts or a fresh invite/requeue replaces it (#496).
  private invalidJoinNotice: string | undefined;

  // Set the moment our own seat is eliminated online, cleared at the start
  // of each new online match. Distinguishes "the match ended for everyone,
  // I was still playing" from "I was already out and spectating" so
  // onMatchOver (below) doesn't clobber the honest placement screen a
  // player already saw with a global win/loss overlay for a match they
  // were no longer part of -- see the doc comment on that handler.
  private eliminatedThisOnlineMatch = false;
  // 2026-09-10: the most common path into onMatchOver is a human eliminated
  // early, watching the remaining bots fight it out, then dismissing their
  // placement overlay via "Keep spectating". The server almost always
  // tears that down with resolved: false (isAbandonedByHumans, no human
  // seats left) rather than a genuine resolution -- and the branch below
  // used to do nothing at all in that case, on the theory that an
  // unresolved end is "noise" once the player already has their placement
  // screen. That left a real, reproducible dead end live in production: a
  // frozen last frame, a plain (non-interactive) "Match complete" corner
  // chip, and zero controls -- verified by playing a full match to
  // elimination, choosing "Keep spectating", and watching the match get
  // torn down with no way back. Remember what the placement overlay said
  // so we can put the player's own "Play again" control back in front of
  // them if they dismissed it and nothing else ever will.
  private lastEliminationContent: MatchOverlayContent | null = null;
  private spectateStallTimer: ReturnType<typeof setInterval> | null = null;
  // A rating offer held back because Controls/Moves was open over it (#476).
  // Shown when the last panel closes, forgotten if the match ends first.
  private pendingRating: { mode: string; placement: number; trigger: string; autoHideMs: number; generation: number } | null = null;

  private readonly ctx: OnlineMatchContext;
  private readonly createNetMatch: NetMatchFactory;

  // A plain field rather than a constructor parameter property so Node's
  // type stripping can load this file in a behavioural test (#150).
  constructor(ctx: OnlineMatchContext, createNetMatch: NetMatchFactory = newNetMatch) {
    this.ctx = ctx;
    this.createNetMatch = createNetMatch;
    this.ctx.session.onPanelChange?.((open) => {
      if (!open) this.flushPendingRating();
    });
  }

  /** Offers the elimination rating now, or holds it until Controls/Moves
   * closes so it never sits on top of the panel (#476). */
  private requestEliminationRating(mode: string, placement: number, trigger = 'eliminated', autoHideMs = 0): void {
    if (this.ctx.session.hasOpenPanel()) {
      this.pendingRating = { mode, placement, trigger, autoHideMs, generation: this.ctx.session.currentGeneration };
      return;
    }
    if (this.ctx.eliminationRatingOffer.claim()) {
      this.ctx.eliminationRatingPanel.show(mode, placement, trigger, autoHideMs);
    }
  }

  /** Shows a held-back rating once no panel covers the match. */
  private flushPendingRating(): void {
    const pending = this.pendingRating;
    if (!pending || this.ctx.session.hasOpenPanel() || !this.ctx.session.isCurrent(pending.generation)) return;
    this.pendingRating = null;
    if (this.ctx.eliminationRatingOffer.claim()) {
      this.ctx.eliminationRatingPanel.show(pending.mode, pending.placement, pending.trigger, pending.autoHideMs);
    }
  }

  /** Records a one-match notice explaining why an invalid ?join= link fell
   * back to a public match (#496). */
  setInvalidJoinNotice(notice: string | undefined): void {
    this.invalidJoinNotice = notice;
  }

  // requeued: true when this call is a click on "Play again" (elimination
  // overlay, match-end overlay, win screen, timed-brawl end screen, or the
  // spectate-stall chip) rather than the start screen's "Play online"
  // button -- feeds the requeued session-report field (see net-match.ts).
  async begin(requeued = false, joinCode?: string, spectate = false, autoContinued = false): Promise<void> {
    const { session, canvasRoot, hud, endScreens } = this.ctx;
    endScreens.visit.finish(autoContinued ? 'auto' : 'button');
    session.lastMatchWasOnline = true;
    // Friends who came in on one link stay together for the next match. The
    // server drops the code once nobody else from that group is around.
    const groupCode = requeued && !this.requestedSpectate ? this.currentJoinCode ?? undefined : undefined;
    this.requestedJoinCode = joinCode ?? groupCode;
    this.requestedSpectate = spectate;
    this.currentJoinCode = null;
    this.eliminatedThisOnlineMatch = false;
    this.lastEliminationContent = null;
    this.pendingRating = null;
    this.clearSpectateStallTimer();
    this.ctx.spectateChip.hide();
    if (requeued || joinCode || spectate) this.invalidJoinNotice = undefined;
    this.ctx.waitingScreen.setNotice?.(this.invalidJoinNotice);
    this.ctx.eliminationRatingOffer.reset();
    this.ctx.eliminationRatingPanel.hide();
    this.ctx.controlsHint.dispose();
    this.ctx.itemPickupCaption.clear();
    this.ctx.titleScreen.leave();
    endScreens.winScreen.hide();
    endScreens.timedBrawlEndScreen.hide();
    this.ctx.spectatorBanner.hide();
    this.ctx.matchOverlay.hide();
    this.ctx.matchIntro.hide();
    this.ctx.startCountdown.show(null);
    hud.hide();
    this.ctx.inMatchButtons.hideAll();
    this.ctx.touchControls.hide();
    const generation = session.nextGeneration();

    if (session.match) {
      session.match.stop();
      session.match.renderer.destroy();
      session.match = null;
    }
    session.stopNetMatch();
    canvasRoot.innerHTML = '';

    // Whatever the player typed on the start screen (persisted to
    // localStorage there), or '' if they never typed one -- an empty
    // name is a first-class, supported choice: joining a match must stay
    // a single click, and the server/every display falls back to the
    // slot label for an empty name rather than forcing a placeholder.
    const name = this.ctx.titleScreen.startScreen.playerName;
    const characterId = this.ctx.titleScreen.startScreen.selectedCharacterId;
    const net = this.createNetMatch(
      serverUrl(location),
      this.events(),
      this.ctx.audio,
      isQaSession(location.search),
      requestedArenaId(location.search),
      requeued,
      this.requestedJoinCode,
      this.requestedSpectate,
      autoContinued,
    );
    session.netMatch = net;
    this.ctx.preferences.applyBindings(net.input);
    net.setVibrationPrefs?.(() => ({
      controller: this.ctx.preferences.controllerVibration ?? true,
      phone: this.ctx.preferences.phoneVibration ?? true,
    }));
    const ok = await this.ctx.rendererFailure.initWithTimeout(
      net.init(canvasRoot),
      'online match',
      () => session.isCurrent(generation),
    );
    if (!session.isCurrent(generation)) {
      // A newer begin() (online or local) took over while init() was
      // pending (#150). Its stop()/destroy() of this match ran too early:
      // init() has since re-attached its window listeners and built a live
      // renderer. Tear those down again (both calls are safe to repeat) and
      // never connect. The session only keeps this match if nothing newer
      // replaced it (a local begin() leaves session.netMatch alone).
      // This runs before the `ok` check on purpose (#194): a superseded init
      // that FAILED (rejected or timed out) is torn down the same way, and
      // initWithTimeout showed no failure overlay for it.
      net.stop();
      net.renderer.destroy();
      if (session.netMatch === net) session.netMatch = null;
      return;
    }
    if (!ok) return;
    net.connect(name, characterId);
    if (this.ctx.isTouchActive()) net.input.setTouchSource(LOCAL_SLOT, this.ctx.touchControls.source);
    this.startHudLoop(generation);
  }

  private events(): NetMatchEvents {
    return {
      onStateChange: (state, detail) => this.onStateChange(state, detail),
      onJoinCode: (joinCode) => this.onJoinCode(joinCode),
      onLobby: (players, capacity, countdownTicks, modeName) => this.onLobby(players, capacity, countdownTicks, modeName),
      onMatchOver: (winnerIndex, resolved, leaderboard, settings) => this.onMatchOver(winnerIndex, resolved, leaderboard, settings),
      onCountdown: (label) => this.ctx.startCountdown.show(label),
      onMatchBegan: (slot, name, joinedLate) => this.onMatchBegan(slot, name, joinedLate),
      onEliminated: (placement, totalFighters) => this.onEliminated(placement, totalFighters),
      onItemPickup: (fighterIndex, slot, itemTypeId) => this.ctx.itemPickupCaption.pickup(fighterIndex, slot, itemTypeId, this.ctx.session.netMatch?.localSlot() ?? -1),
      onItemRelease: (fighterIndex, slot) => this.ctx.itemPickupCaption.release(fighterIndex, slot),
      ...this.ctx.rendererFailure.events,
    };
  }

  private clearSpectateStallTimer(): void {
    if (this.spectateStallTimer !== null) {
      clearInterval(this.spectateStallTimer);
      this.spectateStallTimer = null;
    }
  }

  private onStateChange(state: ConnectionState, detail?: string): void {
    const { matchOverlay, netStatus, waitingScreen } = this.ctx;
    if (state !== 'in-match') this.ctx.itemPickupCaption.clear();
    if (state === 'disconnected' || state === 'error' || state === 'outdated' || state === 'waiting') {
      this.ctx.controlsHint.dispose();
    }
    if (state === 'in-match' || state === 'spectating' || state === 'disconnected' || state === 'error' || state === 'outdated') {
      this.invalidJoinNotice = undefined;
    }
    const effectiveDetail =
      state === 'spectating'
        ? this.spectateFallbackNotice ?? detail
        : state === 'connecting' || state === 'waiting'
          ? this.invalidJoinNotice ?? detail
          : detail;
    netStatus.set(state, effectiveDetail);
    waitingScreen.setNotice?.(state === 'connecting' || state === 'waiting' ? this.invalidJoinNotice : undefined);
    if (state !== 'waiting') netStatus.hideMode();
    // The composed waiting screen (packages/app/src/ui/waiting-screen.ts)
    // owns this same moment: show it exactly while 'waiting', hide it for
    // every other state (connecting, in-match, disconnected, etc.) so it
    // never sits on top of the actual match once it starts.
    // 'connecting' shows the same composition in an honest
    // connecting state (see WaitingScreen.showConnecting) rather than
    // leaving a black screen; every other state hides it so it never
    // sits on top of the actual match once it starts.
    if (state === 'waiting') waitingScreen.show();
    else if (state === 'connecting') waitingScreen.showConnecting();
    else waitingScreen.hide();
    if (state === 'outdated') {
      matchOverlay.show({
        title: 'This copy of Bash Fighter is out of date',
        message: 'The game was updated and this copy can no longer join matches. Reload to get the latest version. If it still fails, the site hosting it has not picked up the update yet.',
        tone: 'danger',
        actions: [{ label: 'Reload', onClick: () => location.reload() }],
      });
    } else if (state === 'disconnected' || state === 'error') {
      const code = state === 'error' ? parseServerErrorCode(detail) : undefined;
      const copy = connectionFailureOverlay(state, detail);
      const actions: MatchOverlayContent['actions'] =
        code === 'no_match_to_spectate' || code === 'lobby_closed'
          ? [{ label: 'Play', onClick: () => void this.begin(false) }]
          : [{ label: 'Retry', onClick: () => void this.begin(false, this.requestedJoinCode, this.requestedSpectate) }];
      if (code === 'resume_seat_taken') {
        actions.push({
          label: 'Start a new match',
          onClick: () => {
            clearStoredResumeToken();
            void this.begin(false, this.requestedJoinCode);
          },
          kind: 'plain',
        });
      }
      matchOverlay.show({
        title: copy.title,
        message: copy.message,
        tone: 'danger',
        actions,
      });
    } else if (state === 'reconnecting') {
      matchOverlay.show({
        title: 'Connection dropped, reconnecting…',
        message: 'Trying to get you back into your match. This usually takes a few seconds.',
        tone: 'danger',
        actions: [
          {
            label: 'Give up and start a new match',
            onClick: () => {
              clearStoredResumeToken();
              void this.begin(false, this.requestedJoinCode);
            },
            kind: 'plain',
          },
        ],
      });
    } else {
      matchOverlay.hide();
    }
  }

  private onJoinCode(joinCode: string | undefined): void {
    this.currentJoinCode = joinCode ?? null;
    // Spectate-by-link fallback (see [[Spectate by link]]): a
    // requested watch code that the server didn't actually land us
    // on (unknown code, or its match already ended) means we're
    // watching the current public match instead -- say so once, via
    // the 'spectating' onStateChange branch that fires right after
    // this, rather than silently spectating something the player
    // didn't ask for.
    this.spectateFallbackNotice =
      this.requestedSpectate && this.requestedJoinCode && joinCode !== this.requestedJoinCode
        ? "That link's match wasn't found. Spectating the current match instead"
        : undefined;
  }

  private onLobby(players: number, capacity: number, countdownTicks: number, modeName: string | undefined): void {
    const { netStatus, waitingScreen } = this.ctx;
    const countdown = countdownTicks >= 0 ? `, starting in ${Math.ceil(countdownTicks / 60)}s` : '';
    const lobbyDetail = `${players}/${capacity} players${countdown}`;
    netStatus.set('waiting', this.invalidJoinNotice ? `${this.invalidJoinNotice} (${lobbyDetail})` : lobbyDetail);
    waitingScreen.setNotice?.(this.invalidJoinNotice);
    netStatus.showMode(modeName);
    waitingScreen.setMode(modeName);
    const watching = (this.ctx.session.netMatch?.localSlot() ?? 0) < 0;
    waitingScreen.setSpectating(watching);
    waitingScreen.setShareLink(
      !watching && this.currentJoinCode ? buildShareLink(shareOrigin(), this.currentJoinCode) : null,
    );
    waitingScreen.setCount(players, capacity, countdownTicks);
    waitingScreen.show();
  }

  private onMatchOver(
    winnerIndex: number | null,
    resolved: boolean,
    leaderboard: readonly number[] | undefined,
    settings: MatchSettings | undefined,
  ): void {
    const { audio, matchOverlay, spectateChip, endScreens } = this.ctx;
    const netMatch = this.ctx.session.netMatch;
    const nameFor = netMatch ? (slot: number) => netMatch.nameFor(slot) : undefined;
    // An eliminated player who stayed to watch still finishes the match.
    const trailLine = finishMatch(safeLocalStorage(), {
      resolved,
      heldSeat: this.eliminatedThisOnlineMatch || (netMatch?.localSlot() ?? -1) >= 0,
      gaveInput: netMatch?.hasGivenInput() ?? false,
    });
    this.ctx.attackHint.dismiss();
    this.ctx.controlsHint.dispose();
    this.ctx.itemPickupCaption.clear();
    this.clearSpectateStallTimer();
    // The sim has genuinely finished in every branch below (resolved
    // or an abandoned teardown) -- resume here once, rather than in
    // each branch, so nothing can fall through without it.
    resumeLobbyMusic(audio);
    this.ctx.eliminationRatingPanel.hide();
    this.pendingRating = null;
    this.ctx.hud.hide();
    this.ctx.inMatchButtons.hideAll();
    this.ctx.touchControls.hide();
    this.ctx.netStatus.set('match-complete');
    // 2026-09-09, round 3 (see wiki "Match-End Client Bugs and Session
    // Wrap"): the player's own elimination is the ONLY source of truth
    // for their own result, and nothing that happens to the match
    // afterwards may take that screen away. onEliminated (below) shows
    // it the instant the local seat is eliminated; this handler must
    // never call matchOverlay.hide() on that path. The previous version
    // hid matchOverlay unconditionally before checking `resolved`,
    // which wiped the honest placement screen the instant the common
    // solo-human-among-bots path hit the server's isAbandonedByHumans
    // teardown (resolved: false) right after elimination -- leaving
    // the player with nothing on screen at all.
    if (this.eliminatedThisOnlineMatch) {
      // Already eliminated. An unresolved/abandoned end is noise about
      // a match they're no longer part of -- their own placement
      // overlay (from onEliminated, with its own Play again button)
      // stays exactly as it is.
      //
      // A genuine resolution is NOT noise: they were watching the match
      // play out and the rule ("a still-watching player must be told
      // who won") applies to them too. 2026-09-10: this branch used to
      // return unconditionally here, which meant a spectator who
      // watched a real match resolve got no winner announcement at
      // all -- their placement screen just sat there forever with no
      // update, indistinguishable from a client that had silently
      // stopped tracking the match. Update the same placement overlay
      // with the winner appended instead of replacing it -- the player
      // keeps their own placement, "Play again" and "Keep spectating"
      // controls, and now also learns who won.
      if (resolved) {
        spectateChip.hide();
        matchOverlay.announceWinner(winnerIndex, netMatch?.localSlot(), nameFor, trailLine);
      } else if (!matchOverlay.isVisible && this.lastEliminationContent) {
        // Genuinely unresolved teardown (no human seats left) while the
        // player had dismissed their placement screen to keep watching.
        // Nothing else will ever bring a control back on screen, so put
        // their own placement overlay back up rather than leave a
        // frozen frame behind a non-interactive "Match complete" chip.
        matchOverlay.show(this.lastEliminationContent);
      }
      return;
    }
    if (!resolved) {
      // Not eliminated, but the match ended without resolving (e.g. an
      // abandoned-teardown edge case reached before our own elimination
      // event fired). No winner to announce, but the player must still
      // get a way forward -- never leave a dead frame with no control.
      spectateChip.hide();
      matchOverlay.show({
        title: 'Match ended',
        message: 'This match ended before it finished. You can jump straight into a new one.',
        actions: [{ label: 'Play again', onClick: () => void this.begin(true) }],
      });
      return;
    }
    // Still alive and the match genuinely resolved: tell them who won.
    matchOverlay.hide();
    spectateChip.hide();
    audio.play('match_end');
    const localSlot = netMatch?.localSlot() ?? -1;
    if (localPlayerWon(winnerIndex, localSlot >= 0 ? [localSlot] : [])) audio.playVictory();
    resumeLobbyMusic(audio);
    // An idle tab must not chain matches forever: auto-continue only
    // after a match where the player actually pressed something.
    const playerWasActive = (netMatch?.localInputTicks() ?? 1) > 0;
    endScreens.visit.shown(playerWasActive, this.ctx.isTouchActive(), isQaSession(location.search));
    if (isTimedBrawl(settings) && leaderboard) {
      // Timed Brawl never eliminates (fighters respawn -- see
      // eliminatedThisOnlineMatch above, which this mode never sets),
      // so every finish for a still-connected player takes this
      // branch. Score is read from currentSnapshots() right now --
      // FighterSnapshot already carries koCount/deathCount
      // (packages/sim/src/sim.ts).
      const scores = (netMatch?.currentSnapshots() ?? []).map((s, slot) => ({
        slot,
        koCount: s.koCount,
        deathCount: s.deathCount,
      }));
      endScreens.timedBrawlEndScreen.autoContinueEnabled = playerWasActive;
      endScreens.timedBrawlEndScreen.show(winnerIndex, leaderboard, scores, netMatch?.localSlot(), nameFor, trailLine);
    } else {
      endScreens.winScreen.autoContinueEnabled = playerWasActive;
      endScreens.winScreen.show(winnerIndex, netMatch?.localSlot(), nameFor, trailLine);
    }
  }

  private onMatchBegan(slot: number, name: string, joinedLate: boolean): void {
    this.ctx.session.liveMatchBeganAtMs = performance.now();
    // Names the fighter that belongs to this player for the opening
    // couple of seconds. See ui/match-intro.ts for why.
    const winCondition = this.ctx.session.netMatch?.getMatchSettings()?.winCondition;
    const goal = getMatchesPlayed() === 1 && winCondition ? introGoalText(winCondition) : null;
    this.ctx.matchIntro.show(name, localPlayerColour(slot), joinedLate, goal);
    // Dims every other fighter and enlarges the local pointer for the
    // first ~1.8s (Renderer.announceLocalPlayer), fresh join or a
    // mid-match join alike -- both are the first moment THIS client
    // can see the arena, so both deserve the same emphasis. Render-side
    // only; does not touch sim state.
    this.ctx.session.netMatch?.renderer.announceLocalPlayer(getMatchesPlayed() === 1);
    const trail = activeTrail(readFinished(safeLocalStorage()));
    this.ctx.session.netMatch?.renderer.setLocalTrail(trail?.colour ?? null);
  }

  private onEliminated(placement: number, totalFighters: number): void {
    const { matchOverlay, spectateChip, eliminationRatingPanel, netStatus } = this.ctx;
    this.ctx.matchIntro.hide();
    this.ctx.controlsHint.dispose();
    this.eliminatedThisOnlineMatch = true;
    this.ctx.touchControls.hide();
    this.lastEliminationContent = {
      title: `You finished ${placement} of ${totalFighters}`,
      message: `${AUTO_CONTINUE_OFFER}${SPECTATE_OFFER}.`,
      actions: [
        // The countdown, not just the button: many sessions ended
        // right here at the player's own elimination, so the default outcome of doing nothing should be
        // another match rather than the end of the session. Pressing
        // "Keep spectating" cancels it.
        { label: 'Play again', autoAfterSec: 4, onClick: (auto) => void this.begin(true, undefined, false, auto === true) },
        {
          label: 'Keep spectating',
          onClick: () => {
            matchOverlay.hide();
            spectateChip.show();
            eliminationRatingPanel.dockAboveChip();
          },
          kind: 'plain',
        },
        // In a 20-player free-for-all, 19 of every 20 players end their
        // match on THIS overlay, not the win screen -- so the win
        // screen's feedback route (see end-screens.ts) was reaching
        // almost nobody. Elimination is also the moment a player has
        // the sharpest opinion about how the fight felt.
        {
          label: 'Say what felt wrong',
          onClick: () =>
            this.ctx.feedbackPanel.show({
              mode: netStatus.modeName || 'online',
              result: `eliminated ${placement} of ${totalFighters}`,
            }),
          kind: 'plain',
        },
      ],
    };
    matchOverlay.show(this.lastEliminationContent);
    this.requestEliminationRating(netStatus.modeName || 'online', placement);
    this.clearSpectateStallTimer();
    // Recurring, not one-shot: the player may dismiss this re-shown
    // overlay again ("Keep spectating") and the match may still never
    // resolve, so keep checking every SPECTATE_STALL_MS rather than
    // giving up the escape hatch after a single check.
    this.spectateStallTimer = setInterval(() => {
      if (this.eliminatedThisOnlineMatch && this.lastEliminationContent && !matchOverlay.isVisible) {
        spectateChip.show();
      }
    }, SPECTATE_STALL_MS);
  }

  // Same HUD widget the local match uses (packages/app/src/ui/hud.ts),
  // fed from NetMatch.currentSnapshots() -- see that method's comment for
  // why it is a safe drop-in for Match.currentSnapshots(). Shown once a
  // match has actually started so it never shows fighter cards over the
  // waiting-for-players screen.
  private startHudLoop(generation: number): void {
    const { session, audio, hud, inMatchButtons, touchControls, controlsHint, attackHint, itemPickupCaption } = this.ctx;
    let announcedStart = false;
    let attackHintEligible = false;
    let trailHintEligible = false;
    const onlineHudTick = (): void => {
      if (!session.isCurrent(generation)) return;
      const netMatch = session.netMatch;
      if (netMatch && netMatch.hasStarted() && !netMatch.isOver()) {
        if (!announcedStart) {
          announcedStart = true;
          trailHintEligible = readFinished(safeLocalStorage()) === 0;
          pauseLobbyMusic(audio);
          audio.play('match_start');
          if (netMatch.localSlot() >= 0) controlsHint.maybeShow(this.ctx.isTouchActive());
          attackHint.reset();
          attackHintEligible = ATTACK_HINT_ENABLED && getMatchesPlayed() === 1;
        }
        if (attackHintEligible && attackHint.update(netMatch.attackHintSample())) {
          // The hint says the same thing in context; do not stack both.
          controlsHint.dispose();
          netMatch.noteAttackHintShown();
        }
        itemPickupCaption.update();
        hud.show();
        // A spectator (?watch=CODE, or any pure-spectate seat) holds no
        // fighter: touch controls have nothing to control either.
        const holdingASeat = netMatch.localSlot() >= 0;
        inMatchButtons.showForSeat(holdingASeat);
        if (this.ctx.isTouchActive() && holdingASeat) touchControls.show();
        else touchControls.hide();
        const onlineSettings = netMatch.getMatchSettings();
        const clock = hudClockInfo(onlineSettings, netMatch.currentTick);
        hud.update(netMatch.currentSnapshots(), undefined, netMatch.localSlot(), netMatch.displayNames(), clock.timedBrawl, clock.matchInfo);
        const remainingSec = onlineSettings && isTimedBrawl(onlineSettings)
          ? ticksRemaining(netMatch.currentTick, onlineSettings) / 60
          : null;
        hud.setTrailHint(trailHintEligible && holdingASeat
          && trailHintDue((performance.now() - session.liveMatchBeganAtMs) / 1000, remainingSec));
        // Timed Brawl never eliminates, and first matches are always Timed
        // Brawl, so a first knockout (not in the opening seconds) is the
        // moment to offer the rating there.
        if (isTimedBrawl(onlineSettings) && holdingASeat
          && (netMatch.currentSnapshots()[netMatch.localSlot()]?.deathCount ?? 0) > 0
          && session.liveMatchBeganAtMs > 0 && performance.now() - session.liveMatchBeganAtMs >= 20_000
          && !this.pendingRating) {
          this.requestEliminationRating(this.ctx.netStatus.modeName || 'online', 0, 'knocked-out', 15000);
        }
        itemPickupCaption.update();
      } else {
        hud.hide();
        inMatchButtons.hideAll();
        touchControls.hide();
      }
      requestAnimationFrame(onlineHudTick);
    };
    requestAnimationFrame(onlineHudTick);
  }
}
