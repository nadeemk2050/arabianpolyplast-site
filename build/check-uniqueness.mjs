// ============================================================================
// Material-page uniqueness check
// ============================================================================
//   node build/check-uniqueness.mjs [limit]
//
// Google treats a set of material pages that repeat the same sentences as one
// thin template ("Crawled - currently not indexed"). This check compares every
// pair of /products/* pages by the text of the page body only - nav, footer,
// the "Other materials" band and the shared CTA are excluded, because those
// are meant to repeat.
//
// Similarity = Jaccard overlap of 6-word shingles. Anything at or above the
// limit (default 0.40) fails the build.
// ============================================================================
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SHINGLE = 6;
const DEFAULT_LIMIT = 0.4;

/** Visible text of the product body, minus the repeating page chrome. */
export function bodyText(html) {
  const start = html.indexOf('<section class="page-head">');
  let body = start >= 0 ? html.slice(start) : html;
  const end = body.indexOf('<section class="section section-alt">');
  if (end > 0) body = body.slice(0, end);
  return body
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&[a-z#0-9]+;/gi, ' ')
    .replace(/[^a-z0-9\u0600-\u06FF]+/gi, ' ')
    .toLowerCase()
    .trim();
}

export function shingles(text) {
  const w = text.split(' ').filter(Boolean);
  const set = new Set();
  for (let i = 0; i + SHINGLE <= w.length; i++) set.add(w.slice(i, i + SHINGLE).join(' '));
  return set;
}

function jaccard(a, b) {
  let inter = 0;
  for (const s of a) if (b.has(s)) inter++;
  const union = a.size + b.size - inter;
  return union === 0 ? 1 : inter / union;
}

/**
 * @returns {{ pages: object[], pairs: object[], failures: object[], limit: number }}
 */
export function checkUniqueness(distDir, limit = DEFAULT_LIMIT) {
  const dir = path.join(distDir, 'products');
  const files = fs.existsSync(dir)
    ? fs.readdirSync(dir).filter((f) => f.endsWith('.html') && f !== 'index.html').sort()
    : [];

  const pages = files.map((f) => {
    const text = bodyText(fs.readFileSync(path.join(dir, f), 'utf8'));
    return { name: f.replace(/\.html$/, ''), words: text ? text.split(' ').length : 0, sh: shingles(text) };
  });

  const pairs = [];
  for (let i = 0; i < pages.length; i++) {
    for (let j = i + 1; j < pages.length; j++) {
      pairs.push({
        a: pages[i].name,
        b: pages[j].name,
        score: jaccard(pages[i].sh, pages[j].sh),
        wordsA: pages[i].words,
        wordsB: pages[j].words
      });
    }
  }
  pairs.sort((x, y) => y.score - x.score);

  return { pages, pairs, failures: pairs.filter((p) => p.score >= limit), limit };
}

if (process.argv[1] && process.argv[1].endsWith('check-uniqueness.mjs')) {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const dist = path.join(here, '..', 'dist');
  const limit = Number(process.argv[2] || DEFAULT_LIMIT);
  const { pages, pairs, failures } = checkUniqueness(dist, limit);

  console.log('\n--- Material page uniqueness (' + pages.length + ' pages, limit ' + Math.round(limit * 100) + '%) ---');
  if (!pages.length) {
    console.warn('No product pages found - run the build first.');
    process.exit(1);
  }
  for (const p of pages) console.log('  ' + String(p.words).padStart(5) + ' words  ' + p.name);
  console.log('\n  most similar pairs:');
  for (const p of pairs.slice(0, 8)) {
    console.log('  ' + (p.score * 100).toFixed(1).padStart(5) + '%  ' + p.a + ' vs ' + p.b);
  }
  if (failures.length) {
    console.error('\nFAIL: ' + failures.length + ' pair(s) at or above ' + Math.round(limit * 100) + '% - rewrite the shared text.');
    process.exit(1);
  }
  console.log('\nOK: every material page is distinct.');
}
