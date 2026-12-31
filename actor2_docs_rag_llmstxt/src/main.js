import { Actor, log } from 'apify';
import {
  buildLlmsFullTxt,
  buildLlmsTxt,
  chunkMarkdown,
  extractDocPage,
  normalizeUrl,
  parseSitemapUrls,
} from './extractor.js';

const USER_AGENT = 'Mozilla/5.0 (compatible; DocsRAGExtractor/0.1; +https://apify.com)';

async function fetchText(url, timeoutMs = 15000, retries = 2) {
  let lastErr = '';
  for (let attempt = 0; attempt <= retries; attempt++) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        headers: {
          'User-Agent': USER_AGENT,
          'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        },
        redirect: 'follow',
        signal: ctrl.signal,
      });
      if (!res.ok) return { ok: false, status: res.status, text: '', finalUrl: res.url, contentType: '' };
      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      const text = await res.text();
      return { ok: true, status: res.status, text, finalUrl: res.url || url, contentType };
    } catch (err) {
      lastErr = err?.message || String(err);
      if (attempt < retries) await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
    } finally {
      clearTimeout(t);
    }
  }
  return { ok: false, status: 0, text: '', finalUrl: url, contentType: '', error: lastErr };
}

function shouldKeepUrl(urlStr, allowedHost, pathPrefix, excludePatterns) {
  try {
    const u = new URL(urlStr);
    if (u.hostname !== allowedHost) return false;
    if (pathPrefix && !u.pathname.startsWith(pathPrefix)) return false;
    if (/\.(png|jpe?g|gif|webp|svg|ico|pdf|zip|tar|gz|mp4|mp3|css|js|json|xml|woff2?)$/i.test(u.pathname)) {
      return false;
    }
    for (const pat of excludePatterns) {
      if (pat && urlStr.includes(pat)) return false;
    }
    return true;
  } catch {
    return false;
  }
}

async function discoverFromSitemap(rootUrl, allowedHost, pathPrefix, excludePatterns, maxUrls) {
  const origin = new URL(rootUrl).origin;
  const sitemapCandidates = [`${origin}/sitemap.xml`];

  // Also check robots.txt for custom Sitemap directives
  const robots = await fetchText(`${origin}/robots.txt`, 8000);
  if (robots.ok && robots.text) {
    for (const line of robots.text.split(/\r?\n/)) {
      const m = /^sitemap:\s*(\S+)/i.exec(line.trim());
      if (m && !sitemapCandidates.includes(m[1])) sitemapCandidates.push(m[1]);
    }
  }

  const found = [];
  const visitedSitemaps = new Set();

  while (sitemapCandidates.length && found.length < maxUrls * 2) {
    const smUrl = sitemapCandidates.shift();
    if (!smUrl || visitedSitemaps.has(smUrl)) continue;
    visitedSitemaps.add(smUrl);

    const res = await fetchText(smUrl, 12000);
    if (!res.ok || !res.text) continue;
    const { urls, sitemapIndexes } = parseSitemapUrls(res.text);
    for (const idxUrl of sitemapIndexes.slice(0, 6)) {
      if (!visitedSitemaps.has(idxUrl)) sitemapCandidates.push(idxUrl);
    }
    for (const raw of urls) {
      const norm = normalizeUrl(raw);
      if (norm && shouldKeepUrl(norm, allowedHost, pathPrefix, excludePatterns)) {
        found.push(norm);
        if (found.length >= maxUrls * 2) break;
      }
    }
  }
  return [...new Set(found)];
}

async function safeCharge(eventName, count = 1) {
  try {
    await Actor.charge({ eventName, count });
  } catch (err) {
    log.debug(`Charge skipped (${eventName}): ${err?.message || err}`);
  }
}

