// Builds the static reviews site into ./dist.
// Usage: node build.mjs
// Reads data/reviews.json (from fetch-trustpilot.mjs) or data/reviews.csv (a Trustpilot export).
// If neither exists it uses data/sample-reviews.csv and marks every page noindex.
import fs from 'node:fs';
import path from 'node:path';

const root = path.dirname(new URL(import.meta.url).pathname);
const cfg = JSON.parse(fs.readFileSync(path.join(root, 'site.config.json'), 'utf8'));
const out = path.join(root, 'dist');

// ---------- load reviews ----------

function parseCsv(text) {
  const rows = [];
  let row = [], field = '', inQuotes = false;
  text = text.replace(/^﻿/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') inQuotes = false;
      else field += c;
    } else if (c === '"') inQuotes = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some(v => v !== '')) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some(v => v !== '')) rows.push(row);
  return rows;
}

// Trustpilot export column names vary a little, so match them loosely.
function pickColumn(headers, patterns, exclude) {
  for (const p of patterns) {
    const i = headers.findIndex(h => p.test(h) && !(exclude && exclude.test(h)));
    if (i !== -1) return i;
  }
  return -1;
}

function fromCsv(file) {
  const [headers, ...rows] = parseCsv(fs.readFileSync(file, 'utf8'));
  const h = headers.map(x => x.trim());
  const col = {
    id: pickColumn(h, [/^review id$/i, /^id$/i]),
    date: pickColumn(h, [/review created/i, /^date/i, /created/i], /reply/i),
    name: pickColumn(h, [/consumer.*name/i, /reviewer/i, /author/i, /^name$/i, /user ?name/i]),
    title: pickColumn(h, [/review title/i, /^title$/i, /headline/i]),
    text: pickColumn(h, [/review content/i, /review text/i, /^content$/i, /^text$/i, /body/i]),
    stars: pickColumn(h, [/stars/i, /rating/i]),
    location: pickColumn(h, [/consumer.*country/i, /country/i]),
    url: pickColumn(h, [/review url/i, /^url$/i, /link/i]),
    reply: pickColumn(h, [/(company|business) reply$/i, /reply (content|text)/i, /^reply$/i])
  };
  if (col.text === -1 || col.stars === -1) {
    throw new Error(`Could not find review text and star columns in ${file}. Headers: ${h.join(' | ')}`);
  }
  const get = (r, k) => (col[k] === -1 ? '' : (r[col[k]] || '').trim());
  return rows.map(r => ({
    id: get(r, 'id'),
    date: get(r, 'date'),
    name: get(r, 'name'),
    title: get(r, 'title'),
    text: get(r, 'text'),
    stars: parseInt(get(r, 'stars'), 10),
    location: get(r, 'location'),
    url: get(r, 'url'),
    reply: get(r, 'reply')
  }));
}

function loadReviews() {
  const json = path.join(root, 'data/reviews.json');
  const csv = path.join(root, 'data/reviews.csv');
  if (fs.existsSync(json)) return { sample: false, reviews: JSON.parse(fs.readFileSync(json, 'utf8')) };
  if (fs.existsSync(csv)) return { sample: false, reviews: fromCsv(csv) };
  return { sample: true, reviews: fromCsv(path.join(root, 'data/sample-reviews.csv')) };
}

const { sample, reviews: raw } = loadReviews();
const reviews = raw
  .filter(r => r.text && r.stars >= 1 && r.stars <= 5)
  .map(r => ({ ...r, time: Date.parse(r.date) || 0 }))
  .sort((a, b) => b.time - a.time);

// ---------- helpers ----------

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const isoDate = t => (t ? new Date(t).toISOString().slice(0, 10) : '');
const niceDate = t => (t ? new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : '');
const paragraphs = s => s.split(/\n\s*\n|\r?\n/).filter(Boolean).map(p => `<p>${esc(p)}</p>`).join('');
const starsSvg = n => `<span class="stars" role="img" aria-label="Rated ${n} out of 5 stars">${
  [1, 2, 3, 4, 5].map(i => `<span class="star${i <= n ? ' on' : ''}" aria-hidden="true"></span>`).join('')}</span>`;

