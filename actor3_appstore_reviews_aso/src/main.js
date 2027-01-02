import { Actor, log } from 'apify';
import {
  fetchAppStoreReviews,
  fetchAsoKeywordRankings,
  lookupAppMetadata,
  parseAppId,
} from './appstore.js';

async function safeCharge(eventName, count = 1) {
  try {
    await Actor.charge({ eventName, count });
  } catch (err) {
    log.debug(`Charge skipped (${eventName}): ${err?.message || err}`);
  }
}

await Actor.main(async () => {
  const input = (await Actor.getInput()) || {};
  const mode = ['reviews', 'aso_keywords', 'both'].includes(input.mode) ? input.mode : 'both';
  const rawAppIds = Array.isArray(input.appIds) ? input.appIds : ['1232780281'];
  const appIds = [...new Set(rawAppIds.map(parseAppId).filter(Boolean))];
  const asoKeywords = (Array.isArray(input.asoKeywords) ? input.asoKeywords : [])
    .map((k) => String(k || '').trim())
    .filter(Boolean);
  const countries = (Array.isArray(input.countries) && input.countries.length ? input.countries : ['us'])
    .map((c) => String(c || 'us').trim().toLowerCase())
    .filter((c) => /^[a-z]{2}$/.test(c));

  const sortBy = input.sortBy === 'mosthelpful' ? 'mosthelpful' : 'mostrecent';
  const maxReviewPages = Math.min(10, Math.max(1, Number(input.maxReviewPages || 2)));
  const minRating = Math.min(5, Math.max(1, Number(input.minRating || 1)));
  const maxRating = Math.min(5, Math.max(minRating, Number(input.maxRating || 5)));
  const asoLimit = Math.min(50, Math.max(1, Number(input.asoLimit || 20)));
  const onlyNew = Boolean(input.onlyNewSinceLastRun);
  const stateStoreName = String(input.stateStoreName || 'appstore-reviews-seen').trim() || 'appstore-reviews-seen';

  log.info('Starting Apple App Store Reviews & ASO Monitor', {
    mode,
    appIds,
    asoKeywords,
    countries,
    maxReviewPages,
    minRating,
    maxRating,
    onlyNew,
  });

  let stateStore = null;
  let seenReviewIds = new Set();
  if (onlyNew) {
    stateStore = await Actor.openKeyValueStore(stateStoreName);
    const prev = (await stateStore.getValue('seen_review_ids')) || [];
    seenReviewIds = new Set(Array.isArray(prev) ? prev : []);
  }

  const fetchedAt = new Date().toISOString();
  const toEmit = [];
  const errors = [];
  let reviewsEmitted = 0;
  let reviewsSkippedSeen = 0;
  let asoRowsEmitted = 0;
  const painTagCounts = {};
  let churnSignalsCount = 0;

  if (mode === 'reviews' || mode === 'both') {
    for (const country of countries) {
      for (const appId of appIds) {
        try {
          const meta = await lookupAppMetadata(appId, country);
          const rows = await fetchAppStoreReviews({
            appId,
            country,
            sortBy,
            maxPages: maxReviewPages,
            minRating,
            maxRating,
            metadata: meta,
          });
          for (const r of rows) {
            const seenKey = `${country}:${appId}:${r.reviewId}`;
            if (onlyNew && seenReviewIds.has(seenKey)) {
              reviewsSkippedSeen += 1;
              continue;
            }
            seenReviewIds.add(seenKey);
            for (const tag of r.painPointTags) {
              painTagCounts[tag] = (painTagCounts[tag] || 0) + 1;
            }
            if (r.isChurnSignal) churnSignalsCount += 1;
            toEmit.push({ ...r, fetchedAt });
            reviewsEmitted += 1;
          }
        } catch (err) {
          const msg = `reviews(${country}/${appId}): ${err?.message || err}`;
          errors.push(msg);
          log.warning(msg);
        }
      }
    }
  }

  if (mode === 'aso_keywords' || mode === 'both') {
    for (const country of countries) {
      for (const keyword of asoKeywords) {
        try {
          const rows = await fetchAsoKeywordRankings({
            keyword,
            country,
            limit: asoLimit,
            watchedAppIds: appIds,
          });
          for (const r of rows) {
            toEmit.push({ ...r, fetchedAt });
            asoRowsEmitted += 1;
          }
        } catch (err) {
          const msg = `aso(${country}/${keyword}): ${err?.message || err}`;
          errors.push(msg);
          log.warning(msg);
        }
      }
    }
  }

  if (toEmit.length) {
    await Actor.pushData(toEmit);
    await safeCharge('record-extracted', toEmit.length);
  }

  if (stateStore) {
    await stateStore.setValue('seen_review_ids', [...seenReviewIds].slice(-30000));
  }

  const summary = {
    mode,
    countries,
    appIds,
    asoKeywords,
    reviewsEmitted,
    reviewsSkippedSeen,
    asoRowsEmitted,
    totalEmitted: toEmit.length,
    churnSignalsCount,
    painTagCounts,
    errors,
    fetchedAt,
  };
  await Actor.setValue('SUMMARY', summary);
  log.info('App Store Reviews & ASO run complete', summary);
});
