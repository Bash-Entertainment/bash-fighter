#!/usr/bin/env node
// Writes the plain HTML pages into the built client. Runs after `vite build`
// in the app's build script, because that build empties the output folder.
// Pass another output folder as the first argument to preview them.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderFriendsPage } from '../packages/app/src/guide/friends-page.ts';
import { renderGuidePage } from '../packages/app/src/guide/guide-page.ts';
import { renderRivalsPage } from '../packages/app/src/guide/rivals-page.ts';

const appDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'packages', 'app');
const outDir = process.argv[2] ?? join(appDir, 'dist');
const stylesheet = readFileSync(join(appDir, 'src/guide/guide.css'), 'utf8');

const pages = {
  guide: renderGuidePage(stylesheet),
  'play-with-friends': renderFriendsPage(stylesheet),
  'browser-platform-fighters': renderRivalsPage(stylesheet),
};

for (const [folder, html] of Object.entries(pages)) {
  mkdirSync(join(outDir, folder), { recursive: true });
  writeFileSync(join(outDir, folder, 'index.html'), html);
  console.log(`${folder} page written to ${outDir}`);
}
