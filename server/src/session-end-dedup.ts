/** Remember a session-end key while keeping the de-duplication set bounded.
 *  Insertion order lets us evict the oldest completed sessions first. */
export function rememberSessionEnd(
  emittedSessionEnds: Set<string>,
  key: string,
  cap: number,
): void {
  if (emittedSessionEnds.has(key)) return;

  emittedSessionEnds.add(key);
  while (emittedSessionEnds.size > cap) {
    const oldest = emittedSessionEnds.values().next().value;
    if (oldest === undefined) return;
    emittedSessionEnds.delete(oldest);
  }
}
