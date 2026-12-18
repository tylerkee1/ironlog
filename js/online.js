/**
 * Online food search via Open Food Facts (free, open database, no account or key).
 * Only the search words are sent — no user data.
 */
const SEARCH = 'https://search.openfoodfacts.org/search';
const LEGACY = 'https://world.openfoodfacts.org/cgi/search.pl';
const FIELDS = 'code,product_name,brands,serving_size,serving_quantity,nutriments,completeness,unique_scans_n';
const cache = new Map();

const num = (v) => (v == null || v === '' || isNaN(+v) ? null : +v);
const r1 = (x) => Math.round(x * 10) / 10;
const title = (s) => s.replace(/\b([a-z])/g, (m) => m.toUpperCase());

function brandOf(p) {
  let b = Array.isArray(p.brands) ? p.brands[0] : (p.brands || '').split(',')[0];
  b = (b || '').replace(/^[a-z]{2}:/, '').replace(/-/g, ' ').trim();
  return b && b === b.toLowerCase() ? title(b) : b;
}

/** Turn an Open Food Facts product into an IronLog food (per serving when known, else per 100 g). */
export function normalize(p) {
  const n = p.nutriments || {};
  let name = String(p.product_name || '').replace(/\s+/g, ' ').trim();
  if (!name || !p.code) return null;
  name = name.split(/\s*,\s*/).filter((x, i, a) => x && x.toLowerCase() !== (a[i - 1] || '').toLowerCase()).join(', ');
  // Tidy shouty or all-lowercase names: "OIKOS TRIPLE ZERO" / "dannon, oikos, triple zero" → "Oikos Triple Zero"
  name = name.replace(/\b[A-Z]{4,}\b/g, (w) => w[0] + w.slice(1).toLowerCase());
  const words = name.split(' ');
  if (words.filter((w) => /^[a-z]/.test(w)).length * 2 > words.length) name = title(name);
  const brand = brandOf(p);
  if (brand && !name.toLowerCase().includes(brand.toLowerCase())) name = `${brand} ${name}`;
  if (name.length > 70) name = `${name.slice(0, 68).trim()}…`;

  const kcal100 = num(n['energy-kcal_100g']) ?? (num(n.energy_100g) != null ? n.energy_100g / 4.184 : null);
  let qty = num(p.serving_quantity);
  if (qty != null && qty < 5) qty = null; // '1 g' servings are almost always data-entry mistakes
  const per = (k) => num(n[`${k}_serving`]);
  let cal, pr, c, f, serving;
  if (per('energy-kcal') != null) {
    cal = per('energy-kcal'); pr = per('proteins'); c = per('carbohydrates'); f = per('fat');
    serving = p.serving_size || (qty ? `${qty} g` : '1 serving');
  } else if (kcal100 != null && qty > 0 && qty < 2000) {
    const k = qty / 100;
    cal = kcal100 * k; pr = num(n.proteins_100g) * k; c = num(n.carbohydrates_100g) * k; f = num(n.fat_100g) * k;
    serving = p.serving_size || `${qty} g`;
  } else if (kcal100 != null) {
    cal = kcal100; pr = num(n.proteins_100g); c = num(n.carbohydrates_100g); f = num(n.fat_100g);
    serving = '100 g';
  } else return null;
  if (!(cal >= 0) || cal > 5000) return null;
  if (kcal100 != null && kcal100 > 900) return null; // impossible (> pure fat)
  serving = String(serving).replace(/\s+/g, ' ').trim().toLowerCase().replace(/^(\d+(?:\.\d+)?)\s*g$/, '$1 g');
  const fd = {
    id: `off-${p.code}`, code: String(p.code), source: 'off', name, serving,
    cal: Math.round(cal), p: r1(pr || 0), c: r1(c || 0), f: r1(f || 0),
  };
  // Crowd-sourced data: score entries so the most complete, most-scanned version of a product wins.
  const est = fd.p * 4 + fd.c * 4 + fd.f * 9;
  const off = Math.abs(est - fd.cal) > Math.max(40, fd.cal * 0.3);
  const missing = [pr, c, f].filter((x) => x == null).length;
  fd.q = (num(p.completeness) || 0) + Math.log10(1 + (num(p.unique_scans_n) || 0)) * 0.6 - (off ? 1 : 0) - missing * 0.25 - (serving === '100 g' ? 0.15 : 0);
  return fd;
}

