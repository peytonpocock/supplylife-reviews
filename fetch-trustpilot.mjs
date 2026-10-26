// Downloads every public review from the Trustpilot API into data/reviews.json.
// Usage: TRUSTPILOT_API_KEY=xxxx node fetch-trustpilot.mjs
// Needs an API key from the Trustpilot Business account (Integrations > API).
// Not yet tested against the live API, since we don't have a key yet.
import fs from 'node:fs';
import path from 'node:path';

const root = path.dirname(new URL(import.meta.url).pathname);
const cfg = JSON.parse(fs.readFileSync(path.join(root, 'site.config.json'), 'utf8'));
const key = process.env.TRUSTPILOT_API_KEY;
if (!key) { console.error('Set TRUSTPILOT_API_KEY first.'); process.exit(1); }

const base = `https://api.trustpilot.com/v1/business-units/${cfg.trustpilotBusinessUnitId}`;
const all = [];
for (let page = 1; ; page++) {
  const res = await fetch(`${base}/reviews?perPage=100&page=${page}&orderBy=createdat.desc`, { headers: { apikey: key } });
  if (!res.ok) throw new Error(`Trustpilot API ${res.status}: ${await res.text()}`);
  const { reviews = [] } = await res.json();
  for (const r of reviews) {
    all.push({
      id: r.id,
      date: r.createdAt,
      name: r.consumer?.displayName || '',
      title: r.title || '',
      text: r.text || '',
      stars: r.stars,
      location: r.consumer?.countryCode || r.location || '',
      url: `https://www.trustpilot.com/reviews/${r.id}`,
      reply: r.companyReply?.text || ''
    });
  }
  console.log(`Page ${page}: ${reviews.length} reviews`);
  if (reviews.length < 100) break;
}

// Keep the headline numbers in step with Trustpilot.
const info = await fetch(base, { headers: { apikey: key } });
if (info.ok) {
  const b = await info.json();
  if (b.score?.trustScore) cfg.trustScore = b.score.trustScore;
  if (b.numberOfReviews?.total) cfg.reviewCount = b.numberOfReviews.total;
  fs.writeFileSync(path.join(root, 'site.config.json'), JSON.stringify(cfg, null, 2) + '\n');
}

fs.mkdirSync(path.join(root, 'data'), { recursive: true });
fs.writeFileSync(path.join(root, 'data/reviews.json'), JSON.stringify(all, null, 1));
console.log(`Saved ${all.length} reviews. TrustScore ${cfg.trustScore}, total ${cfg.reviewCount}.`);
