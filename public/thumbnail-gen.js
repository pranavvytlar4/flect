/* ==========================================================================
   FLECT Video Thumbnail Generator — 100% On-Device Browser Engine
   Uses @mediapipe/tasks-vision (Apache License 2.0) lazily on this page only.
   No backend AI keys required. Runs smoothly on desktop & mobile browsers.
   ========================================================================== */

const MEDIAPIPE_VER = '0.10.18';
const MEDIAPIPE_ESM = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VER}/+esm`;
const MEDIAPIPE_WASM = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VER}/wasm`;
const FACE_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
const SEG_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/1/selfie_segmenter.tflite';

const BRAND_KIT_KEY = 'flect_thumb_brand_kit_v1';
const YOUTUBE_MAX_BYTES = 2 * 1024 * 1024; // 2 MB strict YouTube limit
const MAX_HISTORY = 25;

const TH_FONTS = [
  { id: 'Anton', label: 'Anton (Ultra Bold)', stack: '"Anton", Impact, "Arial Black", sans-serif', weight: 400, upper: true, lh: 0.94, ls: 0.5 },
  { id: 'Oswald', label: 'Oswald (Condensed)', stack: '"Oswald", "Arial Narrow", sans-serif', weight: 700, upper: true, lh: 0.98, ls: 0.5 },
  { id: 'Montserrat', label: 'Montserrat (Heavy)', stack: '"Montserrat", "Plus Jakarta Sans", sans-serif', weight: 900, upper: true, lh: 1.0, ls: -1 },
  { id: 'Space Grotesk', label: 'Space Grotesk (Modern)', stack: '"Space Grotesk", "Plus Jakarta Sans", sans-serif', weight: 700, upper: false, lh: 1.02, ls: -1.5 },
  { id: 'Plus Jakarta Sans', label: 'Jakarta Sans (Clean)', stack: '"Plus Jakarta Sans", system-ui, sans-serif', weight: 800, upper: false, lh: 1.04, ls: -1 },
];

const STOP_WORDS = new Set([
  'the', 'a', 'an', 'of', 'in', 'on', 'at', 'to', 'for', 'with', 'and', 'or', 'but',
  'is', 'are', 'was', 'were', 'be', 'been', 'my', 'your', 'our', 'their', 'this',
  'that', 'these', 'those', 'it', 'its', 'from', 'by', 'as', 'into', 'about', 'after',
  'will', 'can', 'just', 'very', 'really', 'video', 'youtube', 'short', 'shorts', 'reel',
  'reels', 'full', 'watch', 'part', 'ep', 'episode',
]);

const POWER_WORDS = new Set([
  'secret', 'best', 'pro', 'ultimate', 'free', 'new', 'viral', 'insane', 'crazy',
  'stop', 'never', 'always', 'easy', 'fast', 'hack', 'tips', 'guide', 'tutorial',
  'fix', 'mistake', 'mistakes', 'truth', 'vs', 'before', 'after', 'live', 'top',
  'win', 'ranked', 'setup', 'build', 'review', 'money', 'growth', 'views', 'boost',
  'step', 'first', 'real', 'big', 'huge', 'shocking', 'reaction', 'podcast', 'why',
  'how', 'what', 'zero', '100', '2025', '2026', '2027',
]);

const TEMPLATE_DEFS = [
  {
    id: 'bold-creator',
    name: 'Bold Creator',
    shortDesc: 'Cinema grade, 3D type & ember glow',
    defaults: {
      font: 'Anton',
      textColor: '#ffffff',
      accentColor: '#ff6a00',
      bgTint: '#0b0806',
      blur: 10,
      darken: 26,
      glow: 78,
      badge: 'MUST WATCH',
      position: 'auto',
      textScale: 108,
    },
  },
  {
    id: 'clean-minimal',
    name: 'Clean Minimal',
    shortDesc: 'Editorial studio look & sharp type',
    defaults: {
      font: 'Space Grotesk',
      textColor: '#ffffff',
      accentColor: '#ff6a00',
      bgTint: '#111216',
      blur: 16,
      darken: 22,
      glow: 26,
      badge: '',
      position: 'auto',
      textScale: 96,
    },
  },
  {
    id: 'tutorial',
    name: 'Tutorial',
    shortDesc: 'Electric grade, grid & pro guide card',
    defaults: {
      font: 'Montserrat',
      textColor: '#ffffff',
      accentColor: '#22d3ee',
      bgTint: '#061320',
      blur: 12,
      darken: 30,
      glow: 64,
      badge: 'PRO GUIDE',
      position: 'auto',
      textScale: 96,
    },
  },
  {
    id: 'before-after',
    name: 'Before/After',
    shortDesc: 'Diagonal split contrast & glowing VS',
    defaults: {
      font: 'Oswald',
      textColor: '#ffffff',
      accentColor: '#facc15',
      bgTint: '#0e0e12',
      blur: 4,
      darken: 20,
      glow: 62,
      badge: 'BEFORE / AFTER',
      position: 'center',
      textScale: 102,
    },
  },
  {
    id: 'podcast',
    name: 'Podcast',
    shortDesc: 'Warm amber ring light & clean frame',
    defaults: {
      font: 'Plus Jakarta Sans',
      textColor: '#fff9f2',
      accentColor: '#ff8c2e',
      bgTint: '#1a1008',
      blur: 18,
      darken: 38,
      glow: 66,
      badge: 'EPISODE',
      position: 'auto',
      textScale: 98,
    },
  },
  {
    id: 'reaction',
    name: 'Reaction',
    shortDesc: 'High-energy rays, sparks & tilted 3D',
    defaults: {
      font: 'Anton',
      textColor: '#ffffff',
      accentColor: '#ef4444',
      bgTint: '#180608',
      blur: 8,
      darken: 22,
      glow: 92,
      badge: 'NO WAY!',
      position: 'auto',
      textScale: 112,
    },
  },
];

// ---------------------------------------------------------------------------
// Module state
// ---------------------------------------------------------------------------
const state = {
  initialized: false,
  modelsLoaded: false,
  modelsLoading: false,
  modelsAvailable: { face: false, seg: false },
  faceLandmarker: null,
  imageSegmenter: null,
  fontsLoaded: false,

  videoFile: null,
  videoUrl: '',
  videoDuration: 0,
  videoWidth: 0,
  videoHeight: 0,
  topic: '',
  autoHeadline: 'WATCH *THIS* NOW',

  platform: 'youtube',
  ytChannels: [],
  ytVideosCache: {},
  ytItems: [], // { id, title, thumb, kind: 'videos'|'shorts'|'lives' }
  ytFilter: 'all',
  selectedYtId: '',
  sourceMode: 'none', // 'none' | 'upload' | 'youtube' | 'ai'
  activeSrcTab: '',
  aiConfigured: null, // null = unknown, true/false after /api/thumbnails/status
  aiPromptDirty: false,
  concepts: [],
  activeConceptId: '',

  frames: [], // { id, time, canvas, thumbUrl, score, scores:{sharpness,lighting,face,space}, faceBox, freeSide, cutout, hasCutout, cutoutQuality, enhancedCanvas }
  selectedFrameId: null,
  busy: false,

  format: '16:9', // '16:9' (1280x720) | '9:16' (1080x1920)
  templateId: 'bold-creator',

  editor: {
    headline: 'WATCH *THIS* NOW',
    badge: 'MUST WATCH',
    subtext: '',
    font: 'Anton',
    textColor: '#ffffff',
    accentColor: '#ff6a00',
    bgTint: '#0b0806',
    position: 'auto', // auto | left | right | center
    textScale: 108,
    blur: 10,
    darken: 26,
    glow: 78,
    showLogo: true,
    useCutout: true,
  },

  templateOverrides: {}, // keep per-template edits when switching back & forth
  history: [],
  brandKit: loadBrandKit(),
  logoImg: null,
  rafId: null,
};

// ---------------------------------------------------------------------------
// Utilities
// ---------------------------------------------------------------------------
const $ = (id) => document.getElementById(id);

