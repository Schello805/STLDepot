import React, { useState, useEffect } from 'react';
import {
  ArrowLeft,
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
  FolderSync,
  Settings,
  HardDrive
} from 'lucide-react';
import { useDialog } from '../context/DialogContext';
import FilamentColorPicker from './FilamentColorPicker';

const ALL_SLICER_OPTIONS = [
  { id: 'orca', name: 'OrcaSlicer', icon: '🐋', desc: 'Bambu, Voron, Creality & Universal' },
  { id: 'bambu', name: 'Bambu Studio', icon: '🎋', desc: 'Bambu Lab X1 / P1 / A1 Serien' },
  { id: 'anycubic', name: 'Anycubic Slicer Next', icon: '🔷', desc: 'Anycubic Kobra 2 / 3 & ACE Pro' },
  { id: 'anycubic_photon', name: 'Anycubic Photon', icon: '🧪', desc: 'Anycubic Photon Mono / M-Serie' },
  { id: 'prusa', name: 'PrusaSlicer', icon: '🔶', desc: 'Original Prusa & MMU' },
  { id: 'cura', name: 'UltiMaker Cura', icon: '⚙️', desc: 'Klassischer Open-Source Slicer' }
];
const DEFAULT_ENABLED_SLICERS = ['orca', 'bambu', 'anycubic', 'prusa', 'cura'];

const NAV_SECTIONS = [
  { id: 'materials', label: 'Material & Kosten', icon: Coins, accent: 'text-emerald-400', desc: 'Spulenpreise, Infill & Purge' },
  { id: 'slicers', label: 'Slicer', icon: Printer, accent: 'text-cyan-400', desc: 'Slicer-Buttons & Links' },
  { id: 'import', label: 'Import & Metadaten', icon: FolderSync, accent: 'text-amber-400', desc: 'Scanner, MakerWorld & Analyse' },
  { id: 'backup', label: 'Backup & System', icon: Database, accent: 'text-purple-400', desc: 'JSON-Sicherung & Status' }
];