async function getJSON(url, signal) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 9000);
  signal?.addEventListener('abort', () => ctl.abort());
  try {
    const r = await fetch(url, { signal: ctl.signal });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return await r.json();
  } finally { clearTimeout(t); }
}

async function fetchProducts(key, signal) {
  try {
    const d = await getJSON(`${SEARCH}?q=${encodeURIComponent(key)}&page_size=40&langs=en&fields=${FIELDS}`, signal);
    return d.hits || [];
  } catch (e) {
    if (signal?.aborted) throw e;
    const d = await getJSON(`${LEGACY}?search_terms=${encodeURIComponent(key)}&json=1&page_size=30&fields=${FIELDS}`, signal);
    return d.products || [];
  }
}

/** Search Open Food Facts. Resolves to a de-duplicated, best-first list of foods. */
export async function searchOnline(q, signal) {
  const key = q.trim().toLowerCase().replace(/\s+/g, ' ');
  if (cache.has(key)) return cache.get(key);
  const words = key.split(' ').filter(Boolean);
  let products = await fetchProducts(key, signal);
  // Product names often leave out words like "plain" or "nonfat": widen a too-narrow search.
  if (products.length < 8 && words.length >= 3) {
    const more = await fetchProducts(words.slice(0, -1).join(' '), signal).catch(() => []);
    products = [...products, ...more];
  }
  // Many people upload the same product: keep the best-scored copy of each name.
  const best = new Map();
  products.forEach((p, i) => {
    const fd = normalize(p); if (!fd) return;
    const k = fd.name.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const cur = best.get(k);
    if (!cur || fd.q > cur.q) best.set(k, { ...fd, rank: Math.min(i, cur?.rank ?? i) });
  });
  const name = (fd) => fd.name.toLowerCase();
  const hits = (fd) => words.filter((w) => name(fd).includes(w)).length;
  const out = [...best.values()]
    .sort((a, b) => (hits(b) - hits(a)) || (b.q - a.q) * 4 + (a.rank - b.rank) * 0.05)
    .slice(0, 30)
    .map(({ q: _q, rank: _r, ...fd }) => fd);
  cache.set(key, out);
  return out;
}

/** Look a product up by its barcode. Resolves to a food, { missing: true } when unknown or without nutrition. */
export async function lookupBarcode(variants, signal) {
  const pick = (list) => {
    const found = list.filter((p) => variants.includes(String(p.code)));
    for (const p of found) {
      if (!p.product_name) p.product_name = brandOf(p) || 'Scanned food';
      const fd = normalize(p); if (fd) { const { q: _q, ...out } = fd; return out; }
    }
    return found.length ? { missing: true, name: found[0].product_name } : null;
  };
  try {
    const d = await getJSON(`${SEARCH}?q=${encodeURIComponent(variants.map((v) => `code:${v}`).join(' OR '))}&page_size=5&fields=${FIELDS}`, signal);
    const r = pick(d.hits || []); if (r && !r.missing) return r;
  } catch (e) { if (signal?.aborted) throw e; }
  // Fallback: the main product API (has the newest additions).
  for (const v of variants) {
    try {
      const d = await getJSON(`https://world.openfoodfacts.org/api/v2/product/${v}.json?fields=${FIELDS}`, signal);
      if (d.product) { const r = pick([{ ...d.product, code: d.product.code || v }]); if (r) return r; }
    } catch (e) { if (signal?.aborted) throw e; }
  }
  return { missing: true };
}
