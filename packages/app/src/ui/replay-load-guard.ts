// Coordinates async replay loads so only the most recent selection plays and
// any viewer overtaken by a second click or an early Back destroys itself (#399).
export interface ReplayViewerLike<TMount> {
  init(mount: TMount): Promise<void>;
  play(): void;
  destroy(): void;
}

export class ReplayLoadGuard<TMount, TViewer extends ReplayViewerLike<TMount>> {
  private generation = 0;

  /** Invalidates any in-flight load (e.g. before starting a new load or on Back). */
  invalidate(): void {
    this.generation += 1;
  }

  /** Loads a viewer returned by `createViewer`. Destroys it and returns null
   *  if `invalidate()` or a newer `load()` happened while `init()` awaited. */
  async load(
    createViewer: () => TViewer,
    mount: TMount,
    onReady: (viewer: TViewer) => void,
  ): Promise<TViewer | null> {
    const token = ++this.generation;
    const viewer = createViewer();
    try {
      await viewer.init(mount);
    } catch (err) {
      viewer.destroy();
      if (token !== this.generation) return null;
      throw err;
    }
    if (token !== this.generation) {
      viewer.destroy();
      return null;
    }
    onReady(viewer);
    viewer.play();
    return viewer;
  }
}
