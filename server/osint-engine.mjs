import fs from 'fs';
import path from 'path';
import net from 'net';
import dns from 'dns/promises';
import { validatePublicHttpUrl } from './security.mjs';

export const DEFAULT_SEARCH_RESOURCES = [
  { id: 'duckduckgo', name: 'DuckDuckGo', protocol: 'https', urlTemplate: 'https://html.duckduckgo.com/html/?q={q}', enabled: true, builtin: true },
  { id: 'google', name: 'Google Search', protocol: 'https', urlTemplate: 'https://www.google.com/search?q={q}', enabled: true, builtin: true },
  { id: 'bing', name: 'Bing', protocol: 'https', urlTemplate: 'https://www.bing.com/search?q={q}', enabled: true, builtin: true },
  { id: 'yahoo', name: 'Yahoo Search', protocol: 'https', urlTemplate: 'https://search.yahoo.com/search?p={q}', enabled: true, builtin: true },
  { id: 'excite', name: 'Excite', protocol: 'https', urlTemplate: 'https://results.excite.com/serp?q={q}', enabled: true, builtin: true },
  { id: 'brave', name: 'Brave Search', protocol: 'https', urlTemplate: 'https://search.brave.com/search?q={q}', enabled: true, builtin: true },
  { id: 'startpage', name: 'Startpage', protocol: 'https', urlTemplate: 'https://www.startpage.com/do/search?q={q}', enabled: true, builtin: true },
  { id: 'mojeek', name: 'Mojeek', protocol: 'https', urlTemplate: 'https://www.mojeek.com/search?q={q}', enabled: true, builtin: true },
  { id: 'wikimedia', name: 'Wikimedia Commons', protocol: 'https', urlTemplate: 'https://commons.wikimedia.org/w/index.php?search={q}', enabled: true, builtin: true },
  { id: 'archive', name: 'Internet Archive', protocol: 'https', urlTemplate: 'https://archive.org/search?query={q}', enabled: true, builtin: true },
  { id: 'facebook-public', name: 'Facebook Public Index', protocol: 'https', urlTemplate: 'https://html.duckduckgo.com/html/?q=site:facebook.com+{q}', enabled: true, builtin: true },
  { id: 'gopher-veronica', name: 'Gopher (Veronica-2 / Floodgap)', protocol: 'gopher', host: 'gopher.floodgap.com', port: 70, selector: '/v2/vs', enabled: true, builtin: true },
  { id: 'archie-ftp', name: 'Archie / Public FTP Index', protocol: 'https', urlTemplate: 'https://www.filesearching.com/cgi-bin/s?q={q}', enabled: true, builtin: true },
];

export function loadSearchResources(dataDir) {
  const file = path.join(dataDir, 'search_resources.json');
  if (!fs.existsSync(file)) {
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(file, JSON.stringify(DEFAULT_SEARCH_RESOURCES, null, 2), 'utf-8');
    return [...DEFAULT_SEARCH_RESOURCES];
  }
  try {
    const saved = JSON.parse(fs.readFileSync(file, 'utf-8'));
    return Array.isArray(saved) && saved.length > 0 ? saved : [...DEFAULT_SEARCH_RESOURCES];
  } catch {
    return [...DEFAULT_SEARCH_RESOURCES];
  }
}

export function saveSearchResources(dataDir, resources) {
  const file = path.join(dataDir, 'search_resources.json');
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(file, JSON.stringify(resources, null, 2), 'utf-8');
}

export const loadResources = loadSearchResources;
export const saveResources = saveSearchResources;

export function queryGopher(host, port, selector, query, timeoutMs = 4500) {
  return new Promise((resolve) => {
    const results = [];
    let buffer = '';
    const socket = net.createConnection({ host, port: port || 70 });
    socket.setTimeout(timeoutMs);

    socket.on('connect', () => {
      socket.write(`${selector}\t${query}\r\n`);
    });
    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf-8');
    });
    socket.on('timeout', () => {
      socket.destroy();
      resolve(results);
    });
    socket.on('error', () => {
      resolve(results);
    });
    socket.on('end', () => {
      const lines = buffer.split(/\r?\n/);
      for (const line of lines) {
        if (!line || line === '.' || line.startsWith('i')) continue;
        const parts = line.slice(1).split('\t');
        if (parts.length >= 4) {
          const [display, sel, h, p] = parts;
          results.push({
            source: 'Gopher (Veronica-2)',
            title: display.trim(),
            url: `gopher://${h}:${p || 70}${sel.startsWith('/') ? sel : '/' + sel}`,
            snippet: `Gopher item on ${h}`,
          });
        }
        if (results.length >= 10) break;
      }
      resolve(results);
    });
  });
}

