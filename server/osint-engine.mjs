import fs from 'fs';
import path from 'path';
import net from 'net';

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
    pagesFetched++;

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      const resp = await fetch(item.url, {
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
    totalResources: resources.length,
  };
}
