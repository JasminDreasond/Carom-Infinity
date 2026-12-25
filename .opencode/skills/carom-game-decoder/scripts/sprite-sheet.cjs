// Inspects any sprite sequence and renders a labelled frame grid.
// Usage:
//   node sprite-sheet.cjs --list "Ball/Selectable"
//   node sprite-sheet.cjs "Ball/Selectable Player Balls/Ball" [--step=2] [--out=/tmp/ball.png]
//   node sprite-sheet.cjs "Effects/Ball Unlock" --all --out=/tmp/effects.png
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '../../../..');
const sharp = require(path.join(root, 'node_modules/sharp'));
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'dump/data/sprites.json'), 'utf8'));
const args = process.argv.slice(2);
const query = args.find((arg) => !arg.startsWith('--'));
const flag = (name, fallback) => {
  const found = args.find((arg) => arg.startsWith(`--${name}=`));
  return found ? found.slice(name.length + 3) : fallback;
};
const listOnly = args.includes('--list');
const all = args.includes('--all');
const rawStep = Number(flag('step', '1'));
const step = Number.isFinite(rawStep) && rawStep >= 1 ? Math.floor(rawStep) : 1;
const outArg = flag('out', '');

if (!query) {
  console.error(
    'usage: node sprite-sheet.cjs "<sprite key or part>" [--list] [--all] [--step=N] [--out=file.png]',
  );
  process.exit(1);
}

const keys = Object.keys(manifest);
const lower = query.toLowerCase();
const exact = keys.find((key) => key.toLowerCase() === lower);
const matches = exact ? [exact] : keys.filter((key) => key.toLowerCase().includes(lower));

if (matches.length === 0) {
  console.error(`No sprite matches "${query}".`);
  process.exit(1);
}

if (listOnly) {
  for (const key of matches) console.log(key);
  console.error(`\n${matches.length} match(es).`);
  process.exit(0);
}

if (matches.length > 1 && !all) {
  console.error(`"${query}" matches ${matches.length} sprites:\n`);
  for (const key of matches.slice(0, 60)) console.error(`  ${key}`);
  if (matches.length > 60) console.error(`  ... and ${matches.length - 60} more`);
  console.error('\nUse --list to print them or --all to render all matches.');
  process.exit(1);
}

function frameList(doc) {
  const raw = doc?.metadata?.CSequenceFrameInfoList?.['Frame Infos']?.['Frame Info'];
  return (Array.isArray(raw) ? raw : raw === undefined ? [] : [raw]).filter(
    (frame) => frame !== null && typeof frame === 'object',
  );
}

async function render(key, out) {
  const jsonPath = path.join(root, 'dump/data/sprites', `${key}.Sequence.json`);
  const pngPath = path.join(root, 'dump/assets/sprites/Resources', `${key}.png`);
  if (!fs.existsSync(jsonPath) || !fs.existsSync(pngPath)) {
    throw new Error(
      `missing files for "${key}": ${path.relative(root, jsonPath)} / ${path.relative(root, pngPath)}`,
    );
  }

  const doc = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
  const frames = frameList(doc);
  const rawFps = Number(doc?.metadata?.CSequence?.['Frames Per Second'] ?? 25);
  const fps = Number.isFinite(rawFps) && rawFps > 0 ? rawFps : 25;
  if (frames.length === 0)
    throw new Error(`"${key}" has no frames in ${path.relative(root, jsonPath)}`);
  const picks = frames.map((_, index) => index).filter((index) => index % step === 0);
  const cell = 150;
  const cols = 6;
  const rows = Math.ceil(picks.length / cols);
  const composites = [];

  for (let j = 0; j < picks.length; j++) {
    const frame = frames[picks[j]];
    const width = Math.max(1, frame.Right - frame.Left);
    const height = Math.max(1, frame.Bottom - frame.Top);
    const scale = Math.min(130 / width, 110 / height, 3);
    const image = await sharp(pngPath)
      .extract({ left: frame.Left, top: frame.Top, width, height })
      .resize({
        width: Math.max(1, Math.round(width * scale)),
        height: Math.max(1, Math.round(height * scale)),
        kernel: 'nearest',
      })
      .png()
      .toBuffer();
    const x = (j % cols) * cell;
    const y = Math.floor(j / cols) * cell;
    const label = Buffer.from(
      `<svg width="${cell}" height="16"><text x="2" y="12" font-size="10" fill="yellow" font-family="sans-serif">#${picks[j]} ${width}x${height}</text></svg>`,
    );
    composites.push({ input: image, left: x + 5, top: y + 18 });
    composites.push({ input: label, left: x, top: y });
  }

  await sharp({
    create: { width: cell * cols, height: cell * rows, channels: 4, background: '#222' },
  })
    .composite(composites)
    .png()
    .toFile(out);

  console.log(
    `${key}\n  frames: ${frames.length} @ ${fps} fps (${(frames.length / Math.max(1, fps)).toFixed(2)}s)\n  grid:   ${picks.length} frame(s) -> ${out}`,
  );
}

(async () => {
  for (const key of matches) {
    const suffix = matches.length > 1 ? `-${key.replace(/\W+/g, '-')}` : '';
    let out = outArg || `/tmp/sprite${suffix || '-sheet'}.png`;
    if (outArg && matches.length > 1) {
      const ext = path.extname(out);
      out = `${out.slice(0, out.length - ext.length)}${suffix}${ext}`;
    }
    await render(key, out);
  }
})().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
