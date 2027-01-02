/**
 * FLECT YouTube Live Studio — Clean Streamlabs-style Live Manager
 * Tabs:
 *   - Stats        (channel KPIs, live viewers, past streams chart & table)
 *   - Events       (Super Chats, live chat messages & recent comments)
 *   - Live Control (edit live title/description, end stream, send/moderate chat)
 *   - Chat Bot     (!discord, !specs, !ip, !rank with cooldowns & session controls)
 *   - OBS Overlays (Sub Goal bar, Live Viewer Counter, Super Chat ticker)
 */

import { renderAlertBoxTab, renderThemesTab, renderWidgetsTab } from './yt-alertbox.js?v=1';

const state = {
  channelId: '',
  ytChannelId: '',
  channelTitle: '',
  tab: 'stats',
  eventFilter: 'all',
  goalTarget: 1000,
  stats: null,
  events: null,
  bot: null,
  overlays: null,
  studioConfig: null,
  quota: null,
};

function lsCacheKey(chId) { return `flect_ls_cache_v1:${chId}`; }
function loadLocalCache(chId) {
  if (!chId) return;
  try {
    const raw = localStorage.getItem(lsCacheKey(chId));
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (parsed.stats && !state.stats) state.stats = parsed.stats;
    if (parsed.events && !state.events) state.events = parsed.events;
    if (parsed.bot && !state.bot) state.bot = parsed.bot;
    if (parsed.studioConfig && !state.studioConfig) state.studioConfig = parsed.studioConfig;
    if (parsed.quota && !state.quota) state.quota = parsed.quota;
  } catch {}
}
function saveLocalCache() {
  if (!state.channelId) return;
  try {
    localStorage.setItem(lsCacheKey(state.channelId), JSON.stringify({
      stats: state.stats,
      events: state.events,
      bot: state.bot,
      studioConfig: state.studioConfig,
      quota: state.quota,
      savedAt: Date.now(),
    }));
  } catch {}
}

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
  else console.log(`[live-studio:${tone}]`, msg);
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
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

function fmtNum(n) {
  const num = Number(n ?? 0);
  if (!Number.isFinite(num)) return '—';
  return num.toLocaleString();
}

