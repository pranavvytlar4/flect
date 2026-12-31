/**
 * FLECT YouTube Tools UI Module (lazy-loaded on YouTube tool views only).
 * Covers:
 *   1. Set Thumbnail (thumbnails.set) — 1280x720, < 2 MB, preview & confirm
 *   2. Comment Moderation (comments.setModerationStatus) — heldForReview, dry-run, undo
 *   3. Title/Description/Tags Optimizer (videos.update) — 5 titles, edit & approve, restore
 *   4. Auto First Comment (commentThreads.insert) — new public uploads, manual pin link
 *   5. Growth Alerts (videos.list) — daily metrics & below-baseline alerts
 *   6. Live Chat Bot (liveChatMessages) — !discord/!specs/!ip/!rank, cooldowns, worker guide
 *
 * Security rule: never exposes API keys, model names, or upstream provider names.
 */

const state = {
  channelId: '',
  channelTitle: '',
  videos: [],
  quota: null,
  selectedThumbFileDataUrl: '',
  selectedThumbFileMeta: '',
  thumbVideoId: '',
  thumbFilter: 'all',
  optVideoId: '',
  optFilter: 'all',
  optCurrentMeta: null,
  optSuggestions: null,
  activeView: '',
};

const el = (id) => document.getElementById(id);
const esc = (v) =>
  String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

function notify(msg, tone = 'good') {
  if (typeof window.toast === 'function') window.toast(msg, tone);
  else console.log(`[yt-tools:${tone}]`, msg);
}

