# Adding a new character: a worked example

This walks through adding one new, simple character end to end: the data
file, the validator, a render shape, and the roster registration that
makes it selectable. It complements the short summary in
[`CONTRIBUTING.md`](../CONTRIBUTING.md#adding-a-new-character) — read
that first for the ground rules (characters are data, not sim code; copy
the closest archetype rather than starting blank).

We'll add a placeholder-weight character called **Scout**. It won't be
balanced or original — the goal is to show every file you touch and every
command you run, using real paths.

## 1. Pick a template and copy its data

Every character lives in `packages/content/src/characters/<name>/`, with
two files: `data.ts` (stats + moveset) and `animation.ts` (pose
parameters). `placeholder` is the simplest reference:

```sh
mkdir -p packages/content/src/characters/scout
cp packages/content/src/characters/placeholder/data.ts \
   packages/content/src/characters/scout/data.ts
cp packages/content/src/characters/placeholder/animation.ts \
   packages/content/src/characters/scout/animation.ts
```

Edit `scout/data.ts`:

- Rename the exported constant to `SCOUT_CHARACTER` and set
  `name: 'Scout'` (and a short newcomer-facing `blurb` for the
  character-select card).
- Adjust `weight`, `hurtboxWidth`, `hurtboxHeight`, and the five moves'
  hitboxes (`damage`, `baseKnockback`, `knockbackGrowth`, `offsetX/Y`,
  `width`/`height`, `angleIdx`) to fit the character you're building. Every
  numeric value goes through `fromFloat`/`fromInt` from
  `packages/sim/src/math/fixed.ts` — never a raw float — because sim state
  is fixed-point (Q16.16) for determinism.
- `moves` needs the five slots the sim expects: `MoveId.JAB`,
  `MoveId.FTILT`, `MoveId.UAIR`, `MoveId.DAIR`, and `MoveId.SPECIAL`
  (see `packages/sim/src/moves/types.ts` for the enum).

Edit `scout/animation.ts` similarly — tune `AnimationParams` (windup,
swing, run cycle, hitstun shake) to match Scout's feel; the placeholder
values are a reasonable neutral starting point. Note that editing this
file alone isn't enough: you must also register `SCOUT_ANIMATION` in
`packages/content/src/animation-registry.ts` (step 4), or the renderer
will silently fall back to `PLACEHOLDER_ANIMATION`.

## 2. Run the content validator

`packages/content/src/validate.ts` exports `validateCharacter` (returns a
list of `ValidationError`) and `assertValidCharacter` (throws on the
first one) — this is the schema/frame-data sanity check CI runs on every
content PR. The fastest way to run it against your new character while
iterating is a one-off script:

```sh
node --experimental-strip-types -e "
import { assertValidCharacter } from './packages/content/src/validate.ts';
import { SCOUT_CHARACTER } from './packages/content/src/characters/scout/data.ts';
assertValidCharacter(SCOUT_CHARACTER);
console.log('Scout: valid');
"
```

It checks things like: non-empty name, positive weight/hurtbox
dimensions, at least one move, no duplicate hitbox ids within a move,
`width`/`height` > 0, non-negative damage/knockback, and integer
`angleIdx` (an index into the sim's trig lookup table, not a raw degree
value). Fix whatever it reports before moving on.

You'll also want a real test, not just the one-off script — add
`packages/content/test/scout.test.ts` following the pattern in
`ballast.test.ts` or `anchor.test.ts`: assert `validateCharacter(...)`
returns `[]`, assert `assertValidCharacter` doesn't throw, and add one or
two assertions about the character's identity (e.g. its weight relative
to another fighter in the cast, or a move's knockback growth) so a future
change that accidentally breaks Scout's numbers gets caught.

## 3. Give it a render shape

Rendering is separate from sim data. Each character needs a
`drawXSilhouette` function so it looks like something at 20-fighter zoom
instead of falling back to the placeholder capsule shape. Create
`packages/render/src/fighter-shape-scout.ts`, modeled on
`fighter-shape-reed.ts` or `fighter-shape-wisp.ts` (pick whichever's
proportions are closest to what you're building) — it takes a PixiJS
`Graphics`, a tint, a facing direction, the current `Pose` and the
`Expression` the face should show, and draws the fighter. Take body
colours from `tonesOf(tint)` in `fighter-shading.ts` (light from the top
left, limbs in the pale tone) and finish with `drawEyes` from
`fighter-face.ts`, giving it an `EyeStyle` that suits the character. See `docs/ARCHITECTURE.md` for the readability constraint
this exists to satisfy: new characters need to read as a distinct
silhouette from the rest of the roster with color stripped, not just be a
different color of an existing shape.

Then register it in
[`packages/render/src/silhouette-dispatch.ts`](../packages/render/src/silhouette-dispatch.ts) —
the single place that maps a character's `name` string to its draw
function, shared by live-match rendering (`FighterSprite`) and the
character-select thumbnail (`character-icon.ts`) so they can never show
different shapes for the same character:

```ts
import { drawScoutSilhouette } from './fighter-shape-scout.ts';
// ...
} else if (characterName === 'Scout') {
  drawScoutSilhouette(g, tint, facing, pose, expression);
```

## 4. Add it to the roster and registries

Wire the new character up across these four files:

1. **Roster (`packages/content/src/characters.ts`):** add `{ id: 'scout', character: SCOUT_CHARACTER }` to `ALL_CHARACTERS` so character select, local bot-fill, and the online join protocol can see it:

```ts
import { SCOUT_CHARACTER } from './characters/scout/data.ts';
// ...
export const ALL_CHARACTERS: readonly CharacterEntry[] = [
  { id: 'placeholder', character: PLACEHOLDER_CHARACTER },
  // ...
  { id: 'scout', character: SCOUT_CHARACTER },
];
```

2. **Animation registry (`packages/content/src/animation-registry.ts`):** add `SCOUT_ANIMATION` to `ANIMATION_BY_CHARACTER_NAME`, keyed by `SCOUT_CHARACTER.name` (e.g. `Scout: SCOUT_ANIMATION`, not the lowercase `id`). Without this entry, custom `AnimationParams` are silently ignored in favor of `PLACEHOLDER_ANIMATION`, and `packages/content/test/animation-registry.test.ts` fails:

```ts
import { SCOUT_ANIMATION } from './characters/scout/animation.ts';
// ...
export const ANIMATION_BY_CHARACTER_NAME: Readonly<Record<string, AnimationParams>> = {
  // ...
  Scout: SCOUT_ANIMATION,
};
```

3. **Package exports (`packages/content/src/index.ts`):** re-export `SCOUT_CHARACTER` and `SCOUT_ANIMATION` alongside the other characters so other packages and tests can import them directly without reaching into the `characters/` subfolder.

4. **Guide copy (`packages/app/src/guide/guide-copy.ts`):** add a short one-line advice string for `'scout'` in `FIGHTER_ADVICE` (keyed by roster `id`). `packages/app/test/guide-page.test.ts` fails if any character in `ALL_CHARACTERS` is missing from `FIGHTER_ADVICE`.

## 5. Verify and open the PR

```sh
npm run typecheck
npm run lint
npm test    # includes your new packages/content/test/scout.test.ts
```

Play it locally (see the "Running it locally" section of `README.md`) and
check Scout appears on the character-select screen with its own
silhouette, not the placeholder capsule. Then open a PR following the
process in `CONTRIBUTING.md` — fill in the PR template, and note in the
description that this adds a new character (not a sim behavior change),
so the determinism checklist doesn't apply.

## If the validator's errors are confusing

If you hit a validator error message that doesn't tell you enough to fix
the problem, that's a real gap worth reporting — please open an issue
describing the message you got and what you actually needed to know,
rather than trying to guess your way past it. Don't try to fix the
validator's messages in the same PR as your character; keep the two
changes separate.