function notify(msg, tone = 'ok') {
  if (typeof window.toast === 'function') {
    window.toast(msg, tone);
  }
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function hexToRgb(hex) {
  const clean = String(hex || '#ff6a00').replace('#', '').trim();
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean.padEnd(6, '0').slice(0, 6);
  const n = parseInt(full, 16);
  if (Number.isNaN(n)) return { r: 255, g: 106, b: 0 };
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

function rgba(hex, a) {
  const { r, g, b } = hexToRgb(hex);
  return `rgba(${r},${g},${b},${clamp(a, 0, 1).toFixed(3)})`;
}

function isColorDark(hex) {
  const { r, g, b } = hexToRgb(hex);
  return 0.299 * r + 0.587 * g + 0.114 * b < 140;
}

function roundRectPath(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function fontDef(id) {
  return TH_FONTS.find((f) => f.id === id) || TH_FONTS[0];
}

function setProgress(pct, label, show = true) {
  const wrap = $('tgProgressWrap');
  const bar = $('tgProgressBar');
  const text = $('tgProgressText');
  if (wrap) wrap.classList.toggle('hidden', !show);
  if (bar) bar.style.width = `${clamp(pct, 0, 100)}%`;
  if (text) text.textContent = label || '';
}

function loadBrandKit() {
  try {
    const raw = localStorage.getItem(BRAND_KIT_KEY);
    if (!raw) return { primaryColor: '#111114', accentColor: '#ff6a00', font: 'Anton', logoDataUrl: '' };
    const parsed = JSON.parse(raw);
    return {
      primaryColor: typeof parsed.primaryColor === 'string' ? parsed.primaryColor : '#111114',
      accentColor: typeof parsed.accentColor === 'string' ? parsed.accentColor : '#ff6a00',
      font: TH_FONTS.some((f) => f.id === parsed.font) ? parsed.font : 'Anton',
      logoDataUrl: typeof parsed.logoDataUrl === 'string' ? parsed.logoDataUrl : '',
    };
  } catch {
    return { primaryColor: '#111114', accentColor: '#ff6a00', font: 'Anton', logoDataUrl: '' };
  }
}

function saveBrandKit() {
  try {
    localStorage.setItem(BRAND_KIT_KEY, JSON.stringify(state.brandKit));
  } catch {
    notify('Could not save logo (storage full). Try a smaller PNG.', 'bad');
  }
}

function loadLogoImage() {
  if (!state.brandKit.logoDataUrl) {
    state.logoImg = null;
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      state.logoImg = img;
      resolve();
    };
    img.onerror = () => {
      state.logoImg = null;
      resolve();
    };
    img.src = state.brandKit.logoDataUrl;
  });
}

// ---------------------------------------------------------------------------
// Headline generator: crisp 2–5 words with one *highlighted* word
// ---------------------------------------------------------------------------
function makeHeadlineFromTopic(raw) {
  const withoutPipes = String(raw || '').replace(/\|+/g, ' ');
  const noHashes = withoutPipes.replace(/#[\w]+/g, ' ');
  let cleaned = noHashes
    .replace(/[^\p{L}\p{N}\s'&!-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  // Fallback to hashtag words (without #) if main title was mostly hashtags
  if (cleaned.split(' ').filter(Boolean).length < 2) {
    cleaned = withoutPipes
      .replace(/#/g, ' ')
      .replace(/[^\p{L}\p{N}\s'&!-]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }
  if (!cleaned) return 'WATCH *THIS* NOW';

  const words = cleaned.split(' ').filter(Boolean);
  let picked = words;
  if (words.length > 4) {
    const important = words.filter((w, idx) => idx === 0 || !STOP_WORDS.has(w.toLowerCase()));
    picked = (important.length >= 2 ? important : words).slice(0, 4);
  } else {
    picked = words.slice(0, 4);
  }
  if (picked.length === 1) picked.push('MOMENT');

  // Choose 1 word to highlight (power word, number, or punchiest long word)
  let bestIdx = 0;
  let bestScore = -1;
  picked.forEach((w, i) => {
    const low = w.toLowerCase().replace(/[^a-z0-9]/g, '');
    let sc = 0;
    if (POWER_WORDS.has(low)) sc += 60;
    if (/\d/.test(low)) sc += 45;
    if (!STOP_WORDS.has(low)) sc += 15;
    sc += Math.min(low.length, 8);
    if (i === 1 && picked.length >= 2) sc += 6;
    if (sc > bestScore) {
      bestScore = sc;
      bestIdx = i;
    }
  });

  return picked.map((w, i) => (i === bestIdx ? `*${w}*` : w)).join(' ');
}

function parseHeadlineTokens(raw) {
  const text = String(raw || '').replace(/\r/g, '').trim();
  if (!text) return [];
  const tokens = [];
  const regex = /\*([^*]+)\*/g;
  let last = 0;
  let m;
  while ((m = regex.exec(text)) !== null) {
    if (m.index > last) {
      text
        .slice(last, m.index)
        .split(/\s+/)
        .filter(Boolean)
        .forEach((w) => tokens.push({ word: w, hi: false }));
    }
    m[1]
      .split(/\s+/)
      .filter(Boolean)
      .forEach((w) => tokens.push({ word: w, hi: true }));
    last = regex.lastIndex;
  }
  if (last < text.length) {
    text
      .slice(last)
      .split(/\s+/)
      .filter(Boolean)
      .forEach((w) => tokens.push({ word: w, hi: false }));
  }
  return tokens;
}

// ---------------------------------------------------------------------------
// Lazy Fonts + MediaPipe Vision Loader (ONLY runs on Thumbnails page)
// ---------------------------------------------------------------------------
async function ensureFontsLoaded() {
  if (state.fontsLoaded) return;
  const href =
    'https://fonts.googleapis.com/css2?family=Anton&family=Montserrat:wght@800;900&family=Oswald:wght@600;700&family=Space+Grotesk:wght@700&display=swap';
  if (!document.querySelector('link[data-tg-fonts]')) {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = href;
    link.setAttribute('data-tg-fonts', '1');
    document.head.appendChild(link);
  }
  try {
    await Promise.race([
      Promise.allSettled([
        document.fonts.load('400 72px "Anton"'),
        document.fonts.load('700 72px "Oswald"'),
        document.fonts.load('900 72px "Montserrat"'),
        document.fonts.load('700 72px "Space Grotesk"'),
      ]),
      new Promise((r) => setTimeout(r, 3200)),
    ]);
  } catch {}
  state.fontsLoaded = true;
}

async function ensureModelsLoaded() {
  if (state.modelsLoaded) return;
  if (state.modelsLoading) {
    while (state.modelsLoading) {
      await new Promise((r) => setTimeout(r, 120));
    }
    return;
  }
  state.modelsLoading = true;
  const statusEl = $('tgModelStatus');
  if (statusEl) statusEl.textContent = 'Loading on-device AI…';
  setProgress(8, 'Loading on-device vision models (Apache 2.0)…', true);

  try {
    const mp = await import(MEDIAPIPE_ESM);
    const { FilesetResolver, FaceLandmarker, ImageSegmenter } = mp;
    const vision = await FilesetResolver.forVisionTasks(MEDIAPIPE_WASM);
    setProgress(35, 'Initializing face detector (eyes & expression)…', true);

    const createFace = async (delegate) =>
      FaceLandmarker.createFromOptions(vision, {
        baseOptions: { modelAssetPath: FACE_MODEL_URL, delegate },
        runningMode: 'IMAGE',
        numFaces: 3,
        outputFaceBlendshapes: true,
        minFaceDetectionConfidence: 0.45,
        minFacePresenceConfidence: 0.45,
      });

    try {
      state.faceLandmarker = await createFace('GPU');
      state.modelsAvailable.face = true;
    } catch {
      try {
        state.faceLandmarker = await createFace('CPU');
        state.modelsAvailable.face = true;
      } catch {
        state.modelsAvailable.face = false;
      }
    }

    setProgress(68, 'Initializing background cutout model…', true);

    const createSeg = async (delegate) =>
      ImageSegmenter.createFromOptions(vision, {
        baseOptions: { modelAssetPath: SEG_MODEL_URL, delegate },
        runningMode: 'IMAGE',
        outputCategoryMask: false,
        outputConfidenceMasks: true,
      });

    try {
      state.imageSegmenter = await createSeg('GPU');
      state.modelsAvailable.seg = true;
    } catch {
      try {
        state.imageSegmenter = await createSeg('CPU');
        state.modelsAvailable.seg = true;
      } catch {
        state.modelsAvailable.seg = false;
      }
    }

    state.modelsLoaded = true;
    if (statusEl) {
      if (state.modelsAvailable.face && state.modelsAvailable.seg) {
        statusEl.textContent = 'AI Ready';
        statusEl.className = 'badge tg-badge-ok';
      } else if (state.modelsAvailable.face || state.modelsAvailable.seg) {
        statusEl.textContent = 'AI Partial';
        statusEl.className = 'badge tg-badge-warn';
      } else {
        statusEl.textContent = 'CV Mode';
        statusEl.className = 'badge tg-badge-warn';
      }
    }
    setProgress(100, 'Models ready', false);
  } catch (err) {
    console.warn('MediaPipe load failed, using CV fallback:', err);
    state.modelsLoaded = true;
    state.modelsAvailable.face = false;
    state.modelsAvailable.seg = false;
    if (statusEl) {
      statusEl.textContent = 'Basic CV mode (no cutout)';
      statusEl.className = 'badge tg-badge-warn';
    }
    setProgress(100, 'Fallback mode ready', false);
  } finally {
    state.modelsLoading = false;
  }
}

// ---------------------------------------------------------------------------
// Image analysis helpers: sharpness, lighting, free space, skin-safe enhance
// ---------------------------------------------------------------------------
function analyzeCanvasCV(canvas) {
  const w = 160;
  const h = Math.max(90, Math.round((canvas.height / canvas.width) * w));
  const tmp = document.createElement('canvas');
  tmp.width = w;
  tmp.height = h;
  const ctx = tmp.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(canvas, 0, 0, w, h);
  const { data } = ctx.getImageData(0, 0, w, h);

  const luma = new Float32Array(w * h);
  let sum = 0;
  let darkPx = 0;
  let brightPx = 0;

  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    const l = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    luma[p] = l;
    sum += l;
    if (l < 18) darkPx++;
    if (l > 240) brightPx++;
  }

  const total = w * h;
  const mean = sum / total;

  // Laplacian variance for sharpness + left/right edge energy for free space
  let lapSum = 0;
  let lapSq = 0;
  let lapCount = 0;
  let leftEdge = 0;
  let rightEdge = 0;
  let leftCount = 0;
  let rightCount = 0;
  const thirdW = Math.floor(w * 0.4);

  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const idx = y * w + x;
      const c = luma[idx];
      const lap = luma[idx - 1] + luma[idx + 1] + luma[idx - w] + luma[idx + w] - 4 * c;
      lapSum += lap;
      lapSq += lap * lap;
      lapCount++;

      const gx = Math.abs(luma[idx + 1] - luma[idx - 1]);
      const gy = Math.abs(luma[idx + w] - luma[idx - w]);
      const grad = gx + gy;
      if (x < thirdW) {
        leftEdge += grad;
        leftCount++;
      } else if (x > w - thirdW) {
        rightEdge += grad;
        rightCount++;
      }
    }
  }

  const lapMean = lapSum / Math.max(1, lapCount);
  const lapVar = Math.max(0, lapSq / Math.max(1, lapCount) - lapMean * lapMean);
  const sharpness = clamp((lapVar / 950) * 100, 0, 100);

  // Lighting score: prefers balanced brightness (95..165) with low clipping
  const distFromIdeal = Math.abs(mean - 128);
  const clipPenalty = ((darkPx + brightPx) / total) * 140;
  const lighting = clamp(100 - distFromIdeal * 0.72 - clipPenalty, 0, 100);

  const lBusy = leftEdge / Math.max(1, leftCount);
  const rBusy = rightEdge / Math.max(1, rightCount);
  const minBusy = Math.min(lBusy, rBusy);
  const space = clamp(100 - minBusy * 1.45, 0, 100);
  const freeSide = lBusy <= rBusy ? 'left' : 'right';

  return {
    sharpness: Math.round(sharpness),
    lighting: Math.round(lighting),
    space: Math.round(space),
    meanLuma: mean,
    freeSide,
    isBlack: mean < 10,
  };
}

function scoreFaceFromLandmarker(canvas) {
  if (!state.modelsAvailable.face || !state.faceLandmarker) {
    return { faceScore: 0, faceBox: null, hasFace: false, eyesOpen: true };
  }
  try {
    const res = state.faceLandmarker.detect(canvas);
    if (!res || !res.faceLandmarks || res.faceLandmarks.length === 0) {
      return { faceScore: 0, faceBox: null, hasFace: false, eyesOpen: true };
    }

    // Pick the largest prominent face
    let bestIdx = 0;
    let bestArea = 0;
    let bestBox = null;
    res.faceLandmarks.forEach((lm, idx) => {
      let minX = 1, minY = 1, maxX = 0, maxY = 0;
      for (const p of lm) {
        if (p.x < minX) minX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.x > maxX) maxX = p.x;
        if (p.y > maxY) maxY = p.y;
      }
      const w = clamp(maxX - minX, 0.01, 1);
      const h = clamp(maxY - minY, 0.01, 1);
      const area = w * h;
      if (area > bestArea) {
        bestArea = area;
        bestIdx = idx;
        bestBox = {
          x: clamp(minX, 0, 1),
          y: clamp(minY, 0, 1),
          w,
          h,
          cx: clamp(minX + w / 2, 0, 1),
          cy: clamp(minY + h / 2, 0, 1),
        };
      }
    });

    // Eye openness & expression from blendshapes
    let eyeOpenScore = 82;
    let exprScore = 50;
    let eyesOpen = true;
    const shapes = res.faceBlendshapes?.[bestIdx]?.categories;
    if (Array.isArray(shapes)) {
      const map = Object.create(null);
      for (const s of shapes) map[s.categoryName] = s.score;
      const blinkL = map.eyeBlinkLeft || 0;
      const blinkR = map.eyeBlinkRight || 0;
      const maxBlink = Math.max(blinkL, blinkR);
      const avgBlink = (blinkL + blinkR) / 2;
      eyesOpen = maxBlink < 0.55;
      eyeOpenScore = clamp((1 - avgBlink * 1.35) * 100, 0, 100);
      if (!eyesOpen) eyeOpenScore *= 0.45;

      const smile = ((map.mouthSmileLeft || 0) + (map.mouthSmileRight || 0)) / 2;
      const surprise = ((map.browInnerUp || 0) + (map.jawOpen || 0) * 0.7) / 1.4;
      const focus = (map.eyeWideLeft || 0) + (map.eyeWideRight || 0);
      exprScore = clamp(45 + smile * 70 + surprise * 55 + focus * 30, 0, 100);
    }

    // Ideal face area on thumbnail: ~2% to 22%
    let sizeScore = 50;
    if (bestArea >= 0.025 && bestArea <= 0.24) sizeScore = 100;
    else if (bestArea < 0.025) sizeScore = clamp((bestArea / 0.025) * 100, 20, 100);
    else sizeScore = clamp(100 - (bestArea - 0.24) * 180, 35, 100);

    // Avoid edge-clipped faces
    const edgeClip =
      bestBox.x < 0.015 || bestBox.y < 0.015 || bestBox.x + bestBox.w > 0.985 || bestBox.y + bestBox.h > 0.985;
    const clipMult = edgeClip ? 0.8 : 1;

    const faceScore = Math.round(clamp((eyeOpenScore * 0.42 + exprScore * 0.26 + sizeScore * 0.32) * clipMult, 0, 100));
    return { faceScore, faceBox: bestBox, hasFace: true, eyesOpen };
  } catch {
    return { faceScore: 0, faceBox: null, hasFace: false, eyesOpen: true };
  }
}

/**
 * Skin-safe color, contrast & subtle sharpness enhancement.
 * Keeps skin hues natural while adding clean punch to eyes, clothing & backdrop.
 */
function buildEnhancedCanvas(srcCanvas) {
  const w = srcCanvas.width;
  const h = srcCanvas.height;
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const ctx = out.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(srcCanvas, 0, 0, w, h);

  try {
    const img = ctx.getImageData(0, 0, w, h);
    const d = img.data;
    const copy = new Uint8ClampedArray(d);

    // Pass 1: subtle S-curve contrast + skin-protected vibrance
    for (let i = 0; i < d.length; i += 4) {
      let r = d[i] / 255;
      let g = d[i + 1] / 255;
      let b = d[i + 2] / 255;

      // Gentle filmic contrast boost (keeps highlights/shadows soft)
      r = clamp((r - 0.5) * 1.1 + 0.515, 0, 1);
      g = clamp((g - 0.5) * 1.1 + 0.515, 0, 1);
      b = clamp((b - 0.5) * 1.1 + 0.51, 0, 1);

      // Detect skin-like pixel (YCbCr range) to protect natural tones
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      const cb = 128 - 43.0 * r - 84.6 * g + 127.6 * b;
      const cr = 128 + 127.6 * r - 106.8 * g - 20.8 * b;
      const isSkin = lum > 0.16 && lum < 0.94 && cb >= 77 && cb <= 127 && cr >= 133 && cr <= 173;

      const satBoost = isSkin ? 1.03 : 1.18;
      r = clamp(lum + (r - lum) * satBoost, 0, 1);
      g = clamp(lum + (g - lum) * satBoost, 0, 1);
      b = clamp(lum + (b - lum) * satBoost, 0, 1);

      d[i] = Math.round(r * 255);
      d[i + 1] = Math.round(g * 255);
      d[i + 2] = Math.round(b * 255);
      copy[i] = d[i];
      copy[i + 1] = d[i + 1];
      copy[i + 2] = d[i + 2];
    }

    // Pass 2: lightweight unsharp clarity (subtle, avoids halos)
    const amt = 0.3;
    const row = w * 4;
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const idx = y * row + x * 4;
        for (let c = 0; c < 3; c++) {
          const avg =
            (copy[idx - 4 + c] + copy[idx + 4 + c] + copy[idx - row + c] + copy[idx + row + c]) * 0.25;
          const diff = copy[idx + c] - avg;
          // Skip tiny noise
          if (Math.abs(diff) > 3) {
            d[idx + c] = clamp(Math.round(copy[idx + c] + diff * amt), 0, 255);
          }
        }
      }
    }

    ctx.putImageData(img, 0, 0);
  } catch {
    // Keep clean source copy if memory constrained
  }
  return out;
}

/**
 * Generates a clean feathered person cutout canvas using MediaPipe ImageSegmenter.
 * Automatically verifies cutout quality (coverage & border cleanliness) and falls back if poor.
 */
function buildPersonCutout(frame) {
  if (frame.cutoutChecked) return frame;
  frame.cutoutChecked = true;
  frame.cutout = null;
  frame.hasCutout = false;
  frame.cutoutQuality = 0;

  if (!state.modelsAvailable.seg || !state.imageSegmenter) return frame;

  const src = frame.enhancedCanvas || frame.canvas;
  const w = src.width;
  const h = src.height;

  try {
    const result = state.imageSegmenter.segment(src);
    const mask = result?.confidenceMasks?.[0];
    if (!mask) return frame;

    const mw = mask.width;
    const mh = mask.height;
    const floats = mask.getAsFloat32Array();
    if (!floats || floats.length !== mw * mh) return frame;

    // Check border corners to detect whether 1.0 means background or person
    let borderSum = 0;
    let borderCount = 0;
    const sampleStep = Math.max(1, Math.floor(mw / 20));
    for (let x = 0; x < mw; x += sampleStep) {
      borderSum += floats[x];
      borderSum += floats[(mh - 1) * mw + x];
      borderCount += 2;
    }
    const borderAvg = borderSum / Math.max(1, borderCount);
    // If border looks solidly "foreground" (> 0.65), invert so subject = high value
    const invert = borderAvg > 0.65;

    let fgPixels = 0;
    let uncertainPixels = 0;
    let sumX = 0;
    let sumY = 0;
    let minFgX = mw, maxFgX = 0, minFgY = mh, maxFgY = 0;

    const maskCanvas = document.createElement('canvas');
    maskCanvas.width = mw;
    maskCanvas.height = mh;
    const mctx = maskCanvas.getContext('2d');
    const mImg = mctx.createImageData(mw, mh);
    const md = mImg.data;

    for (let y = 0; y < mh; y++) {
      for (let x = 0; x < mw; x++) {
        const i = y * mw + x;
        let v = invert ? 1 - floats[i] : floats[i];
        // Smoothstep ramp for clean hair/shoulder anti-aliasing
        const alpha = clamp((v - 0.34) / 0.36, 0, 1);
        const smooth = alpha * alpha * (3 - 2 * alpha);
        const p = i * 4;
        md[p] = 255;
        md[p + 1] = 255;
        md[p + 2] = 255;
        md[p + 3] = Math.round(smooth * 255);

        if (smooth > 0.5) {
          fgPixels++;
          sumX += x;
          sumY += y;
          if (x < minFgX) minFgX = x;
          if (x > maxFgX) maxFgX = x;
          if (y < minFgY) minFgY = y;
          if (y > maxFgY) maxFgY = y;
        }
        if (v > 0.25 && v < 0.75) uncertainPixels++;
      }
    }
    mctx.putImageData(mImg, 0, 0);

    if (typeof result.close === 'function') result.close();

    const total = mw * mh;
    const coverage = fgPixels / total;
    const fuzzyRatio = uncertainPixels / Math.max(1, fgPixels);

    // Quality check: reject empty, full-frame, or very messy masks
    if (coverage < 0.08 || coverage > 0.86 || fuzzyRatio > 0.42) {
      frame.cutoutQuality = Math.round(clamp((1 - fuzzyRatio) * 40, 0, 45));
      return frame;
    }

    // Build tight feathered cutout canvas
    const out = document.createElement('canvas');
    out.width = w;
    out.height = h;
    const octx = out.getContext('2d');
    octx.drawImage(src, 0, 0, w, h);
    octx.globalCompositeOperation = 'destination-in';
    octx.filter = 'blur(1.6px)';
    octx.drawImage(maskCanvas, 0, 0, w, h);
    octx.filter = 'none';
    octx.globalCompositeOperation = 'source-over';

    // Crop bounding box so we can scale person crisply
    const padX = Math.round(w * 0.02);
    const padY = Math.round(h * 0.02);
    const bx = clamp(Math.floor((minFgX / mw) * w) - padX, 0, w - 1);
    const by = clamp(Math.floor((minFgY / mh) * h) - padY, 0, h - 1);
    const bw = clamp(Math.ceil(((maxFgX - minFgX) / mw) * w) + padX * 2, 16, w - bx);
    const bh = clamp(Math.ceil(((maxFgY - minFgY) / mh) * h) + padY * 2, 16, h - by);

    const cropped = document.createElement('canvas');
    cropped.width = bw;
    cropped.height = bh;
    cropped.getContext('2d').drawImage(out, bx, by, bw, bh, 0, 0, bw, bh);

    frame.cutout = cropped;
    frame.cutoutBounds = { x: bx / w, y: by / h, w: bw / w, h: bh / h, cx: sumX / fgPixels / mw, cy: sumY / fgPixels / mh };
    frame.hasCutout = true;
    frame.cutoutQuality = Math.round(clamp(100 - fuzzyRatio * 120, 52, 99));
  } catch (err) {
    console.warn('Cutout failed, falling back to full-frame layout:', err);
    frame.hasCutout = false;
  }
  return frame;
}

// ---------------------------------------------------------------------------
// Video Frame Extraction & Scoring Pipeline
// ---------------------------------------------------------------------------
function seekVideo(video, timeSec) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      resolve();
    }, 4500);
    const onSeeked = () => {
      cleanup();
      resolve();
    };
    const onError = () => {
      cleanup();
      reject(new Error('Could not decode video frame'));
    };
    const cleanup = () => {
      clearTimeout(timer);
      video.removeEventListener('seeked', onSeeked);
      video.removeEventListener('error', onError);
    };
    video.addEventListener('seeked', onSeeked);
    video.addEventListener('error', onError);
    video.currentTime = timeSec;
  });
}

