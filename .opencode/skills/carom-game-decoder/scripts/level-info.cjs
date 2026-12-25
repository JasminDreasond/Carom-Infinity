// Lists level packs or summarises one pack and its rounds.
// Usage:
//   node level-info.cjs --list [filter]
//   node level-info.cjs "Ricochet Station"
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const root = path.resolve(__dirname, '../../../..');
const args = process.argv.slice(2);
const listOnly = args.includes('--list');
const query = args.find((arg) => !arg.startsWith('--'));

(async () => {
  const { load } = await import(pathToFileURL(path.join(root, 'src/api/index.js')).href);
  const game = await load(path.join(root, 'dump'));
  const keys = await game.packKeys();

  if (listOnly || !query) {
    const matches = query
      ? keys.filter((key) => key.toLowerCase().includes(query.toLowerCase()))
      : keys;
    for (const key of matches) console.log(key);
    console.error(`\n${matches.length} pack(s).`);
    return;
  }

  const lower = query.toLowerCase();
  const exact = keys.find((key) => key.toLowerCase() === lower);
  const matches = exact ? [exact] : keys.filter((key) => key.toLowerCase().includes(lower));

  if (matches.length === 0) {
    console.error(`No level pack matches "${query}".`);
    process.exitCode = 1;
    return;
  }

  if (matches.length > 1) {
    console.error(`"${query}" matches ${matches.length} packs:\n`);
    for (const key of matches.slice(0, 80)) console.error(`  ${key}`);
    if (matches.length > 80) console.error(`  ... and ${matches.length - 80} more`);
    return;
  }

  const pack = await game.pack(matches[0]);
  console.log(`${matches[0]}`);
  console.log(`  name:        ${pack.name || '(unnamed)'}`);
  console.log(`  author:      ${pack.author || '(unknown)'}`);
  console.log(`  description: ${pack.description || '(none)'}`);
  console.log(`  rounds:      ${pack.length}\n`);

  pack.rounds.forEach((round, index) => {
    console.log(`[${index}] ${round.name || '(unnamed)'}`);
    console.log(`    background: ${round.background || '(none)'}`);
    console.log(`    bricks:     ${round.bricks.length}`);
    if (round.disallowedPowerUps.length) {
      console.log(`    disallowed: ${round.disallowedPowerUps.join(', ')}`);
    }
    if (round.automaticPowerUps.length) {
      console.log(`    automatic:  ${round.automaticPowerUps.join(', ')}`);
    }
  });
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
