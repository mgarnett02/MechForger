// Downloads MegaMek's unit pictures (the top-down map icons in mm-data) into public/unit-images/ and writes
// the name → picture index src/data/unitImages.json. Run again to update; MM_DATA_REF pins the version.
//
//   node tools/fetch-unit-images.mjs
//
// The pictures are "MegaMek Data" by the MegaMek Development Team, licensed under CC BY-NC-SA 4.0
// (https://creativecommons.org/licenses/by-nc-sa/4.0/); public/unit-images/CREDITS.txt carries the notice
// and the artists credited in MegaMek's mekset.txt.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const MM_DATA_REF = '3152c01d78f11b6b9e8a39bdf9b0514d460731d3';
const BASE = `https://raw.githubusercontent.com/MegaMek/mm-data/${MM_DATA_REF}/data/images/units/`;
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'public', 'unit-images');
const indexFile = path.join(root, 'src', 'data', 'unitImages.json');

const url = (p) => BASE + p.split('/').map(encodeURIComponent).join('/');

async function get(p, attempt = 1) {
  const res = await fetch(url(p));
  if (res.ok) return Buffer.from(await res.arrayBuffer());
  if (res.status === 404) return null;
  if (attempt < 4) return get(p, attempt + 1);
  throw new Error(`${p}: HTTP ${res.status}`);
}

const text = (await get('mekset.txt')).toString('utf8');
const credits = [];
const exact = {};
const chassis = {};
for (const line of text.split(/\r?\n/)) {
  const t = line.trim();
  if (t.startsWith('#')) {
    // The header's credit lines (before the first entry).
    if (!Object.keys(exact).length && !Object.keys(chassis).length && !/[":]/.test(t) && t.length > 1 && !/credits/i.test(t)) credits.push(t.slice(1).trim());
    continue;
  }
  const m = /^(exact|chassis)\s+"([^"]+)"\s+"([^"]+)"/.exec(t);
  if (!m) continue;
  const [, kind, name, file] = m;
  (kind === 'exact' ? exact : chassis)[name.toLowerCase()] ??= file.replace(/\\/g, '/');
}

// Generic pictures MechForger falls back on that mekset.txt does not list itself (spacecraft, fighters, unknown).
const GENERIC = ['asf', 'small_craft_spheroid', 'dropship_spheroid', 'leopard', 'jumpship', 'unknown'].map((n) => `defaults/${n}.png`);
const files = [...new Set([...Object.values(exact), ...Object.values(chassis), ...GENERIC])];
console.log(`${Object.keys(exact).length} exact and ${Object.keys(chassis).length} chassis entries, ${files.length} pictures`);

fs.rmSync(outDir, { recursive: true, force: true });
const missing = new Set();
let done = 0;
const queue = [...files];
await Promise.all(Array.from({ length: 24 }, async () => {
  while (queue.length) {
    const f = queue.shift();
    const data = await get(f);
    if (!data) { missing.add(f); continue; }
    const target = path.join(outDir, ...f.split('/'));
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, data);
    if (++done % 500 === 0) console.log(`  ${done} downloaded`);
  }
}));

// Drop entries whose picture is not in mm-data.
const keep = (map) => Object.fromEntries(Object.entries(map).filter(([, f]) => !missing.has(f)).sort(([a], [b]) => a.localeCompare(b)));
fs.writeFileSync(indexFile, `${JSON.stringify({ source: `MegaMek/mm-data@${MM_DATA_REF}`, exact: keep(exact), chassis: keep(chassis) })}\n`);

fs.writeFileSync(path.join(outDir, 'CREDITS.txt'), [
  'Unit pictures: "MegaMek Data" by the MegaMek Development Team (https://github.com/MegaMek/mm-data),',
  `taken from data/images/units at commit ${MM_DATA_REF}.`,
  'Licensed under Creative Commons Attribution-NonCommercial-ShareAlike 4.0 International',
  '(CC BY-NC-SA 4.0): https://creativecommons.org/licenses/by-nc-sa/4.0/',
  '',
  'MechWarrior, BattleMech, \'Mech and AeroTech are registered trademarks of The Topps Company, Inc.',
  'Catalyst Game Labs is a trademark of InMediaRes Productions, LLC. MechForger is not endorsed by or',
  'affiliated with MegaMek, Topps, Catalyst Game Labs or Microsoft.',
  '',
  'Artists credited in MegaMek\'s mekset.txt:',
  ...credits.map((c) => `  ${c}`),
  '',
].join('\n'));

console.log(`${done} pictures saved to public/unit-images/${missing.size ? `; ${missing.size} listed in mekset.txt but missing from mm-data` : ''}`);
