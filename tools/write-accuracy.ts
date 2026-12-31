// Writes docs/ACCURACY.md from the text the app shows. Run: npm run docs:accuracy
import { writeFileSync } from 'node:fs';
import { ACCURACY } from '../src/ui/accuracy.ts';

const sections = ACCURACY.map(({ title, intro, items }) => `## ${title}\n\n${intro}\n\n${items.map((item) => `- ${item}`).join('\n')}\n`);
const text = `# How accurate is this?\n\n<!-- Written by npm run docs:accuracy. Edit src/ui/accuracy.ts instead. -->\n\n${sections.join('\n')}`;
writeFileSync(new URL('../docs/ACCURACY.md', import.meta.url), text);
