// Writes public/licences.txt: the licence of every package that ends up in the built site.
// Run it after a dependency changes: npm run docs:licences
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from 'vite';

const root = new URL('..', import.meta.url).pathname;
const outDir = mkdtempSync(join(tmpdir(), 'lakehouse-lab-'));
try {
  await build({ root, logLevel: 'error', build: { outDir, sourcemap: true } });
  const names = new Set<string>();
  for (const file of readdirSync(join(outDir, 'assets')).filter((name) => name.endsWith('.map'))) {
    const { sources } = JSON.parse(readFileSync(join(outDir, 'assets', file), 'utf8')) as { sources: string[] };
    for (const source of sources) {
      const name = /.*node_modules\/((?:@[^/]+\/)?[^/]+)/.exec(source)?.[1];
      if (name) names.add(name);
    }
  }
  const parts = [...names].sort().map((name) => {
    const folder = join(root, 'node_modules', name);
    const { version, license } = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8')) as { version: string; license: string };
    const own = readdirSync(folder).find((entry) => /^licen[cs]e/i.test(entry));
    // Some packages ship without the file. Their text is copied from the project's repository.
    const file = own ? join(folder, own) : join(root, 'tools/licences', `${name.replace('/', '__')}.txt`);
    return `${name} ${version} (${license})\n\n${readFileSync(file, 'utf8').trim()}\n`;
  });
  writeFileSync(join(root, 'public/licences.txt'), `Lakehouse Lab includes these packages.\n\n${parts.join(`\n${'-'.repeat(72)}\n\n`)}`);
  console.log(`${names.size} packages: ${[...names].sort().join(', ')}`);
} finally {
  rmSync(outDir, { recursive: true });
}
