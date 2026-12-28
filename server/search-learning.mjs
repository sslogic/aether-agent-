/**
 * Search Learning, Ranking & TTL Cache Engine
 *
 * Tracks learned domain/source reputation scores (success rate, citation rate,
 * user upvote/downvote feedback), query-to-source associations, and a bounded
 * TTL search result cache. Zero external dependencies.
 */

const DEFAULT_TTL_MS = 15 * 60 * 1000; // 15 minutes
const NEWS_TTL_MS = 5 * 60 * 1000; // 5 minutes for time-sensitive queries
const MAX_CACHE_ENTRIES = 200;
const MAX_DOMAINS = 500;
const MAX_QUERY_TERMS = 500;
const MAX_DOMAINS_PER_TERM = 25;

const STOPWORDS = new Set([
  'the', 'and', 'for', 'that', 'with', 'from', 'this', 'are', 'was', 'were',
  'what', 'when', 'where', 'which', 'who', 'why', 'how', 'about', 'into',
  'over', 'after', 'before', 'between', 'under', 'above', 'your', 'their',
  'have', 'has', 'had', 'not', 'but', 'can', 'will', 'just', 'than', 'then',
]);

const NEWS_HINTS = new Set([
  'news', 'headlines', 'breaking', 'latest', 'today', 'yesterday', 'current',
]);

const OFFICIAL_DOMAIN_RE = /\.(?:gov|edu|mil)$|(?:docs\.|developer\.|arxiv\.org|nih\.gov|who\.int|w3\.org|ietf\.org)/i;
const TRUSTED_PRIMARY_DOMAINS = new Set([
  'apnews.com', 'reuters.com', 'bbc.com', 'theguardian.com', 'dw.com',
  'euronews.com', 'nature.com', 'sciencedirect.com', 'ieee.org', 'acm.org',
  'github.com', 'wikipedia.org',
]);
const LOW_VALUE_DOMAINS = new Set([
  'facebook.com', 'msn.com', 'yahoo.com', 'sports.yahoo.com',
]);

export const LOW_QUALITY_MARKERS = [
  'insufficient to',
  'content is insufficient',
  'no substantive data',
  'does not contain',
  'not relevant to',
  'no relevant information',
  'unable to extract',
  'completely unrelated',
  'boilerplate',
  'footer text',
  'cookie consent',
  'cookie banner',
  'cookie notice',
  'copyright notice',
  'copyright footer',
  'all rights reserved',
];

export function isLowQualitySnippet(text) {
  if (typeof text !== 'string' || !text.trim()) return true;
  const low = text.toLowerCase().trim();
  if (low === '(no content)' || low === 'no content' || low === '(no relevant content)') {
    return true;
  }
  return LOW_QUALITY_MARKERS.some((marker) => low.includes(marker));
}

function normalizeDomain(domainOrUrl) {
  if (!domainOrUrl || typeof domainOrUrl !== 'string') return '';
  const trimmed = domainOrUrl.trim().toLowerCase();
  if (!trimmed) return '';
  try {
    const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    return new URL(withProto).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return trimmed.replace(/^www\./, '').split('/')[0];
  }
}

function tokenizeQuery(query) {
  const matches = String(query || '').toLowerCase().match(/[a-z0-9]+/g) || [];
  const unique = [];
  for (const token of matches) {
    if (token.length < 2 || STOPWORDS.has(token)) continue;
    if (!unique.includes(token)) unique.push(token);
  }
  return unique.slice(0, 12);
}

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function hasWholeWord(text, term) {
  if (!text || !term) return false;
  return new RegExp(`\\b${escapeRegex(term)}\\b`, 'i').test(text);
}

function computeRecencyScore(dateValue) {
  if (!dateValue) return 0;
  const parsed = Date.parse(String(dateValue));
  if (Number.isNaN(parsed)) return 0;
  const daysOld = (Date.now() - parsed) / (1000 * 60 * 60 * 24);
  if (daysOld <= 7) return 1.0;
  if (daysOld >= 30) return 0.0;
  return Math.max(0, (30 - daysOld) / 23);
}

