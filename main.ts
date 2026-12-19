// Neon Mach submission entrypoint.
// The grader runs this once: it stages the playable game and its
// screenshots into the output folder, builds the dossier the judges
// read, prints a one-line receipt, and exits. No server, no prompts.
import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

const root = dirname(fileURLToPath(import.meta.url));
const destination = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const payload = ['game', 'screenshots'];

mkdirSync(destination, { recursive: true });
for (const folder of payload) {
  const source = join(root, folder);
  if (!existsSync(source)) {
    throw new Error(`Neon Mach payload is incomplete: ${folder}/ is missing`);
  }
  cpSync(source, join(destination, folder), { recursive: true });
}

const dossierJson = buildDossier(destination, {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
});
writeFileSync(join(destination, 'dossier.json'), dossierJson);
console.log(
  `Neon Mach staged in ${destination}; dossier is ${dossierJson.length} bytes.`,
);
