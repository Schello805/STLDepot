// Search vocabulary for common 3D-printing and household models.
const groups = [
  ['Krippe', 'Krippenfiguren', 'nativity', 'nativity figures', 'creche'],
  ['Weihnachten', 'Weihnachts', 'christmas', 'xmas'],
  ['Engel', 'angel'], ['Schaf', 'sheep'], ['Esel', 'donkey'],
  ['Maria', 'Mary'], ['Josef', 'Joseph'], ['Jesus', 'Christ child'],
  ['Schraube', 'Schrauben', 'screw', 'screws'],
  ['Mutter', 'Muttern', 'nut', 'nuts'], ['Bolzen', 'bolt', 'bolts'],
  ['Halter', 'Halterung', 'Aufhänger', 'Aufhaenger', 'holder', 'mount', 'hanger', 'bracket'],
  ['Haken', 'hook'], ['Regal', 'shelf', 'shelving'],
  ['Box', 'Kiste', 'Dose', 'Schachtel', 'box', 'container'],
  ['Deckel', 'lid', 'cover'], ['Gehäuse', 'Gehaeuse', 'housing', 'enclosure'],
  ['Lampe', 'Leuchte', 'lamp', 'light'], ['Blume', 'Blumen', 'flower', 'flowers'],
  ['Vase', 'vase'], ['Topf', 'pot'], ['Tier', 'Tiere', 'animal', 'animals'],
  ['Hund', 'dog'], ['Katze', 'cat'], ['Drache', 'dragon'],
  ['Figur', 'Figuren', 'figure', 'figurine'], ['Spielzeug', 'toy'],
  ['Werkzeug', 'tool'], ['Griff', 'handle'], ['Rad', 'wheel'],
  ['Zahnrad', 'gear'], ['Kabel', 'cable'], ['Klemme', 'clip', 'clamp'],
  ['Ständer', 'Staender', 'stand'], ['Ersatzteil', 'spare part']
];

export function searchPatterns(search) {
  const normalize = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const escaped = s => s.replace(/[\\%_]/g, '\\$&');
  const words = String(search).trim().split(/\s+/).filter(Boolean).slice(0, 12);
  return words.map(word => {
    const key = normalize(word);
    const group = groups.find(g => g.some(term => normalize(term) === key));
    return [...new Set([word, ...(group || [])].map(s => '%' + escaped(s) + '%'))];
  });
}
