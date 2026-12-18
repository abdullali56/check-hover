import React, { useMemo, useState } from 'react';
import { Check, Edit3, FileText, Save, Trash2, X } from 'lucide-react';
import { DxbRawFlight } from '../types/flight';
import { formatFlightNumber, getCurrentDxbShift } from '../utils/flightUtils';
import { useFlightOperationalNote } from '../utils/flightNotesStore';

interface ArrivalNotesPanelProps {
  flight: DxbRawFlight | null;
  operator: { id: string; name: string };
  onClose: () => void;
}

function formatNoteTime(timestamp: number): string {
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Dubai',
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date(timestamp));
  } catch {
    return new Date(timestamp).toLocaleString();
  }
}

export const ArrivalNotesPanel: React.FC<ArrivalNotesPanelProps> = ({ flight, operator, onClose }) => {
  const opsNote = useFlightOperationalNote(flight, operator);
  const currentShift = useMemo(() => getCurrentDxbShift(), []);
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [editingNoteText, setEditingNoteText] = useState('');

  return (
    <div
      data-design-id="arrivals-notes-panel"
      data-design-name="Arrival Notes"
      data-design-type="Panel"
      data-design-path="DXB OPS → Arrivals Module → Arrivals Feed → Notes"
      className="flex flex-col min-h-0 h-full"
    >
      <div className="px-3 py-2.5 border-b border-[var(--theme-border)] bg-[var(--theme-header-bg)] flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-md bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-500 shrink-0">
            <FileText className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-bold font-mono text-[var(--theme-text)] leading-tight">Notebook.txt</div>
            <div className="text-[10px] font-mono text-[var(--theme-text-secondary)] truncate">
              {currentShift === 'MORNING' ? 'Morning Shift (05:00 - 17:00)' : 'Night Shift (17:00 - 05:00)'} GST
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1.5 rounded-md text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] hover:bg-[var(--theme-hover)] border border-[var(--theme-border)]"
          title="Hide Notebook.txt"
          aria-label="Hide Notebook.txt"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-3 scrollbar-thin">
        {!flight ? (
          <div className="text-[11px] font-mono text-[var(--theme-text-secondary)] leading-relaxed">
            Click an arrival row to select a flight. Its shared operational notes show here.
          </div>
        ) : (
          <>
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="text-xs font-mono font-bold text-amber-500">
                {formatFlightNumber(flight.flightNumber)}
              </span>
              <span className="text-[10px] font-mono text-[var(--theme-text-secondary)] truncate">
                {flight.airlineName || '—'}
              </span>
            </div>

            {/* Quick Context Tag Chips */}
            <div className="flex flex-wrap items-center gap-1 text-[10px] font-mono">
              {['Gate Change', 'Rush Transfer', 'ITT Bus Dispatched', 'Escort Assigned', 'WCHR / Medical', 'Stand Verified', 'AOCC Notified'].map((tag) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => {
                    const prefix = opsNote.draftText.trim() ? `${opsNote.draftText.trim()} · ` : '';
                    const updated = `${prefix}[${tag}]`;
                    opsNote.setDraftText(updated);
                    void opsNote.saveNote(updated);
                  }}
                  className="px-2 py-0.5 rounded-lg bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] text-[var(--theme-text-secondary)] hover:text-amber-400 border border-[var(--theme-border)] transition-colors cursor-pointer"
                >
                  +{tag}
                </button>
              ))}
            </div>

            <textarea
              value={opsNote.draftText}
              onChange={(e) => opsNote.setDraftText(e.target.value)}
              placeholder="Add a shared note for this arrival..."
              rows={3}
              className="w-full p-2.5 bg-[var(--theme-bg)] border border-[var(--theme-border)] focus:border-amber-400 rounded-lg font-mono text-xs text-[var(--theme-text)] placeholder:text-[var(--theme-text-secondary)]/70 outline-none leading-relaxed resize-y"
            />

            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-mono text-[var(--theme-text-secondary)]">
                {opsNote.saveStatus === 'saved' ? (
                  <span className="text-emerald-500 font-bold flex items-center gap-1">
                    <Check className="w-3 h-3" /> Shared note saved
                  </span>
                ) : (
                  'Everyone can view. Only the author can edit or delete.'
                )}
              </span>
              <button
                type="button"
                onClick={() => void opsNote.saveNote()}
                disabled={!opsNote.draftText.trim()}
                className="px-2.5 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-[var(--theme-on-warning)] text-xs font-mono font-bold flex items-center gap-1 shadow-sm cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shrink-0"
              >
                <Save className="w-3.5 h-3.5" />
                <span>Save</span>
              </button>
            </div>

            {opsNote.error && (
              <div role="alert" className="text-[11px] font-mono text-rose-400">{opsNote.error}</div>
            )}

            <div className="space-y-2">
              <div className="text-[10px] font-mono font-bold uppercase text-[var(--theme-text-secondary)]">
                Shared Notes ({opsNote.activeNotes.length})
                {opsNote.isLoading && <span className="ml-2 text-amber-400">Loading…</span>}
              </div>
              {opsNote.activeNotes.map((note) => {
                const isOwner = note.authorId === operator.id;
                const isEditing = editingNoteId === note.id;
                return (
                  <article key={note.id} className="rounded-lg border border-[var(--theme-border)] bg-[var(--theme-bg)] p-2.5 space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="text-[10px] font-mono text-[var(--theme-text-secondary)]">
                        <strong className="text-amber-400">{note.authorName}</strong>
                        <span> · {formatNoteTime(note.createdAt)}</span>
                      </div>
                      {isOwner && !isEditing && (
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingNoteId(note.id);
                              setEditingNoteText(note.noteText);
                            }}
                            className="p-1 rounded text-[var(--theme-text-secondary)] hover:text-amber-400 hover:bg-[var(--theme-hover)]"
                            title="Edit your note"
                          >
                            <Edit3 className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              if (window.confirm('Delete your shared note? Its history will remain visible.')) {
                                void opsNote.deleteNote(note.id);
                              }
                            }}
                            className="p-1 rounded text-[var(--theme-text-secondary)] hover:text-rose-400 hover:bg-[var(--theme-hover)]"
                            title="Delete your note"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      )}
                    </div>
                    {isEditing ? (
                      <div className="space-y-2">
                        <textarea
                          value={editingNoteText}
                          onChange={(e) => setEditingNoteText(e.target.value)}
                          rows={2}
                          className="w-full p-2 bg-[var(--theme-card)] border border-[var(--theme-border)] focus:border-amber-400 rounded-lg font-mono text-xs text-[var(--theme-text)] outline-none resize-y"
                        />
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setEditingNoteId(null)}
                            className="px-2 py-0.5 rounded text-[10px] font-mono border border-[var(--theme-border)] text-[var(--theme-text-secondary)]"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              if (await opsNote.updateNote(note.id, editingNoteText)) setEditingNoteId(null);
                            }}
                            disabled={!editingNoteText.trim()}
                            className="px-2 py-0.5 rounded text-[10px] font-mono bg-amber-500 text-[var(--theme-on-warning)] font-bold disabled:opacity-50"
                          >
                            Save
                          </button>
                        </div>
                      </div>
                    ) : (
                      <p className="text-xs text-[var(--theme-text)] whitespace-pre-wrap break-words">{note.noteText}</p>
                    )}
                  </article>
                );
              })}
              {!opsNote.isLoading && opsNote.activeNotes.length === 0 && (
                <div className="text-[11px] text-[var(--theme-text-secondary)]">No shared notes for this arrival yet.</div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
};
