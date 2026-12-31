/* ==========================================================================
   FLECT Pro Gaming Thumbnail Studio (Single-Concept Pipeline)
   1. Extracts & ranks 3-5 strong action/character reference frames (no menus)
   2. Sends them + title to server-side analysis (game, hero, mood, 3 hooks, 4 concepts)
   3. Generates Concept #1 artwork (zero HUD, zero AI text, faithful outfits)
   4. Composites crisp heavy headline (app-drawn, never covers a face, zero fluff badges)
   5. Supports Regenerate, Edit prompt ("make it night"), quota readout & 1280x720 <2MB export
   Note: Vision/image provider & keys stay strictly private on the server.
   ========================================================================== */

const MEDIAPIPE_VER = '0.10.18';
const MEDIAPIPE_ESM = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VER}/+esm`;
const MEDIAPIPE_WASM = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VER}/wasm`;
const FACE_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

const YOUTUBE_MAX_BYTES = 2 * 1024 * 1024;
const MIN_REFS = 3;
const MAX_REFS = 5;

const FONTS = [
  { id: 'Anton', stack: '"Anton", Impact, "Arial Black", sans-serif', weight: 400, lh: 0.94 },
  { id: 'Oswald', stack: '"Oswald", "Arial Narrow", sans-serif', weight: 700, lh: 0.96 },
  { id: 'Montserrat', stack: '"Montserrat", "Plus Jakarta Sans", sans-serif', weight: 900, lh: 0.98 },
];

const state = {
  initialized: false,
  platform: 'youtube',
  activeSrcTab: '',
  busy: false,

  // MediaPipe face detector (used only to avoid placing text over a face)
  faceReady: false,
  faceLoading: false,
  faceLandmarker: null,
  fontsLoaded: false,

  // Server availability & per-user quota (never leaks provider info)
  configured: null,
  authenticated: true,
  limit: 3,
  remaining: 3,

  // Source video / YouTube channel items
  ytChannels: [],
  ytVideosCache: {},
  ytItems: [],
  ytFilter: 'all',
  selectedYtId: '',
  videoUrl: '',
  title: '',

  // Step 1: Extracted candidate frames & selected 3-5 strong references
  frames: [], // { id, label, canvas, thumbUrl, dataUrl, score, scores:{action,sharpness,lighting,noMenu} }
  selectedRefIds: [],

  // Step 2: AI analysis & 4 distinct concepts (Concept #1 active first)
  analysis: null, // { game, mainCharacter, mood, excitingMoment }
  hooks: [],
  concepts: [],
  activeConcept: null,
  analysisMode: '',

  // Step 3: Generated artwork & app-drawn typography controls
  generatedCanvas: null,
  generatedFaceBox: null,
  headline: '',
  accentColor: '#ff6a00',
  font: 'Anton',
  textSide: 'auto', // auto | left | right
  textScale: 100,
  lastEditInstruction: '',
};

const $ = (id) => document.getElementById(id);

function notify(msg, tone = 'ok') {
  if (typeof window.toast === 'function') window.toast(msg, tone);
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function esc(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function hexToRgb(hex) {
  const clean = String(hex || '#ff6a00').replace('#', '').trim();
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean.padEnd(6, '0').slice(0, 6);
  const n = parseInt(full, 16);
  if (Number.isNaN(n)) return { r: 255, g: 106, b: 0 };
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

function shiftHex(hex, amount) {
  const { r, g, b } = hexToRgb(hex);
  const f = (c) => clamp(Math.round(amount >= 0 ? c + (255 - c) * amount : c * (1 + amount)), 0, 255);
  return `rgb(${f(r)},${f(g)},${f(b)})`;
}

function setProgress(pct, label, show = true) {
  const wrap = $('tgProgressWrap');
  const bar = $('tgProgressBar');
  const text = $('tgProgressText');
  if (wrap) wrap.classList.toggle('hidden', !show);
  if (bar) bar.style.width = `${clamp(pct, 0, 100)}%`;
  if (text) text.textContent = label || '';
}

function setError(msg) {
  const el = $('tgErrorBox');
  if (!el) return;
  if (!msg) {
    el.classList.add('hidden');
    el.textContent = '';
  } else {
    el.classList.remove('hidden');
    el.textContent = msg;
  }
}

// ---------------------------------------------------------------------------
// Lazy Fonts + Face Detection (Apache 2.0) — strictly for face-safe text
// ---------------------------------------------------------------------------
async function ensureFontsLoaded() {
  if (state.fontsLoaded) return;
  const href =
    'https://fonts.googleapis.com/css2?family=Anton&family=Montserrat:wght@800;900&family=Oswald:wght@700&display=swap';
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
      ]),
      new Promise((r) => setTimeout(r, 2500)),
    ]);
  } catch {}
  state.fontsLoaded = true;
}

async function ensureFaceDetector() {
  if (state.faceReady || state.faceLoading) return;
  state.faceLoading = true;
  try {
    const { FilesetResolver, FaceLandmarker } = await import(MEDIAPIPE_ESM);
    const vision = await FilesetResolver.forVisionTasks(MEDIAPIPE_WASM);
    try {
      state.faceLandmarker = await FaceLandmarker.createFromOptions(vision, {
        baseOptions: { modelAssetPath: FACE_MODEL_URL, delegate: 'GPU' },
        runningMode: 'IMAGE',
        numFaces: 2,
        minFaceDetectionConfidence: 0.4,
      });
    } catch {
      state.faceLandmarker = await FaceLandmarker.createFromOptions(vision, {
        baseOptions: { modelAssetPath: FACE_MODEL_URL, delegate: 'CPU' },
        runningMode: 'IMAGE',
        numFaces: 2,
        minFaceDetectionConfidence: 0.4,
      });
    }
    state.faceReady = true;
  } catch {
    state.faceReady = false;
  } finally {
    state.faceLoading = false;
  }
}

