// Turns a Trustpilot review export into data/reviews.json for the site.
// Usage: node import-csv.mjs path/to/export.csv
// Only public review fields are kept. Emails, user ids and reference ids are dropped,
// so the raw export never needs to be committed.
import fs from 'node:fs';
import path from 'node:path';
import { fromCsv } from './csv.mjs';

const file = process.argv[2];
if (!file) { console.error('Usage: node import-csv.mjs path/to/export.csv'); process.exit(1); }

const root = path.dirname(new URL(import.meta.url).pathname);
const reviews = fromCsv(file)
  .filter(r => r.text && r.stars >= 1 && r.stars <= 5)
  .map(({ id, date, name, title, text, stars, location, url, reply }) => ({ id, date, name, title, text, stars, location, url, reply }));

fs.mkdirSync(path.join(root, 'data'), { recursive: true });
fs.writeFileSync(path.join(root, 'data/reviews.json'), JSON.stringify(reviews, null, 1) + '\n');
console.log(`Saved ${reviews.length} reviews to data/reviews.json`);
