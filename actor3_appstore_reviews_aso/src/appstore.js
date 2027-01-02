const USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15';

const PAIN_RULES = [
  ['pricing_subscription', /\b(expensive|overpriced|subscription|paywall|price|pricing|too much money|greedy|charge|charged|billing|free trial|cancel subscription|monthly fee|yearly fee)\b/i],
  ['crash_bug', /\b(crash|crashes|crashing|bug|bugs|buggy|freeze|freezes|freezing|broken|glitch|glitches|stuck|error|won't open|wont open|doesn't work|doesnt work|blank screen)\b/i],
  ['login_account', /\b(login|log in|sign in|signin|password|account|locked out|verification code|2fa|cant log|can't log|logged out)\b/i],
  ['ads_spam', /\b(ads|adverts|advertising|too many ads|pop-?up|popups|spam|unusable because of ads)\b/i],
  ['sync_data_loss', /\b(sync|syncing|lost my|deleted my|data loss|disappeared|missing notes|missing files|backup|offline mode|offline)\b/i],
  ['performance_battery', /\b(slow|lag|laggy|lags|sluggish|battery drain|drains battery|overheating|loading forever|takes forever)\b/i],
  ['missing_feature', /\b(wish it had|please add|missing feature|doesn't support|doesnt support|no option to|needs dark mode|export to|feature request|would be great if)\b/i],
  ['ui_ux', /\b(confusing|cluttered|ugly|terrible ui|bad interface|hard to use|unintuitive|new update ruined|worst update|redesign)\b/i],
  ['support_refund', /\b(customer support|customer service|no response|refund|scam|ripoff|rip off|nobody replies|support never)\b/i],
];

const CHURN_RE = /\b(uninstall|uninstalled|uninstalling|delete|deleted|deleting|cancel|canceled|cancelled|canceling|switching to|switched to|moving to|moved to|refund|done with this app|giving up|alternative)\b/i;

export function parseAppId(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (/^\d{5,15}$/.test(s)) return s;
  const m = /\/id(\d{5,15})\b/i.exec(s) || /\bid=(\d{5,15})\b/i.exec(s);
  return m ? m[1] : '';
}

export function classifyReview(rating, title, content) {
  const num = Number(rating) || 0;
  const sentiment = num <= 2 ? 'negative' : num === 3 ? 'neutral' : 'positive';
  const hay = `${title || ''}\n${content || ''}`;
  const painPointTags = [];
  for (const [tag, re] of PAIN_RULES) {
    if (re.test(hay)) painPointTags.push(tag);
  }
  const isChurnSignal = num <= 2 && CHURN_RE.test(hay);
  return { sentiment, painPointTags, isChurnSignal };
}

async function fetchText(url, accept = 'application/json,text/plain,*/*', timeoutMs = 15000, retries = 2) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        headers: {
          'User-Agent': USER_AGENT,
          Accept: accept,
          'Accept-Language': 'en-US,en;q=0.9',
        },
        redirect: 'follow',
        signal: ctrl.signal,
      });
      if (res.status === 404 || res.status === 403) return { ok: false, status: res.status, text: '' };
      if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
      return { ok: true, status: res.status, text: await res.text() };
    } catch (err) {
      lastErr = err;
      if (attempt < retries) await new Promise((r) => setTimeout(r, 600 * (attempt + 1)));
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastErr;
}

async function fetchJson(url, timeoutMs = 15000, retries = 2) {
  const res = await fetchText(url, 'application/json,text/plain,*/*', timeoutMs, retries);
  if (!res.ok || !res.text) return null;
  try {
    return JSON.parse(res.text);
  } catch {
    return null;
  }
}

function decodeXmlEntities(str) {
  return String(str || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .trim();
}

function parseAtomXmlReviews(xmlText) {
  const entries = [];
  const entryRe = /<entry>([\s\S]*?)<\/entry>/gi;
  let m;
  while ((m = entryRe.exec(xmlText)) !== null) {
    const block = m[1];
    const tag = (name) => {
      const r = new RegExp(`<${name}[^>]*>([\\s\\S]*?)<\\/${name}>`, 'i').exec(block);
      return r ? decodeXmlEntities(r[1]) : '';
    };
    const ratingRaw = tag('im:rating');
    if (!ratingRaw) continue;
    const authorBlock = /<author>([\s\S]*?)<\/author>/i.exec(block)?.[1] || '';
    const authorName = /<name[^>]*>([\s\S]*?)<\/name>/i.exec(authorBlock)?.[1] || '';
    const textContent = /<content[^>]*type="text"[^>]*>([\s\S]*?)<\/content>/i.exec(block)?.[1] || tag('content');
    const linkHref = /<link[^>]*href="([^"]+)"/i.exec(block)?.[1] || '';
    entries.push({
      reviewId: tag('id'),
      rating: Number(ratingRaw),
      title: tag('title'),
      content: decodeXmlEntities(textContent),
      author: decodeXmlEntities(authorName),
      appVersion: tag('im:version'),
      publishedAt: tag('updated'),
      voteCount: Math.round(Number(tag('im:voteCount') || 0)) || 0,
      voteSum: Math.round(Number(tag('im:voteSum') || 0)) || 0,
      linkHref,
    });
  }
  return entries;
}

