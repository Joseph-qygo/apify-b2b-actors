import assert from 'node:assert/strict';
import {
  classifyReview,
  fetchAppStoreReviews,
  fetchAsoKeywordRankings,
  lookupAppMetadata,
  parseAppId,
} from '../src/appstore.js';

// 1. Unit tests
assert.equal(parseAppId('1232780281'), '1232780281');
assert.equal(parseAppId('https://apps.apple.com/us/app/notion-notes-tasks-ai/id1232780281'), '1232780281');
assert.equal(parseAppId('invalid'), '');

const neg = classifyReview(1, 'Too expensive and crashes!', 'I cancelled my subscription and uninstalled after it crashed and lost my notes.');
assert.equal(neg.sentiment, 'negative');
assert.equal(neg.isChurnSignal, true);
assert.ok(neg.painPointTags.includes('pricing_subscription'));
assert.ok(neg.painPointTags.includes('crash_bug'));
assert.ok(neg.painPointTags.includes('sync_data_loss'));

const pos = classifyReview(5, 'Great app', 'Super clean and fast every day.');
assert.equal(pos.sentiment, 'positive');
assert.equal(pos.isChurnSignal, false);

// 2. Live Apple official JSON API integration tests (zero proxy)
const meta = await lookupAppMetadata('1232780281', 'us');
assert.equal(meta.appId, '1232780281');
assert.ok(meta.appName.toLowerCase().includes('notion'), `Expected Notion, got ${meta.appName}`);

const reviews = await fetchAppStoreReviews({
  appId: '1232780281',
  country: 'us',
  maxPages: 1,
  metadata: meta,
});
assert.ok(reviews.length >= 10, `Expected >=10 live reviews, got ${reviews.length}`);
assert.ok(reviews[0].reviewId && reviews[0].rating >= 1 && reviews[0].rating <= 5);

const aso = await fetchAsoKeywordRankings({
  keyword: 'ai note taker',
  country: 'us',
  limit: 10,
  watchedAppIds: ['1232780281'],
});
assert.ok(aso.length >= 5, `Expected >=5 live ASO rows, got ${aso.length}`);
assert.equal(aso[0].rank, 1);

console.log(
  `ALL ACTOR #3 TESTS PASSED! live_app="${meta.appName}" reviews=${reviews.length} aso_top1="${aso[0].appName}"`
);