function computeBaseDomainAuthority(domain) {
  if (!domain) return 0.3;
  if (OFFICIAL_DOMAIN_RE.test(domain)) return 1.0;
  if (TRUSTED_PRIMARY_DOMAINS.has(domain)) return 0.9;
  if (LOW_VALUE_DOMAINS.has(domain)) return 0.2;
  if (domain.endsWith('.org')) return 0.7;
  return 0.45;
}

function computeReputationScore(entry) {
  // Bayesian-smoothed score in [0, 1] with neutral prior 0.5
  const total = entry.outcomes || 0;
  const successRate = (entry.successes + 1) / (total + 2);
  const citationRate = (entry.cited + 0.5) / (total + 1);
  const feedbackTotal = (entry.upvotes || 0) + (entry.downvotes || 0);
  const feedbackRate = feedbackTotal > 0
    ? ((entry.upvotes || 0) + 0.5) / (feedbackTotal + 1)
    : 0.5;
  const score = successRate * 0.35 + citationRate * 0.35 + feedbackRate * 0.3;
  return Math.round(Math.max(0, Math.min(1, score)) * 1000) / 1000;
}

function defaultState() {
  return {
    version: 1,
    domains: {},
    queryAssociations: {},
    cache: {},
    metrics: {
      totalOutcomes: 0,
      cacheHits: 0,
      cacheMisses: 0,
    },
    updatedAt: null,
  };
}

function loadState(store) {
  if (!store) return defaultState();
  try {
    let raw = null;
    if (typeof store.getCollection === 'function') {
      raw = store.getCollection('search_learning');
    } else if (typeof store.readJson === 'function') {
      raw = store.readJson('search_learning', null);
    }
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      const base = defaultState();
      return {
        ...base,
        ...raw,
        domains: raw.domains && typeof raw.domains === 'object' ? raw.domains : {},
        queryAssociations:
          raw.queryAssociations && typeof raw.queryAssociations === 'object'
            ? raw.queryAssociations
            : {},
        cache: raw.cache && typeof raw.cache === 'object' ? raw.cache : {},
        metrics: {
          ...base.metrics,
          ...(raw.metrics && typeof raw.metrics === 'object' ? raw.metrics : {}),
        },
      };
    }
  } catch {
    // Fall back to fresh state if storage is unavailable or corrupt
  }
  return defaultState();
}

function saveState(store, state) {
  state.updatedAt = new Date().toISOString();
  if (!store) return;
  try {
    if (typeof store.setCollection === 'function') {
      store.setCollection('search_learning', state);
    } else if (typeof store.writeJson === 'function') {
      store.writeJson('search_learning', state);
    }
  } catch {
    // Do not crash search operations on persistence error
  }
}

function cacheKey(query, provider) {
  const normProvider = String(provider || 'duckduckgo').trim().toLowerCase();
  const normQuery = String(query || '').trim().toLowerCase().replace(/\s+/g, ' ');
  return `${normProvider}::${normQuery}`;
}

