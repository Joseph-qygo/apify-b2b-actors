import assert from 'node:assert/strict';
import {
  computeProductDiff,
  fetchShopifyStoreProducts,
  normalizeShopifyProduct,
  normalizeStoreOrigin,
} from '../src/shopify.js';

// 1. Unit tests
assert.equal(normalizeStoreOrigin('allbirds.com'), 'https://allbirds.com');
assert.equal(normalizeStoreOrigin('https://www.allbirds.com/collections/mens'), 'https://www.allbirds.com');

const p1 = normalizeShopifyProduct(
  {
    id: 1001,
    handle: 'wool-runner',
    title: 'Wool Runner',
    vendor: 'Allbirds',
    product_type: 'Shoes',
    tags: 'merino, running',
    variants: [
      { id: 1, title: 'Size 9', sku: 'WR-9', price: '78.00', compare_at_price: '98.00', available: true },
      { id: 2, title: 'Size 10', sku: 'WR-10', price: '98.00', compare_at_price: '98.00', available: false },
    ],
    images: [{ src: 'https://cdn.shopify.com/wool.jpg' }],
  },
  'https://www.allbirds.com',
  1
);

assert.equal(p1.priceMin, 78);
assert.equal(p1.priceMax, 98);
assert.equal(p1.discountPct, 20.4);
assert.equal(p1.inStock, true);
assert.equal(p1.availableVariants, 1);

const snap = { '1001': { priceMin: 98, inStock: true } };
const drop = computeProductDiff(p1, snap);
assert.equal(drop.changeType, 'PRICE_DROP');
assert.equal(drop.priceDelta, -20);

const restock = computeProductDiff(p1, { '1001': { priceMin: 78, inStock: false } });
assert.equal(restock.changeType, 'RESTOCKED');

const newProd = computeProductDiff({ ...p1, productId: '9999' }, snap);
assert.equal(newProd.changeType, 'NEW_PRODUCT');

// 2. Live zero-proxy Shopify store integration test
const live = await fetchShopifyStoreProducts({
  storeUrl: 'https://www.allbirds.com',
  sortByBestSelling: true,
  maxProducts: 15,
});
assert.equal(live.storeDomain, 'www.allbirds.com');
assert.ok(live.products.length >= 10, `Expected >=10 live products, got ${live.products.length}`);
assert.ok(live.products[0].title && live.products[0].priceMin > 0);

console.log(
  `ALL ACTOR #4 TESTS PASSED! store=${live.storeDomain} products=${live.products.length} top1="${live.products[0].title}" ($${live.products[0].priceMin})`
);