export default function SettingsPage({
  materialSettings,
  systemInfo,
  onClose,
  onSaveSettings,
  onRecalculateWeights,
  onRefreshModels,
  onOpenScanner
}) {
  const { confirm, alert } = useDialog();
  const [activeSection, setActiveSection] = useState('materials');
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
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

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
  }, [materialSettings]);

  const handlePriceChange = (index, newPrice) => {
    const updated = [...settings.materials];
    updated[index] = { ...updated[index], price_per_kg: parseFloat(newPrice) || 0 };
    setSettings({ ...settings, materials: updated });
  };

  const handleDeleteMaterial = async (index) => {
    const mat = settings.materials[index];
    const confirmed = await confirm({
      title: 'Material entfernen',
      message: `Möchtest du das Material "${mat.name}" wirklich aus den Einstellungen löschen?`,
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
    if (!newMatName.trim()) return;

    const cleanName = newMatName.trim().toUpperCase();
    if (settings.materials.some(m => m.id.toUpperCase() === cleanName)) {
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
      setTimeout(() => setStatusMessage(null), 3000);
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
        text: res?.message || 'Alle Modellgewichte und 3MF-Farben wurden aktualisiert!'
      });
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
      setStatusMessage({ type: 'error', text: err.message || 'Metadaten-Abruf fehlgeschlagen' });
    } finally {
      setEnrichingMw(false);
    }
  };

  const handleDownloadBackup = () => {
    window.location.href = '/api/system/backup';
  };

  const handleRestoreFile = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const confirmed = await confirm({
      title: 'Datenbank aus Backup wiederherstellen?',
      message: `Möchtest du das Backup "${file.name}" wirklich einspielen? Bestehende Beschreibungen, Kategorien, Tags und Materialpreise werden mit den Daten aus dem Backup aktualisiert bzw. zusammengeführt.`,
      confirmText: 'Backup wiederherstellen',
      cancelText: 'Abbrechen',
      type: 'warning'
    });

    if (!confirmed) {
      e.target.value = '';
      return;
    }

    setRestoring(true);
    try {
      const text = await file.text();
      const backupJson = JSON.parse(text);

      const res = await fetch('/api/system/restore', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(backupJson)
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

  const activeNavObj = NAV_SECTIONS.find(s => s.id === activeSection) || NAV_SECTIONS[0];

  return (
    <main className="flex-1 w-[92%] max-w-[1600px] mx-auto px-2 sm:px-4 lg:px-6 py-6 sm:py-8 space-y-6 animate-in fade-in duration-200">
      {/* Top Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-slate-800/80">
        <div className="flex items-center gap-3.5">
          <button
            type="button"
            onClick={onClose}
            className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-slate-800/90 hover:bg-slate-700 border border-slate-700 text-slate-200 hover:text-white text-xs sm:text-sm font-semibold transition active:scale-95"
          >
            <ArrowLeft className="w-4 h-4 text-cyan-400" />
            <span>Zurück</span>
          </button>
          <div>
            <h1 className="text-xl sm:text-2xl font-extrabold text-white tracking-tight flex items-center gap-2">
              <Settings className="w-5 h-5 text-cyan-400" />
              <span>Setup & Einstellungen</span>
            </h1>
            <p className="text-xs text-slate-400">
              Materialpreise, Slicer, Ordner-Import, Metadaten & Backups zentral verwalten.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleSave}
          disabled={saving}
          className="flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white text-xs sm:text-sm font-bold shadow-lg shadow-emerald-600/25 active:scale-95 transition disabled:opacity-50"
        >
          {saving ? (
            <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
          ) : (
            <Save className="w-4 h-4" />
          )}
          <span>Einstellungen speichern</span>
        </button>
      </div>

      {/* Status Alert Banner */}
      {statusMessage && (
        <div className={`p-3.5 rounded-2xl flex items-center gap-2.5 text-xs sm:text-sm font-medium border animate-in fade-in ${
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

      {/* Mobile Horizontal Tabs */}
      <div className="flex lg:hidden items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
        {NAV_SECTIONS.map((sec) => {
          const Icon = sec.icon;
          const isActive = activeSection === sec.id;
          return (
            <button
              key={sec.id}
              type="button"
              onClick={() => setActiveSection(sec.id)}
              className={`shrink-0 flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold border transition ${
                isActive
                  ? 'bg-cyan-500/15 border-cyan-500/50 text-white shadow-sm'
                  : 'bg-slate-900/70 border-slate-800 text-slate-400 hover:text-slate-200'
              }`}
            >
              <Icon className={`w-4 h-4 ${isActive ? sec.accent : 'text-slate-500'}`} />
              <span>{sec.label}</span>
            </button>
          );
        })}
      </div>

      {/* Main Split Layout: Sidebar (Desktop) + Content Area */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Desktop Left Sidebar */}
        <aside className="hidden lg:flex lg:col-span-3 flex-col gap-1.5 p-3 rounded-2xl bg-slate-900/80 border border-slate-800/90 sticky top-24 shadow-xl">
          {NAV_SECTIONS.map((sec) => {
            const Icon = sec.icon;
            const isActive = activeSection === sec.id;
            return (
              <button
                key={sec.id}
                type="button"
                onClick={() => setActiveSection(sec.id)}
                className={`w-full text-left flex items-center gap-3 px-3.5 py-3 rounded-xl border transition-all ${
                  isActive
                    ? 'bg-slate-800/95 border-cyan-500/40 text-white shadow-md'
                    : 'bg-transparent border-transparent text-slate-400 hover:bg-slate-800/50 hover:text-slate-200'
                }`}
              >
                <div className={`p-2 rounded-lg ${isActive ? 'bg-slate-900 border border-slate-700' : 'bg-slate-900/50'}`}>
                  <Icon className={`w-4 h-4 ${isActive ? sec.accent : 'text-slate-500'}`} />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-bold truncate">{sec.label}</div>
                  <div className="text-[11px] text-slate-400 truncate">{sec.desc}</div>
                </div>
              </button>
            );
          })}
        </aside>

        {/* Right Content Card */}
        <section className="lg:col-span-9 p-5 sm:p-7 rounded-2xl bg-slate-900/80 border border-slate-800/90 shadow-xl space-y-6">
          <div className="flex items-center gap-3 pb-4 border-b border-slate-800/80">
            <activeNavObj.icon className={`w-5 h-5 ${activeNavObj.accent}`} />
            <div>
              <h2 className="text-base sm:text-lg font-bold text-white">{activeNavObj.label}</h2>
              <p className="text-xs text-slate-400">{activeNavObj.desc}</p>
            </div>
          </div>

          {/* SECTION 1: MATERIALS & COSTS */}
          {activeSection === 'materials' && (
            <div className="space-y-6">
              {/* General Cost Parameters */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 rounded-xl bg-slate-950/60 border border-slate-800">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1.5 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-cyan-400" />
                    Währung
                  </label>
                  <select
                    value={settings.currency || '€'}
                    onChange={(e) => setSettings({ ...settings, currency: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-slate-100 text-sm focus:outline-none focus:border-cyan-500"
                  >
                    <option value="€">Euro (€)</option>
                    <option value="CHF">Schweizer Franken (CHF)</option>
                    <option value="$">US-Dollar ($)</option>
                    <option value="£">Britisches Pfund (£)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1.5 flex items-center justify-between">
                    <span className="flex items-center gap-1.5">
                      <Layers className="w-3.5 h-3.5 text-cyan-400" />
                      Füllgrad-Faktor (Infill & Wände)
                    </span>
                    <span className="font-mono text-cyan-400 font-bold">
                      {Math.round((settings.infill_factor || 0.35) * 100)}%
                    </span>
                  </label>
                  <input
                    type="range"
                    min="0.15"
                    max="0.80"
                    step="0.05"
                    value={settings.infill_factor || 0.35}
                    onChange={(e) => setSettings({ ...settings, infill_factor: parseFloat(e.target.value) })}
                    className="w-full accent-cyan-500 h-1.5 bg-slate-800 rounded-lg cursor-pointer mt-2"
                  />
                  <div className="flex justify-between text-[10px] text-slate-500 mt-1">
                    <span>15% (Leicht)</span>
                    <span>35% (Standard)</span>
                    <span>80% (Massiv)</span>
                  </div>
                </div>

                {/* Multicolor Purge Surcharge */}
                <div className="sm:col-span-2 pt-3 border-t border-slate-800/80">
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
                    Automatischer Material- & Kostenzuschlag für mehrfarbige 3MF-Modelle (Bambu AMS, Anycubic ACE Pro, Prusa MMU). Kompensiert Purge Tower & Filamentwechsel.
                  </p>
                  <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                    <input
                      type="range"
                      min="0"
                      max="50"
                      step="1"
                      value={typeof settings.multicolor_waste_percent === 'number' ? settings.multicolor_waste_percent : 10}
                      onChange={(e) => setSettings({ ...settings, multicolor_waste_percent: parseInt(e.target.value, 10) || 0 })}
                      className="flex-1 accent-amber-400 h-1.5 bg-slate-800 rounded-lg cursor-pointer"
                    />
                    <div className="flex items-center gap-1 shrink-0 flex-wrap">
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

              {/* Filament Pricing List */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-slate-100 flex items-center gap-2">
                    <span>Materialien & Spulenpreise</span>
                    <span className="text-xs font-normal text-slate-400 font-mono">({settings.materials.length})</span>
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

                <div className="space-y-2">
                  {settings.materials.map((mat, idx) => {
                    const sampleCost100g = ((100 / 1000) * mat.price_per_kg).toFixed(2);
                    return (
                      <div
                        key={mat.id || idx}
                        className="flex flex-col sm:flex-row sm:items-center justify-between p-3.5 rounded-xl bg-slate-950/60 border border-slate-800 hover:border-slate-700 transition gap-3"
                      >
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

                        <div className="flex items-center gap-3 flex-wrap">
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

                          <div className="hidden md:flex items-center gap-1 text-[11px] font-mono text-slate-400 bg-slate-900/60 px-2.5 py-1.5 rounded-lg border border-slate-800">
                            <span>100g ≈</span>
                            <span className="text-emerald-300 font-semibold">{sampleCost100g} {settings.currency || '€'}</span>
                          </div>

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

              <div className="flex items-start gap-2.5 p-3 rounded-xl bg-slate-950/60 border border-slate-800 text-[11px] text-slate-400">
                <HelpCircle className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
                <span>
                  Die Druckkosten werden aus dem 3D-Volumen, der Materialdichte, dem Füllgrad-Faktor und (bei mehrfarbigen 3MFs) dem Purge-Zuschlag berechnet.
                </span>
              </div>
            </div>
          )}

          {/* SECTION 2: SLICERS */}
          {activeSection === 'slicers' && (
            <div className="space-y-5">
              <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                Wähle aus, welche Slicer-Buttons beim Klick auf „In Slicer öffnen“ angezeigt werden sollen. Dateinamen mit Umlauten & Sonderzeichen werden automatisch ASCII-sicher für OrcaSlicer & Anycubic Slicer Next umgeschrieben.
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {ALL_SLICER_OPTIONS.map((s) => {
                  const current = Array.isArray(settings.enabled_slicers) ? settings.enabled_slicers : DEFAULT_ENABLED_SLICERS;
                  const checked = current.includes(s.id);
                  return (
                    <label
                      key={s.id}
                      className={`flex items-start gap-3 p-4 rounded-xl border cursor-pointer transition select-none ${
                        checked
                          ? 'bg-cyan-950/30 border-cyan-500/40 text-slate-100 shadow-sm'
                          : 'bg-slate-950/50 border-slate-800 text-slate-400 hover:border-slate-700'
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
                        className="accent-cyan-500 rounded mt-1"
                      />
                      <span className="text-xl leading-none">{s.icon}</span>
                      <div>
                        <span className="block text-sm font-bold text-slate-100">{s.name}</span>
                        <span className="block text-[11px] text-slate-400 mt-0.5">{s.desc}</span>
                      </div>
                    </label>
                  );
                })}
              </div>

              {(Array.isArray(settings.enabled_slicers) ? settings.enabled_slicers : DEFAULT_ENABLED_SLICERS).includes('anycubic') && (
                <div className="p-4 rounded-xl bg-slate-950/70 border border-slate-800 text-xs text-slate-400 space-y-2">
                  <p>
                    <strong className="text-slate-200">Hinweis Anycubic Slicer Next (Windows):</strong> Falls der Link nicht startet, einmalig in der Windows-Eingabeaufforderung ausführen:
                  </p>
                  <div className="flex items-center gap-2">
                    <code className="flex-1 px-3 py-2 rounded-lg bg-slate-900 text-cyan-300 font-mono text-[11px] overflow-x-auto border border-slate-800">
                      reg copy HKCR\acnext HKCU\Software\Classes\anycubicslicer /s /f
                    </code>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText('reg copy HKCR\\acnext HKCU\\Software\\Classes\\anycubicslicer /s /f');
                        setCopiedRegCmd(true);
                        setTimeout(() => setCopiedRegCmd(false), 2000);
                      }}
                      className="shrink-0 flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-cyan-300 text-xs font-medium transition"
                    >
                      {copiedRegCmd ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedRegCmd ? 'Kopiert' : 'Kopieren'}</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* SECTION 3: IMPORT & METADATA */}
          {activeSection === 'import' && (
            <div className="space-y-4">
              {/* Folder Scanner */}
              {onOpenScanner && (
                <div className="p-4 rounded-xl bg-slate-950/60 border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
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
                    className="shrink-0 flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-cyan-600/20 hover:bg-cyan-600/30 text-cyan-300 border border-cyan-500/40 text-xs font-semibold transition active:scale-95"
                  >
                    <FolderSync className="w-4 h-4 text-cyan-400" />
                    <span>Ordner scannen öffnen</span>
                  </button>
                </div>
              )}

              {/* MakerWorld / Printables / Thingiverse Enrichment */}
              <div className="p-4 rounded-xl bg-slate-950/60 border border-slate-800 space-y-3">
                <div className="flex items-center gap-2">
                  <Globe className="w-4 h-4 text-emerald-400" />
                  <h4 className="text-sm font-bold text-white">Beschreibungen nachholen (MakerWorld, Printables & Thingiverse)</h4>
                </div>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Liest eingebettete 3MF-/STL-Metadaten aus und lädt fehlende Beschreibungen, Urheber, Lizenzen und Tags automatisch nach – unabhängig vom Dateinamen.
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
                    className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-xs text-slate-100 focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <div className="pt-1">
                  <button
                    type="button"
                    disabled={enrichingMw}
                    onClick={handleEnrichDescriptions}
                    className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 border border-emerald-500/40 text-xs font-semibold transition active:scale-95 disabled:opacity-50"
                  >
                    <RefreshCw className={`w-4 h-4 text-emerald-400 ${enrichingMw ? 'animate-spin' : ''}`} />
                    <span>{enrichingMw ? 'Hole Beschreibungen…' : 'Beschreibungen für alle Modelle nachholen'}</span>
                  </button>
                </div>
              </div>

              {/* Recalculate Weights & 3MF Colors */}
              <div className="p-4 rounded-xl bg-slate-950/60 border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <RefreshCw className="w-4 h-4 text-cyan-400" />
                    <h4 className="text-sm font-bold text-white">Gewichte & 3MF-Farben neu berechnen</h4>
                  </div>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    Berechnet 3D-Volumen, Gewicht, 3MF-Farbanzahl und Mehrfarberkennung für alle gespeicherten Modelle neu.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleRecalculate}
                  disabled={recalculating}
                  className="shrink-0 flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 hover:text-white text-xs font-semibold transition active:scale-95 disabled:opacity-50"
                >
                  <RefreshCw className={`w-4 h-4 text-cyan-400 ${recalculating ? 'animate-spin' : ''}`} />
                  <span>{recalculating ? 'Analysiere Modelle…' : 'Jetzt neu berechnen'}</span>
                </button>
              </div>
            </div>
          )}

          {/* SECTION 4: BACKUP & SYSTEM */}
          {activeSection === 'backup' && (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-slate-950/60 border border-slate-800 space-y-3">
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
                    className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-semibold shadow-sm transition active:scale-95"
                  >
                    <Download className="w-4 h-4 text-cyan-400" />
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
                    className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-semibold shadow-sm transition active:scale-95 disabled:opacity-50"
                  >
                    <Upload className={`w-4 h-4 text-emerald-400 ${restoring ? 'animate-bounce' : ''}`} />
                    <span>{restoring ? 'Stelle wieder her…' : 'JSON-Backup wiederherstellen'}</span>
                  </button>
                </div>
              </div>

              {/* System Info Summary */}
              {systemInfo && (
                <div className="p-4 rounded-xl bg-slate-950/60 border border-slate-800 space-y-3">
                  <div className="flex items-center gap-2">
                    <HardDrive className="w-4 h-4 text-purple-400" />
                    <h4 className="text-sm font-bold text-white">System-Informationen</h4>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                    <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800">
                      <span className="text-[10px] uppercase text-slate-500 block">Version</span>
                      <span className="font-mono font-bold text-white">v{systemInfo.version}</span>
                    </div>
                    <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800">
                      <span className="text-[10px] uppercase text-slate-500 block">Revision</span>
                      <span className="font-mono font-bold text-cyan-400">{systemInfo.revision}</span>
                    </div>
                    <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800">
                      <span className="text-[10px] uppercase text-slate-500 block">Modelle</span>
                      <span className="font-mono font-bold text-white">{systemInfo.stats?.total_projects || 0}</span>
                    </div>
                    <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800">
                      <span className="text-[10px] uppercase text-slate-500 block">Speicher</span>
                      <span className="font-mono font-bold text-emerald-400">{systemInfo.stats?.storage_formatted || '0 MB'}</span>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
