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
}

interface BookProject {
  id: string;
  title: string;
  author: string;
  blurb: string;
  chapters: Chapter[];
}

export function BookStudioSection() {
  const [books, setBooks] = useState<BookProject[]>([]);
  const [activeBookId, setActiveBookId] = useState('');
  const [activeChapterId, setActiveChapterId] = useState('');
  const [aiStatus, setAiStatus] = useState('');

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
            chapters: [{ id: chId, title: 'Chapter 1: The Beginning', body: '' }],
          };
          setBooks([init]);
          setActiveBookId(init.id);
          setActiveChapterId(chId);
        }
      })
      .catch(() => {});
  }, []);

  const book = books.find((b) => b.id === activeBookId);
  const chapter = book?.chapters.find((c) => c.id === activeChapterId);

  async function saveBooks(next: BookProject[]) {
    setBooks(next);
    await apiPost('/store/books', next);
  }

  function addChapter() {
    if (!book) return;
    const ch: Chapter = { id: crypto.randomUUID(), title: `Chapter ${book.chapters.length + 1}`, body: '' };
    const next = books.map((b) => (b.id === book.id ? { ...b, chapters: [...b.chapters, ch] } : b));
    saveBooks(next);
    setActiveChapterId(ch.id);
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

  async function continueChapterWithAi() {
    if (!book || !chapter) return;
    setAiStatus('Co-authoring next paragraphs...');
    try {
      const res = await apiPost<{ reply: string }>('/llama/chat', {
        section: 'books',
        messages: [
          { role: 'system', content: `You are a skilled book co-author helping write "${book.title}". Continue the scene smoothly.` },
          { role: 'user', content: `Chapter: ${chapter.title}\n\n${chapter.body.slice(-2500)}\n\nContinue writing 2 paragraphs:` },
        ],
      });
      const updatedBody = `${chapter.body}\n\n${res.reply}`.trim();
      saveBooks(
        books.map((b) =>
          b.id === book.id
            ? { ...b, chapters: b.chapters.map((c) => (c.id === chapter.id ? { ...c, body: updatedBody } : c)) }
            : b
        )
      );
      setAiStatus('Appended AI continuation!');
    } catch (e: any) {
      setAiStatus(e.message);
    }
  }

  const totalWords =
    book?.chapters.reduce((sum, c) => sum + (c.body.trim() ? c.body.trim().split(/\s+/).length : 0), 0) || 0;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {book && (
        <>
          <div className="card">
            <div className="row" style={{ justifyContent: 'space-between', marginBottom: 10 }}>
              <div className="card-title" style={{ margin: 0 }}><BookOpen size={16} /> Book Writing & Publishing Studio</div>
              <div className="row">
                <span className="badge badge-blue">{totalWords.toLocaleString()} words</span>
                <button className="btn" onClick={() => exportManuscript('md')}><Download size={14} /> Export Markdown</button>
                <button className="btn btn-primary" onClick={() => exportManuscript('html')}><Download size={14} /> Export Print HTML / PDF</button>
              </div>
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
                <div className="row">
                  <input
                    className="input"
                    style={{ flex: 1, fontWeight: 700 }}
                    value={chapter.title}
                    onChange={(e) =>
                      saveBooks(
                        books.map((b) =>
                          b.id === book.id
                            ? { ...b, chapters: b.chapters.map((c) => (c.id === chapter.id ? { ...c, title: e.target.value } : c)) }
                            : b
                        )
                      )
                    }
                  />
                  <button className="btn btn-primary" onClick={continueChapterWithAi}>
                    <Sparkles size={14} /> AI Co-Author Continue
                  </button>
                </div>
                {aiStatus && <div className="muted" style={{ fontSize: 12 }}>{aiStatus}</div>}
                <textarea
                  className="textarea"
                  style={{ minHeight: 400, fontFamily: 'Georgia, serif', fontSize: 15, lineHeight: 1.8 }}
                  placeholder="Write your chapter here..."
                  value={chapter.body}
                  onChange={(e) =>
                    saveBooks(
                      books.map((b) =>
                        b.id === book.id
                          ? { ...b, chapters: b.chapters.map((c) => (c.id === chapter.id ? { ...c, body: e.target.value } : c)) }
                          : b
                      )
                    )
                  }
                />
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