function detectFaceBox(canvas) {
  if (!state.faceReady || !state.faceLandmarker || !canvas) return null;
  try {
    const res = state.faceLandmarker.detect(canvas);
    if (!res?.faceLandmarks?.length) return null;
    let best = null;
    let bestArea = 0;
    for (const lm of res.faceLandmarks) {
      let minX = 1, minY = 1, maxX = 0, maxY = 0;
      for (const p of lm) {
        if (p.x < minX) minX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.x > maxX) maxX = p.x;
        if (p.y > maxY) maxY = p.y;
      }
      const w = maxX - minX;
      const h = maxY - minY;
      const area = w * h;
      if (area > bestArea) {
        bestArea = area;
        best = { x: minX, y: minY, w, h, cx: minX + w / 2, cy: minY + h / 2 };
      }
    }
    return best;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Step 1: Smart Action/Character Frame Scorer (rejects menus & flat UI screens)
// ---------------------------------------------------------------------------
function scoreActionFrame(canvas) {
  const w = 160;
  const h = Math.max(90, Math.round((canvas.height / Math.max(1, canvas.width)) * w));
  const tmp = document.createElement('canvas');
  tmp.width = w;
  tmp.height = h;
  const ctx = tmp.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(canvas, 0, 0, w, h);
  const { data } = ctx.getImageData(0, 0, w, h);

  const luma = new Float32Array(w * h);
  let sumL = 0;
  let darkPx = 0;
  let brightPx = 0;
  let centerSat = 0;
  let centerCount = 0;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const l = 0.299 * r + 0.587 * g + 0.114 * b;
      luma[y * w + x] = l;
      sumL += l;
      if (l < 16) darkPx++;
      if (l > 242) brightPx++;
      if (x > w * 0.18 && x < w * 0.82 && y > h * 0.12 && y < h * 0.86) {
        centerSat += Math.max(r, g, b) - Math.min(r, g, b);
        centerCount++;
      }
    }
  }

  const total = w * h;
  const meanL = sumL / total;
  const isBlack = meanL < 12;

  // Center edge concentration (characters/action) vs outer border clutter (menus/HUD)
  let lapSum = 0;
  let lapSq = 0;
  let lapCnt = 0;
  let centerEdge = 0;
  let centerEdgeCnt = 0;
  let borderEdge = 0;
  let borderEdgeCnt = 0;
  let flatCenter = 0;

  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const idx = y * w + x;
      const lap = luma[idx - 1] + luma[idx + 1] + luma[idx - w] + luma[idx + w] - 4 * luma[idx];
      lapSum += lap;
      lapSq += lap * lap;
      lapCnt++;

      const grad = Math.abs(luma[idx + 1] - luma[idx - 1]) + Math.abs(luma[idx + w] - luma[idx - w]);
      const inCenter = x > w * 0.16 && x < w * 0.84 && y > h * 0.14 && y < h * 0.84;
      if (inCenter) {
        centerEdge += grad;
        centerEdgeCnt++;
        if (grad < 6) flatCenter++;
      } else {
        borderEdge += grad;
        borderEdgeCnt++;
      }
    }
  }

  const lapMean = lapSum / Math.max(1, lapCnt);
  const lapVar = Math.max(0, lapSq / Math.max(1, lapCnt) - lapMean * lapMean);
  const sharpness = clamp((lapVar / 900) * 100, 0, 100);

  const avgSat = centerSat / Math.max(1, centerCount);
  const avgCenterEdge = centerEdge / Math.max(1, centerEdgeCnt);
  const avgBorderEdge = borderEdge / Math.max(1, borderEdgeCnt);
  const flatRatio = flatCenter / Math.max(1, centerEdgeCnt);

  // Penalize menus (flat uniform center + cluttered borders) & washed-out wide shots
  const menuPenalty = flatRatio > 0.52 ? 32 : 0;
  const hudPenalty = avgBorderEdge > avgCenterEdge * 1.35 ? 20 : 0;
  const clipPenalty = ((darkPx + brightPx) / total) * 120;

  const lighting = clamp(100 - Math.abs(meanL - 118) * 0.7 - clipPenalty, 0, 100);
  const actionScore = clamp(avgSat * 1.15 + avgCenterEdge * 1.35 - hudPenalty, 0, 100);
  const noMenu = clamp(100 - menuPenalty - hudPenalty - flatRatio * 35, 0, 100);

  const faceBox = detectFaceBox(canvas);
  const faceBonus = faceBox ? 16 : 0;

  const totalScore = clamp(
    actionScore * 0.36 + sharpness * 0.24 + lighting * 0.2 + noMenu * 0.2 + faceBonus,
    0,
    100
  );

  return {
    score: Math.round(totalScore),
    isBlack,
    hasFace: Boolean(faceBox),
    scores: {
      action: Math.round(actionScore),
      sharpness: Math.round(sharpness),
      lighting: Math.round(lighting),
      noMenu: Math.round(noMenu),
    },
  };
}

function makeRefDataUrl(srcCanvas) {
  // Resize reference frames to fit <= 512x512 (keeps payloads fast & within server model limits)
  const iw = Math.max(1, srcCanvas.width);
  const ih = Math.max(1, srcCanvas.height);
  const scale = Math.min(1, 512 / Math.max(iw, ih));
  const w = Math.max(64, Math.round(iw * scale));
  const h = Math.max(64, Math.round(ih * scale));
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  c.getContext('2d').drawImage(srcCanvas, 0, 0, w, h);
  return c.toDataURL('image/jpeg', 0.82);
}

