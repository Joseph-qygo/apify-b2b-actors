import crypto from 'node:crypto';
import * as cheerio from 'cheerio';

const CONTENT_SELECTORS = [
  '.sl-markdown-content', // Astro Starlight
  '.vp-doc',              // VitePress
  '.md-content article',  // MkDocs Material
  '#content-area',        // Mintlify
  'article .markdown',    // Docusaurus
  '.theme-doc-markdown',  // Docusaurus v2/v3
  'div[role="main"] .document', // Sphinx / ReadTheDocs
  '.rst-content',         // ReadTheDocs
  'article',
  'main',
  '[role="main"]',
  'body',
];

const JUNK_SELECTORS = [
  'script', 'style', 'noscript', 'svg', 'iframe', 'canvas', 'template',
  'nav', 'header', 'footer', 'aside',
  '[role="navigation"]', '[role="banner"]', '[role="contentinfo"]', '[role="complementary"]',
  '.breadcrumbs', '.pagination-nav', '.theme-doc-breadcrumbs', '.theme-doc-toc-mobile',
  '.theme-doc-footer', '.table-of-contents', '.toc', '.edit-page', '.feedback',
  '.copy-button', 'button[aria-label*="Copy"]', 'button[title*="Copy"]',
  '.headerlink', '.hash-link', '[aria-hidden="true"]',
];

export function normalizeUrl(rawUrl, baseUrl = null) {
  try {
    const u = baseUrl ? new URL(rawUrl, baseUrl) : new URL(rawUrl);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    u.hash = '';
    // Strip common tracking params
    for (const k of [...u.searchParams.keys()]) {
      if (k.startsWith('utm_') || k === 'ref' || k === 'fbclid' || k === 'gclid') {
        u.searchParams.delete(k);
      }
    }
    let href = u.toString();
    if (href.endsWith('/') && u.pathname !== '/') {
      href = href.slice(0, -1);
    }
    return href;
  } catch {
    return null;
  }
}

export function sha256(text) {
  return crypto.createHash('sha256').update(String(text || ''), 'utf8').digest('hex');
}

export function estimateTokens(text) {
  return Math.max(1, Math.ceil(String(text || '').length / 4));
}

function tableToMarkdown($, tableEl) {
  const rows = [];
  $(tableEl).find('tr').each((_, tr) => {
    const cells = [];
    $(tr).find('th, td').each((__, cell) => {
      const txt = nodeToMarkdown($, cell).replace(/\n+/g, ' ').replace(/\|/g, '\\|').trim();
      cells.push(txt);
    });
    if (cells.length) rows.push(cells);
  });
  if (!rows.length) return '';
  const cols = Math.max(...rows.map((r) => r.length));
  const padded = rows.map((r) => {
    while (r.length < cols) r.push('');
    return r;
  });
  const head = `| ${padded[0].join(' | ')} |`;
  const sep = `| ${padded[0].map(() => '---').join(' | ')} |`;
  const body = padded.slice(1).map((r) => `| ${r.join(' | ')} |`);
  return `\n\n${[head, sep, ...body].join('\n')}\n\n`;
}