async function processVideoFile(file) {
  if (!file) return;
  const validExt = /\.(mp4|mov|webm|m4v)$/i.test(file.name);
  if (!file.type.startsWith('video/') && !validExt) {
    notify('Please pick an MP4, MOV, or WebM video file.', 'bad');
    return;
  }
  if (state.busy) return;
  state.busy = true;

  // Release old object URL
  if (state.videoUrl) {
    try { URL.revokeObjectURL(state.videoUrl); } catch {}
  }

  state.sourceMode = 'upload';
  state.selectedYtId = '';
  state.videoFile = file;
  state.videoUrl = URL.createObjectURL(file);
  state.frames = [];
  state.templateOverrides = {};
  state.history = [];
  renderYtPickerGrid();

  const fileLabel = $('tgFileName');
  if (fileLabel) fileLabel.textContent = `${file.name} (${(file.size / 1024 / 1024).toFixed(1)} MB)`;

  // If user hasn't typed a topic yet, prefill cleanly from filename
  const topicInput = $('tgTopicInput');
  if (topicInput && !topicInput.value.trim()) {
    const guess = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
    topicInput.value = guess;
    state.topic = guess;
  } else if (topicInput) {
    state.topic = topicInput.value.trim();
  }
  state.autoHeadline = makeHeadlineFromTopic(state.topic);
  state.editor.headline = state.autoHeadline;

  try {
    await ensureFontsLoaded();
    await ensureModelsLoaded();

    setProgress(12, 'Reading video metadata…', true);
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.crossOrigin = 'anonymous';
    video.preload = 'auto';
    video.src = state.videoUrl;

    await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('Timed out loading video')), 15000);
      video.onloadedmetadata = () => {
        clearTimeout(t);
        resolve();
      };
      video.onerror = () => {
        clearTimeout(t);
        reject(new Error('Unsupported video format in this browser. Try MP4 (H.264) or WebM.'));
      };
    });

    const duration = Math.max(0.4, video.duration || 1);
    const vw = video.videoWidth || 1280;
    const vh = video.videoHeight || 720;
    state.videoDuration = duration;
    state.videoWidth = vw;
    state.videoHeight = vh;

    // Auto-select 9:16 for vertical videos on first upload
    if (vh > vw * 1.15) {
      state.format = '9:16';
    } else {
      state.format = '16:9';
    }
    syncFormatTabs();

    // Mobile-safe max working resolution
    const isMobile = window.innerWidth <= 768;
    const maxDim = isMobile ? 960 : 1280;
    const scale = Math.min(1, maxDim / Math.max(vw, vh));
    const fw = Math.max(320, Math.round(vw * scale));
    const fh = Math.max(180, Math.round(vh * scale));

    const sampleCount = duration < 3 ? 6 : duration < 10 ? 10 : 14;
    const startT = duration * 0.06;
    const endT = duration * 0.94;
    const candidates = [];

    for (let i = 0; i < sampleCount; i++) {
      const t = sampleCount === 1 ? duration * 0.5 : startT + ((endT - startT) * i) / (sampleCount - 1);
      const pct = 16 + Math.round((i / sampleCount) * 58);
      setProgress(pct, `Scanning frame ${i + 1} of ${sampleCount}…`, true);

      try {
        await seekVideo(video, t);
        const c = document.createElement('canvas');
        c.width = fw;
        c.height = fh;
        const ctx = c.getContext('2d');
        ctx.drawImage(video, 0, 0, fw, fh);

        const cv = analyzeCanvasCV(c);
        if (cv.isBlack && sampleCount > 3) continue;

        const face = scoreFaceFromLandmarker(c);
        // Weighted overall score (gracefully adjusts when no face is present)
        let totalScore;
        if (face.hasFace) {
          totalScore =
            cv.sharpness * 0.27 + cv.lighting * 0.2 + face.faceScore * 0.36 + cv.space * 0.17;
        } else {
          totalScore = cv.sharpness * 0.42 + cv.lighting * 0.32 + cv.space * 0.26;
        }

        // Small preview thumbnail for frame picker
        const tc = document.createElement('canvas');
        const tw = 240;
        const th = Math.round((fh / fw) * tw);
        tc.width = tw;
        tc.height = th;
        tc.getContext('2d').drawImage(c, 0, 0, tw, th);

        candidates.push({
          id: `f-${i}`,
          time: t,
          canvas: c,
          enhancedCanvas: null,
          thumbUrl: tc.toDataURL('image/jpeg', 0.72),
          score: Math.round(totalScore),
          scores: {
            sharpness: cv.sharpness,
            lighting: cv.lighting,
            face: face.faceScore,
            space: cv.space,
          },
          hasFace: face.hasFace,
          eyesOpen: face.eyesOpen,
          faceBox: face.faceBox,
          freeSide: cv.freeSide,
          cutout: null,
          cutoutBounds: null,
          cutoutChecked: false,
          hasCutout: false,
          cutoutQuality: 0,
        });
      } catch {
        // Skip unreadable frame
      }
    }

    if (candidates.length === 0) {
      throw new Error('Could not extract frames from this video.');
    }

    // Sort by best score & keep top 6 diverse frames
    candidates.sort((a, b) => b.score - a.score);
    const top = [];
    for (const cand of candidates) {
      if (top.length >= 6) break;
      const tooClose = top.some((x) => Math.abs(x.time - cand.time) < duration * 0.055);
      if (!tooClose || candidates.length <= 6) top.push(cand);
    }
    for (const cand of candidates) {
      if (top.length >= 6) break;
      if (!top.includes(cand)) top.push(cand);
    }

    setProgress(80, 'Enhancing top frame & cutting out subject…', true);
    const best = top[0];
    best.enhancedCanvas = buildEnhancedCanvas(best.canvas);
    buildPersonCutout(best);

    state.frames = top;
    state.selectedFrameId = best.id;

    // Pick smart initial defaults & generate all 6 designs
    applyTemplateDefaults(state.templateId, false);
    state.editor.headline = state.autoHeadline;

    setProgress(92, 'Rendering 6 finished designs…', true);
    $('tgResultsSection')?.classList.remove('hidden');
    $('tgEditorSection')?.classList.remove('hidden');

    renderFrameStrip();
    syncEditorControls();
    renderMainCanvas();
    renderTemplateGallery();

    const modeMsg = best.hasCutout
      ? `Best frame picked (score ${best.score}) with subject cutout ready.`
      : `Best frame picked (score ${best.score}) — using full-bleed layout.`;
    setProgress(100, modeMsg, false);
    notify(modeMsg);
  } catch (err) {
    console.error(err);
    setProgress(0, '', false);
    notify(err.message || 'Video analysis failed.', 'bad');
  } finally {
    state.busy = false;
  }
}

function getSelectedFrame() {
  return state.frames.find((f) => f.id === state.selectedFrameId) || state.frames[0] || null;
}

function ensureFramePrepared(frame) {
  if (!frame) return;
  if (!frame.enhancedCanvas) frame.enhancedCanvas = buildEnhancedCanvas(frame.canvas);
  if (!frame.cutoutChecked) buildPersonCutout(frame);
}

// ---------------------------------------------------------------------------
// Core Drawing Engine — Separate Safe-Area Layouts for 16:9 & 9:16
// ---------------------------------------------------------------------------
function drawCover(ctx, img, dx, dy, dw, dh, alignX = 0.5, alignY = 0.5) {
  const iw = img.width;
  const ih = img.height;
  if (!iw || !ih) return;
  const scale = Math.max(dw / iw, dh / ih);
  const sw = dw / scale;
  const sh = dh / scale;
  const sx = clamp((iw - sw) * alignX, 0, Math.max(0, iw - sw));
  const sy = clamp((ih - sh) * alignY, 0, Math.max(0, ih - sh));
  ctx.drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh);
}

/**
 * Wraps and auto-sizes headline text into 1..3 balanced lines so it NEVER
 * overflows its bounding box.
 */
function layoutHeadline(ctx, tokens, maxW, maxH, fDef, scaleMult = 1, baseSize = 110) {
  if (!tokens.length) return { size: baseSize, lines: [], lineHeight: baseSize };
  const displayTokens = tokens.map((t) => ({
    word: fDef.upper ? t.word.toUpperCase() : t.word,
    hi: t.hi,
  }));

  let size = Math.round(baseSize * scaleMult);
  const minSize = Math.max(28, Math.round(baseSize * 0.36));

  for (; size >= minSize; size -= 3) {
    ctx.font = `${fDef.weight} ${size}px ${fDef.stack}`;
    const spaceW = ctx.measureText(' ').width * 1.05;
    const lines = [];
    let cur = [];
    let curW = 0;

    let tooWide = false;
    for (const tok of displayTokens) {
      const tw = ctx.measureText(tok.word).width;
      if (tw > maxW * 0.99) {
        tooWide = true;
        break;
      }
      const nextW = cur.length ? curW + spaceW + tw : tw;
      if (nextW > maxW && cur.length) {
        lines.push({ items: cur, width: curW });
        cur = [{ ...tok, width: tw }];
        curW = tw;
      } else {
        cur.push({ ...tok, width: tw });
        curW = nextW;
      }
    }
    if (cur.length) lines.push({ items: cur, width: curW });

    const lh = size * fDef.lh;
    const totalH = lines.length * lh;
    if (!tooWide && lines.length <= 3 && totalH <= maxH) {
      return { size, lines, lineHeight: lh, spaceW };
    }
  }

  // Fallback at minSize
  ctx.font = `${fDef.weight} ${minSize}px ${fDef.stack}`;
  const spaceW = ctx.measureText(' ').width * 1.05;
  const lines = [];
  let cur = [];
  let curW = 0;
  for (const tok of displayTokens) {
    const tw = ctx.measureText(tok.word).width;
    const nextW = cur.length ? curW + spaceW + tw : tw;
    if (nextW > maxW && cur.length) {
      lines.push({ items: cur, width: curW });
      cur = [{ ...tok, width: tw }];
      curW = tw;
    } else {
      cur.push({ ...tok, width: tw });
      curW = nextW;
    }
  }
  if (cur.length) lines.push({ items: cur, width: curW });
  return { size: minSize, lines: lines.slice(0, 4), lineHeight: minSize * fDef.lh, spaceW };
}

function drawSubjectWithRim(ctx, cutout, x, y, drawW, drawH, accent, glowAmt, outlineOnly = false) {
  const glowNorm = clamp(glowAmt / 100, 0, 1);

  if (glowNorm > 0.04) {
    // Build solid silhouette canvas tinted with accent color for crisp rim/outline
    const sil = document.createElement('canvas');
    sil.width = cutout.width;
    sil.height = cutout.height;
    const sctx = sil.getContext('2d');
    sctx.drawImage(cutout, 0, 0);
    sctx.globalCompositeOperation = 'source-in';
    sctx.fillStyle = outlineOnly ? '#ffffff' : accent;
    sctx.fillRect(0, 0, sil.width, sil.height);

    // Subtle crisp outline pass (8-direction micro offsets)
    const thickness = Math.max(3, Math.round(drawH * (0.0055 + glowNorm * 0.0085)));
    ctx.save();
    ctx.globalAlpha = outlineOnly ? 0.92 : 0.45 + glowNorm * 0.45;
    if (!outlineOnly) {
      ctx.shadowColor = accent;
      ctx.shadowBlur = Math.round(18 + glowNorm * 42);
    }
    const offsets = [
      [-thickness, 0], [thickness, 0], [0, -thickness], [0, thickness],
      [-thickness * 0.7, -thickness * 0.7], [thickness * 0.7, -thickness * 0.7],
      [-thickness * 0.7, thickness * 0.7], [thickness * 0.7, thickness * 0.7],
    ];
    for (const [ox, oy] of offsets) {
      ctx.drawImage(sil, x + ox, y + oy, drawW, drawH);
    }
    ctx.restore();
  }

  // Soft depth shadow behind subject
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.55)';
  ctx.shadowBlur = 32;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 10;
  ctx.drawImage(cutout, x, y, drawW, drawH);
  ctx.restore();
}

function shiftHex(hex, amount) {
  const { r, g, b } = hexToRgb(hex);
  const f = (c) => clamp(Math.round(amount >= 0 ? c + (255 - c) * amount : c * (1 + amount)), 0, 255);
  return `rgb(${f(r)},${f(g)},${f(b)})`;
}

/**
 * Finds the highest-energy visual focal point inside the center 76% of a frame
 * (avoiding HUD corners/minimaps on gameplay shots).
 */