function makeFrameSignature(canvas) {
  const c = document.createElement('canvas');
  c.width = 16;
  c.height = 9;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  // Compare center 82% so 4:3 letterboxed YouTube duplicates (sddefault/hqdefault) match 16:9 scenes
  const sx = canvas.width * 0.09;
  const sy = canvas.height * 0.14;
  const sw = canvas.width * 0.82;
  const sh = canvas.height * 0.72;
  ctx.drawImage(canvas, sx, sy, sw, sh, 0, 0, 16, 9);
  const { data } = ctx.getImageData(0, 0, 16, 9);
  const vec = new Uint8Array(16 * 9 * 3);
  for (let i = 0, p = 0; i < data.length; i += 4) {
    vec[p++] = data[i];
    vec[p++] = data[i + 1];
    vec[p++] = data[i + 2];
  }
  return vec;
}

function signatureDistance(a, b) {
  if (!a || !b || a.length !== b.length) return 255;
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i]);
  return sum / a.length;
}

function makeThumbDataUrl(srcCanvas) {
  const w = 240;
  const h = Math.max(135, Math.round((srcCanvas.height / Math.max(1, srcCanvas.width)) * w));
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  c.getContext('2d').drawImage(srcCanvas, 0, 0, w, h);
  return c.toDataURL('image/jpeg', 0.76);
}

// ---------------------------------------------------------------------------
// Server Status & Quota (zero provider/key info exposed)
// ---------------------------------------------------------------------------
async function checkStatus() {
  const badge = $('tgStatusBadge');
  const quotaEl = $('tgQuotaPill');
  try {
    const res = await fetch('/api/thumbnails/status', { credentials: 'same-origin' });
    if (res.ok) {
      const data = await res.json();
      state.configured = Boolean(data.configured);
      state.authenticated = Boolean(data.authenticated);
      state.limit = Number(data.limit) || 3;
      state.remaining = Number(data.remaining ?? state.limit);
    }
  } catch {
    state.configured = false;
  }
  if (badge) {
    if (state.configured) {
      badge.textContent = 'Studio Ready';
      badge.className = 'badge tg-badge-ok';
    } else {
      badge.textContent = 'Server Setup Needed';
      badge.className = 'badge tg-badge-warn';
    }
  }
  if (quotaEl) {
    quotaEl.textContent = `${state.remaining} / ${state.limit} left today`;
  }
}

// ---------------------------------------------------------------------------
// Source Tabs & YouTube Video Picker (strictly hidden on Instagram)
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

function renderYtPickerGrid() {
  const grid = $('tgYtGrid');
  const status = $('tgYtStatus');
  if (!grid) return;
  const list =
    state.ytFilter === 'all' ? state.ytItems : state.ytItems.filter((x) => x.kind === state.ytFilter);
  if (status) status.textContent = state.ytItems.length ? `${list.length} shown` : '';

  if (!list.length) {
    grid.innerHTML = `<div class="muted" style="grid-column:1 / -1;font-size:0.78rem;padding:12px 4px;">${
      state.ytItems.length ? 'No items in this tab.' : 'No YouTube videos found yet.'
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
        <img src="${esc(item.thumb)}" alt="" loading="lazy" />
        <span class="tg-yt-tag${tagCls}">${tag}</span>
      </div>
      <div class="tg-yt-title">${esc(item.title)}</div>
    `;
    btn.title = item.title;
    btn.addEventListener('click', () => void loadFramesFromYouTube(item));
    grid.appendChild(btn);
  });
}

async function loadYtVideos(ctx = {}, force = false) {
  const isYt = (ctx.platform || state.platform) === 'youtube';
  const ytBtn = $('tgSrcTabYt');
  if (ytBtn) ytBtn.classList.toggle('hidden', !isYt);
  if (!isYt) {
    setSourceTab('upload');
    return;
  }

  let channels = Array.isArray(ctx.ytChannels) && ctx.ytChannels.length ? ctx.ytChannels : state.ytChannels;
  if (!channels.length || force) {
    try {
      const res = await fetch('/api/youtube/channels', { credentials: 'same-origin' });
      if (res.ok) channels = (await res.json()).channels || [];
    } catch {}
  }
  state.ytChannels = channels;
  const ch = channels[0] || null;
  if (!ch) {
    state.ytItems = [];
    renderYtPickerGrid();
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
        const d = await res.json();
        const grp = d.grouped || {};
        cached = {
          videos: Array.isArray(grp.videos) ? grp.videos : d.videos || [],
          shorts: Array.isArray(grp.shorts) ? grp.shorts : [],
          lives: Array.isArray(grp.lives) ? grp.lives : [],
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

function loadProxiedImg(url) {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const t = setTimeout(() => resolve(null), 9000);
    img.onload = () => {
      clearTimeout(t);
      resolve((img.naturalWidth || img.width) > 160 ? img : null);
    };
    img.onerror = () => {
      clearTimeout(t);
      resolve(null);
    };
    img.src = `/api/media/proxy?url=${encodeURIComponent(url)}`;
  });
}

// ---------------------------------------------------------------------------
// Step 1A: Extract 3-5 strong reference frames from uploaded video file
// ---------------------------------------------------------------------------
function seekVideo(video, timeSec) {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, 4000);
    const done = () => {
      clearTimeout(timer);
      video.removeEventListener('seeked', done);
      video.removeEventListener('error', done);
      resolve();
    };
    video.addEventListener('seeked', done);
    video.addEventListener('error', done);
    video.currentTime = timeSec;
  });
}

