export const RULE_KEY = 'stldepot.importRules.v1';

export function readImportRules() {
  try {
    const rules = JSON.parse(localStorage.getItem(RULE_KEY));
    if (Array.isArray(rules)) return rules.filter(r => typeof r?.find === 'string' && typeof r.replace === 'string');
  } catch { /* Storage can be disabled. */ }
  return [];
}

export function importTitle(filename, rules) {
  let name = filename.replace(/\.(stl|3mf|gcode|bgcode|zip|png|jpe?g|webp)$/i, '');
  for (const rule of rules) {
    if (rule.find) name = name.replaceAll(rule.find, () => rule.replace);
  }
  return formatBaseName(name) || formatTitleFromFilename(filename) || 'Modell';
}

/**
 * Utility functions for formatting strings and titles with full Unicode / Umlaut support.
 */

/**
 * Formats a clean, readable project title from a filename or folder name.
 * Full Unicode support for German umlauts (ä, ö, ü, Ä, Ö, Ü, ß) and international characters.
 *
 * Examples:
 *   "gehäuse_lüfter_überdachung.stl" -> "Gehäuse Lüfter Überdachung"
 *   "überraschung_für_alle.3mf"     -> "Überraschung Für Alle"
 *   "größe_und_maße"                -> "Größe Und Maße"
 *   "äpfel_box"                     -> "Äpfel Box"
 *
 * @param {string} rawName - Filename or folder name
 * @returns {string} - Formatted title
 */
export function formatTitleFromFilename(rawName) {
  if (!rawName || typeof rawName !== 'string') return '';
  // Strip known file extensions
  return formatBaseName(rawName.replace(/\.[a-zA-Z0-9]+$/, ''));
}

function formatBaseName(baseName) {
  const cleaned = baseName
    .replace(/[_-]+/g, ' ')
    .trim();

  if (!cleaned) return '';

  return cleaned
    .split(/\s+/)
    .map(word => {
      if (!word) return '';
      return word.charAt(0).toUpperCase() + word.slice(1);
    })
    .join(' ');
}
