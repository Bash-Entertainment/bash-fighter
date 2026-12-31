/** True when the match finished with a winner and that winner is one of the
 * human seats on this screen -- the condition for the victory sound (#467).
 * `localSlots` is empty for a spectator, holds the local seat online, and
 * both human seats (P1/P2) in a local two-player match. A draw (`null`) and
 * a win by anyone else both return false. */
export function localPlayerWon(winnerIndex: number | null, localSlots: readonly number[]): boolean {
  return winnerIndex !== null && localSlots.includes(winnerIndex);
}