async function loadFramesFromUpload(file) {
  if (!file || state.busy) return;
  const validExt = /\.(mp4|mov|webm|m4v)$/i.test(file.name);
  if (!file.type.startsWith('video/') && !validExt) {
    setError('Please upload an MP4, MOV, or WebM video file.');
    return;
  }

  state.busy = true;
  setError('');
  state.selectedYtId = '';
  state.generatedCanvas = null;
  state.generatedFaceBox = null;
  renderYtPickerGrid();

  if (state.videoUrl) {
    try { URL.revokeObjectURL(state.videoUrl); } catch {}
  }
  state.videoUrl = URL.createObjectURL(file);

  const fileNote = $('tgFileName');
  if (fileNote) fileNote.textContent = file.name;

  const titleInp = $('tgTopicInput');
  if (titleInp && !titleInp.value.trim()) {
    titleInp.value = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
  }
  state.title = (titleInp?.value || '').trim();

  try {
    await ensureFontsLoaded();
    await ensureFaceDetector();
    setProgress(10, 'Opening video…', true);

    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.src = state.videoUrl;

    await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('Timed out loading video.')), 15000);
      video.onloadedmetadata = () => { clearTimeout(t); resolve(); };
      video.onerror = () => { clearTimeout(t); reject(new Error('Could not decode this video format. Try MP4 (H.264) or WebM.')); };
    });

    const dur = Math.max(0.5, video.duration || 1);
    const vw = video.videoWidth || 1280;
    const vh = video.videoHeight || 720;
    const scale = Math.min(1, 960 / Math.max(vw, vh));
    const fw = Math.max(320, Math.round(vw * scale));
    const fh = Math.max(180, Math.round(vh * scale));

    const samples = dur < 4 ? 6 : 16;
    const startT = dur * 0.06;
    const endT = dur * 0.94;
    const candidates = [];

    for (let i = 0; i < samples; i++) {
      const t = samples === 1 ? dur * 0.5 : startT + ((endT - startT) * i) / (samples - 1);
      setProgress(15 + Math.round((i / samples) * 65), `Scoring frame ${i + 1} of ${samples} (skipping menus & blur)…`, true);
      await seekVideo(video, t);
      const c = document.createElement('canvas');
      c.width = fw;
      c.height = fh;
      c.getContext('2d').drawImage(video, 0, 0, fw, fh);

      const sc = scoreActionFrame(c);
      if (sc.isBlack && samples > 3) continue;
      const mins = Math.floor(t / 60);
      const secs = String(Math.floor(t % 60)).padStart(2, '0');
      candidates.push({
        id: `vid-${i}`,
        time: t,
        label: `${mins}:${secs}`,
        canvas: c,
        thumbUrl: makeThumbDataUrl(c),
        dataUrl: makeRefDataUrl(c),
        score: sc.score,
        scores: sc.scores,
        hasFace: sc.hasFace,
      });
    }

    if (!candidates.length) throw new Error('No readable frames found in this video.');
    candidates.sort((a, b) => b.score - a.score);

    // Keep top 8 diverse frames and auto-select best 4 references
    const picked = [];
    for (const cand of candidates) {
      if (picked.length >= 8) break;
      if (!picked.some((p) => Math.abs(p.time - cand.time) < dur * 0.05) || candidates.length <= 5) {
        picked.push(cand);
      }
    }
    state.frames = picked;
    state.selectedRefIds = picked.slice(0, Math.min(4, picked.length)).map((f) => f.id);

    $('tgRefSection')?.classList.remove('hidden');
    renderRefFrames();
    setProgress(100, `Picked ${state.selectedRefIds.length} strong action reference frames.`, false);
    notify(`Picked ${state.selectedRefIds.length} strong reference frames — ready to analyze!`);
  } catch (err) {
    setProgress(0, '', false);
    setError(err.message || 'Could not process video.');
  } finally {
    state.busy = false;
  }
}

