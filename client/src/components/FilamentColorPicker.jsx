import React, { useState, useRef, useEffect } from 'react';
import { Palette, ChevronDown, Check, Pipette } from 'lucide-react';

const PRESET_FILAMENT_COLORS = [
  { name: 'Cyan Blau', hex: '#38bdf8' },
  { name: 'Bambu Grün', hex: '#10b981' },
  { name: 'Signalrot', hex: '#ef4444' },
  { name: 'Maker Orange', hex: '#f97316' },
  { name: 'Sonnengelb', hex: '#eab308' },
  { name: 'Königsblau', hex: '#2563eb' },
  { name: 'Neongrün', hex: '#22c55e' },
  { name: 'Lila / Violett', hex: '#8b5cf6' },
  { name: 'Magenta / Pink', hex: '#ec4899' },
  { name: 'Reinweiß', hex: '#ffffff' },
  { name: 'Silber / Grau', hex: '#94a3b8' },
  { name: 'Anthrazit', hex: '#334155' },
  { name: 'Mattschwarz', hex: '#111827' },
  { name: 'Dunkelblau', hex: '#1e3a8a' },
  { name: 'Holz / Braun', hex: '#78350f' },
  { name: 'Gold / Seide', hex: '#d97706' },
];

/**
 * Normalizes hex colors (#FFF -> #ffffff, #ffffff -> #ffffff)
 */
function normalizeHex(hex) {
  if (!hex || typeof hex !== 'string') return '#38bdf8';
  let cleaned = hex.trim().toLowerCase();
  if (!cleaned.startsWith('#')) cleaned = '#' + cleaned;
  if (cleaned.length === 4) {
    cleaned = '#' + cleaned[1] + cleaned[1] + cleaned[2] + cleaned[2] + cleaned[3] + cleaned[3];
  }
  return cleaned;
}

/**
 * Returns a human-friendly name for a color
 */
function getColorLabel(hex) {
  const norm = normalizeHex(hex);
  const found = PRESET_FILAMENT_COLORS.find(c => c.hex.toLowerCase() === norm);
  if (found) return found.name;
  return 'Eigene Farbe';
}