async function apiJson(url, opts = {}) {
  const res = await fetch(url, {
    credentials: 'same-origin',
    headers: {
      ...(opts.body && typeof opts.body === 'string' ? { 'Content-Type': 'application/json' } : {}),
      ...(opts.headers || {}),
    },
    ...opts,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

function renderQuotaBanner(quota) {
  if (quota) state.quota = quota;
  const q = state.quota;
  if (!q) return;
  const pct = Math.min(100, Math.round((q.globalUsed / Math.max(1, q.dailyLimit)) * 100));
  const tone = q.remaining <= q.reserve ? 'bad' : pct >= 70 ? 'warn' : 'good';
  document.querySelectorAll('.yt-quota-banner').forEach((node) => {
    node.innerHTML = `
      <div class="row" style="justify-content:space-between;gap:10px;flex-wrap:wrap;width:100%;">
        <div class="row" style="gap:8px;align-items:center;">
          <span class="badge ${tone}">Quota ${q.globalUsed.toLocaleString()} / ${q.dailyLimit.toLocaleString()}</span>
          <span class="muted" style="font-size:0.76rem;">${q.remaining.toLocaleString()} units left today (${q.reserve} reserved for manual actions) &middot; resets midnight PT</span>
        </div>
        <span class="muted" style="font-size:0.74rem;">Channel used: ${q.channelUsed.toLocaleString()}</span>
      </div>
      <div class="yt-quota-track"><div class="yt-quota-fill is-${tone}" style="width:${pct}%;"></div></div>
    `;
  });
}

function videoThumbUrl(vOrId) {
  if (typeof vOrId === 'string') return `https://i.ytimg.com/vi/${encodeURIComponent(vOrId)}/mqdefault.jpg`;
  return vOrId?.thumbnailUrl || (vOrId?.id ? `https://i.ytimg.com/vi/${encodeURIComponent(vOrId.id)}/mqdefault.jpg` : '');
}

function renderVideoPickerHtml(selectedId, filter, prefix) {
  const tabs = [
    ['all', 'All'],
    ['video', 'Videos'],
    ['short', 'Shorts'],
    ['live', 'Lives'],
  ];
  const filtered = state.videos.filter((v) => filter === 'all' || v.type === filter);
  return `
    <div class="yt-picker-wrap">
      <div class="row" style="justify-content:space-between;gap:8px;flex-wrap:wrap;align-items:center;">
        <div class="tabs tg-mini-tabs" data-ytp-tabs="${esc(prefix)}">
          ${tabs.map(([k, label]) => `<button type="button" class="tab-btn ${filter === k ? 'active' : ''}" data-ytp-filter="${k}">${label}</button>`).join('')}
        </div>
        <div class="row" style="gap:8px;align-items:center;">
          <span class="muted" style="font-size:0.74rem;">${filtered.length} shown</span>
          <button type="button" class="btn-ghost btn-sm" data-ytp-refresh="${esc(prefix)}">Refresh</button>
        </div>
      </div>
      ${filtered.length === 0
        ? `<div class="empty-state" style="padding:18px;">No ${filter === 'all' ? 'videos' : `${filter}s`} found.</div>`
        : `<div class="yt-picker-grid" data-ytp-grid="${esc(prefix)}">
            ${filtered.map((v) => {
              const isSel = v.id === selectedId;
              const badge = v.type === 'short' ? 'SHORT' : v.type === 'live' ? 'LIVE' : 'VIDEO';
              return `
                <button type="button" class="yt-picker-card ${isSel ? 'is-selected' : ''}" data-ytp-pick="${esc(v.id)}" data-ytp-prefix="${esc(prefix)}" title="${esc(v.title)}">
                  <div class="yt-picker-thumb">
                    <img src="${esc(videoThumbUrl(v))}" alt="${esc(v.title)}" loading="lazy" />
                    <span class="yt-picker-badge">${badge}</span>
                    ${isSel ? `<span class="yt-picker-check">&#10003;</span>` : ''}
                  </div>
                  <div class="yt-picker-title">${esc(v.title)}</div>
                </button>
              `;
            }).join('')}
          </div>`}
    </div>
  `;
}

function bindVideoPicker(root, prefix, { onFilter, onPick, onRefresh }) {
  root.querySelectorAll(`[data-ytp-tabs="${prefix}"] [data-ytp-filter]`).forEach((btn) => {
    btn.addEventListener('click', () => onFilter(btn.dataset.ytpFilter || 'all'));
  });
  root.querySelectorAll(`[data-ytp-pick][data-ytp-prefix="${prefix}"]`).forEach((btn) => {
    btn.addEventListener('click', () => onPick(btn.dataset.ytpPick || ''));
  });
  root.querySelector(`[data-ytp-refresh="${prefix}"]`)?.addEventListener('click', () => onRefresh());
}

async function ensureChannelVideos(force = false) {
  if (!state.channelId) return;
  if (!force && state.videos.length > 0) return;
  const res = await apiJson(`/api/youtube/channels/${encodeURIComponent(state.channelId)}/videos${force ? '?refresh=1' : ''}`);
  state.videos = Array.isArray(res.videos) ? res.videos : [];
}

function parseLinesOrCsv(raw) {
  return String(raw || '')
    .split(/[\n,]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function bindToggleLabel(inputId) {
  const inp = el(inputId);
  if (!inp) return;
  const label = inp.closest('.switch')?.querySelector('.yt-switch-state');
  const sync = () => {
    if (!label) return;
    label.textContent = inp.checked ? 'ON' : 'OFF';
    label.style.color = inp.checked ? 'var(--good)' : 'var(--muted)';
  };
  sync();
  inp.addEventListener('change', sync);
}

function formatWhen(ts) {
  if (!ts) return '—';
  try {
    return new Date(Number(ts)).toLocaleString();
  } catch {
    return '—';
  }
}

function noChannelNotice(containerId) {
  const box = el(containerId);
  if (!box) return;
  box.innerHTML = `<article class="bento-card"><div class="empty-state">Connect a YouTube channel first to use this tool. <a href="/connect-youtube" class="btn btn-primary btn-sm" style="margin-left:8px;">Connect YouTube</a></div></article>`;
}

// ---------------- Feature #1: Set Thumbnail ----------------
async function loadThumbView(prefillDataUrl = '', prefillVideoId = '') {
  if (!state.channelId) return noChannelNotice('ytThumbRoot');
  const root = el('ytThumbRoot');
  if (!root) return;
  await ensureChannelVideos(false);
  const hist = await apiJson(`/api/youtube/channels/${encodeURIComponent(state.channelId)}/thumbnails/history`);
  renderQuotaBanner(hist.quota);

  const selectedId = prefillVideoId || state.thumbVideoId || state.videos[0]?.id || '';
  state.thumbVideoId = selectedId;
  const selectedVideo = state.videos.find((v) => v.id === selectedId) || null;
  if (prefillDataUrl) {
    state.selectedThumbFileDataUrl = prefillDataUrl;
    state.selectedThumbFileMeta = 'Loaded from Thumbnail Studio (1280×720 JPEG)';
  }

  root.innerHTML = `
    <div class="yt-quota-banner bento-card"></div>
    <article class="bento-card stack" style="gap:10px;">
      <div class="row" style="justify-content:space-between;gap:8px;flex-wrap:wrap;">
        <h3 style="margin:0;">1. Pick a Video</h3>
        ${selectedVideo ? `<span class="badge accent">Selected: ${esc(selectedVideo.title.slice(0, 42))}${selectedVideo.title.length > 42 ? '…' : ''}</span>` : ''}
      </div>
      ${renderVideoPickerHtml(selectedId, state.thumbFilter, 'thumb')}
    </article>

    <div class="yt-tool-grid">
      <article class="bento-card stack" style="gap:14px;">
        <div>
          <h3 style="margin:0 0 4px;">2. Upload Thumbnail to YouTube</h3>
          <div class="muted" style="font-size:0.8rem;">Preview the image, confirm, then upload. Requires <strong>1280&times;720</strong> JPEG or PNG strictly <strong>under 2 MB</strong> (50 quota units).</div>
        </div>
        <label class="field">
          <span class="field-label">Thumbnail Image (1280&times;720, &lt; 2 MB)</span>
          <input id="ytThumbFileInput" class="input" type="file" accept="image/jpeg,image/png,.jpg,.jpeg,.png" />
        </label>
        <div id="ytThumbMeta" class="muted" style="font-size:0.78rem;">${esc(state.selectedThumbFileMeta || 'No image selected yet.')}</div>
        <div id="ytThumbPreviewWrap" class="yt-thumb-preview ${state.selectedThumbFileDataUrl ? '' : 'hidden'}">
          <img id="ytThumbPreviewImg" src="${esc(state.selectedThumbFileDataUrl)}" alt="Thumbnail preview" />
        </div>
        <label class="yt-check-row">
          <input id="ytThumbConfirm" type="checkbox" />
          <span>I checked the preview and want to replace this video&rsquo;s YouTube thumbnail.</span>
        </label>
        <div class="row" style="justify-content:flex-end;flex-wrap:wrap;gap:8px;">
          <button type="button" id="ytThumbUploadBtn" class="btn-primary">Upload to YouTube</button>
        </div>
        <div id="ytThumbErr" class="yt-inline-err hidden"></div>
      </article>

      <article class="bento-card stack" style="gap:10px;">
        <h3 style="margin:0;">Recent Uploads</h3>
        <div class="stack" style="gap:8px;max-height:420px;overflow:auto;">
          ${(hist.uploads || []).length === 0
            ? `<div class="empty-state">No thumbnails uploaded from FLECT yet.</div>`
            : (hist.uploads || []).map((u) => `
              <div class="yt-log-item yt-log-with-thumb">
                <a class="yt-mini-thumb" href="https://www.youtube.com/watch?v=${encodeURIComponent(u.videoId)}" target="_blank" rel="noopener">
                  <img src="${esc(videoThumbUrl(u.videoId))}" alt="Video thumbnail" loading="lazy" />
                </a>
                <div style="min-width:0;flex:1;">
                  <div class="row" style="justify-content:space-between;gap:8px;">
                    <span class="badge ${u.status === 'uploaded' ? 'good' : 'bad'}">${esc(u.status)}</span>
                    <span class="muted" style="font-size:0.72rem;">${formatWhen(u.createdAt)}</span>
                  </div>
                  <div style="font-size:0.8rem;margin-top:4px;">
                    <a href="https://www.youtube.com/watch?v=${encodeURIComponent(u.videoId)}" target="_blank" rel="noopener">${esc(u.videoId)}</a>
                    &middot; ${(u.sizeBytes / 1024).toFixed(0)} KB &middot; ${esc(u.mimeType)}
                  </div>
                  ${u.errorMessage ? `<div class="muted" style="font-size:0.74rem;color:var(--bad);margin-top:2px;">${esc(u.errorMessage)}</div>` : ''}
                </div>
              </div>
            `).join('')}
        </div>
      </article>
    </div>
  `;
  renderQuotaBanner(hist.quota);

  bindVideoPicker(root, 'thumb', {
    onFilter: (f) => { state.thumbFilter = f; void loadThumbView(state.selectedThumbFileDataUrl, state.thumbVideoId); },
    onPick: (vid) => { state.thumbVideoId = vid; void loadThumbView(state.selectedThumbFileDataUrl, vid); },
    onRefresh: async () => { await ensureChannelVideos(true); void loadThumbView(state.selectedThumbFileDataUrl, state.thumbVideoId); },
  });

  el('ytThumbFileInput')?.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    const errBox = el('ytThumbErr');
    errBox?.classList.add('hidden');
    if (!file) return;
    if (!['image/jpeg', 'image/png'].includes(file.type)) {
      if (errBox) { errBox.textContent = 'Select a JPEG or PNG file.'; errBox.classList.remove('hidden'); }
      return;
    }
    if (file.size >= 2 * 1024 * 1024) {
      if (errBox) { errBox.textContent = `File must be strictly under 2 MB (${(file.size / (1024 * 1024)).toFixed(2)} MB).`; errBox.classList.remove('hidden'); }
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const img = new Image();
      img.onload = () => {
        if (img.width !== 1280 || img.height !== 720) {
          if (errBox) { errBox.textContent = `Image must be exactly 1280×720 (got ${img.width}×${img.height}).`; errBox.classList.remove('hidden'); }
          state.selectedThumbFileDataUrl = '';
          el('ytThumbPreviewWrap')?.classList.add('hidden');
          return;
        }
        state.selectedThumbFileDataUrl = dataUrl;
        state.selectedThumbFileMeta = `${file.name} — ${img.width}×${img.height}, ${(file.size / 1024).toFixed(0)} KB`;
        const meta = el('ytThumbMeta');
        if (meta) meta.textContent = state.selectedThumbFileMeta;
        const pImg = el('ytThumbPreviewImg');
        if (pImg) pImg.src = dataUrl;
        el('ytThumbPreviewWrap')?.classList.remove('hidden');
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  });

  el('ytThumbUploadBtn')?.addEventListener('click', async () => {
    const errBox = el('ytThumbErr');
    errBox?.classList.add('hidden');
    const videoId = state.thumbVideoId || '';
    if (!videoId) { if (errBox) { errBox.textContent = 'Select a YouTube video first.'; errBox.classList.remove('hidden'); } return; }
    if (!state.selectedThumbFileDataUrl) { if (errBox) { errBox.textContent = 'Choose a valid 1280×720 image under 2 MB first.'; errBox.classList.remove('hidden'); } return; }
    if (!el('ytThumbConfirm')?.checked) { if (errBox) { errBox.textContent = 'Tick the confirmation checkbox before uploading.'; errBox.classList.remove('hidden'); } return; }

    const btn = el('ytThumbUploadBtn');
    btn.disabled = true;
    btn.textContent = 'Uploading…';
    try {
      const out = await apiJson(`/api/youtube/channels/${encodeURIComponent(state.channelId)}/videos/${encodeURIComponent(videoId)}/thumbnail`, {
        method: 'POST',
        body: JSON.stringify({ imageDataUrl: state.selectedThumbFileDataUrl }),
      });
      renderQuotaBanner(out.quota);
      notify('Thumbnail uploaded to YouTube!');
      state.selectedThumbFileDataUrl = '';
      state.selectedThumbFileMeta = '';
      void loadThumbView('', videoId);
    } catch (err) {
      if (errBox) { errBox.textContent = err.message; errBox.classList.remove('hidden'); }
      notify(err.message, 'bad');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Upload to YouTube';
    }
  });
}

// ---------------- Feature #2: Comment Moderation ----------------
async function loadModerationView() {
  if (!state.channelId) return noChannelNotice('ytModRoot');
  const root = el('ytModRoot');
  if (!root) return;
  const data = await apiJson(`/api/youtube/channels/${encodeURIComponent(state.channelId)}/moderation`);
  const cfg = data.config || {};

  root.innerHTML = `
    <div class="yt-quota-banner bento-card"></div>
    <div class="yt-tool-note">
      <strong>Safe defaults:</strong> Off by default &middot; holds flagged comments for review (<strong>never deletes</strong>) &middot; Undo available. ${esc(data.liveChatNote || '')}
    </div>
    <div class="yt-tool-grid">
      <article class="bento-card stack" style="gap:12px;">
        <div class="row" style="justify-content:space-between;align-items:center;">
          <h3 style="margin:0;">Moderation Rules</h3>
          <label class="switch">
            <span class="yt-switch-state" style="font-size:0.78rem;font-weight:700;">${data.enabled ? 'ON' : 'OFF'}</span>
            <input id="ytModEnabled" type="checkbox" ${data.enabled ? 'checked' : ''} />
            <span class="switch-track"><span class="switch-thumb"></span></span>
          </label>
        </div>
        <label class="yt-check-row">
          <input id="ytModDryRun" type="checkbox" ${cfg.dryRun !== false ? 'checked' : ''} />
          <span><strong>Dry-Run Mode</strong> (log matches without changing YouTube comments — 0 write units)</span>
        </label>
        <div class="row" style="gap:16px;flex-wrap:wrap;font-size:0.84rem;">
          <label class="yt-check-row" style="width:auto;"><input id="ytModScam" type="checkbox" ${cfg.scamLinksEnabled !== false ? 'checked' : ''} /><span>Scam links</span></label>
          <label class="yt-check-row" style="width:auto;"><input id="ytModPromo" type="checkbox" ${cfg.selfPromoEnabled !== false ? 'checked' : ''} /><span>Self-promo</span></label>
        </div>
        <label class="field">
          <span class="field-label">Repeat spam threshold (same comment count)</span>
          <input id="ytModRepeat" class="input" type="number" min="2" max="10" value="${Number(cfg.repeatSpamThreshold || 3)}" />
        </label>
        <label class="field">
          <span class="field-label">Banned words (comma or newline separated)</span>
          <textarea id="ytModBanned" class="input" rows="3" placeholder="free nitro, scam, promo...">${esc((cfg.bannedWords || []).join('\n'))}</textarea>
        </label>
        <label class="field">
          <span class="field-label">Trusted users (channel ID or @handle — always skipped)</span>
          <textarea id="ytModTrusted" class="input" rows="2" placeholder="@BestFriend&#10;UCxxxxxxxx">${esc((cfg.trustedAuthors || []).join('\n'))}</textarea>
        </label>
        <div class="row" style="justify-content:space-between;flex-wrap:wrap;gap:8px;">
          <button type="button" id="ytModRunBtn" class="btn-ghost">Run Check Now</button>
          <button type="button" id="ytModSaveBtn" class="btn-primary">Save Settings</button>
        </div>
      </article>

      <article class="bento-card stack" style="gap:10px;">
        <h3 style="margin:0;">Moderation Log (${(data.actions || []).length})</h3>
        <div class="stack" style="gap:8px;max-height:500px;overflow:auto;">
          ${(data.actions || []).length === 0
            ? `<div class="empty-state">No flagged comments yet.</div>`
            : (data.actions || []).map((a) => `
              <div class="yt-log-item">
                <div class="row" style="justify-content:space-between;gap:8px;flex-wrap:wrap;">
                  <div class="row" style="gap:6px;">
                    <span class="badge ${a.actionStatus === 'undone' ? 'good' : a.isDryRun ? 'warn' : a.actionStatus === 'error' ? 'bad' : 'accent'}">${esc(a.actionStatus.replace(/_/g, ' '))}</span>
                    <strong style="font-size:0.78rem;">${esc(a.authorName)}</strong>
                    <span class="muted" style="font-size:0.72rem;">${esc(a.matchedRule)}</span>
                  </div>
                  ${a.actionStatus === 'held_for_review' && !a.isDryRun
                    ? `<button type="button" class="btn-ghost btn-sm" data-yt-undo-mod="${esc(a.id)}">Undo</button>`
                    : `<span class="muted" style="font-size:0.72rem;">${formatWhen(a.createdAt)}</span>`}
                </div>
                <div style="font-size:0.8rem;margin-top:4px;word-break:break-word;">${esc(a.commentText)}</div>
              </div>
            `).join('')}
        </div>
      </article>
    </div>
  `;
  renderQuotaBanner(data.quota);
  bindToggleLabel('ytModEnabled');

  el('ytModSaveBtn')?.addEventListener('click', async () => {
    try {
      await apiJson(`/api/youtube/channels/${encodeURIComponent(state.channelId)}/moderation/settings`, {
        method: 'PUT',
        body: JSON.stringify({
          enabled: Boolean(el('ytModEnabled')?.checked),
          dryRun: Boolean(el('ytModDryRun')?.checked),
          scamLinksEnabled: Boolean(el('ytModScam')?.checked),
          selfPromoEnabled: Boolean(el('ytModPromo')?.checked),
          repeatSpamThreshold: Number(el('ytModRepeat')?.value || 3),
          bannedWords: parseLinesOrCsv(el('ytModBanned')?.value),
          trustedAuthors: parseLinesOrCsv(el('ytModTrusted')?.value),
        }),
      });
      notify('Moderation settings saved.');
      void loadModerationView();
    } catch (err) { notify(err.message, 'bad'); }
  });

  el('ytModRunBtn')?.addEventListener('click', async () => {
    const btn = el('ytModRunBtn');
    btn.disabled = true; btn.textContent = 'Checking…';
    try {
      const out = await apiJson(`/api/youtube/channels/${encodeURIComponent(state.channelId)}/moderation/run`, { method: 'POST' });
      notify(`Checked ${out.result.checked} comments — ${out.result.flagged} flagged${out.result.dryRun ? ' (dry run)' : `, ${out.result.held} held`}.`);
      void loadModerationView();
    } catch (err) { notify(err.message, 'bad'); }
    finally { btn.disabled = false; btn.textContent = 'Run Check Now'; }
  });

  root.querySelectorAll('[data-yt-undo-mod]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        await apiJson(`/api/youtube/channels/${encodeURIComponent(state.channelId)}/moderation/${encodeURIComponent(btn.dataset.ytUndoMod)}/undo`, { method: 'POST' });
        notify('Comment restored to published.');
        void loadModerationView();
      } catch (err) { notify(err.message, 'bad'); }
    });
  });
}

// ---------------- Feature #3: Title / Description / Tags Optimizer ----------------
async function loadOptimizerView(videoIdOverride = '') {
  if (!state.channelId) return noChannelNotice('ytOptRoot');
  const root = el('ytOptRoot');
  if (!root) return;
  await ensureChannelVideos(false);
  const selectedId = videoIdOverride || state.optVideoId || state.videos[0]?.id || '';
  state.optVideoId = selectedId;

  let metaData = null;
  if (selectedId) {
    try {
      metaData = await apiJson(`/api/youtube/channels/${encodeURIComponent(state.channelId)}/videos/${encodeURIComponent(selectedId)}/metadata`);
      state.optCurrentMeta = metaData.video;
    } catch (err) {
      notify(err.message, 'bad');
    }
  }
  const v = metaData?.video;
  const snaps = metaData?.snapshots || [];
  const sug = state.optSuggestions;

  root.innerHTML = `
    <div class="yt-quota-banner bento-card"></div>
    <article class="bento-card stack" style="gap:12px;">
      <div class="row" style="justify-content:space-between;gap:8px;flex-wrap:wrap;">
        <h3 style="margin:0;">1. Pick a Video</h3>
        ${v ? `<span class="badge accent">${esc(v.title.slice(0, 48))}${v.title.length > 48 ? '…' : ''}</span>` : ''}
      </div>
      ${renderVideoPickerHtml(selectedId, state.optFilter, 'opt')}
      <div class="row" style="gap:10px;flex-wrap:wrap;align-items:center;padding-top:4px;border-top:1px solid var(--border);">
        <input id="ytOptNotes" class="input" style="flex:1;min-width:220px;" placeholder="Optional focus (e.g. GTA RP police chase, Hindi/English)" />
        <button type="button" id="ytOptGenerateBtn" class="btn-primary">Suggest 5 Titles &amp; Tags</button>
      </div>
    </article>

    <div class="yt-tool-grid">
      <article class="bento-card stack" style="gap:12px;">
        <h3 style="margin:0;">Edit &amp; Approve</h3>
        <div class="muted" style="font-size:0.76rem;">Saving keeps category, language, and other fields untouched. Old version is saved automatically so you can restore anytime.</div>
        ${sug?.titles?.length ? `
          <div class="stack" style="gap:6px;">
            <span class="field-label">Click a suggested title (${sug.mode === 'ai' ? 'AI draft' : 'Smart template'}):</span>
            ${sug.titles.map((t) => `<button type="button" class="yt-tpl-btn" data-yt-pick-title="${esc(t)}"><strong>${esc(t)}</strong></button>`).join('')}
          </div>
        ` : ''}
        <label class="field">
          <span class="field-label">Title (&le; 100 chars)</span>
          <input id="ytOptTitle" class="input" maxlength="100" value="${esc(v?.title || '')}" />
        </label>
        <label class="field">
          <span class="field-label">Description</span>
          <textarea id="ytOptDesc" class="input" rows="6">${esc(sug?.description ?? v?.description ?? '')}</textarea>
        </label>
        ${sug?.hashtags?.length ? `<div class="muted" style="font-size:0.78rem;">Suggested hashtags: <strong>${esc(sug.hashtags.join(' '))}</strong></div>` : ''}
        <label class="field">
          <span class="field-label">Tags (comma separated)</span>
          <textarea id="ytOptTags" class="input" rows="2">${esc((sug?.tags ?? v?.tags ?? []).join(', '))}</textarea>
        </label>
        <label class="yt-check-row">
          <input id="ytOptConfirm" type="checkbox" />
          <span>I reviewed these changes and want to update YouTube (51 quota units).</span>
        </label>
        <button type="button" id="ytOptSaveBtn" class="btn-primary">Approve &amp; Save to YouTube</button>
      </article>

      <article class="bento-card stack" style="gap:10px;">
        <h3 style="margin:0;">Saved Versions (Restore)</h3>
        <div class="stack" style="gap:8px;max-height:460px;overflow:auto;">
          ${snaps.length === 0
            ? `<div class="empty-state">Snapshots appear here automatically before every edit.</div>`
            : snaps.map((s) => `
              <div class="yt-log-item">
                <div class="row" style="justify-content:space-between;gap:8px;">
                  <span class="badge">${esc(s.source === 'pre_restore' ? 'Before restore' : 'Before edit')}</span>
                  <button type="button" class="btn-ghost btn-sm" data-yt-restore-snap="${esc(s.id)}">Restore</button>
                </div>
                <strong style="font-size:0.8rem;display:block;margin-top:4px;">${esc(s.title)}</strong>
                <div class="muted" style="font-size:0.72rem;margin-top:2px;">${formatWhen(s.createdAt)} &middot; ${s.tags.length} tags</div>
              </div>
            `).join('')}
        </div>
      </article>
    </div>
  `;
  if (metaData?.quota) renderQuotaBanner(metaData.quota);

  bindVideoPicker(root, 'opt', {
    onFilter: (f) => { state.optFilter = f; void loadOptimizerView(state.optVideoId); },
    onPick: (vid) => { state.optVideoId = vid; state.optSuggestions = null; void loadOptimizerView(vid); },
    onRefresh: async () => { await ensureChannelVideos(true); void loadOptimizerView(state.optVideoId); },
  });

  el('ytOptGenerateBtn')?.addEventListener('click', async () => {
    const vid = state.optVideoId || selectedId;
    if (!vid) return;
    const btn = el('ytOptGenerateBtn');
    btn.disabled = true; btn.textContent = 'Generating…';
    try {
      const out = await apiJson(`/api/youtube/channels/${encodeURIComponent(state.channelId)}/videos/${encodeURIComponent(vid)}/optimize`, {
        method: 'POST',
        body: JSON.stringify({
          title: el('ytOptTitle')?.value || v?.title || '',
          description: el('ytOptDesc')?.value || v?.description || '',
          tags: parseLinesOrCsv(el('ytOptTags')?.value),
          notes: el('ytOptNotes')?.value || '',
        }),
      });
      state.optSuggestions = out.suggestions;
      notify('Draft suggestions ready — edit and approve before saving.');
      void loadOptimizerView(vid);
    } catch (err) { notify(err.message, 'bad'); }
    finally { btn.disabled = false; btn.textContent = 'Suggest 5 Titles & Tags'; }
  });

  root.querySelectorAll('[data-yt-pick-title]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const inp = el('ytOptTitle');
      if (inp) inp.value = btn.dataset.ytPickTitle || '';
    });
  });

  el('ytOptSaveBtn')?.addEventListener('click', async () => {
    const vid = state.optVideoId || selectedId;
    if (!vid) return;
    if (!el('ytOptConfirm')?.checked) { notify('Tick the confirmation checkbox first.', 'bad'); return; }
    const btn = el('ytOptSaveBtn');
    btn.disabled = true; btn.textContent = 'Saving…';
    try {
      await apiJson(`/api/youtube/channels/${encodeURIComponent(state.channelId)}/videos/${encodeURIComponent(vid)}/metadata`, {
        method: 'PUT',
        body: JSON.stringify({
          title: el('ytOptTitle')?.value || '',
          description: el('ytOptDesc')?.value || '',
          tags: parseLinesOrCsv(el('ytOptTags')?.value),
        }),
      });
      state.optSuggestions = null;
      notify('Saved to YouTube! Old version backed up for restore.');
      void loadOptimizerView(vid);
    } catch (err) { notify(err.message, 'bad'); }
    finally { btn.disabled = false; btn.textContent = 'Approve & Save to YouTube'; }
  });

  root.querySelectorAll('[data-yt-restore-snap]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const vid = state.optVideoId || selectedId;
      try {
        await apiJson(`/api/youtube/channels/${encodeURIComponent(state.channelId)}/videos/${encodeURIComponent(vid)}/restore/${encodeURIComponent(btn.dataset.ytRestoreSnap)}`, { method: 'POST' });
        state.optSuggestions = null;
        notify('Restored previous video version!');
        void loadOptimizerView(vid);
      } catch (err) { notify(err.message, 'bad'); }
    });
  });
}

// ---------------- Feature #4: Auto First Comment ----------------
async function loadFirstCommentView() {
  if (!state.channelId) return noChannelNotice('ytFirstRoot');
  const root = el('ytFirstRoot');
  if (!root) return;
  const data = await apiJson(`/api/youtube/channels/${encodeURIComponent(state.channelId)}/first-comment`);
  const cfg = data.config || {};

  root.innerHTML = `
    <div class="yt-quota-banner bento-card"></div>
    <div class="yt-tool-note">
      <strong>Manual pinning:</strong> ${esc(data.pinNote || '')} Only uploads published <em>after</em> you turn this ON receive the comment.
    </div>
    <div class="yt-tool-grid">
      <article class="bento-card stack" style="gap:12px;">
        <div class="row" style="justify-content:space-between;align-items:center;">
          <h3 style="margin:0;">First Comment Template</h3>
          <label class="switch">
            <span class="yt-switch-state" style="font-size:0.78rem;font-weight:700;">${data.enabled ? 'ON' : 'OFF'}</span>
            <input id="ytFirstEnabled" type="checkbox" ${data.enabled ? 'checked' : ''} />
            <span class="switch-track"><span class="switch-thumb"></span></span>
          </label>
        </div>
        <label class="field">
          <span class="field-label">Comment Template <span class="inline-hint">Supports <code>{{title}}</code> &amp; <code>{{channel}}</code></span></span>
          <textarea id="ytFirstTemplate" class="input" rows="5" placeholder="Thanks for watching {{title}}! Join our Discord or check the gear list in the description.">${esc(cfg.templateText || '')}</textarea>
        </label>
        ${cfg.enabledAt ? `<div class="muted" style="font-size:0.74rem;">Watching new public uploads since ${formatWhen(cfg.enabledAt)}</div>` : ''}
        <div class="row" style="justify-content:space-between;flex-wrap:wrap;gap:8px;">
          <button type="button" id="ytFirstRunBtn" class="btn-ghost">Check New Uploads Now</button>
          <button type="button" id="ytFirstSaveBtn" class="btn-primary">Save Settings</button>
        </div>
      </article>

      <article class="bento-card stack" style="gap:10px;">
        <h3 style="margin:0;">Posted History (${(data.history || []).length})</h3>
        <div class="stack" style="gap:8px;max-height:420px;overflow:auto;">
          ${(data.history || []).length === 0
            ? `<div class="empty-state">No first comments posted yet.</div>`
            : (data.history || []).map((h) => `
              <div class="yt-log-item yt-log-with-thumb">
                <a class="yt-mini-thumb" href="https://www.youtube.com/watch?v=${encodeURIComponent(h.videoId)}" target="_blank" rel="noopener">
                  <img src="${esc(videoThumbUrl(h.videoId))}" alt="Video thumbnail" loading="lazy" />
                </a>
                <div style="min-width:0;flex:1;">
                  <div class="row" style="justify-content:space-between;gap:8px;flex-wrap:wrap;">
                    <span class="badge ${h.status === 'posted' ? 'good' : 'bad'}">${esc(h.status)}</span>
                    <a class="btn-ghost btn-sm" style="text-decoration:none;" href="https://studio.youtube.com/video/${encodeURIComponent(h.videoId)}/comments" target="_blank" rel="noopener">Pin in Studio &rarr;</a>
                  </div>
                  <div style="font-size:0.8rem;margin-top:4px;">${esc(h.templateText)}</div>
                  <div class="muted" style="font-size:0.72rem;margin-top:2px;">Video: ${esc(h.videoId)} &middot; ${formatWhen(h.createdAt)}</div>
                </div>
              </div>
            `).join('')}
        </div>
      </article>
    </div>
  `;
  renderQuotaBanner(data.quota);
  bindToggleLabel('ytFirstEnabled');

  el('ytFirstSaveBtn')?.addEventListener('click', async () => {
    try {
      await apiJson(`/api/youtube/channels/${encodeURIComponent(state.channelId)}/first-comment/settings`, {
        method: 'PUT',
        body: JSON.stringify({
          enabled: Boolean(el('ytFirstEnabled')?.checked),
          templateText: el('ytFirstTemplate')?.value || '',
        }),
      });
      notify('Auto First Comment settings saved.');
      void loadFirstCommentView();
    } catch (err) { notify(err.message, 'bad'); }
  });

  el('ytFirstRunBtn')?.addEventListener('click', async () => {
    try {
      const out = await apiJson(`/api/youtube/channels/${encodeURIComponent(state.channelId)}/first-comment/run`, { method: 'POST' });
      notify(`Checked ${out.result.checked} upload(s) — posted ${out.result.posted}.`);
      void loadFirstCommentView();
    } catch (err) { notify(err.message, 'bad'); }
  });
}

// ---------------- Feature #5: Growth Alerts ----------------
async function loadGrowthView() {
  if (!state.channelId) return noChannelNotice('ytGrowthRoot');
  const root = el('ytGrowthRoot');
  if (!root) return;
  const data = await apiJson(`/api/youtube/channels/${encodeURIComponent(state.channelId)}/growth`);
  const cfg = data.config || {};
  const openAlerts = (data.alerts || []).filter((a) => !a.dismissedAt);

  root.innerHTML = `
    <div class="yt-quota-banner bento-card"></div>
    <article class="bento-card stack" style="gap:12px;">
      <div class="row" style="justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;">
        <div class="row" style="gap:14px;align-items:center;">
          <h3 style="margin:0;">Daily Growth Alerts</h3>
          <label class="switch">
            <span class="yt-switch-state" style="font-size:0.78rem;font-weight:700;">${data.enabled ? 'ON' : 'OFF'}</span>
            <input id="ytGrowthEnabled" type="checkbox" ${data.enabled ? 'checked' : ''} />
            <span class="switch-track"><span class="switch-thumb"></span></span>
          </label>
        </div>
        <div class="row" style="gap:8px;flex-wrap:wrap;">
          <label class="row" style="gap:6px;font-size:0.8rem;">
            <span>Flag below % of median:</span>
            <input id="ytGrowthPct" class="input" type="number" min="10" max="90" style="width:74px;" value="${Number(cfg.thresholdPct || 50)}" />
          </label>
          <button type="button" id="ytGrowthSaveBtn" class="btn-ghost btn-sm">Save</button>
          <button type="button" id="ytGrowthSnapBtn" class="btn-primary btn-sm">Take Snapshot Now</button>
        </div>
      </div>
    </article>

    <div class="yt-tool-grid">
      <article class="bento-card stack" style="gap:10px;">
        <h3 style="margin:0;">Flagged Videos (${openAlerts.length})</h3>
        <div class="stack" style="gap:8px;max-height:420px;overflow:auto;">
          ${openAlerts.length === 0
            ? `<div class="empty-state">No underperforming alerts right now.</div>`
            : openAlerts.map((a) => `
              <div class="yt-log-item yt-log-with-thumb">
                <a class="yt-mini-thumb" href="https://www.youtube.com/watch?v=${encodeURIComponent(a.videoId)}" target="_blank" rel="noopener">
                  <img src="${esc(videoThumbUrl(a.videoId))}" alt="Video thumbnail" loading="lazy" />
                </a>
                <div style="min-width:0;flex:1;">
                  <div class="row" style="justify-content:space-between;gap:8px;">
                    <span class="badge warn">Below Baseline</span>
                    <button type="button" class="btn-ghost btn-sm" data-yt-dismiss-alert="${esc(a.id)}">Dismiss</button>
                  </div>
                  <div style="font-size:0.82rem;margin-top:4px;">${esc(a.metricReason)}</div>
                  <div class="row" style="gap:10px;margin-top:6px;font-size:0.74rem;">
                    <a href="https://www.youtube.com/watch?v=${encodeURIComponent(a.videoId)}" target="_blank" rel="noopener">Watch video</a>
                    <span class="muted">${esc(a.metricDate)}</span>
                  </div>
                </div>
              </div>
            `).join('')}
        </div>
      </article>

      <article class="bento-card stack" style="gap:10px;">
        <h3 style="margin:0;">Daily Metrics (${(data.metrics || []).length})</h3>
        <div class="stack" style="gap:6px;max-height:420px;overflow:auto;">
          ${(data.metrics || []).length === 0
            ? `<div class="empty-state">Click &ldquo;Take Snapshot Now&rdquo; to store today&rsquo;s views, likes &amp; comments (~2 quota units).</div>`
            : (data.metrics || []).slice(0, 30).map((m) => `
              <div class="yt-log-item yt-log-with-thumb">
                <a class="yt-mini-thumb" href="https://www.youtube.com/watch?v=${encodeURIComponent(m.videoId)}" target="_blank" rel="noopener">
                  <img src="${esc(videoThumbUrl(m.videoId))}" alt="Video thumbnail" loading="lazy" />
                </a>
                <div style="min-width:0;flex:1;">
                  <div class="row" style="justify-content:space-between;gap:8px;">
                    <strong style="font-size:0.8rem;">${esc(m.title)}</strong>
                    <span class="muted" style="font-size:0.72rem;">${esc(m.metricDate)}</span>
                  </div>
                  <div class="muted" style="font-size:0.76rem;margin-top:2px;">
                    ${m.views.toLocaleString()} views &middot; ${m.likes.toLocaleString()} likes &middot; ${m.comments.toLocaleString()} comments
                  </div>
                </div>
              </div>
            `).join('')}
        </div>
      </article>
    </div>
  `;
  renderQuotaBanner(data.quota);
  bindToggleLabel('ytGrowthEnabled');

  el('ytGrowthSaveBtn')?.addEventListener('click', async () => {
    try {
      await apiJson(`/api/youtube/channels/${encodeURIComponent(state.channelId)}/growth/settings`, {
        method: 'PUT',
        body: JSON.stringify({
          enabled: Boolean(el('ytGrowthEnabled')?.checked),
          thresholdPct: Number(el('ytGrowthPct')?.value || 50),
        }),
      });
      notify('Growth alert settings saved.');
      void loadGrowthView();
    } catch (err) { notify(err.message, 'bad'); }
  });

  el('ytGrowthSnapBtn')?.addEventListener('click', async () => {
    const btn = el('ytGrowthSnapBtn');
    btn.disabled = true; btn.textContent = 'Capturing…';
    try {
      const out = await apiJson(`/api/youtube/channels/${encodeURIComponent(state.channelId)}/growth/snapshot`, { method: 'POST' });
      notify(`Captured ${out.result.capturedVideos} video(s); ${out.result.alertsCreated} new alert(s).`);
      void loadGrowthView();
    } catch (err) { notify(err.message, 'bad'); }
    finally { btn.disabled = false; btn.textContent = 'Take Snapshot Now'; }
  });

  root.querySelectorAll('[data-yt-dismiss-alert]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        await apiJson(`/api/youtube/channels/${encodeURIComponent(state.channelId)}/growth/alerts/${encodeURIComponent(btn.dataset.ytDismissAlert)}/dismiss`, { method: 'POST' });
        void loadGrowthView();
      } catch (err) { notify(err.message, 'bad'); }
    });
  });
}

// ---------------- Feature #6: Live Chat Bot ----------------
async function loadLiveBotView() {
  if (!state.channelId) return noChannelNotice('ytLiveRoot');
  const root = el('ytLiveRoot');
  if (!root) return;
  const data = await apiJson(`/api/youtube/channels/${encodeURIComponent(state.channelId)}/live-bot`);
  const cfg = data.config || {};
  const cmds = cfg.commands || {};
  const running = (data.sessions || []).find((s) => s.status === 'running');

  root.innerHTML = `
    <div class="yt-quota-banner bento-card"></div>
    <div class="yt-tool-note">
      <strong>Persistent worker required for full streams:</strong> Serverless functions cannot stay open for hours. Run <code>.\\worker\\start-local.ps1</code> ($0/mo while streaming) or deploy <code>worker/Dockerfile</code> to Oracle Always Free ($0/mo), Fly.io (~$2.20/mo), Railway ($5/mo min), or Render ($7/mo).
    </div>
    <div class="yt-tool-grid">
      <article class="bento-card stack" style="gap:12px;">
        <div class="row" style="justify-content:space-between;align-items:center;">
          <h3 style="margin:0;">Bot Commands &amp; Cooldowns</h3>
          <label class="switch">
            <span class="yt-switch-state" style="font-size:0.78rem;font-weight:700;">${data.enabled ? 'ON' : 'OFF'}</span>
            <input id="ytLiveEnabled" type="checkbox" ${data.enabled ? 'checked' : ''} />
            <span class="switch-track"><span class="switch-thumb"></span></span>
          </label>
        </div>
        <label class="field"><span class="field-label">!discord</span><input id="ytCmdDiscord" class="input" maxlength="200" value="${esc(cmds['!discord'] || '')}" /></label>
        <label class="field"><span class="field-label">!specs</span><input id="ytCmdSpecs" class="input" maxlength="200" value="${esc(cmds['!specs'] || '')}" /></label>
        <label class="field"><span class="field-label">!ip</span><input id="ytCmdIp" class="input" maxlength="200" value="${esc(cmds['!ip'] || '')}" /></label>
        <label class="field"><span class="field-label">!rank</span><input id="ytCmdRank" class="input" maxlength="200" value="${esc(cmds['!rank'] || '')}" /></label>
        <div class="form-2col">
          <label class="field"><span class="field-label">Per-user cooldown (s)</span><input id="ytLiveUserCd" class="input" type="number" min="5" max="600" value="${Number(cfg.userCooldownSec || 30)}" /></label>
          <label class="field"><span class="field-label">Global cooldown (s)</span><input id="ytLiveGlobalCd" class="input" type="number" min="2" max="120" value="${Number(cfg.globalCooldownSec || 5)}" /></label>
        </div>
        <label class="yt-check-row">
          <input id="ytLiveSpamMod" type="checkbox" ${cfg.spamModEnabled ? 'checked' : ''} />
          <span>Delete scam/banned messages in live chat (uses liveChatMessages.delete, 50 units each)</span>
        </label>
        <button type="button" id="ytLiveSaveBtn" class="btn-primary">Save Bot Settings</button>
      </article>

      <article class="bento-card stack" style="gap:12px;">
        <div class="row" style="justify-content:space-between;align-items:center;">
          <h3 style="margin:0;">Live Session</h3>
          <span class="badge ${running ? 'good' : 'warn'}">${running ? 'Running' : 'Idle'}</span>
        </div>
        ${running ? `<div class="muted" style="font-size:0.78rem;">Broadcast: ${esc(running.broadcastId)} &middot; Started ${formatWhen(running.startedAt)}</div>` : `<div class="muted" style="font-size:0.78rem;">Go live on YouTube, then click Start Session.</div>`}
        <div class="row" style="gap:8px;flex-wrap:wrap;">
          ${running
            ? `<button type="button" id="ytLiveTickBtn" class="btn-ghost btn-sm">Test Poll Once</button>
               <button type="button" id="ytLiveStopBtn" class="btn-danger btn-sm">Stop Session</button>`
            : `<button type="button" id="ytLiveStartBtn" class="btn-primary btn-sm">Start Session</button>`}
        </div>
        <h4 style="margin:6px 0 0;font-size:0.86rem;">Recent Live Chat Actions (${(data.logs || []).length})</h4>
        <div class="stack" style="gap:6px;max-height:300px;overflow:auto;">
          ${(data.logs || []).length === 0
            ? `<div class="empty-state">No live chat replies logged yet.</div>`
            : (data.logs || []).map((l) => `
              <div class="yt-log-item">
                <div class="row" style="justify-content:space-between;gap:8px;">
                  <span class="badge ${l.status === 'replied' ? 'good' : l.status === 'error' ? 'bad' : 'warn'}">${esc(l.status.replace(/_/g, ' '))}</span>
                  <span class="muted" style="font-size:0.7rem;">${esc(l.authorName)} &middot; ${esc(l.command || '')}</span>
                </div>
                ${l.replyText ? `<div style="font-size:0.78rem;margin-top:2px;">${esc(l.replyText)}</div>` : ''}
              </div>
            `).join('')}
        </div>
      </article>
    </div>
  `;
  renderQuotaBanner(data.quota);
  bindToggleLabel('ytLiveEnabled');

  el('ytLiveSaveBtn')?.addEventListener('click', async () => {
    try {
      await apiJson(`/api/youtube/channels/${encodeURIComponent(state.channelId)}/live-bot/settings`, {
        method: 'PUT',
        body: JSON.stringify({
          enabled: Boolean(el('ytLiveEnabled')?.checked),
          commands: {
            '!discord': el('ytCmdDiscord')?.value || '',
            '!specs': el('ytCmdSpecs')?.value || '',
            '!ip': el('ytCmdIp')?.value || '',
            '!rank': el('ytCmdRank')?.value || '',
          },
          userCooldownSec: Number(el('ytLiveUserCd')?.value || 30),
          globalCooldownSec: Number(el('ytLiveGlobalCd')?.value || 5),
          spamModEnabled: Boolean(el('ytLiveSpamMod')?.checked),
        }),
      });
      notify('Live Chat Bot settings saved.');
      void loadLiveBotView();
    } catch (err) { notify(err.message, 'bad'); }
  });

  el('ytLiveStartBtn')?.addEventListener('click', async () => {
    try {
      await apiJson(`/api/youtube/channels/${encodeURIComponent(state.channelId)}/live-bot/sessions/start`, { method: 'POST' });
      notify('Live Chat Bot session started! Run the worker script for continuous replies.');
      void loadLiveBotView();
    } catch (err) { notify(err.message, 'bad'); }
  });

  el('ytLiveStopBtn')?.addEventListener('click', async () => {
    try {
      await apiJson(`/api/youtube/channels/${encodeURIComponent(state.channelId)}/live-bot/sessions/stop`, { method: 'POST' });
      notify('Live Chat Bot session stopped.');
      void loadLiveBotView();
    } catch (err) { notify(err.message, 'bad'); }
  });

  el('ytLiveTickBtn')?.addEventListener('click', async () => {
    try {
      const out = await apiJson(`/api/youtube/channels/${encodeURIComponent(state.channelId)}/live-bot/tick`, { method: 'POST' });
      notify(`Polled ${out.result.polled} message(s), replied ${out.result.replied}.`);
      void loadLiveBotView();
    } catch (err) { notify(err.message, 'bad'); }
  });
}

export async function initYouTubeToolView(view, ctx = {}) {
  state.activeView = view;
  const ch = (ctx.ytChannels || [])[0] || null;
  state.channelId = ch?.id || '';
  state.channelTitle = ch?.title || '';
  if (Array.isArray(ctx.ytVideos) && ctx.ytVideos.length > 0) {
    state.videos = ctx.ytVideos;
  }

  try {
    if (view === 'ytthumb') await loadThumbView(ctx.prefillDataUrl || '', ctx.prefillVideoId || '');
    else if (view === 'ytmod') await loadModerationView();
    else if (view === 'ytopt') await loadOptimizerView();
    else if (view === 'ytfirst') await loadFirstCommentView();
    else if (view === 'ytgrowth') await loadGrowthView();
    else if (view === 'ytlive') await loadLiveBotView();
  } catch (err) {
    notify(err.message || 'Could not load YouTube tool.', 'bad');
  }
}

window.initYouTubeToolView = initYouTubeToolView;
