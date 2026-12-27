import React, { useEffect, useRef, useState } from 'react';
import { FileText, Table2, Plus, Save, Download, Sparkles } from 'lucide-react';
import { apiGet, apiPost } from '../lib/api';

interface DocItem {
  id: string;
  title: string;
  html: string;
  updatedAt: string;
}

interface SheetItem {
  id: string;
  title: string;
  rows: string[][];
  updatedAt: string;
}

function createEmptyGrid(r = 12, c = 7): string[][] {
  return Array.from({ length: r }, () => Array.from({ length: c }, () => ''));
}

function colLetter(idx: number) {
  return String.fromCharCode(65 + idx);
}

function evalCell(raw: string, grid: string[][]): string {
  if (!raw || !raw.startsWith('=')) return raw;
  const expr = raw.slice(1).trim().toUpperCase();
  try {
    const sumMatch = expr.match(/^SUM\(([A-Z])(\d+):([A-Z])(\d+)\)$/);
    if (sumMatch) {
      const c1 = sumMatch[1].charCodeAt(0) - 65;
      const r1 = Number(sumMatch[2]) - 1;
      const c2 = sumMatch[3].charCodeAt(0) - 65;
      const r2 = Number(sumMatch[4]) - 1;
      let total = 0;
      for (let r = Math.min(r1, r2); r <= Math.max(r1, r2); r++) {
        for (let c = Math.min(c1, c2); c <= Math.max(c1, c2); c++) {
          const v = Number(evalCell(grid[r]?.[c] || '0', grid));
          if (!Number.isNaN(v)) total += v;
        }
      }
      return String(Number(total.toFixed(4)));
    }
    const avgMatch = expr.match(/^AVG\(([A-Z])(\d+):([A-Z])(\d+)\)$/);
    if (avgMatch) {
      const c1 = avgMatch[1].charCodeAt(0) - 65;
      const r1 = Number(avgMatch[2]) - 1;
      const c2 = avgMatch[3].charCodeAt(0) - 65;
      const r2 = Number(avgMatch[4]) - 1;
      let total = 0;
      let count = 0;
      for (let r = Math.min(r1, r2); r <= Math.max(r1, r2); r++) {
        for (let c = Math.min(c1, c2); c <= Math.max(c1, c2); c++) {
          const v = Number(evalCell(grid[r]?.[c] || '', grid));
          if (!Number.isNaN(v)) {
            total += v;
            count++;
          }
        }
      }
      return count ? String(Number((total / count).toFixed(4))) : '0';
    }
    // Simple cell reference arithmetic like =A1+B1*2
    const replaced = expr.replace(/([A-Z])(\d+)/g, (_, col, row) => {
      const ci = col.charCodeAt(0) - 65;
      const ri = Number(row) - 1;
      const v = Number(evalCell(grid[ri]?.[ci] || '0', grid));
      return Number.isNaN(v) ? '0' : String(v);
    });
    if (/^[0-9+\-*/().\s]+$/.test(replaced)) {
      const val = Function(`"use strict"; return (${replaced})`)();
      return String(Number(Number(val).toFixed(4)));
    }
  } catch {
    return '#ERR';
  }
  return raw;
}