export async function fetchWebFallbackReviews(appId, country = 'us') {
  const url = `https://apps.apple.com/${encodeURIComponent(country)}/app/id${encodeURIComponent(appId)}?see-all=reviews`;
  const res = await fetchText(url, 'text/html,application/xhtml+xml,*/*', 15000, 1);
  if (!res.ok || !res.text) return [];
  const m = /<script[^>]*id="serialized-server-data"[^>]*>([\s\S]*?)<\/script>/i.exec(res.text);
  if (!m) return [];
  let data;
  try {
    data = JSON.parse(m[1]);
  } catch {
    return [];
  }
  const found = [];
  const seen = new Set();
  function walk(node) {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const x of node) walk(x);
      return;
    }
    if (node.$kind === 'Review' && typeof node.contents === 'string' && typeof node.rating === 'number') {
      const id = String(node.id || '').trim();
      if (id && !seen.has(id)) {
        seen.add(id);
        found.push({
          reviewId: id,
          rating: Number(node.rating),
          title: String(node.title || '').trim(),
          content: String(node.contents || '').trim(),
          author: String(node.reviewerName || '').trim(),
          appVersion: '',
          publishedAt: String(node.date || '').trim(),
          voteCount: 0,
          voteSum: 0,
          linkHref: url,
        });
      }
    }
    for (const v of Object.values(node)) walk(v);
  }
  walk(data);
  return found;
}

export async function lookupAppMetadata(appId, country = 'us') {
  const url = `https://itunes.apple.com/lookup?id=${encodeURIComponent(appId)}&country=${encodeURIComponent(country)}`;
  const data = await fetchJson(url);
  const app = Array.isArray(data?.results) ? data.results[0] : null;
  if (!app) {
    return {
      appId: String(appId),
      appName: `App #${appId}`,
      developer: '',
      bundleId: '',
      averageRating: null,
      ratingCount: 0,
      price: 0,
      currency: 'USD',
      primaryGenre: '',
      currentVersion: '',
      url: `https://apps.apple.com/${country}/app/id${appId}`,
    };
  }
  return {
    appId: String(app.trackId || appId),
    appName: String(app.trackName || `App #${appId}`),
    developer: String(app.artistName || app.sellerName || ''),
    bundleId: String(app.bundleId || ''),
    averageRating: typeof app.averageUserRating === 'number' ? Math.round(app.averageUserRating * 100) / 100 : null,
    ratingCount: Number(app.userRatingCount || 0),
    price: Number(app.price || 0),
    currency: String(app.currency || 'USD'),
    primaryGenre: String(app.primaryGenreName || ''),
    currentVersion: String(app.version || ''),
    url: String(app.trackViewUrl || `https://apps.apple.com/${country}/app/id${appId}`),
  };
}

