import assert from 'node:assert/strict';
import {
  buildLlmsFullTxt,
  buildLlmsTxt,
  chunkMarkdown,
  extractDocPage,
  normalizeUrl,
  parseSitemapUrls,
} from '../src/extractor.js';

const sampleHtml = `
<!doctype html>
<html>
<head>
  <title>Authentication | Demo Docs</title>
  <meta name="description" content="How to authenticate API requests with Bearer tokens." />
</head>
<body>
  <nav><a href="/docs/intro">Intro</a><a href="/docs/auth">Auth</a></nav>
  <main>
    <article class="markdown">
      <h1>API Authentication</h1>
      <p>Use an API key in the <code>Authorization</code> header for all requests.</p>
      <h2>Bearer Token Example</h2>
      <p>Here is a minimal <strong>Node.js</strong> example:</p>
      <pre data-language="javascript"><code class="language-js">const res = await fetch('https://api.example.com/v1/items', {
  headers: { Authorization: 'Bearer YOUR_KEY' }
});</code></pre>
      <h2>Rate Limits</h2>
      <table>
        <tr><th>Plan</th><th>Requests/min</th></tr>
        <tr><td>Free</td><td>60</td></tr>
        <tr><td>Pro</td><td>600</td></tr>
      </table>
      <button aria-label="Copy code">Copy</button>
    </article>
  </main>
  <footer>Copyright 2026 Demo</footer>
</body>
</html>
`;

const page = extractDocPage(sampleHtml, 'https://docs.example.com/docs/auth');
assert.equal(page.title, 'API Authentication');
assert.ok(page.markdown.includes('```js\nconst res = await fetch'), 'Code block with lang must be preserved');
assert.ok(page.markdown.includes('| Plan | Requests/min |'), 'Markdown table must be preserved');
assert.ok(!page.markdown.includes('Copyright 2026'), 'Footer must be stripped');
assert.ok(!page.markdown.includes('Copy code'), 'Copy button must be stripped');
assert.ok(page.discoveredLinks.includes('https://docs.example.com/docs/intro'), 'Relative links must resolve');

const chunks = chunkMarkdown(page, { maxChunkTokens: 80, chunkOverlapTokens: 15 });
assert.ok(chunks.length >= 2, `Expected multiple heading-aware chunks, got ${chunks.length}`);
assert.ok(chunks.some((c) => c.headingBreadcrumb.includes('Bearer Token Example')), 'Heading breadcrumb missing');
assert.ok(chunks.every((c) => c.contentHash.length === 64), 'SHA-256 hash missing');

const llms = buildLlmsTxt('https://docs.example.com/docs', [page]);
assert.ok(llms.includes('- [API Authentication](https://docs.example.com/docs/auth): How to authenticate'));
const llmsFull = buildLlmsFullTxt('https://docs.example.com/docs', [page]);
assert.ok(llmsFull.includes('Source: https://docs.example.com/docs/auth'));

const sm = parseSitemapUrls(`<urlset><url><loc>https://docs.example.com/docs/a</loc></url><url><loc>https://docs.example.com/docs/b</loc></url></urlset>`);
assert.equal(sm.urls.length, 2);
assert.equal(normalizeUrl('https://docs.example.com/docs/auth/?utm_source=x#top'), 'https://docs.example.com/docs/auth');

console.log(`[PASS] Actor 2 unit tests passed (${chunks.length} RAG chunks, hash=${page.contentHash.slice(0, 12)})`);

// Live smoke test on a real public docs page (no headless browser!)
const liveUrl = 'https://docs.python.org/3/library/json.html';
const res = await fetch(liveUrl, { headers: { 'User-Agent': 'Mozilla/5.0' } });
assert.equal(res.status, 200, `Live fetch status=${res.status}`);
const livePage = extractDocPage(await res.text(), liveUrl);
const liveChunks = chunkMarkdown(livePage, { maxChunkTokens: 500, chunkOverlapTokens: 50 });
assert.ok(livePage.wordCount > 500, `Live extracted words=${livePage.wordCount}`);
assert.ok(liveChunks.length >= 5, `Live chunks=${liveChunks.length}`);
console.log(`[PASS] Actor 2 LIVE smoke test (${liveUrl}): words=${livePage.wordCount}, chunks=${liveChunks.length}, hash=${livePage.contentHash.slice(0, 12)}`);