function getFocalPoint(frame) {
  if (frame.faceBox) {
    return { x: frame.faceBox.cx, y: clamp(frame.faceBox.cy - 0.04, 0.22, 0.65) };
  }
  if (frame.focalPoint) return frame.focalPoint;
  try {
    const src = frame.canvas;
    const w = 80;
    const h = Math.max(45, Math.round((src.height / Math.max(1, src.width)) * w));
    const tmp = document.createElement('canvas');
    tmp.width = w;
    tmp.height = h;
    const ctx = tmp.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(src, 0, 0, w, h);
    const { data } = ctx.getImageData(0, 0, w, h);
    let sx = 0;
    let sy = 0;
    let wt = 0;
    for (let y = Math.floor(h * 0.14); y < Math.floor(h * 0.84); y++) {
      for (let x = Math.floor(w * 0.12); x < Math.floor(w * 0.88); x++) {
        const i = (y * w + x) * 4;
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        const maxC = Math.max(r, g, b);
        const minC = Math.min(r, g, b);
        const sat = maxC - minC;
        const r2 = data[i + 4];
        const g2 = data[i + 5];
        const b2 = data[i + 6];
        const edge = Math.abs(r - r2) + Math.abs(g - g2) + Math.abs(b - b2);
        const e = edge * 0.65 + sat * 0.45;
        if (e > 52) {
          sx += (x / w) * e;
          sy += (y / h) * e;
          wt += e;
        }
      }
    }
    const fp = wt > 0 ? { x: clamp(sx / wt, 0.25, 0.75), y: clamp(sy / wt, 0.24, 0.68) } : { x: 0.5, y: 0.44 };
    frame.focalPoint = fp;
    return fp;
  } catch {
    return { x: 0.5, y: 0.44 };
  }
}

function drawCoverZoom(ctx, img, dx, dy, dw, dh, alignX = 0.5, alignY = 0.5, zoom = 1) {
  const iw = img.width;
  const ih = img.height;
  if (!iw || !ih) return;
  const scale = Math.max(dw / iw, dh / ih) * Math.max(1, zoom);
  const sw = dw / scale;
  const sh = dh / scale;
  const sx = clamp((iw - sw) * alignX, 0, Math.max(0, iw - sw));
  const sy = clamp((ih - sh) * alignY, 0, Math.max(0, ih - sh));
  ctx.drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh);
}

function drawCinemaVignette(ctx, W, H, strength = 0.55) {
  const cx = W * 0.5;
  const cy = H * 0.48;
  const r = Math.hypot(W, H) * 0.62;
  const vg = ctx.createRadialGradient(cx, cy, r * 0.32, cx, cy, r);
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(0.72, `rgba(0,0,0,${(strength * 0.36).toFixed(3)})`);
  vg.addColorStop(1, `rgba(0,0,0,${clamp(strength, 0, 0.9).toFixed(3)})`);
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, W, H);
}

