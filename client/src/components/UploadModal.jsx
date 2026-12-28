import React, { useState, useRef, useEffect } from 'react';
import * as THREE from 'three';
import { 
  X, 
  UploadCloud, 
  FileBox, 
  Trash2, 
  Sparkles, 
  Plus, 
  Check, 
  Layers, 
  Clock, 
  Ruler, 
  Palette, 
  AlertCircle,
  ChevronDown,
  ChevronUp,
  Files,
  FolderArchive,
  RotateCw,
  Box,
  RefreshCw,
  Maximize2, Minimize2, ChevronLeft, ChevronRight,
  Globe,
  Link2,
  ExternalLink
} from 'lucide-react';
import { 
  fitPreview, previewBackground, parseSTL,
  centerAndAlignGeometry, 
  analyzeGeometry, 
  generateThumbnailSnapshot 
} from '../utils/threeUtils';
import { importTitle, readImportRules, RULE_KEY } from '../utils/formatUtils';
import { appendUploadFiles, readDroppedFiles } from '../utils/dropFiles';
import { createPlateCache } from '../utils/plateCache';
import confetti from 'canvas-confetti';
import FilamentColorPicker from './FilamentColorPicker';

export default function UploadModal({ onClose, onUploadSuccess, initialFiles = [], previewOnly = false }) {
  const [files, setFiles] = useState(initialFiles);
  const [uploadMode, setUploadMode] = useState(initialFiles.length > 1 ? 'batch' : 'single'); // 'single', 'batch', 'assembly'

  useEffect(() => {
    const bodyOverflow = document.body.style.overflow;
    const documentOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';

    return () => {
      document.body.style.overflow = bodyOverflow;
      document.documentElement.style.overflow = documentOverflow;
    };
  }, []);
  
  // Basic metadata
  const [rules, setRules] = useState(readImportRules);
  const [customTitle, setTitle] = useState(null);
  const title = customTitle ?? (files.length ? importTitle(files[0].name, rules) : '');
  const [selected, select] = useState(null);
  const [previewSelection, setPreviewSelection] = useState(null);
  const [expanded, expand] = useState(false);
  const rotateRef = useRef(false);
  const [storageError, setStorageError] = useState(false);

  function updateRules(next) {
    setRules(next);
    try {
      localStorage.setItem(RULE_KEY, JSON.stringify(next));
      setStorageError(false);
    } catch { setStorageError(true); }
  }

  useEffect(() => {
    if (!expanded) return;
    const escape = event => {
      if (event.key === 'Escape') expand(false);
    };
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, [expanded]);
  const [category, setCategory] = useState('Deko & Haushalt');
  const [author, setAuthor] = useState('');
  
  // Collapsed advanced print parameters (closed by default!)
  const [showAdvanced, setShowAdvanced] = useState(false);
  
  // Advanced print parameters
  const [description, setDescription] = useState('');
  const [filamentType, setFilamentType] = useState('PLA');
  const [filamentColor, setFilamentColor] = useState('#38bdf8');
  const [isMultiColor, setIsMultiColor] = useState(false);
  const [detectedColorCount, setDetectedColorCount] = useState(1);
  const [detectedColors, setDetectedColors] = useState([]);
  const [is3MFAnalyzed, setIs3MFAnalyzed] = useState(false);
  const [infill, setInfill] = useState(15);
  const [printTime, setPrintTime] = useState('');
  const [nozzleSize, setNozzleSize] = useState(0.4);
  const [supports, setSupports] = useState(false);
  const [sourceUrl, setSourceUrl] = useState('');
  const [fetchingMw, setFetchingMw] = useState(false);
  const [mwFeedback, setMwFeedback] = useState(null);
  const [notes, setNotes] = useState('');
  const [tagInput, setTagInput] = useState('');
  const [tags, setTags] = useState([]);

  // Interactive 3D Canvas States
  const canvasContainerRef = useRef(null);
  const sceneRef = useRef(null);
  const rendererRef = useRef(null);
  const cameraRef = useRef(null);
  const meshRef = useRef(null);
  const animFrameRef = useRef(null);
  const targetLookAtRef = useRef(new THREE.Vector3(0, 10, 0));
  const isDraggingRef = useRef(false);
  const isPanningRef = useRef(false);
  const prevMouseRef = useRef({ x: 0, y: 0 });

  const [isParsing3D, setIsParsing3D] = useState(false);
  const [previewStats, setPreviewStats] = useState(null);
  const [currentGeometry, setCurrentGeometry] = useState(null);
  const [autoRotate, setAutoRotate] = useState(false);
  const [showGrid, setShowGrid] = useState(false);
  const gridRef = useRef(null);

  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [error, setError] = useState(null);
  const fileInputRef = useRef(null);

  const [activeSourceTab, setActiveSourceTab] = useState('file'); // 'file' or 'web'
  const [webUrl, setWebUrl] = useState('');
  const [webStatus, setWebStatus] = useState('');

  const handleWebImport = async (e) => {
    e.preventDefault();
    if (!webUrl.trim() || !webUrl.startsWith('http')) {
      setError('Bitte gib eine gültige URL ein (z.B. von MakerWorld, Printables, Thingiverse oder direkte .stl/.3mf URL).');
      return;
    }

    setUploading(true);
    setError(null);
    setWebStatus('Analysiere Web-Quelle und lade 3D-Dateien herunter...');

    try {
      const res = await fetch('/api/web-import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: webUrl.trim(),
          category,
          filament_type: filamentType,
          filament_color: filamentColor
        })
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Web-Import fehlgeschlagen');
      }

      confetti({ particleCount: 70, spread: 80, origin: { y: 0.7 } });
      onUploadSuccess();
      onClose();
    } catch (err) {
      setError(err.message || 'Verbindungsfehler beim Web-Import');
    } finally {
      setUploading(false);
      setWebStatus('');
    }
  };

  const categories = [
    'Deko & Haushalt',
    'Werkstatt & Tools',
    '3D-Druck Zubehör',
    'Gadgets & Elektronik',
    'Tabletop & Gaming',
    'Prototypen',
    'Kalibrierung & Test',
    'Sonstiges'
  ];

  const filamentOptions = ['PLA', 'PETG', 'ABS', 'ASA', 'TPU / Flex', 'PCTG', 'Nylon / PA', 'PC', 'Resin'];
  const models = files.filter(file => /\.(stl|3mf)$/i.test(file.name));
  const index = Math.max(0, models.indexOf(selected));
  const previewFile = models[index];
  const shown = previewFile || files[0];
  const hasPreview = Boolean(previewFile);
  const selection = previewSelection?.file === previewFile ? previewSelection : null;
  const options = selection?.options ?? [];
  const previewIndex = selection?.index ?? 0;
  const isPlate = options[0]?.type === 'plate';
  const choosePreview = next => setPreviewSelection({
    file: previewFile, options, index: (next + options.length) % options.length
  });
  useEffect(() => { rotateRef.current = autoRotate; }, [autoRotate]);

  // Initialize Three.js interactive canvas in modal
  useEffect(() => {
    if (!canvasContainerRef.current || !hasPreview) return;

    const container = canvasContainerRef.current;
    const width = container.clientWidth || 500;
    const height = container.clientHeight || 260;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x1e293b);
    sceneRef.current = scene;

    const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 4000);
    camera.up.set(0, 0, 1);
    camera.position.set(90, -90, 80);
    camera.lookAt(targetLookAtRef.current);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    // Lights
    const ambientLight = new THREE.AmbientLight(0xffffff, 0.8);
    scene.add(ambientLight);

    const dirLight1 = new THREE.DirectionalLight(0xffffff, 1.3);
    dirLight1.position.set(150, 200, 150);
    scene.add(dirLight1);

    const dirLight2 = new THREE.DirectionalLight(0x38bdf8, 0.5);
    dirLight2.position.set(-150, 100, -150);
    scene.add(dirLight2);

    // Bed Grid (hidden by default)
    const grid = new THREE.GridHelper(220, 22, 0x06b6d4, 0x334155);
    grid.rotation.x = Math.PI / 2;
    grid.position.z = 0;
    grid.visible = false;
    scene.add(grid);
    gridRef.current = grid;

    const animate = () => {
      animFrameRef.current = requestAnimationFrame(animate);
      if (rotateRef.current && meshRef.current) {
        meshRef.current.rotation.z += 0.012;
      }
      renderer.render(scene, camera);
    };
    animate();

    const handleResize = () => {
      if (!container || !renderer || !camera) return;
      const w = container.clientWidth;
      const h = container.clientHeight;
      if (!w || !h) return;
      const scale = Math.min(1, camera.aspect) / Math.min(1, w / h);
      const target = targetLookAtRef.current;
      camera.position.sub(target).multiplyScalar(scale).add(target);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    const observer = new ResizeObserver(handleResize);
    observer.observe(container);
    container.addEventListener('wheel', handleWheel, { passive: false });

    return () => {
      observer.disconnect();
      container.removeEventListener('wheel', handleWheel);
      grid.dispose();
      rendererRef.current = null;
      sceneRef.current = null;
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
      if (renderer) {
        renderer.dispose();
        try {
          renderer.forceContextLoss();
          const gl = renderer.getContext();
          gl?.getExtension('WEBGL_lose_context')?.loseContext();
        } catch (e) {}
      }
    };
  }, [hasPreview, activeSourceTab]);

  const plateCache = useRef(null);
  useEffect(() => {
    if (!previewFile?.name.toLowerCase().endsWith('.3mf') || activeSourceTab !== 'file') return;
    const cache = createPlateCache(() => previewFile.arrayBuffer());
    plateCache.current = cache;
    return () => {
      cache.dispose();
      plateCache.current = null;
    };
  }, [previewFile, activeSourceTab]);

  useEffect(() => {
    if (!previewFile || !sceneRef.current) return;
    const controller = new AbortController();
    setCurrentGeometry(null);
    setPreviewStats(null);
    load3DFileIntoCanvas(previewFile, previewIndex, controller.signal);
    return () => {
      controller.abort();
      const mesh = meshRef.current;
      if (mesh) {
        mesh.removeFromParent();
        mesh.geometry.dispose();
        mesh.material.dispose();
        meshRef.current = null;
      }
    };
  }, [previewFile, previewIndex, activeSourceTab, uploadMode]);

  // Load geometry into Three.js canvas
  const load3DFileIntoCanvas = async (file, optionIndex, signal) => {
    setIsParsing3D(true);
    setError(null);
    try {
      let geom;
      let resolvedPreviewColor = filamentColor;
      if (file.name.toLowerCase().endsWith('.3mf')) {
        geom = await plateCache.current.get(optionIndex);
        if (signal.aborted) { geom.dispose(); return; }
        setPreviewSelection({
          file,
          options: geom.userData.previewOptions ?? [],
          index: geom.userData.activePreviewIndex ?? 0
        });
        const count = geom.userData?.colorCount || 1;
        const usedCols = geom.userData?.usedColors || [];
        const isMulti = Boolean(geom.userData?.isMultiColor);
        setDetectedColorCount(count);
        setDetectedColors(usedCols);
        setIs3MFAnalyzed(true);
        // Browsing plates should not overwrite manually edited import settings.
        const initialize = uploadMode !== 'batch' && !selection;
        if (initialize) setIsMultiColor(isMulti);
        if (!isMulti && geom.userData?.primaryColor) {
          resolvedPreviewColor = geom.userData.primaryColor;
          if (initialize) setFilamentColor(geom.userData.primaryColor);
        }
      } else {
        const buffer = await file.arrayBuffer();
        if (signal.aborted) return;
        geom = parseSTL(buffer);
        setPreviewSelection(null);
        setDetectedColorCount(1);
        setDetectedColors([]);
        setIs3MFAnalyzed(false);
        if (uploadMode !== 'batch') setIsMultiColor(false);
      }

      centerAndAlignGeometry(geom);
      const stats = analyzeGeometry(geom);
      setPreviewStats(stats);
      setCurrentGeometry(geom);

      // Auto-fill embedded origin metadata (author, description, MakerWorld URL) from 3MF / STL
      const meta = geom.userData?.metadata;
      if (meta && !selection) {
        if (meta.author) setAuthor(prev => prev || meta.author);
        if (meta.description) setDescription(prev => prev || meta.description);
        if (meta.source_url) setSourceUrl(prev => prev || meta.source_url);
      }

      if (sceneRef.current) {
        sceneRef.current.background = previewBackground(geom, resolvedPreviewColor);

        const hasColors = geom.hasAttribute('color') && Boolean(geom.userData?.hasVertexColors);
        const material = new THREE.MeshStandardMaterial({
          color: hasColors ? 0xffffff : new THREE.Color(resolvedPreviewColor),
          vertexColors: hasColors,
          metalness: 0.2,
          roughness: 0.45
        });
        const mesh = new THREE.Mesh(geom, material);
        sceneRef.current.add(mesh);
        meshRef.current = mesh;

        setCameraView('auto');
      }
    } catch (err) {
      if (signal.aborted) return;
      console.error('Error loading 3D preview:', err);
      setError(`3D-Vorschau Fehler: ${err.message || 'Datei konnte nicht gelesen werden'}`);
    } finally {
      if (!signal.aborted) setIsParsing3D(false);
    }
  };

  const handleFileChange = (newFiles) => {
    const validFiles = Array.from(newFiles);
    if (validFiles.length === 0) return;

    setFiles(prev => [...prev, ...validFiles]);

    if (validFiles.length > 1 || files.length + validFiles.length > 1) {
      setUploadMode('batch');
    }
  };

  // Update mesh color in real-time
  const handleColorChange = (newColor) => {
    setFilamentColor(newColor);
    if (meshRef.current) {
      const mesh = meshRef.current;
      if (!mesh.material.vertexColors) mesh.material.color.set(newColor);
      sceneRef.current.background = previewBackground(mesh.geometry, newColor);
    }
  };

  const removeFile = (index) => {
    const remaining = files.filter((_, i) => i !== index);
    setFiles(remaining);
    if (!remaining.length) setTitle(null);
    setIsParsing3D(false);
    if (remaining.length === 0) {
      setPreviewStats(null);
      setCurrentGeometry(null);
      setUploadMode('single');
    } else if (remaining.length === 1) {
      setUploadMode('single');
    }
  };

  // Update Grid visibility
  useEffect(() => {
    if (gridRef.current) {
      gridRef.current.visible = showGrid;
    }
  }, [showGrid, hasPreview, activeSourceTab]);

  // Custom Mouse/Touch Orbit Controls
  const handleMouseDown = (e) => {
    if (e.button === 0) isDraggingRef.current = true;
    if (e.button === 2 || e.shiftKey) isPanningRef.current = true;
    prevMouseRef.current = { x: e.clientX, y: e.clientY };
  };

  const handleMouseMove = (e) => {
    if (!isDraggingRef.current && !isPanningRef.current) return;
    if (!cameraRef.current) return;

    const deltaX = e.clientX - prevMouseRef.current.x;
    const deltaY = e.clientY - prevMouseRef.current.y;

    if (isPanningRef.current) {
      const factor = 0.2;
      const right = new THREE.Vector3(1, 0, 0).applyQuaternion(cameraRef.current.quaternion);
      const up = new THREE.Vector3(0, 1, 0).applyQuaternion(cameraRef.current.quaternion);
      cameraRef.current.position.addScaledVector(right, -deltaX * factor);
      cameraRef.current.position.addScaledVector(up, deltaY * factor);
      targetLookAtRef.current.addScaledVector(right, -deltaX * factor);
      targetLookAtRef.current.addScaledVector(up, deltaY * factor);
      cameraRef.current.lookAt(targetLookAtRef.current);
    } else if (isDraggingRef.current) {
      const rotSpeed = 0.008;
      const offset = cameraRef.current.position.clone().sub(targetLookAtRef.current);
      let radius = offset.length();
      let theta = Math.atan2(offset.y, offset.x);
      let phi = Math.acos(Math.max(-1, Math.min(1, offset.z / radius)));

      theta -= deltaX * rotSpeed;
      phi -= deltaY * rotSpeed;
      phi = Math.max(0.05, Math.min(Math.PI - 0.05, phi));

      offset.x = radius * Math.sin(phi) * Math.cos(theta);
      offset.y = radius * Math.sin(phi) * Math.sin(theta);
      offset.z = radius * Math.cos(phi);

      cameraRef.current.position.copy(targetLookAtRef.current).add(offset);
      cameraRef.current.lookAt(targetLookAtRef.current);
    }

    prevMouseRef.current = { x: e.clientX, y: e.clientY };
  };

  const handleMouseUp = () => {
    isDraggingRef.current = false;
    isPanningRef.current = false;
  };

  const handleWheel = (e) => {
    if (!cameraRef.current) return;
    e.preventDefault();
    const zoomFactor = e.deltaY > 0 ? 1.08 : 0.92;
    const offset = cameraRef.current.position.clone().sub(targetLookAtRef.current);
    offset.multiplyScalar(zoomFactor);
    cameraRef.current.position.copy(targetLookAtRef.current).add(offset);
  };

  // Touch handlers for mobile
  const uploadTouchDistRef = useRef(0);
  const handleTouchStart = (e) => {
    if (e.touches.length === 1) {
      isDraggingRef.current = true;
      prevMouseRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
    } else if (e.touches.length === 2) {
      isDraggingRef.current = false;
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      uploadTouchDistRef.current = Math.hypot(dx, dy);
    }
  };

  const handleTouchMove = (e) => {
    if (e.touches.length === 1 && isDraggingRef.current && cameraRef.current) {
      const deltaX = e.touches[0].clientX - prevMouseRef.current.x;
      const deltaY = e.touches[0].clientY - prevMouseRef.current.y;
      const rotSpeed = 0.01;
      const offset = cameraRef.current.position.clone().sub(targetLookAtRef.current);
      let radius = offset.length();
      let theta = Math.atan2(offset.y, offset.x);
      let phi = Math.acos(Math.max(-1, Math.min(1, offset.z / radius)));

      theta -= deltaX * rotSpeed;
      phi -= deltaY * rotSpeed;
      phi = Math.max(0.05, Math.min(Math.PI - 0.05, phi));

      offset.x = radius * Math.sin(phi) * Math.cos(theta);
      offset.y = radius * Math.sin(phi) * Math.sin(theta);
      offset.z = radius * Math.cos(phi);

      cameraRef.current.position.copy(targetLookAtRef.current).add(offset);
      cameraRef.current.lookAt(targetLookAtRef.current);
      prevMouseRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
    } else if (e.touches.length === 2 && cameraRef.current) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      const dist = Math.hypot(dx, dy);
      if (uploadTouchDistRef.current > 0) {
        const factor = uploadTouchDistRef.current / dist;
        const zoomDelta = factor > 1 ? 1.03 : 0.97;
        const offset = cameraRef.current.position.clone().sub(targetLookAtRef.current);
        offset.multiplyScalar(zoomDelta);
        cameraRef.current.position.copy(targetLookAtRef.current).add(offset);
      }
      uploadTouchDistRef.current = dist;
    }
  };

  const handleTouchEnd = () => {
    isDraggingRef.current = false;
    uploadTouchDistRef.current = 0;
  };

  const setCameraView = (view) => {
    if (!cameraRef.current || !meshRef.current) return;
    const bbox = new THREE.Box3().setFromObject(meshRef.current);
    fitPreview(cameraRef.current, bbox, targetLookAtRef.current, view);
  };

  const handleAddTag = () => {
    if (tagInput.trim() && !tags.includes(tagInput.trim())) {
      setTags([...tags, tagInput.trim()]);
      setTagInput('');
    }
  };

  const handleKeyDownTag = (e) => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      handleAddTag();
    }
  };

  const removeTag = (tagToRemove) => {
    setTags(tags.filter(t => t !== tagToRemove));
  };

  const handleFetchMakerWorld = async () => {
    const input = sourceUrl.trim();
    if (!input) {
      setMwFeedback({ type: 'error', text: 'Bitte Printables-, MakerWorld- oder Thingiverse-Link eingeben.' });
      return;
    }
    setFetchingMw(true);
    setMwFeedback(null);
    try {
      const res = await fetch('/api/models/web-import/fetch-metadata', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: input })
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || 'Metadaten-Abruf fehlgeschlagen');
      }
      const d = json.data;
      if (d.description) setDescription(d.description);
      if (d.author) setAuthor(d.author);
      if (d.sourceUrl) setSourceUrl(d.sourceUrl);
      if (Array.isArray(d.tags) && d.tags.length > 0) {
        setTags(prev => Array.from(new Set([...prev, ...d.tags])));
      }
      setMwFeedback({
        type: 'success',
        text: `Beschreibung & Infos von ${d.platform || 'Quelle'} übernommen (${d.author}${d.tags?.length ? `, +${d.tags.length} Tags` : ''}).`
      });
    } catch (err) {
      setMwFeedback({ type: 'error', text: err.message });
    } finally {
      setFetchingMw(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (files.length === 0) {
      setError('Bitte wähle mindestens eine 3D-Datei (.stl, .3mf) aus.');
      return;
    }

    setUploading(true);
    setError(null);
    setUploadProgress(10);

    try {
      // Capture high-res snapshot from current 3D perspective
      let thumbnailDataUrl = '';
      if (uploadMode !== 'batch' && rendererRef.current && meshRef.current) {
        thumbnailDataUrl = rendererRef.current.domElement.toDataURL('image/png');
      } else if (uploadMode !== 'batch' && currentGeometry && meshRef.current) {
        thumbnailDataUrl = await generateThumbnailSnapshot(currentGeometry, filamentColor, 600, 450);
      }

      // BULK MODE: Upload files as individual models in chunks
      if (uploadMode === 'batch') {
        const CHUNK_SIZE = 25;
        const totalFiles = files.length;
        let processed = 0;

        for (let i = 0; i < totalFiles; i += CHUNK_SIZE) {
          const chunk = files.slice(i, i + CHUNK_SIZE);
          const formData = new FormData();
          formData.append('category', category);
          formData.append('author', author.trim() || 'Michael Schellenberger');
          formData.append('filament_type', filamentType);
          formData.append('filament_color', filamentColor);
          formData.append('is_multicolor', isMultiColor ? 1 : 0);
          formData.append('tags', JSON.stringify(tags));

          formData.append('titles', JSON.stringify(chunk.map(file => importTitle(file.name, rules))));
          appendUploadFiles(formData, chunk);

          const res = await fetch('/api/models/batch', {
            method: 'POST',
            body: formData
          });

          if (!res.ok) {
            const data = await res.json();
            throw new Error(data.error || 'Fehler beim Massen-Upload');
          }

          processed += chunk.length;
          setUploadProgress(Math.round((processed / totalFiles) * 100));
        }

        confetti({ particleCount: 80, spread: 90, origin: { y: 0.6 } });
        onUploadSuccess();
        onClose();
        return;
      }

      // SINGLE or MULTI-PART ASSEMBLY PROJECT MODE
      if (!title.trim()) {
        setError('Bitte gib einen Titel für das Modell ein.');
        setUploading(false);
        return;
      }

      const formData = new FormData();
      formData.append('title', title.trim());
      formData.append('description', description.trim());
      formData.append('category', category);
      formData.append('author', author.trim() || 'Michael Schellenberger');
      formData.append('filament_type', filamentType);
      formData.append('filament_color', filamentColor);
      formData.append('is_multicolor', isMultiColor ? 1 : 0);
      formData.append('color_count', isMultiColor ? Math.max(2, detectedColorCount) : 1);
      formData.append('infill_percentage', infill);
      formData.append('print_time_minutes', parseInt(printTime, 10) || 0);
      formData.append('nozzle_size', nozzleSize);
      formData.append('supports_needed', supports ? 1 : 0);
      formData.append('source_url', sourceUrl.trim());
      formData.append('notes', notes.trim());
      formData.append('tags', JSON.stringify(tags));

      if (thumbnailDataUrl) {
        formData.append('thumbnail_base64', thumbnailDataUrl);
      }

      appendUploadFiles(formData, files);

      setUploadProgress(60);
      const res = await fetch('/api/models', {
        method: 'POST',
        body: formData
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Upload fehlgeschlagen');
      }

      setUploadProgress(100);
      confetti({ particleCount: 70, spread: 80, origin: { y: 0.7 } });
      onUploadSuccess();
      onClose();
    } catch (err) {
      setError(err.message || 'Verbindungsfehler zum Server');
    } finally {
      setUploading(false);
    }
  };

  const viewport = hasPreview && (
    <div className={expanded ? 'fixed inset-0 z-[100] bg-slate-950 flex flex-col p-2 gap-2' : 'space-y-2'}>
      {models.length > 1 && (
        <div className="flex items-center gap-2 text-xs">
          <button type="button" aria-label="Vorheriges Modell" className="p-2 rounded-lg bg-slate-800" onClick={() => select(models[(index + models.length - 1) % models.length])}><ChevronLeft size={16} /></button>
          <select aria-label="Modell auswählen" className="min-w-0 flex-1 p-2 bg-slate-950 rounded-lg border border-slate-700" value={index} onChange={e => select(models[Number(e.target.value)])}>
            {models.map((file, i) => <option key={i} value={i}>{i + 1} / {models.length} · {file.name}</option>)}
          </select>
          <button type="button" aria-label="Nächstes Modell" className="p-2 rounded-lg bg-slate-800" onClick={() => select(models[(index + 1) % models.length])}><ChevronRight size={16} /></button>
        </div>
      )}
      {options.length > 1 && (
        <div className="flex items-center gap-2 text-xs">
          <button type="button" aria-label={isPlate ? 'Vorherige Platte' : 'Vorheriges Objekt'}
            className="rounded-lg bg-slate-800 p-2 hover:text-cyan-300" onClick={() => choosePreview(previewIndex - 1)}>
            <ChevronLeft size={16} />
          </button>
          <select aria-label={isPlate ? 'Druckplatte auswählen' : 'Objekt auswählen'}
            className="min-w-0 flex-1 rounded-lg border border-cyan-800 bg-slate-950 p-2 text-cyan-200"
            value={previewIndex} onChange={event => choosePreview(Number(event.target.value))}>
            {options.map((option, i) => (
              <option key={i} value={i}>{isPlate ? 'Platte' : 'Objekt'} {i + 1} von {options.length}
                {option.name && option.name !== (isPlate ? 'Platte ' : 'Objekt ') + (i + 1) ? ' · ' + option.name : ''}
              </option>
            ))}
          </select>
          <button type="button" aria-label={isPlate ? 'Nächste Platte' : 'Nächstes Objekt'}
            className="rounded-lg bg-slate-800 p-2 hover:text-cyan-300" onClick={() => choosePreview(previewIndex + 1)}>
            <ChevronRight size={16} />
          </button>
        </div>
      )}
    <div className={`relative ${expanded ? 'flex-1 min-h-0' : 'h-[clamp(16rem,44dvh,30rem)]'} rounded-2xl bg-slate-950 border border-cyan-500/30 overflow-hidden shadow-2xl flex flex-col group select-none touch-none`}>

      {/* 3D WebGL Canvas */}
      <div
        ref={canvasContainerRef}
        onDoubleClick={() => expand(!expanded)}
        className="w-full h-full min-h-0 cursor-grab active:cursor-grabbing flex-1"
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}

        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onContextMenu={(e) => e.preventDefault()}
      />

      <button type="button" aria-label={expanded ? 'Vollbild verlassen' : 'Vollbild'} title={expanded ? 'Vollbild verlassen (Esc)' : 'Vollbild (Doppelklick)'} onClick={() => expand(!expanded)}
        className="absolute right-2.5 top-2.5 z-20 rounded-xl border border-slate-600 bg-slate-900/90 p-2 text-cyan-300">
        {expanded ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
      </button>
      {/* Parsing / Loading Overlay */}
      {isParsing3D && (
        <div className="absolute inset-0 bg-slate-950/90 backdrop-blur-sm flex flex-col items-center justify-center text-cyan-300 z-20 space-y-3">
          <div className="w-10 h-10 border-3 border-cyan-500/20 border-t-cyan-400 rounded-full animate-spin" />
          <div className="text-center">
            <p className="text-xs font-semibold">3D-Geometrie wird geladen...</p>
            <p className="text-[10px] text-slate-500 mt-0.5">Parse STL/3MF Geometrie & erstelle Vorschau</p>
          </div>
        </div>
      )}

      {/* Top Floating Controls */}
      {!isParsing3D && (
        <div className="absolute top-2.5 left-2.5 right-12 flex flex-wrap gap-1 items-center justify-between pointer-events-none z-10">
          <div className="flex items-center gap-1.5 p-1 rounded-xl bg-slate-900/80 backdrop-blur-md border border-slate-700/60 pointer-events-auto shadow-md">
            <button
              type="button"
              onClick={() => setCameraView('iso')}
              className="px-2 py-0.5 text-[11px] font-medium rounded text-slate-300 hover:text-white hover:bg-slate-800 transition"
            >
              ISO
            </button>
            <button
              type="button"
              onClick={() => setCameraView('top')}
              className="px-2 py-0.5 text-[11px] font-medium rounded text-slate-300 hover:text-white hover:bg-slate-800 transition"
            >
              Drauf
            </button>
            <button
              type="button"
              onClick={() => setCameraView('front')}
              className="px-2 py-0.5 text-[11px] font-medium rounded text-slate-300 hover:text-white hover:bg-slate-800 transition"
            >
              Vorne
            </button>
          </div>

          <div className="flex items-center gap-1.5 pointer-events-auto">
            <button
              type="button"
              onClick={() => setShowGrid(!showGrid)}
              className={`p-1.5 rounded-xl bg-slate-900/80 backdrop-blur-md border border-slate-700/60 transition ${showGrid ? 'text-cyan-400 bg-cyan-950/60 border-cyan-500/60' : 'text-slate-400 hover:text-white'}`}
              title="Druckbett Gitter ein-/ausblenden"
            >
              <Layers className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setAutoRotate(!autoRotate)}
              className={`p-1.5 rounded-xl bg-slate-900/80 backdrop-blur-md border border-slate-700/60 transition ${autoRotate ? 'text-cyan-400 bg-cyan-950/60 border-cyan-500/60' : 'text-slate-400 hover:text-white'}`}
              title="Auto-Drehung"
            >
              <RotateCw className={`w-3.5 h-3.5 ${autoRotate ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>
      )}

      {/* Bottom Dimension Stats Overlay */}
      {previewStats && !isParsing3D && (
        <div className="absolute bottom-2.5 left-2.5 px-3 py-1.5 rounded-xl bg-slate-950/80 backdrop-blur-md border border-slate-800 text-[11px] font-mono text-cyan-300 pointer-events-none flex items-center gap-2 shadow-md">
          <Box className="w-3.5 h-3.5 text-cyan-400" />
          <span>{previewStats.dimensions.x} × {previewStats.dimensions.y} × {previewStats.dimensions.z} mm</span>
          <span className="text-slate-500">|</span>
          <span className="text-slate-300">{previewStats.volumeCm3} cm³</span>
        </div>
      )}

      <div className="hidden 2xl:block absolute bottom-2.5 right-2.5 px-2.5 py-1 rounded-xl bg-slate-900/80 backdrop-blur-md border border-slate-700 text-[10px] text-slate-400 pointer-events-none">
        🖱️ Maus: Drehen / Zoomen
      </div>

    </div>
    </div>
  );

  if (previewOnly) return (
    <div className="fixed inset-0 z-[60] bg-slate-950/90 flex items-center justify-center p-4">
      <div className="w-full max-w-4xl bg-slate-900 rounded-2xl p-4 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="truncate">{shown && importTitle(shown.name, rules)}</h2>
          <button type="button" className="text-sm text-cyan-300 shrink-0" onClick={onClose}>Zurück zum Ordner</button>
        </div>
        {error && <p role="alert">{error}</p>}
        {viewport || <p>Keine STL- oder 3MF-Datei für die Vorschau.</p>}
      </div>
    </div>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-slate-950/85 backdrop-blur-md animate-in fade-in duration-200">
      <div 
        className="relative w-full max-w-6xl max-h-[calc(100dvh-1rem)] bg-slate-900 border border-slate-800 rounded-3xl shadow-2xl overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800 bg-slate-950/50">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-2xl bg-cyan-500/10 text-cyan-400 border border-cyan-500/20">
              <UploadCloud className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-100">3D-Modelle hinzufügen</h2>
              <p className="text-xs text-slate-400">STL & 3MF Dateien hochladen oder direkt aus dem Web importieren</p>
            </div>
          </div>
          <button 
            onClick={onClose}
            className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Source Switcher Tabs */}
        <div className="flex border-b border-slate-800 bg-slate-950/40 px-4 pt-2 gap-1">
          <button
            type="button"
            onClick={() => { setActiveSourceTab('file'); setError(null); }}
            className={`flex items-center gap-2 pb-2 px-2 text-xs font-bold border-b-2 transition ${
              activeSourceTab === 'file'
                ? 'border-cyan-400 text-cyan-400'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <UploadCloud className="w-4 h-4" />
            <span>Lokale Dateien hochladen</span>
          </button>
          <button
            type="button"
            onClick={() => { setActiveSourceTab('web'); setError(null); }}
            className={`flex items-center gap-2 pb-2 px-2 text-xs font-bold border-b-2 transition ${
              activeSourceTab === 'web'
                ? 'border-cyan-400 text-cyan-400'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Globe className="w-4 h-4" />
            <span>Aus dem Web importieren</span>
            <span className="px-1.5 py-0.5 rounded-full bg-cyan-500/20 text-cyan-300 text-[10px] font-semibold">MakerWorld / 3MF</span>
          </button>
        </div>

        {/* TAB 2: WEB IMPORTER */}
        {activeSourceTab === 'web' ? (
          <form onSubmit={handleWebImport} className="flex-1 overflow-y-auto p-4 space-y-4">
            {error && (
              <div className="p-3.5 rounded-xl bg-red-950/80 border border-red-800 text-red-200 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <div className="p-4 rounded-2xl bg-gradient-to-br from-cyan-950/40 via-slate-950 to-slate-900 border border-cyan-500/20 space-y-2">
              <div className="flex items-center gap-2.5 text-cyan-400 font-bold text-sm">
                <Globe className="w-4 h-4" />
                <span>Direkt von Plattformen oder per 3D-Link importieren</span>
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">
                Füge einen Link zu einer Modellseite auf <span className="text-slate-200 font-semibold">MakerWorld</span>, <span className="text-slate-200 font-semibold">Printables</span>, <span className="text-slate-200 font-semibold">Thingiverse</span> oder eine direkte <span className="text-slate-200 font-semibold">.stl / .3mf</span> URL ein. STLDepot lädt Titel, Beschreibung, Bild und 3D-Geometrie automatisch in deinen lokalen Vault herunter.
              </p>
            </div>

            {/* URL Input */}
            <div>
              <label className="block text-xs font-semibold text-slate-300 uppercase tracking-wider mb-2 flex items-center justify-between">
                <span>Modell-URL oder Direkter Dateilink</span>
                <span className="text-[10px] text-cyan-400 font-normal">HTTP / HTTPS</span>
              </label>
              <div className="relative">
                <input
                  type="url"
                  value={webUrl}
                  onChange={(e) => setWebUrl(e.target.value)}
                  placeholder="https://makerworld.com/de/models/... oder https://example.com/model.stl"
                  className="w-full pl-10 pr-4 py-2.5 bg-slate-950/80 border border-slate-700 focus:border-cyan-500 rounded-2xl text-xs text-slate-100 placeholder-slate-600 focus:outline-none transition shadow-inner font-mono"
                  required
                />
                <Link2 className="w-4 h-4 text-slate-500 absolute left-3.5 top-3.5" />
              </div>
            </div>

            {/* Quick Platform Presets */}
            <div>
              <span className="text-[11px] font-semibold text-slate-400 block mb-2">Unterstützte Plattformen:</span>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                <div className="p-2.5 rounded-xl bg-slate-950/60 border border-slate-800 flex items-center gap-2 text-slate-300">
                  <span className="w-2 h-2 rounded-full bg-emerald-400" />
                  <span className="font-medium">MakerWorld</span>
                </div>
                <div className="p-2.5 rounded-xl bg-slate-950/60 border border-slate-800 flex items-center gap-2 text-slate-300">
                  <span className="w-2 h-2 rounded-full bg-orange-400" />
                  <span className="font-medium">Printables</span>
                </div>
                <div className="p-2.5 rounded-xl bg-slate-950/60 border border-slate-800 flex items-center gap-2 text-slate-300">
                  <span className="w-2 h-2 rounded-full bg-blue-400" />
                  <span className="font-medium">Thingiverse</span>
                </div>
                <div className="p-2.5 rounded-xl bg-slate-950/60 border border-slate-800 flex items-center gap-2 text-slate-300">
                  <span className="w-2 h-2 rounded-full bg-cyan-400" />
                  <span className="font-medium">Direkte STL/3MF</span>
                </div>
              </div>
            </div>

            {/* Basic Options */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div>
                <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-1.5">
                  Standard-Kategorie
                </label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-950/80 border border-slate-800 rounded-xl text-xs text-slate-200 focus:outline-none focus:border-cyan-500"
                >
                  {categories.map((cat) => (
                    <option key={cat} value={cat}>{cat}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-1.5">
                  Standard-Material
                </label>
                <div className="flex items-center gap-2">
                  <select
                    value={filamentType}
                    onChange={(e) => setFilamentType(e.target.value)}
                    className="flex-1 px-3.5 py-2.5 bg-slate-950/80 border border-slate-800 rounded-xl text-xs text-slate-200 focus:outline-none focus:border-cyan-500"
                  >
                    {filamentOptions.map((fil) => (
                      <option key={fil} value={fil}>{fil}</option>
                    ))}
                  </select>
                  <FilamentColorPicker
                    compact
                    value={filamentColor}
                    onChange={setFilamentColor}
                  />
                </div>
              </div>
            </div>

            {/* Upload Progress Bar */}
            {uploading && (
              <div className="p-4 rounded-2xl bg-cyan-950/60 border border-cyan-800/80 space-y-2">
                <div className="flex items-center justify-between text-xs font-semibold text-cyan-200">
                  <span className="flex items-center gap-2">
                    <div className="w-3.5 h-3.5 border-2 border-cyan-400 border-t-transparent rounded-full animate-spin" />
                    <span>{webStatus || 'Lade Web-Inhalte herunter...'}</span>
                  </span>
                </div>
                <div className="w-full h-2 bg-slate-950 rounded-full overflow-hidden border border-cyan-900">
                  <div className="h-full bg-gradient-to-r from-cyan-400 via-teal-400 to-emerald-400 animate-pulse w-full" />
                </div>
              </div>
            )}

            {/* Footer */}
            <div className="pt-4 border-t border-slate-800 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={onClose}
                className="px-5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-sm font-semibold transition"
              >
                Abbrechen
              </button>
              <button
                type="submit"
                disabled={uploading || !webUrl.trim()}
                className="flex items-center gap-2 px-6 py-2.5 rounded-xl bg-gradient-to-r from-cyan-600 to-teal-600 hover:from-cyan-500 hover:to-teal-500 text-white text-sm font-bold shadow-lg shadow-cyan-500/25 transition disabled:opacity-50"
              >
                {uploading ? (
                  <>
                    <div className="w-4 h-4 border-2 border-white/20 border-t-white rounded-full animate-spin" />
                    <span>Importiere...</span>
                  </>
                ) : (
                  <>
                    <Globe className="w-4 h-4" />
                    <span>Aus Web importieren</span>
                  </>
                )}
              </button>
            </div>
          </form>
        ) : (
        /* TAB 1: LOCAL FILE UPLOADER */
        <form onSubmit={handleSubmit} className="min-h-0 flex-1 overflow-y-auto p-3 grid grid-cols-1 sm:grid-cols-2 content-start gap-x-3 gap-y-3">
          
          {error && (
            <div className="sm:col-span-2 p-3.5 rounded-xl bg-red-950/80 border border-red-800 text-red-200 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* HIDDEN FILE INPUT */}
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept=".stl,.3mf,.zip,.png,.jpg,.jpeg,.webp"
            className="hidden"
            onChange={(e) => handleFileChange(e.target.files)}
          />

          {/* 1. DROPZONE (ONLY SHOWN WHEN NO FILES SELECTED) */}
          {files.length === 0 ? (
            <div
              onClick={() => fileInputRef.current?.click()}
              onDragOver={(e) => e.preventDefault()}
              onDrop={async (e) => {
                e.preventDefault();
                e.stopPropagation();
                try {
                  await handleFileChange(await readDroppedFiles(e.dataTransfer));
                } catch (dropError) {
                  setError(`Ordner konnte nicht gelesen werden: ${dropError.message}`);
                }
              }}
              className="sm:col-start-1 sm:row-start-1 border-2 border-dashed border-cyan-500/40 hover:border-cyan-400 rounded-2xl p-5 sm:p-6 flex flex-col items-center justify-center cursor-pointer bg-slate-950/60 hover:bg-slate-950/80 transition-all text-center group shadow-inner"
            >
              <div className="w-11 h-11 rounded-2xl bg-cyan-500/10 text-cyan-400 flex items-center justify-center mb-2 group-hover:scale-110 transition-transform">
                <UploadCloud className="w-6 h-6" />
              </div>
              <p className="text-sm font-bold text-slate-100 group-hover:text-cyan-300 transition-colors">
                Klicke hier oder ziehe Dateien oder ganze Ordner hinein
              </p>
              <p className="text-xs text-slate-400 mt-1 max-w-md">
                Ordner inklusive Unterordnern werden eingelesen. Mehrere Dateien können einzeln oder als Baugruppe importiert werden.
              </p>
            </div>
          ) : (
            /* 2. REPLACED BY INTERACTIVE 3D PREVIEW & FILE BAR ONCE FILES ARE SELECTED */
            <div className="sm:col-start-1 sm:row-start-1 space-y-2">
              
              {/* Selected File Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 px-3.5 bg-slate-950/80 rounded-2xl border border-slate-800 text-xs">
                <div className="flex items-center gap-2 truncate">
                  <FileBox className="w-4 h-4 text-cyan-400 shrink-0" />
                  <span className="text-slate-100 font-semibold truncate">{shown.name}</span>
                  <span className="text-slate-500 font-mono text-[10px]">({(shown.size / 1024).toFixed(0)} KB)</span>
                  {files.length > 1 && (
                    <span className="px-2 py-0.5 rounded-full bg-cyan-500/20 text-cyan-300 text-[10px] font-bold">
                      +{files.length - 1} weitere
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white transition text-xs"
                  >
                    <Plus className="w-3.5 h-3.5 text-cyan-400" />
                    <span>Andere Datei</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => removeFile(files.indexOf(shown))}
                    className="p-1 rounded-lg bg-slate-800 hover:bg-red-950 text-slate-400 hover:text-red-400 transition"
                    title="Datei entfernen"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {viewport}
            </div>
          )}

          {/* Mode Switcher when multiple files are selected */}
          {files.length > 1 && (
            <div className="sm:col-start-1 sm:row-start-2 p-2.5 bg-slate-950/80 border border-slate-800 rounded-2xl space-y-1.5">
              <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                Import-Modus für {files.length} Dateien:
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setUploadMode('batch')}
                  className={`flex items-center gap-2.5 p-2.5 rounded-xl border text-xs font-medium transition cursor-pointer ${
                    uploadMode === 'batch'
                      ? 'bg-cyan-950/60 border-cyan-500/60 text-cyan-200 shadow-md shadow-cyan-950/30'
                      : 'bg-slate-900/60 border-slate-800 text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
                  }`}
                >
                  <Files className="w-4 h-4 text-cyan-400 shrink-0" />
                  <div className="text-left">
                    <div className="font-bold">Massen-Import</div>
                    <div className="text-[10px] text-slate-400">{files.length} separate Modelle</div>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setUploadMode('assembly')}
                  className={`flex items-center gap-2.5 p-2.5 rounded-xl border text-xs font-medium transition cursor-pointer ${
                    uploadMode === 'assembly'
                      ? 'bg-cyan-950/60 border-cyan-500/60 text-cyan-200 shadow-md shadow-cyan-950/30'
                      : 'bg-slate-900/60 border-slate-800 text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
                  }`}
                >
                  <FolderArchive className="w-4 h-4 text-cyan-400 shrink-0" />
                  <div className="text-left">
                    <div className="font-bold">Baugruppe</div>
                    <div className="text-[10px] text-slate-400">1 Modell mit {files.length} Teilen</div>
                  </div>
                </button>
              </div>
            </div>
          )}

          {/* Simple Form Fields */}
          <div className="sm:col-start-2 sm:row-start-1 grid grid-cols-1 sm:grid-cols-2 gap-3 content-start">
            
            {/* Title only needed for single or assembly mode */}
            {uploadMode !== 'batch' && (
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-300 uppercase tracking-wider mb-1.5">
                  Titel des Modells *
                </label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="z. B. Mini Stormtrooper"
                  className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:border-cyan-500"
                />
              </div>
            )}

            {shown && (
              <details className="sm:col-span-2 rounded-xl border border-slate-700 bg-slate-950/60 p-3 text-xs">
                <summary className="cursor-pointer text-cyan-300 font-semibold">
                  Namensregeln ({rules.filter(r => r.find).length})
                  <span className="block mt-1 text-slate-200 break-words">{uploadMode === 'batch' ? importTitle(shown.name, rules) : title}</span>
                </summary>
                <p className="mt-2 text-slate-400">Gilt für neue Titel in diesem Browser, von oben nach unten. Groß- und Kleinschreibung beachten. Zum Löschen das Ersatzfeld leer lassen.</p>
                {rules.map((rule, i) => (
                  <div className="flex items-center gap-2 mt-2" key={i}>
                    {['find', 'replace'].map(field => (
                      <input key={field} className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-900 p-2"
                        aria-label={field === 'find' ? 'Suchen' : 'Ersetzen durch'} placeholder={field === 'find' ? 'Suchen' : 'Ersetzen durch'}
                        value={rule[field]} onChange={e => updateRules(rules.map((r,j) => i === j ? {...r, [field]: e.target.value} : r))}
                        onKeyDown={e => { if (e.key === 'Enter') e.preventDefault(); }} />
                    ))}
                    <button type="button" aria-label="Regel entfernen" className="p-1 text-red-300" onClick={() => updateRules(rules.filter((_, j) => i !== j))}><Trash2 size={15}/></button>
                  </div>
                ))}
                <button type="button" className="mt-3 text-cyan-300" onClick={() => updateRules([...rules, {find: '', replace: ''}])}>+ Regel hinzufügen</button>
                {customTitle !== null && uploadMode !== 'batch' && <button type="button" className="ml-3 text-cyan-300" onClick={() => setTitle(null)}>Automatischen Titel verwenden</button>}
                {storageError && <p role="alert">Regeln konnten nicht im Browser gespeichert werden.</p>}
              </details>
            )}

            {/* Category */}
            <div>
              <label className="block text-xs font-semibold text-slate-300 uppercase tracking-wider mb-1.5">
                Kategorie
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-sm text-slate-200 focus:outline-none focus:border-cyan-500"
              >
                {categories.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>

            {/* Filament Color (Live re-render on change) */}
            <FilamentColorPicker
              label="Vorschau-Farbe (Filament)"
              value={filamentColor}
              onChange={handleColorChange}
            />

            {/* Multicolor Purge Waste Toggle */}
            <div className="sm:col-span-2 p-2.5 rounded-xl bg-slate-950/70 border border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Palette className="w-4 h-4 text-amber-400 shrink-0" />
                <div>
                  <span className="text-xs font-semibold text-slate-200 flex items-center flex-wrap gap-1.5">
                    Mehrfarbdruck (3MF / Farbwechsel-Zuschlag)
                    {is3MFAnalyzed && detectedColorCount > 1 && (
                      <span className="inline-flex items-center gap-1 text-[10px] bg-amber-500/20 text-amber-300 border border-amber-500/30 px-1.5 py-0.5 rounded font-mono font-medium">
                        {detectedColorCount} Farben erkannt
                        {detectedColors.length > 0 && (
                          <span className="inline-flex items-center gap-0.5 ml-0.5">
                            {detectedColors.slice(0, 6).map((hex, i) => (
                              <span
                                key={i}
                                className="w-2.5 h-2.5 rounded-full border border-white/50"
                                style={{ backgroundColor: hex }}
                                title={hex}
                              />
                            ))}
                          </span>
                        )}
                      </span>
                    )}
                    {is3MFAnalyzed && detectedColorCount <= 1 && (
                      <span className="inline-flex items-center gap-1 text-[10px] bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 px-1.5 py-0.5 rounded font-mono font-medium">
                        1 Farbe erkannt (Einfarbig)
                        {detectedColors[0] && (
                          <span
                            className="w-2.5 h-2.5 rounded-full border border-white/50"
                            style={{ backgroundColor: detectedColors[0] }}
                            title={detectedColors[0]}
                          />
                        )}
                      </span>
                    )}
                    {isMultiColor && (
                      <span className="text-[10px] bg-amber-500/20 text-amber-300 border border-amber-500/30 px-1.5 py-0.5 rounded font-mono font-medium">
                        +10% aktiv
                      </span>
                    )}
                  </span>
                  <span className="text-[11px] text-slate-400">
                    Schlägt ca. 10% Purge (Purge Tower / Filamentwechsel) auf das Modellgewicht und den Druckpreis auf.
                  </span>
                </div>
              </div>
              <label className="relative inline-flex items-center cursor-pointer">
                <input
                  type="checkbox"
                  checked={isMultiColor}
                  onChange={(e) => setIsMultiColor(e.target.checked)}
                  className="sr-only peer"
                />
                <div className="w-10 h-5 bg-slate-800 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-amber-500"></div>
              </label>
            </div>

            {/* Printables / MakerWorld / Thingiverse Source URL with 1-Click Metadata Fetch */}
            <div className="sm:col-span-2 space-y-1.5">
              <label className="block text-xs font-semibold text-slate-300 uppercase tracking-wider">
                Quelle: Printables / MakerWorld / Thingiverse Link (optional)
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={sourceUrl}
                  onChange={(e) => setSourceUrl(e.target.value)}
                  placeholder="https://printables.com/model/... oder makerworld / thingiverse"
                  className="flex-1 px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-slate-100 focus:outline-none focus:border-cyan-500 min-w-0"
                />
                <button
                  type="button"
                  onClick={handleFetchMakerWorld}
                  disabled={fetchingMw || !sourceUrl.trim()}
                  title="Beschreibung, Urheber & Tags direkt von Printables, MakerWorld oder Thingiverse abrufen"
                  className="shrink-0 flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-emerald-300 text-xs font-semibold transition disabled:opacity-40"
                >
                  {fetchingMw ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Globe className="w-3.5 h-3.5" />}
                  <span>Infos laden</span>
                </button>
              </div>
              {mwFeedback && (
                <p className={`text-[11px] px-2.5 py-1.5 rounded-lg border ${
                  mwFeedback.type === 'success'
                    ? 'bg-emerald-950/60 border-emerald-500/40 text-emerald-200'
                    : 'bg-rose-950/60 border-rose-500/40 text-rose-200'
                }`}>
                  {mwFeedback.text}
                </p>
              )}
            </div>

          </div>

          {/* Collapsible Advanced Print Parameters Accordion (COLLAPSED BY DEFAULT) */}
          <div className="sm:col-span-2 rounded-2xl border border-slate-800 bg-slate-950/40 overflow-hidden">
            <button
              type="button"
              onClick={() => setShowAdvanced(!showAdvanced)}
              className="w-full px-4 py-2 flex items-center justify-between text-xs font-semibold text-slate-300 hover:text-white hover:bg-slate-900/60 transition"
            >
              <span className="flex items-center gap-2">
                <Palette className="w-4 h-4 text-cyan-400" />
                <span>Erweiterte Druckinfos & Notizen (optional)</span>
              </span>
              {showAdvanced ? <ChevronUp className="w-4 h-4 text-slate-400" /> : <ChevronDown className="w-4 h-4 text-slate-400" />}
            </button>

            {showAdvanced && (
              <div className="p-3 pt-2 border-t border-slate-800/80 space-y-3 animate-in fade-in duration-150">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  
                  <div>
                    <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-1.5">
                      Filament-Material
                    </label>
                    <select
                      value={filamentType}
                      onChange={(e) => setFilamentType(e.target.value)}
                      className="w-full px-3.5 py-2 bg-slate-900 border border-slate-800 rounded-xl text-xs text-slate-200 focus:outline-none focus:border-cyan-500"
                    >
                      {filamentOptions.map((f) => (
                        <option key={f} value={f}>{f}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-1.5">
                      Infill ({infill}%)
                    </label>
                    <input
                      type="range"
                      min="0"
                      max="100"
                      step="5"
                      value={infill}
                      onChange={(e) => setInfill(parseInt(e.target.value, 10))}
                      className="w-full accent-cyan-500 cursor-pointer mt-2"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-1.5">
                      Druckzeit (Minuten)
                    </label>
                    <input
                      type="number"
                      value={printTime}
                      onChange={(e) => setPrintTime(e.target.value)}
                      placeholder="z. B. 60"
                      className="w-full px-3.5 py-2 bg-slate-900 border border-slate-800 rounded-xl text-xs text-slate-100 focus:outline-none focus:border-cyan-500"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-1.5">
                      Düse (Nozzle mm)
                    </label>
                    <select
                      value={nozzleSize}
                      onChange={(e) => setNozzleSize(parseFloat(e.target.value))}
                      className="w-full px-3.5 py-2 bg-slate-900 border border-slate-800 rounded-xl text-xs text-slate-200 focus:outline-none focus:border-cyan-500"
                    >
                      <option value="0.2">0.2 mm</option>
                      <option value="0.4">0.4 mm (Standard)</option>
                      <option value="0.6">0.6 mm</option>
                      <option value="0.8">0.8 mm</option>
                    </select>
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-1.5">
                      Schlagwörter / Tags
                    </label>
                    <div className="flex flex-wrap gap-2 p-2 bg-slate-900 border border-slate-800 rounded-xl">
                      {tags.map((tag) => (
                        <span key={tag} className="flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg bg-slate-800 text-xs text-cyan-300">
                          #{tag}
                          <button type="button" onClick={() => removeTag(tag)} className="text-slate-400 hover:text-white">✕</button>
                        </span>
                      ))}
                      <input
                        type="text"
                        value={tagInput}
                        onChange={(e) => setTagInput(e.target.value)}
                        onKeyDown={handleKeyDownTag}
                        placeholder="Tag eingeben (Enter)..."
                        className="flex-1 bg-transparent text-xs text-slate-100 focus:outline-none min-w-[120px]"
                      />
                    </div>
                  </div>

                  <div className="sm:col-span-2 lg:col-span-3">
                    <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-1.5">
                      Notizen & Druckhinweise
                    </label>
                    <textarea
                      rows="2"
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="z. B. Mit Brim drucken für bessere Haftung..."
                      className="w-full px-3.5 py-2 bg-slate-900 border border-slate-800 rounded-xl text-xs text-slate-100 focus:outline-none focus:border-cyan-500"
                    />
                  </div>

                </div>
              </div>
            )}
          </div>

          {/* Upload Progress Bar */}
          {uploading && (
            <div className="sm:col-span-2 p-4 rounded-2xl bg-cyan-950/60 border border-cyan-800/80 space-y-2">
              <div className="flex items-center justify-between text-xs font-semibold text-cyan-200">
                <span className="flex items-center gap-2">
                  <div className="w-3.5 h-3.5 border-2 border-cyan-400 border-t-transparent rounded-full animate-spin" />
                  Speichere in Vault...
                </span>
                <span className="font-mono">{uploadProgress}%</span>
              </div>
              <div className="w-full h-2 bg-slate-950 rounded-full overflow-hidden border border-cyan-900">
                <div 
                  className="h-full bg-gradient-to-r from-cyan-400 via-teal-400 to-emerald-400 transition-all duration-300"
                  style={{ width: `${uploadProgress}%` }}
                />
              </div>
            </div>
          )}

          {/* Submit Footer */}
          <div className="sm:col-span-2 pt-3 border-t border-slate-800 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-sm font-semibold transition"
            >
              Abbrechen
            </button>
            <button
              type="submit"
              disabled={uploading || isParsing3D || files.length === 0}
              className="flex items-center gap-2 px-6 py-2.5 rounded-xl bg-gradient-to-r from-cyan-600 to-teal-600 hover:from-cyan-500 hover:to-teal-500 text-white text-sm font-bold shadow-lg shadow-cyan-500/25 transition disabled:opacity-50"
            >
              {uploading ? (
                <>
                  <div className="w-4 h-4 border-2 border-white/20 border-t-white rounded-full animate-spin" />
                  <span>Speichere...</span>
                </>
              ) : (
                <>
                  <Check className="w-4 h-4" />
                  <span>{uploadMode === 'batch' ? `Alle ${files.length} Modelle speichern` : 'Im Katalog speichern'}</span>
                </>
              )}
            </button>
          </div>

        </form>
        )}
      </div>
    </div>
  );
}
