# Ready-to-Import n8n Workflow Templates

Drop-in JSON templates for **n8n** (uses only built-in `Schedule Trigger`, `HTTP Request`, `IF`, and `Code` nodes — zero community nodes required).

## Included Workflows

1. **`01_n8n_docs_rag_llmstxt_incremental.json`**
   - **Use case**: Daily incremental extraction of technical documentation sites (Docusaurus, Mintlify, VitePress, FastAPI, MkDocs, etc.) into heading-aware RAG chunks + `llms.txt` / `llms-full.txt` using SHA-256 change detection (`onlyChangedSinceLastRun: true`).
   - **Powered by**: [`wyhshell/docs-rag-llmstxt-extractor`](https://apify.com/wyhshell/docs-rag-llmstxt-extractor) ([Live FastAPI Example](https://apify.com/wyhshell/docs-rag-llmstxt-extractor/examples/fastapi-docs-to-rag-chunks-and-llms-txt))
   - **Setup**: Import JSON in n8n → set environment variable `APIFY_TOKEN` (or paste your Apify API token into the `token` query parameter) → connect your vector store node (Qdrant / Supabase / Pinecone) after `Prepare Vector Store Payload`.

2. **`02_n8n_fda_cpsc_ukfsa_recall_monitor.json`**
   - **Use case**: Daily unified product recall monitoring across **US FDA (Food, Drug, Medical Device)** + **US CPSC** + **UK FSA** with supplier/brand watchlist filtering and deduplicated `onlyNewSinceLastRun` alerts.
   - **Powered by**: [`wyhshell/global-recall-compliance-monitor`](https://apify.com/wyhshell/global-recall-compliance-monitor) ([Live Recall Watch Example](https://apify.com/wyhshell/global-recall-compliance-monitor/examples/weekly-us-fda-cpsc-product-recall-watch))
   - **Setup**: Import JSON in n8n → set `APIFY_TOKEN` → add your brand/supplier keywords to `supplierWatchlist` → connect Slack / Teams / Email after `Format Compliance Alert`.

3. **`03_n8n_appstore_painpoint_monitor.json`**
   - **Use case**: Daily monitoring of 1–2 star competitor App Store reviews with automatic churn & pain-point tagging (`pricing_subscription`, `crash_bug`, `sync_data_loss`, etc.).
   - **Powered by**: [`wyhshell/appstore-reviews-aso-monitor`](https://apify.com/wyhshell/appstore-reviews-aso-monitor)

4. **`04_n8n_shopify_price_stock_diff.json`**
   - **Use case**: Daily Shopify competitor price-drop, new-product launch, restock, and stockout diff alerting.
   - **Powered by**: [`wyhshell/shopify-products-price-stock-monitor`](https://apify.com/wyhshell/shopify-products-price-stock-monitor)
