import { Actor, log } from 'apify';
import {
  applyComplianceFilters,
  fetchOpenFda,
  fetchUkFsa,
  fetchUsCpsc,
} from './providers.js';

async function safeCharge(eventName, count = 1) {
  try {
    await Actor.charge({ eventName, count });
  } catch (err) {
    log.debug(`Charge skipped (${eventName}): ${err?.message || err}`);
  }
}

await Actor.main(async () => {
  const input = (await Actor.getInput()) || {};
  const validSources = new Set(['fda_food', 'fda_drug', 'fda_device', 'cpsc', 'uk_fsa']);
  const requestedSources = Array.isArray(input.sources) && input.sources.length
    ? input.sources.filter((s) => validSources.has(s))
    : ['fda_food', 'fda_drug', 'fda_device', 'cpsc', 'uk_fsa'];

  const keywords = Array.isArray(input.keywords) ? input.keywords : [];
  const supplierWatchlist = Array.isArray(input.supplierWatchlist) ? input.supplierWatchlist : [];
  const onlyWatchlistMatches = Boolean(input.onlyWatchlistMatches);
  const daysBack = Math.min(3650, Math.max(1, Number(input.daysBack || 30)));
  const minSeverity = input.minSeverity === 'high' ? 'high' : 'all';
  const maxItemsPerSource = Math.min(500, Math.max(1, Number(input.maxItemsPerSource || 50)));
  const onlyNew = Boolean(input.onlyNewSinceLastRun);
  const stateStoreName = String(input.stateStoreName || 'recall-monitor-seen').trim() || 'recall-monitor-seen';

  log.info('Starting Global Product Recall & Compliance Monitor', {
    sources: requestedSources,
    daysBack,
    minSeverity,
    keywordsCount: keywords.length,
    watchlistCount: supplierWatchlist.length,
    onlyNew,
  });

  let stateStore = null;
  let seenSet = new Set();
  if (onlyNew) {
    stateStore = await Actor.openKeyValueStore(stateStoreName);
    const prev = (await stateStore.getValue('seen_ids')) || [];
    seenSet = new Set(Array.isArray(prev) ? prev : []);
  }

  const perSourceCounts = {};
  const sourceErrors = {};
  const rawRecords = [];

  await Promise.all(
    requestedSources.map(async (src) => {
      try {
        let rows = [];
        if (src === 'fda_food') rows = await fetchOpenFda('food', { daysBack, maxItems: maxItemsPerSource });
        else if (src === 'fda_drug') rows = await fetchOpenFda('drug', { daysBack, maxItems: maxItemsPerSource });
        else if (src === 'fda_device') rows = await fetchOpenFda('device', { daysBack, maxItems: maxItemsPerSource });
        else if (src === 'cpsc') rows = await fetchUsCpsc({ daysBack, maxItems: maxItemsPerSource });
        else if (src === 'uk_fsa') rows = await fetchUkFsa({ daysBack, maxItems: maxItemsPerSource });
        perSourceCounts[src] = rows.length;
        rawRecords.push(...rows);
      } catch (err) {
        sourceErrors[src] = err?.message || String(err);
        log.warning(`Source ${src} failed: ${sourceErrors[src]}`);
      }
    }),
  );

  // Deduplicate by unified ID and sort newest first
  const dedupMap = new Map();
  for (const r of rawRecords) {
    if (r.id && !dedupMap.has(r.id)) dedupMap.set(r.id, r);
  }
  const uniqueRecords = [...dedupMap.values()].sort((a, b) =>
    String(b.publishedDate || '').localeCompare(String(a.publishedDate || '')),
  );

  const filtered = applyComplianceFilters(uniqueRecords, {
    keywords,
    supplierWatchlist,
    onlyWatchlistMatches,
    minSeverity,
  });

  const fetchedAt = new Date().toISOString();
  const toEmit = [];
  let skippedSeen = 0;

  for (const rec of filtered) {
    if (onlyNew && seenSet.has(rec.id)) {
      skippedSeen += 1;
      continue;
    }
    seenSet.add(rec.id);
    toEmit.push({ ...rec, fetchedAt });
    await safeCharge('recall-record', 1);
  }

  if (toEmit.length) {
    await Actor.pushData(toEmit);
  }

  if (stateStore) {
    // Keep most recent 20,000 IDs bounded
    const bounded = [...seenSet].slice(-20000);
    await stateStore.setValue('seen_ids', bounded);
  }

  const summary = {
    sourcesQueried: requestedSources,
    perSourceCounts,
    sourceErrors,
    totalUniqueFetched: uniqueRecords.length,
    totalAfterFilters: filtered.length,
    emittedRecords: toEmit.length,
    skippedAlreadySeen: skippedSeen,
    watchlistAlerts: toEmit.filter((r) => r.watchlistMatched).length,
    highRiskCount: toEmit.filter((r) => r.severity === 'High').length,
  };
  await Actor.setValue('SUMMARY', summary);
  log.info('Compliance monitor finished', summary);
});
