import { useEffect, useState } from 'react';
import { apiGet, apiPost } from '../lib/api';
import { BookOpen, Clapperboard, MapPin, MessageSquarePlus, Send, Sparkles, Upload, Users } from 'lucide-react';

export interface StoryLocation {
  id: string;
  name: string;
  description: string;
}

export interface StoryCharacter {
  id: string;
  name: string;
  description: string;
  personality: string;
  scenario?: string;
  firstMessage?: string;
  mesExample?: string;
  creatorNotes?: string;
  tags?: string[];
  source?: string;
}

export interface StoryBible {
  plot: string;
  chapterGoals: string;
  environmentalFactors: string;
  locations: StoryLocation[];
  characters: StoryCharacter[];
}

export interface RoleplayMessage {
  role: 'user' | 'assistant';
  speaker: string;
  content: string;
}

const DEFAULT_BIBLE: StoryBible = {
  plot: '',
  chapterGoals: '',
  environmentalFactors: '',
  locations: [],
  characters: [],
};

/**
 * Parse a LonelyTavern / SillyTavern / TavernAI Character Card (.json or .png with `chara` tEXt chunk).
 */
async function parseCharacterCardFile(file: File): Promise<StoryCharacter> {
  if (file.name.toLowerCase().endsWith('.json')) {
    const raw = JSON.parse(await file.text());
    const d = raw.data || raw;
    return {
      id: crypto.randomUUID(),
      name: d.name || file.name.replace(/\.json$/i, ''),
      description: d.description || d.scenario || '',
      personality: d.personality || d.mes_example || '',
      firstMessage: d.first_mes || '',
      source: 'Character Card (.json)',
    };
  }

  // PNG binary parser for `tEXt` chunk with keyword `chara`
  const buf = await file.arrayBuffer();
  const view = new DataView(buf);
  const bytes = new Uint8Array(buf);
  const decoder = new TextDecoder('utf-8');
  let offset = 8; // skip PNG signature
  while (offset + 8 < bytes.length) {
    const length = view.getUint32(offset);
    const type = decoder.decode(bytes.slice(offset + 4, offset + 8));
    if (type === 'tEXt') {
      const chunkData = bytes.slice(offset + 8, offset + 8 + length);
      const nulIdx = chunkData.indexOf(0);
      if (nulIdx > 0) {
        const keyword = decoder.decode(chunkData.slice(0, nulIdx));
        if (keyword === 'chara') {
          const b64 = decoder.decode(chunkData.slice(nulIdx + 1));
          const jsonStr = atob(b64);
          const raw = JSON.parse(jsonStr);
          const d = raw.data || raw;
          return {
            id: crypto.randomUUID(),
            name: d.name || file.name.replace(/\.png$/i, ''),
            description: d.description || d.scenario || '',
            personality: d.personality || d.mes_example || '',
            firstMessage: d.first_mes || '',
            source: 'LonelyTavern / SillyTavern (.png)',
          };
        }
      }
    }
    offset += 12 + length;
  }
  throw new Error('No LonelyTavern / SillyTavern `chara` metadata chunk found in this PNG.');
}

export interface RoleplaySession {
  id: string;
  title: string;
  characterIds: string[];
  locationId: string;
  messages: RoleplayMessage[];
  updatedAt: string;
}

