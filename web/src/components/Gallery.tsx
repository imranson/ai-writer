import { CATEGORIES, FORMATS } from '../../../shared/formats';
import type { Doc } from '../store';
import { relativeTime } from '../text';
import { getFormat } from '../../../shared/formats';

export function Gallery({ onPick, recent, onOpen }: { onPick: (formatId: string) => void; recent: Doc[]; onOpen: (id: string) => void }) {
  return (
    <div className="gallery">
      <header className="gallery-head">
        <h1>What are you writing today?</h1>
        <p className="muted">Pick a format. Each one has its own brief and follows the conventions of that kind of document.</p>
      </header>
      {CATEGORIES.map((cat) => (
        <section key={cat} className="gallery-cat">
          <h2>{cat}</h2>
          <div className="format-grid">
            {FORMATS.filter((f) => f.category === cat).map((f) => (
              <button key={f.id} className="format-card" onClick={() => onPick(f.id)}>
                <span className="glyph" aria-hidden="true">
                  {f.glyph}
                </span>
                <span className="format-name">{f.name}</span>
                <span className="format-desc">{f.description}</span>
              </button>
            ))}
          </div>
        </section>
      ))}
      {recent.length > 0 && (
        <section className="gallery-cat">
          <h2>Recent</h2>
          <div className="recent-list">
            {recent.slice(0, 6).map((d) => (
              <button key={d.id} className="recent-item" onClick={() => onOpen(d.id)}>
                <span className="glyph sm">{getFormat(d.brief.formatId).glyph}</span>
                <span className="recent-title">{d.title}</span>
                <span className="muted small">{relativeTime(d.updatedAt)}</span>
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
