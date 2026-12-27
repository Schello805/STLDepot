import express from 'express';
import { db, DATA_DIR, WATCH_DIR, MODELS_DIR } from '../db.js';
import { scanDirectory } from '../scanner.js';
import fs from 'fs';
import path from 'path';
import { execSync, spawn } from 'child_process';

const router = express.Router();

let cachedGitRevision = null;

function getGitRevision() {
  if (cachedGitRevision) return cachedGitRevision;

  let result = null;
  try {
    const rev = execSync('git rev-parse --short HEAD', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    let count = '';
    try {
      count = execSync('git rev-list --count HEAD', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    } catch {}
    if (count && rev) result = `${count}.${rev}`;
    else if (rev) result = rev;
  } catch (e) {}

  if (!result) {
    // Fallback to pre-generated version.json (essential for Docker and standalone bundles)
    try {
      const versionFile = new URL('../version.json', import.meta.url);
      if (fs.existsSync(versionFile)) {
        const parsed = JSON.parse(fs.readFileSync(versionFile, 'utf8'));
        if (parsed.revision) result = parsed.revision;
      }
    } catch {}
  }

  if (!result) {
    result = '1.0.' + new Date().toISOString().slice(0, 10).replace(/-/g, '');
  }

  cachedGitRevision = result;
  return result;
}

function getAppVersion(revision) {
  try {
    const packageFile = new URL('../../package.json', import.meta.url);
    const packageVersion = JSON.parse(fs.readFileSync(packageFile, 'utf8')).version;
    const [major = '1', minor = '0'] = packageVersion.split('.');
    const commitCount = Number.parseInt(revision.split('.')[0], 10);
    if (Number.isInteger(commitCount) && commitCount >= 0) {
      return `${major}.${minor}.${commitCount}`;
    }
  } catch {}

  return '1.0.0';
}

// GitHub Update Cache
let updateCache = {
  checkedAt: 0,
  updateAvailable: false,
  localRevision: null,
  remoteRevision: null,
  remoteCommitUrl: null,
  commitMessage: ''
};

async function checkGitUpdate() {
  const now = Date.now();
  // Cache for 2 minutes to respect rate limits
  if (now - updateCache.checkedAt < 120000 && updateCache.checkedAt > 0) {
    return updateCache;
  }

  try {
    let localSha = '';
    try {
      localSha = execSync('git rev-parse HEAD', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    } catch {}
    const localShort = localSha ? localSha.slice(0, 7) : '';

    const response = await fetch('https://api.github.com/repos/Schello805/STLDepot/commits/main', {
      headers: { 'User-Agent': 'STL-Storage-Hub-Update-Checker' },
      signal: AbortSignal.timeout(2000) // max 2s timeout to prevent page hangs
    });

    if (response.ok) {
      const data = await response.json();
      const remoteSha = data.sha || '';
      const remoteShort = remoteSha ? remoteSha.slice(0, 7) : '';
      const isDifferent = Boolean(remoteSha && localSha && remoteSha !== localSha);

      updateCache = {
        checkedAt: now,
        updateAvailable: isDifferent,
        localRevision: localShort,
        remoteRevision: remoteShort,
        remoteCommitUrl: data.html_url || 'https://github.com/Schello805/STLDepot',
        commitMessage: data.commit?.message?.split('\n')[0] || ''
      };
      return updateCache;
    }
  } catch (err) {
    // Graceful fallback
  }

  updateCache.checkedAt = now;
  return updateCache;
}

// GET /api/system/info - Dynamic project metadata, revision, author info & update status (instant < 2ms)
router.get('/info', (req, res) => {
  try {
    const projectCount = db.prepare('SELECT COUNT(*) as count FROM projects').get().count;
    const fileCount = db.prepare('SELECT COUNT(*) as count FROM project_files').get().count;
    const totalSize = db.prepare('SELECT SUM(file_size) as size FROM project_files').get().size || 0;

    const revision = getGitRevision();

    // Trigger update check in background without blocking this response
    if (Date.now() - updateCache.checkedAt > 120000) {
      checkGitUpdate().catch(() => {});
    }

    res.json({
      success: true,
      app_name: 'STL-Storage Hub',
      version: getAppVersion(revision),
      revision: revision,
      update_info: updateCache,
      author: 'Michael Schellenberger',
      license: 'CC BY-NC 4.0 (Creative Commons Non-Commercial)',
      github_repo: process.env.GITHUB_REPO_URL || 'https://github.com/Schello805/STLDepot',
      stats: {
        total_projects: projectCount,
        total_files: fileCount,
        total_storage_bytes: totalSize,
        storage_formatted: totalSize >= 1024 * 1024 * 1024
          ? (totalSize / (1024 * 1024 * 1024)).toFixed(2).replace('.', ',') + ' GB'
          : (totalSize / (1024 * 1024)).toFixed(1).replace('.', ',') + ' MB'
      },
      watch_dir: WATCH_DIR,
      models_dir: MODELS_DIR
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/system/check-update - Force manual update check
router.get('/check-update', async (req, res) => {
  try {
    updateCache.checkedAt = 0; // invalidate cache
    const updateInfo = await checkGitUpdate();
    res.json({ success: true, update_info: updateInfo, revision: getGitRevision() });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Track running self-update state
let activeUpdateProcess = {
  running: false,
  startedAt: null,
  finishedAt: null,
  exitCode: null
};

// POST /api/system/update - Trigger automatic self-update via update.sh (detached so service restart succeeds)
router.post('/update', (req, res) => {
  try {
    if (activeUpdateProcess.running) {
      return res.json({
        success: true,
        alreadyRunning: true,
        message: 'Update läuft bereits im Hintergrund.'
      });
    }

    const repoRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
    const updateScript = path.join(repoRoot, 'update.sh');
    const hasGit = fs.existsSync(path.join(repoRoot, '.git'));

    if (!hasGit || !fs.existsSync(updateScript)) {
      return res.status(400).json({
        success: false,
        error: 'Automatisches Update über update.sh ist nur bei einer Git-Installation verfügbar (bei Docker bitte "docker compose pull && docker compose up -d" ausführen).'
      });
    }

    const logPath = path.join(DATA_DIR, 'update.log');
    const logFd = fs.openSync(logPath, 'w');

    // Reset auto-generated files before running update.sh so git pull never blocks on them
    try {
      execSync('git checkout -- server/version.json package-lock.json client/package-lock.json', {
        cwd: repoRoot,
        stdio: 'ignore'
      });
    } catch {}

    activeUpdateProcess = {
      running: true,
      startedAt: new Date().toISOString(),
      finishedAt: null,
      exitCode: null
    };

    const updateEnv = { ...process.env, NONINTERACTIVE: '1' };
    delete updateEnv.NODE_ENV; // Ensure devDependencies (vite, oxlint) are installed for client build

    const child = spawn('bash', [updateScript], {
      cwd: repoRoot,
      detached: true,
      stdio: ['ignore', logFd, logFd],
      env: updateEnv
    });

    child.on('exit', (code) => {
      activeUpdateProcess.running = false;
      activeUpdateProcess.finishedAt = new Date().toISOString();
      activeUpdateProcess.exitCode = code;
      try { fs.closeSync(logFd); } catch {}
    });

    child.on('error', () => {
      activeUpdateProcess.running = false;
      activeUpdateProcess.finishedAt = new Date().toISOString();
      activeUpdateProcess.exitCode = 1;
      try { fs.closeSync(logFd); } catch {}
    });

    child.unref();

    res.json({
      success: true,
      message: 'Automatisches Update wurde gestartet! Der Server wird nach dem Build neu gestartet.'
    });
  } catch (err) {
    activeUpdateProcess.running = false;
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/system/update-status - Poll live status & tail of update.log
router.get('/update-status', (req, res) => {
  try {
    const logPath = path.join(DATA_DIR, 'update.log');
    let logTail = '';
    if (fs.existsSync(logPath)) {
      const content = fs.readFileSync(logPath, 'utf8');
      // Strip ANSI color escape codes for clean browser display
      logTail = content.replace(/\x1b\[[0-9;]*m/g, '').slice(-2000);
    }
    res.json({
      success: true,
      ...activeUpdateProcess,
      revision: getGitRevision(),
      log: logTail
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/system/pull-update - Pull latest changes without overwriting local work
router.post('/pull-update', (req, res) => {
  try {
    const localChanges = execSync('git status --porcelain', {
      encoding: 'utf8',
      timeout: 30000,
      stdio: ['ignore', 'pipe', 'pipe']
    }).trim();

    if (localChanges) {
      return res.status(409).json({
        success: false,
        error: 'Lokale Änderungen gefunden. Update abgebrochen, damit keine Dateien überschrieben werden.'
      });
    }

    const output = execSync('git pull --ff-only origin main', {
      encoding: 'utf8',
      timeout: 30000,
      stdio: ['ignore', 'pipe', 'pipe']
    });
    updateCache.checkedAt = 0;
    const newRev = getGitRevision();
    res.json({
      success: true,
      message: 'Quellcode aktualisiert. Falls Abhängigkeiten geändert wurden, führe „stldepot update“ aus.',
      output,
      revision: newRev
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/system/scan - Manually trigger background folder scan with duplicate handling
router.post('/scan', (req, res) => {
  try {
    const customPath = req.body.path || WATCH_DIR;
    const preserveStructure = req.body.preserveStructure !== false; // default true
    const duplicateAction = req.body.duplicateAction || 'skip'; // 'skip' | 'overwrite'
    const result = scanDirectory(customPath, preserveStructure, duplicateAction);
    res.json({
      success: true,
      message: `Scan abgeschlossen: ${result.added} neue Modelle importiert, ${result.skipped || 0} Duplikate übersprungen, ${result.overwritten || 0} aktualisiert.`,
      added: result.added,
      skipped: result.skipped || 0,
      overwritten: result.overwritten || 0,
      errors: result.errors
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/system/open-folder - Opens folder in Finder / File Explorer
router.post('/open-folder', (req, res) => {
  try {
    const folderPath = req.body.path || WATCH_DIR;
    if (!fs.existsSync(folderPath)) {
      fs.mkdirSync(folderPath, { recursive: true });
    }

    let command = '';
    const platform = process.platform;
    if (platform === 'darwin') {
      command = `open "${folderPath}"`;
    } else if (platform === 'win32') {
      command = `explorer "${folderPath.replace(/\//g, '\\')}"`;
    } else {
      command = `xdg-open "${folderPath}"`;
    }

    execSync(command);
    res.json({ success: true, message: 'Ordner im Dateimanager geöffnet.' });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/system/settings - Retrieve material pricing and configuration
router.get('/settings', (req, res) => {
  try {
    const row = db.prepare('SELECT value FROM settings WHERE key = ?').get('material_settings');
    let settings = null;
    if (row && row.value) {
      try { settings = JSON.parse(row.value); } catch {}
    }
    if (!settings) {
      settings = {
        materials: [
          { id: 'PLA', name: 'PLA', density: 1.24, price_per_kg: 19.99, color: '#38bdf8' },
          { id: 'PETG', name: 'PETG', density: 1.27, price_per_kg: 21.99, color: '#10b981' },
          { id: 'ABS', name: 'ABS', density: 1.04, price_per_kg: 22.99, color: '#f59e0b' },
          { id: 'ASA', name: 'ASA', density: 1.07, price_per_kg: 24.99, color: '#ef4444' },
          { id: 'TPU', name: 'TPU', density: 1.21, price_per_kg: 29.99, color: '#8b5cf6' }
        ],
        infill_factor: 0.35,
        multicolor_waste_percent: 10,
        currency: '€'
      };
    } else if (typeof settings.multicolor_waste_percent !== 'number') {
      settings.multicolor_waste_percent = 10;
    }
    res.json({ success: true, settings });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// PUT /api/system/settings - Save material pricing and configuration
router.put('/settings', (req, res) => {
  try {
    const newSettings = req.body;
    if (!newSettings || !Array.isArray(newSettings.materials)) {
      return res.status(400).json({ success: false, error: 'Ungültiges Einstellungsformat' });
    }

    db.prepare(`
      INSERT INTO settings (key, value) VALUES (?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value
    `).run('material_settings', JSON.stringify(newSettings));

    // Update weights of existing projects based on new densities/infill factor
    try {
      const infillFactor = typeof newSettings.infill_factor === 'number' ? newSettings.infill_factor : 0.35;
      const matMap = new Map();
      for (const m of newSettings.materials) {
        matMap.set((m.id || m.name).toUpperCase(), m.density || 1.24);
      }

      const projects = db.prepare('SELECT id, filament_type, volume_cm3 FROM projects WHERE volume_cm3 > 0').all();
      const updateStmt = db.prepare('UPDATE projects SET weight_grams = ? WHERE id = ?');
      for (const p of projects) {
        const density = matMap.get((p.filament_type || 'PLA').toUpperCase()) || 1.24;
        const newWeight = parseFloat((p.volume_cm3 * density * infillFactor).toFixed(1));
        updateStmt.run(newWeight, p.id);
      }
    } catch (e) {
      console.warn('Could not update project weights on settings save:', e.message);
    }

    res.json({ success: true, message: 'Einstellungen erfolgreich gespeichert', settings: newSettings });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/system/backup/json - Export database metadata & settings as clean JSON
router.get('/backup/json', (req, res) => {
  try {
    const dateStr = new Date().toISOString().slice(0, 10);
    res.attachment(`stldepot-backup-${dateStr}.json`);
    res.setHeader('Content-Type', 'application/json');

    const settingsRows = db.prepare('SELECT key, value FROM settings').all();
    const settings = {};
    for (const row of settingsRows) {
      try {
        settings[row.key] = JSON.parse(row.value);
      } catch {
        settings[row.key] = row.value;
      }
    }

    const tags = db.prepare('SELECT id, name FROM tags').all();
    const projects = db.prepare('SELECT * FROM projects').all();
    const getFiles = db.prepare('SELECT id, stored_name, original_name, file_size, file_type, volume_cm3, triangle_count FROM project_files WHERE project_id = ?');
    const getTags = db.prepare('SELECT t.name FROM tags t INNER JOIN project_tags pt ON t.id = pt.tag_id WHERE pt.project_id = ?');

    const enrichedProjects = projects.map(p => ({
      ...p,
      files: getFiles.all(p.id),
      tags: getTags.all(p.id).map(t => t.name)
    }));

    const backupData = {
      backupVersion: '1.0',
      exportedAt: new Date().toISOString(),
      app: 'STLDepot',
      settings,
      tags: tags.map(t => t.name),
      projectCount: enrichedProjects.length,
      projects: enrichedProjects
    };

    res.send(JSON.stringify(backupData, null, 2));
  } catch (err) {
    console.error('JSON Backup failed:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/system/restore/json - Restore database metadata & settings from JSON
router.post('/restore/json', express.json({ limit: '50mb' }), (req, res) => {
  try {
    const backup = req.body;
    if (!backup || (!Array.isArray(backup.projects) && !backup.settings)) {
      return res.status(400).json({ success: false, error: 'Ungültige Backup-Datei' });
    }

    let restoredSettings = 0;
    let restoredProjects = 0;
    let restoredTags = 0;

    const transaction = db.transaction(() => {
      // 1. Restore Settings
      if (backup.settings && typeof backup.settings === 'object') {
        const insertSetting = db.prepare(`
          INSERT INTO settings (key, value) VALUES (?, ?)
          ON CONFLICT(key) DO UPDATE SET value = excluded.value
        `);
        for (const [key, val] of Object.entries(backup.settings)) {
          insertSetting.run(key, typeof val === 'object' ? JSON.stringify(val) : String(val));
          restoredSettings++;
        }
      }

      // 2. Restore Tags
      const insertTag = db.prepare('INSERT OR IGNORE INTO tags (name) VALUES (?)');
      const getTagId = db.prepare('SELECT id FROM tags WHERE name = ?');
      if (Array.isArray(backup.tags)) {
        for (const tagName of backup.tags) {
          if (tagName && typeof tagName === 'string') {
            insertTag.run(tagName.trim());
            restoredTags++;
          }
        }
      }

      // 3. Restore Projects metadata
      if (Array.isArray(backup.projects)) {
        const updateProject = db.prepare(`
          UPDATE projects SET
            title = COALESCE(?, title),
            description = COALESCE(?, description),
            category = COALESCE(?, category),
            author = COALESCE(?, author),
            filament_type = COALESCE(?, filament_type),
            filament_color = COALESCE(?, filament_color),
            infill_percentage = COALESCE(?, infill_percentage),
            print_time_minutes = COALESCE(?, print_time_minutes),
            nozzle_size = COALESCE(?, nozzle_size),
            supports_needed = COALESCE(?, supports_needed),
            is_favorite = COALESCE(?, is_favorite),
            notes = COALESCE(?, notes),
            updated_at = CURRENT_TIMESTAMP
          WHERE id = ?
        `);

        const insertProject = db.prepare(`
          INSERT OR IGNORE INTO projects (
            id, title, description, category, author, filament_type, filament_color,
            infill_percentage, print_time_minutes, nozzle_size, supports_needed, is_favorite, notes
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);

        const insertProjectTag = db.prepare('INSERT OR IGNORE INTO project_tags (project_id, tag_id) VALUES (?, ?)');

        for (const p of backup.projects) {
          if (!p.id || !p.title) continue;

          // Try updating existing project
          const result = updateProject.run(
            p.title, p.description, p.category, p.author, p.filament_type, p.filament_color,
            p.infill_percentage, p.print_time_minutes, p.nozzle_size, p.supports_needed, p.is_favorite, p.notes,
            p.id
          );

          if (result.changes === 0) {
            // Insert new metadata
            insertProject.run(
              p.id, p.title, p.description || '', p.category || 'Allgemein', p.author || '',
              p.filament_type || 'PLA', p.filament_color || '#38bdf8',
              p.infill_percentage || 15, p.print_time_minutes || null, p.nozzle_size || 0.4,
              p.supports_needed ? 1 : 0, p.is_favorite ? 1 : 0, p.notes || ''
            );
          }

          // Restore Tags
          if (Array.isArray(p.tags)) {
            for (const t of p.tags) {
              insertTag.run(t);
              const tagRow = getTagId.get(t);
              if (tagRow) {
                insertProjectTag.run(p.id, tagRow.id);
              }
            }
          }

          restoredProjects++;
        }
      }
    });

    transaction();

    res.json({
      success: true,
      message: `Backup erfolgreich wiederhergestellt! (${restoredProjects} Modelle, ${restoredSettings} Einstellungen synchronisiert)`,
      stats: { restoredProjects, restoredSettings, restoredTags }
    });
  } catch (err) {
    console.error('JSON Restore failed:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/system/recalculate-weights - Calculate/refresh weights for all models
router.post('/recalculate-weights', async (req, res) => {
  try {
    const { calculateFileGeometry } = await import('../utils/geometryCalculator.js');

    // Get current material settings
    const row = db.prepare('SELECT value FROM settings WHERE key = ?').get('material_settings');
    let settings = { materials: [{ id: 'PLA', density: 1.24 }], infill_factor: 0.35 };
    if (row && row.value) {
      try { settings = JSON.parse(row.value); } catch {}
    }

    const matMap = new Map();
    for (const m of settings.materials || []) {
      matMap.set((m.id || m.name).toUpperCase(), m.density || 1.24);
    }
    const infillFactor = typeof settings.infill_factor === 'number' ? settings.infill_factor : 0.35;

    const projects = db.prepare('SELECT id, filament_type, filament_color, volume_cm3, weight_grams FROM projects').all();
    let updatedCount = 0;

    for (const proj of projects) {
      const files = db.prepare('SELECT * FROM project_files WHERE project_id = ?').all(proj.id);
      let totalVolume = 0;
      let totalWeight = 0;
      let has3MF = false;
      let detectedMultiColor = false;
      let maxColorCount = 1;
      let detectedPrimaryColor = null;

      const density = matMap.get((proj.filament_type || 'PLA').toUpperCase()) || 1.24;

      for (const f of files) {
        if (!f.file_path || !fs.existsSync(f.file_path)) continue;
        if (f.file_path.toLowerCase().endsWith('.3mf')) has3MF = true;
        const geo = await calculateFileGeometry(f.file_path, proj.filament_type || 'PLA', density, infillFactor);
        if (geo.isMultiColor) detectedMultiColor = true;
        if (typeof geo.colorCount === 'number' && geo.colorCount > maxColorCount) {
          maxColorCount = geo.colorCount;
        }
        if (!detectedPrimaryColor && Array.isArray(geo.detectedColors) && geo.detectedColors.length > 0) {
          detectedPrimaryColor = geo.detectedColors[0];
        }
        
        if (geo.volumeCm3 > 0 || geo.weightGrams > 0) {
          totalVolume += geo.volumeCm3;
          totalWeight += geo.weightGrams;

          db.prepare(`
            UPDATE project_files 
            SET volume_cm3 = ?, triangle_count = ? 
            WHERE id = ?
          `).run(geo.volumeCm3, geo.triangles, f.id);
        }
      }

      const updates = [];
      const params = [];

      if (totalVolume > 0 || totalWeight > 0) {
        updates.push('volume_cm3 = ?', 'weight_grams = ?');
        params.push(parseFloat(totalVolume.toFixed(2)), parseFloat(totalWeight.toFixed(1)));
      }
      if (has3MF) {
        updates.push('is_multicolor = ?', 'color_count = ?');
        params.push(detectedMultiColor ? 1 : 0, maxColorCount);
        if (detectedPrimaryColor && (!proj.filament_color || proj.filament_color.toLowerCase() === '#38bdf8')) {
          updates.push('filament_color = ?');
          params.push(detectedPrimaryColor);
        }
      }

      if (updates.length > 0) {
        params.push(proj.id);
        db.prepare(`UPDATE projects SET ${updates.join(', ')} WHERE id = ?`).run(...params);
        updatedCount++;
      }
    }

    res.json({ success: true, message: `Berechnung abgeschlossen für ${updatedCount} Modelle.`, updated: updatedCount });
  } catch (err) {
    console.error('Error recalculating weights:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/system/enrich-descriptions - Retroactively fetch MakerWorld & embedded 3MF/STL metadata for existing models
router.post('/enrich-descriptions', async (req, res) => {
  try {
    const {
      extractFileOriginMetadata,
      extractFolderCompanionMetadata,
      extractMakerWorldModelId,
      extractPrintablesModelId,
      extractThingiverseModelId,
      fetchExternalModelMetadata,
      searchMakerWorldByMetadata
    } = await import('../utils/metadataExtractor.js');

    let thingiverseToken = '';
    try {
      const sRow = db.prepare('SELECT value FROM settings WHERE key = ?').get('material_settings');
      if (sRow?.value) thingiverseToken = (JSON.parse(sRow.value).thingiverse_token || '').trim();
    } catch {}

    const projects = db.prepare('SELECT id, title, author, license, description, source_url FROM projects').all();
    const insertTag = db.prepare('INSERT OR IGNORE INTO tags (name) VALUES (?)');
    const getTag = db.prepare('SELECT id FROM tags WHERE name = ?');
    const linkTag = db.prepare('INSERT OR IGNORE INTO project_tags (project_id, tag_id) VALUES (?, ?)');

    let updatedCount = 0;
    let makerworldFetched = 0;
    let localEnriched = 0;
    let mwErrors = 0;

    const isGenericDesc = (d) => !d || !d.trim() || /^Importiert von /i.test(d.trim()) || /^Direkt-Import via Web/i.test(d.trim());
    const isGenericAuthor = (a) => !a || !a.trim() || ['Importiert', 'Unbekannt', 'Web Import', 'Maker', 'Michael Schellenberger'].includes(a.trim());

    for (const proj of projects) {
      const files = db.prepare('SELECT file_path, file_type FROM project_files WHERE project_id = ?').all(proj.id);

      let foundTitle = null;
      let foundAuthor = null;
      let foundLicense = null;
      let foundDesc = null;
      let foundSourceUrl = null;
      let mwId = extractMakerWorldModelId(proj.source_url || '');
      let designModelHash = null;

      for (const f of files) {
        if (!f.file_path || !fs.existsSync(f.file_path)) continue;
        const meta = await extractFileOriginMetadata(f.file_path);
        if (!foundTitle && meta.title) foundTitle = meta.title;
        if (!foundAuthor && meta.author) foundAuthor = meta.author;
        if (!foundLicense && meta.license) foundLicense = meta.license;
        if (!foundDesc && meta.description) foundDesc = meta.description;
        if (!foundSourceUrl && meta.source_url) foundSourceUrl = meta.source_url;
        if (!mwId && meta.makerworldModelId) mwId = meta.makerworldModelId;
        if (!designModelHash && meta.designModelHash) designModelHash = meta.designModelHash;
      }

      if (files[0]?.file_path && (!foundDesc || !foundLicense || !foundSourceUrl)) {
        const folderMeta = extractFolderCompanionMetadata(path.dirname(files[0].file_path));
        if (!foundDesc && folderMeta.description) foundDesc = folderMeta.description;
        if (!foundLicense && folderMeta.license) foundLicense = folderMeta.license;
        if (!foundSourceUrl && folderMeta.source_url) foundSourceUrl = folderMeta.source_url;
        if (!mwId && folderMeta.source_url) mwId = extractMakerWorldModelId(folderMeta.source_url);
      }

      let foundTags = [];
      let usedMakerWorld = false;

      // Resolve numeric MakerWorld ID via DesignModelId hash if not directly available
      if (!mwId && designModelHash && foundTitle && (isGenericDesc(proj.description) || !proj.source_url)) {
        mwId = await searchMakerWorldByMetadata({
          designModelHash,
          title: foundTitle,
          author: foundAuthor
        });
      }

      // Determine any external URL (Printables / Thingiverse / MakerWorld) to enrich from
      const candidateExternalUrl =
        (extractPrintablesModelId(proj.source_url || '') || extractThingiverseModelId(proj.source_url || ''))
          ? proj.source_url
          : (extractPrintablesModelId(foundSourceUrl || '') || extractThingiverseModelId(foundSourceUrl || ''))
            ? foundSourceUrl
            : mwId
              ? `https://makerworld.com/en/models/${mwId}`
              : null;

      // Fetch full description, author, license, link & tags from Printables / Thingiverse / MakerWorld
      if (candidateExternalUrl && (isGenericDesc(proj.description) || !proj.source_url)) {
        try {
          const ext = await fetchExternalModelMetadata(candidateExternalUrl, { thingiverseToken });
          if (ext.description && !foundDesc) foundDesc = ext.description;
          if (ext.author && !foundAuthor) foundAuthor = ext.author;
          if (ext.license && !foundLicense) foundLicense = ext.license;
          if (ext.sourceUrl) foundSourceUrl = ext.sourceUrl;
          if (Array.isArray(ext.tags)) foundTags = ext.tags;
          usedMakerWorld = true;
          makerworldFetched++;
          // Polite pause between external API requests
          await new Promise(r => setTimeout(r, 350));
        } catch {
          mwErrors++;
        }
      }

      const updates = [];
      const params = [];

      if (foundDesc && isGenericDesc(proj.description)) {
        updates.push('description = ?');
        params.push(foundDesc);
      }
      if (foundAuthor && isGenericAuthor(proj.author)) {
        updates.push('author = ?');
        params.push(foundAuthor);
      }
      if (foundLicense && (!proj.license || proj.license === 'CC BY-NC 4.0')) {
        updates.push('license = ?');
        params.push(foundLicense);
      }
      if (foundSourceUrl && (!proj.source_url || !proj.source_url.trim())) {
        updates.push('source_url = ?');
        params.push(foundSourceUrl);
      }

      if (updates.length > 0) {
        params.push(proj.id);
        db.prepare(`UPDATE projects SET ${updates.join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(...params);
        updatedCount++;
        if (!usedMakerWorld) localEnriched++;
      }

      if (foundTags.length > 0) {
        for (const t of foundTags) {
          insertTag.run(t);
          const row = getTag.get(t);
          if (row) linkTag.run(proj.id, row.id);
        }
      }
    }

    const parts = [];
    if (makerworldFetched > 0) parts.push(`${makerworldFetched} online (Printables/MakerWorld/Thingiverse)`);
    if (localEnriched > 0) parts.push(`${localEnriched} aus 3MF/STL-Dateien`);
    const detail = parts.length > 0 ? ` (${parts.join(', ')})` : '';

    res.json({
      success: true,
      checked: projects.length,
      updated: updatedCount,
      makerworldFetched,
      localEnriched,
      mwErrors,
      message: updatedCount > 0
        ? `${updatedCount} von ${projects.length} Modellen aktualisiert${detail}!`
        : `${projects.length} Modelle geprüft – keine fehlenden MakerWorld-/3MF-Beschreibungen gefunden.`
    });
  } catch (err) {
    console.error('Error enriching descriptions:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

export default router;