export function CreativeWritingStudioSection({ initialTab = 'bible' }: { initialTab?: 'bible' | 'roleplay' | 'script' }) {
  const [subTab, setSubTab] = useState<'bible' | 'roleplay' | 'script'>(initialTab);
  const [bible, setBible] = useState<StoryBible>(DEFAULT_BIBLE);
  const [status, setStatus] = useState('');

  // Location / Character add inputs
  const [locName, setLocName] = useState('');
  const [locDesc, setLocDesc] = useState('');
  const [charName, setCharName] = useState('');
  const [charDesc, setCharDesc] = useState('');
  const [charPers, setCharPers] = useState('');
  const [charScenario, setCharScenario] = useState('');
  const [charFirstMes, setCharFirstMes] = useState('');
  const [charMesExample, setCharMesExample] = useState('');
  const [charNotes, setCharNotes] = useState('');
  const [charTags, setCharTags] = useState('');

  // Roleplay sessions state
  const [rpSessions, setRpSessions] = useState<RoleplaySession[]>([]);
  const [activeRpId, setActiveRpId] = useState('');
  const [rpCharIds, setRpCharIds] = useState<string[]>([]);
  const [rpLocId, setRpLocId] = useState('');
  const [rpMessages, setRpMessages] = useState<RoleplayMessage[]>([]);
  const [editingMsgIdx, setEditingMsgIdx] = useState<number | null>(null);
  const [editingMsgText, setEditingMsgText] = useState('');
  const [rpInput, setRpInput] = useState('');
  const [rpBusy, setRpBusy] = useState(false);

  useEffect(() => {
    setSubTab(initialTab);
  }, [initialTab]);

  // Scriptwriting state
  const [scriptTitle, setScriptTitle] = useState('Untitled Screenplay');
  const [scriptText, setScriptText] = useState(
    'INT. ABANDONED OBSERVATORY - NIGHT\n\nRain lashes the cracked dome.\n\nARIA [ANXIOUS, WHISPERING]\nDid you hear that? We are not alone.\n'
  );
  const [scriptEmotion, setScriptEmotion] = useState('TENSE, GUARDED');
  const [scriptBusy, setScriptBusy] = useState(false);

  useEffect(() => {
    apiGet<StoryBible>('/store/story_bible')
      .then((d) => {
        if (d && typeof d === 'object' && !Array.isArray(d)) setBible({ ...DEFAULT_BIBLE, ...d });
      })
      .catch(() => {});
    apiGet<RoleplaySession[]>('/store/roleplay_sessions')
      .then((list) => {
        if (Array.isArray(list) && list.length > 0) {
          setRpSessions(list);
          setActiveRpId(list[0].id);
          setRpCharIds(list[0].characterIds || []);
          setRpLocId(list[0].locationId || '');
          setRpMessages(list[0].messages || []);
        }
      })
      .catch(() => {});
  }, []);

  async function saveRpSessions(next: RoleplaySession[]) {
    setRpSessions(next);
    await apiPost('/store/roleplay_sessions', next);
  }

  function startNewRoleplay() {
    const fresh: RoleplaySession = {
      id: crypto.randomUUID(),
      title: `Roleplay ${rpSessions.length + 1}`,
      characterIds: [],
      locationId: '',
      messages: [],
      updatedAt: new Date().toISOString(),
    };
    const next = [fresh, ...rpSessions];
    saveRpSessions(next);
    setActiveRpId(fresh.id);
    setRpCharIds([]);
    setRpLocId('');
    setRpMessages([]);
  }

  function selectRoleplaySession(s: RoleplaySession) {
    setActiveRpId(s.id);
    setRpCharIds(s.characterIds || []);
    setRpLocId(s.locationId || '');
    setRpMessages(s.messages || []);
  }

  async function saveBible(next: StoryBible) {
    setBible(next);
    await apiPost('/store/story_bible', next);
  }

  function addLocation() {
    if (!locName.trim()) return;
    saveBible({
      ...bible,
      locations: [...bible.locations, { id: crypto.randomUUID(), name: locName.trim(), description: locDesc.trim() }],
    });
    setLocName('');
    setLocDesc('');
  }

  function exportCharacterCard(c: StoryCharacter) {
    const card = {
      spec: 'chara_card_v2',
      spec_version: '2.0',
      data: {
        name: c.name,
        description: c.description,
        personality: c.personality,
        scenario: c.scenario || bible.plot || '',
        first_mes: c.firstMessage || `Hello, I'm ${c.name}.`,
        mes_example: c.mesExample || '',
        creator_notes: c.creatorNotes || 'Exported from Aether Agentic Studio',
        tags: c.tags && c.tags.length > 0 ? c.tags : ['aether-studio'],
      },
    };
    const blob = new Blob([JSON.stringify(card, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${c.name.replace(/[^a-z0-9_-]/gi, '_')}_card.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function addCharacter() {
    if (!charName.trim()) return;
    const nextChar: StoryCharacter = {
      id: crypto.randomUUID(),
      name: charName.trim(),
      description: charDesc.trim(),
      personality: charPers.trim(),
      scenario: charScenario.trim(),
      firstMessage: charFirstMes.trim(),
      mesExample: charMesExample.trim(),
      creatorNotes: charNotes.trim(),
      tags: charTags.split(',').map((t) => t.trim()).filter(Boolean),
      source: 'Manual',
    };
    saveBible({ ...bible, characters: [...bible.characters, nextChar] });
    setCharName('');
    setCharDesc('');
    setCharPers('');
    setCharScenario('');
    setCharFirstMes('');
    setCharMesExample('');
    setCharNotes('');
    setCharTags('');
  }

  async function onImportCard(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const card = await parseCharacterCardFile(file);
      await saveBible({ ...bible, characters: [...bible.characters, card] });
      setStatus(`Imported Character Card: ${card.name} (${card.source})`);
    } catch (err: any) {
      setStatus(`Card import error: ${err.message}`);
    }
    e.target.value = '';
  }

  function buildBibleContext(): string {
    const locs = bible.locations.map((l) => `- ${l.name}: ${l.description}`).join('\n');
    const chars = bible.characters.map((c) => `- ${c.name}: ${c.description} | Personality: ${c.personality}`).join('\n');
    return [
      bible.plot ? `Plot: ${bible.plot}` : '',
      bible.chapterGoals ? `Chapter Goals: ${bible.chapterGoals}` : '',
      bible.environmentalFactors ? `Environmental Factors: ${bible.environmentalFactors}` : '',
      locs ? `Locations:\n${locs}` : '',
      chars ? `Characters:\n${chars}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');
  }

  async function sendRoleplay() {
    if (!rpInput.trim() || rpBusy) return;
    const selectedChars = bible.characters.filter((c) => rpCharIds.includes(c.id));
    const selectedLoc = bible.locations.find((l) => l.id === rpLocId);
    const primaryChar = selectedChars[0];
    const userMsg: RoleplayMessage = { role: 'user', speaker: 'You', content: rpInput.trim() };
    const nextHistory = [...rpMessages, userMsg];
    setRpMessages(nextHistory);
    setRpInput('');
    setRpBusy(true);
    try {
      const systemPrompt = [
        selectedChars.length > 0
          ? `You are roleplaying as: ${selectedChars.map((c) => `${c.name} (${c.description}; Personality: ${c.personality})`).join(' | ')}.`
          : 'You are roleplaying as the story narrator.',
        selectedLoc ? `Current Location: ${selectedLoc.name} — ${selectedLoc.description}` : '',
        buildBibleContext(),
        'STRICT SPATIAL & CONTINUITY RULES: Carefully read and obey every physical movement, exit, and room change the user writes. Track exactly which characters are currently in the room and where they are standing. If the user writes that a character leaves, walks away, or goes into another room, that character is GONE from this scene and MUST NOT speak, act, or appear next to another character unless they explicitly return first. Never teleport characters or contradict the user\'s last message.',
      ]
        .filter(Boolean)
        .join('\n\n');
      const res = await apiPost<{ reply: string }>('/llama/chat', {
        section: 'books',
        messages: [
          { role: 'system', content: systemPrompt },
          ...nextHistory.map((m) => ({ role: m.role, content: m.content })),
        ],
      });
      const finalMsgs: RoleplayMessage[] = [
        ...nextHistory,
        { role: 'assistant', speaker: primaryChar?.name || 'AI', content: res.reply },
      ];
      setRpMessages(finalMsgs);

      const sessionId = activeRpId || crypto.randomUUID();
      if (!activeRpId) setActiveRpId(sessionId);
      const updatedSession: RoleplaySession = {
        id: sessionId,
        title: selectedChars.length > 0 ? `${selectedChars.map((c) => c.name).join(' & ')}${selectedLoc ? ` @ ${selectedLoc.name}` : ''}` : `Roleplay ${rpSessions.length + 1}`,
        characterIds: rpCharIds,
        locationId: rpLocId,
        messages: finalMsgs,
        updatedAt: new Date().toISOString(),
      };
      const exists = rpSessions.some((s) => s.id === sessionId);
      const nextSessions = exists
        ? rpSessions.map((s) => (s.id === sessionId ? updatedSession : s))
        : [updatedSession, ...rpSessions];
      await saveRpSessions(nextSessions);
    } catch (err: any) {
      setStatus(`Roleplay error: ${err.message}`);
    } finally {
      setRpBusy(false);
    }
  }

  async function saveEditedMessage(idx: number) {
    const updatedMsgs = rpMessages.map((m, i) => (i === idx ? { ...m, content: editingMsgText } : m));
    setRpMessages(updatedMsgs);
    setEditingMsgIdx(null);
    if (activeRpId) {
      const nextSessions = rpSessions.map((s) => (s.id === activeRpId ? { ...s, messages: updatedMsgs } : s));
      await saveRpSessions(nextSessions);
    }
  }

  async function deleteRoleplayMessage(idx: number) {
    const updatedMsgs = rpMessages.filter((_, i) => i !== idx);
    setRpMessages(updatedMsgs);
    if (activeRpId) {
      const nextSessions = rpSessions.map((s) => (s.id === activeRpId ? { ...s, messages: updatedMsgs } : s));
      await saveRpSessions(nextSessions);
    }
  }

  async function sendRoleplayToBook() {
    if (rpMessages.length === 0) return;
    setStatus('Converting roleplay into novel prose & sending to Book Publishing...');
    try {
      const books = (await apiGet<any[]>('/store/books')) || [];
      const transcript = rpMessages.map((m) => `${m.speaker}: ${m.content}`).join('\n\n');
      let storyProse = transcript;
      try {
        const res = await apiPost<{ reply: string }>('/llama/chat', {
          section: 'books',
          messages: [
            {
              role: 'system',
              content:
                'You are a skilled novelist. Rewrite the following roleplay transcript into a cohesive, engaging book chapter in narrative prose (NOT a chat log or script). Preserve every plot beat, character movement, room change, and key line of dialogue naturally.',
            },
            { role: 'user', content: transcript },
          ],
        });
        if (res.reply?.trim()) storyProse = res.reply.trim();
      } catch {
        // fallback to transcript if LLM is offline
      }

      if (books.length > 0) {
        const updated = [...books];
        const nextNum = (updated[0].chapters?.length || 0) + 1;
        updated[0].chapters = [
          ...(updated[0].chapters || []),
          { id: crypto.randomUUID(), title: `Chapter ${nextNum}`, body: storyProse, characterIds: rpCharIds, locationIds: rpLocId ? [rpLocId] : [] },
        ];
        await apiPost('/store/books', updated);
        setStatus(`Converted roleplay into prose and added as Chapter ${nextNum} in "${updated[0].title}"!`);
      } else {
        const newBook = [
          {
            id: crypto.randomUUID(),
            title: 'Roleplay Chronicles',
            author: 'Author',
            blurb: bible.plot || 'Generated from Aether Roleplay Studio',
            chapters: [{ id: crypto.randomUUID(), title: 'Chapter 1', body: storyProse }],
          },
        ];
        await apiPost('/store/books', newBook);
        setStatus('Converted roleplay into prose and created Chapter 1 in Book Publishing!');
      }
    } catch (err: any) {
      setStatus(`Failed to send to book: ${err.message}`);
    }
  }

  async function continueScript() {
    if (scriptBusy) return;
    setScriptBusy(true);
    try {
      const res = await apiPost<{ reply: string }>('/llama/chat', {
        section: 'books',
        messages: [
          {
            role: 'system',
            content:
              `You are a professional screenwriter. Continue the screenplay in standard format (INT./EXT. headings, action lines, CHARACTER NAME [EMOTION CUE], dialogue). Always include explicit actor emotion directions in brackets (e.g. [${scriptEmotion}]).\n\n` +
              buildBibleContext(),
          },
          { role: 'user', content: scriptText },
        ],
      });
      setScriptText((prev) => `${prev.trim()}\n\n${res.reply.trim()}\n`);
    } catch (err: any) {
      setStatus(`Script error: ${err.message}`);
    } finally {
      setScriptBusy(false);
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="card">
        <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
          <div className="row" style={{ gap: 8 }}>
            <button className={`btn ${subTab === 'bible' ? 'btn-primary' : ''}`} onClick={() => setSubTab('bible')}>
              <BookOpen size={14} /> Worldbuilding &amp; Character Cards
            </button>
            <button className={`btn ${subTab === 'roleplay' ? 'btn-primary' : ''}`} onClick={() => setSubTab('roleplay')}>
              <MessageSquarePlus size={14} /> Roleplay Studio
            </button>
            <button className={`btn ${subTab === 'script' ? 'btn-primary' : ''}`} onClick={() => setSubTab('script')}>
              <Clapperboard size={14} /> Scriptwriting (Actor Emotions)
            </button>
          </div>
          <label className="btn" style={{ cursor: 'pointer' }}>
            <Upload size={14} /> Import LonelyTavern / SillyTavern Card (.png / .json)
            <input type="file" accept=".png,.json" style={{ display: 'none' }} onChange={onImportCard} />
          </label>
        </div>
        {status && <p style={{ margin: '8px 0 0', fontSize: 12, color: '#93c5fd' }}>{status}</p>}
      </div>

      {subTab === 'bible' && (
        <>
          <div className="card">
            <div className="card-title">Plot, Chapter Goals &amp; Environmental Factors</div>
            <div className="grid-3">
              <div>
                <label className="muted" style={{ fontSize: 12 }}>Overall Plot</label>
                <textarea
                  className="input"
                  rows={4}
                  value={bible.plot}
                  onChange={(e) => saveBible({ ...bible, plot: e.target.value })}
                  placeholder="Describe the overarching plot..."
                />
              </div>
              <div>
                <label className="muted" style={{ fontSize: 12 }}>Chapter Goals</label>
                <textarea
                  className="input"
                  rows={4}
                  value={bible.chapterGoals}
                  onChange={(e) => saveBible({ ...bible, chapterGoals: e.target.value })}
                  placeholder="What must happen in the current chapter?"
                />
              </div>
              <div>
                <label className="muted" style={{ fontSize: 12 }}>Environmental Factors</label>
                <textarea
                  className="input"
                  rows={4}
                  value={bible.environmentalFactors}
                  onChange={(e) => saveBible({ ...bible, environmentalFactors: e.target.value })}
                  placeholder="Weather, time of day, tension, political climate..."
                />
              </div>
            </div>
          </div>

          <div className="grid-2">
            <div className="card">
              <div className="card-title"><MapPin size={15} /> Locations ({bible.locations.length})</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 10 }}>
                <input className="input" placeholder="Location name" value={locName} onChange={(e) => setLocName(e.target.value)} />
                <textarea className="input" rows={2} placeholder="Specific features, lighting, layout..." value={locDesc} onChange={(e) => setLocDesc(e.target.value)} />
                <button className="btn btn-primary" onClick={addLocation}>Add Location</button>
              </div>
              {bible.locations.map((l) => (
                <div key={l.id} style={{ padding: 8, background: 'var(--bg-0)', borderRadius: 6, marginBottom: 6 }}>
                  <strong>{l.name}</strong>
                  <p className="muted" style={{ margin: '4px 0 0', fontSize: 12 }}>{l.description}</p>
                </div>
              ))}
            </div>

            <div className="card">
              <div className="card-title"><Users size={15} /> Characters ({bible.characters.length})</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 10 }}>
                <input className="input" placeholder="Character Name" value={charName} onChange={(e) => setCharName(e.target.value)} />
                <textarea className="input" rows={2} placeholder="Description (appearance, background, role)" value={charDesc} onChange={(e) => setCharDesc(e.target.value)} />
                <input className="input" placeholder="Personality & speech style" value={charPers} onChange={(e) => setCharPers(e.target.value)} />
                <input className="input" placeholder="Scenario (SillyTavern field — starting situation)" value={charScenario} onChange={(e) => setCharScenario(e.target.value)} />
                <textarea className="input" rows={2} placeholder="First Message / Greeting (SillyTavern first_mes)" value={charFirstMes} onChange={(e) => setCharFirstMes(e.target.value)} />
                <textarea className="input" rows={2} placeholder="Example Dialogue (SillyTavern mes_example)" value={charMesExample} onChange={(e) => setCharMesExample(e.target.value)} />
                <input className="input" placeholder="Creator Notes (optional)" value={charNotes} onChange={(e) => setCharNotes(e.target.value)} />
                <input className="input" placeholder="Tags (comma-separated, e.g. sci-fi, racing, hero)" value={charTags} onChange={(e) => setCharTags(e.target.value)} />
                <button className="btn btn-primary" onClick={addCharacter}>Add Character</button>
              </div>
              {bible.characters.map((c) => (
                <div key={c.id} style={{ padding: 8, background: 'var(--bg-0)', borderRadius: 6, marginBottom: 6 }}>
                  <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
                    <strong>{c.name}</strong>
                    <div className="row" style={{ gap: 6 }}>
                      {c.source && <span className="badge">{c.source}</span>}
                      <button
                        className="btn"
                        style={{ padding: '2px 8px', fontSize: 11 }}
                        onClick={() => exportCharacterCard(c)}
                      >
                        Export SillyTavern Card
                      </button>
                    </div>
                  </div>
                  <p className="muted" style={{ margin: '4px 0 0', fontSize: 12 }}>{c.description}</p>
                  <p style={{ margin: '2px 0 0', fontSize: 12, color: '#93c5fd' }}>Personality: {c.personality}</p>
                </div>
              ))}
            </div>
          </div>
        </>
      )}

      {subTab === 'roleplay' && (
        <div style={{ display: 'grid', gridTemplateColumns: '220px 1fr', gap: 14 }}>
          <div className="card">
            <div className="row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
              <span className="muted" style={{ fontSize: 11 }}>PREVIOUS ROLEPLAYS</span>
              <button className="btn" style={{ padding: '3px 8px', fontSize: 11 }} onClick={startNewRoleplay}>+ New</button>
            </div>
            {rpSessions.length === 0 ? (
              <p className="muted" style={{ fontSize: 12 }}>No saved roleplays yet.</p>
            ) : (
              rpSessions.map((s) => (
                <button
                  key={s.id}
                  className={`nav-btn ${s.id === activeRpId ? 'active' : ''}`}
                  onClick={() => selectRoleplaySession(s)}
                >
                  {s.title}
                </button>
              ))
            )}
          </div>

          <div className="card">
            <div className="row" style={{ justifyContent: 'space-between', marginBottom: 10, flexWrap: 'wrap', gap: 8 }}>
              <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                <select
                  className="input"
                  value=""
                  onChange={(e) => {
                    if (e.target.value && !rpCharIds.includes(e.target.value)) setRpCharIds([...rpCharIds, e.target.value]);
                  }}
                >
                  <option value="">+ Add Character...</option>
                  {bible.characters.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
                <select className="input" value={rpLocId} onChange={(e) => setRpLocId(e.target.value)}>
                  <option value="">Select Location (optional)</option>
                  {bible.locations.map((l) => (
                    <option key={l.id} value={l.id}>{l.name}</option>
                  ))}
                </select>
              </div>
              <button className="btn btn-primary" onClick={sendRoleplayToBook} disabled={rpMessages.length === 0}>
                <BookOpen size={14} /> Send to Book Publishing as Next Chapter
              </button>
            </div>
            {rpCharIds.length > 0 && (
              <div className="row" style={{ gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
                {rpCharIds.map((id) => {
                  const c = bible.characters.find((x) => x.id === id);
                  return (
                    <span key={id} className="badge badge-blue" style={{ cursor: 'pointer' }} onClick={() => setRpCharIds(rpCharIds.filter((x) => x !== id))}>
                      {c?.name || id} ×
                    </span>
                  );
                })}
              </div>
            )}
            <div style={{ minHeight: 260, maxHeight: 420, overflowY: 'auto', background: 'var(--bg-0)', borderRadius: 8, padding: 12, marginBottom: 10 }}>
              {rpMessages.length === 0 ? (
                <p className="muted">Pick characters &amp; a location above, then start your Roleplay Scene below.</p>
              ) : (
                rpMessages.map((m, i) => (
                  <div key={i} style={{ marginBottom: 10, padding: 8, background: 'rgba(255,255,255,0.03)', borderRadius: 6 }}>
                    <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
                      <strong style={{ color: m.role === 'user' ? '#60a5fa' : '#4ade80' }}>{m.speaker}:</strong>
                      <div className="row" style={{ gap: 4 }}>
                        {editingMsgIdx === i ? (
                          <>
                            <button className="btn btn-primary" style={{ padding: '2px 7px', fontSize: 11 }} onClick={() => saveEditedMessage(i)}>Save</button>
                            <button className="btn" style={{ padding: '2px 7px', fontSize: 11 }} onClick={() => setEditingMsgIdx(null)}>Cancel</button>
                          </>
                        ) : (
                          <>
                            <button className="btn" style={{ padding: '2px 7px', fontSize: 11 }} onClick={() => { setEditingMsgIdx(i); setEditingMsgText(m.content); }}>Edit</button>
                            <button className="btn btn-danger" style={{ padding: '2px 7px', fontSize: 11 }} onClick={() => deleteRoleplayMessage(i)}>Del</button>
                          </>
                        )}
                      </div>
                    </div>
                    {editingMsgIdx === i ? (
                      <textarea
                        className="input"
                        rows={4}
                        style={{ width: '100%', marginTop: 6, fontSize: 13 }}
                        value={editingMsgText}
                        onChange={(e) => setEditingMsgText(e.target.value)}
                      />
                    ) : (
                      <div style={{ whiteSpace: 'pre-wrap', fontSize: 13, marginTop: 4 }}>{m.content}</div>
                    )}
                  </div>
                ))
              )}
            </div>
            <div className="row" style={{ gap: 8 }}>
              <input
                className="input"
                style={{ flex: 1 }}
                placeholder="Write your action or dialogue..."
                value={rpInput}
                onChange={(e) => setRpInput(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && sendRoleplay()}
              />
              <button className="btn btn-primary" onClick={sendRoleplay} disabled={rpBusy}>
                <Send size={14} /> {rpBusy ? 'Thinking...' : 'Send'}
              </button>
            </div>
          </div>
        </div>
      )}

      {subTab === 'script' && (
        <div className="card">
          <div className="row" style={{ justifyContent: 'space-between', marginBottom: 10, flexWrap: 'wrap', gap: 8 }}>
            <input className="input" style={{ width: 260 }} value={scriptTitle} onChange={(e) => setScriptTitle(e.target.value)} />
            <div className="row" style={{ gap: 8 }}>
              <input
                className="input"
                style={{ width: 200 }}
                placeholder="Actor emotion cue"
                value={scriptEmotion}
                onChange={(e) => setScriptEmotion(e.target.value)}
              />
              <button className="btn btn-primary" onClick={continueScript} disabled={scriptBusy}>
                <Sparkles size={14} /> {scriptBusy ? 'Writing...' : 'AI Continue Screenplay'}
              </button>
            </div>
          </div>
          <textarea
            className="input"
            rows={16}
            style={{ fontFamily: 'Consolas, monospace', fontSize: 13, width: '100%' }}
            value={scriptText}
            onChange={(e) => setScriptText(e.target.value)}
          />
        </div>
      )}
    </div>
  );
}
