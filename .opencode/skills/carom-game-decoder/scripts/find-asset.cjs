// Finds assets by filename and manifest keys in one command.
// Usage:
//   node find-asset.cjs "ship"
//   node find-asset.cjs "Ball Unlock" --limit=40
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '../../../..');
const args = process.argv.slice(2);
const query = args.find((arg) => !arg.startsWith('--'));
const limitArg = args.find((arg) => arg.startsWith('--limit='));
const parsedLimit = Number(limitArg?.split('=')[1] ?? 40);
const limit = Number.isFinite(parsedLimit) && parsedLimit > 0 ? Math.floor(parsedLimit) : 40;

if (!query) {
  console.error('usage: node find-asset.cjs "<text>" [--limit=40]');
  process.exit(1);
}

const needle = query.toLowerCase();
const assetRoot = path.join(root, 'dump/assets');
const dataRoot = path.join(root, 'dump/data');
const files = [];
const keys = [];

function walk(dir, onFile) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, onFile);
    else onFile(full, entry.name);
  }
}

walk(assetRoot, (full) => {
  const relative = path.relative(assetRoot, full).split(path.sep).join('/');
  if (relative.toLowerCase().includes(needle)) files.push(relative);
});

for (const entry of fs.readdirSync(dataRoot, { withFileTypes: true })) {
  if (!entry.isFile() || !entry.name.endsWith('.json')) continue;
  if (entry.name === 'levels.json') continue;
  try {
    const manifest = JSON.parse(fs.readFileSync(path.join(dataRoot, entry.name), 'utf8'));
    if (manifest === null || typeof manifest !== 'object' || Array.isArray(manifest)) continue;
    for (const key of Object.keys(manifest)) {
      if (key.toLowerCase().includes(needle))
        keys.push(`${entry.name.replace(/\.json$/, '')}: ${key}`);
    }
  } catch {
    // Not a manifest; ignore.
  }
}

console.log(`Files (${files.length}):`);
for (const file of files.slice(0, limit)) console.log(`  ${file}`);
if (files.length > limit) console.log(`  ... and ${files.length - limit} more`);

console.log(`\nManifest keys (${keys.length}):`);
for (const key of keys.slice(0, limit)) console.log(`  ${key}`);
if (keys.length > limit) console.log(`  ... and ${keys.length - limit} more`);