function extractCodeLang($, preEl, codeEl) {
  const candidates = [
    $(codeEl).attr('class') || '',
    $(preEl).attr('class') || '',
    $(preEl).attr('data-language') || '',
    $(codeEl).attr('data-language') || '',
  ].join(' ');
  const m = /(?:language|lang|prism|brush)-([a-zA-Z0-9_+#-]+)/i.exec(candidates);
  if (m) return m[1].toLowerCase();
  const dataLang = ($(preEl).attr('data-language') || $(codeEl).attr('data-language') || '').trim().toLowerCase();
  if (/^[a-z0-9_+#-]{1,20}$/.test(dataLang)) return dataLang;
  return '';
}

function childrenToMd($, el, pageUrl) {
  return $(el).contents().toArray().map((child) => nodeToMarkdown($, child, pageUrl)).join('');
}

function nodeToMarkdown($, node, pageUrl) {
  if (!node) return '';
  if (node.type === 'text') {
    return (node.data || '').replace(/[ \t]+/g, ' ');
  }
  if (node.type !== 'tag') return '';

  const tag = node.name.toLowerCase();
  if (tag === 'script' || tag === 'style' || tag === 'svg' || tag === 'button' || tag === 'noscript') {
    return '';
  }

  if (tag === 'pre') {
    const codeEl = $(node).find('code').first();
    const target = codeEl.length ? codeEl[0] : node;
    const lang = extractCodeLang($, node, target);
    const rawCode = $(target).text().replace(/^\n+|\n+$/g, '');
    if (!rawCode) return '';
    return `\n\n\`\`\`${lang}\n${rawCode}\n\`\`\`\n\n`;
  }

  if (tag === 'code') {
    if ($(node).closest('pre').length) return $(node).text();
    const txt = $(node).text().trim();
    return txt ? `\`${txt.replace(/`/g, '\\`')}\`` : '';
  }

  if (tag === 'br') return '\n';
  if (tag === 'hr') return '\n\n---\n\n';

  if (/^h[1-6]$/.test(tag)) {
    const level = Number(tag[1]);
    const inner = childrenToMd($, node, pageUrl).replace(/\s+/g, ' ').trim();
    return inner ? `\n\n${'#'.repeat(level)} ${inner}\n\n` : '';
  }

  if (tag === 'strong' || tag === 'b') {
    const inner = childrenToMd($, node, pageUrl).trim();
    return inner ? `**${inner}**` : '';
  }

  if (tag === 'em' || tag === 'i') {
    const inner = childrenToMd($, node, pageUrl).trim();
    return inner ? `*${inner}*` : '';
  }

  if (tag === 'a') {
    const href = $(node).attr('href') || '';
    const label = childrenToMd($, node, pageUrl).replace(/\s+/g, ' ').trim();
    if (!label) return '';
    if (!href || href.startsWith('#') || href.startsWith('javascript:')) return label;
    const abs = normalizeUrl(href, pageUrl);
    return abs ? `[${label}](${abs})` : label;
  }

  if (tag === 'blockquote') {
    const inner = childrenToMd($, node, pageUrl).trim();
    if (!inner) return '';
    return `\n\n${inner.split('\n').map((l) => `> ${l}`).join('\n')}\n\n`;
  }

  if (tag === 'table') {
    return tableToMarkdown($, node);
  }

  if (tag === 'ul') {
    const items = $(node).children('li').toArray()
      .map((li) => childrenToMd($, li, pageUrl).trim().replace(/\n+/g, '\n  '))
      .filter(Boolean)
      .map((txt) => `- ${txt}`);
    return items.length ? `\n\n${items.join('\n')}\n\n` : '';
  }

  if (tag === 'ol') {
    const items = $(node).children('li').toArray()
      .map((li) => childrenToMd($, li, pageUrl).trim().replace(/\n+/g, '\n   '))
      .filter(Boolean)
      .map((txt, idx) => `${idx + 1}. ${txt}`);
    return items.length ? `\n\n${items.join('\n')}\n\n` : '';
  }

  if (tag === 'p') {
    const inner = childrenToMd($, node, pageUrl).trim();
    return inner ? `\n\n${inner}\n\n` : '';
  }

  if (tag === 'div' || tag === 'section' || tag === 'article' || tag === 'main') {
    const inner = childrenToMd($, node, pageUrl);
    return inner.trim() ? `\n${inner}\n` : '';
  }

  return childrenToMd($, node, pageUrl);
}

export function extractDocPage(html, pageUrl) {
  const $ = cheerio.load(html);

  // Discover internal links BEFORE stripping navigation so crawler finds sibling doc pages
  const discoveredLinks = [];
  $('a[href]').each((_, a) => {
    const href = $(a).attr('href');
    if (!href || href.startsWith('#') || href.startsWith('mailto:') || href.startsWith('javascript:')) return;
    const abs = normalizeUrl(href, pageUrl);
    if (abs) discoveredLinks.push(abs);
  });

  const metaDescription = (
    $('meta[name="description"]').attr('content') ||
    $('meta[property="og:description"]').attr('content') ||
    ''
  ).trim();

  const rawTitle = (
    $('h1').first().text().trim() ||
    $('title').first().text().trim() ||
    pageUrl
  ).replace(/\s+/g, ' ');

  // Pick best main content container
  let container = null;
  for (const sel of CONTENT_SELECTORS) {
    const el = $(sel).first();
    if (el.length && el.text().trim().length >= 80) {
      container = el.clone();
      break;
    }
  }
  if (!container) {
    container = $('body').clone();
  }

  // Strip navigation/chrome/scripts inside chosen container
  for (const junk of JUNK_SELECTORS) {
    container.find(junk).remove();
  }

  const rawMd = nodeToMarkdown($, container[0], pageUrl);
  const markdown = rawMd
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  const contentHash = sha256(markdown);
  const wordCount = markdown ? markdown.split(/\s+/).filter(Boolean).length : 0;

  return {
    url: pageUrl,
    title: rawTitle,
    description: metaDescription,
    markdown,
    contentHash,
    wordCount,
    estimatedTokens: estimateTokens(markdown),
    discoveredLinks: [...new Set(discoveredLinks)],
  };
}

/**
 * Split clean Markdown into heading-aware, code-block-preserving RAG chunks.
 */
export function chunkMarkdown(page, { maxChunkTokens = 600, chunkOverlapTokens = 60 } = {}) {
  const maxChars = Math.max(400, maxChunkTokens * 4);
  const overlapChars = Math.min(Math.floor(maxChars / 2), Math.max(0, chunkOverlapTokens * 4));

  // Parse into logical blocks keeping fenced code blocks atomic
  const lines = String(page.markdown || '').split('\n');
  const sections = [];
  let headingStack = [];
  let curBlocks = [];
  let buf = [];
  let inCode = false;

  const flushBuf = () => {
    const txt = buf.join('\n').trim();
    if (txt) curBlocks.push(txt);
    buf = [];
  };

  const flushSection = () => {
    flushBuf();
    if (curBlocks.length) {
      sections.push({
        headingPath: headingStack.map((h) => h.text),
        blocks: curBlocks,
      });
      curBlocks = [];
    }
  };

  for (const line of lines) {
    if (/^```/.test(line.trim())) {
      if (!inCode) {
        flushBuf();
        inCode = true;
        buf.push(line);
      } else {
        buf.push(line);
        flushBuf();
        inCode = false;
      }
      continue;
    }

    if (inCode) {
      buf.push(line);
      continue;
    }

    const hm = /^(#{1,6})\s+(.+)$/.exec(line.trim());
    if (hm) {
      flushSection();
      const level = hm[1].length;
      const text = hm[2].trim();
      headingStack = headingStack.filter((h) => h.level < level);
      headingStack.push({ level, text });
      curBlocks.push(`${'#'.repeat(level)} ${text}`);
      continue;
    }

    if (line.trim() === '') {
      flushBuf();
    } else {
      buf.push(line);
    }
  }
  flushSection();

  const rawChunks = [];
  for (const sec of sections) {
    let cur = '';
    for (const blk of sec.blocks) {
      if (!cur) {
        cur = blk;
      } else if (cur.length + 2 + blk.length <= maxChars) {
        cur = `${cur}\n\n${blk}`;
      } else {
        rawChunks.push({ headingPath: sec.headingPath, text: cur });
        const tail = overlapChars > 0 && !cur.endsWith('```') ? cur.slice(-overlapChars).trim() : '';
        cur = tail && (tail.length + 2 + blk.length <= maxChars) ? `${tail}\n\n${blk}` : blk;
      }
    }
    if (cur) rawChunks.push({ headingPath: sec.headingPath, text: cur });
  }

  const totalChunks = rawChunks.length;
  return rawChunks.map((c, idx) => ({
    recordType: 'rag_chunk',
    url: page.url,
    pageTitle: page.title,
    headingPath: c.headingPath,
    headingBreadcrumb: c.headingPath.join(' > ') || page.title,
    chunkIndex: idx,
    totalChunks,
    estimatedTokens: estimateTokens(c.text),
    contentHash: sha256(c.text),
    pageContentHash: page.contentHash,
    text: c.text,
  }));
}

export function buildLlmsTxt(rootUrl, pages) {
  let host = rootUrl;
  try { host = new URL(rootUrl).hostname; } catch {}
  const lines = [
    `# ${host} Documentation`,
    '',
    `> Extracted clean documentation index generated by Tech Docs to RAG Chunks & llms.txt Extractor.`,
    '',
    '## Documentation Pages',
    '',
  ];
  for (const p of pages) {
    const desc = p.description || p.markdown.replace(/[#*`>\n]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 140);
    lines.push(`- [${p.title}](${p.url})${desc ? `: ${desc}` : ''}`);
  }
  return lines.join('\n') + '\n';
}

export function buildLlmsFullTxt(rootUrl, pages) {
  let host = rootUrl;
  try { host = new URL(rootUrl).hostname; } catch {}
  const sections = [
    `# ${host} Full Documentation`,
    '',
    `> Total pages: ${pages.length}`,
    '',
  ];
  for (const p of pages) {
    sections.push(`---\n\n# ${p.title}\nSource: ${p.url}\n\n${p.markdown}\n`);
  }
  return sections.join('\n');
}

export function parseSitemapUrls(xmlText) {
  const urls = [];
  const sitemapIndexes = [];
  const isIndex = /<sitemapindex[\s>]/i.test(xmlText);
  const re = /<loc>\s*([^<]+?)\s*<\/loc>/gi;
  let m;
  while ((m = re.exec(xmlText)) !== null) {
    const loc = m[1].trim().replace(/&amp;/g, '&');
    if (isIndex) sitemapIndexes.push(loc);
    else urls.push(loc);
  }
  return { urls, sitemapIndexes };
}