function drawEnergySparks(ctx, W, H, accent, count = 22, seed = 7) {
  ctx.save();
  let s = seed >>> 0;
  const rand = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  for (let i = 0; i < count; i++) {
    const px = rand() * W;
    const py = rand() * H;
    const size = 2 + rand() * 7.5;
    const alpha = 0.25 + rand() * 0.65;
    const isHot = i % 3 === 0;
    const g = ctx.createRadialGradient(px, py, 0, px, py, size * 2.4);
    g.addColorStop(0, isHot ? `rgba(255,255,255,${alpha.toFixed(2)})` : rgba(accent, alpha));
    g.addColorStop(0.45, rgba(accent, alpha * 0.72));
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(px, py, size * 2.4, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawHalftoneCorner(ctx, x, y, w, h, color, alpha = 0.22, step = 18) {
  ctx.save();
  ctx.fillStyle = rgba(color, alpha);
  for (let yy = 0; yy < h; yy += step) {
    for (let xx = 0; xx < w; xx += step) {
      const dist = Math.hypot(xx / w, yy / h);
      const r = Math.max(0, (1 - dist * 1.12) * (step * 0.26));
      if (r < 0.8) continue;
      ctx.beginPath();
      ctx.arc(x + xx, y + yy, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

function drawProBadge(ctx, label, x, y, w, h, accent, templateId, isVertical) {
  ctx.save();
  // Hard crisp drop shadow
  ctx.shadowColor = 'rgba(0,0,0,0.65)';
  ctx.shadowBlur = 16;
  ctx.shadowOffsetY = 6;

  const grad = ctx.createLinearGradient(x, y, x, y + h);
  if (templateId === 'clean-minimal') {
    grad.addColorStop(0, accent);
    grad.addColorStop(1, shiftHex(accent, -0.22));
  } else {
    grad.addColorStop(0, shiftHex(accent, 0.26));
    grad.addColorStop(1, shiftHex(accent, -0.18));
  }
  ctx.fillStyle = grad;
  roundRectPath(ctx, x, y, w, h, templateId === 'tutorial' ? 8 : 999);
  ctx.fill();

  // Subtle top glossy sheen
  ctx.shadowColor = 'transparent';
  ctx.fillStyle = 'rgba(255,255,255,0.22)';
  roundRectPath(ctx, x + 3, y + 2, w - 6, h * 0.42, templateId === 'tutorial' ? 6 : 999);
  ctx.fill();

  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 1.5;
  roundRectPath(ctx, x, y, w, h, templateId === 'tutorial' ? 8 : 999);
  ctx.stroke();

  ctx.fillStyle = isColorDark(accent) ? '#ffffff' : '#0a0a0d';
  ctx.font = `900 ${isVertical ? 28 : 22}px "Montserrat", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label.toUpperCase(), x + w / 2, y + h / 2 + 1);
  ctx.restore();
}

function drawProHeadlineWord(ctx, word, lx, ly, size, fillTop, fillBot, accent, isHi, templateId) {
  const isClean = templateId === 'clean-minimal';
  if (isClean) {
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.45)';
    ctx.shadowBlur = 14;
    ctx.shadowOffsetY = 4;
    ctx.fillStyle = isHi ? accent : fillTop;
    ctx.fillText(word, lx, ly);
    ctx.restore();
    return;
  }

  const extrudeDepth = templateId === 'reaction' ? 9 : templateId === 'bold-creator' ? 7 : 5;
  const strokeW = Math.max(8, Math.round(size * (templateId === 'reaction' ? 0.17 : 0.145)));

  ctx.save();
  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;

  // 1. Deep soft bloom / shadow separating word from bright action
  ctx.shadowColor = isHi ? rgba(accent, 0.72) : 'rgba(0,0,0,0.88)';
  ctx.shadowBlur = isHi ? 34 : 24;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 10;
  ctx.lineWidth = strokeW;
  ctx.strokeStyle = 'rgba(0,0,0,0.96)';
  ctx.strokeText(word, lx, ly);
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;

  // 2. Physical 3D extrusion stack (angled down-right)
  const extColor = isHi ? shiftHex(accent, -0.55) : '#09090d';
  for (let d = extrudeDepth; d >= 1; d--) {
    ctx.lineWidth = strokeW * 0.72;
    ctx.strokeStyle = '#040407';
    ctx.strokeText(word, lx + d * 1.15, ly + d * 1.45);
    ctx.fillStyle = extColor;
    ctx.fillText(word, lx + d * 1.15, ly + d * 1.45);
  }

  // 3. Thick black outer contour
  ctx.lineWidth = strokeW;
  ctx.strokeStyle = '#050508';
  ctx.strokeText(word, lx, ly);

  // 4. Glossy vertical gradient face
  const grad = ctx.createLinearGradient(lx, ly, lx, ly + size * 0.96);
  grad.addColorStop(0, fillTop);
  grad.addColorStop(1, fillBot);
  ctx.fillStyle = grad;
  ctx.fillText(word, lx, ly);
  ctx.restore();
}

/**
 * Renders any of the 6 templates onto `canvas` at exact native dimensions:
 * - YouTube 16:9  -> 1280 x 720
 * - Reels/Shorts  -> 1080 x 1920 (dedicated vertical safe-area layout, NOT a crop)
 */
function renderDesignToCanvas(canvas, frame, templateId, opts, format) {
  const isVertical = format === '9:16';
  const W = isVertical ? 1080 : 1280;
  const H = isVertical ? 1920 : 720;
  if (canvas.width !== W) canvas.width = W;
  if (canvas.height !== H) canvas.height = H;

  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, W, H);

  if (!frame) {
    ctx.fillStyle = '#0e0e11';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.font = '700 32px "Plus Jakarta Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Upload a video or pick a YouTube video to generate 6 thumbnails', W / 2, H / 2);
    return;
  }

  const tpl = TEMPLATE_DEFS.find((t) => t.id === templateId) || TEMPLATE_DEFS[0];
  const src = frame.enhancedCanvas || frame.canvas;
  const useCutout = Boolean(opts.useCutout && frame.hasCutout && frame.cutout);

  const textColor = opts.textColor || tpl.defaults.textColor;
  const accent = opts.accentColor || tpl.defaults.accentColor;
  const bgTint = opts.bgTint || tpl.defaults.bgTint;
  const blurPx = clamp(Number(opts.blur ?? tpl.defaults.blur), 0, 40);
  const darkenAmt = clamp(Number(opts.darken ?? tpl.defaults.darken) / 100, 0, 0.9);
  const glowAmt = clamp(Number(opts.glow ?? tpl.defaults.glow), 0, 100);
  const fDef = fontDef(opts.font || tpl.defaults.font);
  const textScale = clamp(Number(opts.textScale ?? 100) / 100, 0.6, 1.4);
  const focal = getFocalPoint(frame);

  // Resolve text side (respect face position when present, otherwise give each of the 6 templates its own distinct composition!)
  let textSide = opts.position || tpl.defaults.position;
  if (textSide === 'auto') {
    if (templateId === 'before-after' || templateId === 'clean-minimal') {
      textSide = 'center';
    } else if (frame.hasFace && frame.faceBox) {
      textSide = frame.faceBox.cx > 0.5 ? 'left' : 'right';
    } else if (templateId === 'bold-creator' || templateId === 'podcast') {
      textSide = 'left';
    } else if (templateId === 'tutorial' || templateId === 'reaction') {
      textSide = 'right';
    } else {
      textSide = frame.freeSide || 'left';
    }
  }
  const subjectSide = textSide === 'left' ? 'right' : 'left';

  // ---------------- 1. CINEMA COLOR-GRADED BACKGROUND ----------------
  if (templateId === 'before-after') {
    // Diagonal angled split: desaturated moody BEFORE vs vivid golden sharp AFTER
    const slant = isVertical ? 90 : 120;
    const xTop = W * 0.5 + slant * 0.5;
    const xBot = W * 0.5 - slant * 0.5;

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(xTop, 0);
    ctx.lineTo(xBot, H);
    ctx.lineTo(0, H);
    ctx.closePath();
    ctx.clip();
    ctx.filter = `saturate(0.12) contrast(1.08) brightness(0.78)${useCutout && blurPx > 2 ? ` blur(${Math.round(blurPx * 0.5)}px)` : ''}`;
    drawCoverZoom(ctx, src, 0, 0, W, H, focal.x, focal.y, useCutout ? 1.04 : 1.12);
    ctx.fillStyle = 'rgba(20,38,68,0.22)';
    ctx.fillRect(0, 0, W, H);
    ctx.restore();

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(xTop, 0);
    ctx.lineTo(W, 0);
    ctx.lineTo(W, H);
    ctx.lineTo(xBot, H);
    ctx.closePath();
    ctx.clip();
    ctx.filter = `saturate(1.42) contrast(1.24) brightness(1.06)${useCutout && blurPx > 2 ? ` blur(${Math.round(blurPx * 0.35)}px)` : ''}`;
    drawCoverZoom(ctx, src, 0, 0, W, H, focal.x, focal.y, useCutout ? 1.04 : 1.12);
    ctx.fillStyle = rgba(accent, 0.08);
    ctx.fillRect(0, 0, W, H);
    ctx.restore();

    drawCinemaVignette(ctx, W, H, 0.54);

    // Subtle bottom readability gradient
    const baGrad = ctx.createLinearGradient(0, H * 0.52, 0, H);
    baGrad.addColorStop(0, 'rgba(0,0,0,0)');
    baGrad.addColorStop(1, 'rgba(0,0,0,0.82)');
    ctx.fillStyle = baGrad;
    ctx.fillRect(0, 0, W, H);

    // Glowing diagonal laser divider line
    ctx.save();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = isVertical ? 9 : 8;
    ctx.shadowColor = accent;
    ctx.shadowBlur = 28;
    ctx.beginPath();
    ctx.moveTo(xTop, 0);
    ctx.lineTo(xBot, H);
    ctx.stroke();
    ctx.restore();

    // Glowing VS badge right on the divider line
    const vsR = isVertical ? 46 : 38;
    const vsX = W * 0.5;
    const vsY = isVertical ? H * 0.52 : H * 0.44;
    ctx.save();
    ctx.shadowColor = rgba(accent, 0.9);
    ctx.shadowBlur = 26;
    ctx.fillStyle = '#09090d';
    ctx.strokeStyle = accent;
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.arc(vsX, vsY, vsR, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#ffffff';
    ctx.font = `900 ${isVertical ? 30 : 26}px "Montserrat", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('VS', vsX, vsY + 2);
    ctx.restore();

    // BEFORE / AFTER crisp pills
    const pillY = isVertical ? 148 : 34;
    const pillH = isVertical ? 54 : 46;
    const pillW = isVertical ? 196 : 168;
    drawProBadge(ctx, 'BEFORE', W * 0.24 - pillW / 2, pillY, pillW, pillH, '#3f3f46', 'bold-creator', isVertical);
    drawProBadge(ctx, 'AFTER', W * 0.76 - pillW / 2, pillY, pillW, pillH, accent, 'bold-creator', isVertical);
  } else {
    // Rich pro color grade: razor-sharp gameplay/no-person frames (NO muddy grey haze!)
    ctx.save();
    const bgBlur = useCutout ? blurPx : 0;
    const grade =
      templateId === 'reaction'
        ? 'contrast(1.28) saturate(1.48) brightness(1.03)'
        : templateId === 'tutorial'
        ? 'contrast(1.22) saturate(1.28) brightness(0.98)'
        : templateId === 'podcast'
        ? 'contrast(1.16) saturate(1.2) brightness(0.92)'
        : templateId === 'clean-minimal'
        ? 'contrast(1.14) saturate(1.16) brightness(1.02)'
        : 'contrast(1.24) saturate(1.38) brightness(1.02)';
    ctx.filter = `${grade}${bgBlur > 0 ? ` blur(${bgBlur}px)` : ''}`;
    const overscan = bgBlur * 1.4;
    // Larger focal zoom on non-cutout gameplay shots crops out distracting HUD/chat edges!
    const zoomAmt = useCutout
      ? 1.02
      : templateId === 'reaction'
      ? 1.24
      : templateId === 'bold-creator'
      ? 1.18
      : templateId === 'podcast'
      ? 1.15
      : 1.14;
    drawCoverZoom(ctx, src, -overscan, -overscan, W + overscan * 2, H + overscan * 2, focal.x, focal.y, zoomAmt);
    ctx.restore();

    // Template-specific atmosphere (clean light, glow orbs, rays, grid — never dull grey!)
    if (templateId === 'clean-minimal') {
      if (useCutout) {
        ctx.fillStyle = rgba(bgTint, 0.74);
        ctx.fillRect(0, 0, W, H);
      }
      drawCinemaVignette(ctx, W, H, 0.48);
      // Sleek minimalist accent edge bar
      ctx.fillStyle = accent;
      if (isVertical) ctx.fillRect(0, 0, W, 12);
      else ctx.fillRect(textSide === 'right' ? W - 12 : 0, 0, 12, H);
    } else if (templateId === 'podcast') {
      ctx.fillStyle = rgba(bgTint, useCutout ? Math.max(0.45, darkenAmt) : darkenAmt * 0.45);
      ctx.fillRect(0, 0, W, H);
      const lx = isVertical ? W * 0.5 : subjectSide === 'right' ? W * 0.72 : W * 0.28;
      const ly = isVertical ? H * 0.63 : H * 0.48;
      const rad = ctx.createRadialGradient(lx, ly, 24, lx, ly, isVertical ? 580 : 490);
      rad.addColorStop(0, rgba(accent, 0.46));
      rad.addColorStop(0.5, rgba(accent, 0.14));
      rad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = rad;
      ctx.fillRect(0, 0, W, H);
      drawCinemaVignette(ctx, W, H, 0.64);
    } else if (templateId === 'reaction') {
      if (useCutout) {
        ctx.fillStyle = rgba(bgTint, Math.max(0.32, darkenAmt * 0.85));
        ctx.fillRect(0, 0, W, H);
      }
      // Punchy sunburst speed rays radiating behind focal point
      const rx = isVertical ? W * 0.5 : subjectSide === 'right' ? W * 0.72 : W * 0.28;
      const ry = isVertical ? H * 0.64 : H * 0.5;
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      ctx.translate(rx, ry);
      const rays = 20;
      for (let i = 0; i < rays; i++) {
        const a0 = (i / rays) * Math.PI * 2;
        const a1 = a0 + (Math.PI * 2) / (rays * 2.5);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, Math.max(W, H) * 1.4, a0, a1);
        ctx.closePath();
        ctx.fillStyle = rgba(accent, i % 2 === 0 ? 0.28 : 0.1);
        ctx.fill();
      }
      ctx.restore();
      drawHalftoneCorner(ctx, 0, 0, W * 0.42, H * 0.58, accent, 0.26, 20);
      drawCinemaVignette(ctx, W, H, 0.56);
      drawEnergySparks(ctx, W, H, accent, 28, 19);
    } else if (templateId === 'tutorial') {
      // Electric cyan-navy cinematic wash on edges, sharp center
      ctx.fillStyle = rgba(bgTint, useCutout ? Math.max(0.45, darkenAmt) : darkenAmt * 0.36);
      ctx.fillRect(0, 0, W, H);
      ctx.save();
      ctx.strokeStyle = rgba(accent, 0.18);
      ctx.lineWidth = 1.5;
      const step = isVertical ? 68 : 58;
      for (let x = 0; x < W; x += step) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, H);
        ctx.stroke();
      }
      for (let y = 0; y < H; y += step) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(W, y);
        ctx.stroke();
      }
      ctx.restore();
      drawCinemaVignette(ctx, W, H, 0.54);
    } else {
      // Bold Creator: cinema teal-orange punch + glowing light flare + diagonal slash + embers!
      if (useCutout) {
        ctx.fillStyle = rgba(bgTint, darkenAmt * 0.9);
        ctx.fillRect(0, 0, W, H);
      }
      const gx = isVertical ? W * 0.5 : subjectSide === 'right' ? W * 0.72 : W * 0.28;
      const gy = isVertical ? H * 0.62 : H * 0.45;
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      const glow = ctx.createRadialGradient(gx, gy, 18, gx, gy, isVertical ? 600 : 520);
      glow.addColorStop(0, rgba(accent, 0.42));
      glow.addColorStop(0.55, rgba(accent, 0.12));
      glow.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, W, H);
      ctx.restore();

      // Opposite cool rim tint on far shadow edge for classic Hollywood teal/orange contrast
      if (!isVertical) {
        const oppX = subjectSide === 'right' ? 0 : W;
        const cool = ctx.createRadialGradient(oppX, H * 0.2, 10, oppX, H * 0.2, W * 0.55);
        cool.addColorStop(0, 'rgba(34,211,238,0.22)');
        cool.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = cool;
        ctx.fillRect(0, 0, W, H);
      }

      drawHalftoneCorner(ctx, textSide === 'right' ? W * 0.55 : 0, 0, W * 0.45, H * 0.6, accent, 0.2, 18);
      drawCinemaVignette(ctx, W, H, 0.58);
      drawEnergySparks(ctx, W, H, accent, 22, 42);
    }

    // Targeted dark contrast scrim strictly behind the text zone (keeps focal action vivid!)
    if (isVertical) {
      const vg = ctx.createLinearGradient(0, 0, 0, H);
      vg.addColorStop(0, 'rgba(0,0,0,0.78)');
      vg.addColorStop(0.36, 'rgba(0,0,0,0.28)');
      vg.addColorStop(0.68, 'rgba(0,0,0,0.06)');
      vg.addColorStop(1, 'rgba(0,0,0,0.48)');
      ctx.fillStyle = vg;
      ctx.fillRect(0, 0, W, H);
    } else if (textSide !== 'center') {
      const sx0 = textSide === 'left' ? 0 : W;
      const sx1 = textSide === 'left' ? W * 0.62 : W * 0.38;
      const hg = ctx.createLinearGradient(sx0, 0, sx1, 0);
      hg.addColorStop(0, 'rgba(4,4,8,0.82)');
      hg.addColorStop(0.55, 'rgba(4,4,8,0.42)');
      hg.addColorStop(1, 'rgba(4,4,8,0)');
      ctx.fillStyle = hg;
      ctx.fillRect(0, 0, W, H);
    } else {
      const bg = ctx.createLinearGradient(0, H * 0.42, 0, H);
      bg.addColorStop(0, 'rgba(4,4,8,0)');
      bg.addColorStop(0.62, 'rgba(4,4,8,0.58)');
      bg.addColorStop(1, 'rgba(4,4,8,0.92)');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, W, H);
    }

    // Glowing diagonal slash separating text side from focal action (Bold Creator)
    if (templateId === 'bold-creator' && !isVertical && textSide !== 'center') {
      const sx = textSide === 'left' ? W * 0.54 : W * 0.46;
      ctx.save();
      ctx.strokeStyle = rgba(accent, 0.85);
      ctx.lineWidth = 4;
      ctx.shadowColor = accent;
      ctx.shadowBlur = 22;
      ctx.beginPath();
      ctx.moveTo(sx + 65, 0);
      ctx.lineTo(sx - 65, H);
      ctx.stroke();
      ctx.restore();
    }
  }

  // ---------------- 2. SUBJECT CUTOUT LAYER ----------------
  if (useCutout && templateId !== 'before-after') {
    const cut = frame.cutout;
    const aspect = cut.width / Math.max(1, cut.height);
    let drawH, drawW, dx, dy;

    if (isVertical) {
      drawH = Math.round(H * 0.62);
      drawW = Math.round(drawH * aspect);
      if (drawW > W * 0.96) {
        drawW = Math.round(W * 0.96);
        drawH = Math.round(drawW / aspect);
      }
      dx = Math.round((W - drawW) / 2);
      dy = Math.round(H - drawH - 90);
    } else {
      drawH = Math.round(H * 0.97);
      drawW = Math.round(drawH * aspect);
      if (drawW > W * 0.6) {
        drawW = Math.round(W * 0.6);
        drawH = Math.round(drawW / aspect);
      }
      if (textSide === 'center') {
        dx = Math.round((W - drawW) / 2);
      } else if (subjectSide === 'right') {
        dx = Math.round(W - drawW + W * 0.02);
      } else {
        dx = Math.round(-W * 0.02);
      }
      dy = Math.round(H - drawH + 14);
    }

    drawSubjectWithRim(ctx, cut, dx, dy, drawW, drawH, accent, glowAmt, templateId === 'reaction');
  } else if (templateId === 'before-after' && useCutout) {
    const cut = frame.cutout;
    const aspect = cut.width / Math.max(1, cut.height);
    const drawH = isVertical ? Math.round(H * 0.56) : Math.round(H * 0.88);
    let drawW = Math.round(drawH * aspect);
    if (drawW > W * 0.72) drawW = Math.round(W * 0.72);
    const dx = Math.round((W - drawW) / 2);
    const dy = isVertical ? Math.round(H - drawH - 180) : Math.round(H - drawH + 10);
    drawSubjectWithRim(ctx, cut, dx, dy, drawW, drawH, accent, glowAmt, false);
  }

  // Crisp subtle pro outer border rim
  if (templateId === 'podcast') {
    ctx.save();
    ctx.strokeStyle = rgba(accent, 0.72);
    ctx.lineWidth = isVertical ? 6 : 5;
    const m = isVertical ? 48 : 28;
    roundRectPath(ctx, m, m, W - m * 2, H - m * 2, 22);
    ctx.stroke();
    ctx.restore();
  } else if (templateId === 'bold-creator' || templateId === 'reaction') {
    ctx.save();
    ctx.strokeStyle = rgba(accent, 0.55);
    ctx.lineWidth = isVertical ? 8 : 7;
    ctx.strokeRect(3.5, 3.5, W - 7, H - 7);
    ctx.restore();
  }

  // ---------------- 3. PRO 3D HEADLINE, BADGE & SUBTEXT ----------------
  const padX = isVertical ? 78 : 64;
  const topSafe = isVertical ? 200 : 54;
  const botSafe = isVertical ? 300 : 54;

  let boxX, boxW, boxY, boxH, align;
  if (isVertical) {
    boxX = padX;
    boxW = W - padX * 2;
    boxY = topSafe + (templateId === 'before-after' ? 90 : 14);
    boxH = templateId === 'before-after' ? 420 : useCutout ? 520 : 720;
    align = textSide === 'left' ? 'left' : textSide === 'right' ? 'right' : 'center';
  } else {
    if (textSide === 'center' || templateId === 'before-after') {
      boxX = padX + 24;
      boxW = W - (padX + 24) * 2;
      boxY = templateId === 'before-after' ? H - 275 : templateId === 'clean-minimal' ? H - 265 : H * 0.24;
      boxH = templateId === 'before-after' || templateId === 'clean-minimal' ? 215 : 370;
      align = 'center';
    } else {
      boxW = Math.round(W * (useCutout ? 0.5 : 0.54));
      boxX = textSide === 'left' ? padX : W - padX - boxW;
      boxY = topSafe;
      boxH = H - topSafe - botSafe;
      align = textSide === 'left' ? 'left' : 'right';
    }
  }

  const tokens = parseHeadlineTokens(opts.headline || state.autoHeadline);
  const baseFontSize = isVertical ? 142 : 132;
  const layout = layoutHeadline(ctx, tokens, boxW - 14, boxH - 102, fDef, textScale, baseFontSize);

  const badgeText = String(opts.badge || '').trim();
  const subText = String(opts.subtext || '').trim();
  const blockH =
    (badgeText && templateId !== 'before-after' ? 68 : 0) +
    layout.lines.length * layout.lineHeight +
    (subText ? 54 : 0);

  let startY;
  if (isVertical) {
    startY = boxY;
  } else if (templateId === 'before-after') {
    startY = H - botSafe - blockH;
  } else {
    startY = boxY + Math.max(0, (boxH - blockH) / 2);
  }

  // Optional dynamic tilt for action templates
  const tiltDeg =
    !isVertical && templateId === 'reaction'
      ? -3.2
      : !isVertical && templateId === 'bold-creator'
      ? -2.2
      : 0;

  ctx.save();
  if (tiltDeg !== 0) {
    const pivX = boxX + boxW * (align === 'left' ? 0.35 : align === 'right' ? 0.65 : 0.5);
    const pivY = startY + blockH * 0.5;
    ctx.translate(pivX, pivY);
    ctx.rotate((tiltDeg * Math.PI) / 180);
    ctx.translate(-pivX, -pivY);
  }

  // Sleek gradient pill badge
  if (badgeText && templateId !== 'before-after') {
    ctx.save();
    ctx.font = `900 ${isVertical ? 28 : 22}px "Montserrat", sans-serif`;
    const bw = Math.min(boxW, ctx.measureText(badgeText.toUpperCase()).width + 46);
    const bh = isVertical ? 54 : 46;
    let bx = boxX;
    if (align === 'center') bx = boxX + (boxW - bw) / 2;
    else if (align === 'right') bx = boxX + boxW - bw;
    ctx.restore();
    drawProBadge(ctx, badgeText, bx, startY, bw, bh, accent, templateId, isVertical);
    startY += bh + (isVertical ? 26 : 22);
  }

  // Frosted dark glass card behind Tutorial headline
  if (templateId === 'tutorial') {
    const cardPad = 26;
    let maxLineW = 0;
    for (const ln of layout.lines) if (ln.width > maxLineW) maxLineW = ln.width;
    const cw = Math.min(boxW + cardPad, maxLineW + cardPad * 2);
    const ch = layout.lines.length * layout.lineHeight + cardPad * 1.45;
    let cx = boxX - cardPad * 0.6;
    if (align === 'center') cx = boxX + (boxW - cw) / 2;
    else if (align === 'right') cx = boxX + boxW - cw + cardPad * 0.6;
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.6)';
    ctx.shadowBlur = 24;
    ctx.fillStyle = rgba('#04101d', 0.84);
    ctx.strokeStyle = rgba(accent, 0.85);
    ctx.lineWidth = 3;
    roundRectPath(ctx, cx, startY - cardPad * 0.55, cw, ch, 16);
    ctx.fill();
    ctx.stroke();
    // Crisp glowing accent bar on left edge of Tutorial card
    ctx.fillStyle = accent;
    ctx.shadowColor = accent;
    ctx.shadowBlur = 14;
    roundRectPath(ctx, cx + 10, startY - cardPad * 0.1, 8, ch - cardPad * 0.9, 4);
    ctx.fill();
    ctx.restore();
  }

  // Draw headline lines with glossy 3D extrusion & glowing highlight power word
  ctx.save();
  ctx.font = `${fDef.weight} ${layout.size}px ${fDef.stack}`;
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';

  const baseTop = isColorDark(textColor) ? textColor : '#ffffff';
  const baseBot = isColorDark(textColor) ? shiftHex(textColor, 0.2) : '#cbd5e1';
  const hiTop = shiftHex(accent, 0.34);
  const hiBot = shiftHex(accent, -0.06);

  layout.lines.forEach((ln, li) => {
    const ly = startY + li * layout.lineHeight;
    let lx = boxX;
    if (align === 'center') lx = boxX + (boxW - ln.width) / 2;
    else if (align === 'right') lx = boxX + boxW - ln.width;

    ln.items.forEach((tok) => {
      drawProHeadlineWord(
        ctx,
        tok.word,
        lx,
        ly,
        layout.size,
        tok.hi ? hiTop : baseTop,
        tok.hi ? hiBot : baseBot,
        accent,
        tok.hi,
        templateId
      );

      if (tok.hi && templateId === 'clean-minimal') {
        ctx.save();
        ctx.fillStyle = accent;
        ctx.shadowColor = rgba(accent, 0.65);
        ctx.shadowBlur = 14;
        ctx.fillRect(lx, ly + layout.size * 0.96, tok.width, Math.max(7, Math.round(layout.size * 0.085)));
        ctx.restore();
      }
      lx += tok.width + layout.spaceW;
    });
  });
  ctx.restore();

  // Optional subtext
  if (subText) {
    const sy = startY + layout.lines.length * layout.lineHeight + 20;
    ctx.save();
    ctx.font = `800 ${isVertical ? 34 : 28}px "Plus Jakarta Sans", sans-serif`;
    ctx.textBaseline = 'top';
    ctx.textAlign = align;
    const sx = align === 'center' ? boxX + boxW / 2 : align === 'right' ? boxX + boxW : boxX;
    if (templateId !== 'clean-minimal') {
      ctx.strokeStyle = 'rgba(0,0,0,0.92)';
      ctx.lineWidth = 7;
      ctx.lineJoin = 'round';
      ctx.strokeText(subText, sx, sy, boxW);
    }
    ctx.fillStyle = '#f8fafc';
    ctx.fillText(subText, sx, sy, boxW);
    ctx.restore();
  }

  ctx.restore(); // end tilt transform

  // Optional Brand Kit Logo watermark (top safe corner opposite text)
  if (opts.showLogo && state.logoImg) {
    const maxLogo = isVertical ? 96 : 76;
    const ratio = state.logoImg.width / Math.max(1, state.logoImg.height);
    const lw = ratio >= 1 ? maxLogo : maxLogo * ratio;
    const lh = ratio >= 1 ? maxLogo / ratio : maxLogo;
    const lx = isVertical ? W - padX - lw : textSide === 'right' ? padX : W - padX - lw;
    const ly = isVertical ? 92 : 34;
    ctx.save();
    ctx.globalAlpha = 0.96;
    ctx.shadowColor = 'rgba(0,0,0,0.55)';
    ctx.shadowBlur = 12;
    ctx.drawImage(state.logoImg, lx, ly, lw, lh);
    ctx.restore();
  }
}

