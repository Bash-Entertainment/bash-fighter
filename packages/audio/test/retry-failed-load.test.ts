import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { AudioManager } from '../src/index.ts';

describe('AudioManager failed buffer loads', () => {
  it('retries after a failed load instead of caching null forever', async () => {
    const audio = new AudioManager('/audio/');
    const buffer = { duration: 0.25 } as AudioBuffer;
    let attempts = 0;
    const internals = audio as unknown as {
      load(name: 'match_start' | 'match_end'): Promise<AudioBuffer | null>;
      fetchAndDecode(fileName: string): Promise<AudioBuffer | null>;
    };
    internals.fetchAndDecode = async () => {
      attempts += 1;
      return attempts === 1 ? null : buffer;
    };

    assert.equal(await internals.load('match_start'), null);
    assert.equal(await internals.load('match_start'), buffer);
    assert.equal(attempts, 2);
  });

  it('does not clear a newer retry from an older failed waiter', async () => {
    const audio = new AudioManager('/audio/');
    let releaseFailure!: (value: null) => void;
    const failure = new Promise<null>((resolve) => { releaseFailure = resolve; });
    const replacement = Promise.resolve({ duration: 0.25 } as AudioBuffer);
    const internals = audio as unknown as {
      load(name: 'match_start' | 'match_end'): Promise<AudioBuffer | null>;
      fetchAndDecode(fileName: string): Promise<AudioBuffer | null>;
      loadPromises: Map<string, Promise<AudioBuffer | null>>;
    };
    internals.fetchAndDecode = async () => failure;

    const first = internals.load('match_start');
    await Promise.resolve();
    internals.loadPromises.set('match_start', replacement);
    releaseFailure(null);

    assert.equal(await first, null);
    assert.equal(internals.loadPromises.get('match_start'), replacement);
  });
});