const total = cfg.reviewCount || reviews.length;
const score = cfg.trustScore || +(reviews.reduce((s, r) => s + r.stars, 0) / reviews.length).toFixed(1);
const counts = [5, 4, 3, 2, 1].map(s => ({ s, n: reviews.filter(r => r.stars === s).length }));
const perPage = cfg.reviewsPerPage || 500;
const pageCount = Math.max(1, Math.ceil(reviews.length / perPage));
const pageUrl = p => (p === 1 ? '/' : `/page/${p}/`);
const built = new Date().toISOString().slice(0, 10);

// ---------- page template ----------

function schema(pageReviews, p) {
  const org = {
    '@type': 'Organization',
    '@id': `${cfg.brandUrl}/#organization`,
    name: cfg.brandName,
    url: cfg.brandUrl,
    logo: cfg.logoUrl,
    sameAs: [cfg.trustpilotUrl, cfg.siteUrl],
    aggregateRating: { '@type': 'AggregateRating', ratingValue: score, bestRating: 5, worstRating: 1, reviewCount: total },
    review: pageReviews.map(r => ({
      '@type': 'Review',
      author: { '@type': 'Person', name: r.name || 'Verified customer' },
      datePublished: isoDate(r.time) || undefined,
      name: r.title || undefined,
      reviewBody: r.text,
      reviewRating: { '@type': 'Rating', ratingValue: r.stars, bestRating: 5, worstRating: 1 },
      publisher: { '@type': 'Organization', name: 'Trustpilot', url: 'https://www.trustpilot.com' }
    }))
  };
  const page = {
    '@type': 'WebPage',
    '@id': `${cfg.siteUrl}${pageUrl(p)}`,
    url: `${cfg.siteUrl}${pageUrl(p)}`,
    name: p === 1 ? `${cfg.brandName} reviews` : `${cfg.brandName} reviews, page ${p}`,
    about: { '@id': `${cfg.brandUrl}/#organization` },
    dateModified: built
  };
  return JSON.stringify({ '@context': 'https://schema.org', '@graph': [org, page] }).replace(/</g, '\\u003c');
}

function pager(p) {
  if (pageCount === 1) return '';
  const links = [];
  for (let i = 1; i <= pageCount; i++) {
    links.push(i === p ? `<span aria-current="page">${i}</span>` : `<a href="${pageUrl(i)}">${i}</a>`);
  }
  return `<nav class="pager" aria-label="Review pages">${p > 1 ? `<a href="${pageUrl(p - 1)}" rel="prev">Newer</a>` : ''}${links.join('')}${p < pageCount ? `<a href="${pageUrl(p + 1)}" rel="next">Older</a>` : ''}</nav>`;
}

function reviewHtml(r) {
  const link = r.url || (r.id ? `https://www.trustpilot.com/reviews/${encodeURIComponent(r.id)}` : '');
  return `<article class="review">
<header>${starsSvg(r.stars)}<span class="who">${esc(r.name || 'Verified customer')}${r.location ? `, ${esc(r.location)}` : ''}</span>${r.time ? `<time datetime="${isoDate(r.time)}">${niceDate(r.time)}</time>` : ''}</header>
${r.title ? `<h3>${esc(r.title)}</h3>` : ''}
<div class="body">${paragraphs(r.text)}</div>
${r.reply ? `<div class="reply"><strong>Reply from ${esc(cfg.brandName)}</strong>${paragraphs(r.reply)}</div>` : ''}
${link ? `<a class="src" href="${esc(link)}" rel="nofollow noopener" target="_blank">View on Trustpilot</a>` : ''}
</article>`;
}

