import fs from 'fs';
import path from 'path';
import {
  extractFileOriginMetadata,
  extractFolderCompanionMetadata,
  fetchMakerWorldDesign,
  searchMakerWorldByMetadata
} from './metadataExtractor.js';

// Load JSZip from client's node_modules if not top-level
let JSZipModule = null;
try {
  JSZipModule = (await import('jszip')).default;
} catch (e1) {
  try {
    const localZip = await import('../../client/node_modules/jszip/dist/jszip.min.js');
    JSZipModule = localZip.default || localZip;
  } catch (e2) {
    console.warn('[geometryCalculator] JSZip could not be loaded:', e2.message);
  }
}

/**
 * Calculates volume (in cm3) and estimated filament weight (in grams)
 * for an STL or 3MF file.
 * 
 * @param {string} filePath - Absolute path to the 3D file
 * @param {string} filamentType - Filament type (default 'PLA')
 * @param {number} density - Material density in g/cm3 (default 1.24)
 * @param {number} infillFactor - Fill factor (default 0.35 = ~15% infill + 3 perimeters)
 * @returns {Promise<{ volumeCm3: number, weightGrams: number, triangles: number }>}
 */
export async function calculateFileGeometry(filePath, filamentType = 'PLA', density = 1.24, infillFactor = 0.35) {
  if (!fs.existsSync(filePath)) {
    return { volumeCm3: 0, weightGrams: 0, triangles: 0 };
  }

  const ext = path.extname(filePath).toLowerCase();

  try {
    if (ext === '.stl') {
      return calculateSTLGeometry(filePath, density, infillFactor);
    } else if (ext === '.3mf') {
      return await calculate3MFGeometry(filePath, density, infillFactor);
    }
  } catch (err) {
    console.warn(`[geometryCalculator] Error calculating geometry for ${filePath}:`, err.message);
  }

  return { volumeCm3: 0, weightGrams: 0, triangles: 0 };
}

/**
 * Fast binary & ASCII STL volume calculation using signed tetrahedron divergence theorem.
 */
function calculateSTLGeometry(filePath, density, infillFactor) {
  const buf = fs.readFileSync(filePath);
  if (buf.length < 84) {
    return { volumeCm3: 0, weightGrams: 0, triangles: 0 };
  }

  // Check if binary or ASCII
  let isAscii = true;
  for (let i = 0; i < Math.min(buf.length, 512); i++) {
    if (buf[i] === 0) {
      isAscii = false;
      break;
    }
  }

  let totalVolume = 0;
  let triangleCount = 0;

  if (!isAscii && buf.length >= 84) {
    triangleCount = buf.readUInt32LE(80);
    let offset = 84;

    for (let i = 0; i < triangleCount; i++) {
      if (offset + 50 > buf.length) break;

      // Skip normal (offset + 0 to 12)
      const v1x = buf.readFloatLE(offset + 12);
      const v1y = buf.readFloatLE(offset + 16);
      const v1z = buf.readFloatLE(offset + 20);

      const v2x = buf.readFloatLE(offset + 24);
      const v2y = buf.readFloatLE(offset + 28);
      const v2z = buf.readFloatLE(offset + 32);

      const v3x = buf.readFloatLE(offset + 36);
      const v3y = buf.readFloatLE(offset + 40);
      const v3z = buf.readFloatLE(offset + 44);

      offset += 50;

      // Cross product v2 x v3
      const cx = v2y * v3z - v2z * v3y;
      const cy = v2z * v3x - v2x * v3z;
      const cz = v2x * v3y - v2y * v3x;

      // Dot product v1 . (v2 x v3) / 6
      totalVolume += (v1x * cx + v1y * cy + v1z * cz) / 6.0;
    }
  } else {
    // ASCII STL
    const text = buf.toString('utf8');
    const vRegex = /vertex\s+([-\d.eE+]+)\s+([-\d.eE+]+)\s+([-\d.eE+]+)/g;
    let match;
    const verts = [];
    while ((match = vRegex.exec(text)) !== null) {
      verts.push([parseFloat(match[1]), parseFloat(match[2]), parseFloat(match[3])]);
    }

    triangleCount = Math.floor(verts.length / 3);
    for (let i = 0; i < verts.length - 2; i += 3) {
      const [v1x, v1y, v1z] = verts[i];
      const [v2x, v2y, v2z] = verts[i + 1];
      const [v3x, v3y, v3z] = verts[i + 2];

      const cx = v2y * v3z - v2z * v3y;
      const cy = v2z * v3x - v2x * v3z;
      const cz = v2x * v3y - v2y * v3x;

      totalVolume += (v1x * cx + v1y * cy + v1z * cz) / 6.0;
    }
  }

  const volumeCm3 = Math.max(0, Math.abs(totalVolume) / 1000.0);
  const weightGrams = volumeCm3 * density * infillFactor;

  return {
    volumeCm3: parseFloat(volumeCm3.toFixed(2)),
    weightGrams: parseFloat(weightGrams.toFixed(1)),
    triangles: triangleCount
  };
}

