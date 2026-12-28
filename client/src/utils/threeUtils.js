import * as THREE from 'three';
import { GCodeLoader } from 'three/examples/jsm/loaders/GCodeLoader.js';
import JSZip from 'jszip';

/**
 * Parses STL data (both binary and ASCII formats) into THREE.BufferGeometry
 */
export function parseSTL(buffer) {
  const isBinary = (function () {
    const reader = new DataView(buffer);
    const face_size = (32 / 8 * 3) + ((32 / 8 * 3) * 3) + (16 / 8);
    const n_faces = reader.getUint32(80, true);
    const expect_size = 80 + (32 / 8) + (n_faces * face_size);

    if (expect_size === reader.byteLength) {
      return true;
    }

    // Check if starts with solid and contains no binary-like characters
    const textDecoder = new TextDecoder();
    const str = textDecoder.decode(new Uint8Array(buffer, 0, Math.min(buffer.byteLength, 128)));
    return !str.startsWith('solid');
  })();

  let geom;
  if (isBinary) {
    geom = parseBinarySTL(buffer);
  } else {
    const textDecoder = new TextDecoder();
    geom = parseASCIISTL(textDecoder.decode(buffer));
  }

  // Extract MakerWorld model ID from 80-byte STL header if present ("MW 1.0 <id>")
  try {
    const headerBytes = new Uint8Array(buffer, 0, Math.min(buffer.byteLength, 80));
    const headerStr = new TextDecoder('ascii').decode(headerBytes).split('\n')[0];
    const mwMatch = headerStr.match(/\bMW\s+\d+\.\d+\s+(\d{4,12})\b/i);
    if (mwMatch) {
      geom.userData.metadata = {
        makerworldModelId: mwMatch[1],
        source_url: `https://makerworld.com/en/models/${mwMatch[1]}`
      };
    }
  } catch {}

  return geom;
}

