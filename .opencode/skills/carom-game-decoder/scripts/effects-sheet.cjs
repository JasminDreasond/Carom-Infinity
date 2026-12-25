// Builds a contact sheet with the largest frame of each effect.
// Usage:
//   node .opencode/skills/carom-game-decoder/scripts/effects-sheet.cjs [out.png] [Name 1] [Name 2 ...]
// With no names, every .Sequence.json under dump/data/sprites/Effects is used.
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '../../../..');
const sharp = require(path.join(root, 'node_modules/sharp'));

const effectsDir = path.join(root, 'dump/data/sprites/Effects');
const spritesDir = path.join(root, 'dump/assets/sprites/Resources/Effects');
const out = process.argv[2] || '/tmp/effects-sheet.png';
const requested = process.argv.slice(3);
const names = requested.length
  ? requested
  : fs
      .readdirSync(effectsDir)
      .filter((file) => file.endsWith('.Sequence.json'))
      .map((file) => file.replace(/\.Sequence\.json$/, ''))
      .sort();

(async () => {
  const cellW = 160;
  const cellH = 180;
  const cols = 4;
  const rows = Math.ceil(names.length / cols);
  const composites = [];
  let rendered = 0;

  for (let i = 0; i < names.length; i++) {
    const name = names[i];
    const jsonPath = path.join(effectsDir, `${name}.Sequence.json`);
    const pngPath = path.join(spritesDir, `${name}.png`);
    if (!fs.existsSync(jsonPath) || !fs.existsSync(pngPath)) {
      console.warn('missing', name);
      continue;
    }

    const doc = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
    const rawFrames = doc.metadata.CSequenceFrameInfoList['Frame Infos']['Frame Info'];
    const frames = (Array.isArray(rawFrames) ? rawFrames : rawFrames ? [rawFrames] : []).filter(
      Boolean,
    );
    if (frames.length === 0) continue;

    const frame = frames.reduce((best, current) => {
      const area = (current.Right - current.Left) * (current.Bottom - current.Top);
      return area > (best.Right - best.Left) * (best.Bottom - best.Top) ? current : best;
    });
    const width = Math.max(1, frame.Right - frame.Left);
    const height = Math.max(1, frame.Bottom - frame.Top);
    const scale = Math.min(140 / width, 130 / height, 2);

    const image = await sharp(pngPath)
      .extract({ left: frame.Left, top: frame.Top, width, height })
      .resize({
        width: Math.max(1, Math.round(width * scale)),
        height: Math.max(1, Math.round(height * scale)),
        kernel: 'nearest',
      })
      .png()
      .toBuffer();

    const x = (i % cols) * cellW;
    const y = Math.floor(i / cols) * cellH;
    const label = Buffer.from(
      `<svg width="${cellW}" height="18"><text x="2" y="13" font-size="10" fill="yellow" font-family="sans-serif">${name.replace(/[<>&]/g, '')}</text></svg>`,
    );

    composites.push({ input: image, left: x + 5, top: y + 20 });
    composites.push({ input: label, left: x, top: y });
    rendered++;
  }

  if (rendered === 0) throw new Error('no effects found to render');

  await sharp({
    create: { width: cellW * cols, height: cellH * rows, channels: 4, background: '#222' },
  })
    .composite(composites)
    .png()
    .toFile(out);

  console.log(`wrote ${out} (${rendered} effect${rendered === 1 ? '' : 's'})`);
})().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