/**
 * Normalizes hex color strings (#RGB, #RRGGBB, #RRGGBBAA) to lowercase #rrggbb.
 */
function normalizeHexColor(hex) {
  if (!hex || typeof hex !== 'string') return null;
  let h = hex.trim().replace(/^#/, '');
  if (h.length === 8) h = h.slice(0, 6);
  if (h.length === 3) h = h.split('').map(c => c + c).join('');
  if (!/^[0-9a-fA-F]{6}$/.test(h)) return null;
  return '#' + h.toLowerCase();
}

/**
 * Extracts all extruder/filament slots (1..16) referenced in a Bambu/Orca/Prusa
 * paint_color / mmu_segmentation hex string.
 */
export function extractSlotsFromPaintColor(str) {
  if (!str || typeof str !== 'string') return [];
  const s = str.trim().toUpperCase();
  const slots = new Set();
  const extendedCodes = [
    { code: 'FC', slot: 16 }, { code: 'EC', slot: 15 }, { code: 'DC', slot: 14 },
    { code: 'CC', slot: 13 }, { code: 'BC', slot: 12 }, { code: 'AC', slot: 11 },
    { code: '9C', slot: 10 }, { code: '8C', slot: 9 },  { code: '5C', slot: 8 },
    { code: '4C', slot: 7 },  { code: '3C', slot: 6 },  { code: '2C', slot: 5 },
    { code: '1C', slot: 4 },  { code: '0C', slot: 3 }
  ];

  // Match extended 2-char codes first and remove them so '4' or '8' inside '4C'/'8C' aren't double-counted
  let remaining = s;
  for (const item of extendedCodes) {
    if (remaining.includes(item.code)) {
      slots.add(item.slot);
      remaining = remaining.split(item.code).join('');
    }
  }
  if (remaining.includes('8')) slots.add(2);
  if (remaining.includes('4')) slots.add(1);

  if (slots.size === 0) {
    const num = parseInt(s, 16);
    if (!isNaN(num) && num > 0 && num <= 16) slots.add(num);
  }
  return Array.from(slots);
}

/**
 * Precisely analyzes colors actually used in a 3MF package (not just configured AMS slots).
 * Returns { isMultiColor, colorCount, colors }.
 */
export async function analyze3MFColors(zip) {
  const fileNames = Object.keys(zip.files);

  // 1. Highest priority: Bambu / Orca / Anycubic slice_info.config (exact sliced filaments with used_g / used_m > 0)
  const sliceInfoFiles = fileNames.filter(n => n.toLowerCase().includes('slice_info'));
  for (const name of sliceInfoFiles) {
    try {
      const text = await zip.files[name].async('text');
      const filamentTags = [...text.matchAll(/<filament\b([^>]*)\/?>/gi)];
      if (filamentTags.length > 0) {
        const usedColorSet = new Set();
        const usedHexList = [];
        let hasUsageMetric = false;

        for (const match of filamentTags) {
          const attrs = match[1] || '';
          const usedGMatch = attrs.match(/\bused_g=["']([0-9.]+)["']/i);
          const usedMMatch = attrs.match(/\bused_m=["']([0-9.]+)["']/i);
          const idMatch = attrs.match(/\bid=["']([^"']+)["']/i);
          const colorMatch = attrs.match(/\bcolor=["']([^"']+)["']/i);

          const usedG = usedGMatch ? parseFloat(usedGMatch[1]) : null;
          const usedM = usedMMatch ? parseFloat(usedMMatch[1]) : null;
          if (usedG !== null || usedM !== null) {
            hasUsageMetric = true;
            if ((usedG !== null && usedG <= 0) && (usedM === null || usedM <= 0)) {
              continue; // Configured slot, not actually used in print
            }
          }

          const normHex = normalizeHexColor(colorMatch?.[1]);
          const key = normHex || `slot:${idMatch?.[1] || usedColorSet.size + 1}`;
          if (!usedColorSet.has(key)) {
            usedColorSet.add(key);
            if (normHex) usedHexList.push(normHex);
          }
        }

        if (hasUsageMetric && usedColorSet.size > 0) {
          const colorCount = usedColorSet.size;
          return {
            isMultiColor: colorCount > 1,
            colorCount,
            colors: usedHexList
          };
        }
      }
    } catch {}
  }

  // 2. Load configured filament palette as lookup table ONLY (do NOT assume all slots are used!)
  let palette = [];
  const projSettingsName = fileNames.find(n => /metadata\/project_settings\.config$/i.test(n));
  if (projSettingsName) {
    try {
      const text = await zip.files[projSettingsName].async('text');
      const m = text.match(/"filament_colour"\s*:\s*\[(.*?)\]/s);
      if (m) {
        const parsed = JSON.parse('[' + m[1] + ']');
        if (Array.isArray(parsed)) {
          palette = parsed.map(c => normalizeHexColor(c));
        }
      }
    } catch {}
  }
  if (palette.length === 0) {
    const prusaCfgName = fileNames.find(n => /metadata\/slic3r_pe\.config$/i.test(n));
    if (prusaCfgName) {
      try {
        const text = await zip.files[prusaCfgName].async('text');
        const m = text.match(/extruder_colour\s*=\s*([^\r\n]+)/i);
        if (m) {
          palette = m[1].split(/[;,]/).map(c => normalizeHexColor(c));
        }
      } catch {}
    }
  }

  // 3. Parse assigned object & part extruders from model_settings.config / Slic3r_PE_model.config
  const objectExtruders = {};
  const partExtruders = {};
  const explicitModelSettingsExtruders = new Set();
  const modelSettingsName = fileNames.find(n => /metadata\/(model_settings|slic3r_pe_model)\.config$/i.test(n));
  if (modelSettingsName) {
    try {
      const text = await zip.files[modelSettingsName].async('text');
      const objMatches = text.matchAll(/<object\s+[^>]*id=["']([^"']+)["'][^>]*>([\s\S]*?)<\/object>/gi);
      for (const match of objMatches) {
        const objId = match[1];
        const objBlock = match[2];

        // Object-level extruder (outside <part> blocks)
        const withoutParts = objBlock.replace(/<part\b[\s\S]*?<\/part>/gi, '');
        const extMatch = withoutParts.match(/<metadata\s+[^>]*key=["']extruder["'][^>]*value=["'](\d+)["']/i);
        if (extMatch) {
          const ext = parseInt(extMatch[1], 10);
          if (ext > 0) {
            objectExtruders[objId] = ext;
            explicitModelSettingsExtruders.add(ext);
          }
        }

        // Part-level extruders
        const partMatches = objBlock.matchAll(/<part\s+[^>]*id=["']([^"']+)["'][^>]*>([\s\S]*?)<\/part>/gi);
        for (const pMatch of partMatches) {
          const pId = pMatch[1];
          const pBlock = pMatch[2];
          const pExt = pBlock.match(/<metadata\s+[^>]*key=["']extruder["'][^>]*value=["'](\d+)["']/i);
          if (pExt) {
            const ext = parseInt(pExt[1], 10);
            if (ext > 0) {
              partExtruders[pId] = ext;
              explicitModelSettingsExtruders.add(ext);
            }
          }
        }
      }
    } catch {}
  }

  // 4. Map component paths in 3D/3dmodel.model to root object extruders
  const compExtruders = {};
  const mainModelName = fileNames.find(n => /(?:^|\/)3dmodel\.model$/i.test(n));
  if (mainModelName) {
    try {
      const text = await zip.files[mainModelName].async('text');
      const objMatches = text.matchAll(/<object\s+[^>]*id=["']([^"']+)["'][^>]*>([\s\S]*?)<\/object>/gi);
      for (const match of objMatches) {
        const rootObjId = match[1];
        const rootExt = objectExtruders[rootObjId];
        if (rootExt) {
          const compMatches = match[2].matchAll(/<component\b([^>]*)\/?>/gi);
          for (const c of compMatches) {
            const attrs = c[1] || '';
            const pathMatch = attrs.match(/(?:p:)?path=["']([^"']+)["']/i);
            const idMatch = attrs.match(/objectid=["']([^"']+)["']/i);
            if (pathMatch && idMatch) {
              const compPath = pathMatch[1].replace(/^\//, '');
              compExtruders[`${compPath}#${idMatch[1]}`] = rootExt;
            }
          }
        }
      }
    } catch {}
  }

  // 5. Inspect all *.model files for actually referenced triangle/object colors & paint_color slots
  const modelFiles = Object.values(zip.files).filter(f => f.name.toLowerCase().endsWith('.model'));
  const usedColorKeys = new Set();
  const usedHexSet = new Set();

  const recordSlot = (slot) => {
    const hex = palette[slot - 1] || null;
    if (hex) {
      usedColorKeys.add(hex);
      usedHexSet.add(hex);
    } else {
      usedColorKeys.add(`slot:${slot}`);
    }
  };

  const recordHex = (hex) => {
    const norm = normalizeHexColor(hex);
    if (norm) {
      usedColorKeys.add(norm);
      usedHexSet.add(norm);
    }
  };

  for (const modelFile of modelFiles) {
    try {
      const xml = await modelFile.async('text');
      const relName = modelFile.name.replace(/^\//, '');

      // Parse Standard 3MF ColorGroups & BaseMaterials defined in this file
      const colorGroups = {};
      const cgRegex = /<(?:\w+:)?(?:colorgroup|basematerials)\b[^>]*\bid=["']([^"']+)["'][^>]*>([\s\S]*?)<\/(?:\w+:)?(?:colorgroup|basematerials)>/gi;
      let cgMatch;
      while ((cgMatch = cgRegex.exec(xml)) !== null) {
        const groupId = cgMatch[1];
        const inner = cgMatch[2];
        const list = [];
        const entryRegex = /\b(?:color|displaycolor)=["']([^"']+)["']/gi;
        let eMatch;
        while ((eMatch = entryRegex.exec(inner)) !== null) {
          list.push(normalizeHexColor(eMatch[1]));
        }
        if (list.length > 0) colorGroups[groupId] = list;
      }

      // Inspect each <object> that actually contains a <mesh>
      const objRegex = /<(?:\w+:)?object\b([^>]*)>([\s\S]*?)<\/(?:\w+:)?object>/gi;
      let objMatch;
      while ((objMatch = objRegex.exec(xml)) !== null) {
        const objAttrs = objMatch[1] || '';
        const objInner = objMatch[2] || '';
        if (!/<(?:\w+:)?mesh\b/i.test(objInner)) continue;

        const objId = objAttrs.match(/\bid=["']([^"']+)["']/i)?.[1] || '1';
        const objPid = objAttrs.match(/\bpid=["']([^"']+)["']/i)?.[1] || null;
        const objPindexStr = objAttrs.match(/\bpindex=["'](\d+)["']/i)?.[1] || null;
        const objDefaultGroupColor = (objPid && objPindexStr !== null)
          ? colorGroups[objPid]?.[parseInt(objPindexStr, 10)] || null
          : null;

        const objExt = compExtruders[`${relName}#${objId}`]
          || partExtruders[objId]
          || objectExtruders[objId]
          || 1;

        let hasUnpaintedTriangle = false;
        const triRegex = /<(?:\w+:)?triangle\b([^>]*)\/?>/gi;
        let triMatch;
        while ((triMatch = triRegex.exec(objInner)) !== null) {
          const tAttrs = triMatch[1] || '';

          // Bambu/Orca paint_color or Prusa mmu_segmentation
          const paintMatch = tAttrs.match(/\b(?:paint_color|mmu_segmentation)=["']([^"']+)["']/i);
          if (paintMatch && paintMatch[1].trim()) {
            const slots = extractSlotsFromPaintColor(paintMatch[1]);
            if (slots.length > 0) {
              for (const s of slots) recordSlot(s);
              continue;
            }
          }

          // Standard 3MF triangle pid + p1/p2/p3
          const pidMatch = tAttrs.match(/\bpid=["']([^"']+)["']/i);
          const p1Match = tAttrs.match(/\bp1=["'](\d+)["']/i);
          const activePid = pidMatch?.[1] || objPid;
          if (activePid && p1Match && colorGroups[activePid]) {
            const c1 = colorGroups[activePid][parseInt(p1Match[1], 10)];
            if (c1) recordHex(c1);
            const p2Match = tAttrs.match(/\bp2=["'](\d+)["']/i);
            const p3Match = tAttrs.match(/\bp3=["'](\d+)["']/i);
            if (p2Match) {
              const c2 = colorGroups[activePid][parseInt(p2Match[1], 10)];
              if (c2) recordHex(c2);
            }
            if (p3Match) {
              const c3 = colorGroups[activePid][parseInt(p3Match[1], 10)];
              if (c3) recordHex(c3);
            }
            continue;
          }

          hasUnpaintedTriangle = true;
        }

        if (hasUnpaintedTriangle) {
          if (objDefaultGroupColor) {
            recordHex(objDefaultGroupColor);
          } else if (palette.length > 0 || explicitModelSettingsExtruders.size > 0) {
            recordSlot(objExt);
          }
        }
      }
    } catch {}
  }

  // Also include any distinct extruders explicitly assigned in model_settings.config
  // (covers cases where part IDs in model_settings don't directly match mesh object IDs)
  if (explicitModelSettingsExtruders.size > 1) {
    for (const ext of explicitModelSettingsExtruders) {
      recordSlot(ext);
    }
  }

  const colorCount = Math.max(1, usedColorKeys.size);
  return {
    isMultiColor: colorCount > 1,
    colorCount,
    colors: Array.from(usedHexSet)
  };
}

/**
 * 3MF volume calculation via JSZip & 3D model XML / slicer metadata.
 */
async function calculate3MFGeometry(filePath, density, infillFactor) {
  if (!JSZipModule) {
    return { volumeCm3: 0, weightGrams: 0, triangles: 0, isMultiColor: false, colorCount: 1, detectedColors: [] };
  }

  const buf = fs.readFileSync(filePath);
  const zip = await JSZipModule.loadAsync(buf);

  const colorAnalysis = await analyze3MFColors(zip);
  const { isMultiColor, colorCount, colors: detectedColors } = colorAnalysis;

  // 1. Check if Bambu / Orca / Prusa slicer metadata already has exact sliced weight!
  for (const name of Object.keys(zip.files)) {
    if (
      name.toLowerCase().includes('slice_info') ||
      name.toLowerCase().includes('model_settings') ||
      name.toLowerCase().includes('project_settings')
    ) {
      try {
        const text = await zip.files[name].async('text');

        // Check for sliced weight e.g. weight="42.5" or used_filament_g="42.5" or "weight": 42.5
        const wMatch = text.match(/used_filament_g[":=\s]+([0-9.]+)/i) || 
                       text.match(/weight[":=\s]+([0-9.]+)/i);
        if (wMatch && parseFloat(wMatch[1]) > 0.05) {
          const directWeight = parseFloat(wMatch[1]);
          const approxVol = directWeight / (density * infillFactor);
          return {
            volumeCm3: parseFloat(approxVol.toFixed(2)),
            weightGrams: parseFloat(directWeight.toFixed(1)),
            triangles: 0,
            isMultiColor,
            colorCount,
            detectedColors
          };
        }
      } catch {}
    }
  }

  // 2. Parse all *.model files in zip (e.g. 3D/3dmodel.model, 3D/Objects/*.model)
  const modelFiles = Object.values(zip.files).filter(f => f.name.toLowerCase().endsWith('.model'));

  let totalVolume = 0;
  let totalTriangles = 0;

  for (const modelFile of modelFiles) {
    try {
      const xml = await modelFile.async('text');

      const vMatches = [...xml.matchAll(/<vertex\s+x="([^"]+)"\s+y="([^"]+)"\s+z="([^"]+)"/g)];
      const tMatches = [...xml.matchAll(/<triangle\s+v1="([^"]+)"\s+v2="([^"]+)"\s+v3="([^"]+)"/g)];

      if (tMatches.length > 0 && vMatches.length > 0) {
        totalTriangles += tMatches.length;
        for (const t of tMatches) {
          const i1 = parseInt(t[1], 10);
          const i2 = parseInt(t[2], 10);
          const i3 = parseInt(t[3], 10);

          if (vMatches[i1] && vMatches[i2] && vMatches[i3]) {
            const v1x = parseFloat(vMatches[i1][1]), v1y = parseFloat(vMatches[i1][2]), v1z = parseFloat(vMatches[i1][3]);
            const v2x = parseFloat(vMatches[i2][1]), v2y = parseFloat(vMatches[i2][2]), v2z = parseFloat(vMatches[i2][3]);
            const v3x = parseFloat(vMatches[i3][1]), v3y = parseFloat(vMatches[i3][2]), v3z = parseFloat(vMatches[i3][3]);

            const cx = v2y * v3z - v2z * v3y;
            const cy = v2z * v3x - v2x * v3z;
            const cz = v2x * v3y - v2y * v3x;

            totalVolume += (v1x * cx + v1y * cy + v1z * cz) / 6.0;
          }
        }
      }
    } catch (e) {
      console.warn('[geometryCalculator] Error reading model file in 3MF:', modelFile.name, e.message);
    }
  }

  if (totalTriangles > 0) {
    const volumeCm3 = Math.max(0, Math.abs(totalVolume) / 1000.0);
    const weightGrams = volumeCm3 * density * infillFactor;

    return {
      volumeCm3: parseFloat(volumeCm3.toFixed(2)),
      weightGrams: parseFloat(weightGrams.toFixed(1)),
      triangles: totalTriangles,
      isMultiColor,
      colorCount,
      detectedColors
    };
  }

  return { volumeCm3: 0, weightGrams: 0, triangles: 0, isMultiColor, colorCount, detectedColors };
}

/**
 * Updates geometry, weight and 3MF color count for a specific project in SQLite.
 */
export async function updateProjectGeometry(projectId, { syncMulticolor = false } = {}) {
  try {
    const { db } = await import('../db.js');
    const project = db.prepare('SELECT id, author, license, description, source_url, filament_type, filament_color, is_multicolor, color_count FROM projects WHERE id = ?').get(projectId);
    if (!project) return;

    // Load material settings
    const row = db.prepare('SELECT value FROM settings WHERE key = ?').get('material_settings');
    let settings = { materials: [{ id: 'PLA', density: 1.24 }], infill_factor: 0.35 };
    if (row && row.value) {
      try { settings = JSON.parse(row.value); } catch {}
    }

    const mat = (settings.materials || []).find(m => (m.id || m.name).toUpperCase() === (project.filament_type || 'PLA').toUpperCase());
    const density = mat?.density || 1.24;
    const infillFactor = typeof settings.infill_factor === 'number' ? settings.infill_factor : 0.35;

    const files = db.prepare('SELECT * FROM project_files WHERE project_id = ?').all(projectId);
    let totalVolume = 0;
    let totalWeight = 0;
    let detectedMultiColor = false;
    let maxColorCount = 1;
    let has3MF = false;
    let detectedPrimaryColor = null;
    let extractedMeta = { title: null, author: null, license: null, description: null, source_url: null, makerworldModelId: null, designModelHash: null };

    for (const f of files) {
      if (!f.file_path || !fs.existsSync(f.file_path)) continue;
      if (f.file_path.toLowerCase().endsWith('.3mf')) has3MF = true;
      const geo = await calculateFileGeometry(f.file_path, project.filament_type, density, infillFactor);
      if (geo.isMultiColor) {
        detectedMultiColor = true;
      }
      if (typeof geo.colorCount === 'number' && geo.colorCount > maxColorCount) {
        maxColorCount = geo.colorCount;
      }
      if (!detectedPrimaryColor && Array.isArray(geo.detectedColors) && geo.detectedColors.length > 0) {
        detectedPrimaryColor = geo.detectedColors[0];
      }

      // Extract origin metadata (author, license, description, MakerWorld URL / hash) if not yet found
      if (!extractedMeta.author || !extractedMeta.license || !extractedMeta.description || !extractedMeta.source_url || !extractedMeta.makerworldModelId || !extractedMeta.designModelHash) {
        const fileMeta = await extractFileOriginMetadata(f.file_path);
        if (!extractedMeta.title && fileMeta.title) extractedMeta.title = fileMeta.title;
        if (!extractedMeta.author && fileMeta.author) extractedMeta.author = fileMeta.author;
        if (!extractedMeta.license && fileMeta.license) extractedMeta.license = fileMeta.license;
        if (!extractedMeta.description && fileMeta.description) extractedMeta.description = fileMeta.description;
        if (!extractedMeta.source_url && fileMeta.source_url) extractedMeta.source_url = fileMeta.source_url;
        if (!extractedMeta.makerworldModelId && fileMeta.makerworldModelId) extractedMeta.makerworldModelId = fileMeta.makerworldModelId;
        if (!extractedMeta.designModelHash && fileMeta.designModelHash) extractedMeta.designModelHash = fileMeta.designModelHash;
      }

      if (geo.volumeCm3 > 0 || geo.weightGrams > 0) {
        totalVolume += geo.volumeCm3;
        totalWeight += geo.weightGrams;
        db.prepare('UPDATE project_files SET volume_cm3 = ?, triangle_count = ? WHERE id = ?')
          .run(geo.volumeCm3, geo.triangles, f.id);
      }
    }

    // Check companion LICENSE.txt / README.md / Beschreibung.md for scanned folder projects
    if (files[0]?.file_path && (!extractedMeta.description || !extractedMeta.license || !extractedMeta.source_url)) {
      const folderMeta = extractFolderCompanionMetadata(path.dirname(files[0].file_path));
      if (!extractedMeta.description && folderMeta.description) extractedMeta.description = folderMeta.description;
      if (!extractedMeta.license && folderMeta.license) extractedMeta.license = folderMeta.license;
      if (!extractedMeta.source_url && folderMeta.source_url) extractedMeta.source_url = folderMeta.source_url;
    }

    // Auto-resolve MakerWorld design (description, tags, exact source_url) via numeric ID or DesignModelId hash
    let mwTags = [];
    let resolvedMwId = extractedMeta.makerworldModelId;
    if (!resolvedMwId && extractedMeta.designModelHash && extractedMeta.title) {
      resolvedMwId = await searchMakerWorldByMetadata({
        designModelHash: extractedMeta.designModelHash,
        title: extractedMeta.title,
        author: extractedMeta.author
      });
    }
    if (resolvedMwId && ((!project.description || project.description.trim() === '') || !project.source_url)) {
      try {
        const mw = await fetchMakerWorldDesign(resolvedMwId);
        if (mw.description && !extractedMeta.description) extractedMeta.description = mw.description;
        if (mw.author && !extractedMeta.author) extractedMeta.author = mw.author;
        if (mw.license && !extractedMeta.license) extractedMeta.license = mw.license;
        if (mw.sourceUrl) extractedMeta.source_url = mw.sourceUrl;
        if (Array.isArray(mw.tags)) mwTags = mw.tags;
      } catch {}
    }

    const updates = [];
    const params = [];

    if (totalVolume > 0 || totalWeight > 0) {
      updates.push('volume_cm3 = ?', 'weight_grams = ?');
      params.push(parseFloat(totalVolume.toFixed(2)), parseFloat(totalWeight.toFixed(1)));
    }

    if (has3MF) {
      updates.push('color_count = ?');
      params.push(maxColorCount);

      if (detectedPrimaryColor && (!project.filament_color || project.filament_color.toLowerCase() === '#38bdf8')) {
        updates.push('filament_color = ?');
        params.push(detectedPrimaryColor);
      }

      if (detectedMultiColor && !project.is_multicolor) {
        updates.push('is_multicolor = 1');
      } else if (syncMulticolor && !detectedMultiColor && project.is_multicolor) {
        updates.push('is_multicolor = 0');
      }
    }

    // Fill missing origin metadata without overwriting custom user-entered values
    if (extractedMeta.author && (!project.author || project.author.trim() === '' || ['Importiert', 'Unbekannt', 'Web Import', 'Maker', 'Michael Schellenberger'].includes(project.author.trim()))) {
      updates.push('author = ?');
      params.push(extractedMeta.author);
    }
    if (extractedMeta.license && (!project.license || project.license === 'CC BY-NC 4.0')) {
      updates.push('license = ?');
      params.push(extractedMeta.license);
    }
    if (extractedMeta.description && (!project.description || project.description.trim() === '')) {
      updates.push('description = ?');
      params.push(extractedMeta.description);
    }
    if (extractedMeta.source_url && (!project.source_url || project.source_url.trim() === '')) {
      updates.push('source_url = ?');
      params.push(extractedMeta.source_url);
    }

    if (updates.length > 0) {
      params.push(projectId);
      db.prepare(`UPDATE projects SET ${updates.join(', ')} WHERE id = ?`).run(...params);
    }

    if (mwTags.length > 0) {
      const insertTag = db.prepare('INSERT OR IGNORE INTO tags (name) VALUES (?)');
      const getTag = db.prepare('SELECT id FROM tags WHERE name = ?');
      const linkTag = db.prepare('INSERT OR IGNORE INTO project_tags (project_id, tag_id) VALUES (?, ?)');
      for (const t of mwTags) {
        insertTag.run(t);
        const row = getTag.get(t);
        if (row) linkTag.run(projectId, row.id);
      }
    }
  } catch (err) {
    console.warn(`[geometryCalculator] Could not update project ${projectId}:`, err.message);
  }
}

/**
 * Updates all projects that have 0 volume.
 */
export async function updateAllProjectGeometries() {
  try {
    const { db } = await import('../db.js');
    const projects = db.prepare('SELECT id FROM projects WHERE volume_cm3 = 0 OR volume_cm3 IS NULL').all();
    console.log(`[geometryCalculator] Recalculating geometry for ${projects.length} models...`);
    for (const p of projects) {
      await updateProjectGeometry(p.id);
    }
    console.log(`[geometryCalculator] Completed geometry calculation.`);
  } catch (err) {
    console.warn('[geometryCalculator] Error during batch update:', err.message);
  }
}