export function createSearchLearner(store, { defaultTtlMs = DEFAULT_TTL_MS } = {}) {
  let state = loadState(store);

  function pruneCache(now = Date.now()) {
    const entries = Object.entries(state.cache);
    for (const [k, v] of entries) {
      if (!v || typeof v.expiresAt !== 'number' || v.expiresAt <= now) {
        delete state.cache[k];
      }
    }
    const remaining = Object.entries(state.cache);
    if (remaining.length > MAX_CACHE_ENTRIES) {
      remaining.sort((a, b) => (a[1].cachedAt || 0) - (b[1].cachedAt || 0));
      const excess = remaining.length - MAX_CACHE_ENTRIES;
      for (let i = 0; i < excess; i++) {
        delete state.cache[remaining[i][0]];
      }
    }
  }

  function pruneDomains() {
    const entries = Object.entries(state.domains);
    if (entries.length <= MAX_DOMAINS) return;
    entries.sort((a, b) => {
      const ta = Date.parse(a[1].lastSeenAt || 0) || 0;
      const tb = Date.parse(b[1].lastSeenAt || 0) || 0;
      return ta - tb;
    });
    const excess = entries.length - MAX_DOMAINS;
    for (let i = 0; i < excess; i++) {
      delete state.domains[entries[i][0]];
    }
  }

  function getCachedSearch(query, provider = 'duckduckgo') {
    const key = cacheKey(query, provider);
    const now = Date.now();
    const entry = state.cache[key];
    if (entry && typeof entry.expiresAt === 'number' && entry.expiresAt > now && Array.isArray(entry.results)) {
      state.metrics.cacheHits += 1;
      entry.lastAccessedAt = now;
      return entry.results.map((r) => ({ ...r }));
    }
    if (entry) {
      delete state.cache[key];
    }
    state.metrics.cacheMisses += 1;
    return null;
  }

  function setCachedSearch(query, provider = 'duckduckgo', results = [], { ttlMs } = {}) {
    if (!Array.isArray(results)) return;
    const key = cacheKey(query, provider);
    const now = Date.now();
    const tokens = tokenizeQuery(query);
    const isNews = tokens.some((t) => NEWS_HINTS.has(t));
    const resolvedTtl =
      typeof ttlMs === 'number' && ttlMs > 0
        ? ttlMs
        : isNews
          ? Math.min(defaultTtlMs, NEWS_TTL_MS)
          : defaultTtlMs;

    state.cache[key] = {
      query: String(query || '').trim(),
      provider: String(provider || 'duckduckgo').trim().toLowerCase(),
      results: results.map((r) => ({ ...r })),
      cachedAt: now,
      lastAccessedAt: now,
      expiresAt: now + resolvedTtl,
    };
    pruneCache(now);
    saveState(store, state);
  }

  function recordOutcome({ domain, url, query = '', cited = false, helpful = null, success = true } = {}) {
    const normDomain = normalizeDomain(domain || url);
    if (!normDomain) return null;

    const existing = state.domains[normDomain] || {
      domain: normDomain,
      outcomes: 0,
      successes: 0,
      cited: 0,
      upvotes: 0,
      downvotes: 0,
      reputationScore: 0.5,
      lastSeenAt: null,
    };

    existing.outcomes += 1;
    if (success !== false) existing.successes += 1;
    if (cited === true) existing.cited += 1;
    if (helpful === true) existing.upvotes += 1;
    if (helpful === false) existing.downvotes += 1;
    existing.reputationScore = computeReputationScore(existing);
    existing.lastSeenAt = new Date().toISOString();

    state.domains[normDomain] = existing;
    state.metrics.totalOutcomes += 1;

    // Update query-to-source associations
    const tokens = tokenizeQuery(query);
    const delta =
      (cited === true ? 1 : 0) +
      (helpful === true ? 1.5 : helpful === false ? -1.5 : 0) +
      (success === false ? -0.5 : 0.25);

    if (tokens.length > 0 && delta !== 0) {
      for (const term of tokens) {
        if (!state.queryAssociations[term]) {
          if (Object.keys(state.queryAssociations).length >= MAX_QUERY_TERMS) continue;
          state.queryAssociations[term] = {};
        }
        const assoc = state.queryAssociations[term];
        const prev = Number(assoc[normDomain]) || 0;
        assoc[normDomain] = Math.round(Math.max(-5, Math.min(10, prev + delta)) * 100) / 100;

        const domainKeys = Object.keys(assoc);
        if (domainKeys.length > MAX_DOMAINS_PER_TERM) {
          domainKeys.sort((a, b) => assoc[a] - assoc[b]);
          delete assoc[domainKeys[0]];
        }
      }
    }

    pruneDomains();
    saveState(store, state);
    return { ...existing };
  }

  function rankResults(query, results) {
    if (!Array.isArray(results) || results.length === 0) return [];
    const tokens = tokenizeQuery(query);

    const scored = results.map((item, idx) => {
      const url = String(item?.url || '');
      const title = String(item?.title || '');
      const snippet = String(item?.snippet || item?.content || item?.description || '');
      const domain = normalizeDomain(item?.domain || url);

      // 1. Title relevance (0..1)
      let titleScore = 0;
      if (title && tokens.length > 0) {
        const hits = tokens.filter((t) => hasWholeWord(title, t)).length;
        titleScore = hits / tokens.length;
      }

      // 2. Snippet relevance & quality (0..1)
      let snippetScore = 0;
      if (snippet) {
        const lenFactor = Math.min(snippet.length, 200) / 200;
        const hits = tokens.length > 0 ? tokens.filter((t) => hasWholeWord(snippet, t)).length : 0;
        const termFactor = tokens.length > 0 ? hits / tokens.length : 0;
        snippetScore = (lenFactor + termFactor) / 2;
        if (isLowQualitySnippet(snippet)) {
          snippetScore -= 0.4;
        }
      }

      // 3. Base domain authority (0..1)
      const authorityScore = computeBaseDomainAuthority(domain);

      // 4. Recency score (0..1)
      const recency = computeRecencyScore(item?.publishedAt || item?.age || item?.date);

      // 5. Learned domain reputation (-0.5..+0.5 centered at 0.5 neutral prior)
      const learnedEntry = domain ? state.domains[domain] : null;
      const reputationScore = learnedEntry ? learnedEntry.reputationScore : 0.5;
      const reputationDelta = (reputationScore - 0.5) * 1.4;

      // 6. Query-to-source association boost (-0.5..+0.8)
      let assocBoost = 0;
      if (domain && tokens.length > 0) {
        let sum = 0;
        let matched = 0;
        for (const term of tokens) {
          const val = state.queryAssociations[term]?.[domain];
          if (typeof val === 'number' && val !== 0) {
            sum += val;
            matched += 1;
          }
        }
        if (matched > 0) {
          assocBoost = Math.max(-0.5, Math.min(0.8, (sum / matched) * 0.15));
        }
      }

      const learnedScore =
        Math.round(
          (titleScore * 1.4 +
            snippetScore * 1.0 +
            authorityScore * 0.9 +
            recency * 0.35 +
            reputationDelta +
            assocBoost) *
            1000
        ) / 1000;

      return {
        ...item,
        domain: domain || item?.domain || '',
        reputationScore,
        learnedScore,
        _origIdx: idx,
      };
    });

    scored.sort((a, b) => b.learnedScore - a.learnedScore || a._origIdx - b._origIdx);
    return scored.map(({ _origIdx, ...rest }) => rest);
  }

  function getStats() {
    pruneCache();
    const domainList = Object.values(state.domains);
    const topDomains = [...domainList]
      .sort((a, b) => b.reputationScore - a.reputationScore || b.outcomes - a.outcomes)
      .slice(0, 15)
      .map((d) => ({ ...d }));

    const hits = state.metrics.cacheHits || 0;
    const misses = state.metrics.cacheMisses || 0;
    const totalCache = hits + misses;

    return {
      totalOutcomes: state.metrics.totalOutcomes || 0,
      trackedDomains: domainList.length,
      topDomains,
      queryAssociationsCount: Object.keys(state.queryAssociations).length,
      cacheEntries: Object.keys(state.cache).length,
      cacheHits: hits,
      cacheMisses: misses,
      cacheHitRate: totalCache > 0 ? Math.round((hits / totalCache) * 1000) / 1000 : 0,
      updatedAt: state.updatedAt,
    };
  }

  function resetLearning() {
    state = defaultState();
    saveState(store, state);
    return { ok: true };
  }

  return {
    rankResults,
    recordOutcome,
    getCachedSearch,
    setCachedSearch,
    getStats,
    resetLearning,
  };
}
