import assert from 'node:assert/strict';
import {
  applyComplianceFilters,
  fetchOpenFda,
  fetchUkFsa,
  fetchUsCpsc,
} from '../src/providers.js';

// 1. Offline filter & watchlist unit tests
const mock = [
  {
    id: 'us-cpsc:1',
    source: 'cpsc',
    category: 'Consumer Product',
    severity: 'High',
    title: 'Acme Lithium Power Bank Recalled Due to Fire Hazard',
    company: 'Acme Electronics',
    productDescription: 'Portable battery charger',
    hazardReason: 'Lithium-ion battery can overheat and pose fire hazard',
    distribution: 'Amazon.com',
  },
  {
    id: 'us-fda-food:2',
    source: 'fda_food',
    category: 'Food',
    severity: 'Low',
    title: 'Minor label typo on bottled water',
    company: 'Beta Drinks',
    productDescription: 'Spring water',
    hazardReason: 'Minor packaging print date error',
    distribution: 'CA',
  },
];

const highOnly = applyComplianceFilters(mock, { minSeverity: 'high' });
assert.equal(highOnly.length, 1);
assert.equal(highOnly[0].id, 'us-cpsc:1');

const watch = applyComplianceFilters(mock, {
  supplierWatchlist: ['Acme Electronics'],
  onlyWatchlistMatches: true,
});
assert.equal(watch.length, 1);
assert.equal(watch[0].watchlistMatched, true);
assert.deepEqual(watch[0].matchedSuppliers, ['acme electronics']);

const kw = applyComplianceFilters(mock, { keywords: ['lithium'] });
assert.equal(kw.length, 1);

console.log('[PASS] Actor 1 offline filter & watchlist unit tests passed');

// 2. LIVE smoke test across ALL 5 official government APIs
const [fdaFood, fdaDrug, fdaDevice, cpsc, ukFsa] = await Promise.all([
  fetchOpenFda('food', { daysBack: 90, maxItems: 3 }),
  fetchOpenFda('drug', { daysBack: 90, maxItems: 3 }),
  fetchOpenFda('device', { daysBack: 90, maxItems: 3 }),
  fetchUsCpsc({ daysBack: 90, maxItems: 3 }),
  fetchUkFsa({ daysBack: 90, maxItems: 3 }),
]);

console.log('[LIVE COUNTS]', {
  fdaFood: fdaFood.length,
  fdaDrug: fdaDrug.length,
  fdaDevice: fdaDevice.length,
  cpsc: cpsc.length,
  ukFsa: ukFsa.length,
});

assert.ok(fdaFood.length > 0, 'FDA Food returned 0 records');
assert.ok(fdaDrug.length > 0, 'FDA Drug returned 0 records');
assert.ok(fdaDevice.length > 0, 'FDA Device returned 0 records');
assert.ok(cpsc.length > 0, 'US CPSC returned 0 records');
assert.ok(ukFsa.length > 0, 'UK FSA returned 0 records');

console.log('[SAMPLE CPSC]', cpsc[0].publishedDate, '|', cpsc[0].severity, '|', cpsc[0].title.slice(0, 75));
console.log('[SAMPLE UK FSA]', ukFsa[0].publishedDate, '|', ukFsa[0].severity, '|', ukFsa[0].title.slice(0, 75));
console.log('[SAMPLE FDA FOOD]', fdaFood[0].publishedDate, '|', fdaFood[0].classification, '|', fdaFood[0].company);
console.log('[PASS] Actor 1 ALL 5 live official government recall APIs verified!');
