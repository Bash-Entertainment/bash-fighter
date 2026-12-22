// The Rooftops: a night-time city block of separated building tops.
// Three low roofs provide the opening spawn lanes and a central endgame
// perch; higher roofs form a broken skyline that fighters can traverse
// through without turning the whole stage into one continuous floor.
import * as fx from '../../../../sim/src/math/fixed.ts';
import type { ArenaData } from '../../../../sim/src/arena/types.ts';

export const THE_ROOFTOPS_ARENA: ArenaData = {
  name: 'The Rooftops',
  // Muted magenta, distinct from the existing blue, teal, violet, orange,
  // tan and slate accents, and well clear of the amber/orange hazard band.
  accentColor: 0xa65d91,
  platforms: [
    // Three solid low roofs separated by gaps, with the central roof
    // deliberately spanning the stage centre for the late-match ring.
    { minX: fx.fromInt(-380), maxX: fx.fromInt(-180), y: fx.fromInt(0) },
    { minX: fx.fromInt(-90), maxX: fx.fromInt(90), y: fx.fromInt(0) },
    { minX: fx.fromInt(180), maxX: fx.fromInt(380), y: fx.fromInt(0) },
    // Raised roofs sit above and between the low buildings. Each is
    // pass-through so a fighter can drop back into the skyline below.
    { minX: fx.fromInt(-280), maxX: fx.fromInt(-150), y: fx.fromInt(55), kind: 'pass-through' },
    { minX: fx.fromInt(150), maxX: fx.fromInt(280), y: fx.fromInt(55), kind: 'pass-through' },
    { minX: fx.fromInt(-480), maxX: fx.fromInt(-350), y: fx.fromInt(105), kind: 'pass-through' },
    { minX: fx.fromInt(350), maxX: fx.fromInt(480), y: fx.fromInt(105), kind: 'pass-through' },
  ],
  blastMinX: fx.fromInt(-600),
  blastMaxX: fx.fromInt(600),
  blastMinY: fx.fromInt(-280),
  blastMaxY: fx.fromInt(420),
  // Twenty fighters start across the three low roofs. The outer slots
  // remain well inside the tick-0 live boundary; human indices 0/1 start
  // on the inner side of the left roof, away from the stage edge.
  spawnPoints: [
    ...Array.from({ length: 8 }, (_, i) => ({
      x: fx.fromInt(-340 + i * 20),
      y: fx.fromInt(0),
    })),
    ...Array.from({ length: 4 }, (_, i) => ({
      x: fx.fromInt(-45 + i * 30),
      y: fx.fromInt(0),
    })),
    ...Array.from({ length: 8 }, (_, i) => ({
      x: fx.fromInt(200 + i * 20),
      y: fx.fromInt(0),
    })),
  ],
};
