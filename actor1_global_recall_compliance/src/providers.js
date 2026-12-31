const USER_AGENT = 'Mozilla/5.0 (compatible; GlobalRecallMonitor/0.1; +https://apify.com)';

const HIGH_RISK_RE = /\b(class\s*i\b|death|fatal|fire|explosion|burn|choking|electrocution|strangulation|listeria|salmonella|e\.?\s*coli|botulism|lead\s+poison|undeclared\s+allergen|peanut|cyanide)\b/i;

function fmtDateYmd(date) {
  return date.toISOString().slice(0, 10);
}

function fmtFdaDate(date) {
  return fmtDateYmd(date).replace(/-/g, '');
}

function parseFdaDate(s) {
  const m = /^(\d{4})(\d{2})(\d{2})$/.exec(String(s || '').trim());
  return m ? `${m[1]}-${m[2]}-${m[3]}` : '';
}

function inferSeverity(classification, text) {
  const cls = String(classification || '').toLowerCase();
  if (/^class\s*i$/i.test(cls.trim()) || cls.includes('class i ') || cls === 'aa' || cls === 'prin') {
    return 'High';
  }
  if (HIGH_RISK_RE.test(String(text || ''))) return 'High';
  if (cls.includes('class ii')) return 'Medium';
  if (cls.includes('class iii')) return 'Low';
  return 'Medium';
}

async function fetchJson(url, timeoutMs = 15000, retries = 2) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
        signal: ctrl.signal,
      });
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
      return await res.json();
    } catch (err) {
      lastErr = err;
      if (attempt < retries) await new Promise((r) => setTimeout(r, 600 * (attempt + 1)));
    } finally {
      clearTimeout(t);
    }
  }
  throw lastErr;
}

export async function fetchOpenFda(kind, { daysBack = 30, maxItems = 50 }) {
  const end = new Date();
  const start = new Date(end.getTime() - daysBack * 86400 * 1000);
  const limit = Math.min(500, Math.max(1, maxItems));
  const search = `report_date:[${fmtFdaDate(start)}+TO+${fmtFdaDate(end)}]`;
  const url = `https://api.fda.gov/${kind}/enforcement.json?search=${search}&sort=report_date:desc&limit=${limit}`;

  const data = await fetchJson(url);
  const rows = Array.isArray(data?.results) ? data.results : [];
  const catLabel = kind === 'food' ? 'Food' : kind === 'drug' ? 'Drug' : 'Medical Device';

  return rows.map((r) => {
    const recallNum = String(r.recall_number || r.event_id || '').trim();
    const pubDate = parseFdaDate(r.report_date) || parseFdaDate(r.recall_initiation_date);
    const hazard = String(r.reason_for_recall || '').trim();
    const prod = String(r.product_description || '').trim();
    const firm = String(r.recalling_firm || '').trim();
    return {
      id: `us-fda-${kind}:${recallNum || r.event_id}`,
      source: `fda_${kind}`,
      agency: 'US FDA',
      jurisdiction: 'US',
      category: catLabel,
      recallNumber: recallNum,
      publishedDate: pubDate,
      status: String(r.status || '').trim(),
      classification: String(r.classification || '').trim(),
      severity: inferSeverity(r.classification, `${hazard} ${prod}`),
      title: `${firm ? `${firm} — ` : ''}${prod.slice(0, 140)}`,
      company: firm,
      productDescription: prod,
      hazardReason: hazard,
      distribution: String(r.distribution_pattern || '').trim(),
      country: String(r.country || 'United States').trim(),
      state: String(r.state || '').trim(),
      manufacturerCountries: r.country ? [String(r.country).trim()] : [],
      upcs: [],
      unitsAffected: String(r.product_quantity || '').trim(),
      url: `https://www.accessdata.fda.gov/scripts/ires/?Event=${encodeURIComponent(r.event_id || '')}`,
      rawSourceId: String(r.event_id || recallNum),
    };
  });
}

