/**
 * FLECT YouTube Live Chat Bot UI Module (lazy-loaded on the Live Chat Bot view only).
 * Handles !discord, !specs, !ip, !rank with cooldowns, loop protection, quota display & worker instructions.
 *
 * Security rule: never exposes API keys, model names, or upstream provider names.
 */

const state = {
  channelId: '',
  channelTitle: '',
  quota: null,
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
  else console.log(`[yt-live:${tone}]`, msg);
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
  box.innerHTML = `<article class="bento-card"><div class="empty-state">Connect a YouTube channel first to use Live Chat Bot. <a href="/connect-youtube" class="btn btn-primary btn-sm" style="margin-left:8px;">Connect YouTube</a></div></article>`;
}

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

export async function initYouTubeToolView(_view, ctx = {}) {
  const ch = (ctx.ytChannels || [])[0] || null;
  state.channelId = ch?.id || '';
  state.channelTitle = ch?.title || '';
  try {
    await loadLiveBotView();
  } catch (err) {
    notify(err.message || 'Could not load Live Chat Bot.', 'bad');
  }
}

window.initYouTubeToolView = initYouTubeToolView;