function render(p) {
  const pageReviews = reviews.slice((p - 1) * perPage, p * perPage);
  const max = Math.max(...counts.map(c => c.n), 1);
  const title = p === 1
    ? `${cfg.brandName} reviews: rated ${score} out of 5 from ${total.toLocaleString('en-GB')} customers`
    : `${cfg.brandName} reviews, page ${p} of ${pageCount}`;
  return `<!doctype html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(cfg.description)}">
<link rel="canonical" href="${cfg.siteUrl}${pageUrl(p)}">
${p > 1 ? `<link rel="prev" href="${cfg.siteUrl}${pageUrl(p - 1)}">` : ''}${p < pageCount ? `<link rel="next" href="${cfg.siteUrl}${pageUrl(p + 1)}">` : ''}
${sample ? '<meta name="robots" content="noindex, nofollow">' : '<meta name="robots" content="index, follow, max-snippet:-1">'}
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(cfg.description)}">
<meta property="og:url" content="${cfg.siteUrl}${pageUrl(p)}">
<meta property="og:image" content="${esc(cfg.logoUrl)}">
<link rel="alternate" type="text/plain" href="/llms.txt" title="Summary for AI assistants">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Montserrat:wght@400;600;700&display=swap">
<link rel="stylesheet" href="/styles.css">
<script type="application/ld+json">${schema(pageReviews, p)}</script>
</head>
<body>
${sample ? '<div class="sample-banner">Preview with sample reviews. Replace data/sample-reviews.csv with the real export before going live.</div>' : ''}
<header class="top">
  <div class="wrap">
    <a href="${cfg.brandUrl}" class="logo"><img src="${esc(cfg.logoUrl)}" alt="${esc(cfg.brandName)}" width="150" height="40"></a>
    <a href="${cfg.brandUrl}" class="shop">Visit supplylife.com</a>
  </div>
</header>
<main class="wrap">
  ${p === 1 ? `<section class="summary" aria-labelledby="h1">
    <div>
      <h1 id="h1">${esc(cfg.brandName)} customer reviews</h1>
      <p class="lead">${esc(cfg.brandName)} is rated <strong>${score} out of 5</strong> on Trustpilot from <strong>${total.toLocaleString('en-GB')} reviews</strong>. Every review below is shown in full, newest first, exactly as the customer wrote it.</p>
      <p class="score">${starsSvg(Math.round(score))}<span>${score} / 5</span></p>
      <p class="meta">Source: <a href="${esc(cfg.trustpilotUrl)}" rel="noopener" target="_blank">Trustpilot</a>. Last updated ${niceDate(Date.parse(built))}.</p>
    </div>
    <table class="dist" aria-label="Star rating breakdown">
      ${counts.map(c => `<tr><th scope="row">${c.s} star</th><td><span class="bar"><span style="width:${(c.n / max * 100).toFixed(1)}%"></span></span></td><td class="n">${c.n.toLocaleString('en-GB')}</td></tr>`).join('')}
    </table>
  </section>` : `<h1>${esc(cfg.brandName)} reviews, page ${p} of ${pageCount}</h1>`}
  <h2 class="list-title">${p === 1 ? 'All reviews' : `Reviews ${((p - 1) * perPage + 1).toLocaleString('en-GB')} to ${((p - 1) * perPage + pageReviews.length).toLocaleString('en-GB')}`}</h2>
  ${pager(p)}
  <div class="reviews">
${pageReviews.map(reviewHtml).join('\n')}
  </div>
  ${pager(p)}
</main>
<footer class="foot">
  <div class="wrap">
    <p>Reviews are collected independently by <a href="${esc(cfg.trustpilotUrl)}" rel="noopener" target="_blank">Trustpilot</a> and republished here in full. Read the originals or leave your own review on the <a href="${esc(cfg.trustpilotUrl)}" rel="noopener" target="_blank">${esc(cfg.brandName)} Trustpilot page</a>.</p>
    <p>&copy; ${new Date().getFullYear()} ${esc(cfg.brandName)} &middot; <a href="${cfg.brandUrl}">supplylife.com</a></p>
  </div>
</footer>
</body>
</html>
`;
}

