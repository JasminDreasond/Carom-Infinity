// Prints a compact, human-readable view of an overlay document.
// Usage:
//   node overlay-dump.cjs "ShipSpecialtyOverlay"
//   node overlay-dump.cjs "Interface/Main Menu" --json
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '../../../..');
const manifestPath = path.join(root, 'dump/data/overlays.json');
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
const args = process.argv.slice(2);
const query = args.find((arg) => !arg.startsWith('--'));
const asJson = args.includes('--json');

if (!query) {
  console.error('usage: node overlay-dump.cjs "<overlay key or part>" [--json]');
  process.exit(1);
}

const lower = query.toLowerCase();
const exact = Object.keys(manifest).find((key) => key.toLowerCase() === lower);
const matches = exact
  ? [exact]
  : Object.keys(manifest).filter((key) => key.toLowerCase().includes(lower));

if (matches.length === 0) {
  console.error(`No overlay matches "${query}".`);
  process.exit(1);
}

if (matches.length > 1) {
  console.log(`"${query}" matches ${matches.length} overlays:\n`);
  for (const key of matches.slice(0, 80)) console.log(`  ${key}`);
  if (matches.length > 80) console.log(`  ... and ${matches.length - 80} more`);
  process.exit(0);
}

const key = matches[0];
const file = path.join(root, 'dump/data/overlays', manifest[key]);
const doc = JSON.parse(fs.readFileSync(file, 'utf8'));

if (asJson) {
  console.log(JSON.stringify(doc, null, 2));
  process.exit(0);
}

const data = doc?.data ?? doc;
const raw = data?.['Text Overlays']?.['Array Item'];
const items = (Array.isArray(raw) ? raw : raw === undefined ? [] : [raw]).filter(Boolean);

console.log(`${key}`);
console.log(`  file:  ${path.relative(root, file)}`);
console.log(`  class: ${data?.__class__ ?? doc.class ?? '?'}`);
console.log(`  items: ${items.length}\n`);

items.forEach((item, index) => {
  const id = item.ID ? ` id="${item.ID}"` : '';
  const text = typeof item['Text String'] === 'string' ? ` text="${item['Text String']}"` : '';
  const image = typeof item.Image === 'string' ? ` image="${item.Image}"` : '';
  const sequence = typeof item.Sequence === 'string' ? ` sequence="${item.Sequence}"` : '';
  const position = Array.isArray(item.Position) ? ` pos=[${item.Position.join(',')}]` : '';
  const bounds = Array.isArray(item['Text Bounds Left'])
    ? ` bounds=[${item['Text Bounds Left'].join(',')}]`
    : '';
  console.log(
    `[${index}] ${item.__class__ ?? '?'}${id}${text}${image}${sequence}${position}${bounds}`,
  );
});