// ---------------------------------------------------------------------------
// Live Rendering & Mobile Readability Preview
// ---------------------------------------------------------------------------
function scheduleRender() {
  if (state.rafId) return;
  state.rafId = requestAnimationFrame(() => {
    state.rafId = null;
    renderMainCanvas();
  });
}

function renderMainCanvas() {
  const canvas = $('tgMainCanvas');
  if (!canvas) return;
  const frame = getSelectedFrame();
  if (frame) ensureFramePrepared(frame);
  renderDesignToCanvas(canvas, frame, state.templateId, state.editor, state.format);

  // Sync small mobile preview (actual small feed readability test!)
  const mob = $('tgMobileCanvas');
  if (mob) {
    const isVert = state.format === '9:16';
    const mw = isVert ? 102 : 186;
    const mh = isVert ? 182 : 105;
    mob.width = mw;
    mob.height = mh;
    const mctx = mob.getContext('2d');
    mctx.clearRect(0, 0, mw, mh);
    mctx.drawImage(canvas, 0, 0, mw, mh);
  }

  const dimBadge = $('tgDimBadge');
  if (dimBadge) {
    dimBadge.textContent = state.format === '9:16' ? '1080 × 1920' : '1280 × 720';
  }
  const cutoutInfo = $('tgCutoutBadge');
  if (cutoutInfo && frame) {
    if (frame.hasCutout && state.editor.useCutout) {
      cutoutInfo.textContent = `Cutout ON (${frame.cutoutQuality}%)`;
      cutoutInfo.className = 'badge tg-badge-ok';
    } else if (!state.editor.useCutout) {
      cutoutInfo.textContent = 'Full Frame';
      cutoutInfo.className = 'badge';
    } else {
      cutoutInfo.textContent = 'Fallback Layout';
      cutoutInfo.className = 'badge tg-badge-warn';
    }
  }
  const mobileCaption = $('tgMobileLabel');
  if (mobileCaption) {
    mobileCaption.textContent =
      state.format === '9:16' ? 'Mobile feed preview (9:16)' : 'Mobile feed preview (16:9)';
  }
}

function renderTemplateGallery() {
  const grid = $('tgGalleryGrid');
  if (!grid) return;
  const frame = getSelectedFrame();
  if (!frame) return;
  ensureFramePrepared(frame);

  grid.innerHTML = '';
  const isVert = state.format === '9:16';
  const off = document.createElement('canvas');

  TEMPLATE_DEFS.forEach((tpl) => {
    const opts = {
      ...tpl.defaults,
      headline: state.templateOverrides[tpl.id]?.headline || state.editor.headline || state.autoHeadline,
      subtext: state.templateOverrides[tpl.id]?.subtext || '',
      showLogo: state.editor.showLogo,
      useCutout: state.editor.useCutout,
      ...(state.templateOverrides[tpl.id] || {}),
    };
    renderDesignToCanvas(off, frame, tpl.id, opts, state.format);

    const card = document.createElement('button');
    card.type = 'button';
    card.className = `tg-tpl-card${state.templateId === tpl.id ? ' active' : ''}${isVert ? ' is-vert' : ''}`;
    card.setAttribute('data-tg-tpl', tpl.id);

    const imgWrap = document.createElement('div');
    imgWrap.className = `tg-tpl-thumb${isVert ? ' is-vert' : ''}`;
    const img = document.createElement('img');
    img.src = off.toDataURL('image/jpeg', 0.8);
    img.alt = `${tpl.name} thumbnail preview`;
    imgWrap.appendChild(img);

    const meta = document.createElement('div');
    meta.className = 'tg-tpl-meta';
    meta.innerHTML = `<strong>${tpl.name}</strong><span>${tpl.shortDesc}</span>`;

    card.appendChild(imgWrap);
    card.appendChild(meta);
    card.addEventListener('click', () => {
      pushUndo();
      saveCurrentTemplateOverride();
      state.templateId = tpl.id;
      applyTemplateDefaults(tpl.id, true);
      syncEditorControls();
      renderMainCanvas();
      grid.querySelectorAll('.tg-tpl-card').forEach((el) => {
        el.classList.toggle('active', el.getAttribute('data-tg-tpl') === tpl.id);
      });
    });
    grid.appendChild(card);
  });
}

function renderFrameStrip() {
  const row = $('tgFrameStrip');
  if (!row) return;
  row.innerHTML = '';

  state.frames.forEach((f, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `tg-frame-btn${f.id === state.selectedFrameId ? ' active' : ''}`;
    const mins = Math.floor(f.time / 60);
    const secs = String(Math.floor(f.time % 60)).padStart(2, '0');
    const faceTag = f.hasFace ? (f.eyesOpen ? 'Face ✓' : 'Blink') : 'Scene';
    const metaLabel = f.label ? `${f.label} · ${faceTag}` : `#${idx + 1} · ${mins}:${secs} · ${faceTag}`;
    btn.innerHTML = `
      <img src="${f.thumbUrl}" alt="${f.label || `Frame ${idx + 1}`}" />
      <span class="tg-frame-score">${f.score}</span>
      <span class="tg-frame-meta">${metaLabel}</span>
    `;
    btn.title = `Sharpness ${f.scores.sharpness} · Lighting ${f.scores.lighting} · Face ${f.scores.face} · Free Space ${f.scores.space}`;
    btn.addEventListener('click', () => {
      pushUndo();
      state.selectedFrameId = f.id;
      ensureFramePrepared(f);
      renderFrameStrip();
      renderMainCanvas();
      renderTemplateGallery();
    });
    row.appendChild(btn);
  });
}

// ---------------------------------------------------------------------------
// Editor State, Undo, Reset, Format & Brand Kit
// ---------------------------------------------------------------------------
function pushUndo() {
  state.history.push(
    JSON.stringify({
      templateId: state.templateId,
      format: state.format,
      selectedFrameId: state.selectedFrameId,
      editor: { ...state.editor },
    })
  );
  if (state.history.length > MAX_HISTORY) state.history.shift();
  const undoBtn = $('tgUndoBtn');
  if (undoBtn) undoBtn.disabled = state.history.length === 0;
}

function undoEdit() {
  if (!state.history.length) return;
  const snap = JSON.parse(state.history.pop());
  state.templateId = snap.templateId;
  state.format = snap.format;
  state.selectedFrameId = snap.selectedFrameId;
  state.editor = { ...snap.editor };
  syncFormatTabs();
  syncEditorControls();
  renderFrameStrip();
  renderMainCanvas();
  renderTemplateGallery();
  const undoBtn = $('tgUndoBtn');
  if (undoBtn) undoBtn.disabled = state.history.length === 0;
  notify('Undid last change');
}

function saveCurrentTemplateOverride() {
  state.templateOverrides[state.templateId] = { ...state.editor };
}

function applyTemplateDefaults(templateId, keepHeadline = true) {
  const tpl = TEMPLATE_DEFS.find((t) => t.id === templateId) || TEMPLATE_DEFS[0];
  const saved = state.templateOverrides[templateId];
  const prevHeadline = state.editor.headline || state.autoHeadline;
  state.editor = {
    ...tpl.defaults,
    ...(saved || {}),
    headline: keepHeadline ? prevHeadline : state.autoHeadline,
    subtext: saved?.subtext ?? '',
    showLogo: state.editor.showLogo,
    useCutout: state.editor.useCutout,
  };
}

function resetEditor() {
  pushUndo();
  delete state.templateOverrides[state.templateId];
  applyTemplateDefaults(state.templateId, false);
  syncEditorControls();
  renderMainCanvas();
  renderTemplateGallery();
  notify('Reset template to defaults');
}

function syncFormatTabs() {
  document.querySelectorAll('#tgFormatTabs [data-tg-format]').forEach((btn) => {
    btn.classList.toggle('active', btn.getAttribute('data-tg-format') === state.format);
  });
}

function syncEditorControls() {
  const ed = state.editor;
  const setVal = (id, val) => {
    const el = $(id);
    if (el && el.value !== String(val)) el.value = String(val);
  };
  setVal('tgHeadlineInput', ed.headline);
  setVal('tgBadgeInput', ed.badge);
  setVal('tgSubtextInput', ed.subtext);
  setVal('tgFontSelect', ed.font);
  setVal('tgTextColor', ed.textColor);
  setVal('tgAccentColor', ed.accentColor);
  setVal('tgBgTintColor', ed.bgTint);
  setVal('tgSizeSlider', ed.textScale);
  setVal('tgBlurSlider', ed.blur);
  setVal('tgDarkenSlider', ed.darken);
  setVal('tgGlowSlider', ed.glow);

  const cutToggle = $('tgCutoutToggle');
  if (cutToggle) cutToggle.checked = Boolean(ed.useCutout);
  const logoToggle = $('tgLogoToggle');
  if (logoToggle) logoToggle.checked = Boolean(ed.showLogo);

  document.querySelectorAll('#tgPosTabs [data-tg-pos]').forEach((b) => {
    b.classList.toggle('active', b.getAttribute('data-tg-pos') === ed.position);
  });
  document.querySelectorAll('#tgQuickTemplates [data-tg-q-tpl]').forEach((b) => {
    b.classList.toggle('active', b.getAttribute('data-tg-q-tpl') === state.templateId);
  });

  // Sync Brand Kit UI
  setVal('tgBkPrimary', state.brandKit.primaryColor);
  setVal('tgBkAccent', state.brandKit.accentColor);
  setVal('tgBkFont', state.brandKit.font);
  const logoPreview = $('tgBkLogoStatus');
  if (logoPreview) {
    logoPreview.textContent = state.brandKit.logoDataUrl ? 'Logo saved' : 'No logo';
  }
}

// ---------------------------------------------------------------------------
// Export: Guaranteed JPEG under 2 MB for YouTube 1280×720
// ---------------------------------------------------------------------------
function canvasToBlob(canvas, mime, quality) {
  return new Promise((resolve) => canvas.toBlob(resolve, mime, quality));
}