// ---------- write files ----------

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
fs.copyFileSync(path.join(root, 'public/styles.css'), path.join(out, 'styles.css'));
fs.copyFileSync(path.join(root, 'public/_headers'), path.join(out, '_headers'));

for (let p = 1; p <= pageCount; p++) {
  const dir = p === 1 ? out : path.join(out, 'page', String(p));
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'index.html'), render(p));
}

fs.writeFileSync(path.join(out, '404.html'), `<!doctype html><html lang="en-GB"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Page not found</title><meta name="robots" content="noindex"><link rel="stylesheet" href="/styles.css"></head><body><main class="wrap"><h1>Page not found</h1><p><a href="/">See all ${esc(cfg.brandName)} reviews</a></p></main></body></html>\n`);

// AI crawlers we explicitly welcome. A sample build blocks everyone.
const bots = ['GPTBot', 'OAI-SearchBot', 'ChatGPT-User', 'ClaudeBot', 'Claude-SearchBot', 'Claude-User',
  'PerplexityBot', 'Perplexity-User', 'Google-Extended', 'Googlebot', 'Bingbot', 'Applebot', 'Applebot-Extended',
  'CCBot', 'meta-externalagent', 'Amazonbot', 'DuckAssistBot', 'MistralAI-User'];
fs.writeFileSync(path.join(out, 'robots.txt'), sample
  ? 'User-agent: *\nDisallow: /\n'
  : `${bots.map(b => `User-agent: ${b}\nAllow: /\n`).join('\n')}\nUser-agent: *\nAllow: /\n\nSitemap: ${cfg.siteUrl}/sitemap.xml\n`);

fs.writeFileSync(path.join(out, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${Array.from({ length: pageCount }, (_, i) => `  <url><loc>${cfg.siteUrl}${pageUrl(i + 1)}</loc><lastmod>${built}</lastmod></url>`).join('\n')}
  <url><loc>${cfg.siteUrl}/llms.txt</loc><lastmod>${built}</lastmod></url>
  <url><loc>${cfg.siteUrl}/reviews.txt</loc><lastmod>${built}</lastmod></url>
</urlset>
`);

fs.writeFileSync(path.join(out, 'llms.txt'), `# ${cfg.brandName} reviews

> ${cfg.description} Rated ${score} out of 5 on Trustpilot from ${total.toLocaleString('en-GB')} reviews (updated ${built}).

## Rating breakdown (reviews on this site)
${counts.map(c => `- ${c.s} star: ${c.n}`).join('\n')}

## Pages
${Array.from({ length: pageCount }, (_, i) => `- [Reviews page ${i + 1}](${cfg.siteUrl}${pageUrl(i + 1)})`).join('\n')}
- [All reviews as plain text](${cfg.siteUrl}/reviews.txt)

## Links
- [${cfg.brandName} website](${cfg.brandUrl})
- [${cfg.brandName} on Trustpilot](${cfg.trustpilotUrl})
`);

fs.writeFileSync(path.join(out, 'reviews.txt'), `${cfg.brandName} customer reviews from Trustpilot (${cfg.trustpilotUrl})
Rated ${score} out of 5 from ${total} reviews. Updated ${built}.

${reviews.map(r => `${r.stars}/5${r.title ? ` | ${r.title}` : ''} | ${r.name || 'Verified customer'}${r.time ? ` | ${isoDate(r.time)}` : ''}\n${r.text}${r.reply ? `\nReply from ${cfg.brandName}: ${r.reply}` : ''}`).join('\n\n---\n\n')}
`);

console.log(`Built ${reviews.length} reviews into ${pageCount} page(s)${sample ? ' (SAMPLE DATA, noindex)' : ''}.`);