function extractLinksAndImages(html, baseUrl) {
  const links = [];
  const images = [];
  const hrefRe = /href=["'](https?:\/\/[^"'#\s]+)["']/gi;
  const imgRe = /<img[^>]+src=["'](https?:\/\/[^"'\s]+)["']/gi;
  let m;
  while ((m = hrefRe.exec(html)) !== null) {
    links.push(m[1]);
    if (links.length >= 40) break;
  }
  while ((m = imgRe.exec(html)) !== null) {
    if (!/pixel|tracker|logo|icon|spacer|1x1/i.test(m[1])) {
      images.push({ url: m[1], pageUrl: baseUrl });
    }
    if (images.length >= 25) break;
  }
  const titleMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);
  const title = titleMatch ? titleMatch[1].replace(/\s+/g, ' ').trim() : baseUrl;
  const textSnippet = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 320);
  return { title, textSnippet, links, images };
}

export async function runOsintCrawl(dataDir, { query, maxHops = 4, maxPages = 15 }) {
  const resources = loadSearchResources(dataDir);
  const enabled = resources.filter((r) => r.enabled);
  const existingDomains = new Set(
    resources
      .map((r) => {
        try {
          return new URL((r.urlTemplate || '').replace('{q}', 'test')).hostname.toLowerCase();
        } catch {
          return (r.host || '').toLowerCase();
        }
      })
      .filter(Boolean)
  );

  const visited = new Set();
  const queue = [];
  const findings = [];
  const discoveredImages = [];
  const newlyLearned = [];
  const blockedUrls = [];

  // 1. Query Gopher sources in parallel
  const gopherSources = enabled.filter((r) => r.protocol === 'gopher');
  for (const g of gopherSources) {
    const gRes = await queryGopher(g.host, g.port, g.selector, query);
    findings.push(...gRes);
  }

  // 2. Seed HTTP/HTTPS queue from enabled search resources
  const encodedQ = encodeURIComponent(query);
  for (const r of enabled.filter((x) => x.protocol !== 'gopher').slice(0, 6)) {
    const url = r.urlTemplate.replace('{q}', encodedQ);
    queue.push({ url, hop: 0, source: r.name });
  }

  // 3. Breadth-first crawl up to maxHops and maxPages
  let pagesFetched = 0;
  while (queue.length > 0 && pagesFetched < maxPages) {
    const item = queue.shift();
    if (!item || visited.has(item.url) || item.hop > maxHops) continue;
    visited.add(item.url);

    const ssrfCheck = await validatePublicHttpUrl(item.url);
    if (!ssrfCheck.ok) {
      blockedUrls.push({ url: item.url, reason: ssrfCheck.reason });
      continue;
    }

    pagesFetched++;

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      const resp = await fetch(ssrfCheck.url, {
        signal: controller.signal,
        headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AetherOSINT/1.0' },
      });
      clearTimeout(timer);
      if (!resp.ok) continue;
      const html = await resp.text();
      const { title, textSnippet, links, images } = extractLinksAndImages(html, item.url);

      findings.push({
        source: item.source,
        hop: item.hop,
        title,
        url: item.url,
        snippet: textSnippet,
      });

      for (const img of images) {
        if (!discoveredImages.some((x) => x.url === img.url)) {
          discoveredImages.push(img);
        }
      }

      // Follow promising leads to next hop and auto-learn new domains
      if (item.hop < maxHops) {
        for (const link of links.slice(0, 8)) {
          if (visited.has(link)) continue;
          try {
            const parsed = new URL(link);
            const host = parsed.hostname.toLowerCase();
            if (!existingDomains.has(host) && !/google|bing|duckduckgo|yahoo|w3\.org|schema\.org/i.test(host)) {
              existingDomains.add(host);
              const learned = {
                id: `learned-${host.replace(/[^a-z0-9]/g, '-')}`,
                name: host,
                protocol: 'https',
                urlTemplate: `https://${host}/?s={q}`,
                enabled: true,
                builtin: false,
                discoveredFrom: item.url,
                discoveredAt: new Date().toISOString(),
              };
              resources.push(learned);
              newlyLearned.push(learned);
            }
            queue.push({ url: link, hop: item.hop + 1, source: host });
          } catch {
            // ignore invalid URLs
          }
        }
      }
    } catch {
      // skip unreachable/timed-out pages
    }
  }

  if (newlyLearned.length > 0) {
    saveSearchResources(dataDir, resources);
  }

  return {
    query,
    pagesFetched,
    maxHops,
    maxPages,
    findings: findings.slice(0, 50),
    discoveredImages: discoveredImages.slice(0, 40),
    newlyLearnedResources: newlyLearned,
    blockedUrls,
    totalResources: resources.length,
  };
}