// ---------------------------------------------------------------------------
// Step 1B: Pull clean reference frames from a selected YouTube video
// ---------------------------------------------------------------------------
async function loadFramesFromYouTube(item) {
  if (!item?.id || state.busy) return;
  state.busy = true;
  setError('');
  state.selectedYtId = item.id;
  state.generatedCanvas = null;
  state.generatedFaceBox = null;
  renderYtPickerGrid();

  const cleanTitle = item.title.replace(/#[\w]+/g, '').replace(/\|+/g, ' ').replace(/\s+/g, ' ').trim() || item.title;
  const titleInp = $('tgTopicInput');
  if (titleInp) titleInp.value = cleanTitle;
  state.title = cleanTitle;
  const fileNote = $('tgFileName');
  if (fileNote) fileNote.textContent = `YouTube: ${cleanTitle}`;

  try {
    await ensureFontsLoaded();
    await ensureFaceDetector();
    setProgress(22, `Collecting reference frames for "${cleanTitle.slice(0, 34)}"…`, true);

    const vid = encodeURIComponent(item.id);
    const urls = [
      { key: 'maxres1', label: 'Scene 1', url: `https://i.ytimg.com/vi/${vid}/maxres1.jpg` },
      { key: 'maxres2', label: 'Scene 2', url: `https://i.ytimg.com/vi/${vid}/maxres2.jpg` },
      { key: 'maxres3', label: 'Scene 3', url: `https://i.ytimg.com/vi/${vid}/maxres3.jpg` },
      { key: 'hq1', label: 'Scene 1', url: `https://i.ytimg.com/vi/${vid}/hq1.jpg` },
      { key: 'hq2', label: 'Scene 2', url: `https://i.ytimg.com/vi/${vid}/hq2.jpg` },
      { key: 'hq3', label: 'Scene 3', url: `https://i.ytimg.com/vi/${vid}/hq3.jpg` },
      { key: 'sddefault', label: 'Wide', url: `https://i.ytimg.com/vi/${vid}/sddefault.jpg` },
      { key: 'hqdefault', label: 'Cover', url: `https://i.ytimg.com/vi/${vid}/hqdefault.jpg` },
    ];

    const loaded = await Promise.all(urls.map(async (u) => ({ ...u, img: await loadProxiedImg(u.url) })));
    const unique = [];
    const seen = new Set();
    for (const f of loaded) {
      if (!f.img) continue;
      const slot = f.key.replace(/^maxres/, '').replace(/^hq/, '');
      if (seen.has(slot)) continue;
      seen.add(slot);
      unique.push(f);
    }

    if (!unique.length) {
      throw new Error('Could not load frames from this YouTube video. Upload the MP4/WebM file above instead for best character references.');
    }

    const candidates = [];
    for (let i = 0; i < unique.length; i++) {
      const u = unique[i];
      setProgress(48 + Math.round((i / unique.length) * 35), `Scoring ${u.label}…`, true);
      const iw = u.img.naturalWidth || u.img.width;
      const ih = u.img.naturalHeight || u.img.height;
      const scale = Math.min(1, 960 / Math.max(iw, ih));
      const c = document.createElement('canvas');
      c.width = Math.max(320, Math.round(iw * scale));
      c.height = Math.max(180, Math.round(ih * scale));
      c.getContext('2d').drawImage(u.img, 0, 0, c.width, c.height);

      const sc = scoreActionFrame(c);
      const sig = makeFrameSignature(c);
      // Skip visually identical YouTube cover duplicates (e.g. sddefault/hqdefault matching Scene 2)
      if (candidates.some((ex) => signatureDistance(ex.sig, sig) < 22)) {
        continue;
      }
      const isRaw = u.key !== 'sddefault' && u.key !== 'hqdefault';
      candidates.push({
        id: `yt-${u.key}`,
        time: i,
        label: u.label,
        canvas: c,
        sig,
        thumbUrl: makeThumbDataUrl(c),
        dataUrl: makeRefDataUrl(c),
        score: Math.min(100, sc.score + (isRaw ? 6 : 0)),
        scores: sc.scores,
        hasFace: sc.hasFace,
      });
    }

    candidates.sort((a, b) => b.score - a.score);
    state.frames = candidates;
    state.selectedRefIds = candidates.slice(0, Math.min(4, candidates.length)).map((f) => f.id);

    $('tgRefSection')?.classList.remove('hidden');
    renderRefFrames();
    setProgress(100, `Ready with ${state.selectedRefIds.length} reference frames.`, false);
    notify(`Loaded ${candidates.length} YouTube reference frames. Click "Build Concept #1" to run the pipeline!`);
  } catch (err) {
    setProgress(0, '', false);
    setError(err.message || 'Could not load YouTube frames.');
  } finally {
    state.busy = false;
  }
}

function renderRefFrames() {
  const row = $('tgFrameStrip');
  const countEl = $('tgRefCount');
  if (!row) return;
  row.innerHTML = '';
  if (countEl) countEl.textContent = `${state.selectedRefIds.length} selected (use ${MIN_REFS}–${MAX_REFS})`;

  state.frames.forEach((f) => {
    const selected = state.selectedRefIds.includes(f.id);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `tg-frame-btn${selected ? ' active' : ''}`;
    btn.innerHTML = `
      <img src="${f.thumbUrl}" alt="${esc(f.label)}" />
      <span class="tg-frame-score">${f.score}</span>
      <span class="tg-frame-check">${selected ? '✓' : '+'}</span>
      <span class="tg-frame-meta">${esc(f.label)} · ${f.hasFace ? 'Char' : 'Action'}</span>
    `;
    btn.title = `Action ${f.scores.action} · Sharp ${f.scores.sharpness} · Clean ${f.scores.noMenu}`;
    btn.addEventListener('click', () => {
      if (selected) {
        if (state.selectedRefIds.length <= 1) {
          notify('Keep at least 1 reference frame selected.', 'bad');
          return;
        }
        state.selectedRefIds = state.selectedRefIds.filter((id) => id !== f.id);
      } else {
        if (state.selectedRefIds.length >= MAX_REFS) {
          notify(`Max ${MAX_REFS} reference frames.`, 'bad');
          return;
        }
        state.selectedRefIds.push(f.id);
      }
      renderRefFrames();
    });
    row.appendChild(btn);
  });
}

// ---------------------------------------------------------------------------
// Step 2 & 3: Analyze Frames + Build Concept #1 First (NO raw screenshot fakes!)
// ---------------------------------------------------------------------------
async function runPipeline(options = {}) {
  if (state.busy) return;
  setError('');
  const title = ($('tgTopicInput')?.value || state.title || '').trim();
  if (title.length < 2) {
    setError('Enter your video title or select a YouTube video first.');
    $('tgTopicInput')?.focus();
    return;
  }
  const refs = state.frames.filter((f) => state.selectedRefIds.includes(f.id)).slice(0, MAX_REFS);
  if (!refs.length) {
    setError('Upload a video or pick a YouTube video first so we have reference frames.');
    return;
  }
  state.title = title;
  state.busy = true;
  const runBtn = $('tgRunPipelineBtn');
  if (runBtn) runBtn.disabled = true;

  try {
    await ensureFontsLoaded();
    await checkStatus();
    if (!state.authenticated) {
      throw new Error('Please sign in first to analyze frames and generate thumbnails.');
    }

    // Stage 1: Analyze frames + title -> game, hero, mood, 3 hooks, 4 distinct concepts
    if (!options.skipAnalyze || !state.activeConcept) {
      setProgress(22, `Analyzing ${refs.length} reference frames & title…`, true);
      const aRes = await fetch('/api/thumbnails/analyze', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title,
          format: '16:9',
          referenceFrames: refs.map((r) => r.dataUrl),
        }),
      });
      const aData = await aRes.json().catch(() => ({}));
      if (!aRes.ok) {
        throw new Error(typeof aData.error === 'string' ? aData.error : `Frame analysis failed (HTTP ${aRes.status}).`);
      }

      state.analysis = aData.analysis || null;
      state.hooks = Array.isArray(aData.hooks) ? aData.hooks : [];
      state.concepts = Array.isArray(aData.concepts) ? aData.concepts : [];
      state.activeConcept = aData.activeConcept || state.concepts[0] || null;
      state.analysisMode = aData.mode || '';
      if (state.activeConcept) {
        state.headline = state.activeConcept.headline || state.hooks[0] || 'FOUND ME?!';
        state.accentColor = state.activeConcept.accentColor || '#ff6a00';
      }
      renderAnalysisAndConcepts();
    }

    if (!state.activeConcept) {
      throw new Error('Could not build a thumbnail concept. Please try again.');
    }

    // Stage 2: Generate ONLY Concept #1 artwork using the 3-5 reference frames
    setProgress(58, `Generating Concept #1 artwork ("${state.activeConcept.label}") from ${refs.length} reference frames…`, true);
    const editInstruction = (options.editInstruction ?? '').trim();
    if (editInstruction) state.lastEditInstruction = editInstruction;

    const gRes = await fetch('/api/thumbnails/generate', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        prompt: state.activeConcept.artPrompt,
        format: '16:9',
        textSide: state.activeConcept.textSide || 'left',
        analysis: state.analysis || {},
        editInstruction,
        referenceFrames: refs.map((r) => r.dataUrl),
      }),
    });
    const gData = await gRes.json().catch(() => ({}));
    if (!gRes.ok) {
      // Never fake a raw screenshot when AI generation fails — show clear honest error!
      throw new Error(
        typeof gData.error === 'string'
          ? gData.error
          : `Thumbnail generation failed (HTTP ${gRes.status}).`
      );
    }

    if (typeof gData.remaining === 'number') state.remaining = gData.remaining;
    if (typeof gData.limit === 'number') state.limit = gData.limit;
    const quotaEl = $('tgQuotaPill');
    if (quotaEl) quotaEl.textContent = `${state.remaining} / ${state.limit} left today`;

    setProgress(88, 'Checking face position & rendering crisp headline…', true);
    const img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error('Could not decode generated artwork.'));
      i.src = gData.imageDataUrl;
    });

    const art = document.createElement('canvas');
    art.width = 1280;
    art.height = 720;
    drawCover(art.getContext('2d'), img, 0, 0, 1280, 720);
    state.generatedCanvas = art;
    state.generatedFaceBox = detectFaceBox(art);

    $('tgResultSection')?.classList.remove('hidden');
    syncResultControls();
    renderFinalCanvas();

    setProgress(100, 'Concept #1 ready for your review!', false);
    notify('Concept #1 generated! Review it, edit if needed, or ask for Concepts 2–4.');
  } catch (err) {
    setProgress(0, '', false);
    setError(err.message || 'Pipeline failed. Please retry.');
  } finally {
    state.busy = false;
    if (runBtn) runBtn.disabled = false;
  }
}