await Actor.main(async () => {
  const input = (await Actor.getInput()) || {};
  const rawStarts = Array.isArray(input.startUrls) ? input.startUrls : [];
  const startUrls = rawStarts
    .map((x) => (typeof x === 'string' ? x : x?.url))
    .map((u) => normalizeUrl(u))
    .filter(Boolean);

  if (!startUrls.length) {
    throw new Error('Input "startUrls" must contain at least one valid documentation URL.');
  }

  const useSitemap = input.useSitemap !== false;
  const excludePatterns = Array.isArray(input.excludePatterns)
    ? input.excludePatterns
    : ['/blog/', '/changelog', '/search', '/tags/', '?page='];
  const maxPages = Math.min(2000, Math.max(1, Number(input.maxPages || 50)));
  const outputMode = ['chunks', 'pages', 'both'].includes(input.outputMode) ? input.outputMode : 'chunks';
  const maxChunkTokens = Math.min(4000, Math.max(100, Number(input.maxChunkTokens || 600)));
  const chunkOverlapTokens = Math.min(500, Math.max(0, Number(input.chunkOverlapTokens ?? 60)));
  const onlyChanged = Boolean(input.onlyChangedSinceLastRun);
  const stateStoreName = String(input.stateStoreName || 'docs-rag-hashes').trim() || 'docs-rag-hashes';
  const generateLlmsTxt = input.generateLlmsTxt !== false;
  const concurrency = Math.min(15, Math.max(1, Number(input.concurrency || 5)));

  const firstUrl = new URL(startUrls[0]);
  const allowedHost = firstUrl.hostname;
  let pathPrefix = String(input.includePathPrefix || '').trim();
  if (!pathPrefix && firstUrl.pathname !== '/' && firstUrl.pathname.length > 1) {
    pathPrefix = firstUrl.pathname.replace(/\/+$/, '');
  }

  log.info('Starting Tech Docs RAG & llms.txt extraction', {
    startUrls,
    allowedHost,
    pathPrefix: pathPrefix || '(entire domain)',
    maxPages,
    outputMode,
    onlyChanged,
  });

  // Load incremental SHA-256 hash cache if enabled
  let hashStore = null;
  let previousHashes = {};
  const hashKey = `hashes_${allowedHost.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
  if (onlyChanged) {
    hashStore = await Actor.openKeyValueStore(stateStoreName);
    previousHashes = (await hashStore.getValue(hashKey)) || {};
  }

  // Build initial URL queue
  const queue = [...startUrls];
  const queued = new Set(startUrls);

  if (useSitemap) {
    const smUrls = await discoverFromSitemap(startUrls[0], allowedHost, pathPrefix, excludePatterns, maxPages);
    log.info(`Sitemap discovery found ${smUrls.length} matching URLs`);
    for (const u of smUrls) {
      if (!queued.has(u)) {
        queued.add(u);
        queue.push(u);
      }
    }
  }

  const visited = new Set();
  const extractedPages = [];
  const nextHashes = { ...previousHashes };
  let skippedUnchanged = 0;
  let failedFetches = 0;
  let totalChunksEmitted = 0;

  async function processUrl(url) {
    const res = await fetchText(url);
    if (!res.ok || !res.text) {
      failedFetches += 1;
      return;
    }
    if (res.contentType && !res.contentType.includes('html') && !res.contentType.includes('xml') && !res.contentType.includes('text')) {
      return;
    }

    const page = extractDocPage(res.text, res.finalUrl || url);
    if (!page.markdown || page.wordCount < 15) return;

    // Enqueue newly discovered same-scope links
    for (const link of page.discoveredLinks) {
      if (!queued.has(link) && queued.size < maxPages * 4 && shouldKeepUrl(link, allowedHost, pathPrefix, excludePatterns)) {
        queued.add(link);
        queue.push(link);
      }
    }

    nextHashes[page.url] = page.contentHash;
    if (onlyChanged && previousHashes[page.url] === page.contentHash) {
      skippedUnchanged += 1;
      return;
    }

    extractedPages.push(page);
    await safeCharge('page-extracted', 1);

    const scrapedAt = new Date().toISOString();
    const outItems = [];
    if (outputMode === 'pages' || outputMode === 'both') {
      outItems.push({
        recordType: 'doc_page',
        url: page.url,
        title: page.title,
        description: page.description,
        wordCount: page.wordCount,
        estimatedTokens: page.estimatedTokens,
        contentHash: page.contentHash,
        markdown: page.markdown,
        scrapedAt,
      });
    }
    if (outputMode === 'chunks' || outputMode === 'both') {
      const chunks = chunkMarkdown(page, { maxChunkTokens, chunkOverlapTokens }).map((c) => ({
        ...c,
        scrapedAt,
      }));
      totalChunksEmitted += chunks.length;
      outItems.push(...chunks);
    }

    if (outItems.length) {
      await Actor.pushData(outItems);
    }
  }

  // Concurrent BFS worker pool
  while (queue.length > 0 && extractedPages.length + skippedUnchanged < maxPages) {
    const batch = [];
    while (batch.length < concurrency && queue.length > 0 && visited.size < maxPages * 2) {
      const next = queue.shift();
      if (!next || visited.has(next)) continue;
      visited.add(next);
      batch.push(next);
    }
    if (!batch.length) break;
    await Promise.all(batch.map((u) => processUrl(u)));
  }

  if (hashStore) {
    await hashStore.setValue(hashKey, nextHashes);
  }

  if (generateLlmsTxt && extractedPages.length > 0) {
    const llmsTxt = buildLlmsTxt(startUrls[0], extractedPages);
    const llmsFullTxt = buildLlmsFullTxt(startUrls[0], extractedPages);
    await Actor.setValue('llms.txt', llmsTxt, { contentType: 'text/plain; charset=utf-8' });
    await Actor.setValue('llms-full.txt', llmsFullTxt, { contentType: 'text/plain; charset=utf-8' });
    log.info('Saved llms.txt and llms-full.txt to default Key-Value Store');
  }

  const summary = {
    host: allowedHost,
    pagesVisited: visited.size,
    pagesExtracted: extractedPages.length,
    pagesSkippedUnchanged: skippedUnchanged,
    failedFetches,
    totalChunksEmitted,
    llmsTxtGenerated: generateLlmsTxt && extractedPages.length > 0,
  };
  await Actor.setValue('SUMMARY', summary);
  log.info('Extraction complete', summary);
});
