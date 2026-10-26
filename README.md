# supplylifereviews.com

A plain HTML site that lists every Supply Life Trustpilot review, so AI crawlers (ChatGPT, Claude, Perplexity, Google) can read them. No JavaScript, no framework, no dependencies. Needs Node 18 or newer.

## What it builds

`node build.mjs` writes everything to `dist/`:

- `index.html`, `page/2/`, `page/3/` ... with 500 reviews per page, newest first
- Organization + AggregateRating + Review schema (JSON-LD) on every page
- `robots.txt` that allows GPTBot, ClaudeBot, PerplexityBot, Google-Extended and the other main AI crawlers
- `sitemap.xml`, `llms.txt` (summary for AI assistants) and `reviews.txt` (every review as plain text)

## Adding the real reviews

Use one of these:

1. **Trustpilot export:** run `node import-csv.mjs path/to/export.csv`. It reads the UTF-16, tab separated file Trustpilot gives you and writes `data/reviews.json` with only public fields (no emails or ids). Commit that JSON, never the raw export.
2. **Trustpilot API:** `TRUSTPILOT_API_KEY=xxxx node fetch-trustpilot.mjs` saves `data/reviews.json` and updates the score and total in `site.config.json`.

With neither file present the build uses `data/sample-reviews.csv`, shows a yellow "sample" banner and blocks all crawlers, so the placeholder can never be indexed.

Headline numbers (4.8, 2,700) live in `site.config.json`.

## Deploying to Cloudflare

1. Add supplylifereviews.com to Cloudflare (or buy it there) and point its nameservers at Cloudflare.
2. Workers & Pages > Create > Import a repository, pick this repo. Build command `node build.mjs`, deploy command `npx wrangler deploy`.
3. Add supplylifereviews.com as a custom domain on the Worker.
4. **Important:** in the domain's Security > Bots / AI Crawl Control settings, turn off "Block AI bots" and any AI crawler blocking in managed robots.txt. Cloudflare often switches these on for new domains, which would defeat the point of the site.
5. Submit `https://supplylifereviews.com/sitemap.xml` in Google Search Console and Bing Webmaster Tools.

## Keeping it updated

Once a Trustpilot API key exists, a weekly scheduled job (GitHub Action or Cloudflare cron) runs `fetch-trustpilot.mjs`, commits `data/reviews.json`, and Cloudflare redeploys automatically.
