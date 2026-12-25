// Renders a frame grid for one effect so its animation can be studied.
// Usage:
//   node .opencode/skills/carom-game-decoder/scripts/effect-grid.cjs "Ball Unlock" [step=2] [out.png]
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '../../../..');
const sharp = require(path.join(root, 'node_modules/sharp'));

const name = process.argv[2];
const parsedStep = Number(process.argv[3] ?? 2);
const step = Number.isFinite(parsedStep) && parsedStep >= 1 ? Math.floor(parsedStep) : 2;
const out = process.argv[4] || `/tmp/effect-${(name || 'effect').replace(/\W+/g, '-')}.png`;

if (!name) {
  console.error('usage: node effect-grid.cjs "<Effect Name>" [step] [out.png]');
  process.exit(1);
}

(async () => {
  const jsonPath = path.join(root, 'dump/data/sprites/Effects', `${name}.Sequence.json`);
  const pngPath = path.join(root, 'dump/assets/sprites/Resources/Effects', `${name}.png`);
  if (!fs.existsSync(jsonPath) || !fs.existsSync(pngPath)) {
    throw new Error(`effect "${name}" was not found in dump/data/sprites/Effects`);
  }
  const doc = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
  const rawFrames = doc.metadata.CSequenceFrameInfoList['Frame Infos']['Frame Info'];
  const frames = (Array.isArray(rawFrames) ? rawFrames : rawFrames ? [rawFrames] : []).filter(
    Boolean,
  );
  if (frames.length === 0) throw new Error(`"${name}" has no frames`);
  const picks = [];
  for (let i = 0; i < frames.length; i += step) picks.push(i);

  const cell = 140;
  const cols = 6;
  const rows = Math.ceil(picks.length / cols);
  const composites = [];

  for (let j = 0; j < picks.length; j++) {
    const frame = frames[picks[j]];
    const width = Math.max(1, frame.Right - frame.Left);
    const height = Math.max(1, frame.Bottom - frame.Top);
    const scale = Math.min(125 / width, 105 / height, 3);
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
      `<svg width="${cell}" height="16"><text x="2" y="12" font-size="10" fill="yellow" font-family="sans-serif">#${picks[j]}</text></svg>`,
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

  console.log(`wrote ${out} (${picks.length}/${frames.length} frames)`);
})().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
