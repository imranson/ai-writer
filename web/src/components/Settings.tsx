import type { GuardMode, ModelSettings } from '../../../shared/types';
import type { AppConfig } from '../api';
import { Modal } from './ui';

const GUARD_LABELS: Record<GuardMode, string> = {
  remove_unsupported_and_partial: 'Remove anything not fully verified (safest)',
  remove_unsupported: 'Remove unsupported, flag partially supported',
  flag_only: 'Only flag — never remove',
};

export function Settings({
  settings,
  config,
  onChange,
  onClose,
  onLogout,
}: {
  settings: ModelSettings;
  config: AppConfig | null;
  onChange: (s: ModelSettings) => void;
  onClose: () => void;
  onLogout?: () => void;
}) {
  const models = config?.models ?? [];
  const field = (key: 'writer' | 'verifier' | 'analyzer', label: string, hint: string) => (
    <label>
      {label}
      <input list="model-list" value={settings[key]} onChange={(e) => onChange({ ...settings, [key]: e.target.value.trim() })} />
      <small className="muted">{hint}</small>
      {models.length > 0 && !models.includes(settings[key]) && <small className="warn">Not in your Ollama model list.</small>}
    </label>
  );
  return (
    <Modal title="Settings" onClose={onClose}>
      <datalist id="model-list">
        {models.map((m) => (
          <option key={m} value={m} />
        ))}
      </datalist>
      {config?.modelError && <p className="error">Could not load models from Ollama: {config.modelError}</p>}
      <div className="form-grid">
        {field('writer', 'Writer model', 'Drafts and revises the document.')}
        {field('verifier', 'Verifier model', 'Fact-checks every sentence and requirement. Use a different model family from the writer so mistakes are not shared.')}
        {field('analyzer', 'Analyzer model', 'Extracts requirements, facts and questions.')}
        <label>
          Revision rounds: {settings.maxIterations}
          <input type="range" min={0} max={5} value={settings.maxIterations} onChange={(e) => onChange({ ...settings, maxIterations: Number(e.target.value) })} />
          <small className="muted">How many verify → fix cycles to run before the final guard.</small>
        </label>
        <label>
          Final guard
          <select value={settings.guard} onChange={(e) => onChange({ ...settings, guard: e.target.value as GuardMode })}>
            {Object.entries(GUARD_LABELS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
          <small className="muted">What to do with sentences that still can’t be verified after the last revision.</small>
        </label>
        <label>
          Writer creativity: {settings.writerTemperature.toFixed(1)}
          <input
            type="range"
            min={0}
            max={1}
            step={0.1}
            value={settings.writerTemperature}
            onChange={(e) => onChange({ ...settings, writerTemperature: Number(e.target.value) })}
          />
          <small className="muted">Affects wording only. Facts are always constrained to your sources.</small>
        </label>
      </div>
      <div className="row end">
        <button
          onClick={() => config && onChange({ ...settings, ...config.defaults, maxIterations: 3, guard: 'remove_unsupported_and_partial', writerTemperature: 0.4 })}
        >
          Reset to defaults
        </button>
        {onLogout && <button onClick={onLogout}>Sign out</button>}
        <button className="primary" onClick={onClose}>
          Done
        </button>
      </div>
    </Modal>
  );
}
