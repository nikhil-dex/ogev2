'use client';

import { useState } from 'react';
import { HOME_MODULES } from '../../lib/home-modules.js';
import { saveHomeModules } from './module-actions.js';

export default function HomeModuleForm({ initialModules }) {
  const [selected, setSelected] = useState(() => initialModules ?? HOME_MODULES.map(item => item.id));
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  function toggle(id, checked) {
    setSelected(current => checked ? [...current, id] : current.filter(item => item !== id));
    setMessage('Unsaved changes.'); setError('');
  }
  async function submit(event) {
    event.preventDefault();
    if (saving) return;
    const data = new FormData(event.currentTarget);
    setSaving(true); setError(''); setMessage('');
    try {
      const result = await saveHomeModules(data);
      if (result.error) throw new Error(result.error);
      setSelected(result.modules);
      setMessage(result.modules.includes('calendar')
        ? 'Saved. Study Calendar is enabled on Home.'
        : 'Saved. Study Calendar is disabled on Home.');
    } catch (err) {
      setError(err.message || 'Could not confirm your homepage preferences. Please try again.');
    } finally { setSaving(false); }
  }
  return <form onSubmit={submit} className="oge-interest-form oge-settings-interest-form">
    <div className="oge-interest-grid oge-home-module-grid">
      {HOME_MODULES.map(module => <label key={module.id} className="oge-interest-option oge-home-module-option">
        <input type="checkbox" name="homeModule" value={module.id} checked={selected.includes(module.id)} disabled={saving}
          onChange={event => toggle(module.id, event.target.checked)} />
        <span><strong>{module.label}</strong><small>{module.description}</small></span>
      </label>)}
    </div>
    <p className="oge-onboarding-description">Uncheck all modules for a minimal workspace. Home, Settings, and navigation remain accessible.</p>
    <div className="oge-settings-form-actions"><button disabled={saving} className="oge-google-button" type="submit">
      {saving ? 'Saving…' : 'Save homepage modules →'}</button></div>
    {message && <p role="status">{message}</p>}
    {error && <p role="alert">{error}</p>}
  </form>;
}