function fmtCompact(n) {
  const num = Number(n ?? 0);
  if (!Number.isFinite(num)) return '—';
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(1)}M`;
  if (num >= 1_000) return `${(num / 1_000).toFixed(1)}K`;
  return num.toLocaleString();
}

function fmtDuration(iso) {
  if (!iso || typeof iso !== 'string') return '—';
  const m = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(iso);
  if (!m) return '—';
  const h = Number(m[1] || 0);
  const min = Number(m[2] || 0);
  const sec = Number(m[3] || 0);
  const pad = (x) => String(x).padStart(2, '0');
  return h > 0 ? `${h}:${pad(min)}:${pad(sec)}` : `${min}:${pad(sec)}`;
}

function fmtDate(isoOrMs) {
  if (!isoOrMs) return '—';
  const d = new Date(isoOrMs);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function fmtTime(isoOrMs) {
  if (!isoOrMs) return '';
  const d = new Date(isoOrMs);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

function fmtUptime(isoStart) {
  if (!isoStart) return 'Live now';
  const ms = Date.now() - Date.parse(isoStart);
  if (!Number.isFinite(ms) || ms < 0) return 'Live now';
  const totalMin = Math.floor(ms / 60000);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return h > 0 ? `${h}h ${m}m live` : `${m}m live`;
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

function shellHtml(innerHtml, isLive = false, refreshLabel = 'Refresh') {
  const q = state.quota;
  const qPct = q ? Math.min(100, Math.round((q.globalUsed / Math.max(1, q.dailyLimit)) * 100)) : 0;
  const tabs = [
    ['stats', 'Dashboard'],
    ['alertbox', 'Alert Box'],
    ['widgets', 'Widgets'],
    ['themes', 'Themes'],
    ['events', 'Events'],
    ['control', 'Live Control'],
    ['bot', 'Chat Bot'],
  ];

  return `
    <div class="ls-header bento-card">
      <div class="ls-header-left">
        <div class="ls-status-pill ${isLive ? 'is-live' : ''}">
          <span class="ls-status-dot"></span>
          <span>${isLive ? 'LIVE NOW' : 'Offline'}</span>
        </div>
        <div class="ls-header-title">
          <strong>${esc(state.channelTitle || 'YouTube Channel')}</strong>
          <span class="muted">Manage your live streams, stats, events, chat &amp; overlays in one place</span>
        </div>
      </div>
      <div class="ls-header-right">
        ${q ? `<span class="ls-usage-chip" title="Daily YouTube usage resets at midnight Pacific Time">${q.globalUsed.toLocaleString()} / ${q.dailyLimit.toLocaleString()} today (${qPct}%)</span>` : ''}
        <button type="button" id="lsRefreshBtn" class="btn-ghost btn-sm">${esc(refreshLabel)}</button>
      </div>
    </div>

    <div class="ls-tabs" role="tablist">
      ${tabs.map(([id, label]) => `<button type="button" class="ls-tab ${state.tab === id ? 'active' : ''}" data-ls-tab="${id}">${label}</button>`).join('')}
    </div>

    <div class="ls-body stack" style="gap:16px;">${innerHtml}</div>
  `;
}

function bindShellNav(onRefresh) {
  const root = el('ytLiveRoot');
  if (!root) return;
  root.querySelectorAll('[data-ls-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.tab = btn.dataset.lsTab || 'stats';
      void renderCurrentTab(false);
    });
  });
  el('lsRefreshBtn')?.addEventListener('click', () => void onRefresh());
}

// ---------------- Tab 1: Stats (#/stats) ----------------
async function renderStatsTab(force = false) {
  const root = el('ytLiveRoot');
  if (!root) return;
  if (!state.stats) {
    root.innerHTML = shellHtml(`<div class="bento-card"><div class="empty-state">Loading your YouTube stats&hellip;</div></div>`);
    bindShellNav(() => renderStatsTab(true));
    const data = await apiJson(`/api/youtube/channels/${encodeURIComponent(state.channelId)}/live-studio/stats${force ? '?refresh=1' : ''}`);
    state.stats = data;
    state.quota = data.quota || state.quota;
    saveLocalCache();
  } else if (force) {
    const data = await apiJson(`/api/youtube/channels/${encodeURIComponent(state.channelId)}/live-studio/stats?refresh=1`);
    state.stats = data;
    state.quota = data.quota || state.quota;
    saveLocalCache();
  }

  const cs = state.stats?.channelStats;
  const active = state.stats?.activeBroadcast;
  const live = state.stats?.liveDetails;
  const streams = state.stats?.pastStreams || [];
  const isLive = Boolean(active);
  const maxViews = Math.max(1, ...streams.map((s) => Number(s.views || 0)));

  const kpis = [
    {
      label: 'Subscribers',
      value: cs?.hiddenSubscriberCount ? 'Hidden' : fmtCompact(cs?.subscriberCount ?? 0),
      sub: cs?.hiddenSubscriberCount ? 'Hidden in YouTube settings' : `${fmtNum(cs?.subscriberCount ?? 0)} total`,
      tone: 'accent',
    },
    {
      label: 'Total Channel Views',
      value: fmtCompact(cs?.viewCount ?? 0),
      sub: `${fmtNum(cs?.viewCount ?? 0)} lifetime`,
      tone: 'normal',
    },
    {
      label: 'Live Viewers',
      value: isLive ? fmtNum(live?.concurrentViewers ?? 0) : '—',
      sub: isLive ? fmtUptime(live?.actualStartTime || active?.actualStartTime) : 'Start streaming to see live count',
      tone: isLive ? 'live' : 'normal',
    },
    {
      label: 'Videos & Streams',
      value: fmtCompact(cs?.videoCount ?? 0),
      sub: `${streams.length} recent live replay${streams.length === 1 ? '' : 's'}`,
      tone: 'normal',
    },
  ];

  const html = `
    <div class="ls-kpi-grid">
      ${kpis.map((k) => `
        <article class="bento-card ls-kpi-card ${k.tone === 'live' ? 'is-live' : k.tone === 'accent' ? 'is-accent' : ''}">
          <span class="ls-kpi-label">${esc(k.label)}</span>
          <strong class="ls-kpi-val">${esc(k.value)}</strong>
          <span class="muted ls-kpi-sub">${esc(k.sub)}</span>
        </article>
      `).join('')}
    </div>

    ${isLive ? `
      <article class="bento-card ls-live-banner">
        <div class="ls-live-banner-info">
          <span class="ls-status-pill is-live"><span class="ls-status-dot"></span><span>Streaming Now</span></span>
          <h3 style="margin:6px 0 4px;">${esc(active.title)}</h3>
          <div class="muted" style="font-size:0.82rem;">
            ${fmtNum(live?.concurrentViewers ?? 0)} watching &middot; ${fmtNum(live?.likes ?? 0)} likes &middot; ${fmtNum(live?.comments ?? 0)} chat/comments
          </div>
        </div>
        <div class="row" style="gap:8px;flex-wrap:wrap;">
          <a class="btn-ghost btn-sm" style="text-decoration:none;" href="https://www.youtube.com/watch?v=${encodeURIComponent(active.broadcastId)}" target="_blank" rel="noopener">Watch Live &#8599;</a>
          <button type="button" class="btn-primary btn-sm" id="lsGoControlBtn">Manage Stream</button>
        </div>
      </article>
    ` : ''}

    <div class="ls-split-grid">
      <article class="bento-card stack" style="gap:12px;">
        <div class="row" style="justify-content:space-between;align-items:center;">
          <h3 style="margin:0;font-size:1rem;">Recent Streams — Views</h3>
          <span class="muted" style="font-size:0.75rem;">Last ${Math.min(streams.length, 8)} streams</span>
        </div>
        ${streams.length === 0
          ? `<div class="empty-state">No past live streams found yet.</div>`
          : `<div class="ls-bar-list">
              ${streams.slice(0, 8).map((s) => {
                const pct = Math.max(4, Math.round((Number(s.views || 0) / maxViews) * 100));
                return `
                  <div class="ls-bar-row">
                    <div class="ls-bar-meta">
                      <span class="ls-bar-title" title="${esc(s.title)}">${esc(s.title)}</span>
                      <strong>${fmtCompact(s.views)}</strong>
                    </div>
                    <div class="ls-bar-track"><div class="ls-bar-fill" style="width:${pct}%"></div></div>
                  </div>
                `;
              }).join('')}
            </div>`}
      </article>

      <article class="bento-card stack" style="gap:12px;">
        <h3 style="margin:0;font-size:1rem;">Quick Actions</h3>
        <div class="ls-quick-grid">
          <button type="button" class="ls-quick-card" data-ls-jump="alertbox">
            <strong>Alert Box</strong>
            <span>Subs, Members &amp; Super Chats</span>
          </button>
          <button type="button" class="ls-quick-card" data-ls-jump="widgets">
            <strong>All Widgets (15)</strong>
            <span>Chat, Goals, Wheel, Boss &amp; more</span>
          </button>
          <button type="button" class="ls-quick-card" data-ls-jump="themes">
            <strong>Themes</strong>
            <span>1-click stream overlay looks</span>
          </button>
          <button type="button" class="ls-quick-card" data-ls-jump="bot">
            <strong>Chat Bot</strong>
            <span>!discord, !specs, !ip, !rank</span>
          </button>
        </div>
        <div class="ls-studio-note">
          <span>Watch time, peak retention &amp; ad revenue are shown directly in YouTube Studio.</span>
          <a href="${state.ytChannelId ? `https://studio.youtube.com/channel/${encodeURIComponent(state.ytChannelId)}/analytics/tab-overview` : 'https://studio.youtube.com'}" target="_blank" rel="noopener">Open YouTube Studio &#8599;</a>
        </div>
      </article>
    </div>

    <article class="bento-card stack" style="gap:12px;">
      <h3 style="margin:0;font-size:1rem;">Past Streams History</h3>
      ${streams.length === 0
        ? `<div class="empty-state">Go live on YouTube and your finished streams will appear here automatically.</div>`
        : `<div class="ls-table-wrap">
            <table class="ls-table">
              <thead>
                <tr>
                  <th>Stream</th>
                  <th>Date</th>
                  <th>Length</th>
                  <th style="text-align:right;">Views</th>
                  <th style="text-align:right;">Likes</th>
                  <th style="text-align:right;">Comments</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                ${streams.map((s) => `
                  <tr>
                    <td>
                      <div class="ls-stream-cell">
                        <img src="${esc(s.thumbnailUrl || `https://i.ytimg.com/vi/${encodeURIComponent(s.id)}/mqdefault.jpg`)}" alt="" loading="lazy" />
                        <span title="${esc(s.title)}">${esc(s.title)}</span>
                      </div>
                    </td>
                    <td class="muted">${fmtDate(s.publishedAt)}</td>
                    <td class="muted">${fmtDuration(s.duration)}</td>
                    <td style="text-align:right;font-weight:700;">${fmtNum(s.views)}</td>
                    <td style="text-align:right;">${fmtNum(s.likes)}</td>
                    <td style="text-align:right;">${fmtNum(s.comments)}</td>
                    <td style="text-align:right;"><a class="ls-link" href="https://www.youtube.com/watch?v=${encodeURIComponent(s.id)}" target="_blank" rel="noopener">Open &#8599;</a></td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>`}
    </article>
  `;

  root.innerHTML = shellHtml(html, isLive, 'Refresh Stats');
  bindShellNav(() => renderStatsTab(true));
  el('lsGoControlBtn')?.addEventListener('click', () => { state.tab = 'control'; void renderCurrentTab(false); });
  root.querySelectorAll('[data-ls-jump]').forEach((btn) => {
    btn.addEventListener('click', () => { state.tab = btn.dataset.lsJump || 'stats'; void renderCurrentTab(false); });
  });
}

// ---------------- Tab 2: Recent Events ----------------
async function renderEventsTab(force = false) {
  const root = el('ytLiveRoot');
  if (!root) return;
  if (!state.events || force) {
    if (!state.events) {
      root.innerHTML = shellHtml(`<div class="bento-card"><div class="empty-state">Loading recent events&hellip;</div></div>`, Boolean(state.stats?.activeBroadcast));
      bindShellNav(() => renderEventsTab(true));
    }
    const data = await apiJson(`/api/youtube/channels/${encodeURIComponent(state.channelId)}/live-studio/events${force ? '?refresh=1' : ''}`);
    state.events = data;
    state.quota = data.quota || state.quota;
    saveLocalCache();
  }

  const sc = (state.events?.superChats || []).map((s) => ({
    kind: 'superchat',
    author: s.supporterName,
    badge: s.displayString || 'Super Chat',
    text: s.commentText || 'Sent a Super Chat!',
    ts: Date.parse(s.createdAt) || 0,
    timeLabel: fmtTime(s.createdAt),
  }));
  const chat = (state.events?.chatMessages || []).map((m) => ({
    kind: 'chat',
    author: m.authorName,
    badge: 'Live Chat',
    text: m.text,
    ts: m.publishedAtMs || 0,
    timeLabel: fmtTime(m.publishedAtMs),
  }));
  const comments = (state.events?.comments || []).map((c) => ({
    kind: 'comment',
    author: c.authorName,
    badge: 'Comment',
    text: c.text,
    ts: c.publishedAtMs || 0,
    timeLabel: fmtTime(c.publishedAtMs),
  }));

  const combined = [...sc, ...chat, ...comments]
    .filter((ev) => state.eventFilter === 'all' || ev.kind === state.eventFilter)
    .sort((a, b) => b.ts - a.ts);

  const filters = [
    ['all', `All (${sc.length + chat.length + comments.length})`],
    ['superchat', `Super Chats (${sc.length})`],
    ['chat', `Live Chat (${chat.length})`],
    ['comment', `Comments (${comments.length})`],
  ];

  const html = `
    <article class="bento-card stack" style="gap:14px;">
      <div class="row" style="justify-content:space-between;flex-wrap:wrap;gap:10px;align-items:center;">
        <div class="ls-chip-row">
          ${filters.map(([k, label]) => `<button type="button" class="ls-chip ${state.eventFilter === k ? 'active' : ''}" data-ls-evf="${k}">${label}</button>`).join('')}
        </div>
        <span class="muted" style="font-size:0.78rem;">Latest activity across your channel</span>
      </div>
      ${combined.length === 0
        ? `<div class="empty-state">No events found for this filter yet. Super Chats and live chat appear here when you receive them.</div>`
        : `<div class="ls-event-list">
            ${combined.slice(0, 60).map((ev) => `
              <div class="ls-event-item is-${ev.kind}">
                <div class="row" style="justify-content:space-between;gap:8px;flex-wrap:wrap;">
                  <div class="row" style="gap:8px;align-items:center;">
                    <span class="badge ${ev.kind === 'superchat' ? 'accent' : ev.kind === 'chat' ? 'good' : ''}">${esc(ev.badge)}</span>
                    <strong>${esc(ev.author)}</strong>
                  </div>
                  <span class="muted" style="font-size:0.74rem;">${esc(ev.timeLabel)}</span>
                </div>
                <div class="ls-event-text">${esc(ev.text)}</div>
              </div>
            `).join('')}
          </div>`}
    </article>
  `;

  root.innerHTML = shellHtml(html, Boolean(state.events?.activeLiveChatId), 'Refresh Events');
  bindShellNav(() => renderEventsTab(true));
  root.querySelectorAll('[data-ls-evf]').forEach((btn) => {
    btn.addEventListener('click', () => { state.eventFilter = btn.dataset.lsEvf || 'all'; void renderEventsTab(false); });
  });
}

// ---------------- Tab 3: Live Control ----------------
async function renderControlTab(force = false) {
  const root = el('ytLiveRoot');
  if (!root) return;
  if (force || !state.stats) {
    const data = await apiJson(`/api/youtube/channels/${encodeURIComponent(state.channelId)}/live-studio/stats${force ? '?refresh=1' : ''}`);
    state.stats = data;
    state.quota = data.quota || state.quota;
  }
  if (force || !state.events) {
    const ev = await apiJson(`/api/youtube/channels/${encodeURIComponent(state.channelId)}/live-studio/events${force ? '?refresh=1' : ''}`);
    state.events = ev;
    state.quota = ev.quota || state.quota;
  }

  const active = state.stats?.activeBroadcast;
  const chatMessages = state.events?.chatMessages || [];

  if (!active) {
    const html = `
      <article class="bento-card ls-offline-card">
        <h3>You&rsquo;re not live right now</h3>
        <p class="muted">Start a live stream in YouTube Studio (or OBS), then come back here and click Refresh to edit your title, end the stream, reply in chat, or remove spam.</p>
        <div class="row" style="gap:10px;justify-content:center;flex-wrap:wrap;margin-top:8px;">
          <a href="${state.ytChannelId ? `https://studio.youtube.com/channel/${encodeURIComponent(state.ytChannelId)}/livestreaming` : 'https://www.youtube.com/live_dashboard'}" target="_blank" rel="noopener" class="btn-primary" style="text-decoration:none;padding:9px 18px;border-radius:10px;">Open YouTube Live &#8599;</a>
          <button type="button" class="btn-ghost" id="lsCheckLiveBtn">Check Again</button>
        </div>
      </article>
    `;
    root.innerHTML = shellHtml(html, false, 'Check Live');
    bindShellNav(() => renderControlTab(true));
    el('lsCheckLiveBtn')?.addEventListener('click', () => void renderControlTab(true));
    return;
  }

  const html = `
    <div class="yt-tool-grid">
      <article class="bento-card stack" style="gap:12px;">
        <div class="row" style="justify-content:space-between;align-items:center;">
          <h3 style="margin:0;font-size:1rem;">Stream Details</h3>
          <span class="ls-status-pill is-live"><span class="ls-status-dot"></span><span>Live</span></span>
        </div>
        <label class="field">
          <span class="field-label">Stream Title</span>
          <input id="lsBcTitle" class="input" maxlength="100" value="${esc(active.title || '')}" />
        </label>
        <label class="field">
          <span class="field-label">Description</span>
          <textarea id="lsBcDesc" class="input" rows="4">${esc(active.description || '')}</textarea>
        </label>
        <div class="row" style="justify-content:space-between;flex-wrap:wrap;gap:8px;">
          <button type="button" id="lsEndStreamBtn" class="btn-danger btn-sm">End Stream</button>
          <button type="button" id="lsSaveStreamBtn" class="btn-primary">Save Changes</button>
        </div>
      </article>

      <article class="bento-card stack" style="gap:12px;">
        <div class="row" style="justify-content:space-between;align-items:center;">
          <h3 style="margin:0;font-size:1rem;">Quick Live Chat</h3>
          <span class="muted" style="font-size:0.74rem;">${chatMessages.length} recent</span>
        </div>
        <div class="ls-chat-list">
          ${chatMessages.length === 0
            ? `<div class="empty-state">No chat messages yet.</div>`
            : chatMessages.map((m) => `
              <div class="ls-chat-msg">
                <div class="row" style="justify-content:space-between;gap:6px;flex-wrap:wrap;">
                  <strong>${esc(m.authorName)}</strong>
                  <div class="row" style="gap:4px;">
                    <button type="button" class="btn-ghost btn-sm" data-ls-del-msg="${esc(m.id)}">Delete</button>
                    ${m.authorChannelId ? `<button type="button" class="btn-danger btn-sm" data-ls-ban-user="${esc(m.authorChannelId)}" data-ls-ban-name="${esc(m.authorName)}">Ban</button>` : ''}
                  </div>
                </div>
                <div style="font-size:0.82rem;margin-top:3px;word-break:break-word;">${esc(m.text)}</div>
              </div>
            `).join('')}
        </div>
        ${active.liveChatId ? `
          <div class="row" style="gap:8px;flex-wrap:nowrap;">
            <input id="lsChatInput" class="input" maxlength="200" placeholder="Send a message to live chat..." style="flex:1;" />
            <button type="button" id="lsSendChatBtn" class="btn-primary btn-sm">Send</button>
          </div>
        ` : `<div class="muted" style="font-size:0.78rem;">Live chat is turned off for this stream.</div>`}
      </article>
    </div>
  `;

  root.innerHTML = shellHtml(html, true, 'Refresh');
  bindShellNav(() => renderControlTab(true));

  el('lsSaveStreamBtn')?.addEventListener('click', async () => {
    try {
      await apiJson(`/api/youtube/channels/${encodeURIComponent(state.channelId)}/live-studio/broadcast/${encodeURIComponent(active.broadcastId)}`, {
        method: 'PUT',
        body: JSON.stringify({ title: el('lsBcTitle')?.value || '', description: el('lsBcDesc')?.value || '' }),
      });
      notify('Stream title & description updated!');
      void renderControlTab(true);
    } catch (err) { notify(err.message, 'bad'); }
  });

  el('lsEndStreamBtn')?.addEventListener('click', async () => {
    if (!window.confirm('End your live stream on YouTube right now?')) return;
    try {
      await apiJson(`/api/youtube/channels/${encodeURIComponent(state.channelId)}/live-studio/broadcast/${encodeURIComponent(active.broadcastId)}/transition`, {
        method: 'POST',
        body: JSON.stringify({ status: 'complete' }),
      });
      notify('Stream ended.');
      void renderControlTab(true);
    } catch (err) { notify(err.message, 'bad'); }
  });

  el('lsSendChatBtn')?.addEventListener('click', async () => {
    const txt = (el('lsChatInput')?.value || '').trim();
    if (!txt || !active.liveChatId) return;
    try {
      await apiJson(`/api/youtube/channels/${encodeURIComponent(state.channelId)}/live-studio/chat/send`, {
        method: 'POST',
        body: JSON.stringify({ liveChatId: active.liveChatId, messageText: txt }),
      });
      notify('Message sent to live chat!');
      void renderControlTab(true);
    } catch (err) { notify(err.message, 'bad'); }
  });

  root.querySelectorAll('[data-ls-del-msg]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        await apiJson(`/api/youtube/channels/${encodeURIComponent(state.channelId)}/live-studio/chat/${encodeURIComponent(btn.dataset.lsDelMsg)}`, { method: 'DELETE' });
        notify('Chat message deleted.');
        void renderControlTab(true);
      } catch (err) { notify(err.message, 'bad'); }
    });
  });

  root.querySelectorAll('[data-ls-ban-user]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const name = btn.dataset.lsBanName || 'this user';
      if (!window.confirm(`Temporarily timeout ${name} for 5 minutes?`)) return;
      try {
        await apiJson(`/api/youtube/channels/${encodeURIComponent(state.channelId)}/live-studio/chat/ban`, {
          method: 'POST',
          body: JSON.stringify({ liveChatId: active.liveChatId, authorChannelId: btn.dataset.lsBanUser, banType: 'temporary' }),
        });
        notify(`${name} timed out for 5 minutes.`);
        void renderControlTab(true);
      } catch (err) { notify(err.message, 'bad'); }
    });
  });
}

// ---------------- Tab 4: Chat Bot ----------------
async function renderBotTab(force = false) {
  const root = el('ytLiveRoot');
  if (!root) return;
  if (force || !state.bot) {
    const data = await apiJson(`/api/youtube/channels/${encodeURIComponent(state.channelId)}/live-bot`);
    state.bot = data;
    state.quota = data.quota || state.quota;
  }

  const data = state.bot;
  const cfg = data.config || {};
  const cmds = cfg.commands || {};
  const running = (data.sessions || []).find((s) => s.status === 'running');

  const html = `
    <div class="yt-tool-grid">
      <article class="bento-card stack" style="gap:12px;">
        <div class="row" style="justify-content:space-between;align-items:center;">
          <h3 style="margin:0;font-size:1rem;">Auto-Reply Commands</h3>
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
          <label class="field"><span class="field-label">Per-user wait (seconds)</span><input id="ytLiveUserCd" class="input" type="number" min="5" max="600" value="${Number(cfg.userCooldownSec || 30)}" /></label>
          <label class="field"><span class="field-label">Global wait (seconds)</span><input id="ytLiveGlobalCd" class="input" type="number" min="2" max="120" value="${Number(cfg.globalCooldownSec || 5)}" /></label>
        </div>
        <label class="yt-check-row">
          <input id="ytLiveSpamMod" type="checkbox" ${cfg.spamModEnabled ? 'checked' : ''} />
          <span>Automatically remove scam links &amp; spam messages in live chat</span>
        </label>
        <button type="button" id="ytLiveSaveBtn" class="btn-primary">Save Bot Settings</button>
      </article>

      <article class="bento-card stack" style="gap:12px;">
        <div class="row" style="justify-content:space-between;align-items:center;">
          <h3 style="margin:0;font-size:1rem;">Chat Bot Session</h3>
          <span class="badge ${running ? 'good' : 'warn'}">${running ? 'Running' : 'Idle'}</span>
        </div>
        <div class="muted" style="font-size:0.8rem;">
          ${running ? `Started ${fmtTime(running.startedAt)}` : 'Go live on YouTube first, then click Start Session.'}
        </div>
        <div class="row" style="gap:8px;flex-wrap:wrap;">
          ${running
            ? `<button type="button" id="ytLiveTickBtn" class="btn-ghost btn-sm">Check Chat Now</button>
               <button type="button" id="ytLiveStopBtn" class="btn-danger btn-sm">Stop Session</button>`
            : `<button type="button" id="ytLiveStartBtn" class="btn-primary btn-sm">Start Session</button>`}
        </div>
        <h4 style="margin:8px 0 0;font-size:0.86rem;">Recent Bot Activity (${(data.logs || []).length})</h4>
        <div class="stack" style="gap:6px;max-height:290px;overflow:auto;">
          ${(data.logs || []).length === 0
            ? `<div class="empty-state">No bot replies yet.</div>`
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

  root.innerHTML = shellHtml(html, Boolean(state.stats?.activeBroadcast), 'Refresh Bot');
  bindShellNav(() => renderBotTab(true));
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
      notify('Chat Bot settings saved!');
      void renderBotTab(true);
    } catch (err) { notify(err.message, 'bad'); }
  });

  el('ytLiveStartBtn')?.addEventListener('click', async () => {
    try {
      await apiJson(`/api/youtube/channels/${encodeURIComponent(state.channelId)}/live-bot/sessions/start`, { method: 'POST' });
      notify('Chat Bot session started!');
      void renderBotTab(true);
    } catch (err) { notify(err.message, 'bad'); }
  });

  el('ytLiveStopBtn')?.addEventListener('click', async () => {
    try {
      await apiJson(`/api/youtube/channels/${encodeURIComponent(state.channelId)}/live-bot/sessions/stop`, { method: 'POST' });
      notify('Chat Bot session stopped.');
      void renderBotTab(true);
    } catch (err) { notify(err.message, 'bad'); }
  });

  el('ytLiveTickBtn')?.addEventListener('click', async () => {
    try {
      const out = await apiJson(`/api/youtube/channels/${encodeURIComponent(state.channelId)}/live-bot/tick`, { method: 'POST' });
      notify(`Checked ${out.result.polled} message(s), sent ${out.result.replied} reply(ies).`);
      void renderBotTab(true);
    } catch (err) { notify(err.message, 'bad'); }
  });
}