export async function fetchAppStoreReviews({
  appId,
  country = 'us',
  sortBy = 'mostrecent',
  maxPages = 2,
  minRating = 1,
  maxRating = 5,
  metadata = null,
}) {
  const meta = metadata || (await lookupAppMetadata(appId, country));
  const safeSort = sortBy === 'mosthelpful' ? 'mosthelpful' : 'mostrecent';
  const camelSort = sortBy === 'mosthelpful' ? 'mostHelpful' : 'mostRecent';
  const pages = Math.min(10, Math.max(1, Number(maxPages) || 1));
  const rows = [];
  const seenIds = new Set();
  const cCode = encodeURIComponent(country);
  const aId = encodeURIComponent(appId);

  const appendNormalized = (item) => {
    const reviewId = String(item.reviewId || '').trim();
    if (!reviewId || seenIds.has(reviewId)) return false;
    seenIds.add(reviewId);
    const rating = Number(item.rating);
    if (!Number.isFinite(rating) || rating < minRating || rating > maxRating) return false;

    const title = String(item.title || '').trim();
    const content = String(item.content || '').trim();
    const { sentiment, painPointTags, isChurnSignal } = classifyReview(rating, title, content);

    rows.push({
      recordType: 'app_review',
      country: country.toLowerCase(),
      appId: meta.appId,
      appName: meta.appName,
      developer: meta.developer,
      bundleId: meta.bundleId,
      reviewId,
      rating,
      sentiment,
      painPointTags,
      isChurnSignal,
      title,
      content,
      author: String(item.author || '').trim(),
      appVersion: String(item.appVersion || '').trim(),
      voteCount: Math.round(Number(item.voteCount || 0)) || 0,
      voteSum: Math.round(Number(item.voteSum || 0)) || 0,
      publishedAt: String(item.publishedAt || '').trim(),
      keyword: '',
      ratingCount: Math.round(Number(meta.ratingCount || 0)) || 0,
      price: Number.isFinite(Number(meta.price)) ? Number(meta.price) : 0,
      url: String(item.linkHref || meta.url),
    });
    return true;
  };

  for (let p = 1; p <= pages; p++) {
    const jsonCandidates =
      p === 1
        ? [
            `https://itunes.apple.com/${cCode}/rss/customerreviews/id=${aId}/sortBy=${camelSort}/json`,
            `https://itunes.apple.com/${cCode}/rss/customerreviews/page=1/id=${aId}/sortBy=${camelSort}/json`,
            `https://itunes.apple.com/${cCode}/rss/customerreviews/page=1/id=${aId}/sortby=${safeSort}/json`,
          ]
        : [
            `https://itunes.apple.com/${cCode}/rss/customerreviews/page=${p}/id=${aId}/sortBy=${camelSort}/json`,
            `https://itunes.apple.com/${cCode}/rss/customerreviews/page=${p}/id=${aId}/sortby=${safeSort}/json`,
          ];

    let rawEntries = null;
    for (const url of jsonCandidates) {
      const data = await fetchJson(url);
      if (data?.feed?.entry) {
        rawEntries = data.feed.entry;
        break;
      }
    }

    let pageAdded = 0;
    if (rawEntries) {
      const entries = Array.isArray(rawEntries) ? rawEntries : [rawEntries];
      for (const e of entries) {
        const ratingRaw = e?.['im:rating']?.label;
        if (!ratingRaw) continue;
        const linkHref =
          (Array.isArray(e?.link) ? e.link[0]?.attributes?.href : e?.link?.attributes?.href) || meta.url;
        if (
          appendNormalized({
            reviewId: e?.id?.label,
            rating: ratingRaw,
            title: e?.title?.label,
            content: e?.content?.label,
            author: e?.author?.name?.label,
            appVersion: e?.['im:version']?.label,
            publishedAt: e?.updated?.label,
            voteCount: e?.['im:voteCount']?.label,
            voteSum: e?.['im:voteSum']?.label,
            linkHref,
          })
        ) {
          pageAdded += 1;
        }
      }
      if (entries.length < 10 && pageAdded === 0) break;
      continue;
    }

    // Tier 2: Atom XML RSS fallback (separate Akamai cache key)
    const xmlUrl =
      p === 1
        ? `https://itunes.apple.com/${cCode}/rss/customerreviews/id=${aId}/sortBy=${camelSort}/xml`
        : `https://itunes.apple.com/${cCode}/rss/customerreviews/page=${p}/id=${aId}/sortBy=${camelSort}/xml`;
    const xmlRes = await fetchText(xmlUrl, 'application/atom+xml,application/xml,text/xml,*/*');
    if (xmlRes.ok && xmlRes.text) {
      const parsed = parseAtomXmlReviews(xmlRes.text);
      for (const item of parsed) {
        if (appendNormalized(item)) pageAdded += 1;
      }
      if (parsed.length > 0) continue;
    }

    break;
  }

  // Tier 3: Independent apps.apple.com HTML serialized-server-data fallback (never blocked by itunes RSS throttling)
  if (rows.length === 0) {
    const webReviews = await fetchWebFallbackReviews(appId, country);
    for (const item of webReviews) {
      appendNormalized(item);
    }
  }

  return rows;
}

export async function fetchAsoKeywordRankings({
  keyword,
  country = 'us',
  limit = 20,
  watchedAppIds = [],
}) {
  const cleanKw = String(keyword || '').trim();
  if (!cleanKw) return [];
  const lim = Math.min(50, Math.max(1, Number(limit) || 20));
  const watchSet = new Set(watchedAppIds.map((x) => String(x)));
  const url = `https://itunes.apple.com/search?term=${encodeURIComponent(cleanKw)}&entity=software&country=${encodeURIComponent(country)}&limit=${lim}`;
  const data = await fetchJson(url);
  const results = Array.isArray(data?.results) ? data.results : [];

  return results.map((app, idx) => {
    const appId = String(app.trackId || '');
    return {
      recordType: 'aso_ranking',
      country: country.toLowerCase(),
      appId,
      appName: String(app.trackName || ''),
      developer: String(app.artistName || app.sellerName || ''),
      bundleId: String(app.bundleId || ''),
      reviewId: '',
      rating: typeof app.averageUserRating === 'number' ? Math.round(app.averageUserRating * 100) / 100 : 0,
      sentiment: '',
      painPointTags: [],
      isChurnSignal: false,
      title: String(app.primaryGenreName || ''),
      content: String(app.description || '').replace(/\s+/g, ' ').slice(0, 280),
      author: '',
      appVersion: String(app.version || ''),
      voteCount: 0,
      voteSum: 0,
      publishedAt: String(app.currentVersionReleaseDate || app.releaseDate || ''),
      keyword: cleanKw,
      rank: idx + 1,
      isWatchedApp: watchSet.has(appId),
      ratingCount: Number(app.userRatingCount || 0),
      price: Number(app.price || 0),
      currency: String(app.currency || 'USD'),
      url: String(app.trackViewUrl || ''),
    };
  });
}