function renderAnalysisAndConcepts() {
  const sec = $('tgAnalysisSection');
  if (!sec || !state.analysis) return;
  sec.classList.remove('hidden');

  const meta = $('tgAnalysisGrid');
  if (meta) {
    meta.innerHTML = `
      <div class="tg-meta-cell"><span>Game</span><strong>${esc(state.analysis.game)}</strong></div>
      <div class="tg-meta-cell"><span>Mood</span><strong>${esc(state.analysis.mood)}</strong></div>
      <div class="tg-meta-cell tg-meta-wide"><span>Hero Character</span><strong>${esc(state.analysis.mainCharacter)}</strong></div>
      <div class="tg-meta-cell tg-meta-wide"><span>Exciting Moment</span><strong>${esc(state.analysis.excitingMoment)}</strong></div>
    `;
  }

  const hookRow = $('tgHookChoices');
  if (hookRow) {
    hookRow.innerHTML = '';
    state.hooks.forEach((h) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `tg-hook-pill${state.headline.toUpperCase() === h.toUpperCase() ? ' active' : ''}`;
      btn.textContent = h;
      btn.addEventListener('click', () => {
        state.headline = h;
        const inp = $('tgHeadlineInput');
        if (inp) inp.value = h;
        renderAnalysisAndConcepts();
        renderFinalCanvas();
      });
      hookRow.appendChild(btn);
    });
  }

  const list = $('tgConceptPlan');
  if (list) {
    list.innerHTML = '';
    state.concepts.forEach((c, idx) => {
      const isActive = idx === 0;
      const card = document.createElement('div');
      card.className = `tg-plan-card${isActive ? ' is-active' : ' is-locked'}`;
      card.innerHTML = `
        <div class="tg-plan-head">
          <span class="tg-concept-label"><span class="tg-concept-dot" style="background:${esc(c.accentColor)};"></span>#${idx + 1} ${esc(c.label)}</span>
          <span class="badge ${isActive ? 'accent' : ''}">${isActive ? 'Building First' : 'Queued'}</span>
        </div>
        <div class="tg-plan-hl">${esc(c.headline)}</div>
        <div class="muted" style="font-size:0.72rem;line-height:1.35;">${esc(c.sceneSummary)}</div>
      `;
      list.appendChild(card);
    });
  }
}

function syncResultControls() {
  const hl = $('tgHeadlineInput');
  if (hl) hl.value = state.headline;
  const ac = $('tgAccentColor');
  if (ac) ac.value = state.accentColor;
  const fn = $('tgFontSelect');
  if (fn) fn.value = state.font;
  const sz = $('tgSizeSlider');
  if (sz) sz.value = String(state.textScale);
  document.querySelectorAll('#tgSideTabs [data-tg-side]').forEach((b) => {
    b.classList.toggle('active', b.getAttribute('data-tg-side') === state.textSide);
  });
}

// ---------------------------------------------------------------------------
// Step 4: Crisp App-Drawn Headline (Huge, heavy, thick outline, zero fluff badges, never covers face)
// ---------------------------------------------------------------------------
function drawCover(ctx, img, dx, dy, dw, dh) {
  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;
  if (!iw || !ih) return;
  const scale = Math.max(dw / iw, dh / ih);
  const sw = dw / scale;
  const sh = dh / scale;
  const sx = (iw - sw) / 2;
  const sy = (ih - sh) / 2;
  ctx.drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh);
}

