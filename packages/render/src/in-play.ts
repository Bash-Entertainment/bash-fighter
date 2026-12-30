// Which fighters the picture is about. The sim parks a knocked-out fighter
// far outside the arena until it respawns, so anything that reads positions
// (camera, trails, labels) must leave it out until it is back.
import { FighterStateId, type FighterStateValue } from '@bash-fighter/sim';

interface FighterPresence {
  eliminated?: boolean;
  state: FighterStateValue;
}

export function isInPlay(f: FighterPresence): boolean {
  return !f.eliminated && f.state !== FighterStateId.RESPAWN && f.state !== FighterStateId.DEAD;
}

/** Where the camera should look for the local fighter. While that fighter
 * waits to respawn, this is the last place it was in play, so the picture
 * moves once (to the respawn) and not twice; but never below the lowest
 * floor, where there is only empty space to look at. */
export class LocalFollow {
  private last: { x: number; y: number } | null = null;

  target(
    f: (FighterPresence & { x: number; y: number }) | undefined,
    stage?: { minY: number },
  ): { x: number; y: number } | null {
    if (!f || f.eliminated) this.last = null;
    else if (isInPlay(f)) this.last = { x: f.x, y: f.y };
    else if (this.last && stage) {
      this.last = { x: this.last.x, y: Math.max(this.last.y, stage.minY) };
    }
    return this.last;
  }
}
