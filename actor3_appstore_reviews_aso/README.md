# Apple App Store Reviews, ASO Keyword Rank & Pain-Point Monitor

Extract **Apple App Store reviews across any country**, track **Top-50 ASO keyword rankings**, and automatically tag **customer churn signals & product pain points** (`pricing_subscription`, `crash_bug`, `login_account`, `ads_spam`, `missing_feature`, `sync_data_loss`, `performance_battery`) using **100% official Apple JSON endpoints** — zero proxies, zero headless browsers, 128–256 MB RAM.

## Key Features

- **Multi-Country Customer Reviews**: Pull up to 500 recent or most-helpful reviews per app per storefront (`us`, `gb`, `ca`, `au`, `de`, `fr`, `jp`, etc.) with `minRating`/`maxRating` filtering (e.g., grab only 1–2 star competitor pain points).
- **Automated Pain-Point & Churn Tagger**: Every review is deterministically tagged with `sentiment`, `painPointTags[]`, and `isChurnSignal` (no external LLM API key required).
- **ASO Keyword Rank Tracker**: Track Top-50 Apple App Store search rankings for any keyword + storefront, including `isWatchedApp` matching against your `appIds` list, competitor rating counts, categories, and release versions.
- **Incremental Alert Mode (`onlyNewSinceLastRun: true`)**: Remembers seen review IDs in Key-Value Store so scheduled daily/weekly n8n or Slack workflows emit and charge **only brand-new reviews**.

## Example Input

```json
{
  "mode": "both",
  "appIds": ["1232780281"],
  "asoKeywords": ["ai note taker", "pdf scanner"],
  "countries": ["us"],
  "maxReviewPages": 2,
  "minRating": 1,
  "maxRating": 5,
  "asoLimit": 20,
  "onlyNewSinceLastRun": false
}
```

## Pay-Per-Event Pricing

- `record-extracted`: billed **once per emitted review or ASO ranking row** (`$1.00 / 1,000 records` — unchanged/already-seen reviews skipped in incremental mode are never charged again).

## Custom App Store / ASO Intelligence Pipelines (Fixed-Price from $350)

Need multi-region Google Play + App Store competitor dashboards, LLM feature-gap clustering, or automated Slack/n8n churn alert pipelines?
- Fixed-price custom builds starting at **$350 USD** (2–4 day delivery).
- Contact: **kilntonestudio@gmail.com** with your target apps/keywords.