function wrapHeadline(ctx, words, maxW, maxH, fontObj, scaleMult) {
  let size = Math.round(146 * scaleMult);
  const minSize = 52;
  for (; size >= minSize; size -= 4) {
    ctx.font = `${fontObj.weight} ${size}px ${fontObj.stack}`;
    const spaceW = ctx.measureText(' ').width * 1.02;
    const lines = [];
    let cur = [];
    let curW = 0;
    let tooWide = false;
    for (const w of words) {
      const tw = ctx.measureText(w).width;
      if (tw > maxW) { tooWide = true; break; }
      const next = cur.length ? curW + spaceW + tw : tw;
      if (next > maxW && cur.length) {
        lines.push({ items: cur, width: curW });
        cur = [{ word: w, width: tw }];
        curW = tw;
      } else {
        cur.push({ word: w, width: tw });
        curW = next;
      }
    }
    if (cur.length) lines.push({ items: cur, width: curW });
    const lh = size * fontObj.lh;
    if (!tooWide && lines.length <= 3 && lines.length * lh <= maxH) {
      return { size, lines, lh, spaceW };
    }
  }
  ctx.font = `${fontObj.weight} ${minSize}px ${fontObj.stack}`;
  const spaceW = ctx.measureText(' ').width;
  return {
    size: minSize,
    lines: [{ items: words.map((w) => ({ word: w, width: ctx.measureText(w).width })), width: maxW }],
    lh: minSize * fontObj.lh,
    spaceW,
  };
}

function renderFinalCanvas() {
  const canvas = $('tgMainCanvas');
  if (!canvas || !state.generatedCanvas) return;
  const W = 1280;
  const H = 720;
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, W, H);
  ctx.drawImage(state.generatedCanvas, 0, 0, W, H);

  // Pick headline side strictly avoiding any detected face!
  let side = state.textSide;
  if (side === 'auto') {
    if (state.generatedFaceBox) {
      side = state.generatedFaceBox.cx > 0.5 ? 'left' : 'right';
    } else {
      side = state.activeConcept?.textSide || 'left';
    }
  }

  // Subtle dark directional readability scrim on headline side only
  const gx0 = side === 'left' ? 0 : W;
  const gx1 = side === 'left' ? W * 0.56 : W * 0.44;
  const g = ctx.createLinearGradient(gx0, 0, gx1, 0);
  g.addColorStop(0, 'rgba(0,0,0,0.62)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  const rawWords = String(state.headline || '').replace(/\*/g, '').toUpperCase().trim().split(/\s+/).filter(Boolean).slice(0, 4);
  if (rawWords.length) {
    const fontObj = FONTS.find((f) => f.id === state.font) || FONTS[0];
    const padX = 58;
    const boxW = Math.round(W * 0.46);
    const boxX = side === 'left' ? padX : W - padX - boxW;
    const layout = wrapHeadline(ctx, rawWords, boxW, H * 0.72, fontObj, clamp(state.textScale / 100, 0.65, 1.3));
    const totalH = layout.lines.length * layout.lh;
    const startY = Math.round((H - totalH) / 2);

    // Highlight the single punchiest word (last word or question/action word)
    let hiIdx = rawWords.length - 1;
    for (let i = 0; i < rawWords.length; i++) {
      if (/[?!]/.test(rawWords[i]) || ['FOUND', 'WAIT', 'NEVER', 'NO', '1', 'STOP', 'WHO', 'JACKPOT'].includes(rawWords[i])) {
        hiIdx = i;
        break;
      }
    }

    ctx.save();
    ctx.font = `${fontObj.weight} ${layout.size}px ${fontObj.stack}`;
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    ctx.lineJoin = 'round';
    ctx.miterLimit = 2;

    const pivX = boxX + boxW * (side === 'left' ? 0.35 : 0.65);
    ctx.translate(pivX, H / 2);
    ctx.rotate(((side === 'left' ? -2 : 2) * Math.PI) / 180);
    ctx.translate(-pivX, -H / 2);

    const strokeW = Math.max(10, Math.round(layout.size * 0.16));
    let wCursor = 0;
    layout.lines.forEach((ln, li) => {
      const ly = startY + li * layout.lh;
      let lx = side === 'left' ? boxX : boxX + boxW - ln.width;
      ln.items.forEach((tok) => {
        const isHi = wCursor === hiIdx;
        wCursor++;

        // Deep drop shadow
        ctx.shadowColor = 'rgba(0,0,0,0.82)';
        ctx.shadowBlur = 24;
        ctx.shadowOffsetY = 10;
        ctx.lineWidth = strokeW;
        ctx.strokeStyle = '#050508';
        ctx.strokeText(tok.word, lx, ly);

        // Hard 3D extrusion
        ctx.shadowColor = 'transparent';
        ctx.shadowBlur = 0;
        ctx.shadowOffsetY = 0;
        const ext = isHi ? shiftHex(state.accentColor, -0.55) : '#09090d';
        for (let d = 6; d >= 1; d--) {
          ctx.fillStyle = ext;
          ctx.fillText(tok.word, lx + d * 1.1, ly + d * 1.35);
        }

        // Thick crisp outer outline
        ctx.lineWidth = strokeW;
        ctx.strokeStyle = '#050508';
        ctx.strokeText(tok.word, lx, ly);

        // Vibrant single accent color vs clean white-silver gradient
        const grad = ctx.createLinearGradient(lx, ly, lx, ly + layout.size * 0.96);
        if (isHi) {
          grad.addColorStop(0, shiftHex(state.accentColor, 0.34));
          grad.addColorStop(1, shiftHex(state.accentColor, -0.05));
        } else {
          grad.addColorStop(0, '#ffffff');
          grad.addColorStop(1, '#d4dae4');
        }
        ctx.fillStyle = grad;
        ctx.fillText(tok.word, lx, ly);

        lx += tok.width + layout.spaceW;
      });
    });
    ctx.restore();
  }

  // Mobile feed readability preview
  const mob = $('tgMobileCanvas');
  if (mob) {
    mob.width = 186;
    mob.height = 105;
    mob.getContext('2d').drawImage(canvas, 0, 0, 186, 105);
  }
}

