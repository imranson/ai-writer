import { LANGUAGES } from '../../../shared/formats';
import type { ModelInfo, ThinkMode } from '../../../shared/types';
import type { Settings as S } from '../store';
import { Icon } from './Icon';

interface Props {
  settings: S;
  models: ModelInfo[];
  defaultModel: string;
  modelWarning?: string;
  authRequired: boolean;
  onChange: (s: S) => void;
  onClose: () => void;
  onLogout: () => void;
}

export function Settings({ settings, models, defaultModel, modelWarning, authRequired, onChange, onClose, onLogout }: Props) {
  const set = (patch: Partial<S>) => onChange({ ...settings, ...patch });
  const current = settings.model || defaultModel;
  const info = models.find((m) => m.name === current);
  const names = models.some((m) => m.name === current) ? models : [{ name: current, capabilities: [] }, ...models];

  return (
    <div className="modal-wrap" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal card" role="dialog" aria-modal="true" aria-labelledby="settings-title">
        <div className="modal-head">
          <h2 id="settings-title">Settings</h2>
          <button className="icon-btn" onClick={onClose} title="Close">
            <Icon name="x" />
          </button>
        </div>

        <label className="field">
          <span>Model</span>
          <select value={current} onChange={(e) => set({ model: e.target.value === defaultModel ? '' : e.target.value })}>
            {names.map((m) => (
              <option key={m.name} value={m.name}>
                {m.name}
                {m.name === defaultModel ? ' (default)' : ''}
              </option>
            ))}
          </select>
          {info?.capabilities.length ? <small className="hint">Capabilities: {info.capabilities.join(', ')}</small> : null}
          {modelWarning && <small className="error-text">Could not load the model list: {modelWarning}</small>}
        </label>

        <div className="field">
          <span>Reasoning</span>
          <div className="segmented" role="radiogroup">
            {(
              [
                ['default', 'Model default'],
                ['on', 'Full'],
                ['low', 'Light'],
                ['off', 'Off'],
              ] as [ThinkMode, string][]
            ).map(([v, label]) => (
              <button key={v} role="radio" aria-checked={settings.think === v} className={settings.think === v ? 'on' : ''} onClick={() => set({ think: v })}>
                {label}
              </button>
            ))}
          </div>
          <small className="hint">The model thinks before writing. This makes it more careful to stick to your facts, but slower: Full can take a minute, Light takes seconds. Not every model supports every setting.</small>
        </div>

        <div className="field">
          <span>
            Creativity <span className="muted">{settings.temperature === null ? '(model default)' : settings.temperature.toFixed(1)}</span>
          </span>
          <div className="inline-input">
            <input
              type="range"
              min={0}
              max={1.5}
              step={0.1}
              value={settings.temperature ?? 0.7}
              onChange={(e) => set({ temperature: Number(e.target.value) })}
              aria-label="Temperature"
            />
            <button className="btn ghost xs" onClick={() => set({ temperature: null })} disabled={settings.temperature === null}>
              Reset
            </button>
          </div>
          <small className="hint">Lower is more precise and predictable; higher is more varied. Use low values for CVs and papers.</small>
        </div>

        <label className="field">
          <span>Default language for new documents</span>
          <input list="languages-settings" value={settings.language} onChange={(e) => set({ language: e.target.value })} />
          <datalist id="languages-settings">
            {LANGUAGES.map((l) => (
              <option key={l} value={l} />
            ))}
          </datalist>
        </label>

        <div className="modal-foot">
          {authRequired ? (
            <button className="btn ghost" onClick={onLogout}>
              <Icon name="logout" /> Sign out
            </button>
          ) : (
            <span />
          )}
          <button className="btn primary" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
