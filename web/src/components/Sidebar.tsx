import { useState } from 'react';
import { getFormat } from '../../../shared/formats';
import type { Doc } from '../store';
import { relativeTime } from '../text';
import { Icon } from './Icon';

interface Props {
  docs: Doc[];
  activeId: string | null;
  onOpen: (id: string) => void;
  onNew: () => void;
  onDelete: (id: string) => void;
  onDuplicate: (id: string) => void;
  onClose: () => void;
}

export function Sidebar({ docs, activeId, onOpen, onNew, onDelete, onDuplicate, onClose }: Props) {
  const [q, setQ] = useState('');
  const [confirm, setConfirm] = useState<string | null>(null);
  const shown = q.trim()
    ? docs.filter((d) => `${d.title} ${getFormat(d.brief.formatId).name} ${d.content.slice(0, 2000)}`.toLowerCase().includes(q.trim().toLowerCase()))
    : docs;

  return (
    <>
      <div className="scrim" onClick={onClose} />
      <aside className="sidebar" aria-label="Documents">
        <div className="sidebar-head">
          <span className="strong">Documents</span>
          <button className="icon-btn" onClick={onClose} title="Close">
            <Icon name="x" />
          </button>
        </div>
        <button className="btn primary block" onClick={onNew}>
          <Icon name="plus" /> New document
        </button>
        <label className="search">
          <Icon name="search" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" aria-label="Search documents" />
        </label>
        <div className="doc-list">
          {shown.length === 0 && <p className="muted small pad">{docs.length ? 'No matches.' : 'No documents yet.'}</p>}
          {shown.map((d) => (
            <div key={d.id} className={`doc-item${d.id === activeId ? ' active' : ''}`}>
              <button className="doc-open" onClick={() => onOpen(d.id)}>
                <span className="glyph sm">{getFormat(d.brief.formatId).glyph}</span>
                <span className="doc-text">
                  <span className="doc-name">{d.title}</span>
                  <span className="muted small">
                    {getFormat(d.brief.formatId).name} · {relativeTime(d.updatedAt)}
                  </span>
                </span>
              </button>
              {confirm === d.id ? (
                <span className="confirm">
                  <button className="btn danger xs" onClick={() => onDelete(d.id)}>
                    Delete
                  </button>
                  <button className="btn ghost xs" onClick={() => setConfirm(null)}>
                    Keep
                  </button>
                </span>
              ) : (
                <span className="doc-actions">
                  <button className="icon-btn" title="Duplicate" onClick={() => onDuplicate(d.id)}>
                    <Icon name="duplicate" size={14} />
                  </button>
                  <button className="icon-btn" title="Delete" onClick={() => setConfirm(d.id)}>
                    <Icon name="trash" size={14} />
                  </button>
                </span>
              )}
            </div>
          ))}
        </div>
        <p className="muted small pad">Documents are saved in this browser only.</p>
      </aside>
    </>
  );
}
