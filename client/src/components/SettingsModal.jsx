import React, { useState, useEffect } from 'react';
import { 
  X, 
  Settings, 
  Coins, 
  Plus, 
  Trash2, 
  Save, 
  RefreshCw, 
  Check, 
  AlertCircle, 
  HelpCircle,
  Sparkles,
  Layers,
  Download,
  Upload,
  Database,
  Palette,
  Printer,
  Copy,
  Globe,
  FolderSync
} from 'lucide-react';

const ALL_SLICER_OPTIONS = [
  { id: 'orca', name: 'OrcaSlicer', icon: '🐋' },
  { id: 'bambu', name: 'Bambu Studio', icon: '🎋' },
  { id: 'anycubic', name: 'Anycubic Slicer Next', icon: '🔷' },
  { id: 'anycubic_photon', name: 'Anycubic Photon', icon: '🧪' },
  { id: 'prusa', name: 'PrusaSlicer', icon: '🔶' },
  { id: 'cura', name: 'UltiMaker Cura', icon: '⚙️' }
];
const DEFAULT_ENABLED_SLICERS = ['orca', 'bambu', 'anycubic', 'prusa', 'cura'];
import { useDialog } from '../context/DialogContext';
import FilamentColorPicker from './FilamentColorPicker';

export default function SettingsModal({ 
  isOpen, 
  onClose, 
  materialSettings, 
  onSaveSettings,
  onRecalculateWeights,
  onRefreshModels,
  onOpenScanner
}) {
  const { confirm, alert } = useDialog();
  const [settings, setSettings] = useState({
    materials: [
      { id: 'PLA', name: 'PLA', density: 1.24, price_per_kg: 19.99, color: '#38bdf8' },
      { id: 'PETG', name: 'PETG', density: 1.27, price_per_kg: 21.99, color: '#10b981' },
      { id: 'ABS', name: 'ABS', density: 1.04, price_per_kg: 22.99, color: '#f59e0b' },
      { id: 'ASA', name: 'ASA', density: 1.07, price_per_kg: 24.99, color: '#ef4444' },
      { id: 'TPU', name: 'TPU', density: 1.21, price_per_kg: 29.99, color: '#8b5cf6' }
    ],
    infill_factor: 0.35,
    multicolor_waste_percent: 10,
    enabled_slicers: DEFAULT_ENABLED_SLICERS,
    thingiverse_token: '',
    currency: '€'
  });
  const [copiedRegCmd, setCopiedRegCmd] = useState(false);

  const [saving, setSaving] = useState(false);
  const [recalculating, setRecalculating] = useState(false);
  const [enrichingMw, setEnrichingMw] = useState(false);
  const [statusMessage, setStatusMessage] = useState(null);
  const [newMatName, setNewMatName] = useState('');
  const [newMatDensity, setNewMatDensity] = useState('1.24');
  const [newMatPrice, setNewMatPrice] = useState('24.99');
  const [newMatColor, setNewMatColor] = useState('#06b6d4');
  const [showAddForm, setShowAddForm] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const restoreFileInputRef = React.useRef(null);

  useEffect(() => {
    if (materialSettings && materialSettings.materials) {
      setSettings({
        ...materialSettings,
        multicolor_waste_percent: typeof materialSettings.multicolor_waste_percent === 'number'
          ? materialSettings.multicolor_waste_percent
          : 10,
        enabled_slicers: Array.isArray(materialSettings.enabled_slicers)
          ? materialSettings.enabled_slicers
          : DEFAULT_ENABLED_SLICERS,
        thingiverse_token: materialSettings.thingiverse_token || ''
      });
    }
  }, [materialSettings, isOpen]);

  if (!isOpen) return null;

  const handlePriceChange = (index, newPrice) => {
    const updated = [...settings.materials];
    updated[index] = { ...updated[index], price_per_kg: parseFloat(newPrice) || 0 };
    setSettings({ ...settings, materials: updated });
  };

  const handleDensityChange = (index, newDensity) => {
    const updated = [...settings.materials];
    updated[index] = { ...updated[index], density: parseFloat(newDensity) || 1.24 };
    setSettings({ ...settings, materials: updated });
  };

  const handleDeleteMaterial = async (index) => {
    if (settings.materials.length <= 1) {
      await alert({
        title: 'Aktion nicht möglich',
        message: 'Mindestens ein Material muss im System vorhanden bleiben.',
        type: 'warning'
      });
      return;
    }

    const mat = settings.materials[index];
    const confirmed = await confirm({
      title: 'Material löschen',
      message: `Möchtest du das Material "${mat?.name || mat?.id}" wirklich aus der Preisliste entfernen?`,
      confirmText: 'Löschen',
      cancelText: 'Abbrechen',
      type: 'danger'
    });
    if (!confirmed) return;

    const updated = settings.materials.filter((_, i) => i !== index);
    setSettings({ ...settings, materials: updated });
  };

  const handleAddMaterial = async (e) => {
    e.preventDefault();
    const cleanName = newMatName.trim().toUpperCase();
    if (!cleanName) return;

    if (settings.materials.some(m => (m.id || m.name).toUpperCase() === cleanName)) {
      await alert({
        title: 'Material existiert bereits',
        message: `Das Material "${cleanName}" ist bereits in deiner Liste vorhanden.`,
        type: 'warning'
      });
      return;
    }

    const newMaterial = {
      id: cleanName,
      name: cleanName,
      density: parseFloat(newMatDensity) || 1.24,
      price_per_kg: parseFloat(newMatPrice) || 19.99,
      color: newMatColor || '#38bdf8'
    };

    setSettings({
      ...settings,
      materials: [...settings.materials, newMaterial]
    });

    setNewMatName('');
    setShowAddForm(false);
  };

  const handleSave = async () => {
    setSaving(true);
    setStatusMessage(null);
    try {
      await onSaveSettings(settings);
      setStatusMessage({ type: 'success', text: 'Einstellungen erfolgreich gespeichert!' });
      setTimeout(() => {
        setStatusMessage(null);
      }, 2500);
    } catch (err) {
      setStatusMessage({ type: 'error', text: err.message || 'Fehler beim Speichern' });
    } finally {
      setSaving(false);
    }
  };

  const handleRecalculate = async () => {
    setRecalculating(true);
    setStatusMessage(null);
    try {
      const res = await onRecalculateWeights();
      setStatusMessage({ 
        type: 'success', 
        text: res?.message || 'Alle Modellgewichte und Preise wurden aktualisiert!' 
      });
      setTimeout(() => setStatusMessage(null), 3500);
    } catch (err) {
      setStatusMessage({ type: 'error', text: err.message || 'Fehler bei der Neuberechnung' });
    } finally {
      setRecalculating(false);
    }
  };

  const handleEnrichDescriptions = async () => {
    setEnrichingMw(true);
    setStatusMessage(null);
    try {
      const res = await fetch('/api/system/enrich-descriptions', { method: 'POST' });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Abruf fehlgeschlagen');
      }
      setStatusMessage({
        type: 'success',
        text: data.message || 'Beschreibungen wurden aktualisiert!'
      });
      if (onRefreshModels) await onRefreshModels();
    } catch (err) {
      setStatusMessage({ type: 'error', text: err.message || 'MakerWorld-Abruf fehlgeschlagen' });
    } finally {
      setEnrichingMw(false);
    }
  };

  const handleDownloadBackup = () => {
    window.location.href = '/api/system/backup/json';
  };

  const handleRestoreFile = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      const text = await file.text();
      const json = JSON.parse(text);

      const confirmed = await confirm({
        title: 'JSON-Backup wiederherstellen',
        message: `Möchtest du das Backup vom ${json.exportedAt ? new Date(json.exportedAt).toLocaleDateString() : 'unbekannten Datum'} mit ${json.projectCount || json.projects?.length || 0} Modellen wirklich importieren?`,
        confirmText: 'Jetzt wiederherstellen',
        cancelText: 'Abbrechen',
        type: 'warning'
      });
      if (!confirmed) {
        if (restoreFileInputRef.current) restoreFileInputRef.current.value = '';
        return;
      }

      setRestoring(true);
      const res = await fetch('/api/system/restore/json', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(json)
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Wiederherstellung fehlgeschlagen');
      }

      await alert({
        title: 'Wiederherstellung erfolgreich',
        message: data.message,
        type: 'success'
      });

      window.location.reload();
    } catch (err) {
      console.error('Restore error:', err);
      await alert({
        title: 'Fehler beim Wiederherstellen',
        message: err.message || 'Die Datei ist kein gültiges STLDepot-Backup.',
        type: 'error'
      });
    } finally {
      setRestoring(false);
      if (restoreFileInputRef.current) restoreFileInputRef.current.value = '';
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4 bg-slate-950/80 backdrop-blur-md animate-in fade-in duration-200">
      <div 
        className="relative w-full max-w-3xl max-h-[90dvh] flex flex-col rounded-2xl bg-gradient-to-b from-slate-900 via-slate-900 to-slate-950 border border-slate-700/80 shadow-2xl shadow-black/80 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-5 border-b border-slate-800 bg-slate-900/60">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-gradient-to-tr from-emerald-500/20 to-teal-500/10 border border-emerald-500/30 text-emerald-400 shadow-sm">
              <Settings className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-white tracking-tight flex items-center gap-2">
                Setup & Einstellungen
                <span className="text-[10px] uppercase font-semibold px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                  System
                </span>
              </h2>
              <p className="text-xs text-slate-400">
                Materialpreise, Ordner-Scanner, Slicer, MakerWorld-Infos und Backups zentral verwalten.
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6 text-sm text-slate-300">
          {/* Status Message */}
          {statusMessage && (
            <div className={`flex items-center gap-2.5 p-3.5 rounded-xl text-xs font-medium border ${
              statusMessage.type === 'success' 
                ? 'bg-emerald-950/70 border-emerald-500/40 text-emerald-200' 
                : 'bg-rose-950/70 border-rose-500/40 text-rose-200'
            }`}>
              {statusMessage.type === 'success' ? (
                <Check className="w-4 h-4 text-emerald-400 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
              )}
              <span>{statusMessage.text}</span>
            </div>
          )}

          {/* Quick Info Box */}
          <div className="p-4 rounded-xl bg-slate-800/40 border border-slate-700/60 flex items-start gap-3 text-xs leading-relaxed text-slate-300">
            <HelpCircle className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
            <div>
              <strong className="text-slate-100 font-semibold">Wie wird der Druckpreis berechnet?</strong>
              <p className="mt-0.5 text-slate-400">
                Aus der 3D-Geometrie der Datei wird das Volumen ermittelt. Anhand der Materialdichte und des eingestellten Infill-Faktors (Außenwände + Infill) entsteht das Druckgewicht. Mit deinem Kilopreis wird der Cent-genaue Preis für jedes Modell ermittelt.
              </p>
            </div>
          </div>

          {/* General Config: Currency & Infill Factor */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 rounded-xl bg-slate-850/60 border border-slate-750">
            <div>
              <label className="block text-xs font-semibold text-slate-200 mb-1.5 flex items-center justify-between">
                <span>Währungssymbol</span>
                <span className="text-slate-400 font-normal font-mono text-[11px]">Aktuell: {settings.currency || '€'}</span>
              </label>
              <div className="flex items-center gap-2">
                {['€', '$', 'CHF', '£'].map(curr => (
                  <button
                    key={curr}
                    type="button"
                    onClick={() => setSettings({ ...settings, currency: curr })}
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition ${
                      (settings.currency || '€') === curr
                        ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40 shadow-sm'
                        : 'bg-slate-800 hover:bg-slate-700 text-slate-400 border border-slate-700'
                    }`}
                  >
                    {curr}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between text-xs mb-1.5">
                <span className="font-semibold text-slate-200">Berechneter Füllgrad / Infill-Faktor</span>
                <span className="font-mono font-bold text-cyan-400">
                  {Math.round((settings.infill_factor || 0.35) * 100)}%
                </span>
              </div>
              <input
                type="range"
                min="0.20"
                max="0.80"
                step="0.05"
                value={settings.infill_factor || 0.35}
                onChange={(e) => setSettings({ ...settings, infill_factor: parseFloat(e.target.value) })}
                className="w-full accent-cyan-400 h-1.5 bg-slate-750 rounded-lg cursor-pointer"
              />
              <div className="flex justify-between text-[10px] text-slate-400 mt-1 font-mono">
                <span>20% (Leicht / Dünnwandig)</span>
                <span>35% (Standard)</span>
                <span>80% (Massiv)</span>
              </div>
            </div>

            {/* Multicolor Purge Waste Surcharge */}
            <div className="sm:col-span-2 pt-3 border-t border-slate-750/70">
              <div className="flex items-center justify-between text-xs mb-1.5">
                <span className="font-semibold text-slate-200 flex items-center gap-1.5">
                  <Palette className="w-3.5 h-3.5 text-amber-400" />
                  Farbwechsel-Zuschlag / Purge (3MF Mehrfarbdruck)
                </span>
                <span className="font-mono font-bold text-amber-400">
                  +{typeof settings.multicolor_waste_percent === 'number' ? settings.multicolor_waste_percent : 10}%
                </span>
              </div>
              <p className="text-[11px] text-slate-400 mb-2 leading-relaxed">
                Automatischer Material- & Kostenzuschlag für mehrfarbige 3MF-Modelle (Bambu AMS, Anycubic ACE Pro, Prusa MMU). Kompensiert Filament-Wechsel, Prime Tower und Übergangsabfall.
              </p>
              <div className="flex items-center gap-3">
                <input
                  type="range"
                  min="0"
                  max="50"
                  step="1"
                  value={typeof settings.multicolor_waste_percent === 'number' ? settings.multicolor_waste_percent : 10}
                  onChange={(e) => setSettings({ ...settings, multicolor_waste_percent: parseInt(e.target.value, 10) || 0 })}
                  className="flex-1 accent-amber-400 h-1.5 bg-slate-750 rounded-lg cursor-pointer"
                />
                <div className="flex items-center gap-1 shrink-0">
                  {[0, 5, 10, 15, 20].map(pct => (
                    <button
                      key={pct}
                      type="button"
                      onClick={() => setSettings({ ...settings, multicolor_waste_percent: pct })}
                      className={`px-2 py-0.5 rounded text-[11px] font-mono font-medium transition ${
                        (settings.multicolor_waste_percent ?? 10) === pct
                          ? 'bg-amber-500/20 text-amber-300 border border-amber-500/50'
                          : 'bg-slate-800 hover:bg-slate-700 text-slate-400 border border-slate-700'
                      }`}
                    >
                      {pct === 10 ? '10% (Empf.)' : `${pct}%`}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Filament Pricing Table */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-100 flex items-center gap-2">
                <span>Materialien & Spulenpreise</span>
                <span className="text-xs font-normal text-slate-400 font-mono">({settings.materials.length} konfiguriert)</span>
              </h3>

              {!showAddForm && (
                <button
                  type="button"
                  onClick={() => setShowAddForm(true)}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-cyan-400 hover:text-cyan-300 text-xs font-semibold transition"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Material hinzufügen</span>
                </button>
              )}
            </div>

            {/* Add Material Form */}
            {showAddForm && (
              <form onSubmit={handleAddMaterial} className="p-4 rounded-xl bg-cyan-950/20 border border-cyan-500/30 space-y-3 animate-in fade-in">
                <div className="text-xs font-bold text-cyan-300 flex items-center justify-between">
                  <span>Neues Filament registrieren</span>
                  <button type="button" onClick={() => setShowAddForm(false)} className="text-slate-400 hover:text-white text-xs">
                    Abbrechen
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-5 gap-2.5 text-xs items-end">
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] text-slate-300 mb-1">Name (z.B. PA-CF, SILK)</label>
                    <input
                      type="text"
                      required
                      placeholder="z.B. PETG-CF"
                      value={newMatName}
                      onChange={(e) => setNewMatName(e.target.value)}
                      className="w-full px-3 py-1.5 bg-slate-900 border border-slate-700 rounded-lg text-slate-100 text-xs uppercase focus:outline-none focus:border-cyan-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-300 mb-1">Farbe</label>
                    <FilamentColorPicker
                      compact
                      value={newMatColor}
                      onChange={setNewMatColor}
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-300 mb-1">Dichte (g/cm³)</label>
                    <input
                      type="number"
                      step="0.01"
                      required
                      value={newMatDensity}
                      onChange={(e) => setNewMatDensity(e.target.value)}
                      className="w-full px-3 py-1.5 bg-slate-900 border border-slate-700 rounded-lg text-slate-100 text-xs focus:outline-none focus:border-cyan-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-300 mb-1">Preis ({settings.currency || '€'}/kg)</label>
                    <input
                      type="number"
                      step="0.10"
                      required
                      value={newMatPrice}
                      onChange={(e) => setNewMatPrice(e.target.value)}
                      className="w-full px-3 py-1.5 bg-slate-900 border border-slate-700 rounded-lg text-slate-100 text-xs focus:outline-none focus:border-cyan-500"
                    />
                  </div>
                  <div className="sm:col-span-5 flex justify-end">
                    <button
                      type="submit"
                      className="px-5 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white font-semibold text-xs transition shadow-sm"
                    >
                      Material hinzufügen
                    </button>
                  </div>
                </div>
              </form>
            )}

            {/* List of Material Cards */}
            <div className="space-y-2">
              {settings.materials.map((mat, idx) => {
                const sampleCost100g = ((100 / 1000) * mat.price_per_kg).toFixed(2);
                return (
                  <div 
                    key={mat.id || idx}
                    className="flex flex-col sm:flex-row sm:items-center justify-between p-3.5 rounded-xl bg-slate-850 border border-slate-750/90 hover:border-slate-700 transition gap-3"
                  >
                    {/* Material Name & Visual Swatch */}
                    <div className="flex items-center gap-3 min-w-[140px]">
                      <FilamentColorPicker
                        compact
                        value={mat.color || '#38bdf8'}
                        onChange={(newColor) => {
                          const updated = [...settings.materials];
                          updated[idx] = { ...updated[idx], color: newColor };
                          setSettings({ ...settings, materials: updated });
                        }}
                      />
                      <div>
                        <span className="font-bold text-white text-sm tracking-wide">
                          {mat.name || mat.id}
                        </span>
                        <span className="block text-[11px] text-slate-400 font-mono">
                          Dichte: {mat.density || 1.24} g/cm³
                        </span>
                      </div>
                    </div>

                    {/* Inputs & Calculation Preview */}
                    <div className="flex items-center gap-3 flex-wrap">
                      {/* Price input */}
                      <div className="flex items-center gap-1.5 bg-slate-900 px-3 py-1.5 rounded-xl border border-slate-700 focus-within:border-emerald-500">
                        <span className="text-xs text-slate-400 font-medium">Preis:</span>
                        <input
                          type="number"
                          step="0.10"
                          min="1"
                          max="500"
                          value={mat.price_per_kg}
                          onChange={(e) => handlePriceChange(idx, e.target.value)}
                          className="w-20 bg-transparent text-right font-mono font-bold text-emerald-400 focus:outline-none text-sm"
                        />
                        <span className="text-xs font-semibold text-slate-400">
                          {settings.currency || '€'}/kg
                        </span>
                      </div>

                      {/* 100g Sample calculation badge */}
                      <div className="hidden md:flex items-center gap-1 text-[11px] font-mono text-slate-400 bg-slate-900/60 px-2.5 py-1.5 rounded-lg border border-slate-800">
                        <span>100g ≈</span>
                        <span className="text-emerald-300 font-semibold">{sampleCost100g} {settings.currency || '€'}</span>
                      </div>

                      {/* Delete button (for extra materials) */}
                      {settings.materials.length > 1 && (
                        <button
                          type="button"
                          onClick={() => handleDeleteMaterial(idx)}
                          title={`${mat.name} entfernen`}
                          className="p-1.5 rounded-lg text-slate-500 hover:text-rose-400 hover:bg-slate-800 transition"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Slicer Selection Section */}
          <div className="p-4 rounded-xl bg-slate-850/60 border border-slate-750 space-y-3">
            <div className="flex items-center gap-2">
              <Printer className="w-4 h-4 text-cyan-400" />
              <h4 className="text-sm font-bold text-white">Slicer-Auswahl (Desktop)</h4>
            </div>
            <p className="text-xs text-slate-400 leading-relaxed">
              Wähle aus, welche Slicer beim Klick auf „In Slicer öffnen“ angezeigt werden sollen. Dateinamen mit Umlauten werden automatisch sicher für OrcaSlicer & Anycubic Slicer Next umgeschrieben.
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {ALL_SLICER_OPTIONS.map((s) => {
                const current = Array.isArray(settings.enabled_slicers) ? settings.enabled_slicers : DEFAULT_ENABLED_SLICERS;
                const checked = current.includes(s.id);
                return (
                  <label
                    key={s.id}
                    className={`flex items-center gap-2 px-3 py-2 rounded-xl border text-xs cursor-pointer transition select-none ${
                      checked
                        ? 'bg-cyan-950/30 border-cyan-500/40 text-slate-100'
                        : 'bg-slate-900/60 border-slate-800 text-slate-400 hover:border-slate-700'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => {
                        const next = checked
                          ? current.filter(id => id !== s.id)
                          : [...current, s.id];
                        setSettings({ ...settings, enabled_slicers: next });
                      }}
                      className="accent-cyan-500 rounded"
                    />
                    <span>{s.icon}</span>
                    <span className="font-medium truncate">{s.name}</span>
                  </label>
                );
              })}
            </div>
            {(Array.isArray(settings.enabled_slicers) ? settings.enabled_slicers : DEFAULT_ENABLED_SLICERS).includes('anycubic') && (
              <div className="p-2.5 rounded-lg bg-slate-900/80 border border-slate-800 text-[11px] text-slate-400 space-y-1.5">
                <p>
                  <strong className="text-slate-200">Hinweis Anycubic Slicer Next (Windows):</strong> Falls der Link nicht startet, einmalig in der Windows-Eingabeaufforderung ausführen:
                </p>
                <div className="flex items-center gap-2">
                  <code className="flex-1 px-2 py-1 rounded bg-slate-950 text-cyan-300 font-mono text-[10px] overflow-x-auto">
                    reg copy HKCR\acnext HKCU\Software\Classes\anycubicslicer /s /f
                  </code>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText('reg copy HKCR\\acnext HKCU\\Software\\Classes\\anycubicslicer /s /f');
                      setCopiedRegCmd(true);
                      setTimeout(() => setCopiedRegCmd(false), 2000);
                    }}
                    className="shrink-0 flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-cyan-300 text-[10px] font-medium transition"
                  >
                    {copiedRegCmd ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                    <span>{copiedRegCmd ? 'Kopiert' : 'Kopieren'}</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Folder Scanner & Auto-Import Section */}
          {onOpenScanner && (
            <div className="p-4 rounded-xl bg-slate-850/60 border border-slate-750 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <FolderSync className="w-4 h-4 text-cyan-400" />
                  <h4 className="text-sm font-bold text-white">Ordner scannen & Auto-Import</h4>
                </div>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Importiere ganze Verzeichnisse oder scanne deinen Watch-Ordner nach neuen STL- und 3MF-Modellen.
                </p>
              </div>
              <button
                type="button"
                onClick={onOpenScanner}
                className="shrink-0 flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-cyan-600/20 hover:bg-cyan-600/30 text-cyan-300 border border-cyan-500/40 text-xs font-semibold shadow-sm transition active:scale-95"
              >
                <FolderSync className="w-3.5 h-3.5 text-cyan-400" />
                <span>Ordner scannen öffnen</span>
              </button>
            </div>
          )}

          {/* MakerWorld, Printables & Thingiverse Metadata Enrichment */}
          <div className="p-4 rounded-xl bg-slate-850/60 border border-slate-750 space-y-3">
            <div className="flex items-center gap-2">
              <Globe className="w-4 h-4 text-emerald-400" />
              <h4 className="text-sm font-bold text-white">Beschreibungen nachholen (MakerWorld, Printables & Thingiverse)</h4>
            </div>
            <p className="text-xs text-slate-400 leading-relaxed">
              Liest eingebettete 3MF-/STL-Metadaten aus und lädt fehlende Beschreibungen, Urheber, Lizenzen und Tags automatisch von Printables, MakerWorld und Thingiverse nach – unabhängig vom Dateinamen.
            </p>
            <div className="space-y-1.5">
              <label className="block text-[11px] font-semibold text-slate-300">
                Thingiverse API-Token (optional, kostenlos unter thingiverse.com/apps)
              </label>
              <input
                type="password"
                value={settings.thingiverse_token || ''}
                onChange={(e) => setSettings({ ...settings, thingiverse_token: e.target.value })}
                placeholder="Nur für Thingiverse-Links erforderlich (Printables & 3MF funktionieren ohne Token)"
                className="w-full px-3 py-1.5 bg-slate-900 border border-slate-700 rounded-lg text-xs text-slate-100 focus:outline-none focus:border-emerald-500"
              />
            </div>
            <div className="pt-1">
              <button
                type="button"
                disabled={enrichingMw}
                onClick={handleEnrichDescriptions}
                className="flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 border border-emerald-500/40 text-xs font-semibold shadow-sm transition active:scale-95 disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 text-emerald-400 ${enrichingMw ? 'animate-spin' : ''}`} />
                <span>{enrichingMw ? 'Hole Beschreibungen…' : 'Beschreibungen für alle Modelle nachholen'}</span>
              </button>
            </div>
          </div>

          {/* Backup & Restore JSON Section */}
          <div className="p-4 rounded-xl bg-slate-850/60 border border-slate-750 space-y-3">
            <div className="flex items-center gap-2">
              <Database className="w-4 h-4 text-cyan-400" />
              <h4 className="text-sm font-bold text-white">Datenbank-Sicherung (JSON)</h4>
            </div>
            <p className="text-xs text-slate-400 leading-relaxed">
              Exportiere alle Metadaten, Tags, Beschreibungen und Materialpreise als strukturierte JSON-Datei oder spiele ein vorhandenes Backup mit 1 Klick wieder ein.
            </p>
            <div className="flex items-center gap-3 pt-1 flex-wrap">
              <button
                type="button"
                onClick={handleDownloadBackup}
                className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-semibold shadow-sm transition active:scale-95"
              >
                <Download className="w-3.5 h-3.5 text-cyan-400" />
                <span>JSON-Backup herunterladen</span>
              </button>

              <input
                ref={restoreFileInputRef}
                type="file"
                accept=".json,application/json"
                className="hidden"
                onChange={handleRestoreFile}
              />

              <button
                type="button"
                disabled={restoring}
                onClick={() => restoreFileInputRef.current?.click()}
                className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-semibold shadow-sm transition active:scale-95 disabled:opacity-50"
              >
                <Upload className={`w-3.5 h-3.5 text-emerald-400 ${restoring ? 'animate-bounce' : ''}`} />
                <span>{restoring ? 'Stelle wieder her...' : 'JSON-Backup wiederherstellen'}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="px-6 py-4 border-t border-slate-800 bg-slate-900/80 flex flex-col sm:flex-row items-center justify-between gap-3">
          <button
            type="button"
            onClick={handleRecalculate}
            disabled={recalculating}
            className="w-full sm:w-auto flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 hover:text-white text-xs font-medium transition active:scale-95 disabled:opacity-50"
            title="Berechnet 3D-Volumen, Gewicht und 3MF-Farbanalyse (Farbanzahl & Mehrfarbigkeit) aller gespeicherten Modelle neu"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-cyan-400 ${recalculating ? 'animate-spin' : ''}`} />
            <span>{recalculating ? 'Analysiere Modelle...' : 'Gewichte & 3MF-Farben neu berechnen'}</span>
          </button>

          <div className="flex items-center gap-2.5 w-full sm:w-auto">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 sm:flex-none px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold transition"
            >
              Schließen
            </button>

            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="flex-1 sm:flex-none flex items-center justify-center gap-2 px-5 py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white text-xs font-bold shadow-lg shadow-emerald-600/25 active:scale-95 transition disabled:opacity-50"
            >
              {saving ? (
                <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
              ) : (
                <Save className="w-4 h-4" />
              )}
              <span>Einstellungen speichern</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