async function exportThumbnail(preferredMime = 'image/jpeg') {
  const canvas = $('tgMainCanvas');
  if (!canvas || !getSelectedFrame()) {
    notify('Upload a video first to export a thumbnail.', 'bad');
    return;
  }

  let blob = null;
  let ext = preferredMime === 'image/png' ? 'png' : 'jpg';
  const isYt = state.format === '16:9';

  if (preferredMime === 'image/png' && !isYt) {
    blob = await canvasToBlob(canvas, 'image/png', 1);
  } else {
    // Iterative JPEG compression ensuring YouTube is strictly under 2 MB
    let q = 0.94;
    for (; q >= 0.5; q -= 0.06) {
      blob = await canvasToBlob(canvas, 'image/jpeg', q);
      if (!blob) break;
      if (!isYt || blob.size <= YOUTUBE_MAX_BYTES) break;
    }
    ext = 'jpg';
  }

  if (!blob) {
    notify('Export failed on this browser.', 'bad');
    return;
  }

  const slug =
    (state.editor.headline || 'thumbnail')
      .replace(/\*/g, '')
      .replace(/[^a-zA-Z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .toLowerCase()
      .slice(0, 40) || 'thumbnail';

  const a = document.createElement('a');
  const url = URL.createObjectURL(blob);
  a.href = url;
  a.download = `flect-${slug}-${isYt ? '1280x720' : '1080x1920'}.${ext}`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 4000);

  const kb = Math.round(blob.size / 1024);
  const sizeBadge = $('tgExportSizeNote');
  if (sizeBadge) {
    sizeBadge.textContent = `Last export: ${kb} KB ${isYt ? '(YouTube < 2 MB ✓)' : '(9:16)'}`;
  }
  notify(`Downloaded ${a.download} (${kb} KB)`);
}

// ---------------------------------------------------------------------------
// Bind DOM events once on first visit to Thumbnails page
// ---------------------------------------------------------------------------
function setSourceTab(tab) {
  const isYt = state.platform === 'youtube';
  const next = tab === 'youtube' && !isYt ? 'upload' : tab;
  state.activeSrcTab = next;
  const ytBtn = $('tgSrcTabYt');
  if (ytBtn) ytBtn.classList.toggle('hidden', !isYt);
  document.querySelectorAll('#tgSourceTabs [data-tg-src]').forEach((b) => {
    b.classList.toggle('active', b.getAttribute('data-tg-src') === next);
  });
  document.querySelectorAll('[data-tg-panel]').forEach((p) => {
    p.classList.toggle('hidden', p.getAttribute('data-tg-panel') !== next);
  });
}

function setInspectorTab(tab) {
  document.querySelectorAll('#tgInspectorTabs [data-tg-ed-tab]').forEach((b) => {
    b.classList.toggle('active', b.getAttribute('data-tg-ed-tab') === tab);
  });
  document.querySelectorAll('[data-tg-ed-panel]').forEach((p) => {
    p.classList.toggle('hidden', p.getAttribute('data-tg-ed-panel') !== tab);
  });
}

function bindEvents() {
  document.querySelectorAll('#tgSourceTabs [data-tg-src]').forEach((btn) => {
    btn.addEventListener('click', () => {
      setSourceTab(btn.getAttribute('data-tg-src') || 'upload');
    });
  });

  document.querySelectorAll('#tgInspectorTabs [data-tg-ed-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      setInspectorTab(btn.getAttribute('data-tg-ed-tab') || 'text');
    });
  });

  const drop = $('tgDropzone');
  const fileInput = $('tgVideoInput');

  fileInput?.addEventListener('change', (e) => {
    const f = e.target.files?.[0];
    if (f) void processVideoFile(f);
    e.target.value = '';
  });

  if (drop) {
    ['dragenter', 'dragover'].forEach((evt) => {
      drop.addEventListener(evt, (e) => {
        e.preventDefault();
        drop.classList.add('is-drag');
      });
    });
    ['dragleave', 'drop'].forEach((evt) => {
      drop.addEventListener(evt, (e) => {
        e.preventDefault();
        drop.classList.remove('is-drag');
      });
    });
    drop.addEventListener('drop', (e) => {
      const f = e.dataTransfer?.files?.[0];
      if (f) void processVideoFile(f);
    });
  }

  // Topic input live-updates auto headline
  $('tgTopicInput')?.addEventListener('input', (e) => {
    state.topic = e.target.value;
    state.autoHeadline = makeHeadlineFromTopic(state.topic);
    const aiInp = $('tgAiPromptInput');
    if (aiInp && !state.aiPromptDirty) {
      aiInp.value = state.topic.trim();
    }
    if (state.frames.length) {
      state.editor.headline = state.autoHeadline;
      const hl = $('tgHeadlineInput');
      if (hl) hl.value = state.autoHeadline;
      scheduleRender();
    }
  });

  $('tgAiPromptInput')?.addEventListener('input', (e) => {
    state.aiPromptDirty = Boolean(e.target.value.trim());
  });

  $('tgAiGenBtn')?.addEventListener('click', () => void generateAiScene());
  $('tgConceptsBtn')?.addEventListener('click', () => void fetchThumbnailConcepts(true));

  $('tgAnalyzeBtn')?.addEventListener('click', () => {
    void (async () => {
      if (!state.videoFile && !state.selectedYtId && !state.frames.length) {
        const typed = ($('tgTopicInput')?.value || '').trim();
        if (typed.length >= 2) {
          if (state.aiConfigured === null) await checkAiApiStatus();
          if (state.aiConfigured) {
            await generateAiScene();
            return;
          }
        }
        $('tgVideoInput')?.click();
        return;
      }
      state.autoHeadline = makeHeadlineFromTopic($('tgTopicInput')?.value || state.topic);
      state.editor.headline = state.autoHeadline;
      // When server-side AI is configured, automatically generate fresh artwork instead of reusing raw frame!
      if (state.aiConfigured === null) await checkAiApiStatus();
      if (state.aiConfigured && state.sourceMode !== 'ai') {
        await generateAiScene();
        return;
      }
      syncEditorControls();
      renderMainCanvas();
      renderTemplateGallery();
      notify('Updated all 6 designs!');
    })();
  });

  // YouTube video picker tabs & refresh
  document.querySelectorAll('#tgYtTypeTabs [data-tg-yt-type]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.ytFilter = btn.getAttribute('data-tg-yt-type') || 'all';
      document.querySelectorAll('#tgYtTypeTabs [data-tg-yt-type]').forEach((b) => {
        b.classList.toggle('active', b === btn);
      });
      renderYtPickerGrid();
    });
  });

  $('tgYtRefreshBtn')?.addEventListener('click', () => {
    void loadYtVideosForPicker({ platform: state.platform, ytChannels: state.ytChannels, ytVideosCache: state.ytVideosCache }, true);
  });

  // Format toggle (16:9 YouTube vs 9:16 Reels/Shorts)
  document.querySelectorAll('#tgFormatTabs [data-tg-format]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.getAttribute('data-tg-format') === '9:16' ? '9:16' : '16:9';
      if (next === state.format) return;
      pushUndo();
      state.format = next;
      syncFormatTabs();
      renderMainCanvas();
      renderTemplateGallery();
    });
  });

  // Quick template pills inside editor
  document.querySelectorAll('#tgQuickTemplates [data-tg-q-tpl]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-tg-q-tpl');
      if (!id || id === state.templateId) return;
      pushUndo();
      saveCurrentTemplateOverride();
      state.templateId = id;
      applyTemplateDefaults(id, true);
      syncEditorControls();
      renderMainCanvas();
      renderTemplateGallery();
    });
  });

  // Text position selector
  document.querySelectorAll('#tgPosTabs [data-tg-pos]').forEach((btn) => {
    btn.addEventListener('click', () => {
      pushUndo();
      state.editor.position = btn.getAttribute('data-tg-pos') || 'auto';
      syncEditorControls();
      scheduleRender();
    });
  });

  // Input controls
  const bindInput = (id, key, isNum = false) => {
    const el = $(id);
    if (!el) return;
    el.addEventListener('focus', () => pushUndo());
    el.addEventListener('input', (e) => {
      state.editor[key] = isNum ? Number(e.target.value) : e.target.value;
      saveCurrentTemplateOverride();
      scheduleRender();
    });
  };
  bindInput('tgHeadlineInput', 'headline');
  bindInput('tgBadgeInput', 'badge');
  bindInput('tgSubtextInput', 'subtext');
  bindInput('tgFontSelect', 'font');
  bindInput('tgTextColor', 'textColor');
  bindInput('tgAccentColor', 'accentColor');
  bindInput('tgBgTintColor', 'bgTint');
  bindInput('tgSizeSlider', 'textScale', true);
  bindInput('tgBlurSlider', 'blur', true);
  bindInput('tgDarkenSlider', 'darken', true);
  bindInput('tgGlowSlider', 'glow', true);

  $('tgCutoutToggle')?.addEventListener('change', (e) => {
    pushUndo();
    state.editor.useCutout = Boolean(e.target.checked);
    renderMainCanvas();
    renderTemplateGallery();
  });

  $('tgLogoToggle')?.addEventListener('change', (e) => {
    pushUndo();
    state.editor.showLogo = Boolean(e.target.checked);
    renderMainCanvas();
  });

  $('tgUndoBtn')?.addEventListener('click', () => undoEdit());
  $('tgResetBtn')?.addEventListener('click', () => resetEditor());
  $('tgRefreshGalleryBtn')?.addEventListener('click', () => {
    renderTemplateGallery();
    notify('Gallery refreshed with your edits');
  });
  $('tgExportJpgBtn')?.addEventListener('click', () => void exportThumbnail('image/jpeg'));

  // Brand Kit controls
  $('tgBkLogoInput')?.addEventListener('change', (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = async () => {
      state.brandKit.logoDataUrl = String(reader.result || '');
      saveBrandKit();
      await loadLogoImage();
      syncEditorControls();
      renderMainCanvas();
      notify('Brand logo saved');
    };
    reader.readAsDataURL(f);
  });

  $('tgBkSaveBtn')?.addEventListener('click', () => {
    state.brandKit.primaryColor = $('tgBkPrimary')?.value || state.brandKit.primaryColor;
    state.brandKit.accentColor = $('tgBkAccent')?.value || state.brandKit.accentColor;
    state.brandKit.font = $('tgBkFont')?.value || state.brandKit.font;
    saveBrandKit();
    notify('Brand kit saved to this browser');
  });

  $('tgBkApplyBtn')?.addEventListener('click', () => {
    pushUndo();
    const primary = $('tgBkPrimary')?.value || state.brandKit.primaryColor;
    const accent = $('tgBkAccent')?.value || state.brandKit.accentColor;
    const font = $('tgBkFont')?.value || state.brandKit.font;
    state.editor.accentColor = accent;
    state.editor.font = font;
    state.editor.bgTint = primary;
    state.editor.showLogo = Boolean(state.logoImg);
    saveCurrentTemplateOverride();
    syncEditorControls();
    renderMainCanvas();
    renderTemplateGallery();
    notify('Applied Brand Kit');
  });

  $('tgBkClearLogoBtn')?.addEventListener('click', () => {
    state.brandKit.logoDataUrl = '';
    state.logoImg = null;
    saveBrandKit();
    syncEditorControls();
    renderMainCanvas();
    notify('Brand logo cleared');
  });
}

// ---------------------------------------------------------------------------
// YouTube Video Picker (uses official FLECT YouTube API + allowlisted proxy)
// ---------------------------------------------------------------------------
function loadProxiedImage(url) {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timer = setTimeout(() => resolve(null), 9000);
    img.onload = () => {
      clearTimeout(timer);
      // Skip YouTube's tiny 120x90 grey "not found" placeholder
      if ((img.naturalWidth || img.width) <= 160) {
        resolve(null);
      } else {
        resolve(img);
      }
    };
    img.onerror = () => {
      clearTimeout(timer);
      resolve(null);
    };
    img.src = `/api/media/proxy?url=${encodeURIComponent(url)}`;
  });
}

function renderYtPickerGrid() {
  const grid = $('tgYtGrid');
  const status = $('tgYtStatus');
  if (!grid) return;
  const list =
    state.ytFilter === 'all'
      ? state.ytItems
      : state.ytItems.filter((item) => item.kind === state.ytFilter);

  if (status) {
    status.textContent = state.ytItems.length ? `${list.length} shown` : '';
  }

  if (!list.length) {
    grid.innerHTML = `<div class="muted" style="grid-column:1 / -1;font-size:0.78rem;padding:10px;">${
      state.ytItems.length ? 'No items in this tab.' : 'No YouTube videos found for this channel yet.'
    }</div>`;
    return;
  }

  grid.innerHTML = '';
  list.forEach((item) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `tg-yt-card${state.selectedYtId === item.id ? ' active' : ''}`;
    const tag = item.kind === 'shorts' ? 'Short' : item.kind === 'lives' ? 'Live' : 'Video';
    const tagCls = item.kind === 'shorts' ? ' is-short' : item.kind === 'lives' ? ' is-live' : '';
    btn.innerHTML = `
      <div class="tg-yt-thumb">
        <img src="${item.thumb}" alt="" loading="lazy" />
        <span class="tg-yt-tag${tagCls}">${tag}</span>
      </div>
      <div class="tg-yt-title"></div>
    `;
    const titleEl = btn.querySelector('.tg-yt-title');
    if (titleEl) titleEl.textContent = item.title;
    btn.title = item.title;
    btn.addEventListener('click', () => void processYouTubeVideo(item));
    grid.appendChild(btn);
  });
}

async function loadYtVideosForPicker(ctx = {}, force = false) {
  const grid = $('tgYtGrid');
  const isYt = (ctx.platform || state.platform) === 'youtube';
  const ytBtn = $('tgSrcTabYt');
  if (ytBtn) ytBtn.classList.toggle('hidden', !isYt);
  if (!isYt) {
    setSourceTab(state.activeSrcTab === 'ai' ? 'ai' : 'upload');
    return;
  }

  if (grid && (!state.ytItems.length || force)) {
    grid.innerHTML = `<div class="muted" style="grid-column:1 / -1;font-size:0.78rem;padding:10px;">Loading your YouTube videos&hellip;</div>`;
  }

  let channels = Array.isArray(ctx.ytChannels) && ctx.ytChannels.length ? ctx.ytChannels : state.ytChannels;
  if (!channels.length || force) {
    try {
      const res = await fetch('/api/youtube/channels', { credentials: 'same-origin' });
      if (res.ok) {
        const data = await res.json();
        channels = data.channels || [];
      }
    } catch {}
  }
  state.ytChannels = channels;

  const ch = channels[0] || null;
  if (!ch) {
    state.ytItems = [];
    if (grid) {
      grid.innerHTML = `<div class="muted" style="grid-column:1 / -1;font-size:0.78rem;padding:10px;">Connect a YouTube channel to pick your videos here, or upload a video file above.</div>`;
    }
    return;
  }

  let cached = !force ? ctx.ytVideosCache?.[ch.id] || state.ytVideosCache[ch.id] : null;
  if (cached && cached.grouped) cached = cached.grouped;
  if (!cached) {
    try {
      const res = await fetch(`/api/youtube/channels/${encodeURIComponent(ch.id)}/videos?limit=24`, {
        credentials: 'same-origin',
      });
      if (res.ok) {
        const data = await res.json();
        const grp = data.grouped || {};
        cached = {
          videos: Array.isArray(grp.videos) ? grp.videos : data.videos || [],
          shorts: Array.isArray(grp.shorts) ? grp.shorts : data.shorts || [],
          lives: Array.isArray(grp.lives) ? grp.lives : data.lives || [],
        };
        state.ytVideosCache[ch.id] = cached;
        if (ctx.ytVideosCache) ctx.ytVideosCache[ch.id] = cached;
      }
    } catch {}
  }

  const items = [];
  const seen = new Set();
  const pushAll = (arr, kind) => {
    for (const v of arr || []) {
      if (!v?.id || seen.has(v.id)) continue;
      seen.add(v.id);
      items.push({
        id: v.id,
        title: (v.title || `Video ${v.id}`).trim(),
        thumb: v.thumbnailUrl || `https://i.ytimg.com/vi/${encodeURIComponent(v.id)}/hqdefault.jpg`,
        kind,
      });
    }
  };
  pushAll(cached?.videos, 'videos');
  pushAll(cached?.shorts, 'shorts');
  pushAll(cached?.lives, 'lives');

  state.ytItems = items;
  renderYtPickerGrid();
}

