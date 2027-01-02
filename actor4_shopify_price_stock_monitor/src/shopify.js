const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export function normalizeStoreOrigin(raw) {
  let s = String(raw || '').trim();
  if (!s) return '';
  if (!/^https?:\/\//i.test(s)) s = `https://${s}`;
  try {
    const u = new URL(s);
    return `${u.protocol}//${u.hostname}`;
  } catch {
    return '';
  }
}

async function fetchJson(url, timeoutMs = 15000, retries = 2) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'application/json,text/plain,*/*',
          'Accept-Language': 'en-US,en;q=0.9',
        },
        redirect: 'follow',
        signal: ctrl.signal,
      });
      if (res.status === 404 || res.status === 403) {
        return { ok: false, status: res.status, data: null };
      }
      if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
      const data = await res.json();
      return { ok: true, status: res.status, data };
    } catch (err) {
      lastErr = err;
      if (attempt < retries) await new Promise((r) => setTimeout(r, 700 * (attempt + 1)));
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastErr;
}

function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

export function normalizeShopifyProduct(raw, storeOrigin, rank) {
  const domain = new URL(storeOrigin).hostname;
  const variants = Array.isArray(raw?.variants) ? raw.variants : [];
  const prices = variants.map((v) => Number.parseFloat(v?.price)).filter((n) => Number.isFinite(n) && n >= 0);
  const comparePrices = variants
    .map((v) => Number.parseFloat(v?.compare_at_price))
    .filter((n) => Number.isFinite(n) && n > 0);

  const priceMin = prices.length ? round2(Math.min(...prices)) : 0;
  const priceMax = prices.length ? round2(Math.max(...prices)) : 0;
  const compareAtPriceMax = comparePrices.length ? round2(Math.max(...comparePrices)) : 0;
  const discountPct =
    compareAtPriceMax > priceMin && compareAtPriceMax > 0
      ? Math.round(((compareAtPriceMax - priceMin) / compareAtPriceMax) * 1000) / 10
      : 0;

  const availableVariants = variants.filter((v) => v?.available === true).length;
  const totalVariants = variants.length;
  const inStock = totalVariants === 0 ? true : availableVariants > 0;
  const skus = [...new Set(variants.map((v) => String(v?.sku || '').trim()).filter(Boolean))];

  const rawTags = raw?.tags;
  const tags = Array.isArray(rawTags)
    ? rawTags.map((t) => String(t).trim()).filter(Boolean)
    : typeof rawTags === 'string'
      ? rawTags.split(',').map((t) => t.trim()).filter(Boolean)
      : [];

  const images = Array.isArray(raw?.images) ? raw.images : [];
  const primaryImage = String(images[0]?.src || '').trim();
  const handle = String(raw?.handle || '').trim();

  return {
    storeDomain: domain,
    productId: String(raw?.id || handle),
    handle,
    bestSellerRank: rank,
    title: String(raw?.title || '').trim(),
    vendor: String(raw?.vendor || '').trim(),
    productType: String(raw?.product_type || '').trim(),
    priceMin,
    priceMax,
    compareAtPriceMax,
    discountPct,
    inStock,
    availableVariants,
    totalVariants,
    skus,
    tags,
    primaryImage,
    productUrl: handle ? `${storeOrigin}/products/${handle}` : storeOrigin,
    publishedAt: String(raw?.published_at || ''),
    updatedAt: String(raw?.updated_at || ''),
    variants: variants.slice(0, 25).map((v) => ({
      id: String(v?.id || ''),
      title: String(v?.title || ''),
      sku: String(v?.sku || ''),
      price: round2(Number.parseFloat(v?.price) || 0),
      compareAtPrice: round2(Number.parseFloat(v?.compare_at_price) || 0),
      available: Boolean(v?.available),
    })),
  };
}

export function computeProductDiff(product, prevSnapshot) {
  if (!prevSnapshot) {
    return {
      changeType: 'INITIAL',
      previousPriceMin: null,
      priceDelta: 0,
      changed: true,
    };
  }
  const prev = prevSnapshot[product.productId];
  if (!prev) {
    return {
      changeType: 'NEW_PRODUCT',
      previousPriceMin: null,
      priceDelta: 0,
      changed: true,
    };
  }
  const delta = round2(product.priceMin - prev.priceMin);
  if (delta < -0.009) {
    return { changeType: 'PRICE_DROP', previousPriceMin: prev.priceMin, priceDelta: delta, changed: true };
  }
  if (delta > 0.009) {
    return { changeType: 'PRICE_INCREASE', previousPriceMin: prev.priceMin, priceDelta: delta, changed: true };
  }
  if (!prev.inStock && product.inStock) {
    return { changeType: 'RESTOCKED', previousPriceMin: prev.priceMin, priceDelta: 0, changed: true };
  }
  if (prev.inStock && !product.inStock) {
    return { changeType: 'OUT_OF_STOCK', previousPriceMin: prev.priceMin, priceDelta: 0, changed: true };
  }
  return { changeType: 'UNCHANGED', previousPriceMin: prev.priceMin, priceDelta: 0, changed: false };
}

export async function fetchShopifyStoreProducts({
  storeUrl,
  collectionHandle = '',
  sortByBestSelling = true,
  maxProducts = 100,
}) {
  const origin = normalizeStoreOrigin(storeUrl);
  if (!origin) throw new Error(`Invalid Shopify store URL: ${storeUrl}`);

  const cleanCol = String(collectionHandle || '').trim().replace(/^\/+|\/+$/g, '');
  const limit = Math.min(5000, Math.max(1, Number(maxProducts) || 100));

  // Build candidate base endpoint paths (prefer best-selling collection endpoint when requested)
  const candidates = [];
  if (cleanCol) {
    candidates.push(
      `${origin}/collections/${encodeURIComponent(cleanCol)}/products.json?${sortByBestSelling ? 'sort_by=best-selling&' : ''}limit=250`
    );
  } else if (sortByBestSelling) {
    candidates.push(`${origin}/collections/all/products.json?sort_by=best-selling&limit=250`);
    candidates.push(`${origin}/products.json?limit=250`);
  } else {
    candidates.push(`${origin}/products.json?limit=250`);
  }

  let activeBase = '';
  let firstBatch = null;
  let lastStatus = 0;

  for (const cand of candidates) {
    const res = await fetchJson(`${cand}&page=1`);
    lastStatus = res.status;
    if (res.ok && Array.isArray(res.data?.products) && res.data.products.length > 0) {
      activeBase = cand;
      firstBatch = res.data.products;
      break;
    }
  }

  if (!activeBase || !firstBatch) {
    throw new Error(
      lastStatus === 403
        ? `Store ${origin} blocked public JSON access (HTTP 403 / Cloudflare protection)`
        : `Could not read public Shopify JSON catalog from ${origin} (HTTP ${lastStatus || 'ERR'})`
    );
  }

  const rawAll = [...firstBatch];
  let page = 2;
  while (rawAll.length < limit && firstBatch.length >= 250 && page <= 25) {
    const res = await fetchJson(`${activeBase}&page=${page}`);
    if (!res.ok || !Array.isArray(res.data?.products) || res.data.products.length === 0) break;
    rawAll.push(...res.data.products);
    if (res.data.products.length < 250) break;
    page += 1;
  }

  const sliced = rawAll.slice(0, limit);
  const products = sliced.map((raw, idx) => normalizeShopifyProduct(raw, origin, idx + 1));
  return {
    storeDomain: new URL(origin).hostname,
    endpointUsed: activeBase,
    products,
  };
}
