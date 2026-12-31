# Apify B2B & AI Actors (HTTP-Only, High-Margin)

Two lightweight, zero-browser, Pay-Per-Event Apify Actors built for n8n, Make.com, compliance automation, and AI/RAG pipelines:

1. **[`actor1_global_recall_compliance`](./actor1_global_recall_compliance/)** — **Global Product Recall & Supplier Compliance Monitor**
   - Unified official JSON monitor across **US FDA** (Food, Drug, Medical Device), **US CPSC** (Consumer Products & E-Commerce), and **UK FSA** (Food & Allergy Alerts).
   - Built-in supplier/brand watchlist tagging + incremental `onlyNewSinceLastRun` alert mode.
2. **[`actor2_docs_rag_llmstxt`](./actor2_docs_rag_llmstxt/)** — **Tech Docs to RAG Chunks & `llms.txt` Incremental Extractor**
   - Pure HTTP/Cheerio crawler for Docusaurus, Mintlify, GitBook, VitePress, MkDocs, ReadTheDocs, and Starlight.
   - Outputs heading-aware RAG chunks (preserving fenced code blocks & tables), SHA-256 incremental change detection (`onlyChangedSinceLastRun`), and spec-compliant `llms.txt` + `llms-full.txt`.
