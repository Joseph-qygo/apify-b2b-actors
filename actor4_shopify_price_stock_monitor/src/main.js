import { Actor, log } from 'apify';
import { computeProductDiff, fetchShopifyStoreProducts, normalizeStoreOrigin } from './shopify.js';

async function safeCharge(eventName, count = 1) {
  try {
    await Actor.charge({ eventName, count });
  } catch (err) {
    log.debug(`Charge skipped (${eventName}): ${err?.message || err}`);
  }
}

await Actor.main(async () => {
  const input = (await Actor.getInput()) || {};
  const rawStores = Array.isArray(input.storeUrls) ? input.storeUrls : ['https://www.allbirds.com'];
  const storeUrls = [...new Set(rawStores.map(normalizeStoreOrigin).filter(Boolean))];
  if (!storeUrls.length) {
    throw new Error('Input "storeUrls" must include at least one valid Shopify store domain or URL.');
  }

  const collectionHandle = String(input.collectionHandle || '').trim();
  const sortByBestSelling = input.sortByBestSelling !== false;
  const maxProductsPerStore = Math.min(5000, Math.max(1, Number(input.maxProductsPerStore || 100)));
  const keywords = (Array.isArray(input.keywords) ? input.keywords : [])
    .map((k) => String(k || '').trim().toLowerCase())
    .filter(Boolean);
  const onlyInStock = Boolean(input.onlyInStock);
  const onlyDiscounted = Boolean(input.onlyDiscounted);
  const onlyChanges = Boolean(input.onlyChangesSinceLastRun);
  const stateStoreName = String(input.stateStoreName || 'shopify-diff-snapshots').trim() || 'shopify-diff-snapshots';

  log.info('Starting Shopify Products & Price/Stock Diff Monitor', {
    storeUrls,
    collectionHandle,
    sortByBestSelling,
    maxProductsPerStore,
    onlyInStock,
    onlyDiscounted,
    onlyChanges,
  });

  const stateStore = onlyChanges ? await Actor.openKeyValueStore(stateStoreName) : null;
  const fetchedAt = new Date().toISOString();

  const perStoreStats = {};
  const storeErrors = {};
  const changeCounts = {
    INITIAL: 0,
    NEW_PRODUCT: 0,
    PRICE_DROP: 0,
    PRICE_INCREASE: 0,
    RESTOCKED: 0,
    OUT_OF_STOCK: 0,
    UNCHANGED: 0,
  };
  let totalEmitted = 0;
  let totalSkippedUnchanged = 0;

  for (const storeUrl of storeUrls) {
    try {
      const { storeDomain, endpointUsed, products } = await fetchShopifyStoreProducts({
        storeUrl,
        collectionHandle,
        sortByBestSelling,
        maxProducts: maxProductsPerStore,
      });

      const snapKey = `snap_${storeDomain.replace(/[^a-z0-9]/gi, '_')}`;
      const prevSnap = stateStore ? await stateStore.getValue(snapKey) : null;
      const nextSnap = { ...(prevSnap || {}) };

      const toEmit = [];
      for (const p of products) {
        if (onlyInStock && !p.inStock) continue;
        if (onlyDiscounted && p.discountPct <= 0) continue;
        if (keywords.length > 0) {
          const hay = `${p.title} ${p.vendor} ${p.productType} ${p.tags.join(' ')}`.toLowerCase();
          if (!keywords.some((k) => hay.includes(k))) continue;
        }

        const diff = computeProductDiff(p, prevSnap);
        changeCounts[diff.changeType] = (changeCounts[diff.changeType] || 0) + 1;

        nextSnap[p.productId] = {
          priceMin: p.priceMin,
          compareAtPriceMax: p.compareAtPriceMax,
          inStock: p.inStock,
          availableVariants: p.availableVariants,
        };

        if (onlyChanges && prevSnap && !diff.changed) {
          totalSkippedUnchanged += 1;
          continue;
        }

        const item = {
          ...p,
          changeType: diff.changeType,
          priceDelta: diff.priceDelta,
          fetchedAt,
        };
        if (diff.previousPriceMin !== null && diff.previousPriceMin !== undefined) {
          item.previousPriceMin = diff.previousPriceMin;
        }
        toEmit.push(item);
      }

      if (toEmit.length) {
        await Actor.pushData(toEmit);
        await safeCharge('product-extracted', toEmit.length);
        totalEmitted += toEmit.length;
      }

      if (stateStore) {
        await stateStore.setValue(snapKey, nextSnap);
      }

      perStoreStats[storeDomain] = {
        endpointUsed,
        fetched: products.length,
        emitted: toEmit.length,
      };
    } catch (err) {
      const msg = err?.message || String(err);
      storeErrors[storeUrl] = msg;
      log.warning(`Store ${storeUrl} failed: ${msg}`);
    }
  }

  const summary = {
    storesRequested: storeUrls.length,
    perStoreStats,
    storeErrors,
    totalEmitted,
    totalSkippedUnchanged,
    changeCounts,
    fetchedAt,
  };
  await Actor.setValue('SUMMARY', summary);
  log.info('Shopify diff monitor complete', summary);
});
