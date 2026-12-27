import React, { useEffect, useState } from 'react';
import { BookOpen, CalendarHeart, Plus, Download, Sparkles } from 'lucide-react';
import { apiGet, apiPost } from '../lib/api';

interface JournalEntry {
  id: string;
  date: string;
  mood: string;
  tags: string;
  content: string;
}

export function JournalSection() {
  const [entries, setEntries] = useState<JournalEntry[]>([]);
  const [activeId, setActiveId] = useState('');
  const [aiReply, setAiReply] = useState('');

  useEffect(() => {
    apiGet<JournalEntry[]>('/store/journal')
      .then((list) => {
        if (list.length > 0) {
          setEntries(list);
          setActiveId(list[0].id);
        } else {
          const first: JournalEntry = {
            id: crypto.randomUUID(),
            date: new Date().toISOString().slice(0, 10),
            mood: 'Focused',
            tags: 'daily, ideas',
            content: 'Started building my local-first Agentic Studio today...',
          };
          setEntries([first]);
          setActiveId(first.id);
        }
      })
      .catch(() => {});
  }, []);

  const active = entries.find((e) => e.id === activeId);

  async function save(next: JournalEntry[]) {
    setEntries(next);
    await apiPost('/store/journal', next);
  }

  function addEntry() {
    const item: JournalEntry = {
      id: crypto.randomUUID(),
      date: new Date().toISOString().slice(0, 10),
      mood: 'Calm',
      tags: '',
      content: '',
    };
    save([item, ...entries]);
    setActiveId(item.id);
  }

  async function reflectWithAi() {
    if (!active) return;
    setAiReply('Reflecting...');
    try {
      const res = await apiPost<{ reply: string }>('/llama/chat', {
        section: 'journal',
        messages: [
          { role: 'system', content: 'You are a thoughtful private journaling companion. Offer 2–3 insightful reflection questions.' },
          { role: 'user', content: active.content },
        ],
      });
      setAiReply(res.reply);
    } catch (e: any) {
      setAiReply(e.message);
    }
  }

  return (
    <div style={{ display: 'grid', gridTemplateColumns: '240px 1fr', gap: 16 }}>
      <div className="card">
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 10 }}>
          <div className="card-title" style={{ margin: 0 }}><CalendarHeart size={16} /> Journal</div>
          <button className="btn btn-primary" onClick={addEntry}><Plus size={14} /></button>
        </div>
        {entries.map((e) => (
          <button key={e.id} className={`nav-btn ${e.id === activeId ? 'active' : ''}`} onClick={() => setActiveId(e.id)}>
            <div>
              <div style={{ fontWeight: 600 }}>{e.date}</div>
              <div className="muted" style={{ fontSize: 11 }}>{e.mood}</div>
            </div>
          </button>
        ))}
      </div>

      {active && (
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="row">
            <input
              type="date"
              className="input"
              style={{ width: 160 }}
              value={active.date}
              onChange={(e) => save(entries.map((x) => (x.id === active.id ? { ...x, date: e.target.value } : x)))}
            />
            <select
              className="select"
              style={{ width: 160 }}
              value={active.mood}
              onChange={(e) => save(entries.map((x) => (x.id === active.id ? { ...x, mood: e.target.value } : x)))}
            >
              <option>Focused</option>
              <option>Calm</option>
              <option>Energized</option>
              <option>Reflective</option>
              <option>Stressed</option>
            </select>
            <input
              className="input"
              style={{ flex: 1 }}
              placeholder="Tags (comma separated)"
              value={active.tags}
              onChange={(e) => save(entries.map((x) => (x.id === active.id ? { ...x, tags: e.target.value } : x)))}
            />
            <button className="btn btn-primary" onClick={reflectWithAi}><Sparkles size={14} /> AI Reflect</button>
          </div>
          <textarea
            className="textarea"
            style={{ minHeight: 360, fontSize: 15 }}
            placeholder="Write your private journal entry..."
            value={active.content}
            onChange={(e) => save(entries.map((x) => (x.id === active.id ? { ...x, content: e.target.value } : x)))}
          />
          {aiReply && (
            <div style={{ background: 'var(--bg-0)', padding: 12, borderRadius: 8, border: '1px solid var(--border)', whiteSpace: 'pre-wrap' }}>
              {aiReply}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

interface Chapter {
  id: string;
  title: string;
  body: string;
  prompt?: string;
  characterIds?: string[];
  locationIds?: string[];
  targetWords?: number;
}

interface BookProject {
  id: string;
  title: string;
  author: string;
  blurb: string;
  minWordsPerChapter?: number;
  chapters: Chapter[];
}

export function BookStudioSection() {
  const [books, setBooks] = useState<BookProject[]>([]);
  const [activeBookId, setActiveBookId] = useState('');
  const [activeChapterId, setActiveChapterId] = useState('');
  const [chapterTab, setChapterTab] = useState<'write' | 'prompt'>('write');
  const [bible, setBible] = useState<{ characters: any[]; locations: any[]; plot?: string; environmentalFactors?: string }>({
    characters: [],
    locations: [],
  });
  const [roleplays, setRoleplays] = useState<any[]>([]);
  const [aiStatus, setAiStatus] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    apiGet<BookProject[]>('/store/books')
      .then((list) => {
        if (list.length > 0) {
          setBooks(list);
          setActiveBookId(list[0].id);
          setActiveChapterId(list[0].chapters[0]?.id || '');
        } else {
          const chId = crypto.randomUUID();
          const init: BookProject = {
            id: crypto.randomUUID(),
            title: 'Untitled Novel',
            author: 'Author Name',
            blurb: 'A gripping story written with local AI.',
            chapters: [{ id: chId, title: 'Chapter 1: The Beginning', body: '', prompt: '', characterIds: [], locationIds: [], targetWords: 1000 }],
          };
          setBooks([init]);
          setActiveBookId(init.id);
          setActiveChapterId(chId);
        }
      })
      .catch(() => {});
    apiGet<any>('/store/story_bible')
      .then((b) => {
        if (b && typeof b === 'object') setBible({ characters: b.characters || [], locations: b.locations || [], plot: b.plot, environmentalFactors: b.environmentalFactors });
      })
      .catch(() => {});
    apiGet<any[]>('/store/roleplay_sessions')
      .then((rp) => { if (Array.isArray(rp)) setRoleplays(rp); })
      .catch(() => {});
  }, []);

  const book = books.find((b) => b.id === activeBookId);
  const chapter = book?.chapters.find((c) => c.id === activeChapterId);

  async function saveBooks(next: BookProject[]) {
    setBooks(next);
    await apiPost('/store/books', next);
  }

  function updateActiveChapter(patch: Partial<Chapter>) {
    if (!book || !chapter) return;
    saveBooks(
      books.map((b) =>
        b.id === book.id
          ? { ...b, chapters: b.chapters.map((c) => (c.id === chapter.id ? { ...c, ...patch } : c)) }
          : b
      )
    );
  }

  function addBook() {
    const chId = crypto.randomUUID();
    const fresh: BookProject = {
      id: crypto.randomUUID(),
      title: `Untitled Book ${books.length + 1}`,
      author: book?.author || 'Author Name',
      blurb: '',
      chapters: [{ id: chId, title: 'Chapter 1', body: '', prompt: '', characterIds: [], locationIds: [], targetWords: 1000 }],
    };
    const next = [fresh, ...books];
    saveBooks(next);
    setActiveBookId(fresh.id);
    setActiveChapterId(chId);
    setChapterTab('prompt');
  }

  function addChapter() {
    if (!book) return;
    const ch: Chapter = {
      id: crypto.randomUUID(),
      title: `Chapter ${book.chapters.length + 1}`,
      body: '',
      prompt: '',
      characterIds: [],
      locationIds: [],
      targetWords: 1000,
    };
    const next = books.map((b) => (b.id === book.id ? { ...b, chapters: [...b.chapters, ch] } : b));
    saveBooks(next);
    setActiveChapterId(ch.id);
    setChapterTab('prompt');
  }

  function exportManuscript(format: 'md' | 'html') {
    if (!book) return;
    const content =
      format === 'md'
        ? `# ${book.title}\n*by ${book.author}*\n\n> ${book.blurb}\n\n` +
          book.chapters.map((c) => `## ${c.title}\n\n${c.body}`).join('\n\n---\n\n')
        : `<!doctype html><html><head><meta charset="utf-8"><title>${book.title}</title><style>body{max-width:700px;margin:40px auto;font-family:Georgia,serif;line-height:1.8;}h1,h2{page-break-before:always;}</style></head><body><h1>${book.title}</h1><p><em>By ${book.author}</em></p><p>${book.blurb}</p>${book.chapters
            .map((c) => `<h2>${c.title}</h2><p>${c.body.replace(/\n/g, '</p><p>')}</p>`)
            .join('')}</body></html>`;
    const blob = new Blob([content], { type: format === 'md' ? 'text/markdown' : 'text/html' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${book.title.replace(/\s+/g, '_')}.${format}`;
    a.click();
  }

  async function generateChapterWithAi() {
    if (!book || !chapter || busy) return;
    setBusy(true);
    setAiStatus('Reading previous edited chapters & writing...');
    try {
      const chIndex = book.chapters.findIndex((c) => c.id === chapter.id);
      // Always read the user's FINAL EDITED body from all prior chapters
      const priorChapters = book.chapters
        .slice(0, chIndex)
        .filter((c) => c.body && c.body.trim())
        .map((c) => `### ${c.title}\n${c.body.trim()}`)
        .join('\n\n')
        .slice(-12000);

      const selChars = bible.characters
        .filter((c) => (chapter.characterIds || []).includes(c.id))
        .map((c) => `- ${c.name}: ${c.description} (Personality: ${c.personality})`)
        .join('\n');
      const selLocs = bible.locations
        .filter((l) => (chapter.locationIds || []).includes(l.id))
        .map((l) => `- ${l.name}: ${l.description}`)
        .join('\n');
      const targetWords = chapter.targetWords || book.minWordsPerChapter || 1000;

      const systemPrompt = [
        `You are a skilled novelist writing "${book.title}" by ${book.author}.`,
        `Write AT LEAST ${targetWords} words for this chapter.`,
        bible.plot ? `Overall Plot: ${bible.plot}` : '',
        bible.environmentalFactors ? `Environmental Factors: ${bible.environmentalFactors}` : '',
        selChars ? `Characters in this chapter:\n${selChars}` : '',
        selLocs ? `Locations in this chapter:\n${selLocs}` : '',
        priorChapters ? `Previous Chapters (final edited canon — continue smoothly from what happened here):\n${priorChapters}` : '',
      ]
        .filter(Boolean)
        .join('\n\n');

      const userPrompt = chapter.prompt?.trim()
        ? `Write ${chapter.title} (~${targetWords} words) about: ${chapter.prompt.trim()}`
        : `Continue writing ${chapter.title} (~${targetWords} words) from:\n\n${chapter.body.slice(-2500)}`;

      const res = await apiPost<{ reply: string }>('/llama/chat', {
        section: 'books',
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      });
      const updatedBody = chapter.body.trim() ? `${chapter.body.trim()}\n\n${res.reply.trim()}` : res.reply.trim();
      updateActiveChapter({ body: updatedBody });
      setChapterTab('write');
      setAiStatus('Chapter written! You can edit it freely here — future chapters will read your final edited version.');
    } catch (e: any) {
      setAiStatus(e.message);
    } finally {
      setBusy(false);
    }
  }

  function importRoleplayAsChapter(rpId: string) {
    const rp = roleplays.find((r) => r.id === rpId);
    if (!rp || !chapter) return;
    const transcript = (rp.messages || []).map((m: any) => `${m.speaker}: ${m.content}`).join('\n\n');
    updateActiveChapter({ body: transcript, title: chapter.title || rp.title });
    setChapterTab('write');
    setAiStatus(`Loaded roleplay "${rp.title}" into ${chapter.title}.`);
  }

  const totalWords =
    book?.chapters.reduce((sum, c) => sum + (c.body.trim() ? c.body.trim().split(/\s+/).length : 0), 0) || 0;

  const selectedCharIds = chapter?.characterIds || [];
  const selectedLocIds = chapter?.locationIds || [];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {book && (
        <>
          <div className="card">
            <div className="row" style={{ justifyContent: 'space-between', marginBottom: 10, flexWrap: 'wrap', gap: 8 }}>
              <div className="row" style={{ gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
                <div className="card-title" style={{ margin: 0 }}><BookOpen size={16} /> Book Writing & Publishing Studio</div>
                <label className="row" style={{ gap: 6, fontSize: 12 }}>
                  <span className="muted">Min Words / Chapter:</span>
                  <input
                    className="input"
                    type="number"
                    min={200}
                    max={15000}
                    step={100}
                    style={{ width: 92, padding: '4px 8px' }}
                    value={book.minWordsPerChapter || 1000}
                    onChange={(e) => {
                      const val = Number(e.target.value) || 1000;
                      saveBooks(books.map((b) => (b.id === book.id ? { ...b, minWordsPerChapter: val } : b)));
                    }}
                  />
                </label>
              </div>
              <div className="row">
                <span className="badge badge-blue">{totalWords.toLocaleString()} words</span>
                <button className="btn" onClick={() => exportManuscript('md')}><Download size={14} /> Export Markdown</button>
                <button className="btn btn-primary" onClick={() => exportManuscript('html')}><Download size={14} /> Export Print HTML / PDF</button>
              </div>
            </div>
            <div className="row" style={{ gap: 6, flexWrap: 'wrap', marginBottom: 10, alignItems: 'center' }}>
              <span className="muted" style={{ fontSize: 11 }}>MY BOOKS:</span>
              {books.map((b) => (
                <button
                  key={b.id}
                  className={`btn ${b.id === activeBookId ? 'btn-primary' : ''}`}
                  style={{ padding: '4px 10px', fontSize: 12 }}
                  onClick={() => {
                    setActiveBookId(b.id);
                    setActiveChapterId(b.chapters[0]?.id || '');
                  }}
                >
                  {b.title || 'Untitled Book'}
                </button>
              ))}
              <button className="btn" style={{ padding: '4px 10px', fontSize: 12 }} onClick={addBook}>
                <Plus size={13} /> New Book
              </button>
            </div>
            <div className="grid-3">
              <input
                className="input"
                placeholder="Book Title"
                value={book.title}
                onChange={(e) => saveBooks(books.map((b) => (b.id === book.id ? { ...b, title: e.target.value } : b)))}
              />
              <input
                className="input"
                placeholder="Author"
                value={book.author}
                onChange={(e) => saveBooks(books.map((b) => (b.id === book.id ? { ...b, author: e.target.value } : b)))}
              />
              <input
                className="input"
                placeholder="Back-cover blurb"
                value={book.blurb}
                onChange={(e) => saveBooks(books.map((b) => (b.id === book.id ? { ...b, blurb: e.target.value } : b)))}
              />
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '230px 1fr', gap: 14 }}>
            <div className="card">
              <div className="row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
                <span className="muted" style={{ fontSize: 11 }}>CHAPTERS</span>
                <button className="btn" style={{ padding: '3px 8px' }} onClick={addChapter}><Plus size={13} /> Add</button>
              </div>
              {book.chapters.map((c) => (
                <button
                  key={c.id}
                  className={`nav-btn ${c.id === activeChapterId ? 'active' : ''}`}
                  onClick={() => setActiveChapterId(c.id)}
                >
                  {c.title}
                </button>
              ))}
            </div>

            {chapter && (
              <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                  <input
                    className="input"
                    style={{ flex: 1, fontWeight: 700 }}
                    value={chapter.title}
                    onChange={(e) => updateActiveChapter({ title: e.target.value })}
                  />
                </div>

                {/* Clear Editor Tabs */}
                <div style={{ display: 'flex', gap: 4, borderBottom: '2px solid var(--border)', paddingBottom: 0 }}>
                  <button
                    className={`btn ${chapterTab === 'prompt' ? 'btn-primary' : ''}`}
                    style={{ borderBottomLeftRadius: 0, borderBottomRightRadius: 0 }}
                    onClick={() => setChapterTab('prompt')}
                  >
                    Prompt the AI (What this chapter is about)
                  </button>
                  <button
                    className={`btn ${chapterTab === 'write' ? 'btn-primary' : ''}`}
                    style={{ borderBottomLeftRadius: 0, borderBottomRightRadius: 0 }}
                    onClick={() => setChapterTab('write')}
                  >
                    Edit Chapter (AI Manuscript)
                  </button>
                </div>

                {aiStatus && <div style={{ fontSize: 12, color: '#93c5fd' }}>{aiStatus}</div>}

                {chapterTab === 'prompt' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10, background: 'var(--bg-0)', padding: 12, borderRadius: 8 }}>
                    <div className="row" style={{ gap: 6, flexWrap: 'wrap', marginBottom: 10, alignItems: 'center' }}>
              <span className="muted" style={{ fontSize: 11 }}>MY BOOKS:</span>
              {books.map((b) => (
                <button
                  key={b.id}
                  className={`btn ${b.id === activeBookId ? 'btn-primary' : ''}`}
                  style={{ padding: '4px 10px', fontSize: 12 }}
                  onClick={() => {
                    setActiveBookId(b.id);
                    setActiveChapterId(b.chapters[0]?.id || '');
                  }}
                >
                  {b.title || 'Untitled Book'}
                </button>
              ))}
              <button className="btn" style={{ padding: '4px 10px', fontSize: 12 }} onClick={addBook}>
                <Plus size={13} /> New Book
              </button>
            </div>
            <div className="grid-3">
                      <div>
                        <label className="muted" style={{ fontSize: 11 }}>Add Characters (pick multiple)</label>
                        <select
                          className="input"
                          value=""
                          onChange={(e) => {
                            if (e.target.value && !selectedCharIds.includes(e.target.value)) {
                              updateActiveChapter({ characterIds: [...selectedCharIds, e.target.value] });
                            }
                          }}
                        >
                          <option value="">+ Select a character...</option>
                          {bible.characters.map((c) => (
                            <option key={c.id} value={c.id}>{c.name}</option>
                          ))}
                        </select>
                        <div className="row" style={{ gap: 4, flexWrap: 'wrap', marginTop: 6 }}>
                          {selectedCharIds.map((id) => {
                            const c = bible.characters.find((x) => x.id === id);
                            return (
                              <span key={id} className="badge badge-blue" style={{ cursor: 'pointer' }} onClick={() => updateActiveChapter({ characterIds: selectedCharIds.filter((x) => x !== id) })}>
                                {c?.name || id} ×
                              </span>
                            );
                          })}
                        </div>
                      </div>

                      <div>
                        <label className="muted" style={{ fontSize: 11 }}>Add Locations (pick multiple)</label>
                        <select
                          className="input"
                          value=""
                          onChange={(e) => {
                            if (e.target.value && !selectedLocIds.includes(e.target.value)) {
                              updateActiveChapter({ locationIds: [...selectedLocIds, e.target.value] });
                            }
                          }}
                        >
                          <option value="">+ Select a location...</option>
                          {bible.locations.map((l) => (
                            <option key={l.id} value={l.id}>{l.name}</option>
                          ))}
                        </select>
                        <div className="row" style={{ gap: 4, flexWrap: 'wrap', marginTop: 6 }}>
                          {selectedLocIds.map((id) => {
                            const l = bible.locations.find((x) => x.id === id);
                            return (
                              <span key={id} className="badge badge-green" style={{ cursor: 'pointer' }} onClick={() => updateActiveChapter({ locationIds: selectedLocIds.filter((x) => x !== id) })}>
                                {l?.name || id} ×
                              </span>
                            );
                          })}
                        </div>
                      </div>

                      <div>
                        <label className="muted" style={{ fontSize: 11 }}>Target Words per Chapter</label>
                        <input
                          className="input"
                          type="number"
                          min={200}
                          max={10000}
                          step={100}
                          value={chapter.targetWords || 1000}
                          onChange={(e) => updateActiveChapter({ targetWords: Number(e.target.value) || 1000 })}
                        />
                      </div>
                    </div>

                    <div className="row" style={{ gap: 8, alignItems: 'center' }}>
                      <label className="muted" style={{ fontSize: 12 }}>Or load a Roleplay Chat as this chapter:</label>
                      <select
                        className="input"
                        style={{ flex: 1 }}
                        value=""
                        onChange={(e) => { if (e.target.value) importRoleplayAsChapter(e.target.value); }}
                      >
                        <option value="">— Select a saved Roleplay chat —</option>
                        {roleplays.map((rp) => (
                          <option key={rp.id} value={rp.id}>{rp.title} ({rp.messages?.length || 0} msgs)</option>
                        ))}
                      </select>
                    </div>

                    <textarea
                      className="textarea"
                      rows={5}
                      placeholder="What would you like this chapter to be about? (e.g., Write a story about a racecar that loves racing...)"
                      value={chapter.prompt || ''}
                      onChange={(e) => updateActiveChapter({ prompt: e.target.value })}
                    />

                    <div className="row" style={{ justifyContent: 'flex-end' }}>
                      <button className="btn btn-primary" onClick={generateChapterWithAi} disabled={busy}>
                        <Sparkles size={14} /> {busy ? 'Writing Chapter...' : 'Generate Chapter into Manuscript'}
                      </button>
                    </div>
                  </div>
                )}

                {chapterTab === 'write' && (
                  <>
                    <div className="row" style={{ justifyContent: 'flex-end' }}>
                      <button className="btn btn-primary" onClick={generateChapterWithAi} disabled={busy}>
                        <Sparkles size={14} /> {busy ? 'Writing...' : 'AI Continue Chapter'}
                      </button>
                    </div>
                    <textarea
                      className="textarea"
                      style={{ minHeight: 400, fontFamily: 'Georgia, serif', fontSize: 15, lineHeight: 1.8 }}
                      placeholder="Write or edit your chapter here... (The AI will read your final edited text here when writing the next chapter.)"
                      value={chapter.body}
                      onChange={(e) => updateActiveChapter({ body: e.target.value })}
                    />
                  </>
                )}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