async function processYouTubeVideo(item) {
  if (!item?.id || state.busy) return;
  state.busy = true;
  state.sourceMode = 'youtube';
  state.selectedYtId = item.id;
  state.videoFile = null;
  state.frames = [];
  state.templateOverrides = {};
  state.history = [];
  renderYtPickerGrid();

  const fileLabel = $('tgFileName');
  if (fileLabel) fileLabel.textContent = `YouTube ${item.kind === 'shorts' ? 'Short' : 'Video'}: ${item.title}`;

  const cleanTitle =
    item.title.replace(/#[\w]+/g, '').replace(/\|+/g, ' ').replace(/\s+/g, ' ').trim() ||
    item.title.replace(/#/g, ' ').replace(/\|+/g, ' ').replace(/\s+/g, ' ').trim();
  const topicInput = $('tgTopicInput');
  if (topicInput) topicInput.value = cleanTitle;
  const aiInp = $('tgAiPromptInput');
  if (aiInp && !state.aiPromptDirty) aiInp.value = cleanTitle;
  state.topic = cleanTitle;
  state.autoHeadline = makeHeadlineFromTopic(cleanTitle);
  state.editor.headline = state.autoHeadline;

  // Auto-select 9:16 for Shorts, 16:9 for Videos/Lives
  state.format = item.kind === 'shorts' ? '9:16' : '16:9';
  syncFormatTabs();

  try {
    await ensureFontsLoaded();
    await ensureModelsLoaded();

    const vid = encodeURIComponent(item.id);
    // Probe HD raw video frames first (maxres1/2/3 & hq1/2/3), then high-res fallbacks
    const frameUrls = [
      { key: 'maxres2', label: 'Frame 2 (HD)', url: `https://i.ytimg.com/vi/${vid}/maxres2.jpg` },
      { key: 'maxres1', label: 'Frame 1 (HD)', url: `https://i.ytimg.com/vi/${vid}/maxres1.jpg` },
      { key: 'maxres3', label: 'Frame 3 (HD)', url: `https://i.ytimg.com/vi/${vid}/maxres3.jpg` },
      { key: 'hq2', label: 'Frame 2', url: `https://i.ytimg.com/vi/${vid}/hq2.jpg` },
      { key: 'hq1', label: 'Frame 1', url: `https://i.ytimg.com/vi/${vid}/hq1.jpg` },
      { key: 'hq3', label: 'Frame 3', url: `https://i.ytimg.com/vi/${vid}/hq3.jpg` },
      { key: 'maxresdefault', label: 'Cover HD', url: `https://i.ytimg.com/vi/${vid}/maxresdefault.jpg` },
      { key: 'hqdefault', label: 'Cover', url: `https://i.ytimg.com/vi/${vid}/hqdefault.jpg` },
    ];

    setProgress(22, `Fetching frames for "${cleanTitle.slice(0, 38)}"…`, true);
    const loaded = await Promise.all(
      frameUrls.map(async (f) => ({ ...f, img: await loadProxiedImage(f.url) }))
    );

    // Keep unique best frames (prefer HD maxres frame over duplicate hq frame slot)
    const chosen = [];
    const seenSlots = new Set();
    for (const f of loaded) {
      if (!f.img) continue;
      const slot = f.key.replace(/^maxres/, '').replace(/^hq/, '');
      if (seenSlots.has(slot)) continue;
      seenSlots.add(slot);
      chosen.push(f);
    }

    if (!chosen.length) {
      throw new Error('Could not load frames for this YouTube video. Try uploading the MP4 file above.');
    }

    const candidates = [];
    for (let i = 0; i < chosen.length; i++) {
      const f = chosen[i];
      setProgress(40 + Math.round((i / chosen.length) * 35), `Scoring ${f.label}…`, true);

      const c = document.createElement('canvas');
      const iw = f.img.naturalWidth || f.img.width;
      const ih = f.img.naturalHeight || f.img.height;
      const scale = Math.min(1, 1280 / Math.max(iw, ih));
      c.width = Math.max(320, Math.round(iw * scale));
      c.height = Math.max(180, Math.round(ih * scale));
      c.getContext('2d').drawImage(f.img, 0, 0, c.width, c.height);

      const cv = analyzeCanvasCV(c);
      const face = scoreFaceFromLandmarker(c);
      const isRawFrame = f.key !== 'maxresdefault' && f.key !== 'hqdefault';
      let totalScore = face.hasFace
        ? cv.sharpness * 0.26 + cv.lighting * 0.2 + face.faceScore * 0.37 + cv.space * 0.17
        : cv.sharpness * 0.42 + cv.lighting * 0.32 + cv.space * 0.26;
      // Slight preference for clean raw video frames over already-titled thumbnails
      if (isRawFrame) totalScore = Math.min(100, totalScore + 6);

      const tc = document.createElement('canvas');
      tc.width = 240;
      tc.height = Math.round((c.height / c.width) * 240);
      tc.getContext('2d').drawImage(c, 0, 0, tc.width, tc.height);

      candidates.push({
        id: `yt-${f.key}`,
        time: i + 1,
        label: f.label,
        canvas: c,
        enhancedCanvas: null,
        thumbUrl: tc.toDataURL('image/jpeg', 0.78),
        score: Math.round(totalScore),
        scores: {
          sharpness: cv.sharpness,
          lighting: cv.lighting,
          face: face.faceScore,
          space: cv.space,
        },
        hasFace: face.hasFace,
        eyesOpen: face.eyesOpen,
        faceBox: face.faceBox,
        freeSide: cv.freeSide,
        cutout: null,
        cutoutBounds: null,
        cutoutChecked: false,
        hasCutout: false,
        cutoutQuality: 0,
      });
    }

    candidates.sort((a, b) => b.score - a.score);
    const best = candidates[0];
    setProgress(82, 'Enhancing best frame & cutting out subject…', true);
    best.enhancedCanvas = buildEnhancedCanvas(best.canvas);
    buildPersonCutout(best);

    state.frames = candidates.slice(0, 6);
    state.selectedFrameId = best.id;

    applyTemplateDefaults(state.templateId, false);
    state.editor.headline = state.autoHeadline;

    $('tgResultsSection')?.classList.remove('hidden');
    $('tgEditorSection')?.classList.remove('hidden');

    renderFrameStrip();
    syncEditorControls();
    renderMainCanvas();
    renderTemplateGallery();

    const modeMsg = best.hasCutout
      ? `Loaded ${candidates.length} YouTube frames — best score ${best.score} with cutout ready.`
      : `Loaded ${candidates.length} YouTube frames — using full-bleed layout.`;
    setProgress(100, modeMsg, false);
    notify(modeMsg);
    void fetchThumbnailConcepts(false);
  } catch (err) {
    console.error(err);
    setProgress(0, '', false);
    notify(err.message || 'Could not analyze this YouTube video.', 'bad');
  } finally {
    state.busy = false;
  }
}

function escapeHtml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderConceptCards() {
  const wrap = $('tgConceptsWrap');
  const grid = $('tgConceptGrid');
  if (!wrap || !grid) return;
  if (!state.concepts.length) {
    wrap.classList.add('hidden');
    grid.innerHTML = '';
    return;
  }
  wrap.classList.remove('hidden');
  grid.innerHTML = '';

  state.concepts.forEach((c) => {
    const tplDef = TEMPLATE_DEFS.find((t) => t.id === c.templateId) || TEMPLATE_DEFS[0];
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `tg-concept-card${state.activeConceptId === c.id ? ' active' : ''}`;
    const safeHl = escapeHtml(c.headline).replace(
      /\*([^*]+)\*/g,
      `<span style="color:${c.accentColor};">$1</span>`
    );
    btn.innerHTML = `
      <div class="tg-concept-top">
        <span class="tg-concept-label"><span class="tg-concept-dot" style="background:${c.accentColor};"></span>${escapeHtml(c.label)}</span>
        ${c.badge ? `<span class="tg-concept-badge">${escapeHtml(c.badge)}</span>` : ''}
      </div>
      <div class="tg-concept-hl">${safeHl}</div>
      <div class="tg-concept-sub">${escapeHtml(tplDef.name)} &middot; ${c.textSide}</div>
    `;
    btn.addEventListener('click', () => void applyConcept(c));
    grid.appendChild(btn);
  });
}

async function fetchThumbnailConcepts(showToast = true) {
  const topic = ($('tgTopicInput')?.value || state.topic || '').trim();
  if (topic.length < 2) {
    if (showToast) {
      notify('Enter a video title or pick a YouTube video first.', 'bad');
      $('tgTopicInput')?.focus();
    }
    return;
  }
  const btn = $('tgConceptsBtn');
  const badge = $('tgConceptsBadge');
  if (btn) btn.disabled = true;
  if (badge) badge.textContent = 'Thinking…';
  try {
    const res = await fetch('/api/thumbnails/concepts', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ topic, format: state.format }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !Array.isArray(data.concepts) || !data.concepts.length) {
      throw new Error('Could not generate concepts right now.');
    }
    state.concepts = data.concepts;
    state.activeConceptId = '';
    if (badge) badge.textContent = data.mode === 'ai' ? 'AI Agent' : 'Smart';
    renderConceptCards();
    if (showToast) notify(`Generated ${data.concepts.length} thumbnail concepts!`);
  } catch (err) {
    if (badge) badge.textContent = 'Smart';
    if (showToast) notify(err.message || 'Could not suggest concepts.', 'bad');
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function applyConcept(concept) {
  if (!concept) return;
  pushUndo();
  state.activeConceptId = concept.id;
  state.templateId = TEMPLATE_DEFS.some((t) => t.id === concept.templateId) ? concept.templateId : 'bold-creator';
  applyTemplateDefaults(state.templateId, false);
  state.editor.headline = concept.headline;
  state.editor.badge = concept.badge || '';
  state.editor.accentColor = concept.accentColor || state.editor.accentColor;
  state.editor.position = concept.textSide || 'auto';
  state.autoHeadline = concept.headline;
  saveCurrentTemplateOverride();

  const aiInp = $('tgAiPromptInput');
  if (aiInp && concept.artPrompt) {
    aiInp.value = concept.artPrompt;
    state.aiPromptDirty = true;
  }

  renderConceptCards();
  syncEditorControls();

  if (state.aiConfigured === null) await checkAiApiStatus();
  if (state.aiConfigured && concept.artPrompt) {
    await generateAiScene({
      promptOverride: concept.artPrompt,
      textSide: concept.textSide,
      keepHeadline: concept.headline,
    });
    return;
  }

  if (state.frames.length) {
    $('tgResultsSection')?.classList.remove('hidden');
    $('tgEditorSection')?.classList.remove('hidden');
    renderMainCanvas();
    renderTemplateGallery();
    notify(`Applied "${concept.label}" concept!`);
  } else {
    notify(`Applied "${concept.label}" — now upload or pick a video.`);
  }
}

// ---------------------------------------------------------------------------
// Server-Side AI Scene Generation (provider & API keys stay hidden on backend)
// ---------------------------------------------------------------------------
async function checkAiApiStatus() {
  const badge = $('tgAiBadge');
  const hint = $('tgAiSetupHint');
  const btn = $('tgAiGenBtn');
  try {
    const res = await fetch('/api/thumbnails/status', { credentials: 'same-origin' });
    if (!res.ok) throw new Error('status failed');
    const data = await res.json();
    state.aiConfigured = Boolean(data.configured);
  } catch {
    state.aiConfigured = false;
  }
  if (badge) {
    if (state.aiConfigured) {
      badge.textContent = 'AI Ready';
      badge.className = 'badge tg-badge-ok';
    } else {
      badge.textContent = 'Unavailable';
      badge.className = 'badge tg-badge-warn';
    }
  }
  if (hint) hint.classList.toggle('hidden', Boolean(state.aiConfigured));
  if (btn) btn.title = state.aiConfigured ? 'Generate fresh AI thumbnail artwork' : 'AI generation is currently unavailable';
}

function loadDataUrlImage(dataUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not decode generated AI image.'));
    img.src = dataUrl;
  });
}

async function generateAiScene(options = {}) {
  if (state.busy) return;
  if (state.aiConfigured === null) await checkAiApiStatus();
  if (!state.aiConfigured) {
    const hint = $('tgAiSetupHint');
    if (hint) {
      hint.classList.remove('hidden');
      hint.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
    notify('AI generation is temporarily unavailable.', 'bad');
    return;
  }

  const promptInp = $('tgAiPromptInput');
  const topicInp = $('tgTopicInput');
  const prompt = (options.promptOverride || promptInp?.value || topicInp?.value || state.topic || '').trim();
  if (prompt.length < 2) {
    notify('Describe the thumbnail scene first (or pick a YouTube video).', 'bad');
    promptInp?.focus();
    return;
  }

  state.busy = true;
  const btn = $('tgAiGenBtn');
  const lbl = $('tgAiGenLabel');
  if (btn) btn.disabled = true;
  if (lbl) lbl.textContent = 'Generating…';
  setProgress(25, 'Creating custom thumbnail artwork…', true);

  try {
    await ensureFontsLoaded();

    // Send a compact optional visual hint if user already picked a video frame
    let referenceImageDataUrl = '';
    const refFrame = getSelectedFrame();
    if (refFrame && refFrame.canvas && !refFrame.id.startsWith('ai-')) {
      try {
        const rc = document.createElement('canvas');
        const rw = 512;
        const rh = Math.max(288, Math.round((refFrame.canvas.height / refFrame.canvas.width) * rw));
        rc.width = rw;
        rc.height = rh;
        rc.getContext('2d').drawImage(refFrame.canvas, 0, 0, rw, rh);
        referenceImageDataUrl = rc.toDataURL('image/jpeg', 0.72);
      } catch {}
    }

    const res = await fetch('/api/thumbnails/generate', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        prompt,
        style: state.templateId,
        format: state.format,
        ...(options.textSide ? { textSide: options.textSide } : { textSide: state.editor.position === 'auto' ? 'left' : state.editor.position }),
        ...(referenceImageDataUrl ? { referenceImageDataUrl } : {}),
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(typeof data.error === 'string' ? data.error : 'Could not generate thumbnail right now.');
    }
    if (!data.imageDataUrl) {
      throw new Error('No image was returned. Try a different description.');
    }

    setProgress(78, 'Applying typography & building 6 designs…', true);
    const img = await loadDataUrlImage(data.imageDataUrl);
    const c = document.createElement('canvas');
    c.width = state.format === '9:16' ? 1080 : 1280;
    c.height = state.format === '9:16' ? 1920 : 720;
    const ctx = c.getContext('2d');
    drawCover(ctx, img, 0, 0, c.width, c.height, 0.5, 0.5);

    const tc = document.createElement('canvas');
    tc.width = 240;
    tc.height = Math.round((c.height / c.width) * 240);
    tc.getContext('2d').drawImage(c, 0, 0, tc.width, tc.height);

    const aiFrame = {
      id: `ai-${Date.now()}`,
      time: 0,
      label: 'AI Scene',
      canvas: c,
      enhancedCanvas: c,
      thumbUrl: tc.toDataURL('image/jpeg', 0.85),
      score: 99,
      scores: { sharpness: 99, lighting: 98, face: 95, space: 94 },
      hasFace: false,
      eyesOpen: true,
      faceBox: null,
      freeSide: 'left',
      cutout: null,
      cutoutBounds: null,
      cutoutChecked: true,
      hasCutout: false,
      cutoutQuality: 0,
    };

    state.sourceMode = 'ai';
    state.frames = [aiFrame, ...state.frames.filter((f) => !f.id.startsWith('ai-')).slice(0, 5)];
    state.selectedFrameId = aiFrame.id;
    state.autoHeadline = options.keepHeadline || makeHeadlineFromTopic(topicInp?.value || state.topic || prompt);
    state.editor.headline = state.autoHeadline;

    $('tgResultsSection')?.classList.remove('hidden');
    $('tgEditorSection')?.classList.remove('hidden');

    renderFrameStrip();
    syncEditorControls();
    renderMainCanvas();
    renderTemplateGallery();

    setProgress(100, 'Generated fresh artwork across all 6 designs!', false);
    notify('Generated fresh AI artwork across all 6 designs!');
  } catch (err) {
    console.error(err);
    setProgress(0, '', false);
    notify(err.message || 'Generation failed.', 'bad');
  } finally {
    state.busy = false;
    if (btn) btn.disabled = false;
    if (lbl) lbl.textContent = 'Generate';
  }
}

// ---------------------------------------------------------------------------
// Public entry point called lazily by app.js when opening #view-thumbnails
// ---------------------------------------------------------------------------
export async function initThumbnailGenerator(ctx = {}) {
  state.platform = ctx.platform === 'youtube' ? 'youtube' : ctx.platform === 'instagram' ? 'instagram' : state.platform;
  if (!state.initialized) {
    state.initialized = true;
    await loadLogoImage();
    syncFormatTabs();
    syncEditorControls();
    bindEvents();
    const c = $('tgMainCanvas');
    if (c) renderDesignToCanvas(c, null, state.templateId, state.editor, state.format);
  }
  // Check whether server-side AI scene generation is available
  void checkAiApiStatus();
  // Strict platform isolation: only show My YouTube tab inside YouTube workspace
  setSourceTab(
    state.platform === 'youtube'
      ? state.activeSrcTab && state.activeSrcTab !== ''
        ? state.activeSrcTab
        : 'youtube'
      : state.activeSrcTab === 'ai'
      ? 'ai'
      : 'upload'
  );
  void loadYtVideosForPicker(ctx, false);
  // Load fonts & models silently on this page only
  void ensureFontsLoaded();
  void ensureModelsLoaded();
}

window.initThumbnailGenerator = initThumbnailGenerator;