function parseBinarySTL(buffer) {
  const reader = new DataView(buffer);
  const faces = reader.getUint32(80, true);

  const dataOffset = 84;
  const faceLength = 12 * 4 + 2;

  const geometry = new THREE.BufferGeometry();
  const vertices = new Float32Array(faces * 3 * 3);
  const normals = new Float32Array(faces * 3 * 3);

  let offset = dataOffset;
  let vIndex = 0;

  for (let face = 0; face < faces; face++) {
    const normalX = reader.getFloat32(offset, true);
    const normalY = reader.getFloat32(offset + 4, true);
    const normalZ = reader.getFloat32(offset + 8, true);

    for (let i = 1; i <= 3; i++) {
      const vertexOffset = offset + i * 12;
      const vx = reader.getFloat32(vertexOffset, true);
      const vy = reader.getFloat32(vertexOffset + 4, true);
      const vz = reader.getFloat32(vertexOffset + 8, true);

      vertices[vIndex] = vx;
      vertices[vIndex + 1] = vy;
      vertices[vIndex + 2] = vz;

      normals[vIndex] = normalX;
      normals[vIndex + 1] = normalY;
      normals[vIndex + 2] = normalZ;

      vIndex += 3;
    }

    offset += faceLength;
  }

  geometry.setAttribute('position', new THREE.BufferAttribute(vertices, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geometry.computeVertexNormals();
  return geometry;
}

function parseASCIISTL(data) {
  const geometry = new THREE.BufferGeometry();
  const vertices = [];
  const normals = [];

  const normalPattern = /facet\s+normal\s+([-+]?\b(?:[0-9]*\.)?[0-9]+(?:[eE][-+]?[0-9]+)?\b)\s+([-+]?\b(?:[0-9]*\.)?[0-9]+(?:[eE][-+]?[0-9]+)?\b)\s+([-+]?\b(?:[0-9]*\.)?[0-9]+(?:[eE][-+]?[0-9]+)?\b)/g;
  const vertexPattern = /vertex\s+([-+]?\b(?:[0-9]*\.)?[0-9]+(?:[eE][-+]?[0-9]+)?\b)\s+([-+]?\b(?:[0-9]*\.)?[0-9]+(?:[eE][-+]?[0-9]+)?\b)\s+([-+]?\b(?:[0-9]*\.)?[0-9]+(?:[eE][-+]?[0-9]+)?\b)/g;

  let normal = [0, 0, 0];
  const lines = data.split('\n');

  for (let line of lines) {
    line = line.trim();
    if (line.startsWith('facet normal')) {
      const parts = line.split(/\s+/);
      normal = [parseFloat(parts[2]), parseFloat(parts[3]), parseFloat(parts[4])];
    } else if (line.startsWith('vertex')) {
      const parts = line.split(/\s+/);
      vertices.push(parseFloat(parts[1]), parseFloat(parts[2]), parseFloat(parts[3]));
      normals.push(normal[0], normal[1], normal[2]);
    }
  }

  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.computeVertexNormals();
  return geometry;
}

export function hexToRgb(hex) {
  const norm = normalizeHexColor(hex);
  if (!norm) return null;
  // Use THREE.Color so sRGB hex colors are properly converted to Three.js linear working space
  const c = new THREE.Color(norm);
  return [c.r, c.g, c.b];
}

function normalizeHexColor(hex) {
  if (!hex || typeof hex !== 'string') return null;
  let h = hex.trim().replace(/^#/, '');
  if (h.length === 8) h = h.slice(0, 6);
  if (h.length === 3) h = h.split('').map(c => c + c).join('');
  if (!/^[0-9a-fA-F]{6}$/.test(h)) return null;
  return '#' + h.toLowerCase();
}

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

export function decodeSlotFromPaintColor(str) {
  const slots = extractSlotsFromPaintColor(str);
  return slots.length > 0 ? slots[0] : null;
}

function get3MFMetadataValue(element, key) {
  return Array.from(element.getElementsByTagName('*'))
    .find(child => child.localName.toLowerCase() === 'metadata' && child.getAttribute('key') === key)
    ?.getAttribute('value') || '';
}

function parse3MFTransform(transform) {
  if (!transform) return new THREE.Matrix4();
  const values = transform.trim().split(/\s+/).map(Number);
  if (values.length !== 12 || values.some(value => !Number.isFinite(value))) return new THREE.Matrix4();

  return new THREE.Matrix4().set(
    values[0], values[3], values[6], values[9],
    values[1], values[4], values[7], values[10],
    values[2], values[5], values[8], values[11],
    0, 0, 0, 1
  );
}

function resolve3MFPath(path, currentPath) {
  const segments = path.startsWith('/') ? [] : currentPath.split('/').slice(0, -1);
  for (const segment of path.split('/')) {
    if (!segment || segment === '.') continue;
    if (segment === '..') segments.pop();
    else segments.push(segment);
  }
  return segments.join('/');
}

/**
 * Extract embedded slicer preview thumbnail (plate_1.png etc.) from 3MF package if available
 */
export async function extract3MFThumbnail(buffer) {
  try {
    const zip = await JSZip.loadAsync(buffer);
    const plateImg = zip.file(/Metadata\/(plate_1|top_1|plate_1_small)\.png$/i);
    if (plateImg && plateImg.length > 0) {
      const base64 = await plateImg[0].async('base64');
      return `data:image/png;base64,${base64}`;
    }
    const genericThumbs = zip.file(/thumbnail\.(png|jpg|jpeg)$/i);
    if (genericThumbs && genericThumbs.length > 0) {
      const ext = genericThumbs[0].name.toLowerCase().endsWith('.png') ? 'png' : 'jpeg';
      const base64 = await genericThumbs[0].async('base64');
      return `data:image/${ext};base64,${base64}`;
    }
  } catch (e) {
    console.warn('Could not extract embedded 3MF thumbnail:', e);
  }
  return null;
}

/**
 * Parses 3MF XML model package from buffer using JSZip with multi-object, Bambu/OrcaSlicer color & 3MF material support
 */
export async function parse3MF(buffer, previewIndex = 0) {
  const buildPlate = await prepare3MF(buffer);
  return buildPlate(previewIndex);
}

export async function prepare3MF(buffer, XmlParser = DOMParser) {
  const zip = await JSZip.loadAsync(buffer);

  // 1. Extract filament palette from Bambu / OrcaSlicer / PrusaSlicer config (lookup table only)
  let filamentColours = [];
  const projSettingsFile = zip.file(/Metadata\/project_settings\.config$/i)?.[0];
  if (projSettingsFile) {
    try {
      const text = await projSettingsFile.async('text');
      const m = text.match(/"filament_colour"\s*:\s*\[(.*?)\]/s);
      if (m) {
        filamentColours = JSON.parse('[' + m[1] + ']').map(c => normalizeHexColor(c) || c.trim());
      }
    } catch (e) {
      console.warn('Could not parse project_settings.config in 3MF:', e);
    }
  }
  if (filamentColours.length === 0) {
    const prusaCfg = zip.file(/Metadata\/Slic3r_PE\.config$/i)?.[0];
    if (prusaCfg) {
      try {
        const text = await prusaCfg.async('text');
        const m = text.match(/extruder_colour\s*=\s*([^\r\n]+)/i);
        if (m) {
          filamentColours = m[1].split(/[;,]/).map(c => normalizeHexColor(c) || c.trim()).filter(Boolean);
        }
      } catch {}
    }
  }

  // 1b. Check slice_info.config for exact used filaments (used_g / used_m > 0)
  let sliceInfoColors = null;
  let sliceInfoColorCount = null;
  const sliceInfoFiles = zip.file(/slice_info/i) || [];
  for (const sf of sliceInfoFiles) {
    try {
      const text = await sf.async('text');
      const filamentTags = [...text.matchAll(/<filament\b([^>]*)\/?>/gi)];
      if (filamentTags.length > 0) {
        const usedKeys = new Set();
        const usedHexes = [];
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
              continue;
            }
          }
          const normHex = normalizeHexColor(colorMatch?.[1]);
          const key = normHex || `slot:${idMatch?.[1] || usedKeys.size + 1}`;
          if (!usedKeys.has(key)) {
            usedKeys.add(key);
            if (normHex) usedHexes.push(normHex);
          }
        }
        if (hasUsageMetric && usedKeys.size > 0) {
          sliceInfoColors = usedHexes;
          sliceInfoColorCount = usedKeys.size;
          break;
        }
      }
    } catch {}
  }

  // 2. Extract object/part extruders from model_settings.config
  const objectExtruders = {};
  const partExtruders = {};
  let modelSettingsText = '';
  const modelSettingsFile = zip.file(/Metadata\/model_settings\.config$/i)?.[0];
  if (modelSettingsFile) {
    try {
      modelSettingsText = await modelSettingsFile.async('text');
      const text = modelSettingsText;
      const objMatches = text.matchAll(/<object\s+id=["']([^"']+)["'][^>]*>([\s\S]*?)<\/object>/gi);
      for (const match of objMatches) {
        const objId = match[1];
        const objBlock = match[2];
        const extMatch = objBlock.match(/<metadata\s+key=["']extruder["']\s+value=["'](\d+)["']/i);
        if (extMatch) objectExtruders[objId] = parseInt(extMatch[1], 10);

        const partMatches = objBlock.matchAll(/<part\s+id=["']([^"']+)["'][^>]*>([\s\S]*?)<\/part>/gi);
        for (const pMatch of partMatches) {
          const pId = pMatch[1];
          const pBlock = pMatch[2];
          const pExt = pBlock.match(/<metadata\s+key=["']extruder["']\s+value=["'](\d+)["']/i);
          if (pExt) partExtruders[pId] = parseInt(pExt[1], 10);
        }
      }
    } catch (e) {
      console.warn('Could not parse model_settings.config in 3MF:', e);
    }
  }

  // 3. Map component paths in 3dmodel.model to object & part extruders + extract embedded metadata
  const mainModel = zip.file('3D/3dmodel.model');
  const compExtruders = {};
  const embeddedMeta = {};
  if (mainModel) {
    try {
      const text = await mainModel.async('text');
      const head = text.slice(0, 262144);
      const metaRegex = /<metadata\s[^>]*?name=["']([^"']+)["'][^>]*?(?:\/>|>([\s\S]*?)<\/metadata>)/gi;
      let mm;
      while ((mm = metaRegex.exec(head)) !== null) {
        const key = mm[1].toLowerCase().trim();
        const rawVal = mm[2] !== undefined ? mm[2] : '';
        const decoded = rawVal
          .replace(/&amp;/gi, '&')
          .replace(/&lt;/gi, '<')
          .replace(/&gt;/gi, '>')
          .replace(/&quot;|&#34;/gi, '"')
          .replace(/&#39;|&apos;/gi, "'");
        const val = decoded.replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|li|h[1-6])>/gi, '\n').replace(/<[^>]+>/g, ' ').replace(/[ \t]+/g, ' ').trim();
        if (val && !embeddedMeta[key]) embeddedMeta[key] = val;
      }

      const objMatches = text.matchAll(/<object\s+id=["']([^"']+)["'][^>]*>([\s\S]*?)<\/object>/gi);
      for (const match of objMatches) {
        const rootObjId = match[1];
        const rootExtruder = objectExtruders[rootObjId];
        const compMatches = match[2].matchAll(/<component\b([^>]*)\/?>/gi);
        for (const c of compMatches) {
          const attrs = c[1] || '';
          const pathMatch = attrs.match(/(?:p:)?path=["']([^"']+)["']/i);
          const idMatch = attrs.match(/objectid=["']([^"']+)["']/i);
          if (idMatch) {
            const compObjId = idMatch[1];
            const resolvedExt = partExtruders[compObjId] || rootExtruder;
            if (resolvedExt) {
              const compPath = pathMatch ? pathMatch[1].replace(/^\//, '') : '3D/3dmodel.model';
              compExtruders[compPath + '#' + compObjId] = resolvedExt;
            }
          }
        }
      }
    } catch {}
  }

  // 4. Find all .model XML files in the 3MF package
  const modelFiles = zip.file(/.*\.model$/i);
  if (!modelFiles || modelFiles.length === 0) {
    throw new Error('Keine 3D-Modelldatei (.model) im 3MF Paket gefunden');
  }

  const modelDocuments = new Map();
  for (const modelFile of modelFiles) {
    const text = await modelFile.async('text');
    const xmlDoc = new XmlParser().parseFromString(text, 'text/xml');
    const objects = Array.from(xmlDoc.getElementsByTagNameNS('*', 'object'));
    modelDocuments.set(modelFile.name.replace(/^\//, ''), { xmlDoc, objects });
  }

  let previewOptions = [];
  if (modelSettingsText) {
    const settingsDoc = new XmlParser().parseFromString(modelSettingsText, 'text/xml');
    const plateNodes = Array.from(settingsDoc.getElementsByTagName('*'))
      .filter(element => element.localName.toLowerCase() === 'plate');
    const plates = plateNodes.map((plate, index) => {
      const instances = Array.from(plate.getElementsByTagName('*'))
        .filter(element => element.localName.toLowerCase() === 'model_instance');
      const objectIds = instances
        .map(instance => get3MFMetadataValue(instance, 'object_id'))
        .filter(Boolean);
      const id = get3MFMetadataValue(plate, 'plater_id') || String(index + 1);
      const name = get3MFMetadataValue(plate, 'plater_name') || `Platte ${id}`;
      return { id, name, objectIds };
    }).filter(plate => plate.objectIds.length > 0);

    if (plates.length > 1) {
      previewOptions = plates.map(plate => ({ ...plate, type: 'plate' }));
    } else if (plates[0]?.objectIds.length > 1) {
      previewOptions = plates[0].objectIds.map((objectId, index) => ({
        id: `${plates[0].id}-${objectId}`,
        name: `Objekt ${index + 1}`,
        objectIds: [objectId],
        type: 'object'
      }));
    }
  }

  const context = {
    modelFiles, modelDocuments, previewOptions, compExtruders, partExtruders,
    objectExtruders, filamentColours, sliceInfoColors, sliceInfoColorCount, embeddedMeta
  };
  return previewIndex => buildPlate(context, previewIndex);
}

async function buildPlate(context, previewIndex) {
  const {
    modelFiles, modelDocuments, previewOptions, compExtruders, partExtruders,
    objectExtruders, filamentColours, sliceInfoColors, sliceInfoColorCount, embeddedMeta
  } = context;
  let selectedTransforms = null;
  if (previewOptions.length > 1) {
    const mainModelPath = modelFiles.find(file => /(?:^|\/)3dmodel\.model$/i.test(file.name))?.name.replace(/^\//, '');
    const mainDocument = modelDocuments.get(mainModelPath)?.xmlDoc;
    const selectedOption = previewOptions[Math.min(Math.max(previewIndex, 0), previewOptions.length - 1)];
    const selectedIds = new Set(selectedOption.objectIds);
    const transformsByObject = new Map();

    const collectObject = (modelPath, objectId, transform, pathStack = new Set()) => {
      const key = `${modelPath}#${objectId}`;
      if (pathStack.has(key)) return;
      const model = modelDocuments.get(modelPath);
      if (!model) return;

      const object = model.objects.find(element => element.getAttribute('id') === objectId);
      if (!object) return;

      const nextPathStack = new Set(pathStack).add(key);
      const children = Array.from(object.getElementsByTagName('*'));
      if (children.some(element => element.localName.toLowerCase() === 'mesh')) {
        const transforms = transformsByObject.get(key) || [];
        transforms.push(transform);
        transformsByObject.set(key, transforms);
      }

      for (const component of children.filter(element => element.localName.toLowerCase() === 'component')) {
        const childId = component.getAttribute('objectid');
        const childPathAttr = component.getAttribute('p:path') || component.getAttribute('path') || '';
        if (!childId) continue;
        const childPath = childPathAttr
          ? resolve3MFPath(childPathAttr, modelPath)
          : modelPath;
        const childTransform = transform.clone().multiply(parse3MFTransform(component.getAttribute('transform')));
        collectObject(childPath, childId, childTransform, nextPathStack);
      }
    };

    if (mainDocument && mainModelPath) {
      const buildItems = Array.from(mainDocument.getElementsByTagName('*'))
        .filter(element => element.localName.toLowerCase() === 'item' && element.parentElement?.localName.toLowerCase() === 'build');
      for (const item of buildItems) {
        const objectId = item.getAttribute('objectid');
        if (selectedIds.has(objectId)) {
          collectObject(mainModelPath, objectId, parse3MFTransform(item.getAttribute('transform')));
        }
      }
    }

    if (transformsByObject.size > 0) selectedTransforms = transformsByObject;
  }

  const positions = [];
  const colors = [];
  let hasAnyColor = false;
  const usedColorKeys = new Set();
  const usedHexSet = new Set();

  const recordUsedColor = (hex, fallbackSlot = null) => {
    const norm = normalizeHexColor(hex);
    if (norm) {
      usedColorKeys.add(norm);
      usedHexSet.add(norm);
    } else if (fallbackSlot) {
      usedColorKeys.add(`slot:${fallbackSlot}`);
    }
  };

  for (const modelFile of modelFiles) {
    const relName = modelFile.name.replace(/^\//, '');
    const { xmlDoc, objects } = modelDocuments.get(relName);
    if (selectedTransforms && !objects.some(obj => selectedTransforms.has(relName + '#' + obj.getAttribute('id')))) continue;

    // Parse Standard 3MF Color Groups & Base Materials
    const colorGroups = {};
    const colorGroupEls = Array.from(xmlDoc.getElementsByTagName('*')).filter(el => 
      el.localName.toLowerCase() === 'colorgroup' || el.localName.toLowerCase() === 'basematerials'
    );
    for (const cg of colorGroupEls) {
      const id = cg.getAttribute('id');
      const list = [];
      const children = Array.from(cg.getElementsByTagName('*'));
      for (const ch of children) {
        const cHex = ch.getAttribute('color') || ch.getAttribute('displaycolor');
        if (cHex) list.push(cHex);
      }
      if (id && list.length > 0) colorGroups[id] = list;
    }

    const objectsToProcess = objects.length > 0 ? objects : [xmlDoc.documentElement];

    for (const objEl of objectsToProcess) {
      const objId = objEl.getAttribute('id') || '1';
      const objectTransforms = selectedTransforms
        ? selectedTransforms.get(`${relName}#${objId}`) || []
        : [null];
      if (objectTransforms.length === 0) continue;
      const objExtruder = compExtruders[relName + '#' + objId] || partExtruders[objId] || objectExtruders[objId] || 1;
      const objPid = objEl.getAttribute('pid');
      const objPindex = parseInt(objEl.getAttribute('pindex'), 10);
      const objGroupHex = (objPid && !isNaN(objPindex) && colorGroups[objPid]?.[objPindex]) ? colorGroups[objPid][objPindex] : null;
      const defaultHex = objGroupHex || filamentColours[objExtruder - 1] || (sliceInfoColors && sliceInfoColors[objExtruder - 1]) || null;

      const meshes = Array.from(objEl.getElementsByTagName('*')).filter(el => el.localName.toLowerCase() === 'mesh');
      for (const mesh of meshes) {
        const meshChildren = Array.from(mesh.getElementsByTagName('*'));
        const verticesEls = meshChildren.filter(el => el.localName.toLowerCase() === 'vertex');
        const trianglesEls = meshChildren.filter(el => el.localName.toLowerCase() === 'triangle');

        const rawVertices = verticesEls.map(v => ({
          x: parseFloat(v.getAttribute('x') || 0),
          y: parseFloat(v.getAttribute('y') || 0),
          z: parseFloat(v.getAttribute('z') || 0)
        }));

        for (const t of trianglesEls) {
          const v1 = rawVertices[parseInt(t.getAttribute('v1'), 10)];
          const v2 = rawVertices[parseInt(t.getAttribute('v2'), 10)];
          const v3 = rawVertices[parseInt(t.getAttribute('v3'), 10)];
          if (!v1 || !v2 || !v3) continue;

          // Resolve color & track actually used colors/slots
          let triHex = defaultHex;
          const paintColorAttr = t.getAttribute('paint_color') || t.getAttribute('mmu_segmentation');
          if (paintColorAttr) {
            const slots = extractSlotsFromPaintColor(paintColorAttr);
            for (const s of slots) {
              recordUsedColor(filamentColours[s - 1] || null, s);
            }
            if (slots.length > 0 && filamentColours[slots[0] - 1]) {
              triHex = filamentColours[slots[0] - 1];
            }
          } else {
            const pid = t.getAttribute('pid') || objPid;
            const p1 = parseInt(t.getAttribute('p1'), 10);
            if (pid && !isNaN(p1) && colorGroups[pid]?.[p1]) {
              triHex = colorGroups[pid][p1];
              recordUsedColor(triHex);
              const p2 = parseInt(t.getAttribute('p2'), 10);
              const p3 = parseInt(t.getAttribute('p3'), 10);
              if (!isNaN(p2) && colorGroups[pid]?.[p2]) recordUsedColor(colorGroups[pid][p2]);
              if (!isNaN(p3) && colorGroups[pid]?.[p3]) recordUsedColor(colorGroups[pid][p3]);
            } else if (triHex) {
              recordUsedColor(triHex, objExtruder);
            }
          }

          const rgb = hexToRgb(triHex);
          for (const transform of objectTransforms) {
            for (const vertex of [v1, v2, v3]) {
              if (transform) {
                const e = transform.elements;
                positions.push(
                  e[0] * vertex.x + e[4] * vertex.y + e[8] * vertex.z + e[12],
                  e[1] * vertex.x + e[5] * vertex.y + e[9] * vertex.z + e[13],
                  e[2] * vertex.x + e[6] * vertex.y + e[10] * vertex.z + e[14]
                );
              } else {
                positions.push(vertex.x, vertex.y, vertex.z);
              }
            }

            if (rgb) {
              hasAnyColor = true;
              colors.push(...rgb, ...rgb, ...rgb);
            } else {
              colors.push(0.7, 0.7, 0.7, 0.7, 0.7, 0.7, 0.7, 0.7, 0.7);
            }
          }
        }
      }
    }
  }

  // Regex fallback if DOM parser didn't find triangles
  if (positions.length === 0 && !selectedTransforms) {
    for (const modelFile of modelFiles) {
      const xml = await modelFile.async('text');
      const vertexRegex = /<(?:\w+:)?vertex\b[^>]*\bx=["']([^"']+)["'][^>]*\by=["']([^"']+)["'][^>]*\bz=["']([^"']+)["'][^>]*\/?>/gi;
      const triangleRegex = /<(?:\w+:)?triangle\b[^>]*\bv1=["']([^"']+)["'][^>]*\bv2=["']([^"']+)["'][^>]*\bv3=["']([^"']+)["']([^>]*)\/?>/gi;

      const rawVertices = [];
      let match;
      while ((match = vertexRegex.exec(xml)) !== null) {
        rawVertices.push({
          x: parseFloat(match[1]),
          y: parseFloat(match[2]),
          z: parseFloat(match[3])
        });
      }

      while ((match = triangleRegex.exec(xml)) !== null) {
        const v1 = rawVertices[parseInt(match[1], 10)];
        const v2 = rawVertices[parseInt(match[2], 10)];
        const v3 = rawVertices[parseInt(match[3], 10)];
        if (!v1 || !v2 || !v3) continue;

        positions.push(v1.x, v1.y, v1.z);
        positions.push(v2.x, v2.y, v2.z);
        positions.push(v3.x, v3.y, v3.z);

        const restAttr = match[4] || '';
        const paintMatch = restAttr.match(/(?:paint_color|mmu_segmentation)=["']([^"']+)["']/i);
        let rgb = null;
        if (paintMatch) {
          const slots = extractSlotsFromPaintColor(paintMatch[1]);
          for (const s of slots) {
            recordUsedColor(filamentColours[s - 1] || null, s);
          }
          if (slots.length > 0 && filamentColours[slots[0] - 1]) {
            rgb = hexToRgb(filamentColours[slots[0] - 1]);
          }
        }
        if (!rgb && filamentColours.length > 0) {
          rgb = hexToRgb(filamentColours[0]);
          recordUsedColor(filamentColours[0], 1);
        }

        if (rgb) {
          hasAnyColor = true;
          colors.push(...rgb, ...rgb, ...rgb);
        } else {
          colors.push(0.7, 0.7, 0.7, 0.7, 0.7, 0.7, 0.7, 0.7, 0.7);
        }
      }
    }
  }

  if (positions.length === 0) {
    throw new Error('Keine 3D-Polygon-Daten im 3MF Paket gefunden');
  }

  const finalUsedColors = (sliceInfoColors && sliceInfoColors.length > 0)
    ? sliceInfoColors
    : Array.from(usedHexSet);
  const colorCount = sliceInfoColorCount !== null
    ? Math.max(1, sliceInfoColorCount)
    : Math.max(1, usedColorKeys.size);
  const isMultiColor = colorCount > 1;

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  // Only attach vertex colors when actually multicolor, so single-color 3MFs can still be recolored freely in the viewer
  if (isMultiColor && hasAnyColor && colors.length === positions.length) {
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geometry.userData.hasVertexColors = true;
  } else {
    geometry.userData.hasVertexColors = false;
  }
  geometry.userData.colorCount = colorCount;
  geometry.userData.isMultiColor = isMultiColor;
  geometry.userData.usedColors = finalUsedColors;
  geometry.userData.primaryColor = finalUsedColors[0] || null;
  geometry.userData.filamentColors = finalUsedColors;
  const mwIdFromMeta = (embeddedMeta.designmodelid || embeddedMeta.modelid || '').match(/^\d{4,12}$/)?.[0]
    || (embeddedMeta.description || embeddedMeta.copyright || '').match(/makerworld\.com(?:\.cn)?\/(?:[a-z-]+\/)?models\/(\d{1,12})/i)?.[1]
    || null;
  geometry.userData.metadata = {
    title: embeddedMeta.title || null,
    author: embeddedMeta.designer || embeddedMeta.profileusername || null,
    description: embeddedMeta.description || null,
    license: embeddedMeta.license || embeddedMeta.licenseterms || null,
    makerworldModelId: mwIdFromMeta,
    source_url: mwIdFromMeta ? `https://makerworld.com/en/models/${mwIdFromMeta}` : null
  };
  geometry.userData.previewOptions = selectedTransforms ? previewOptions : [];
  geometry.userData.activePreviewIndex = selectedTransforms ? Math.min(Math.max(previewIndex, 0), previewOptions.length - 1) : 0;
  geometry.computeVertexNormals();
  return geometry;
}

/**
 * Calculate geometry dimensions, bounding box & volume in cm3
 */
export function analyzeGeometry(geometry) {
  geometry.computeBoundingBox();
  const box = geometry.boundingBox;
  
  const size = new THREE.Vector3();
  box.getSize(size);

  const center = new THREE.Vector3();
  box.getCenter(center);

  // Approximate volume in cm3 (from mm3)
  const pos = geometry.attributes.position;
  let volume = 0;
  if (pos) {
    const p1 = new THREE.Vector3(), p2 = new THREE.Vector3(), p3 = new THREE.Vector3();
    for (let i = 0; i < pos.count; i += 3) {
      p1.fromBufferAttribute(pos, i);
      p2.fromBufferAttribute(pos, i + 1);
      p3.fromBufferAttribute(pos, i + 2);
      volume += p1.dot(p2.cross(p3)) / 6.0;
    }
  }
  const volumeCm3 = Math.max(0, Math.abs(volume) / 1000); // 1 cm3 = 1000 mm3

  // Estimated filament weight in grams (PLA density ~1.24 g/cm3, with infill factor)
  const estimatedWeightGrams = (volumeCm3 * 1.24 * 0.35).toFixed(1);

  return {
    dimensions: {
      x: parseFloat(size.x.toFixed(2)),
      y: parseFloat(size.y.toFixed(2)),
      z: parseFloat(size.z.toFixed(2))
    },
    center,
    volumeCm3: parseFloat(volumeCm3.toFixed(2)),
    estimatedWeightGrams,
    triangles: pos ? pos.count / 3 : 0,
    vertices: pos ? pos.count : 0
  };
}

/**
 * Center geometry and place directly on the build bed (Z=0).
 */
export function centerAndAlignGeometry(geometry) {
  geometry.computeBoundingBox();
  const box = geometry.boundingBox;
  const center = new THREE.Vector3();
  box.getCenter(center);

  // STL and 3MF use Z as the vertical axis: center X/Y and place the base at Z=0.
  geometry.translate(-center.x, -center.y, -box.min.z);
  geometry.computeBoundingBox();
  return geometry;
}

export function previewBackground(geometry, color) {
  const colors = geometry.getAttribute('color');
  const sample = new THREE.Color(color);
  let dark = 0, count = 0;
  const step = Math.max(1, Math.ceil((colors?.count || 1) / 512));
  for (let i = 0; i < (colors?.count || 1); i += step) {
    if (colors?.count) sample.fromBufferAttribute(colors, i);
    if (0.2126 * sample.r + 0.7152 * sample.g + 0.0722 * sample.b < 0.12) dark++;
    count++;
  }
  return new THREE.Color(dark / count >= 0.5 ? 0xcbd5e1 : 0x1e293b);
}

export function fitPreview(camera, box, center, view = 'auto') {
  const { x, y, z } = box.getSize(new THREE.Vector3());
  if (view === 'auto') {
    if (z < Math.min(x, y) * 0.2) view = 'top';
    else if (y < Math.min(x, z) * 0.2) view = 'front';
    else if (x < Math.min(y, z) * 0.2) view = 'side';
  }
  box.getCenter(center);
  const radius = Math.max(box.getBoundingSphere(new THREE.Sphere()).radius, 0.1);
  const halfAngle = THREE.MathUtils.degToRad(camera.fov / 2);
  const distance = radius / Math.sin(Math.atan(Math.tan(halfAngle) * Math.min(camera.aspect, 1) * 0.74));
  camera.far = Math.max(2000, distance + radius * 2);
  camera.updateProjectionMatrix();
  camera.up.set(0, 0, 1);
  if (view === 'top') camera.position.set(0, -0.0001, 1);
  else if (view === 'front') camera.position.set(0, -1, 0);
  else if (view === 'side') camera.position.set(1, 0, 0);
  else camera.position.set(0.9, 0.8, 1.1);
  camera.position.setLength(distance).add(center);
  camera.lookAt(center);
}

// Shared off-screen WebGL context & render queue to prevent "Too many active WebGL contexts"
let sharedSnapshotRenderer = null;
let sharedSnapshotCanvas = null;
let snapshotQueue = Promise.resolve();

function getSharedSnapshotRenderer(width, height) {
  if (!sharedSnapshotCanvas) {
    sharedSnapshotCanvas = document.createElement('canvas');
  }
  if (!sharedSnapshotRenderer) {
    sharedSnapshotRenderer = new THREE.WebGLRenderer({
      canvas: sharedSnapshotCanvas,
      antialias: true,
      alpha: true,
      preserveDrawingBuffer: true,
      powerPreference: 'low-power'
    });
    sharedSnapshotRenderer.setPixelRatio(1);

    // Gracefully handle context loss and restore
    sharedSnapshotCanvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      console.warn('Snapshot WebGL context lost, will restore automatically...');
    }, false);

    sharedSnapshotCanvas.addEventListener('webglcontextrestored', () => {
      console.info('Snapshot WebGL context restored successfully');
    }, false);
  }

  if (sharedSnapshotCanvas.width !== width || sharedSnapshotCanvas.height !== height) {
    sharedSnapshotCanvas.width = width;
    sharedSnapshotCanvas.height = height;
    sharedSnapshotRenderer.setSize(width, height, false);
  }

  return { renderer: sharedSnapshotRenderer, canvas: sharedSnapshotCanvas };
}

/**
 * Generate a snapshot thumbnail PNG as Data URL from a geometry
 * Uses a single shared off-screen WebGL context with a mutex queue
 * to strictly prevent the "Too many active WebGL contexts" browser limit.
 */
export function generateThumbnailSnapshot(geometry, color = '#38bdf8', width = 400, height = 300) {
  if (!geometry) return Promise.resolve(null);

  const task = snapshotQueue.then(() => {
    return new Promise((resolve) => {
      try {
        const { renderer, canvas } = getSharedSnapshotRenderer(width, height);

        const scene = new THREE.Scene();
        scene.background = previewBackground(geometry, geometry.userData?.primaryColor || color);
        const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 1000);

        const geomClone = geometry.clone();
        centerAndAlignGeometry(geomClone);
        geomClone.computeBoundingBox();
        const box = geomClone.boundingBox;
        const size = new THREE.Vector3();
        box.getSize(size);
        const maxDim = Math.max(size.x, size.y, size.z) || 20;

        // Create model mesh (supports 3MF multi-color vertex colors & single-color 3MF primaryColor)
        const hasColors = geomClone.hasAttribute('color');
        const effectiveColor = (!hasColors && geometry.userData?.primaryColor) ? geometry.userData.primaryColor : color;
        const material = new THREE.MeshStandardMaterial({
          color: hasColors ? 0xffffff : new THREE.Color(effectiveColor),
          vertexColors: hasColors,
          metalness: 0.15,
          roughness: 0.45
        });
        const mesh = new THREE.Mesh(geomClone, material);
        scene.add(mesh);

        // Lights (neutral fill light to preserve accurate 3MF filament colors)
        const ambientLight = new THREE.AmbientLight(0xffffff, 0.95);
        scene.add(ambientLight);

        const dirLight1 = new THREE.DirectionalLight(0xffffff, 1.35);
        dirLight1.position.set(maxDim * 2, maxDim * 3, maxDim * 2.5);
        scene.add(dirLight1);

        const dirLight2 = new THREE.DirectionalLight(0xe2e8f0, 0.65);
        dirLight2.position.set(-maxDim * 2, maxDim * 1.5, -maxDim * 2);
        scene.add(dirLight2);

        fitPreview(camera, box, new THREE.Vector3());

        renderer.clear();
        renderer.render(scene, camera);
        const dataUrl = canvas.toDataURL('image/png');

        // Cleanup only scene items, leaving shared renderer & canvas alive
        scene.remove(mesh);
        scene.remove(ambientLight);
        scene.remove(dirLight1);
        scene.remove(dirLight2);
        geomClone.dispose();
        material.dispose();

        resolve(dataUrl);
      } catch (e) {
        console.error('Failed to generate thumbnail:', e);
        resolve(null);
      }
    });
  });

  snapshotQueue = task.catch(() => null);
  return task;
}


export const parseGCode = async (buffer) => {
  return new Promise((resolve, reject) => {
    try {
      const text = new TextDecoder().decode(buffer);
      const loader = new GCodeLoader();
      const object = loader.parse(text);
      
      // GCodeLoader returns a Group containing Line segments.
      // We need to calculate the bounding box.
      const box = new THREE.Box3().setFromObject(object);
      const size = new THREE.Vector3();
      box.getSize(size);
      
      resolve({
        object,
        dimensions: size,
        isGCode: true
      });
    } catch (err) {
      reject(new Error('Fehler beim Parsen des G-Codes: ' + err.message));
    }
  });
};

export const parseBgcode = async (buffer) => {
  try {
    const zip = new JSZip();
    const contents = await zip.loadAsync(buffer);
    
    // Find the .gcode file inside the .bgcode zip
    const gcodeFile = Object.values(contents.files).find(f => f.name.endsWith('.gcode'));
    if (!gcodeFile) throw new Error('Kein G-Code im .bgcode Archiv gefunden.');
    
    const gcodeBuffer = await gcodeFile.async('arraybuffer');
    return await parseGCode(gcodeBuffer);
  } catch (err) {
    throw new Error('Fehler beim Entpacken der .bgcode Datei: ' + err.message);
  }
};