// ---------------- Tab 5: OBS Overlays ----------------
async function renderOverlaysTab(force = false) {
  const root = el('ytLiveRoot');
  if (!root) return;
  if (force || !state.overlays) {
    const data = await apiJson(`/api/youtube/channels/${encodeURIComponent(state.channelId)}/live-studio/overlays?goal=${encodeURIComponent(state.goalTarget)}`);
    state.overlays = data;
  }
  const urls = state.overlays?.urls || {};
  const cards = [
    { key: 'subgoal', title: 'Subscriber Goal Bar', desc: 'Shows your live progress toward your subscriber target.', url: urls.subgoal || '', height: 92 },
    { key: 'viewers', title: 'Live Viewer Counter', desc: 'Clean badge showing live watching count on stream.', url: urls.viewers || '', height: 74 },
    { key: 'superchats', title: 'Recent Super Chats', desc: 'Displays your newest Super Chats right on your screen.', url: urls.superchats || '', height: 140 },
  ];

  const html = `
    <article class="bento-card stack" style="gap:12px;">
      <div class="row" style="justify-content:space-between;flex-wrap:wrap;gap:12px;align-items:center;">
        <div>
          <h3 style="margin:0 0 2px;font-size:1rem;">OBS Browser Source Overlays</h3>
          <div class="muted" style="font-size:0.8rem;">In OBS: <strong>Sources &rarr; + &rarr; Browser</strong> &rarr; paste any link below. Background is transparent automatically.</div>
        </div>
        <div class="row" style="gap:8px;align-items:center;">
          <label class="muted" style="font-size:0.8rem;" for="lsGoalInput">Sub Goal:</label>
          <input id="lsGoalInput" class="input" type="number" min="10" style="width:120px;" value="${Number(state.goalTarget)}" />
          <button type="button" id="lsUpdateGoalBtn" class="btn-primary btn-sm">Update</button>
        </div>
      </div>
    </article>

    <div class="ls-overlay-grid">
      ${cards.map((c) => `
        <article class="bento-card stack" style="gap:10px;">
          <div>
            <h4 style="margin:0 0 2px;">${esc(c.title)}</h4>
            <div class="muted" style="font-size:0.78rem;">${esc(c.desc)}</div>
          </div>
          <div class="ls-overlay-preview">
            <iframe src="${esc(c.url)}" height="${c.height}" loading="lazy" title="${esc(c.title)}"></iframe>
          </div>
          <div class="row" style="gap:8px;">
            <input class="input" readonly value="${esc(c.url)}" style="flex:1;font-size:0.74rem;" />
            <button type="button" class="btn-primary btn-sm" data-ls-copy="${esc(c.url)}">Copy Link</button>
          </div>
        </article>
      `).join('')}
    </div>
  `;

  root.innerHTML = shellHtml(html, Boolean(state.stats?.activeBroadcast), 'Refresh');
  bindShellNav(() => renderOverlaysTab(true));

  el('lsUpdateGoalBtn')?.addEventListener('click', () => {
    const val = Number(el('lsGoalInput')?.value || 1000);
    state.goalTarget = Number.isFinite(val) && val >= 10 ? Math.floor(val) : 1000;
    void renderOverlaysTab(true);
  });

  root.querySelectorAll('[data-ls-copy]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(btn.dataset.lsCopy || '');
        notify('Overlay link copied! Paste it into OBS Browser Source.');
      } catch {
        notify('Select the link box and press Ctrl+C.', 'bad');
      }
    });
  });
}

