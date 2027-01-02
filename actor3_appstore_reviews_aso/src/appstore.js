const USER_AGENT = 'Mozilla/5.0 (compatible; AppStoreReviewsASO/0.1; +https://apify.com)';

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

async function fetchJson(url, timeoutMs = 15000, retries = 2) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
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
      clearTimeout(timer);
    }
  }
  throw lastErr;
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
  const pages = Math.min(10, Math.max(1, Number(maxPages) || 1));
  const rows = [];
  const seenIds = new Set();

  for (let p = 1; p <= pages; p++) {
    const url = `https://itunes.apple.com/${encodeURIComponent(country)}/rss/customerreviews/page=${p}/id=${encodeURIComponent(appId)}/sortby=${safeSort}/json`;
    const data = await fetchJson(url);
    const rawEntries = data?.feed?.entry;
    if (!rawEntries) break;

    const entries = Array.isArray(rawEntries) ? rawEntries : [rawEntries];
    let pageAdded = 0;

    for (const e of entries) {
      // Apple sometimes puts app metadata as entry[0] without im:rating
      const ratingRaw = e?.['im:rating']?.label;
      if (!ratingRaw) continue;

      const reviewId = String(e?.id?.label || '').trim();
      if (!reviewId || seenIds.has(reviewId)) continue;
      seenIds.add(reviewId);

      const rating = Number(ratingRaw);
      if (!Number.isFinite(rating) || rating < minRating || rating > maxRating) continue;

      const title = String(e?.title?.label || '').trim();
      const content = String(e?.content?.label || '').trim();
      const author = String(e?.author?.name?.label || '').trim();
      const appVersion = String(e?.['im:version']?.label || '').trim();
      const publishedAt = String(e?.updated?.label || '').trim();
      const voteCount = Math.round(Number(e?.['im:voteCount']?.label || 0)) || 0;
      const voteSum = Math.round(Number(e?.['im:voteSum']?.label || 0)) || 0;
      const linkHref =
        (Array.isArray(e?.link) ? e.link[0]?.attributes?.href : e?.link?.attributes?.href) || meta.url;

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
        author,
        appVersion,
        voteCount,
        voteSum,
        publishedAt,
        keyword: '',
        ratingCount: Math.round(Number(meta.ratingCount || 0)) || 0,
        price: Number.isFinite(Number(meta.price)) ? Number(meta.price) : 0,
        url: String(linkHref),
      });
      pageAdded += 1;
    }

    if (entries.length < 10 && pageAdded === 0) break;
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