export async function fetchUsCpsc({ daysBack = 30, maxItems = 50 }) {
  const end = new Date();
  const start = new Date(end.getTime() - daysBack * 86400 * 1000);
  const url = `https://www.saferproducts.gov/RestWebServices/Recall?format=json&RecallDateStart=${fmtDateYmd(start)}`;
  const data = await fetchJson(url, 20000);
  const rows = Array.isArray(data) ? data.slice(0, maxItems) : [];

  return rows.map((r) => {
    const companies = [
      ...(r.Manufacturers || []).map((x) => x.Name),
      ...(r.Importers || []).map((x) => x.Name),
      ...(r.Distributors || []).map((x) => x.Name),
    ].filter(Boolean);
    const hazards = (r.Hazards || []).map((h) => h.Name).filter(Boolean).join('; ');
    const prods = (r.Products || []).map((p) => p.Name || p.Description).filter(Boolean);
    const units = (r.Products || []).map((p) => p.NumberOfUnits).filter(Boolean).join('; ');
    const retailers = (r.Retailers || []).map((x) => x.Name).filter(Boolean).join('; ');
    const mfgCountries = (r.ManufacturerCountries || []).map((x) => x.Country).filter(Boolean);
    const upcs = (r.ProductUPCs || []).map((x) => x.UPC).filter(Boolean);
    const pubDate = String(r.RecallDate || '').slice(0, 10);

    return {
      id: `us-cpsc:${r.RecallID || r.RecallNumber}`,
      source: 'cpsc',
      agency: 'US CPSC',
      jurisdiction: 'US',
      category: 'Consumer Product',
      recallNumber: String(r.RecallNumber || r.RecallID || ''),
      publishedDate: pubDate,
      status: 'Active',
      classification: 'Consumer Safety Recall',
      severity: inferSeverity('', `${r.Title || ''} ${hazards}`),
      title: String(r.Title || prods[0] || '').trim(),
      company: companies.join('; ') || retailers.slice(0, 120),
      productDescription: String(r.Description || prods.join('; ') || '').trim(),
      hazardReason: hazards,
      distribution: retailers.slice(0, 300),
      country: 'United States',
      state: '',
      manufacturerCountries: [...new Set(mfgCountries)],
      upcs: [...new Set(upcs)],
      unitsAffected: units,
      url: String(r.URL || '').trim(),
      rawSourceId: String(r.RecallID || ''),
    };
  });
}

export async function fetchUkFsa({ daysBack = 30, maxItems = 50 }) {
  const end = new Date();
  const start = new Date(end.getTime() - daysBack * 86400 * 1000);
  const sinceIso = start.toISOString();
  const limit = Math.min(500, Math.max(1, maxItems));
  const url = `https://data.food.gov.uk/food-alerts/id?since=${encodeURIComponent(sinceIso)}&_limit=${limit}`;

  const data = await fetchJson(url, 15000);
  const items = Array.isArray(data?.items) ? data.items : [];

  return items.map((r) => {
    const notation = String(r.notation || '').trim();
    const types = (Array.isArray(r.type) ? r.type : [r.type]).map((t) => String(t || '').split('/').pop()).filter(Boolean);
    const alertType = types.find((t) => t !== 'Alert') || 'FoodAlert';
    const problems = (r.problem || []).map((p) => p.riskStatement || p.allergen?.label).filter(Boolean).join('; ');
    const prods = (r.productDetails || []).map((p) => p.productName).filter(Boolean).join('; ');
    const biz = String(r.reportingBusiness?.commonName || '').trim();
    const pubDate = String(r.created || r.modified || '').slice(0, 10);

    return {
      id: `uk-fsa:${notation || r['@id']}`,
      source: 'uk_fsa',
      agency: 'UK FSA',
      jurisdiction: 'UK',
      category: 'Food',
      recallNumber: notation,
      publishedDate: pubDate,
      status: String(r.status?.label || 'Published'),
      classification: alertType,
      severity: inferSeverity(alertType, `${r.title || ''} ${problems}`),
      title: String(r.title || r.shortTitle || '').trim(),
      company: biz,
      productDescription: prods || String(r.shortTitle || '').trim(),
      hazardReason: problems || String(r.title || '').trim(),
      distribution: 'United Kingdom',
      country: 'United Kingdom',
      state: '',
      manufacturerCountries: [],
      upcs: [],
      unitsAffected: '',
      url: String(r.alertURL || r['@id'] || '').trim(),
      rawSourceId: notation,
    };
  });
}

export function applyComplianceFilters(records, { keywords = [], supplierWatchlist = [], onlyWatchlistMatches = false, minSeverity = 'all' } = {}) {
  const kwLower = keywords.map((k) => String(k || '').trim().toLowerCase()).filter(Boolean);
  const watchLower = supplierWatchlist.map((s) => String(s || '').trim().toLowerCase()).filter(Boolean);

  const out = [];
  for (const rec of records) {
    const hay = `${rec.title} ${rec.company} ${rec.productDescription} ${rec.hazardReason} ${rec.distribution} ${rec.category}`.toLowerCase();

    if (minSeverity === 'high' && rec.severity !== 'High') continue;
    if (kwLower.length > 0 && !kwLower.some((k) => hay.includes(k))) continue;

    const matchedSuppliers = watchLower.filter((s) => hay.includes(s));
    const watchlistMatched = matchedSuppliers.length > 0;
    if (onlyWatchlistMatches && watchLower.length > 0 && !watchlistMatched) continue;

    out.push({
      ...rec,
      watchlistMatched,
      matchedSuppliers,
    });
  }
  return out;
}