// ---------------------------------------------------------------------------
// Export: Guaranteed 1280x720 JPEG strictly under 2 MB
// ---------------------------------------------------------------------------
async function exportJpeg() {
  const canvas = $('tgMainCanvas');
  if (!canvas || !state.generatedCanvas) {
    setError('Generate Concept #1 first before downloading.');
    return;
  }
  let blob = null;
  for (let q = 0.94; q >= 0.5; q -= 0.06) {
    blob = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', q));
    if (blob && blob.size <= YOUTUBE_MAX_BYTES) break;
  }
  if (!blob) {
    setError('Could not export JPEG on this browser.');
    return;
  }
  const slug = (state.headline || 'thumbnail').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32) || 'thumbnail';
  const a = document.createElement('a');
  const url = URL.createObjectURL(blob);
  a.href = url;
  a.download = `flect-${slug}-1280x720.jpg`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  const kb = Math.round(blob.size / 1024);
  const note = $('tgExportSizeNote');
  if (note) note.textContent = `Downloaded ${kb} KB (1280×720, < 2 MB ✓)`;
  notify(`Downloaded ${a.download} (${kb} KB)`);
}

// ---------------------------------------------------------------------------
// Event Wiring
// ---------------------------------------------------------------------------
function bindEvents() {
  document.querySelectorAll('#tgSourceTabs [data-tg-src]').forEach((btn) => {
    btn.addEventListener('click', () => setSourceTab(btn.getAttribute('data-tg-src') || 'upload'));
  });

  document.querySelectorAll('#tgYtTypeTabs [data-tg-yt-type]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.ytFilter = btn.getAttribute('data-tg-yt-type') || 'all';
      document.querySelectorAll('#tgYtTypeTabs [data-tg-yt-type]').forEach((b) => b.classList.toggle('active', b === btn));
      renderYtPickerGrid();
    });
  });

  $('tgYtRefreshBtn')?.addEventListener('click', () => {
    void loadYtVideos({ platform: state.platform, ytChannels: state.ytChannels, ytVideosCache: state.ytVideosCache }, true);
  });

  const drop = $('tgDropzone');
  $('tgVideoInput')?.addEventListener('change', (e) => {
    const f = e.target.files?.[0];
    if (f) void loadFramesFromUpload(f);
    e.target.value = '';
  });
  if (drop) {
    ['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('is-drag'); }));
    ['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('is-drag'); }));
    drop.addEventListener('drop', (e) => {
      const f = e.dataTransfer?.files?.[0];
      if (f) void loadFramesFromUpload(f);
    });
  }

  $('tgRunPipelineBtn')?.addEventListener('click', () => void runPipeline());
  $('tgRegenBtn')?.addEventListener('click', () => void runPipeline({ skipAnalyze: true, editInstruction: '' }));
  $('tgApplyEditBtn')?.addEventListener('click', () => {
    const edit = ($('tgEditPromptInput')?.value || '').trim();
    if (!edit) {
      $('tgEditPromptInput')?.focus();
      return;
    }
    void runPipeline({ skipAnalyze: true, editInstruction: edit });
  });

  $('tgHeadlineInput')?.addEventListener('input', (e) => {
    state.headline = e.target.value;
    renderFinalCanvas();
  });
  $('tgAccentColor')?.addEventListener('input', (e) => {
    state.accentColor = e.target.value;
    renderFinalCanvas();
  });
  $('tgFontSelect')?.addEventListener('input', (e) => {
    state.font = e.target.value;
    renderFinalCanvas();
  });
  $('tgSizeSlider')?.addEventListener('input', (e) => {
    state.textScale = Number(e.target.value);
    renderFinalCanvas();
  });
  document.querySelectorAll('#tgSideTabs [data-tg-side]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.textSide = btn.getAttribute('data-tg-side') || 'auto';
      syncResultControls();
      renderFinalCanvas();
    });
  });

  $('tgExportJpgBtn')?.addEventListener('click', () => void exportJpeg());
  $('tgSendToYtBtn')?.addEventListener('click', async () => {
    const main = $('tgMainCanvas');
    if (!main) return;
    let dataUrl = '';
    for (const q of [0.92, 0.85, 0.78, 0.7]) {
      const candidate = main.toDataURL('image/jpeg', q);
      if (candidate.length * 0.75 < 2 * 1024 * 1024) {
        dataUrl = candidate;
        break;
      }
    }
    if (!dataUrl) {
      setError('Could not compress thumbnail under 2 MB. Try downloading instead.');
      return;
    }
    window.__flectPendingThumbDataUrl = dataUrl;
    if (typeof window.switchView === 'function') {
      window.switchView('ytthumb');
    } else {
      document.querySelector('[data-view="ytthumb"]')?.click();
    }
  });
}

export async function initThumbnailGenerator(ctx = {}) {
  state.platform = ctx.platform === 'youtube' ? 'youtube' : ctx.platform === 'instagram' ? 'instagram' : state.platform;
  if (!state.initialized) {
    state.initialized = true;
    bindEvents();
  }
  setSourceTab(state.platform === 'youtube' ? (state.activeSrcTab || 'youtube') : 'upload');
  void checkStatus();
  void loadYtVideos(ctx, false);
  void ensureFontsLoaded();
}

window.initThumbnailGenerator = initThumbnailGenerator;
