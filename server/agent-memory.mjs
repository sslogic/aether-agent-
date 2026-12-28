import crypto from 'crypto';
import { scanPromptText } from './security.mjs';

export const USER_CHAR_LIMIT = 2000;
export const MEMORY_CHAR_LIMIT = 4000;

const DAY_MS = 24 * 60 * 60 * 1000;
const STALE_AFTER_MS = 14 * DAY_MS;
const ARCHIVE_AFTER_MS = 30 * DAY_MS;
const VALID_TARGETS = new Set(['user', 'memory']);

function makeId(prefix) {
  return `${prefix}-${crypto.randomBytes(4).toString('hex')}`;
}

function isBlockedRisk(scan) {
  return scan.riskLevel === 'medium' || scan.riskLevel === 'high';
}

function sanitizeForPrompt(text) {
  const str = String(text ?? '');
  const scan = scanPromptText(str);
  if (isBlockedRisk(scan)) return '[BLOCKED]';
  return str;
}

function computeChars(entries) {
  if (!Array.isArray(entries) || entries.length === 0) return 0;
  return entries.map((e) => String(e?.text ?? '')).join('\n').length;
}

function tokenize(text) {
  return String(text ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2);
}

export function createAgentMemoryManager(store, { securityManager } = {}) {
  function readMemoryState() {
    const raw = store.getCollection('agent_memory');
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      return {
        user: Array.isArray(raw.user) ? raw.user : [],
        memory: Array.isArray(raw.memory) ? raw.memory : [],
        pending: Array.isArray(raw.pending) ? raw.pending : [],
      };
    }
    return { user: [], memory: [], pending: [] };
  }

  function writeMemoryState(state) {
    store.setCollection('agent_memory', state);
  }

  function readSkills() {
    const raw = store.getCollection('agent_skills');
    return Array.isArray(raw) ? raw : [];
  }

  function writeSkills(skills) {
    store.setCollection('agent_skills', skills);
  }

  function getUsage(mem) {
    return {
      userChars: computeChars(mem.user),
      memoryChars: computeChars(mem.memory),
    };
  }

  function checkSecurity(text, contextLabel) {
    const scan = scanPromptText(text);
    if (isBlockedRisk(scan)) {
      securityManager?.recordAudit?.({
        category: 'agent_memory',
        action: 'blocked_write',
        detail: `Blocked ${contextLabel} write (risk=${scan.riskLevel}): ${scan.findings.map((f) => f.type).join(', ')}`,
        severity: scan.riskLevel === 'high' ? 'warn' : 'info',
      });
      return {
        ok: false,
        error: `Blocked by security scanner (${scan.riskLevel} risk)`,
        findings: scan.findings,
      };
    }
    return { ok: true };
  }

  function checkBudget(mem, target, nextText) {
    const limit = target === 'user' ? USER_CHAR_LIMIT : MEMORY_CHAR_LIMIT;
    const currentEntries = mem[target] || [];
    const currentChars = computeChars(currentEntries);
    const attemptedChars = computeChars([...currentEntries, { text: nextText }]);
    if (attemptedChars > limit) {
      return {
        ok: false,
        error: `Character budget exceeded for ${target} (${attemptedChars}/${limit} chars)`,
        limit,
        currentChars,
        attemptedChars,
      };
    }
    return { ok: true };
  }

  function getState() {
    const mem = readMemoryState();
    const skills = readSkills();
    return {
      user: mem.user,
      memory: mem.memory,
      pending: mem.pending,
      skills,
      limits: {
        user: USER_CHAR_LIMIT,
        memory: MEMORY_CHAR_LIMIT,
      },
      usage: getUsage(mem),
    };
  }

  function addEntry({ target, text } = {}) {
    if (!VALID_TARGETS.has(target)) {
      return { ok: false, error: `Invalid target: ${target}. Expected "user" or "memory".` };
    }
    const cleanText = String(text ?? '').trim();
    if (!cleanText) {
      return { ok: false, error: 'Entry text is required.' };
    }

    const sec = checkSecurity(cleanText, `memory:${target}`);
    if (!sec.ok) return sec;

    const mem = readMemoryState();
    const budget = checkBudget(mem, target, cleanText);
    if (!budget.ok) return budget;

    const entry = {
      id: makeId('mem'),
      text: cleanText,
      createdAt: new Date().toISOString(),
    };
    mem[target] = [...mem[target], entry];
    writeMemoryState(mem);

    return { ok: true, entry, usage: getUsage(mem) };
  }

  function removeEntry({ target, id } = {}) {
    if (!VALID_TARGETS.has(target)) {
      return { ok: false, error: `Invalid target: ${target}. Expected "user" or "memory".` };
    }
    const mem = readMemoryState();
    const before = mem[target].length;
    mem[target] = mem[target].filter((e) => e.id !== id);
    if (mem[target].length === before) {
      return { ok: false, error: `Entry not found: ${id}` };
    }
    writeMemoryState(mem);
    return { ok: true, id, usage: getUsage(mem) };
  }

  function stagePending({ target, text, source = 'agent' } = {}) {
    if (!VALID_TARGETS.has(target)) {
      return { ok: false, error: `Invalid target: ${target}. Expected "user" or "memory".` };
    }
    const cleanText = String(text ?? '').trim();
    if (!cleanText) {
      return { ok: false, error: 'Pending entry text is required.' };
    }

    const sec = checkSecurity(cleanText, `pending:${target}`);
    if (!sec.ok) return sec;

    const mem = readMemoryState();
    const item = {
      id: makeId('pnd'),
      target,
      text: cleanText,
      source: String(source || 'agent').trim() || 'agent',
      createdAt: new Date().toISOString(),
    };
    mem.pending = [...mem.pending, item];
    writeMemoryState(mem);

    return { ok: true, item };
  }

  function approvePending(id) {
    const mem = readMemoryState();
    const idx = mem.pending.findIndex((p) => p.id === id);
    if (idx === -1) {
      return { ok: false, error: `Pending item not found: ${id}` };
    }
    const item = mem.pending[idx];
    if (!VALID_TARGETS.has(item.target)) {
      return { ok: false, error: `Invalid target on pending item: ${item.target}` };
    }

    const sec = checkSecurity(item.text, `approve:${item.target}`);
    if (!sec.ok) return sec;

    const budget = checkBudget(mem, item.target, item.text);
    if (!budget.ok) return budget;

    const entry = {
      id: makeId('mem'),
      text: item.text,
      createdAt: new Date().toISOString(),
    };
    mem[item.target] = [...mem[item.target], entry];
    mem.pending = mem.pending.filter((p) => p.id !== id);
    writeMemoryState(mem);

    return { ok: true, entry, usage: getUsage(mem) };
  }

  function rejectPending(id) {
    const mem = readMemoryState();
    const before = mem.pending.length;
    mem.pending = mem.pending.filter((p) => p.id !== id);
    if (mem.pending.length === before) {
      return { ok: false, error: `Pending item not found: ${id}` };
    }
    writeMemoryState(mem);
    return { ok: true, id };
  }

  function upsertSkill({ id, name, description = '', body = '', tags = [] } = {}) {
    const cleanName = String(name ?? '').trim();
    if (!cleanName) {
      return { ok: false, error: 'Skill name is required.' };
    }
    const cleanDesc = String(description ?? '').trim();
    const cleanBody = String(body ?? '').trim();
    const cleanTags = Array.isArray(tags)
      ? tags.map((t) => String(t ?? '').trim()).filter(Boolean)
      : [];

    const combined = [cleanName, cleanDesc, cleanBody, cleanTags.join(' ')].join('\n');
    const sec = checkSecurity(combined, 'skill');
    if (!sec.ok) return sec;

    const skills = readSkills();
    const now = new Date().toISOString();
    const existingIdx = id ? skills.findIndex((s) => s.id === id) : -1;

    let skill;
    if (existingIdx !== -1) {
      const prev = skills[existingIdx];
      skill = {
        ...prev,
        name: cleanName,
        description: cleanDesc,
        body: cleanBody,
        tags: cleanTags,
        updatedAt: now,
      };
      skills[existingIdx] = skill;
    } else {
      skill = {
        id: id ? String(id) : makeId('skl'),
        name: cleanName,
        description: cleanDesc,
        body: cleanBody,
        tags: cleanTags,
        status: 'active',
        useCount: 0,
        lastUsedAt: null,
        createdAt: now,
        updatedAt: now,
      };
      skills.push(skill);
    }

    writeSkills(skills);
    return { ok: true, skill };
  }

  function deleteSkill(id) {
    const skills = readSkills();
    const next = skills.filter((s) => s.id !== id);
    if (next.length === skills.length) {
      return { ok: false, error: `Skill not found: ${id}` };
    }
    writeSkills(next);
    return { ok: true, id };
  }

  function runCurator(nowMs = Date.now()) {
    const skills = readSkills();
    const transitions = [];
    let changed = false;

    const nextSkills = skills.map((skill) => {
      const refIso = skill.lastUsedAt || skill.updatedAt || skill.createdAt;
      const refMs = Date.parse(refIso);
      const ageMs = Number.isFinite(refMs) ? nowMs - refMs : 0;

      if (skill.status === 'active' && ageMs >= STALE_AFTER_MS) {
        changed = true;
        transitions.push({ id: skill.id, name: skill.name, from: 'active', to: 'stale' });
        return { ...skill, status: 'stale' };
      }
      if (skill.status === 'stale' && ageMs >= ARCHIVE_AFTER_MS) {
        changed = true;
        transitions.push({ id: skill.id, name: skill.name, from: 'stale', to: 'archived' });
        return { ...skill, status: 'archived' };
      }
      return skill;
    });

    if (changed) {
      writeSkills(nextSkills);
    }

    const counts = {
      active: nextSkills.filter((s) => s.status === 'active').length,
      stale: nextSkills.filter((s) => s.status === 'stale').length,
      archived: nextSkills.filter((s) => s.status === 'archived').length,
    };

    return { ok: true, transitions, counts };
  }

  function buildSystemPromptBlock(query = '') {
    const mem = readMemoryState();
    const skills = readSkills();
    const activeSkills = skills.filter((s) => s.status === 'active');

    if (mem.user.length === 0 && mem.memory.length === 0 && activeSkills.length === 0) {
      return '';
    }

    const sections = [];

    if (mem.user.length > 0) {
      const lines = mem.user.map((e) => `- ${sanitizeForPrompt(e.text)}`);
      sections.push(`## USER\n${lines.join('\n')}`);
    }

    if (mem.memory.length > 0) {
      const lines = mem.memory.map((e) => `- ${sanitizeForPrompt(e.text)}`);
      sections.push(`## MEMORY\n${lines.join('\n')}`);
    }

    if (activeSkills.length > 0) {
      const indexLines = activeSkills.map((s) => {
        const safeName = sanitizeForPrompt(s.name);
        const safeDesc = sanitizeForPrompt(s.description);
        const tagStr = Array.isArray(s.tags) && s.tags.length > 0
          ? ` [${s.tags.map((t) => sanitizeForPrompt(t)).join(', ')}]`
          : '';
        return `- ${safeName}${safeDesc ? `: ${safeDesc}` : ''}${tagStr}`;
      });
      sections.push(`## SKILLS INDEX\n${indexLines.join('\n')}`);

      const queryTokens = tokenize(query);
      if (queryTokens.length > 0) {
        const scored = activeSkills
          .map((skill) => {
            const nameTokens = new Set(tokenize(skill.name));
            const tagTokens = new Set((skill.tags || []).flatMap((t) => tokenize(t)));
            const descTokens = new Set(tokenize(skill.description));
            const bodyTokens = new Set(tokenize(skill.body));

            let score = 0;
            for (const tok of queryTokens) {
              if (nameTokens.has(tok)) score += 3;
              if (tagTokens.has(tok)) score += 3;
              if (descTokens.has(tok)) score += 2;
              if (bodyTokens.has(tok)) score += 1;
            }
            return { skill, score };
          })
          .filter((item) => item.score > 0)
          .sort((a, b) => b.score - a.score)
          .slice(0, 2);

        if (scored.length > 0) {
          const matchedIds = new Set(scored.map((item) => item.skill.id));
          const nowIso = new Date().toISOString();
          const updatedSkills = skills.map((s) =>
            matchedIds.has(s.id)
              ? { ...s, useCount: (Number(s.useCount) || 0) + 1, lastUsedAt: nowIso }
              : s
          );
          writeSkills(updatedSkills);

          const bodyBlocks = scored.map(({ skill }) => {
            const safeName = sanitizeForPrompt(skill.name);
            const safeBody = sanitizeForPrompt(skill.body);
            return `### ${safeName}\n${safeBody}`;
          });
          sections.push(`## MATCHED SKILLS\n${bodyBlocks.join('\n\n')}`);
        }
      }
    }

    return `[AGENT MEMORY & SKILLS]\n\n${sections.join('\n\n')}`;
  }

  return {
    getState,
    addEntry,
    removeEntry,
    stagePending,
    approvePending,
    rejectPending,
    upsertSkill,
    deleteSkill,
    runCurator,
    buildSystemPromptBlock,
  };
}
