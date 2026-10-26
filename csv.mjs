// Reads review exports (Trustpilot CSV/TSV, UTF-8 or UTF-16) into plain review objects.
import fs from 'node:fs';

// Trustpilot exports are UTF-16 and tab separated; hand-made files are usually UTF-8 commas.
export function readExport(file) {
  const buf = fs.readFileSync(file);
  let text;
  if (buf[0] === 0xff && buf[1] === 0xfe) text = buf.toString('utf16le');
  else if (buf[0] === 0xfe && buf[1] === 0xff) text = Buffer.from(buf).swap16().toString('utf16le');
  else text = buf.toString('utf8');
  text = text.replace(/^\uFEFF/, '');
  const firstLine = text.slice(0, text.indexOf('\n'));
  const delim = (firstLine.match(/\t/g) || []).length > (firstLine.match(/,/g) || []).length ? '\t' : ',';
  return parseCsv(text, delim);
}

function parseCsv(text, delim = ',') {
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
    else if (c === delim) { row.push(field); field = ''; }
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

export function fromCsv(file) {
  const [headers, ...rows] = readExport(file);
  const h = headers.map(x => x.trim());
  const col = {
    id: pickColumn(h, [/^review id$/i, /^id$/i]),
    date: pickColumn(h, [/review created/i, /^date/i, /created/i], /reply/i),
    name: pickColumn(h, [/^review username$/i, /consumer.*name/i, /reviewer/i, /user ?name/i, /^name$/i, /^author$/i]),
    title: pickColumn(h, [/review title/i, /^title$/i, /headline/i]),
    text: pickColumn(h, [/review content/i, /review text/i, /^content$/i, /^text$/i, /body/i]),
    stars: pickColumn(h, [/stars/i, /rating/i]),
    location: pickColumn(h, [/consumer.*country/i, /country/i]),
    url: pickColumn(h, [/review url/i, /^url$/i, /link/i]),
    reply: pickColumn(h, [/^company response$/i, /(company|business) reply$/i, /reply (content|text)/i, /^reply$/i])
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
