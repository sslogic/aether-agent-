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
  firstMessage?: string;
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

export function CreativeWritingStudioSection() {
  const [subTab, setSubTab] = useState<'bible' | 'roleplay' | 'script'>('bible');
  const [bible, setBible] = useState<StoryBible>(DEFAULT_BIBLE);
  const [status, setStatus] = useState('');

  // Location / Character add inputs
  const [locName, setLocName] = useState('');
  const [locDesc, setLocDesc] = useState('');
  const [charName, setCharName] = useState('');
  const [charDesc, setCharDesc] = useState('');
  const [charPers, setCharPers] = useState('');

  // Roleplay state
  const [activeCharId, setActiveCharId] = useState('');
  const [rpMessages, setRpMessages] = useState<RoleplayMessage[]>([]);
  const [rpInput, setRpInput] = useState('');
  const [rpBusy, setRpBusy] = useState(false);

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
  }, []);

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

  function addCharacter() {
    if (!charName.trim()) return;
    const nextChar: StoryCharacter = {
      id: crypto.randomUUID(),
      name: charName.trim(),
      description: charDesc.trim(),
      personality: charPers.trim(),
      source: 'Manual',
    };
    saveBible({ ...bible, characters: [...bible.characters, nextChar] });
    setCharName('');
    setCharDesc('');
    setCharPers('');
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
    const char = bible.characters.find((c) => c.id === activeCharId) || bible.characters[0];
    const userMsg: RoleplayMessage = { role: 'user', speaker: 'You', content: rpInput.trim() };
    const nextHistory = [...rpMessages, userMsg];
    setRpMessages(nextHistory);
    setRpInput('');
    setRpBusy(true);
    try {
      const systemPrompt = [
        `You are roleplaying as ${char ? char.name : 'the story narrator'}.`,
        char ? `Description: ${char.description}\nPersonality: ${char.personality}` : '',
        buildBibleContext(),
        'Stay strictly in character and incorporate the location details and environmental factors naturally.',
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
      setRpMessages([...nextHistory, { role: 'assistant', speaker: char?.name || 'AI', content: res.reply }]);
    } catch (err: any) {
      setStatus(`Roleplay error: ${err.message}`);
    } finally {
      setRpBusy(false);
    }
  }

  async function sendRoleplayToBook() {
    if (rpMessages.length === 0) return;
    setStatus('Sending Roleplay Scene into Book Publishing...');
    try {
      const books = (await apiGet<any[]>('/store/books')) || [];
      const transcript = rpMessages.map((m) => `${m.speaker}: ${m.content}`).join('\n\n');
      if (books.length > 0 && books[0].chapters?.length > 0) {
        const updated = [...books];
        const ch = updated[0].chapters[updated[0].chapters.length - 1];
        ch.content = `${ch.content || ''}\n\n--- Roleplay Scene ---\n${transcript}`.trim();
        await apiPost('/store/books', updated);
        setStatus(`Appended Roleplay Scene to "${updated[0].title}" → "${ch.title}"!`);
      } else {
        const newBook = [
          {
            id: crypto.randomUUID(),
            title: 'Roleplay Chronicles',
            author: 'Author',
            blurb: bible.plot || 'Generated from Aether Roleplay Studio',
            chapters: [{ id: crypto.randomUUID(), title: 'Chapter 1 (Roleplay Scene)', content: transcript }],
          },
        ];
        await apiPost('/store/books', newBook);
        setStatus('Created a new book with your Roleplay Scene in Book Publishing!');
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
              <BookOpen size={14} /> Story Bible &amp; Character Cards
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
                <input className="input" placeholder="Character name" value={charName} onChange={(e) => setCharName(e.target.value)} />
                <input className="input" placeholder="Physical description / role" value={charDesc} onChange={(e) => setCharDesc(e.target.value)} />
                <input className="input" placeholder="Personality & speech style" value={charPers} onChange={(e) => setCharPers(e.target.value)} />
                <button className="btn btn-primary" onClick={addCharacter}>Add Character</button>
              </div>
              {bible.characters.map((c) => (
                <div key={c.id} style={{ padding: 8, background: 'var(--bg-0)', borderRadius: 6, marginBottom: 6 }}>
                  <div className="row" style={{ justifyContent: 'space-between' }}>
                    <strong>{c.name}</strong>
                    {c.source && <span className="badge">{c.source}</span>}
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
        <div className="card">
          <div className="row" style={{ justifyContent: 'space-between', marginBottom: 10, flexWrap: 'wrap', gap: 8 }}>
            <div className="row" style={{ gap: 8 }}>
              <span className="muted" style={{ fontSize: 12 }}>Active Character:</span>
              <select className="input" value={activeCharId} onChange={(e) => setActiveCharId(e.target.value)}>
                <option value="">Story Narrator (Default)</option>
                {bible.characters.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>
            <button className="btn btn-primary" onClick={sendRoleplayToBook} disabled={rpMessages.length === 0}>
              <BookOpen size={14} /> Send Roleplay to Book Chapter
            </button>
          </div>
          <div style={{ minHeight: 260, maxHeight: 420, overflowY: 'auto', background: 'var(--bg-0)', borderRadius: 8, padding: 12, marginBottom: 10 }}>
            {rpMessages.length === 0 ? (
              <p className="muted">Start a Roleplay Scene below. All Story Bible locations, characters, and environmental factors are automatically injected.</p>
            ) : (
              rpMessages.map((m, i) => (
                <div key={i} style={{ marginBottom: 10 }}>
                  <strong style={{ color: m.role === 'user' ? '#60a5fa' : '#4ade80' }}>{m.speaker}:</strong>
                  <div style={{ whiteSpace: 'pre-wrap', fontSize: 13, marginTop: 2 }}>{m.content}</div>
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
