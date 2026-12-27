import fs from 'fs';
import path from 'path';

// Load JSZip from top-level or client/node_modules
let JSZipModule = null;
try {
  JSZipModule = (await import('jszip')).default;
} catch {
  try {
    const localZip = await import('../../client/node_modules/jszip/dist/jszip.min.js');
    JSZipModule = localZip.default || localZip;
  } catch (e2) {
    console.warn('[metadataExtractor] JSZip could not be loaded:', e2.message);
  }
}

/**
 * Returns true if a project description is empty or only an auto-generated placeholder
 * from Batch-Import, Folder-Scan, or Web-Import (safe to replace with real 3MF/MakerWorld/Printables metadata).
 */
export function isPlaceholderDescription(desc) {
  if (!desc || typeof desc !== 'string') return true;
  const trimmed = desc.trim();
  if (!trimmed) return true;
  return (
    /^Batch-Import:/i.test(trimmed) ||
    /^Automatisch importiert aus:/i.test(trimmed) ||
    /^Baugruppe aus Ordner\s+["']/i.test(trimmed) ||
    /^Importiert von /i.test(trimmed) ||
    /^Direkt-Import via Web/i.test(trimmed)
  );
}

/**
 * Decodes common HTML entities and strips tags cleanly into readable plain text / markdown-like paragraphs.
 */
export function htmlToCleanText(rawHtml, maxLength = 4000) {
  if (!rawHtml || typeof rawHtml !== 'string') return '';

  // Decode HTML entities first (twice for XML/double-encoded 3MF metadata)
  const decodeEntities = (s) => s
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, num) => String.fromCharCode(parseInt(num, 10)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));

  let text = decodeEntities(decodeEntities(rawHtml))
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|h[1-6]|li|tr)>/gi, '\n')
    .replace(/<li[^>]*>/gi, '• ')
    .replace(/<[^>]+>/g, ' ');

  // Normalize whitespace per line while preserving paragraph breaks
  text = text
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map(line => line.replace(/[ \t]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  if (text.length > maxLength) {
    text = text.slice(0, maxLength).trimEnd() + '…';
  }
  return text;
}

function cleanSingleLine(val, limit = 250) {
  const txt = htmlToCleanText(val, limit).replace(/\s+/g, ' ').trim().replace(/^['"]+|['"]+$/g, '');
  const low = txt.toLowerCase();
  if (!txt || ['[]', 'none', 'null', 'unknown', 'author', '$'].includes(low)) return null;
  return txt;
}

/**
 * Normalizes Creative Commons and common 3D-printing license strings.
 */
export function normalizeLicense(raw) {
  const text = cleanSingleLine(raw, 200);
  if (!text) return null;
  const low = text.toLowerCase();

  if (low.includes('publicdomain/zero') || /\bcc[ -]?0\b/.test(low)) {
    return 'CC0 1.0';
  }
  const verMatch = low.match(/(?:licenses\/[a-z-]+\/|\b)([1-4]\.\d)\b/);
  const ver = verMatch ? verMatch[1] : '4.0';

  const codeMatch = low.match(/(?:licenses\/|\bcc[ -]|^)(by(?:-(?:nc|sa|nd))*)(?![a-z-])/);
  let code = codeMatch ? codeMatch[1] : null;
  if (!code && low.includes('creative commons') && low.includes('attribution')) {
    code = 'by'
      + (/non-?commercial/.test(low) ? '-nc' : '')
      + (low.includes('share') ? '-sa' : /no-?deriv/.test(low) ? '-nd' : '');
  }
  if (code) {
    return `CC ${code.toUpperCase()} ${ver}`;
  }
  if (low.includes('standard digital file license')) {
    return 'Standard Digital File License';
  }
  return text;
}

/**
 * Transliterates German umlauts & special characters to safe ASCII for Slicer URL links
 * (fixes "Import in Orca Slicer fehlgeschlagen" in Anycubic Slicer Next & OrcaSlicer).
 */
export function toAsciiSlicerFilename(originalName, fallbackExt = 'stl') {
  if (!originalName || typeof originalName !== 'string') {
    return `model.${fallbackExt}`;
  }
  const extMatch = originalName.match(/\.([a-zA-Z0-9]+)$/);
  const ext = extMatch ? extMatch[1].toLowerCase() : fallbackExt;
  const base = extMatch ? originalName.slice(0, -extMatch[0].length) : originalName;

  const transliterated = base
    .replace(/ä/g, 'ae').replace(/Ä/g, 'Ae')
    .replace(/ö/g, 'oe').replace(/Ö/g, 'Oe')
    .replace(/ü/g, 'ue').replace(/Ü/g, 'Ue')
    .replace(/ß/g, 'ss')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^[_.-]+|[_.-]+$/g, '');

  const safeBase = (transliterated || 'model').slice(0, 80);
  return `${safeBase}.${ext}`;
}

/**
 * Extracts a MakerWorld model ID from a URL or raw ID string.
 */
export function extractMakerWorldModelId(input) {
  if (!input || typeof input !== 'string') return null;
  const trimmed = input.trim();
  const urlMatch = trimmed.match(/makerworld\.com(?:\.cn)?\/(?:[a-z-]+\/)?models\/(\d{1,12})/i);
  if (urlMatch) return urlMatch[1];
  const pureId = trimmed.match(/^(\d{4,12})$/);
  if (pureId) return pureId[1];
  return null;
}

/**
 * Extracts origin metadata (title, author, license, description, source_url, makerworldModelId)
 * directly from a .3mf or .stl file on disk.
 */
export async function extractFileOriginMetadata(filePath) {
  const result = {
    title: null,
    author: null,
    license: null,
    description: null,
    source_url: null,
    makerworldModelId: null,
    designModelHash: null
  };

  if (!filePath || !fs.existsSync(filePath)) return result;
  const ext = path.extname(filePath).toLowerCase();

  try {
    if (ext === '.stl') {
      const fd = fs.openSync(filePath, 'r');
      const headerBuf = Buffer.alloc(80);
      fs.readSync(fd, headerBuf, 0, 80, 0);
      fs.closeSync(fd);

      const headerText = headerBuf
        .toString('ascii')
        .split('\n')[0]
        .replace(/[^ -~]/g, ' ')
        .trim();

      // MakerWorld encodes downloaded STLs as "MW 1.0 <modelId>" in the 80-byte header
      const mwMatch = headerText.match(/\bMW\s+\d+\.\d+\s+(\d{4,12})\b/i);
      if (mwMatch) {
        result.makerworldModelId = mwMatch[1];
        result.source_url = `https://makerworld.com/en/models/${mwMatch[1]}`;
      }
      return result;
    }

    if (ext === '.3mf' && JSZipModule) {
      const buf = fs.readFileSync(filePath);
      const zip = await JSZipModule.loadAsync(buf);
      const names = Object.keys(zip.files);

      // 1. Read <metadata name="..."> from 3D/3dmodel.model (head only for speed)
      // Properly handle both self-closing <metadata name="..."/> and <metadata name="...">...</metadata>
      const mainModel = names.find(n => /(?:^|\/)3dmodel\.model$/i.test(n)) || names.find(n => n.toLowerCase().endsWith('.model'));
      const metaMap = {};
      if (mainModel) {
        const text = await zip.files[mainModel].async('text');
        const head = text.slice(0, 262144);
        const metaRegex = /<metadata\s[^>]*?name=["']([^"']+)["'][^>]*?(?:\/>|>([\s\S]*?)<\/metadata>)/gi;
        let m;
        while ((m = metaRegex.exec(head)) !== null) {
          const key = m[1].toLowerCase().trim();
          const val = m[2] !== undefined ? m[2] : '';
          if (val && !metaMap[key]) {
            metaMap[key] = val;
          }
        }
      }

      // 2. Fallback creator from docProps/core.xml
      if (!metaMap.designer) {
        const coreXml = names.find(n => n.toLowerCase() === 'docprops/core.xml');
        if (coreXml) {
          const coreText = await zip.files[coreXml].async('text');
          const creatorMatch = coreText.match(/<dc:creator[^>]*>([\s\S]*?)<\/dc:creator>/i);
          if (creatorMatch) metaMap.designer = creatorMatch[1];
        }
      }

      result.title = cleanSingleLine(metaMap.title || metaMap.designtitle || metaMap.profiletitle, 200);
      result.author = cleanSingleLine(metaMap.designer || metaMap.profileusername, 120);
      result.license = normalizeLicense(metaMap.license || metaMap.licenseterms || metaMap.copyright);
      const rawDesc = metaMap.description || metaMap.profiledescription || '';
      const desc = htmlToCleanText(rawDesc, 3000);
      if (desc && desc.length >= 3) {
        result.description = desc;
      }

      // Check for MakerWorld model ID (numeric) or MakerWorld DesignModelId hash (e.g. USfcfd361fb44129)
      const rawDesignModelId = cleanSingleLine(metaMap.designmodelid || metaMap.modelid || metaMap.designid, 40);
      if (rawDesignModelId && /^[A-Z]{2}[0-9a-f]{10,24}$/i.test(rawDesignModelId)) {
        result.designModelHash = rawDesignModelId;
      }

      const modelIdCandidate =
        (rawDesignModelId && /^\d{4,12}$/.test(rawDesignModelId) ? rawDesignModelId : null) ||
        extractMakerWorldModelId(metaMap.description || '') ||
        extractMakerWorldModelId(metaMap.copyright || '') ||
        extractMakerWorldModelId(metaMap.source || '');

      if (modelIdCandidate && /^\d{4,12}$/.test(modelIdCandidate)) {
        result.makerworldModelId = modelIdCandidate;
        result.source_url = `https://makerworld.com/en/models/${modelIdCandidate}`;
      } else {
        const urlInMeta = (metaMap.source || metaMap.copyright || metaMap.description || '')
          .match(/https?:\/\/(?:www\.)?(?:makerworld\.com|printables\.com|thingiverse\.com|thangs\.com)[^\s"'<>]+/i);
        if (urlInMeta) {
          result.source_url = urlInMeta[0];
          const mwId = extractMakerWorldModelId(urlInMeta[0]);
          if (mwId) result.makerworldModelId = mwId;
        }
      }
    }
  } catch (err) {
    console.warn(`[metadataExtractor] Failed to extract metadata from ${filePath}:`, err.message);
  }

  return result;
}

/**
 * Reads optional companion LICENSE.txt / README.md / Beschreibung.md in a project folder.
 */
export function extractFolderCompanionMetadata(folderPath) {
  const result = { description: null, license: null, source_url: null };
  if (!folderPath || !fs.existsSync(folderPath)) return result;

  try {
    const entries = fs.readdirSync(folderPath);
    const lowerMap = new Map(entries.map(e => [e.toLowerCase(), e]));

    // Description from README.md / README.txt (Thingiverse) / Beschreibung.md / description.md
    for (const candidate of ['beschreibung.md', 'readme.md', 'readme.txt', 'description.md', 'info.txt']) {
      const real = lowerMap.get(candidate);
      if (real) {
        const full = path.join(folderPath, real);
        const stat = fs.statSync(full);
        if (stat.isFile() && stat.size > 0 && stat.size < 200_000) {
          const content = fs.readFileSync(full, 'utf8').trim();
          if (content) {
            result.description = content.slice(0, 4000);
            const mwUrl = content.match(/https?:\/\/(?:www\.)?makerworld\.com[^\s"'<>)]+/i);
            if (mwUrl) result.source_url = mwUrl[0];
          }
          break;
        }
      }
    }

    // License from LICENSE.txt / LICENSE
    for (const candidate of ['license.txt', 'license.md', 'license']) {
      const real = lowerMap.get(candidate);
      if (real) {
        const full = path.join(folderPath, real);
        const stat = fs.statSync(full);
        if (stat.isFile() && stat.size > 0 && stat.size < 50_000) {
          const content = fs.readFileSync(full, 'utf8');
          const firstLine = content.split('\n').find(l => l.trim().length > 0) || '';
          result.license = normalizeLicense(content.slice(0, 400)) || cleanSingleLine(firstLine, 120);
          break;
        }
      }
    }
  } catch {}

  return result;
}

/**
 * Fetches public model metadata & full description from MakerWorld's public design API
 * (no login/password required).
 */
export async function fetchMakerWorldDesign(urlOrId) {
  const modelId = extractMakerWorldModelId(urlOrId);
  if (!modelId) {
    throw new Error('Keine gültige MakerWorld-URL oder Modell-ID erkannt (z. B. https://makerworld.com/de/models/123456).');
  }

  const apiUrl = `https://makerworld.com/api/v1/design-service/design/${modelId}`;
  const response = await fetch(apiUrl, {
    headers: {
      'User-Agent': 'STLDepot/1.0 (+https://github.com/Schello805/STLDepot)',
      'Accept': 'application/json'
    },
    signal: AbortSignal.timeout(15000)
  });

  if (response.status === 404) {
    throw new Error(`MakerWorld-Modell #${modelId} wurde nicht gefunden.`);
  }
  if (!response.ok) {
    throw new Error(`MakerWorld-Abruf fehlgeschlagen (HTTP ${response.status}).`);
  }

  const data = await response.json();
  if (!data || (!data.title && !data.id)) {
    throw new Error('MakerWorld hat keine gültigen Modelldaten zurückgegeben.');
  }

  const title = cleanSingleLine(data.titleTranslated || data.title || `MakerWorld #${modelId}`, 200);
  const description = htmlToCleanText(data.summary || data.summaryTranslated || '', 4000);
  const author = cleanSingleLine(data.designCreator?.name || data.designCreator?.handle || '', 120) || 'MakerWorld';
  const license = normalizeLicense(data.license) || 'Standard Digital File License';
  const tags = Array.isArray(data.tags)
    ? data.tags.filter(t => typeof t === 'string' && t.trim()).map(t => t.trim()).slice(0, 15)
    : [];
  const coverUrl = data.coverUrl || data.designExtension?.design_pictures?.[0]?.url || '';
  const sourceUrl = `https://makerworld.com/en/models/${modelId}`;

  return {
    modelId,
    title,
    description,
    author,
    license,
    tags,
    coverUrl,
    sourceUrl
  };
}

/**
 * Extracts a Printables model ID from a URL (e.g. https://www.printables.com/model/3161-3d-benchy).
 */
export function extractPrintablesModelId(input) {
  if (!input || typeof input !== 'string') return null;
  const m = input.trim().match(/printables\.com\/(?:[a-z-]+\/)?model\/(\d{1,12})/i);
  return m ? m[1] : null;
}

/**
 * Extracts a Thingiverse thing ID from a URL (e.g. https://www.thingiverse.com/thing:1278865).
 */
export function extractThingiverseModelId(input) {
  if (!input || typeof input !== 'string') return null;
  const m = input.trim().match(/(?:thingiverse\.com\/thing:|thing:)(\d{1,12})/i);
  return m ? m[1] : null;
}

/**
 * Fetches public model metadata & full description from Printables' public GraphQL API
 * (no login/API key required).
 */
export async function fetchPrintablesDesign(urlOrId) {
  const modelId = extractPrintablesModelId(urlOrId) || (/^\d{1,12}$/.test(String(urlOrId || '').trim()) ? String(urlOrId).trim() : null);
  if (!modelId) {
    throw new Error('Keine gültige Printables-URL erkannt (z. B. https://www.printables.com/model/3161).');
  }

  const query = `query GetPrint($id: ID!) {
    print(id: $id) {
      id
      name
      summary
      description
      user { publicUsername }
      license { name }
      tags { name }
    }
  }`;

  const response = await fetch('https://api.printables.com/graphql/', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'User-Agent': 'STLDepot/1.0 (+https://github.com/Schello805/STLDepot)'
    },
    body: JSON.stringify({ query, variables: { id: modelId } }),
    signal: AbortSignal.timeout(15000)
  });

  if (!response.ok) {
    throw new Error(`Printables-Abruf fehlgeschlagen (HTTP ${response.status}).`);
  }

  const json = await response.json();
  const print = json?.data?.print;
  if (!print) {
    throw new Error(`Printables-Modell #${modelId} wurde nicht gefunden.`);
  }

  const title = cleanSingleLine(print.name || `Printables #${modelId}`, 200);
  const fullDesc = htmlToCleanText(print.description || '', 4000);
  const shortSummary = htmlToCleanText(print.summary || '', 1000);
  const description = fullDesc || shortSummary || '';
  const author = cleanSingleLine(print.user?.publicUsername || '', 120) || 'Printables';
  const license = normalizeLicense(print.license?.name) || 'CC BY-NC 4.0';
  const tags = Array.isArray(print.tags)
    ? print.tags.map(t => t?.name?.trim()).filter(Boolean).slice(0, 15)
    : [];
  const sourceUrl = `https://www.printables.com/model/${modelId}`;

  return {
    platform: 'Printables',
    modelId,
    title,
    description,
    author,
    license,
    tags,
    coverUrl: '',
    sourceUrl
  };
}

/**
 * Fetches model metadata & description from the official Thingiverse REST API.
 * Requires a free Thingiverse App Token (passed via settings or THINGIVERSE_TOKEN env var).
 */
export async function fetchThingiverseDesign(urlOrId, apiToken = '') {
  const modelId = extractThingiverseModelId(urlOrId) || (/^\d{1,12}$/.test(String(urlOrId || '').trim()) ? String(urlOrId).trim() : null);
  if (!modelId) {
    throw new Error('Keine gültige Thingiverse-URL erkannt (z. B. https://www.thingiverse.com/thing:1278865).');
  }

  const token = (apiToken || process.env.THINGIVERSE_TOKEN || '').trim();
  if (!token) {
    throw new Error('Thingiverse blockiert direkte Abfragen ohne offiziellen API-Token. Hinterlege im Setup einen kostenlosen Thingiverse App-Token (thingiverse.com/apps).');
  }

  const response = await fetch(`https://api.thingiverse.com/things/${modelId}`, {
    headers: {
      'Authorization': `Bearer ${token}`,
      'User-Agent': 'STLDepot/1.0 (+https://github.com/Schello805/STLDepot)',
      'Accept': 'application/json'
    },
    signal: AbortSignal.timeout(15000)
  });

  if (response.status === 401 || response.status === 403) {
    throw new Error('Thingiverse API-Token ungültig oder abgelehnt. Bitte Token im Setup prüfen.');
  }
  if (response.status === 404) {
    throw new Error(`Thingiverse-Modell #${modelId} wurde nicht gefunden.`);
  }
  if (!response.ok) {
    throw new Error(`Thingiverse-Abruf fehlgeschlagen (HTTP ${response.status}).`);
  }

  const data = await response.json();
  const title = cleanSingleLine(data.name || `Thingiverse #${modelId}`, 200);
  const description = htmlToCleanText(data.description || data.details || '', 4000);
  const author = cleanSingleLine(data.creator?.name || data.creator?.public_url || '', 120) || 'Thingiverse';
  const license = normalizeLicense(data.license) || 'CC BY-NC 4.0';
  const tags = Array.isArray(data.tags)
    ? data.tags.map(t => (typeof t === 'string' ? t : t?.name)?.trim()).filter(Boolean).slice(0, 15)
    : [];
  const coverUrl = data.thumbnail || '';
  const sourceUrl = data.public_url || `https://www.thingiverse.com/thing:${modelId}`;

  return {
    platform: 'Thingiverse',
    modelId,
    title,
    description,
    author,
    license,
    tags,
    coverUrl,
    sourceUrl
  };
}

/**
 * Unified metadata fetcher for Printables, MakerWorld, and Thingiverse URLs.
 */
export async function fetchExternalModelMetadata(urlOrId, { thingiverseToken = '' } = {}) {
  const input = (urlOrId || '').toString().trim();
  if (!input) {
    throw new Error('Bitte eine URL von Printables, MakerWorld oder Thingiverse angeben.');
  }
  if (extractPrintablesModelId(input)) {
    return await fetchPrintablesDesign(input);
  }
  if (extractThingiverseModelId(input)) {
    return await fetchThingiverseDesign(input, thingiverseToken);
  }
  if (extractMakerWorldModelId(input)) {
    const mw = await fetchMakerWorldDesign(input);
    return { platform: 'MakerWorld', ...mw };
  }
  throw new Error('URL nicht erkannt. Unterstützt werden Printables, MakerWorld und Thingiverse Links.');
}

/**
 * Resolves a MakerWorld numeric model ID from 3MF metadata (DesignModelId hash like "USfcfd361fb44129" + Title/Designer)
 * via MakerWorld's public search API. Matches 100% accurately via the hash embedded in hit.cover.
 */
export async function searchMakerWorldByMetadata({ designModelHash, title, author }) {
  const query = (title || '').trim();
  if (!query || (!designModelHash && !author)) return null;

  try {
    const searchUrl = `https://makerworld.com/api/v1/search-service/select/design2?keyword=${encodeURIComponent(query)}&limit=10`;
    const res = await fetch(searchUrl, {
      headers: {
        'User-Agent': 'STLDepot/1.0 (+https://github.com/Schello805/STLDepot)',
        'Accept': 'application/json'
      },
      signal: AbortSignal.timeout(12000)
    });
    if (!res.ok) return null;
    const data = await res.json();
    const hits = Array.isArray(data?.hits) ? data.hits : [];
    if (hits.length === 0) return null;

    // 1. Exact 100% match via DesignModelId hash inside cover URL
    if (designModelHash) {
      const needle = designModelHash.toLowerCase();
      const exact = hits.find(h => typeof h.cover === 'string' && h.cover.toLowerCase().includes(needle));
      if (exact?.id) return String(exact.id);
    }

    // 2. Fallback: exact designer match + title match
    if (author) {
      const normAuthor = author.toLowerCase().trim();
      const normTitle = query.toLowerCase().trim();
      const byAuthor = hits.find(h => {
        const creator = (h.designCreator?.name || '').toLowerCase().trim();
        const hitTitle = (h.title || '').toLowerCase().trim();
        return creator === normAuthor && (hitTitle === normTitle || hitTitle.includes(normTitle) || normTitle.includes(hitTitle));
      });
      if (byAuthor?.id) return String(byAuthor.id);
    }
  } catch {}

  return null;
}