export default function FilamentColorPicker({
  value = '#38bdf8',
  onChange,
  label,
  compact = false,
  className = ''
}) {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef(null);
  const nativeColorInputRef = useRef(null);

  const normalizedValue = normalizeHex(value);
  const colorLabel = getColorLabel(normalizedValue);

  // Close dropdown on outside click
  useEffect(() => {
    function handleClickOutside(e) {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setIsOpen(false);
      }
    }
    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isOpen]);

  const handleSelectPreset = (hex) => {
    if (onChange) onChange(hex);
    setIsOpen(false);
  };

  const handleNativeChange = (e) => {
    const newHex = e.target.value;
    if (onChange) onChange(newHex);
  };

  const handleOpenNativePicker = (e) => {
    e.stopPropagation();
    if (nativeColorInputRef.current) {
      nativeColorInputRef.current.click();
    }
  };

  // Compact layout (e.g. inside small table cells or dense toolbars)
  if (compact) {
    return (
      <div ref={containerRef} className={`relative inline-block ${className}`}>
        <button
          type="button"
          onClick={() => setIsOpen(!isOpen)}
          className="flex items-center gap-1.5 p-1.5 rounded-xl bg-slate-950 border border-slate-800 hover:border-slate-700 transition shadow-sm"
          title={`Farbauswahl: ${colorLabel}`}
        >
          <span
            className="w-5 h-5 rounded-lg shadow-inner ring-1 ring-white/20 shrink-0"
            style={{ backgroundColor: normalizedValue }}
          />
          <ChevronDown className={`w-3.5 h-3.5 text-slate-400 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
        </button>

        {/* Hidden native input for custom selection */}
        <input
          ref={nativeColorInputRef}
          type="color"
          value={normalizedValue}
          onChange={handleNativeChange}
          className="sr-only pointer-events-none opacity-0 absolute"
          tabIndex={-1}
        />

        {/* Popover */}
        {isOpen && (
          <div className="absolute z-50 mt-2 left-0 w-64 p-3 rounded-2xl bg-slate-900 border border-slate-750 shadow-2xl backdrop-blur-xl animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between pb-2 mb-2 border-b border-slate-800">
              <span className="text-xs font-bold text-slate-200">Filament-Farbe</span>
              <button
                type="button"
                onClick={handleOpenNativePicker}
                className="flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-cyan-400 text-[11px] font-medium transition"
              >
                <Pipette className="w-3 h-3" />
                <span>Frei wählen</span>
              </button>
            </div>

            <div className="grid grid-cols-4 gap-2">
              {PRESET_FILAMENT_COLORS.map((preset) => {
                const isSelected = preset.hex.toLowerCase() === normalizedValue;
                return (
                  <button
                    key={preset.hex}
                    type="button"
                    onClick={() => handleSelectPreset(preset.hex)}
                    className={`group relative flex flex-col items-center p-1.5 rounded-xl border transition-all ${
                      isSelected
                        ? 'border-cyan-500 bg-cyan-950/30 ring-2 ring-cyan-500/30'
                        : 'border-slate-800 hover:border-slate-600 bg-slate-950/60'
                    }`}
                    title={preset.name}
                  >
                    <span
                      className="w-6 h-6 rounded-lg ring-1 ring-white/10 shadow-sm flex items-center justify-center transition-transform group-hover:scale-110"
                      style={{ backgroundColor: preset.hex }}
                    >
                      {isSelected && (
                        <Check
                          className={`w-3.5 h-3.5 stroke-[3] ${
                            ['#ffffff', '#f8fafc', '#94a3b8', '#eab308'].includes(preset.hex)
                              ? 'text-slate-950'
                              : 'text-white'
                          }`}
                        />
                      )}
                    </span>
                    <span className="text-[9px] text-slate-400 mt-1 truncate max-w-[48px] text-center">
                      {preset.name.split(' ')[0]}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    );
  }

  // Full Farbauswahlfeld (Standard form field)
  return (
    <div ref={containerRef} className={`relative ${className}`}>
      {label && (
        <label className="block text-xs font-semibold text-slate-300 uppercase tracking-wider mb-1.5">
          {label}
        </label>
      )}

      {/* Main Selection Button (Replaces the raw HTML text/code input) */}
      <div
        onClick={() => setIsOpen(!isOpen)}
        className="flex items-center justify-between w-full px-3.5 py-2.5 bg-slate-950 border border-slate-800 hover:border-slate-700 rounded-xl cursor-pointer group transition-all duration-150 select-none shadow-sm"
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            setIsOpen(!isOpen);
          }
        }}
      >
        <div className="flex items-center gap-3">
          {/* Visual Swatch */}
          <span
            className="w-7 h-7 rounded-lg ring-2 ring-white/20 shadow-md shrink-0 transition-transform group-hover:scale-105"
            style={{ backgroundColor: normalizedValue }}
          />
          <div className="text-left">
            <span className="block text-sm font-semibold text-slate-100 leading-tight">
              {colorLabel}
            </span>
            <span className="block text-[11px] text-slate-500 font-mono">
              {normalizedValue.toUpperCase()}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {/* Quick Pipette button directly in the field */}
          <button
            type="button"
            onClick={handleOpenNativePicker}
            title="Eigene Farbe über Farbrad / Pipette wählen"
            className="p-1.5 rounded-lg text-slate-400 hover:text-cyan-400 hover:bg-slate-800/80 transition"
          >
            <Pipette className="w-4 h-4" />
          </button>
          <ChevronDown
            className={`w-4 h-4 text-slate-400 transition-transform duration-200 ${
              isOpen ? 'rotate-180 text-cyan-400' : 'group-hover:text-slate-200'
            }`}
          />
        </div>
      </div>

      {/* Hidden native input for custom color selection */}
      <input
        ref={nativeColorInputRef}
        type="color"
        value={normalizedValue}
        onChange={handleNativeChange}
        className="sr-only pointer-events-none opacity-0 absolute"
        tabIndex={-1}
      />

      {/* Dropdown Menu / Swatch Grid */}
      {isOpen && (
        <div className="absolute z-50 mt-2 left-0 right-0 p-3.5 rounded-2xl bg-slate-900/95 border border-slate-750 shadow-2xl backdrop-blur-xl animate-in fade-in zoom-in-95 origin-top">
          <div className="flex items-center justify-between pb-2.5 mb-2.5 border-b border-slate-800">
            <div className="flex items-center gap-1.5 text-xs font-bold text-slate-200">
              <Palette className="w-3.5 h-3.5 text-cyan-400" />
              <span>Standard Filament-Farben</span>
            </div>
            <button
              type="button"
              onClick={handleOpenNativePicker}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-cyan-950/40 hover:bg-cyan-900/60 border border-cyan-500/40 text-cyan-300 text-xs font-medium transition"
            >
              <Pipette className="w-3.5 h-3.5" />
              <span>Freier Farbwähler</span>
            </button>
          </div>

          {/* Palette Swatches */}
          <div className="grid grid-cols-4 sm:grid-cols-8 gap-2">
            {PRESET_FILAMENT_COLORS.map((preset) => {
              const isSelected = preset.hex.toLowerCase() === normalizedValue;
              const isLight = ['#ffffff', '#f8fafc', '#94a3b8', '#eab308'].includes(preset.hex.toLowerCase());
              return (
                <button
                  key={preset.hex}
                  type="button"
                  onClick={() => handleSelectPreset(preset.hex)}
                  className={`group relative flex flex-col items-center p-2 rounded-xl border transition-all ${
                    isSelected
                      ? 'border-cyan-500 bg-cyan-950/40 ring-2 ring-cyan-500/40 scale-105'
                      : 'border-slate-800 hover:border-slate-600 bg-slate-950/70 hover:scale-105'
                  }`}
                  title={`${preset.name} (${preset.hex})`}
                >
                  <span
                    className="w-7 h-7 rounded-lg ring-1 ring-white/10 shadow-sm flex items-center justify-center transition-transform"
                    style={{ backgroundColor: preset.hex }}
                  >
                    {isSelected && (
                      <Check
                        className={`w-4 h-4 stroke-[3] ${
                          isLight ? 'text-slate-950' : 'text-white'
                        }`}
                      />
                    )}
                  </span>
                  <span className="text-[10px] text-slate-300 mt-1.5 truncate w-full text-center font-medium">
                    {preset.name.split('/')[0].trim()}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="mt-3 pt-2 border-t border-slate-800/80 flex items-center justify-between text-[11px] text-slate-400">
            <span>Gewählte Farbe: <span className="font-semibold text-slate-200">{colorLabel}</span></span>
            <span className="font-mono text-cyan-400 bg-cyan-950/50 px-1.5 py-0.5 rounded border border-cyan-800/50">
              {normalizedValue.toUpperCase()}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
