// Full-text search across the decoded JSON under dump/data.
// Usage:
//   node dump-search.cjs "Ship Specialty" [--all] [--limit=80]
// By default dump/data/levels is skipped because it is ~60 MB.
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '../../../..');
const dataDir = path.join(root, 'dump/data');
const args = process.argv.slice(2);
const query = args.find((arg) => !arg.startsWith('--'));
const includeLevels = args.includes('--all');
const limitArg = args.find((arg) => arg.startsWith('--limit='));
const parsedLimit = Number(limitArg?.split('=')[1] ?? 80);
const limit = Number.isFinite(parsedLimit) && parsedLimit > 0 ? Math.floor(parsedLimit) : 80;

if (!query) {
  console.error('usage: node dump-search.cjs "<text>" [--all] [--limit=80]');
  process.exit(1);
}

const needle = query.toLowerCase();
let files = 0;
let matches = 0;

let stopped = false;

function walk(dir) {
  if (stopped) return;

  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (stopped) return;

    const full = path.join(dir, entry.name);

    if (entry.isDirectory()) {
      if (!includeLevels && entry.name === 'levels' && path.dirname(full) === dataDir) continue;
      walk(full);
      continue;
    }

    if (!entry.name.endsWith('.json')) continue;

    const text = fs.readFileSync(full, 'utf8');
    if (!text.toLowerCase().includes(needle)) continue;

    files++;
    const lines = text.split(/\r?\n/);
    let shown = 0;

    for (let index = 0; index < lines.length && matches < limit; index++) {
      if (!lines[index].toLowerCase().includes(needle)) continue;

      const snippet = lines[index].trim().slice(0, 200);
      console.log(`${path.relative(root, full)}:${index + 1}: ${snippet}`);
      matches++;
      shown++;
      if (shown >= 4) break;
    }

    if (matches >= limit) {
      stopped = true;
      console.log(`... limit of ${limit} matches reached (use --limit=N)`);
      return;
    }
  }
}

walk(dataDir);
console.log(`\n${matches} match(es) in ${files} file(s).`);
if (!includeLevels) console.log('(dump/data/levels skipped; pass --all to include it)');