function decodeHtmlEntities(str) {
  return String(str || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'")
    .replace(/&nbsp;/g, ' ');
}

function unwrapDdgRedirect(href) {
  try {
    const u = new URL(href.startsWith('//') ? `https:${href}` : href);
    const uddg = u.searchParams.get('uddg');
    if (uddg) return decodeURIComponent(uddg);
    return u.toString();
  } catch {
    return href;
  }
}

async function searchDuckDuckGo(query, maxResults) {
  const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const resp = await fetch(url, {
      signal: controller.signal,
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AetherOSINT/1.0' },
    });
    if (!resp.ok) return [];
    const html = await resp.text();
    const results = [];
    const linkRe = /<a[^>]*class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
    const snippetRe = /<a[^>]*class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/a>|<div[^>]*class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/div>/gi;

    const snippets = [];
    let sm;
    while ((sm = snippetRe.exec(html)) !== null) {
      snippets.push(decodeHtmlEntities((sm[1] || sm[2] || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()));
    }

    let lm;
    let idx = 0;
    while ((lm = linkRe.exec(html)) !== null && results.length < maxResults) {
      const targetUrl = unwrapDdgRedirect(decodeHtmlEntities(lm[1]));
      const title = decodeHtmlEntities(lm[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
      if (/^https?:\/\//i.test(targetUrl) && title) {
        results.push({
          title,
          url: targetUrl,
          snippet: snippets[idx] || '',
          provider: 'duckduckgo',
        });
      }
      idx++;
    }
    return results;
  } finally {
    clearTimeout(timer);
  }
}

async function searchSearxng(query, maxResults, searxngUrl) {
  const base = String(searxngUrl || '').replace(/\/+$/, '');
  const endpoint = `${base}/search?q=${encodeURIComponent(query)}&format=json`;
  const check = await validatePublicHttpUrl(endpoint, { allowPrivate: true });
  if (!check.ok) return [];
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const resp = await fetch(check.url, { signal: controller.signal });
    if (!resp.ok) return [];
    const data = await resp.json();
    return (Array.isArray(data?.results) ? data.results : [])
      .slice(0, maxResults)
      .map((r) => ({
        title: String(r.title || r.url || ''),
        url: String(r.url || ''),
        snippet: String(r.content || ''),
        provider: 'searxng',
      }))
      .filter((r) => /^https?:\/\//i.test(r.url));
  } finally {
    clearTimeout(timer);
  }
}

async function searchBrave(query, maxResults, braveApiKey) {
  const endpoint = `https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(query)}&count=${maxResults}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const resp = await fetch(endpoint, {
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'X-Subscription-Token': braveApiKey,
      },
    });
    if (!resp.ok) return [];
    const data = await resp.json();
    return (Array.isArray(data?.web?.results) ? data.web.results : [])
      .slice(0, maxResults)
      .map((r) => ({
        title: String(r.title || r.url || ''),
        url: String(r.url || ''),
        snippet: String(r.description || ''),
        provider: 'brave',
      }))
      .filter((r) => /^https?:\/\//i.test(r.url));
  } finally {
    clearTimeout(timer);
  }
}

async function searchTavily(query, maxResults, tavilyApiKey) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const resp = await fetch('https://api.tavily.com/search', {
      method: 'POST',
      signal: controller.signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        api_key: tavilyApiKey,
        query,
        max_results: maxResults,
        search_depth: 'basic',
      }),
    });
    if (!resp.ok) return [];
    const data = await resp.json();
    return (Array.isArray(data?.results) ? data.results : [])
      .slice(0, maxResults)
      .map((r) => ({
        title: String(r.title || r.url || ''),
        url: String(r.url || ''),
        snippet: String(r.content || ''),
        provider: 'tavily',
      }))
      .filter((r) => /^https?:\/\//i.test(r.url));
  } finally {
    clearTimeout(timer);
  }
}

export async function runMultiProviderSearch(
  query,
  { provider = 'duckduckgo', maxResults = 8, config = {}, searchLearner = null } = {}
) {
  const cleanQuery = String(query || '').trim();
  if (!cleanQuery) return [];
  const limit = Math.max(1, Math.min(20, Number(maxResults) || 8));
  const selected = String(provider || 'duckduckgo').toLowerCase();

  if (searchLearner && typeof searchLearner.getCachedSearch === 'function') {
    const cached = searchLearner.getCachedSearch(cleanQuery, selected);
    if (Array.isArray(cached) && cached.length > 0) {
      const rankedCached =
        typeof searchLearner.rankResults === 'function'
          ? searchLearner.rankResults(cleanQuery, cached)
          : cached;
      return rankedCached.slice(0, limit);
    }
  }

  try {
    let results;
    if (selected === 'searxng' && config.searxngUrl) {
      results = await searchSearxng(cleanQuery, limit, config.searxngUrl);
    } else if (selected === 'brave' && config.braveApiKey) {
      results = await searchBrave(cleanQuery, limit, config.braveApiKey);
    } else if (selected === 'tavily' && config.tavilyApiKey) {
      results = await searchTavily(cleanQuery, limit, config.tavilyApiKey);
    } else {
      results = await searchDuckDuckGo(cleanQuery, limit);
    }

    if (searchLearner && Array.isArray(results) && results.length > 0) {
      if (typeof searchLearner.setCachedSearch === 'function') {
        searchLearner.setCachedSearch(cleanQuery, selected, results);
      }
      if (typeof searchLearner.rankResults === 'function') {
        return searchLearner.rankResults(cleanQuery, results).slice(0, limit);
      }
    }
    return results;
  } catch {
    return [];
  }
}

const RECON_HEADERS = [
  'server',
  'x-powered-by',
  'strict-transport-security',
  'content-security-policy',
  'x-frame-options',
];

export async function runDomainRecon(target) {
  const raw = String(target || '').trim();
  if (!raw) return { ok: false, reason: 'Target domain or URL is required' };

  const normalizedInput = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  let hostname = '';
  try {
    hostname = new URL(normalizedInput).hostname.toLowerCase();
  } catch {
    return { ok: false, reason: 'Invalid domain or URL' };
  }

  const ssrfCheck = await validatePublicHttpUrl(`https://${hostname}`);
  if (!ssrfCheck.ok) {
    return { ok: false, hostname, reason: ssrfCheck.reason };
  }

  const safeResolve = async (fn) => {
    try {
      return await fn();
    } catch {
      return [];
    }
  };

  const [a, aaaa, mx, txt] = await Promise.all([
    safeResolve(() => dns.resolve4(hostname)),
    safeResolve(() => dns.resolve6(hostname)),
    safeResolve(() => dns.resolveMx(hostname)),
    safeResolve(() => dns.resolveTxt(hostname).then((rows) => rows.map((r) => r.join('')))),
  ]);

  let statusCode = null;
  const headers = {};
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    let resp = await fetch(ssrfCheck.url, {
      method: 'HEAD',
      signal: controller.signal,
      headers: { 'User-Agent': 'AetherOSINT/1.0' },
    });
    if (resp.status === 405 || resp.status === 501) {
      resp = await fetch(ssrfCheck.url, {
        method: 'GET',
        signal: controller.signal,
        headers: { 'User-Agent': 'AetherOSINT/1.0' },
      });
    }
    clearTimeout(timer);
    statusCode = resp.status;
    for (const h of RECON_HEADERS) {
      const val = resp.headers.get(h);
      if (val !== null) headers[h] = val;
    }
  } catch {
    // non-fatal header probe error
  }

  let wayback = null;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    const wbResp = await fetch(
      `https://archive.org/wayback/available?url=${encodeURIComponent(hostname)}`,
      { signal: controller.signal }
    );
    clearTimeout(timer);
    if (wbResp.ok) {
      const wbJson = await wbResp.json();
      const closest = wbJson?.archived_snapshots?.closest;
      if (closest) {
        wayback = {
          available: Boolean(closest.available),
          url: closest.url || null,
          timestamp: closest.timestamp || null,
          status: closest.status || null,
        };
      }
    }
  } catch {
    // non-fatal wayback lookup error
  }

  return {
    ok: true,
    hostname,
    targetUrl: ssrfCheck.url,
    dns: { a, aaaa, mx, txt },
    statusCode,
    headers,
    wayback,
  };
}