async function ensureStudioConfig(force = false) {
  if (!force && state.studioConfig) return state.studioConfig;
  const data = await apiJson(`/api/youtube/channels/${encodeURIComponent(state.channelId)}/live-studio/config`);
  state.studioConfig = data;
  saveLocalCache();
  return data;
}

async function renderCurrentTab(force = false) {
  try {
    if (!state.channelId) {
      const root = el('ytLiveRoot');
      if (root) {
        root.innerHTML = `<article class="bento-card"><div class="empty-state">Connect your YouTube channel first to open Live Studio. <a href="/connect-youtube" class="btn btn-primary btn-sm" style="margin-left:8px;">Connect YouTube</a></div></article>`;
      }
      return;
    }
    if (state.tab === 'stats') await renderStatsTab(force);
    else if (state.tab === 'alertbox') {
      const root = el('ytLiveRoot');
      const studioData = await ensureStudioConfig(force);
      renderAlertBoxTab({
        root, shellHtml, bindShellNav, apiJson, notify, channelId: state.channelId, studioData,
        onRefresh: () => renderCurrentTab(true),
        onOpenThemes: () => { state.tab = 'themes'; void renderCurrentTab(false); },
      });
    } else if (state.tab === 'widgets') {
      const root = el('ytLiveRoot');
      const studioData = await ensureStudioConfig(force);
      renderWidgetsTab({
        root, shellHtml, bindShellNav, apiJson, notify, channelId: state.channelId, studioData,
        onRefresh: () => renderCurrentTab(true),
        onOpenAlertBox: () => { state.tab = 'alertbox'; void renderCurrentTab(false); },
      });
    } else if (state.tab === 'themes') {
      const root = el('ytLiveRoot');
      const studioData = await ensureStudioConfig(force);
      renderThemesTab({
        root, shellHtml, bindShellNav, apiJson, notify, channelId: state.channelId, studioData,
        onRefresh: () => renderCurrentTab(true),
      });
    } else if (state.tab === 'events') await renderEventsTab(force);
    else if (state.tab === 'control') await renderControlTab(force);
    else if (state.tab === 'bot') await renderBotTab(force);
    else if (state.tab === 'overlays') await renderOverlaysTab(force);
  } catch (err) {
    notify(err.message || 'Could not load Live Studio.', 'bad');
  }
}

export async function initYouTubeToolView(_view, ctx = {}) {
  const ch = (ctx.ytChannels || [])[0] || null;
  if (ch?.id && ch.id !== state.channelId) {
    state.stats = null;
    state.events = null;
    state.bot = null;
    state.overlays = null;
    state.studioConfig = null;
  }
  state.channelId = ch?.id || '';
  state.ytChannelId = ch?.channelId || '';
  state.channelTitle = ch?.title || '';
  loadLocalCache(state.channelId);
  await renderCurrentTab(false);
}

window.initYouTubeToolView = initYouTubeToolView;