export function DocsAndSheetsSection() {
  const [mode, setMode] = useState<'docs' | 'sheets' | 'scratchpad'>('docs');
  const [docs, setDocs] = useState<DocItem[]>([]);
  const [activeDocId, setActiveDocId] = useState<string>('');
  const [sheets, setSheets] = useState<SheetItem[]>([]);
  const [activeSheetId, setActiveSheetId] = useState<string>('');
  const [focusedCell, setFocusedCell] = useState<{ r: number; c: number } | null>(null);
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiStatus, setAiStatus] = useState('');
  const [spGoal, setSpGoal] = useState('');
  const [spPasses, setSpPasses] = useState(3);
  const [spBusy, setSpBusy] = useState(false);
  const [spNotes, setSpNotes] = useState('');
  const [spFinal, setSpFinal] = useState('');
  const editorRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    apiGet<DocItem[]>('/store/docs')
      .then((list) => {
        if (list.length > 0) {
          setDocs(list);
          setActiveDocId(list[0].id);
        } else {
          const init: DocItem = {
            id: crypto.randomUUID(),
            title: 'Untitled Document',
            html: '<h2>Welcome to Aether Docs</h2><p>Start typing here, or use the local AI assistant to draft, summarize, or rewrite.</p>',
            updatedAt: new Date().toISOString(),
          };
          setDocs([init]);
          setActiveDocId(init.id);
        }
      })
      .catch(() => {});

    apiGet<SheetItem[]>('/store/sheets')
      .then((list) => {
        if (list.length > 0) {
          setSheets(list);
          setActiveSheetId(list[0].id);
        } else {
          const grid = createEmptyGrid();
          grid[0][0] = 'Item';
          grid[0][1] = 'Cost';
          grid[1][0] = 'GPU Upgrade';
          grid[1][1] = '800';
          grid[2][0] = 'NVMe SSD';
          grid[2][1] = '150';
          grid[3][0] = 'Total';
          grid[3][1] = '=SUM(B2:B3)';
          const init: SheetItem = {
            id: crypto.randomUUID(),
            title: 'Budget Sheet',
            rows: grid,
            updatedAt: new Date().toISOString(),
          };
          setSheets([init]);
          setActiveSheetId(init.id);
        }
      })
      .catch(() => {});
  }, []);

  const activeDoc = docs.find((d) => d.id === activeDocId);
  const activeSheet = sheets.find((s) => s.id === activeSheetId);

  useEffect(() => {
    if (mode === 'docs' && editorRef.current && activeDoc) {
      if (editorRef.current.innerHTML !== activeDoc.html) {
        editorRef.current.innerHTML = activeDoc.html;
      }
    }
  }, [activeDocId, mode]);

  async function saveDocs(next: DocItem[]) {
    setDocs(next);
    await apiPost('/store/docs', next);
  }

  async function saveSheets(next: SheetItem[]) {
    setSheets(next);
    await apiPost('/store/sheets', next);
  }

  function newDoc() {
    const item: DocItem = {
      id: crypto.randomUUID(),
      title: `Document ${docs.length + 1}`,
      html: '<p></p>',
      updatedAt: new Date().toISOString(),
    };
    saveDocs([item, ...docs]);
    setActiveDocId(item.id);
  }

  function newSheet() {
    const item: SheetItem = {
      id: crypto.randomUUID(),
      title: `Sheet ${sheets.length + 1}`,
      rows: createEmptyGrid(),
      updatedAt: new Date().toISOString(),
    };
    saveSheets([item, ...sheets]);
    setActiveSheetId(item.id);
  }

  function exportCsv() {
    if (!activeSheet) return;
    const csv = activeSheet.rows
      .map((row) => row.map((cell) => `"${evalCell(cell, activeSheet.rows).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${activeSheet.title || 'sheet'}.csv`;
    a.click();
  }

  function exportDocHtml() {
    if (!activeDoc) return;
    const blob = new Blob([`<!doctype html><html><body>${activeDoc.html}</body></html>`], { type: 'text/html' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${activeDoc.title || 'document'}.html`;
    a.click();
  }

  async function askDocsAi() {
    if (!aiPrompt.trim()) return;
    setAiStatus('Thinking...');
    try {
      const contextText = mode === 'docs' ? editorRef.current?.innerText || '' : JSON.stringify(activeSheet?.rows || []);
      const res = await apiPost<{ reply: string }>('/llama/chat', {
        section: 'docs',
        messages: [
          { role: 'system', content: 'You are a helpful document and spreadsheet assistant. Be concise and direct.' },
          { role: 'user', content: `Current ${mode} content:\n${contextText.slice(0, 3000)}\n\nRequest: ${aiPrompt}` },
        ],
      });
      if (mode === 'docs' && editorRef.current && activeDoc) {
        editorRef.current.innerHTML += `<p>${res.reply.replace(/\n/g, '<br/>')}</p>`;
        const next = docs.map((d) =>
          d.id === activeDoc.id ? { ...d, html: editorRef.current!.innerHTML, updatedAt: new Date().toISOString() } : d
        );
        saveDocs(next);
      }
      setAiStatus(`Inserted response from ${res.reply ? 'local model' : 'model'}`);
      setAiPrompt('');
    } catch (e: any) {
      setAiStatus(e.message);
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div className="row">
          <button className={`btn ${mode === 'docs' ? 'btn-primary' : ''}`} onClick={() => setMode('docs')}>
            <FileText size={15} /> Docs (Word Processor)
          </button>
          <button className={`btn ${mode === 'sheets' ? 'btn-primary' : ''}`} onClick={() => setMode('sheets')}>
            <Table2 size={15} /> Sheets (Spreadsheets)
          </button>
          <button className={`btn ${mode === 'scratchpad' ? 'btn-primary' : ''}`} onClick={() => setMode('scratchpad')}>
            <Sparkles size={15} /> Scratchpad Agent (Infinite Memory)
          </button>
        </div>
        <div className="row">
          {mode === 'docs' ? (
            <>
              <button className="btn" onClick={newDoc}><Plus size={14} /> New Doc</button>
              <button className="btn" onClick={exportDocHtml}><Download size={14} /> Export HTML</button>
            </>
          ) : (
            <>
              <button className="btn" onClick={newSheet}><Plus size={14} /> New Sheet</button>
              <button className="btn" onClick={exportCsv}><Download size={14} /> Export CSV</button>
            </>
          )}
        </div>
      </div>

      {/* AI Helper Bar */}
      <div className="card" style={{ padding: 10 }}>
        <div className="row">
          <Sparkles size={16} color="#38bdf8" />
          <input
            className="input"
            style={{ flex: 1 }}
            placeholder={mode === 'docs' ? 'Ask local AI to draft, expand, or rewrite this document...' : 'Ask local AI for a formula or table analysis...'}
            value={aiPrompt}
            onChange={(e) => setAiPrompt(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && askDocsAi()}
          />
          <button className="btn btn-primary" onClick={askDocsAi}>Run AI</button>
        </div>
        {aiStatus && <div className="muted" style={{ fontSize: 12, marginTop: 6 }}>{aiStatus}</div>}
      </div>

      {mode === 'scratchpad' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="card">
            <div className="card-title"><Sparkles size={16} color="#38bdf8" /> Scratchpad Agent (Think → Write Notes → Clear Memory → Final Document)</div>
            <p className="muted" style={{ margin: '0 0 10px', fontSize: 12 }}>
              Each pass starts with a fresh context window, writes concise notes to <code>data/scratchpad.md</code>, and at the end compiles all notes into one clean final document without ever overflowing memory.
            </p>
            <div className="row">
              <input
                className="input"
                style={{ flex: 1 }}
                placeholder="Enter your document, research, or chapter goal..."
                value={spGoal}
                onChange={(e) => setSpGoal(e.target.value)}
              />
              <label className="muted" style={{ fontSize: 12 }}>Passes:</label>
              <input
                className="input"
                type="number"
                min={1}
                max={6}
                style={{ width: 68 }}
                value={spPasses}
                onChange={(e) => setSpPasses(Number(e.target.value))}
              />
              <button
                className="btn btn-primary"
                disabled={spBusy || !spGoal.trim()}
                onClick={async () => {
                  setSpBusy(true);
                  setSpNotes('Thinking & writing scratchpad notes...');
                  setSpFinal('Waiting for all passes to finish...');
                  try {
                    const res = await apiPost<{ scratchpad: string; finalDocument: string }>('/scratchpad/run', {
                      goal: spGoal,
                      passes: spPasses,
                    });
                    setSpNotes(res.scratchpad);
                    setSpFinal(res.finalDocument);
                  } catch (e: any) {
                    setSpFinal(`Error: ${e.message}`);
                  } finally {
                    setSpBusy(false);
                  }
                }}
              >
                {spBusy ? 'Working…' : 'Run Scratchpad Agent'}
              </button>
            </div>
          </div>

          <div className="grid-2">
            <div className="card">
              <div className="card-title">Scratchpad Notes (data/scratchpad.md)</div>
              <pre style={{ whiteSpace: 'pre-wrap', fontSize: 12, color: 'var(--text-1)', maxHeight: 420, overflowY: 'auto', margin: 0 }}>
                {spNotes || 'Notes written during each thinking pass will appear here.'}
              </pre>
            </div>
            <div className="card">
              <div className="row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
                <div className="card-title" style={{ margin: 0 }}>Final Output Document</div>
                {spFinal && !spBusy && (
                  <button
                    className="btn btn-primary"
                    onClick={() => {
                      const item: DocItem = {
                        id: crypto.randomUUID(),
                        title: spGoal.slice(0, 40) || 'Scratchpad Document',
                        html: `<p>${spFinal.replace(/\n\n/g, '</p><p>').replace(/\n/g, '<br/>')}</p>`,
                        updatedAt: new Date().toISOString(),
                      };
                      saveDocs([item, ...docs]);
                      setActiveDocId(item.id);
                      setMode('docs');
                    }}
                  >
                    Open in Docs
                  </button>
                )}
              </div>
              <div style={{ whiteSpace: 'pre-wrap', lineHeight: 1.7, maxHeight: 420, overflowY: 'auto' }}>
                {spFinal || 'The synthesized final document will appear here once all passes complete.'}
              </div>
            </div>
          </div>
        </div>
      )}

      {mode === 'docs' && activeDoc && (
        <div style={{ display: 'grid', gridTemplateColumns: '210px 1fr', gap: 14 }}>
          <div className="card" style={{ padding: 10 }}>
            <div className="muted" style={{ fontSize: 11, marginBottom: 8 }}>DOCUMENTS</div>
            {docs.map((d) => (
              <button
                key={d.id}
                className={`nav-btn ${d.id === activeDoc.id ? 'active' : ''}`}
                onClick={() => setActiveDocId(d.id)}
              >
                <FileText size={14} /> {d.title}
              </button>
            ))}
          </div>

          <div className="card">
            <div className="row" style={{ marginBottom: 10 }}>
              <input
                className="input"
                style={{ fontWeight: 700, fontSize: 15, flex: 1 }}
                value={activeDoc.title}
                onChange={(e) => {
                  const next = docs.map((d) => (d.id === activeDoc.id ? { ...d, title: e.target.value } : d));
                  saveDocs(next);
                }}
              />
              <button className="btn" onClick={() => document.execCommand('bold')}><b>B</b></button>
              <button className="btn" onClick={() => document.execCommand('italic')}><i>I</i></button>
              <button className="btn" onClick={() => document.execCommand('formatBlock', false, 'h2')}>H2</button>
              <button className="btn" onClick={() => document.execCommand('insertUnorderedList')}>List</button>
              <button
                className="btn btn-primary"
                onClick={() => {
                  const next = docs.map((d) =>
                    d.id === activeDoc.id
                      ? { ...d, html: editorRef.current?.innerHTML || '', updatedAt: new Date().toISOString() }
                      : d
                  );
                  saveDocs(next);
                }}
              >
                <Save size={14} /> Save
              </button>
            </div>

            <div
              ref={editorRef}
              className="doc-editor"
              contentEditable
              suppressContentEditableWarning
              onBlur={() => {
                const next = docs.map((d) =>
                  d.id === activeDoc.id
                    ? { ...d, html: editorRef.current?.innerHTML || '', updatedAt: new Date().toISOString() }
                    : d
                );
                saveDocs(next);
              }}
            />
          </div>
        </div>
      )}

      {mode === 'sheets' && activeSheet && (
        <div style={{ display: 'grid', gridTemplateColumns: '210px 1fr', gap: 14 }}>
          <div className="card" style={{ padding: 10 }}>
            <div className="muted" style={{ fontSize: 11, marginBottom: 8 }}>SPREADSHEETS</div>
            {sheets.map((s) => (
              <button
                key={s.id}
                className={`nav-btn ${s.id === activeSheet.id ? 'active' : ''}`}
                onClick={() => setActiveSheetId(s.id)}
              >
                <Table2 size={14} /> {s.title}
              </button>
            ))}
          </div>

          <div className="card" style={{ overflowX: 'auto' }}>
            <div className="row" style={{ marginBottom: 10 }}>
              <input
                className="input"
                style={{ fontWeight: 700, width: 240 }}
                value={activeSheet.title}
                onChange={(e) => {
                  const next = sheets.map((s) => (s.id === activeSheet.id ? { ...s, title: e.target.value } : s));
                  saveSheets(next);
                }}
              />
              <span className="muted" style={{ fontSize: 12 }}>
                Supports formulas: <code>=SUM(B2:B5)</code>, <code>=AVG(B2:B5)</code>, <code>=B2+C2</code>
              </span>
              <button
                className="btn"
                onClick={() => {
                  const cols = activeSheet.rows[0]?.length || 7;
                  const nextRows = [...activeSheet.rows, Array.from({ length: cols }, () => '')];
                  saveSheets(sheets.map((s) => (s.id === activeSheet.id ? { ...s, rows: nextRows } : s)));
                }}
              >
                + Row
              </button>
            </div>

            <table className="sheet-table">
              <thead>
                <tr>
                  <th style={{ minWidth: 38 }}>#</th>
                  {activeSheet.rows[0]?.map((_, ci) => (
                    <th key={ci}>{colLetter(ci)}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {activeSheet.rows.map((row, ri) => (
                  <tr key={ri}>
                    <th style={{ minWidth: 38 }}>{ri + 1}</th>
                    {row.map((cell, ci) => {
                      const isFocused = focusedCell?.r === ri && focusedCell?.c === ci;
                      return (
                        <td key={ci}>
                          <input
                            className="sheet-cell-input"
                            value={isFocused ? cell : evalCell(cell, activeSheet.rows)}
                            onFocus={() => setFocusedCell({ r: ri, c: ci })}
                            onBlur={() => setFocusedCell(null)}
                            onChange={(e) => {
                              const nextRows = activeSheet.rows.map((r, rIdx) =>
                                rIdx === ri ? r.map((v, cIdx) => (cIdx === ci ? e.target.value : v)) : r
                              );
                              saveSheets(
                                sheets.map((s) => (s.id === activeSheet.id ? { ...s, rows: nextRows } : s))
                              );
                            }}
                          />
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
