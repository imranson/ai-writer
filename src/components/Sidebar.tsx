import { BookOpen, ChevronDown, Cloud, FileText, LayoutTemplate, Plus, Settings2, Sparkles } from 'lucide-react';
import type { WriterDocument } from '../lib/types';
import { FORMATS } from '../lib/config';

interface SidebarProps {
  documents: WriterDocument[];
  activeId: string;
  open: boolean;
  onSelect: (id: string) => void;
  onNew: () => void;
  onDocuments: () => void;
  onTemplates: () => void;
  onSettings: () => void;
}

export function Sidebar({ documents, activeId, open, onSelect, onNew, onDocuments, onTemplates, onSettings }: SidebarProps) {
  return (
    <aside className={`sidebar ${open ? 'sidebar--open' : ''}`}>
      <div className="brand-row">
        <div className="brand-mark" aria-hidden="true"><span>f</span><i /></div>
        <span className="brand-name">forme</span>
        <span className="brand-beta">BETA</span>
      </div>

      <button className="workspace-switcher" onClick={onDocuments}>
        <span className="workspace-avatar">P</span>
        <span><strong>Personal workspace</strong><small>{documents.length} document{documents.length === 1 ? '' : 's'}</small></span>
        <ChevronDown size={14} />
      </button>

      <button className="new-document-button" onClick={onNew}><Plus size={17} /> New document <kbd>⌘ N</kbd></button>

      <nav className="primary-nav" aria-label="Main navigation">
        <button className="nav-item active" onClick={onDocuments}><FileText size={17} /> My documents <span>{documents.length}</span></button>
        <button className="nav-item" onClick={onTemplates}><LayoutTemplate size={17} /> Templates</button>
      </nav>

      <div className="recent-heading"><span>RECENT DOCUMENTS</span><button aria-label="Create a new document" onClick={onNew}><Plus size={14} /></button></div>
      <div className="recent-documents">
        {documents.slice(0, 5).map((document) => {
          const format = FORMATS.find((item) => item.id === document.format);
          return <button key={document.id} className={`recent-document ${activeId === document.id ? 'selected' : ''}`} onClick={() => onSelect(document.id)}>
            <span className="recent-file-icon"><FileText size={15} /></span>
            <span className="recent-file-copy"><strong>{document.title || 'Untitled document'}</strong><small>{format?.shortName || 'Document'} · {formatDate(document.updatedAt)}</small></span>
          </button>;
        })}
      </div>

      <div className="sidebar-bottom">
        <button className="explore-card" onClick={onTemplates}>
          <span className="explore-icon"><Sparkles size={17} /></span>
          <span><strong>Not sure where to start?</strong><small>Explore our writing templates <span>↗</span></small></span>
        </button>
        <div className="model-status"><span className="status-dot" /><Cloud size={14} /><span>Ollama Cloud</span><small>AI powered</small></div>
        <button className="settings-link" onClick={onSettings}><Settings2 size={16} /> Preferences <span>⌘ ,</span></button>
        <div className="sidebar-footnote"><BookOpen size={12} /> Made for your best thinking.</div>
      </div>
    </aside>
  );
}

function formatDate(value: string) {
  const date = new Date(value);
  const now = new Date();
  if (date.toDateString() === now.toDateString()) return 'Today';
  return new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric' }).format(date);
}
