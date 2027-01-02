# Tech Docs to RAG Chunks & `llms.txt` Incremental Extractor

Fast, pure **HTTP/Cheerio** Apify Actor that crawls any technical documentation website (Docusaurus, Mintlify, GitBook, VitePress, MkDocs, Sphinx/ReadTheDocs, Astro Starlight, and custom docs) and outputs:

1. **Clean, noise-free Markdown** (navigation bars, footers, sidebars, copy buttons, and scripts stripped; **fenced code blocks with language tags**, tables, headings, and absolute links preserved).
2. **Heading-aware RAG chunks** with `headingBreadcrumb` (e.g. `API > Authentication > Bearer Token`), `estimatedTokens`, `chunkIndex`, and **SHA-256 `contentHash`** ready to upsert directly into Pinecone, Qdrant, Supabase pgvector, or n8n vector stores.
3. **Incremental Change Detection (`onlyChangedSinceLastRun`)**: compares each page's SHA-256 hash against the previous run in Key-Value Store `docs-rag-hashes` — unchanged docs are skipped and **not charged**, making scheduled weekly/daily n8n RAG sync jobs ultra-cheap.
4. **Ready-to-deploy `llms.txt` & `llms-full.txt`** automatically saved to the default Key-Value Store.

---

## Why Use This Instead of Generic Headless Browser Crawlers?

- **10× cheaper compute**: runs on 256–512 MB memory with pure HTTP + Cheerio (no Chromium startup overhead).
- **Atomic code blocks**: chunker never splits inside a fenced ` ``` ` code block.
- **Built for n8n, Make.com, LangChain & MCP**: structured JSON dataset + Key-Value Store `llms.txt` output ready to wire into scheduled automation or AI agent workflows.

---

## Example Input

```json
{
  "startUrls": [
    { "url": "https://docs.python.org/3/library/json.html" }
  ],
  "useSitemap": true,
  "maxPages": 50,
  "outputMode": "chunks",
  "maxChunkTokens": 600,
  "chunkOverlapTokens": 60,
  "onlyChangedSinceLastRun": true,
  "generateLlmsTxt": true
}
```

## Example Dataset Output (`rag_chunk`)

```json
{
  "recordType": "rag_chunk",
  "url": "https://docs.example.com/docs/auth",
  "pageTitle": "API Authentication",
  "headingPath": ["API Authentication", "Bearer Token Example"],
  "headingBreadcrumb": "API Authentication > Bearer Token Example",
  "chunkIndex": 1,
  "totalChunks": 3,
  "estimatedTokens": 184,
  "contentHash": "9e8d5a...",
  "pageContentHash": "3a1f7c...",
  "text": "## Bearer Token Example\n\n```js\nconst res = await fetch(...);\n```",
  "scrapedAt": "2026-12-31T08:00:00.000Z"
}
```

## Pay-Per-Event Pricing

- `page-extracted`: billed **once per newly extracted or changed documentation page** (unchanged pages in incremental mode are skipped free of charge).

## Need Custom RAG Pipelines or Private Docs Extraction?

Need authenticated portal extraction, custom Qdrant/Pinecone/Supabase n8n sync pipelines, or bespoke MCP data tools?
- Fixed-price custom Apify Actors & n8n workflows starting at **$350 USD** (2–4 day delivery).
- Reach out at **kilntonestudio@gmail.com** with your target docs/vector schema.
