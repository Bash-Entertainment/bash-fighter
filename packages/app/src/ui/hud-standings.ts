// The match standings drawn straight over the arena: a few leaders plus you.
// Rows are kept in rank order in the DOM and the fighters who do not fit are
// hidden from sight only, so a screen reader still gets the whole table.
import { fixed as fx, crownHolderOf, type FighterSnapshot } from '@bash-fighter/sim';
import { PALETTE } from '@bash-fighter/render';
import { battleRoyaleRank, chipDisplayName, hudCardTag, hudFocusSlots, hudFocusTop, standingDetailText, standingValue } from './hud-text.ts';
import { standingsFromScores } from '../timed-brawl.ts';
import type { HudFighterExtra } from './hud.ts';

export type WinCondition = 'battleRoyale' | 'timedKO' | 'stocks';

const PLAYER_HEX = PALETTE.playerColors.map((c) => `#${c.toString(16).padStart(6, '0')}`);

interface Row {
  root: HTMLLIElement;
  rank: HTMLSpanElement;
  swatch: HTMLSpanElement;
  name: HTMLSpanElement;
  crown: HTMLSpanElement;
  value: HTMLSpanElement;
  unit: HTMLSpanElement;
  detail: HTMLSpanElement;
}

/** Writes only on change: this runs every frame for up to 20 rows. */
export function setText(el: HTMLElement, text: string): void {
  if (el.textContent !== text) el.textContent = text;
}

export class HudStandings {
  readonly root = document.createElement('ol');
  private readonly rows: Row[] = [];

  constructor() {
    this.root.className = 'hud-list';
    this.root.setAttribute('aria-label', 'Standings');
  }

  update(
    snapshots: readonly FighterSnapshot[],
    extras: readonly HudFighterExtra[] | undefined,
    localIndex: number,
    names: readonly string[] | undefined,
    winCondition: WinCondition,
    localLabels?: Readonly<Record<number, string>>,
  ): void {
    const fighters = snapshots.map((s, i) => ({
      eliminated: extras?.[i]?.eliminated ?? s.eliminated,
      placement: extras?.[i]?.placement ?? (s.placement > 0 ? s.placement : null),
      stocks: s.stocks,
      percent: Math.round(fx.toFloat(s.percent)),
      koCount: s.koCount,
      deathCount: s.deathCount,
    }));
    const timed = winCondition === 'timedKO';
    // Only Timed Brawl has a score to rank by mid-match; elsewhere the order
    // is a guess at who is ahead, so no rank number is claimed for it.
    const ranked = timed
      ? standingsFromScores(fighters.map((f, slot) => ({ slot, koCount: f.koCount, deathCount: f.deathCount })))
      : battleRoyaleRank(fighters).map((slot) => ({ slot, place: null }));
    const top = hudFocusTop(fighters.length, Math.min(window.innerWidth, window.innerHeight));
    const shown = hudFocusSlots(ranked.map((r) => r.slot), localIndex, top ?? fighters.length);
    const crownSlot = timed ? crownHolderOf(fighters.map((f) => f.koCount)) : null;

    const anyKo = fighters.some((f) => f.koCount > 0);

    this.ensureRows(ranked.length);
    ranked.forEach(({ slot, place }, i) => {
      const row = this.rows[i] as Row;
      const f = fighters[slot] as (typeof fighters)[number];
      const ownTag = hudCardTag(slot, localIndex, localLabels);
      row.root.classList.toggle('visually-hidden', !shown.has(slot) && !ownTag);
      row.root.classList.toggle('is-you', ownTag !== '');
      row.root.classList.toggle('eliminated', f.eliminated);
      row.crown.classList.toggle('hidden', slot !== crownSlot);
      row.swatch.style.backgroundColor = PLAYER_HEX[slot % PLAYER_HEX.length] as string;
      const name = names?.[slot];
      const value = standingValue(winCondition, f);
      setText(row.rank, place === null || !anyKo ? '' : String(place));
      setText(row.name, ownTag ? ownTag : name ? chipDisplayName(name) : `#${slot + 1}`);
      setText(row.value, value.text);
      setText(row.unit, value.unit);
      setText(row.detail, standingDetailText(slot, f, slot === crownSlot, timed));
    });
  }

  private ensureRows(count: number): void {
    while (this.rows.length < count) {
      const root = document.createElement('li');
      root.className = 'hud-row';
      const cell = (className: string): HTMLSpanElement => {
        const el = document.createElement('span');
        el.className = className;
        root.append(el);
        return el;
      };
      this.rows.push({
        root,
        rank: cell('hud-row-rank'),
        swatch: cell('hud-row-swatch'),
        name: cell('hud-row-name'),
        crown: cell('hud-row-crown hidden'),
        value: cell('hud-row-value'),
        unit: cell('hud-row-unit'),
        detail: cell('visually-hidden'),
      });
      this.root.append(root);
    }
    this.rows.forEach((row, i) => {
      row.root.style.display = i < count ? '' : 'none';
    });
  }
}
