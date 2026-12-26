#!/usr/bin/env node
// Writes the static guide page into the built client. Runs after `vite build`
// in the app's build script, because that build empties the output folder.
// Pass another output folder as the first argument to preview it.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderGuidePage } from '../packages/app/src/guide/guide-page.ts';

const appDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'packages', 'app');
const guideDir = join(process.argv[2] ?? join(appDir, 'dist'), 'guide');

mkdirSync(guideDir, { recursive: true });
writeFileSync(join(guideDir, 'index.html'), renderGuidePage(readFileSync(join(appDir, 'src/guide/guide.css'), 'utf8')));
console.log(`guide page written to ${guideDir}`);
