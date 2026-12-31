const VIEW_TITLES = {
  overview: 'Home',
  rules: 'Automations',
  templates: 'Templates',
  content: 'My Content',
  builder: 'Automation Builder',
  simulator: 'Test DM',
  logs: 'Logs',
  inbox: 'Automation Inbox',
  analytics: 'Analytics',
  audience: 'Audience Insights',
  youtube: 'YouTube',
  ytcontent: 'My Content',
  ytlogs: 'YouTube Logs',
  ytthumb: 'Set Thumbnail',
  ytmod: 'Comment Moderation',
  ytopt: 'Title & Tags AI',
  ytfirst: 'Auto First Comment',
  ytgrowth: 'Growth Alerts',
  ytlive: 'Live Chat Bot',
  thumbnails: 'Thumbnail Studio',
  settings: 'Settings',
};

const CHANNEL_LABELS = {
  dm: 'IG DM',
  comment: 'IG Comment',
  mention: 'Story Mention',
  ig_dm: 'IG DM',
  ig_comment: 'IG Comment',
  ig_mention: 'Story Mention',
  yt_comment: 'YouTube',
};

const RULE_TEMPLATES = {
  welcome: {
    name: 'Welcome & Help Menu',
    matchType: 'exact',
    keywords: 'hi, hello, hey, help, menu',
    priority: 10,
    channels: ['dm'],
    publicReplyText: '',
    replyText: 'Hi! Thanks for reaching out to @{{username}}. Tap an option below or reply with a keyword.',
    quickReplies: [
      { title: 'Pricing', payload: 'pricing' },
      { title: 'Book a Call', payload: 'book' },
      { title: 'Support', payload: 'support' },
    ],
  },
  comment_link: {
    name: 'Comment → DM Link',
    matchType: 'contains',
    keywords: 'link, send, details, guide, info',
    priority: 15,
    channels: ['comment'],
    publicReplyText: 'Just sent you a DM with the link!',
    replyText: 'Hey {{username}}! Here is the link you asked for: https://example.com',
    quickReplies: [],
  },
  story_mention: {
    name: 'Story Mention Thanks',
    matchType: 'contains',
    keywords: 'mention, story_mention',
    priority: 18,
    channels: ['mention'],
    publicReplyText: '',
    replyText: 'Thanks so much for the shoutout, {{username}}! We appreciate you.',
    quickReplies: [],
  },
  pricing: {
    name: 'Pricing & Plans',
    matchType: 'contains',
    keywords: 'price, pricing, cost, plans, rates',
    priority: 20,
    channels: ['dm', 'comment'],
    publicReplyText: 'Check your DMs for our plans!',
    replyText: 'Thanks for asking about pricing at @{{username}}! Here are our plans: https://example.com/pricing',
    quickReplies: [{ title: 'Book a Call', payload: 'book' }],
  },
  guide_drop: {
    name: 'Free Guide / PDF Drop',
    matchType: 'contains',
    keywords: 'guide, pdf, free, checklist',
    priority: 16,
    channels: ['comment'],
    publicReplyText: 'Sent the guide to your DMs!',
    replyText: 'Hey {{username}}! Here is your free guide: https://example.com/guide',
    quickReplies: [],
  },
  giveaway_follow: {
    name: 'Follower-Only Drop',
    matchType: 'contains',
    keywords: 'win, drop, join, enter',
    priority: 14,
    channels: ['comment'],
    publicReplyText: 'Check your DMs to unlock it!',
    replyText: 'You are in, {{username}}! Here is your exclusive link: https://example.com/reward',
    requireFollow: true,
    followPromptText: 'Hey {{username}}! Follow us first, then tap below to unlock your link.',
    quickReplies: [],
  },
};

const state = {
  apiKey: sessionStorage.getItem('ig_admin_key') || '',
  authenticated: false,
  role: null,
  status: null,
  accounts: [],
  selectedAccountId: null,
  selectedAccount: null,
  rules: [],
  logs: [],
  activeView: 'overview',
  logFilter: 'all',
  logSearch: '',
  logChannel: 'all',
  ruleSearch: '',
  igMediaCache: {},
  ytVideosCache: {},
  ytRulesByCh: {},
  ytContentCat: 'video',
};

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function toast(message, kind = 'good') {
  const container = document.getElementById('toastContainer');
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.innerHTML = `<span style="width:8px;height:8px;border-radius:50%;background:${kind === 'bad' ? 'var(--bad)' : 'var(--good)'};flex-shrink:0;"></span><span>${esc(message)}</span>`;
  container.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transform = 'translateY(6px)';
    el.style.transition = 'all 0.2s ease';
    setTimeout(() => el.remove(), 220);
  }, 3400);
}
window.toast = toast;

async function api(path, options = {}) {
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  };
  if (state.apiKey) {
    headers['x-api-key'] = state.apiKey;
  }
  const res = await fetch(path, {
    ...options,
    credentials: 'same-origin',
    headers,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

/* Theme System (Light & Dark) */
function getTheme() {
  return document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
}

function setTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  try {
    localStorage.setItem('ig_theme', theme);
  } catch (e) {}
}

/* ReactBits Cursor Spotlight — only update the single hovered card inside rAF (zero layout thrash) */
let spotlightRaf = null;
document.addEventListener(
  'mousemove',
  (e) => {
    const target = e.target;
    const card = target && target.closest ? target.closest('.bento-card') : null;
    if (!card) return;
    const cx = e.clientX;
    const cy = e.clientY;
    if (spotlightRaf) return;
    spotlightRaf = requestAnimationFrame(() => {
      spotlightRaf = null;
      const rect = card.getBoundingClientRect();
      card.style.setProperty('--mouse-x', `${cx - rect.left}px`);
      card.style.setProperty('--mouse-y', `${cy - rect.top}px`);
    });
  },
  { passive: true }
);

/* Instant Stale-While-Revalidate UI snapshot cache (NO secrets or tokens) */
const DASH_CACHE_KEY = 'flect_dash_cache_v1';
state.authChecked = false;

function saveDashCache() {
  try {
    const mediaByAcc = {};
    Object.keys(state.igMediaCache || {}).forEach((id) => {
      const entry = state.igMediaCache[id];
      if (entry && Array.isArray(entry.media)) {
        mediaByAcc[id] = { media: entry.media.slice(0, 12), warning: null };
      }
    });
    const storiesByAcc = {};
    Object.keys(state.igStoriesCache || {}).forEach((id) => {
      const entry = state.igStoriesCache[id];
      if (entry && Array.isArray(entry.stories)) {
        storiesByAcc[id] = { stories: entry.stories.slice(0, 12), warning: null };
      }
    });
    localStorage.setItem(
      DASH_CACHE_KEY,
      JSON.stringify({
        ts: Date.now(),
        accounts: state.accounts || [],
        selectedAccountId: state.selectedAccountId || null,
        ytChannels: state.ytChannels || [],
        rules: (state.rules || []).slice(0, 100),
        logs: (state.logs || []).slice(0, 50),
        rulesCount: state.rules ? state.rules.length : 0,
        logsCount: state.logs ? state.logs.length : 0,
        igMediaCache: mediaByAcc,
        igStoriesCache: storiesByAcc,
      })
    );
  } catch {}
}

function clearDashCache() {
  try {
    localStorage.removeItem(DASH_CACHE_KEY);
  } catch {}
}

function hydrateDashCache() {
  try {
    const raw = localStorage.getItem(DASH_CACHE_KEY);
    if (!raw) return false;
    const c = JSON.parse(raw);
    if (!c || typeof c !== 'object') return false;
    // Ignore snapshots older than 6 hours
    if (c.ts && Date.now() - c.ts > 6 * 60 * 60 * 1000) return false;
    if (Array.isArray(c.accounts) && c.accounts.length > 0) {
      state.accounts = c.accounts;
      state.selectedAccountId =
        c.selectedAccountId && c.accounts.some((a) => a.id === c.selectedAccountId)
          ? c.selectedAccountId
          : c.accounts[0].id;
      state.selectedAccount = c.accounts.find((a) => a.id === state.selectedAccountId) || c.accounts[0];
    }
    if (Array.isArray(c.ytChannels) && c.ytChannels.length > 0) {
      state.ytChannels = c.ytChannels;
    }
    if (c.igMediaCache && typeof c.igMediaCache === 'object') {
      state.igMediaCache = c.igMediaCache;
    }
    if (c.igStoriesCache && typeof c.igStoriesCache === 'object') {
      state.igStoriesCache = c.igStoriesCache;
    }
    if (Array.isArray(c.rules)) {
      state.rules = c.rules;
    }
    if (Array.isArray(c.logs)) {
      state.logs = c.logs;
    }
    if (state.accounts.length > 0 || state.ytChannels.length > 0) {
      state.authenticated = true;
      const rc = document.getElementById('navRulesCount');
      const lc = document.getElementById('navLogsCount');
      if (rc && typeof c.rulesCount === 'number') rc.textContent = String(c.rulesCount);
      if (lc && typeof c.logsCount === 'number') lc.textContent = String(c.logsCount);
      document.getElementById('unlockedPill')?.classList.remove('hidden');
      document.getElementById('logoutBtn')?.classList.remove('hidden');
      document.getElementById('ytConnectBtn')?.classList.toggle('hidden', state.ytChannels.length > 0);
      renderAccountsSidebar();
      renderRules();
      renderLogs();
      if (state.selectedAccountId && state.igMediaCache[state.selectedAccountId]) {
        const cachedMedia = state.igMediaCache[state.selectedAccountId].media;
        renderContentView(cachedMedia, null);
        renderHomePostsCarousel(cachedMedia, null);
      }
      if (state.selectedAccountId && state.igStoriesCache[state.selectedAccountId]) {
        renderStoriesView(state.igStoriesCache[state.selectedAccountId].stories, null);
      }
      updatePlatformGateStatus();
      updateHeaderAccountBadge();
      return true;
    }
  } catch {}
  return false;
}

/* ThreeUI Subtle 3D Tilt on Simulator Phone */
const phoneFrame = document.getElementById('phoneFrame');
if (phoneFrame && window.matchMedia && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
  phoneFrame.addEventListener('mousemove', (e) => {
    const rect = phoneFrame.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width - 0.5;
    const y = (e.clientY - rect.top) / rect.height - 0.5;
    phoneFrame.style.transform = `rotateY(${(x * 5).toFixed(2)}deg) rotateX(${(-y * 5).toFixed(2)}deg)`;
  });
  phoneFrame.addEventListener('mouseleave', () => {
    phoneFrame.style.transform = 'rotateY(0deg) rotateX(0deg)';
  });
}

function copyText(text, btn) {
  if (!text) return;
  navigator.clipboard.writeText(text).then(() => {
    const prev = btn.textContent;
    btn.textContent = 'Copied!';
    setTimeout(() => {
      btn.textContent = prev;
    }, 1400);
  });
}

const avatarCache = new Map();

function getFallbackLogoHtml(platform) {
  if (platform === 'youtube') {
    return '<span class="acct-badge-logo is-yt" aria-hidden="true"><svg width="12" height="12" viewBox="0 0 24 24" fill="#FFFFFF"><polygon points="8 5 19 12 8 19 8 5"/></svg></span>';
  }
  return '<span class="acct-badge-logo is-ig" aria-hidden="true"><svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" stroke-width="2.4"><rect width="18" height="18" x="3" y="3" rx="5"/><circle cx="12" cy="12" r="4"/></svg></span>';
}

function fetchAccountAvatar(platform, handleOrUser) {
  const clean = String(handleOrUser || '').trim().replace(/^@+/, '');
  if (!clean) return Promise.resolve(null);
  const key = `${platform}:${clean.toLowerCase()}`;
  if (avatarCache.has(key)) return avatarCache.get(key);
  const url =
    platform === 'youtube'
      ? `/api/public/yt-lookup?handle=${encodeURIComponent(clean)}`
      : `/api/public/ig-lookup?username=${encodeURIComponent(clean)}`;
  const p = fetch(url, { credentials: 'same-origin' })
    .then((r) => (r.ok ? r.json() : null))
    .then((d) => {
      if (!d) return null;
      if (platform === 'youtube') {
        return (d.channel && d.channel.thumbnailUrl) || d.thumbnailUrl || null;
      }
      return (d.profile && d.profile.profilePictureUrl) || d.profilePictureUrl || null;
    })
    .catch(() => null);
  avatarCache.set(key, p);
  return p;
}

function applyAvatarToSlot(slot, platform, handleOrUser, label) {
  if (!slot || !handleOrUser) return;
  const reqKey = `${platform}:${String(handleOrUser).trim().replace(/^@+/, '').toLowerCase()}`;
  slot.dataset.avatarKey = reqKey;
  void fetchAccountAvatar(platform, handleOrUser).then((src) => {
    if (!src || slot.dataset.avatarKey !== reqKey) return;
    const img = document.createElement('img');
    img.src = src;
    img.alt = label || '';
    img.className = 'acct-badge-img';
    img.referrerPolicy = 'no-referrer';
    img.onerror = () => {
      slot.innerHTML = getFallbackLogoHtml(platform);
    };
    slot.innerHTML = '';
    slot.appendChild(img);
  });
}

function updateHeaderAccountBadge() {
  const badge = document.getElementById('headerAccountBadge');
  if (!badge) return;
  const onYt = state.platform === 'youtube' || state.activeView === 'youtube';
  if (onYt) {
    const ch = (state.ytChannels || [])[0] || null;
    if (ch && (ch.title || ch.handle)) {
      const label = ch.title || ch.handle;
      const lookupKey = ch.handle || ch.title;
      badge.classList.add('acct-badge-pill');
      badge.innerHTML = `<span class="acct-badge-slot">${getFallbackLogoHtml('youtube')}</span><span>${esc(label)}</span>`;
      badge.classList.remove('hidden');
      applyAvatarToSlot(badge.querySelector('.acct-badge-slot'), 'youtube', lookupKey, label);
    } else {
      badge.classList.add('hidden');
    }
    return;
  }
  if (state.selectedAccount && state.selectedAccount.username) {
    const label = `@${state.selectedAccount.username}`;
    badge.classList.add('acct-badge-pill');
    badge.innerHTML = `<span class="acct-badge-slot">${getFallbackLogoHtml('instagram')}</span><span>${esc(label)}</span>`;
    badge.classList.remove('hidden');
    applyAvatarToSlot(badge.querySelector('.acct-badge-slot'), 'instagram', state.selectedAccount.username, label);
  } else {
    badge.classList.add('hidden');
  }
}

function syncDashboardUrl(view) {
  try {
    if (!document.body.classList.contains('in-dashboard')) return;
    const params = new URLSearchParams();
    params.set('platform', state.platform === 'youtube' ? 'youtube' : 'instagram');
    if (view && VIEW_TITLES[view]) {
      params.set('view', view);
      if (view === 'builder') {
        const mode = document.getElementById('builderModeInput')?.value || 'dm';
        const ruleId = (document.getElementById('builderEditRuleId')?.value || '').trim();
        const mediaId = (document.getElementById('builderTargetMediaId')?.value || '').trim();
        params.set('mode', mode);
        if (ruleId) params.set('rule', ruleId);
        if (mediaId) params.set('media', mediaId);
      } else if (view === 'rules') {
        params.set('tab', state.ruleTypeFilter || 'comment');
      } else if (view === 'content') {
        const storiesActive = !document.getElementById('contentStoriesPane')?.classList.contains('hidden');
        params.set('tab', storiesActive ? 'stories' : 'posts');
      } else if (view === 'ytcontent') {
        params.set('tab', state.ytContentCat || 'video');
      }
    }
    const nextUrl = `${window.location.pathname}?${params.toString()}`;
    window.history.replaceState(null, '', nextUrl);
  } catch {}
}

const BUILDER_DRAFT_KEY = 'flect_builder_draft_v1';

function saveBuilderDraft() {
  try {
    if (state.activeView !== 'builder') return;
    const mode = document.getElementById('builderModeInput')?.value || 'dm';
    const draft = {
      mode,
      editRuleId: document.getElementById('builderEditRuleId')?.value || '',
      name: document.getElementById('builderNameInput')?.value || '',
      specificPost: Boolean(document.getElementById('builderSpecificPostToggle')?.checked),
      targetMediaId: document.getElementById('builderTargetMediaId')?.value || '',
      anyWord: Boolean(document.getElementById('builderAnyWordToggle')?.checked),
      keywords: document.getElementById('builderKeywordsInput')?.value || '',
      publicReplyOn: Boolean(document.getElementById('builderPublicReplyToggle')?.checked),
      publicReplyText: document.getElementById('builderPublicReplyInput')?.value || '',
      requireFollow: Boolean(document.getElementById('builderFollowGateToggle')?.checked),
      followPromptText: document.getElementById('builderFollowPromptInput')?.value || '',
      replyText: document.getElementById('builderReplyInput')?.value || '',
      matchType: document.getElementById('builderMatchType')?.value || 'contains',
      priority: document.getElementById('builderPriorityInput')?.value || '50',
      caseSensitive: Boolean(document.getElementById('builderCaseSensitive')?.checked),
      quickReplies: Array.from(document.querySelectorAll('#builderQrContainer .row')).map((r) => ({
        title: r.querySelector('.b-qr-title')?.value || '',
        payload: r.querySelector('.b-qr-payload')?.value || '',
        url: r.querySelector('.b-qr-url')?.value || '',
      })),
    };
    sessionStorage.setItem(BUILDER_DRAFT_KEY, JSON.stringify(draft));
  } catch {}
}

function loadBuilderDraft() {
  try {
    const raw = sessionStorage.getItem(BUILDER_DRAFT_KEY);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function clearBuilderDraft() {
  try {
    sessionStorage.removeItem(BUILDER_DRAFT_KEY);
  } catch {}
}

function switchView(view) {
  if (!VIEW_TITLES[view]) return;
  state.activeView = view;
  document.getElementById('viewTitle').textContent = VIEW_TITLES[view];
  document.body.classList.toggle('in-builder', view === 'builder');
  const stageHeader = document.getElementById('stageHeader');
  if (stageHeader) {
    stageHeader.classList.toggle('hidden', view === 'overview' || view === 'builder');
  }
  updateHeaderAccountBadge();
  syncDashboardUrl(view);
  document.querySelectorAll('[data-view]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.view === view);
  });
  document.querySelectorAll('.view-panel').forEach((panel) => {
    panel.classList.toggle('hidden', panel.id !== `view-${view}`);
  });
  if (view === 'content' && state.authenticated) {
    void loadContentView(false);
  }
  if (view === 'analytics' && state.authenticated) {
    void loadAnalytics(state.analyticsDays || 14);
  }
  if (view === 'audience' && state.authenticated) {
    void loadAudienceInsights(state.analyticsDays || 14);
  }
  if (view === 'inbox') {
    renderInbox();
  }
  if (view === 'ytlogs' && state.authenticated) {
    void loadYtLogsView();
  }
  if (view === 'youtube' && state.authenticated) {
    void loadYouTube();
  }
  if (view === 'ytcontent' && state.authenticated) {
    void loadYtContentGallery(false);
  }
  if (['ytthumb', 'ytmod', 'ytopt', 'ytfirst', 'ytgrowth', 'ytlive'].includes(view) && state.authenticated) {
    void (async () => {
      try {
        const mod = await import('/yt-tools.js?v=3');
        if (typeof mod.initYouTubeToolView === 'function') {
          const chId = state.ytChannels?.[0]?.id || '';
          const cachedVids = chId && state.ytVideosCache?.[chId] ? state.ytVideosCache[chId] : [];
          await mod.initYouTubeToolView(view, {
            ytChannels: state.ytChannels || [],
            ytVideos: cachedVids,
            prefillDataUrl: view === 'ytthumb' ? (window.__flectPendingThumbDataUrl || '') : '',
          });
          if (view === 'ytthumb') window.__flectPendingThumbDataUrl = '';
        }
      } catch (err) {
        console.error('Failed to load YouTube tools:', err);
        toast('Could not load YouTube tool.', 'bad');
      }
    })();
  }
  if (view === 'thumbnails') {
    void (async () => {
      try {
        const mod = await import('/thumbnail-gen.js?v=14');
        if (typeof mod.initThumbnailGenerator === 'function') {
          await mod.initThumbnailGenerator({
            platform: state.platform,
            ytChannels: state.ytChannels || [],
            ytVideosCache: state.ytVideosCache || {},
          });
        }
      } catch (err) {
        console.error('Failed to load thumbnail generator:', err);
        toast('Could not load Thumbnail Generator.', 'bad');
      }
    })();
  }
}

function renderAccountsSidebar() {
  const list = document.getElementById('accountsList');
  const dropDot = document.getElementById('acctDropDot');
  const dropLabel = document.getElementById('acctDropLabel');
  const igConnectFoot = document.getElementById('igConnectFoot');
  const curAcc = state.accounts.find((a) => a.id === state.selectedAccountId) || state.accounts[0] || null;
  if (igConnectFoot) {
    igConnectFoot.classList.toggle('hidden', state.accounts.length > 0);
  }
  if (dropLabel && dropDot) {
    if (!state.authenticated || !curAcc) {
      dropLabel.textContent = state.authenticated ? 'Connect account' : 'Accounts';
      dropDot.classList.remove('on');
    } else {
      dropLabel.textContent = `@${curAcc.username}`;
      dropDot.classList.toggle('on', Boolean(curAcc.isActive));
    }
  }
  if (!state.authenticated) {
    list.innerHTML = `<div class="muted" style="padding:8px;">Sign in to load accounts.</div>`;
    return;
  }
  if (state.accounts.length === 0) {
    list.innerHTML = `<div class="muted" style="padding:8px;">No accounts connected yet.</div>`;
    return;
  }
  list.innerHTML = state.accounts
    .map((a) => {
      const selectedCls = a.id === state.selectedAccountId ? 'selected' : '';
      const initial = (a.username || 'IG').slice(0, 2).toUpperCase();
      return `<button type="button" class="acct-pill ${selectedCls}" data-account-id="${esc(a.id)}">
        <span class="acct-identity">
          <span class="acct-avatar-wrap">
            <span class="avatar-inner" data-ig-drop-av="${esc(a.username)}">${esc(initial)}</span>
            <span class="acct-dot-corner ${a.isActive ? 'on' : 'off'}" title="${a.isActive ? 'Active' : 'Paused'}"></span>
          </span>
          <span class="acct-text">
            <span class="acct-handle">@${esc(a.username)}</span>
            <span class="acct-sub">${a.isActive ? 'Active' : 'Paused'} &middot; Instagram</span>
          </span>
        </span>
        <svg class="acct-check" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12 5 5L20 7"/></svg>
      </button>`;
    })
    .join('');

  list.querySelectorAll('[data-ig-drop-av]').forEach((slot) => {
    applyAvatarToSlot(slot, 'instagram', slot.dataset.igDropAv, slot.dataset.igDropAv);
  });

  list.querySelectorAll('[data-account-id]').forEach((el) => {
    el.addEventListener('click', () => {
      document.getElementById('acctDropMenu')?.classList.add('hidden');
      document.getElementById('acctDropTrigger')?.setAttribute('aria-expanded', 'false');
      selectAccount(el.dataset.accountId);
    });
  });
}

function renderOverview() {
  const status = state.status;
  if (status) {
    document.getElementById('webhookUrlCode').textContent = status.webhookUrl;
    document.getElementById('redirectUriCode').textContent = status.redirectUri;
    const cw = document.getElementById('copyWebhookBtn');
    const cr = document.getElementById('copyRedirectBtn');
    cw.disabled = false;
    cr.disabled = false;
    cw.onclick = () => copyText(status.webhookUrl, cw);
    cr.onclick = () => copyText(status.redirectUri, cr);
  }

  const heroTitle = document.getElementById('homeHeroTitle');
  const acctActions = document.getElementById('overviewAccountActions');

  if (!state.selectedAccount) {
    if (!state.authChecked) {
      heroTitle.textContent = 'Welcome!';
      document.getElementById('overviewAccountSub').textContent = 'Loading your Instagram account...';
      acctActions.innerHTML = '';
      return;
    }
    heroTitle.textContent = 'Welcome!';
    document.getElementById('overviewAccountSub').textContent =
      state.authenticated
        ? 'No Instagram account connected yet.'
        : 'Sign in above to view your account, posts, and automations.';
    acctActions.innerHTML = state.authenticated
      ? `<a href="/connect" class="btn btn-primary">+ Connect Instagram</a>`
      : '';
    void loadHomePostsCarousel(false);
    return;
  }

  const acc = state.selectedAccount;
  heroTitle.textContent = `Welcome @${acc.username}!`;
  document.getElementById('overviewAccountSub').textContent =
    acc.isActive
      ? 'Listening for incoming Instagram DMs, Reel comments & story mentions.'
      : 'Automation is currently paused for this account.';

  acctActions.innerHTML = `
    <button id="ovThemeToggleBtn" type="button" class="theme-toggle" title="Switch Light / Dark theme" aria-label="Toggle Light and Dark theme">
      <span class="theme-toggle-thumb"></span>
      <span class="theme-icon-slot moon">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>
      </span>
      <span class="theme-icon-slot sun">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/></svg>
      </span>
    </button>
  `;
  document.getElementById('ovThemeToggleBtn').onclick = () => {
    const next = getTheme() === 'dark' ? 'light' : 'dark';
    setTheme(next);
    toast(`Switched to ${next} theme.`);
  };
  void loadHomePostsCarousel(false);
}

function renderRules() {
  const el = document.getElementById('rulesList');
  if (!state.selectedAccount) {
    el.innerHTML = `<div class="empty-state">Select an account on the left to manage its auto-reply rules.</div>`;
    return;
  }

  const allRules = state.rules || [];
  const counts = {
    comment: allRules.filter((r) => (r.channels || ['dm']).includes('comment')).length,
    mention: allRules.filter((r) => (r.channels || ['dm']).includes('mention')).length,
    dm: allRules.filter((r) => (r.channels || ['dm']).includes('dm')).length,
  };
  const labelMap = {
    comment: `Posts & Reels (${counts.comment})`,
    mention: `Stories (${counts.mention})`,
    dm: `Auto DMs (${counts.dm})`,
  };
  const tabFilter =
    state.ruleTypeFilter === 'mention' || state.ruleTypeFilter === 'dm'
      ? state.ruleTypeFilter
      : 'comment';
  state.ruleTypeFilter = tabFilter;
  document.querySelectorAll('#ruleTypeTabs [data-rule-tab]').forEach((b) => {
    const k = b.dataset.ruleTab;
    b.classList.toggle('active', k === tabFilter);
    if (labelMap[k]) b.textContent = labelMap[k];
  });

  const q = state.ruleSearch.trim().toLowerCase();
  const filtered = allRules.filter((r) => {
    const chs = r.channels || ['dm'];
    if (!chs.includes(tabFilter)) return false;
    if (!q) return true;
    return (
      r.name.toLowerCase().includes(q) ||
      r.replyText.toLowerCase().includes(q) ||
      r.keywords.some((k) => k.toLowerCase().includes(q))
    );
  });

  if (filtered.length === 0) {
    const emptyLabel =
      tabFilter === 'mention'
        ? 'No Story automations yet.'
        : tabFilter === 'comment'
          ? 'No Post / Reel comment automations yet.'
          : tabFilter === 'dm'
            ? 'No Auto DM automations yet.'
            : 'No rules match.';
    el.innerHTML = `<div class="empty-state">${emptyLabel}</div>`;
    return;
  }

  const accId = state.selectedAccountId;
  const cachedMedia = (accId && state.igMediaCache?.[accId]?.media) || [];
  const cachedStories = (accId && state.igStoriesCache?.[accId]?.stories) || [];
  const needsMedia = filtered.some(
    (r) => r.targetMediaId && (r.channels || []).includes('comment') && !cachedMedia.some((m) => m.id === r.targetMediaId)
  );
  const needsStories = filtered.some(
    (r) =>
      r.targetMediaId &&
      (r.channels || []).includes('mention') &&
      !(r.channels || []).includes('comment') &&
      !cachedStories.some((s) => s.id === r.targetMediaId)
  );
  if (needsMedia && accId && !state.igMediaCache?.[accId]) {
    api(`/api/accounts/${encodeURIComponent(accId)}/media?limit=18`)
      .then((res) => {
        state.igMediaCache[accId] = { media: res.media || [], warning: res.warning || null };
        saveDashCache();
        if (state.activeView === 'rules') renderRules();
      })
      .catch(() => {});
  }
  if (needsStories && accId && !state.igStoriesCache?.[accId]) {
    state.igStoriesCache = state.igStoriesCache || {};
    api(`/api/accounts/${encodeURIComponent(accId)}/stories`)
      .then((res) => {
        state.igStoriesCache[accId] = { stories: res.stories || [], warning: res.warning || null };
        saveDashCache();
        if (state.activeView === 'rules') renderRules();
      })
      .catch(() => {});
  }

  el.innerHTML = filtered
    .map((r) => {
      const kws = r.keywords.map((k) => `<span class="kw-chip mono">${esc(k)}</span>`).join('');
      const chBadges = (r.channels || ['dm'])
        .map((ch) => `<span class="badge">${esc(CHANNEL_LABELS[ch] || ch)}</span>`)
        .join('');
      const qrs = (r.quickReplies || [])
        .map((qr) => `<span class="qr-chip">${esc(qr.title)} → <span class="mono">${esc(qr.payload)}</span></span>`)
        .join('');
      const kwText = (r.keywords || [])
        .map((k) => `<span class="kw-chip">${esc(k === '.*' ? 'Any word' : k)}</span>`)
        .join('');
      const isStoryRule = (r.channels || []).includes('mention') && !(r.channels || []).includes('comment');
      const matchedItem = r.targetMediaId
        ? isStoryRule
          ? cachedStories.find((s) => s.id === r.targetMediaId)
          : cachedMedia.find((m) => m.id === r.targetMediaId)
        : null;
      const thumbUrl = matchedItem?.thumbnailUrl || '';
      const isVideoItem = matchedItem && (matchedItem.mediaType === 'VIDEO' || matchedItem.productType === 'REELS');
      const kindTag = isStoryRule ? 'Story' : matchedItem?.productType === 'REELS' ? 'Reel' : 'Post';
      const captionPreview = matchedItem?.caption ? String(matchedItem.caption).trim().slice(0, 42) : '';
      const thumbHtml = r.targetMediaId
        ? `<div class="rule-media-thumb" title="${esc(captionPreview || `${kindTag} ${r.targetMediaId}`)}">
            ${thumbUrl ? `<img src="${esc(thumbUrl)}" alt="${esc(kindTag)}" loading="lazy" />` : `<span class="rule-media-ph">${esc(kindTag)}</span>`}
            ${isVideoItem ? '<span class="rule-media-play">&#9654;</span>' : ''}
            <span class="rule-media-tag">${esc(kindTag)}</span>
          </div>`
        : '';
      return `<div class="rule-card ${r.targetMediaId ? 'has-media' : ''}">
        ${thumbHtml}
        <div class="rule-card-main">
          <div class="row" style="justify-content:space-between;gap:10px;">
            <strong style="font-size:0.96rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(r.name)}</strong>
            <div class="row" style="gap:8px;flex-shrink:0;">
              <label class="switch" title="Enable or disable rule">
                <input type="checkbox" data-toggle-rule="${esc(r.id)}" ${r.isActive ? 'checked' : ''} />
                <span class="switch-track"><span class="switch-thumb"></span></span>
              </label>
              <button type="button" class="btn-sm" data-edit-rule="${esc(r.id)}">Edit</button>
              <button type="button" class="btn-danger btn-sm" data-delete-rule="${esc(r.id)}">Delete</button>
            </div>
          </div>
          <div class="chip-row">${kwText}</div>
          <div class="rule-reply-preview" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(r.replyText)}</div>
        </div>
      </div>`;
    })
    .join('');

  el.querySelectorAll('[data-toggle-rule]').forEach((input) => {
    input.addEventListener('change', async () => {
      try {
        await api(`/api/accounts/${encodeURIComponent(state.selectedAccountId)}/rules/${encodeURIComponent(input.dataset.toggleRule)}`, {
          method: 'PATCH',
          body: JSON.stringify({ isActive: input.checked }),
        });
        toast(`Rule ${input.checked ? 'enabled' : 'disabled'}.`);
        await selectAccount(state.selectedAccountId);
      } catch (err) {
        toast(err.message, 'bad');
      }
    });
  });

  el.querySelectorAll('[data-edit-rule]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const rule = state.rules.find((r) => r.id === btn.dataset.editRule);
      if (rule) {
        const mode = rule.channels?.includes('comment')
          ? 'comment'
          : rule.channels?.includes('mention')
            ? 'mention'
            : 'dm';
        openBuilder(mode, rule);
      }
    });
  });

  el.querySelectorAll('[data-delete-rule]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        await api(`/api/accounts/${encodeURIComponent(state.selectedAccountId)}/rules/${encodeURIComponent(btn.dataset.deleteRule)}`, {
          method: 'DELETE',
        });
        toast('Rule deleted.');
        await selectAccount(state.selectedAccountId);
      } catch (err) {
        toast(err.message, 'bad');
      }
    });
  });
}

const STATUS_META = {
  replied: { label: 'Replied', cls: 'good', icon: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12 5 5L20 7"/></svg>' },
  skipped_no_match: { label: 'No match', cls: 'warn', icon: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M5 12h14"/></svg>' },
  skipped_cooldown: { label: 'Cooldown', cls: 'warn', icon: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>' },
  skipped_inactive: { label: 'Paused', cls: 'warn', icon: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M9 5v14M15 5v14"/></svg>' },
  skipped_window_expired: { label: '24h expired', cls: 'warn', icon: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>' },
  skipped_not_following: { label: 'Follow gate', cls: 'warn', icon: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M19 8v6M22 11h-6"/></svg>' },
  skipped_echo: { label: 'Own reply', cls: 'warn', icon: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M5 12h14"/></svg>' },
  skipped_duplicate: { label: 'Duplicate', cls: 'warn', icon: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M5 12h14"/></svg>' },
  error: { label: 'Error', cls: 'bad', icon: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 8v4M12 16h.01"/></svg>' },
};

function statusMeta(status) {
  return STATUS_META[status] || {
    label: String(status || 'unknown').replace(/_/g, ' '),
    cls: String(status).startsWith('skipped') ? 'warn' : 'bad',
    icon: STATUS_META.skipped_no_match.icon,
  };
}

function shortSender(sender) {
  const s = String(sender || '');
  if (/^\d{8,}$/.test(s)) return `User ••${s.slice(-4)}`;
  return s.startsWith('@') ? s : s || 'Unknown';
}

function formatRelativeTime(ts) {
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  const d = new Date(ts);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) {
    return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  }
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

function dayGroupLabel(ts) {
  const d = new Date(ts);
  const now = new Date();
  const yest = new Date(now);
  yest.setDate(now.getDate() - 1);
  if (d.toDateString() === now.toDateString()) return 'Today';
  if (d.toDateString() === yest.toDateString()) return 'Yesterday';
  return d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
}

function renderLogs() {
  const el = document.getElementById('logsList');
  if (!state.selectedAccount) {
    document.getElementById('logStatAll').textContent = '0';
    document.getElementById('logStatReplied').textContent = '0';
    document.getElementById('logStatSkipped').textContent = '0';
    document.getElementById('logStatError').textContent = '0';
    el.innerHTML = `<div style="padding:20px;"><div class="empty-state">Select an account to view activity logs.</div></div>`;
    return;
  }

  const countReplied = state.logs.filter((l) => l.status === 'replied').length;
  const countError = state.logs.filter((l) => l.status === 'error').length;
  const countSkipped = state.logs.filter((l) => l.status.startsWith('skipped_')).length;
  document.getElementById('logStatAll').textContent = String(state.logs.length);
  document.getElementById('logStatReplied').textContent = String(countReplied);
  document.getElementById('logStatSkipped').textContent = String(countSkipped);
  document.getElementById('logStatError').textContent = String(countError);

  document.querySelectorAll('#logSummaryStrip .log-stat-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.logFilter === state.logFilter);
  });

  const q = (state.logSearch || '').trim().toLowerCase();
  const chFilter = state.logChannel || 'all';

  const filtered = state.logs.filter((l) => {
    if (state.logFilter === 'replied' && l.status !== 'replied') return false;
    if (state.logFilter === 'error' && l.status !== 'error') return false;
    if (state.logFilter === 'skipped' && !l.status.startsWith('skipped_')) return false;
    const ch = l.channel || 'ig_dm';
    if (chFilter !== 'all' && ch !== chFilter) return false;
    if (q) {
      const hay = `${l.incomingText} ${l.replyText || ''} ${l.matchedRuleName || ''} ${l.senderIgsid}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  if (filtered.length === 0) {
    el.innerHTML = `<div style="padding:20px;"><div class="empty-state"><div>No logs match this filter yet.</div></div></div>`;
    return;
  }

  let currentDay = '';
  const parts = [];
  for (const l of filtered) {
    const day = dayGroupLabel(l.createdAt);
    if (day !== currentDay) {
      currentDay = day;
      parts.push(`<div class="log-date-group">${esc(day)}</div>`);
    }
    const meta = statusMeta(l.status);
    const ch = l.channel || 'ig_dm';
    const chLabel = CHANNEL_LABELS[ch] || 'IG DM';
    const canAddRule = l.status === 'skipped_no_match' && l.incomingText.trim().length > 0;
    const fullTime = new Date(l.createdAt).toLocaleString();

    parts.push(`<div class="log-row" data-log-row="${esc(l.id)}">
      <div class="log-row-main">
        <div class="log-status-ico ${meta.cls}" aria-hidden="true">${meta.icon}</div>
        <div class="log-row-body">
          <div class="log-msg-text">${esc(l.incomingText)}</div>
          ${l.replyText ? `<div class="log-reply-line">${esc(l.replyText)}</div>` : ''}
          ${l.errorMessage ? `<div style="font-size:0.79rem;color:var(--bad-text);">${esc(l.errorMessage)}</div>` : ''}
          <div class="log-meta-line">
            <span class="badge ${meta.cls}">${esc(meta.label)}</span>
            <span class="badge">${esc(chLabel)}</span>
            <span class="log-sender-pill" title="Sender ID: ${esc(l.senderIgsid)}">${esc(shortSender(l.senderIgsid))}</span>
            ${l.matchedRuleName ? `<span>&middot; Rule: ${esc(l.matchedRuleName)}</span>` : ''}
          </div>
        </div>
        <div class="log-row-aside">
          ${canAddRule ? `<button type="button" class="log-quick-rule" data-create-from-log="${esc(l.id)}" title="Create auto-reply rule for this message">+ Rule</button>` : ''}
          <button type="button" class="btn-danger btn-icon btn-sm" data-del-log="${esc(l.id)}" title="Delete this log" aria-label="Delete log" style="padding:5px;border-radius:8px;">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/></svg>
          </button>
          <span class="log-time" title="${esc(fullTime)}">${esc(formatRelativeTime(l.createdAt))}</span>
          <svg class="log-chev" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
        </div>
      </div>
      <div class="log-details hidden">
        <div class="log-details-grid">
          <span class="log-detail-item"><strong>Sender:</strong> <code class="mono">${esc(l.senderIgsid)}</code><button type="button" class="btn-sm log-copy-btn" data-copy-sender="${esc(l.senderIgsid)}">Copy</button></span>
          <span class="log-detail-item"><strong>Channel:</strong> ${esc(chLabel)}</span>
          <span class="log-detail-item"><strong>Status:</strong> ${esc(meta.label)}</span>
          <span class="log-detail-item"><strong>Time:</strong> ${esc(fullTime)}</span>
          ${l.matchedRuleName ? `<span class="log-detail-item"><strong>Rule:</strong> ${esc(l.matchedRuleName)}</span>` : ''}
          ${l.incomingMid ? `<span class="log-detail-item"><strong>Event ID:</strong> <span class="mono">${esc(l.incomingMid.slice(0, 26))}${l.incomingMid.length > 26 ? '…' : ''}</span></span>` : ''}
        </div>
      </div>
    </div>`);
  }

  el.innerHTML = parts.join('');

  el.querySelectorAll('.log-row-main').forEach((rowMain) => {
    rowMain.addEventListener('click', (e) => {
      if (e.target.closest('button')) return;
      const parent = rowMain.closest('.log-row');
      const details = parent.querySelector('.log-details');
      const willOpen = details.classList.contains('hidden');
      details.classList.toggle('hidden', !willOpen);
      parent.classList.toggle('is-open', willOpen);
    });
  });

  el.querySelectorAll('[data-copy-sender]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      copyText(btn.dataset.copySender, btn);
    });
  });

  el.querySelectorAll('[data-del-log]').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (!state.selectedAccountId) return;
      const logId = btn.dataset.delLog;
      try {
        await api(`/api/accounts/${encodeURIComponent(state.selectedAccountId)}/logs/${encodeURIComponent(logId)}`, {
          method: 'DELETE',
        });
        state.logs = state.logs.filter((x) => x.id !== logId);
        document.getElementById('navLogsCount').textContent = String(state.logs.length);
        renderLogs();
        toast('Log deleted.');
      } catch (err) {
        toast(err.message, 'bad');
      }
    });
  });

  el.querySelectorAll('[data-create-from-log]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const log = state.logs.find((x) => x.id === btn.dataset.createFromLog);
      if (!log) return;
      const ruleChannel =
        log.channel === 'ig_comment' ? 'comment' : log.channel === 'ig_mention' ? 'mention' : 'dm';
      const cleanKw = log.incomingText.trim().slice(0, 60);
      openRuleModal(null, {
        name: `Reply to "${cleanKw.slice(0, 22)}"`,
        matchType: 'contains',
        keywords: cleanKw,
        priority: 30,
        channels: [ruleChannel],
        publicReplyText: ruleChannel === 'comment' ? 'Sent you a DM!' : '',
        replyText: 'Thanks for reaching out! How can we help?',
        quickReplies: [],
      });
    });
  });
}

async function loadDashboard(silent = false) {
  try {
    const [me, status, acctRes, ytRes] = await Promise.all([
      api('/api/auth/me'),
      api('/api/status'),
      api('/api/accounts'),
      api('/api/youtube/channels').catch(() => ({ channels: [] })),
    ]);
    state.authenticated = true;
    state.authChecked = true;
    state.role = me.role;
    state.status = status;
    state.accounts = acctRes.accounts;
    state.ytChannels = ytRes.channels || [];
    saveDashCache();

    document.getElementById('unlockedPill').classList.remove('hidden');
    document.getElementById('logoutBtn').classList.remove('hidden');
    document.getElementById('authRoleLabel').textContent =
      me.role === 'admin' ? 'Admin' : 'Signed in';
    document.getElementById('ytConnectBtn')?.classList.toggle('hidden', state.ytChannels.length > 0);
    updatePlatformGateStatus();
    updateHeaderAccountBadge();

    if (state.activeView === 'youtube') {
      void loadYouTube(typeof ytRes.configured === 'boolean' ? ytRes : null);
    } else if (state.activeView === 'ytcontent') {
      void loadYtContentGallery(false);
    } else if (state.activeView === 'ytlogs') {
      void loadYtLogsView();
    } else if (['ytthumb', 'ytmod', 'ytopt', 'ytfirst', 'ytgrowth', 'ytlive'].includes(state.activeView)) {
      switchView(state.activeView);
    }

    renderAccountsSidebar();
    const targetAccId =
      state.selectedAccountId && state.accounts.some((a) => a.id === state.selectedAccountId)
        ? state.selectedAccountId
        : state.accounts.length > 0
          ? state.accounts[0].id
          : null;

    if (targetAccId) {
      state.selectedAccountId = targetAccId;
      const tasks = [selectAccount(targetAccId)];
      if (state.activeView === 'content') {
        tasks.push(loadContentView(false));
      } else if (state.activeView === 'analytics') {
        tasks.push(loadAnalytics(state.analyticsDays || 14));
      } else if (state.activeView === 'audience') {
        tasks.push(loadAudienceInsights(state.analyticsDays || 14));
      }
      await Promise.all(tasks);
    } else {
      state.selectedAccountId = null;
      state.selectedAccount = null;
      document.getElementById('headerAccountBadge').classList.add('hidden');
      document.getElementById('headerAccountToggle').classList.add('hidden');
      renderOverview();
      renderRules();
      renderLogs();
      if (state.activeView === 'analytics') {
        void loadAnalytics(state.analyticsDays || 14);
      } else if (state.activeView === 'audience') {
        void loadAudienceInsights(state.analyticsDays || 14);
      }
    }
  } catch (err) {
    state.authenticated = false;
    state.authChecked = true;
    state.role = null;
    clearDashCache();
    document.getElementById('unlockedPill').classList.add('hidden');
    document.getElementById('logoutBtn').classList.add('hidden');
    document.getElementById('ytConnectBtn')?.classList.remove('hidden');
    document.getElementById('ytBannerCard')?.classList.remove('hidden');
    const ytStatus = document.getElementById('ytSetupStatus');
    const ytContent = document.getElementById('ytContent');
    if (ytStatus) ytStatus.textContent = 'Connect a YouTube channel to auto-reply to viewer comments via YouTube Data API v3.';
    if (ytContent) ytContent.innerHTML = `<article class="bento-card"><div class="empty-state">No YouTube channel connected yet. Click <strong>+ Connect YouTube</strong> above to link your channel.</div></article>`;
    renderAccountsSidebar();
    renderOverview();
    if (!silent) {
      toast(err.message, 'bad');
    }
  }
}

async function selectAccount(accountId) {
  state.selectedAccountId = accountId;
  renderAccountsSidebar();
  try {
    const data = await api(`/api/accounts/${encodeURIComponent(accountId)}`);
    const { account, rules, logs } = data;
    state.selectedAccount = account;
    state.rules = rules;
    state.logs = logs;

    document.getElementById('navRulesCount').textContent = String(rules.length);
    document.getElementById('navLogsCount').textContent = String(logs.length);
    saveDashCache();

    updateHeaderAccountBadge();

    const toggleWrap = document.getElementById('headerAccountToggle');
    toggleWrap.classList.remove('hidden');
    const activeSwitch = document.getElementById('activeSwitch');
    const activeLabel = document.getElementById('activeSwitchLabel');
    activeSwitch.checked = account.isActive;
    activeLabel.textContent = account.isActive ? 'Active' : 'Paused';
    activeSwitch.onchange = async () => {
      await api(`/api/accounts/${encodeURIComponent(account.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: activeSwitch.checked }),
      });
      toast(`Automation ${activeSwitch.checked ? 'resumed' : 'paused'} for @${account.username}.`);
      await loadDashboard();
    };

    const initial = (account.username || 'IG').slice(0, 2).toUpperCase();
    const simAvEl = document.getElementById('simAvatar');
    if (simAvEl) {
      simAvEl.textContent = initial;
      simAvEl.style.overflow = 'hidden';
      applyAvatarToSlot(simAvEl, 'instagram', account.username, account.username);
    }
    document.getElementById('simHandle').textContent = `@${account.username}`;

    document.getElementById('cooldownInput').value = account.cooldownSeconds;
    document.getElementById('defaultReplyEnabledInput').value = String(account.defaultReplyEnabled);
    document.getElementById('defaultReplyTextInput').value = account.defaultReplyText;

    document.getElementById('subscribeWebhookBtn').onclick = async () => {
      const res = await api(`/api/accounts/${encodeURIComponent(account.id)}/subscribe`, { method: 'POST' });
      toast(res.subscribed ? 'Webhook subscription synced.' : 'Subscription checked.');
    };
    document.getElementById('refreshTokenBtn').onclick = async () => {
      const res = await api(`/api/accounts/${encodeURIComponent(account.id)}/refresh-token`, { method: 'POST' });
      toast(res.message || 'Token refreshed.');
    };
    document.getElementById('deleteAccountBtn').onclick = async () => {
      if (!confirm(`Disconnect @${account.username}?`)) return;
      await api(`/api/accounts/${encodeURIComponent(account.id)}`, { method: 'DELETE' });
      state.selectedAccountId = null;
      state.selectedAccount = null;
      toast(`Disconnected @${account.username}.`);
      await loadDashboard();
    };

    renderOverview();
    renderRules();
    renderLogs();
  } catch (err) {
    toast(err.message, 'bad');
  }
}

/* Rule Modal */
function addQuickReplyRow(title = '', payload = '', url = '') {
  const container = document.getElementById('quickRepliesContainer');
  if (container.children.length >= 13) {
    toast('Instagram supports up to 13 quick replies per message.', 'bad');
    return;
  }
  const row = document.createElement('div');
  row.className = 'row';
  row.innerHTML = `
    <input class="input qr-title" placeholder="Button label (max 20 chars)" maxlength="20" value="${esc(title)}" style="flex:1;min-width:120px;" />
    <input class="input qr-url" placeholder="https://link (optional)" value="${esc(url)}" style="flex:1.2;min-width:140px;" />
    <input class="input qr-payload" placeholder="Payload trigger" value="${esc(payload)}" style="flex:1;min-width:110px;" />
    <button type="button" class="btn-danger btn-sm">Remove</button>
  `;
  row.querySelector('button').onclick = () => row.remove();
  container.appendChild(row);
}

function renderIgMediaPicker(items, warning) {
  const box = document.getElementById('igMediaPicker');
  if (!box) return;
  const currentId = (document.getElementById('ruleTargetMediaId')?.value || '').trim();
  const checkSvg = '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12 5 5L20 7"/></svg>';

  const allTile = `<button type="button" class="media-tile media-tile-all ${!currentId ? 'is-selected' : ''}" data-pick-ig="">
    <span>All Reels &amp; Posts</span>
    <span class="media-tile-check">${checkSvg}</span>
  </button>`;

  const tiles = (items || []).map((m) => {
    const selected = currentId && currentId === m.id;
    const typeLabel = m.productType === 'REELS' ? 'REEL' : m.mediaType === 'VIDEO' ? 'VIDEO' : 'POST';
    const caption = (m.caption || '').trim() || `Post ${m.id.slice(-6)}`;
    const thumb = m.thumbnailUrl
      ? `<img src="${esc(m.thumbnailUrl)}" alt="${esc(caption.slice(0, 40))}" loading="lazy" />`
      : `<span class="muted" style="font-size:0.7rem;">No preview</span>`;
    return `<button type="button" class="media-tile ${selected ? 'is-selected' : ''}" data-pick-ig="${esc(m.id)}" title="${esc(caption)}">
      <div class="media-tile-thumb ig">${thumb}<span class="media-tile-badge">${typeLabel}</span><span class="media-tile-check">${checkSvg}</span></div>
      <div class="media-tile-caption">${esc(caption)}</div>
    </button>`;
  });

  box.innerHTML = allTile + tiles.join('');
  if (warning && (!items || items.length === 0)) {
    box.innerHTML = allTile + `<div class="muted" style="grid-column:span 2;padding:8px;font-size:0.76rem;">Could not auto-load Reels (${esc(warning)}). You can still paste a Media ID below.</div>`;
  }

  box.querySelectorAll('[data-pick-ig]').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.getElementById('ruleTargetMediaId').value = btn.dataset.pickIg;
      box.querySelectorAll('[data-pick-ig]').forEach((b) => {
        b.classList.toggle('is-selected', b.dataset.pickIg === btn.dataset.pickIg);
      });
    });
  });
}

async function loadIgMediaPicker(force = false) {
  const accId = state.selectedAccountId;
  const box = document.getElementById('igMediaPicker');
  if (!accId || !box) return;
  if (!force && state.igMediaCache[accId]) {
    renderIgMediaPicker(state.igMediaCache[accId].media, state.igMediaCache[accId].warning);
    return;
  }
  box.innerHTML = `<div class="muted" style="padding:8px;font-size:0.78rem;">Loading your Instagram Reels &amp; posts…</div>`;
  try {
    const res = await api(`/api/accounts/${encodeURIComponent(accId)}/media?limit=18`);
    state.igMediaCache[accId] = { media: res.media || [], warning: res.warning || null };
    renderIgMediaPicker(state.igMediaCache[accId].media, state.igMediaCache[accId].warning);
  } catch (err) {
    renderIgMediaPicker([], err.message);
  }
}

function syncPublicReplyVisibility() {
  const commentChecked = Boolean(
    document.querySelector('#ruleChannelsGroup input[value="comment"]:checked')
  );
  const mentionChecked = Boolean(
    document.querySelector('#ruleChannelsGroup input[value="mention"]:checked')
  );
  const showTarget = commentChecked || mentionChecked;
  document.getElementById('publicReplyField').classList.toggle('hidden', !commentChecked);
  document.getElementById('targetMediaField').classList.toggle('hidden', !showTarget);
  if (showTarget && state.selectedAccountId) {
    void loadIgMediaPicker(false);
  }
}

function syncFollowPromptVisibility() {
  const checked = Boolean(document.getElementById('ruleRequireFollow')?.checked);
  document.getElementById('followPromptField')?.classList.toggle('hidden', !checked);
}

function openRuleModal(existing = null, preset = null) {
  if (!state.selectedAccountId) {
    toast('Select or connect an Instagram account first.', 'bad');
    return;
  }
  const src = existing || preset;
  document.getElementById('ruleModalTitle').textContent = existing ? 'Edit Auto-Reply Rule' : 'New Auto-Reply Rule';
  document.getElementById('editRuleId').value = existing ? existing.id : '';
  document.getElementById('ruleName').value = src ? src.name : '';
  document.getElementById('ruleMatchType').value = src ? src.matchType : 'contains';
  document.getElementById('ruleKeywords').value = existing
    ? existing.keywords.join(', ')
    : preset
      ? preset.keywords
      : '';
  document.getElementById('rulePriority').value = src ? String(src.priority) : '50';
  document.getElementById('ruleReplyText').value = src ? src.replyText : '';
  document.getElementById('rulePublicReplyText').value = src?.publicReplyText || '';
  document.getElementById('ruleTargetMediaId').value = src?.targetMediaId || '';
  document.getElementById('ruleRequireFollow').checked = Boolean(src?.requireFollow);
  document.getElementById('ruleFollowPromptText').value = src?.followPromptText || '';
  document.getElementById('ruleCaseSensitive').checked = existing ? Boolean(existing.caseSensitive) : false;

  const activeChannels = new Set(src?.channels && src.channels.length > 0 ? src.channels : ['dm']);
  document.querySelectorAll('#ruleChannelsGroup input[type="checkbox"]').forEach((cb) => {
    cb.checked = activeChannels.has(cb.value);
  });
  syncPublicReplyVisibility();
  syncFollowPromptVisibility();

  const qrContainer = document.getElementById('quickRepliesContainer');
  qrContainer.innerHTML = '';
  for (const qr of src?.quickReplies || []) {
    addQuickReplyRow(qr.title, qr.payload, qr.url || '');
  }
  document.getElementById('ruleModal').classList.remove('hidden');
}

function closeRuleModal() {
  document.getElementById('ruleModal').classList.add('hidden');
}

/* Interactive DM Simulator */
async function runSimulation(text) {
  if (!state.selectedAccountId || !text.trim()) {
    if (!state.selectedAccountId) toast('Select an account first.', 'bad');
    return;
  }
  const chat = document.getElementById('simChat');
  const diag = document.getElementById('testMatchResult');

  const userRow = document.createElement('div');
  userRow.className = 'bubble-row user';
  userRow.innerHTML = `<div class="bubble">${esc(text)}</div><div class="bubble-meta">Test User</div>`;
  chat.appendChild(userRow);
  chat.scrollTop = chat.scrollHeight;

  try {
    const res = await api(`/api/accounts/${encodeURIComponent(state.selectedAccountId)}/test-match`, {
      method: 'POST',
      body: JSON.stringify({ text }),
    });

    const botRow = document.createElement('div');
    botRow.className = 'bubble-row bot';
    if (!res.matched) {
      botRow.innerHTML = `<div class="bubble" style="opacity:0.75;font-style:italic;">No active rule or fallback reply matched.</div><div class="bubble-meta">Silent</div>`;
      diag.innerHTML = `<span class="badge warn">No Match</span> Did not match any active rule.`;
    } else {
      const ruleName = res.rule ? res.rule.name : 'Default Fallback';
      let qrHtml = '';
      if (res.requireFollow) {
        const previewPrompt =
          res.followPromptText ||
          `Hey! Follow @${state.selectedAccount?.username || 'account'} first, then tap the button below to unlock your reply.`;
        qrHtml = `<div class="sim-qr-bar"><span class="sim-qr-btn" style="cursor:default;">Followed! Unlock</span></div>`;
        botRow.innerHTML = `<div class="bubble">${esc(previewPrompt)}</div>${qrHtml}<div class="bubble-meta">Follow Gate → then sends: ${esc(res.replyText.slice(0, 60))}${res.replyText.length > 60 ? '…' : ''}</div>`;
        diag.innerHTML = `<span class="badge accent">Follow Gate</span> <strong>${esc(ruleName)}</strong>${res.matchedKeyword ? ` via <code>${esc(res.matchedKeyword)}</code>` : ''} — checks follow before unlocking reply.`;
      } else {
        if (res.quickReplies && res.quickReplies.length > 0) {
          qrHtml = `<div class="sim-qr-bar">${res.quickReplies
            .map((qr) => `<button type="button" class="sim-qr-btn" data-qr-payload="${esc(qr.payload)}">${esc(qr.title)}</button>`)
            .join('')}</div>`;
        }
        botRow.innerHTML = `<div class="bubble">${esc(res.replyText)}</div>${qrHtml}<div class="bubble-meta">Matched: ${esc(ruleName)}</div>`;
        diag.innerHTML = `<span class="badge good">Matched</span> <strong>${esc(ruleName)}</strong>${res.matchedKeyword ? ` via <code>${esc(res.matchedKeyword)}</code>` : ''}`;
      }
    }
    chat.appendChild(botRow);
    botRow.querySelectorAll('[data-qr-payload]').forEach((btn) => {
      btn.addEventListener('click', () => runSimulation(btn.dataset.qrPayload));
    });
    chat.scrollTop = chat.scrollHeight;
  } catch (err) {
    toast(err.message, 'bad');
  }
}

/* Command Palette (Ctrl+K) */
const COMMANDS = [
  { label: 'Go to Overview', hint: 'View', only: 'ig', action: () => switchView('overview') },
  { label: 'Go to Auto-Reply Rules', hint: 'View', only: 'ig', action: () => switchView('rules') },
  { label: 'Go to My Content (Posts & Reels)', hint: 'View', only: 'ig', action: () => switchView('content') },
  { label: 'Go to DM Simulator', hint: 'View', only: 'ig', action: () => switchView('simulator') },
  { label: 'Go to Activity Logs', hint: 'View', only: 'ig', action: () => switchView('logs') },
  { label: 'Go to Analytics', hint: 'View', action: () => switchView('analytics') },
  { label: 'Go to YouTube Comments', hint: 'View', only: 'yt', action: () => switchView('youtube') },
  { label: 'Go to Settings & API', hint: 'View', only: 'ig', action: () => switchView('settings') },
  { label: 'Start New Automation', hint: 'Action', only: 'ig', action: () => openTriggerPicker() },
  { label: 'Switch Platform (Instagram / YouTube)', hint: 'Platform', action: () => showPlatformGate() },
  { label: 'Toggle Light / Dark Theme', hint: 'Theme', action: () => { const n = getTheme() === 'dark' ? 'light' : 'dark'; setTheme(n); toast(`Switched to ${n} theme.`); } },
  { label: 'Connect Instagram Account', hint: 'OAuth', only: 'ig', action: () => { window.location.href = '/connect'; } },
  { label: 'Connect YouTube Channel', hint: 'OAuth', only: 'yt', action: () => { window.location.href = '/connect-youtube'; } },
];

function renderCommands(filter = '') {
  const q = filter.trim().toLowerCase();
  const cur = state.platform === 'youtube' ? 'yt' : 'ig';
  const list = document.getElementById('cmdList');
  const items = COMMANDS.filter((c) => (!c.only || c.only === cur) && (!q || c.label.toLowerCase().includes(q)));
  list.innerHTML = items
    .map((c, idx) => `<button type="button" class="cmd-item" data-cmd-idx="${idx}"><span>${esc(c.label)}</span><span class="badge">${esc(c.hint)}</span></button>`)
    .join('');
  list.querySelectorAll('[data-cmd-idx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const cmd = items[Number(btn.dataset.cmdIdx)];
      closeCmdModal();
      cmd?.action();
    });
  });
}

function openCmdModal() {
  const m = document.getElementById('cmdModal');
  const input = document.getElementById('cmdSearchInput');
  input.value = '';
  renderCommands('');
  m.classList.remove('hidden');
  input.focus();
}

function closeCmdModal() {
  document.getElementById('cmdModal').classList.add('hidden');
}

/* Bindings */
document.querySelectorAll('[data-view]').forEach((btn) => {
  btn.addEventListener('click', () => switchView(btn.dataset.view));
});

document.getElementById('overviewViewAllLogsBtn')?.addEventListener('click', () => switchView('logs'));

document.querySelectorAll('[data-qa]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const act = btn.dataset.qa;
    if (act === 'new-rule') {
      openTriggerPicker();
    } else if (act === 'comment-dm') {
      openBuilder('comment', null, { template: 'comment_link' });
    } else if (act === 'content') {
      switchView('content');
    } else if (act === 'analytics') {
      switchView('analytics');
    } else if (act === 'youtube') {
      switchView('youtube');
    }
  });
});

document.getElementById('refreshAccountsBtn').addEventListener('click', loadDashboard);
document.getElementById('acctDropTrigger')?.addEventListener('click', (e) => {
  e.stopPropagation();
  const menu = document.getElementById('acctDropMenu');
  const open = menu.classList.toggle('hidden');
  e.currentTarget.setAttribute('aria-expanded', String(!open));
});
document.addEventListener('click', (e) => {
  const drop = document.getElementById('acctDrop');
  if (drop && !drop.contains(e.target)) {
    document.getElementById('acctDropMenu')?.classList.add('hidden');
    document.getElementById('acctDropTrigger')?.setAttribute('aria-expanded', 'false');
  }
});
document.getElementById('refreshLogsBtn').addEventListener('click', () => {
  if (state.selectedAccountId) selectAccount(state.selectedAccountId);
});

document.getElementById('clearAllLogsBtn')?.addEventListener('click', async () => {
  if (!state.selectedAccountId) return;
  if (state.logs.length === 0) {
    toast('No logs to delete.');
    return;
  }
  if (!confirm(`Delete all ${state.logs.length} log entries for @${state.selectedAccount?.username || 'this account'}?`)) return;
  try {
    const r = await api(`/api/accounts/${encodeURIComponent(state.selectedAccountId)}/logs`, {
      method: 'DELETE',
    });
    state.logs = [];
    document.getElementById('navLogsCount').textContent = '0';
    renderLogs();
    toast(`Deleted ${r.deletedCount ?? 0} log entries.`);
  } catch (err) {
    toast(err.message, 'bad');
  }
});

document.querySelectorAll('#logSummaryStrip .log-stat-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.logFilter = btn.dataset.logFilter;
    renderLogs();
  });
});

document.getElementById('logSearchInput')?.addEventListener('input', (e) => {
  state.logSearch = e.target.value;
  renderLogs();
});

document.getElementById('logChannelFilter')?.addEventListener('change', (e) => {
  state.logChannel = e.target.value;
  renderLogs();
});

document.getElementById('ruleSearchInput')?.addEventListener('input', (e) => {
  state.ruleSearch = e.target.value;
  renderRules();
});
document.querySelectorAll('#ruleTypeTabs [data-rule-tab]').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.ruleTypeFilter = btn.dataset.ruleTab || 'comment';
    syncDashboardUrl('rules');
    renderRules();
  });
});

document.querySelectorAll('[data-template]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const preset = RULE_TEMPLATES[btn.dataset.template];
    if (preset) openRuleModal(null, preset);
  });
});

document.getElementById('openNewRuleBtn')?.addEventListener('click', () => openTriggerPicker());
document.getElementById('closeRuleModalBtn').addEventListener('click', closeRuleModal);
document.getElementById('cancelRuleModalBtn').addEventListener('click', closeRuleModal);
document.getElementById('addQuickReplyRowBtn').addEventListener('click', () => addQuickReplyRow());

document.querySelectorAll('[data-insert]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const ta = document.getElementById('ruleReplyText');
    ta.value += btn.dataset.insert;
    ta.focus();
  });
});

document.getElementById('ruleModalForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!state.selectedAccountId) return;
  const editId = document.getElementById('editRuleId').value;
  const quickReplies = Array.from(document.querySelectorAll('#quickRepliesContainer .row'))
    .map((row) => {
      const title = row.querySelector('.qr-title').value.trim();
      const payload = row.querySelector('.qr-payload').value.trim() || title;
      const url = row.querySelector('.qr-url')?.value.trim() || '';
      return url ? { title, payload, url } : { title, payload };
    })
    .filter((qr) => qr.title.length > 0);

  const selectedChannels = Array.from(
    document.querySelectorAll('#ruleChannelsGroup input[type="checkbox"]:checked')
  ).map((cb) => cb.value);

  const payload = {
    name: document.getElementById('ruleName').value,
    matchType: document.getElementById('ruleMatchType').value,
    keywords: document.getElementById('ruleKeywords').value,
    priority: Number(document.getElementById('rulePriority').value),
    replyText: document.getElementById('ruleReplyText').value,
    publicReplyText: document.getElementById('rulePublicReplyText').value,
    targetMediaId: document.getElementById('ruleTargetMediaId').value,
    requireFollow: document.getElementById('ruleRequireFollow').checked,
    followPromptText: document.getElementById('ruleFollowPromptText').value,
    channels: selectedChannels.length > 0 ? selectedChannels : ['dm'],
    caseSensitive: document.getElementById('ruleCaseSensitive').checked,
    quickReplies,
  };

  try {
    if (editId) {
      await api(`/api/accounts/${encodeURIComponent(state.selectedAccountId)}/rules/${encodeURIComponent(editId)}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      toast('Rule updated.');
    } else {
      await api(`/api/accounts/${encodeURIComponent(state.selectedAccountId)}/rules`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      toast('Rule created.');
    }
    closeRuleModal();
    await selectAccount(state.selectedAccountId);
  } catch (err) {
    toast(err.message, 'bad');
  }
});

document.getElementById('settingsForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!state.selectedAccountId) return;
  try {
    await api(`/api/accounts/${encodeURIComponent(state.selectedAccountId)}`, {
      method: 'PATCH',
      body: JSON.stringify({
        cooldownSeconds: Number(document.getElementById('cooldownInput').value),
        defaultReplyEnabled: document.getElementById('defaultReplyEnabledInput').value === 'true',
        defaultReplyText: document.getElementById('defaultReplyTextInput').value,
      }),
    });
    toast('Settings saved.');
    await selectAccount(state.selectedAccountId);
  } catch (err) {
    toast(err.message, 'bad');
  }
});

document.getElementById('testMatchForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const input = document.getElementById('testDmText');
  const text = input.value;
  input.value = '';
  runSimulation(text);
});

document.querySelectorAll('[data-sim]').forEach((btn) => {
  btn.addEventListener('click', () => runSimulation(btn.dataset.sim));
});

document.getElementById('clearSimBtn').addEventListener('click', () => {
  document.getElementById('simChat').innerHTML = `<div class="bubble-row bot"><div class="bubble">Simulator cleared. Send a message below to test again.</div><div class="bubble-meta">Simulator</div></div>`;
  document.getElementById('testMatchResult').textContent = 'Send a message in the preview phone to inspect rule matching.';
});

document.getElementById('openCmdBtn')?.addEventListener('click', openCmdModal);
document.getElementById('cmdSearchInput').addEventListener('input', (e) => renderCommands(e.target.value));
document.getElementById('cmdModal').addEventListener('click', (e) => {
  if (e.target.id === 'cmdModal') closeCmdModal();
});
document.getElementById('ruleModal').addEventListener('click', (e) => {
  if (e.target.id === 'ruleModal') closeRuleModal();
});

document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    openCmdModal();
  } else if (e.key === 'Escape') {
    closeCmdModal();
    closeRuleModal();
    closeTriggerPicker();
  }
});

document.getElementById('logoutBtn').addEventListener('click', async () => {
  const fromPlatform = state.platform;
  try {
    await fetch('/api/auth/logout', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ platform: fromPlatform }),
    });
  } catch (e) {}
  if (fromPlatform === 'instagram') {
    state.accounts = [];
    state.selectedAccountId = null;
    state.selectedAccount = null;
    state.rules = [];
    state.logs = [];
    state.igMediaCache = {};
  } else if (fromPlatform === 'youtube') {
    state.ytChannels = [];
    state.ytVideosCache = {};
  } else {
    state.apiKey = '';
    state.authenticated = false;
    state.role = null;
    state.accounts = [];
    state.selectedAccountId = null;
    state.selectedAccount = null;
    state.rules = [];
    state.logs = [];
    state.ytChannels = [];
    state.igMediaCache = {};
    state.ytVideosCache = {};
    sessionStorage.removeItem('ig_admin_key');
  }
  clearDashCache();
  const nextUrl =
    fromPlatform === 'instagram'
      ? '/connect'
      : fromPlatform === 'youtube'
        ? '/connect-youtube'
        : '/dashboard';
  window.location.href = nextUrl;
});

document.querySelectorAll('#ruleChannelsGroup input[type="checkbox"]').forEach((cb) => {
  cb.addEventListener('change', syncPublicReplyVisibility);
});
document.getElementById('ruleRequireFollow')?.addEventListener('change', syncFollowPromptVisibility);
document.getElementById('loadIgMediaBtn')?.addEventListener('click', () => {
  void loadIgMediaPicker(true);
});
document.getElementById('ruleTargetMediaId')?.addEventListener('input', () => {
  const cached = state.igMediaCache[state.selectedAccountId];
  if (cached) renderIgMediaPicker(cached.media, cached.warning);
});

/* Analytics View */
async function loadAnalytics(days = 14) {
  state.analyticsDays = days;
  try {
    const curPlat = state.platform === 'youtube' ? 'youtube' : 'instagram';
    const data = await api(`/api/analytics?days=${encodeURIComponent(days)}&platform=${encodeURIComponent(curPlat)}`);
    document.getElementById('anTotal').textContent = String(data.totals.totalEvents);
    document.getElementById('anReplied').textContent = String(data.totals.replied);
    document.getElementById('anMatchRate').textContent = `${data.totals.matchRate}%`;
    document.getElementById('anErrors').textContent = String(data.totals.errors);
    const ringArc = document.getElementById('anMatchRingArc');
    if (ringArc) {
      const circ = 113.1;
      const pct = Math.min(100, Math.max(0, Number(data.totals.matchRate) || 0));
      ringArc.style.strokeDashoffset = String((circ * (1 - pct / 100)).toFixed(2));
    }

    const chart = document.getElementById('analyticsChart');
    const daily = data.daily || [];
    const rawMax = Math.max(0, ...daily.map((d) => d.replied + d.skipped + d.errors));
    const niceMax = rawMax <= 0 ? 4 : rawMax <= 4 ? 4 : Math.ceil(rawMax / 5) * 5;
    const midVal = Math.round(niceMax / 2);
    const totalDays = daily.length;
    const labelStep = totalDays > 20 ? 5 : totalDays > 10 ? 2 : 1;
    const fmtShortDate = (iso) => {
      const parts = String(iso || '').split('-');
      if (parts.length !== 3) return iso;
      const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      const m = months[Number(parts[1]) - 1] || parts[1];
      return `${m} ${Number(parts[2])}`;
    };

    const colsHtml = daily
      .map((d, idx) => {
        const total = d.replied + d.skipped + d.errors;
        const barPct = total > 0 ? Math.max(3, (total / niceMax) * 100) : 0;
        const repShare = total > 0 ? (d.replied / total) * 100 : 0;
        const skipShare = total > 0 ? (d.skipped / total) * 100 : 0;
        const errShare = total > 0 ? (d.errors / total) * 100 : 0;
        const showLabel = idx === 0 || idx === totalDays - 1 || idx % labelStep === 0;
        const dateLabel = fmtShortDate(d.date);
        const tipTitle = `${dateLabel}: ${d.replied} replied · ${d.skipped} skipped · ${d.errors} errors`;
        return `<div class="an-col" title="${esc(tipTitle)}">
          <div class="an-bar-area">
            ${
              total > 0
                ? `<div class="an-bar-total">${total}</div>
                   <div class="an-bar-pill" style="height:${barPct.toFixed(2)}%">
                     ${errShare > 0 ? `<div class="an-seg error" style="height:${errShare.toFixed(2)}%"></div>` : ''}
                     ${skipShare > 0 ? `<div class="an-seg skipped" style="height:${skipShare.toFixed(2)}%"></div>` : ''}
                     ${repShare > 0 ? `<div class="an-seg replied" style="height:${repShare.toFixed(2)}%"></div>` : ''}
                   </div>`
                : `<div class="an-zero-tick"></div>`
            }
            <div class="an-tip">
              <div class="an-tip-date">${esc(dateLabel)}</div>
              <div class="an-tip-row"><span class="legend-dot" style="background:#ff6a00;"></span>Replied <strong>${d.replied}</strong></div>
              <div class="an-tip-row"><span class="legend-dot" style="background:rgba(148,163,184,0.55);"></span>Skipped <strong>${d.skipped}</strong></div>
              ${d.errors > 0 ? `<div class="an-tip-row"><span class="legend-dot" style="background:#ef4444;"></span>Error <strong>${d.errors}</strong></div>` : ''}
            </div>
          </div>
          <span class="an-date ${showLabel ? '' : 'is-hidden'}">${esc(dateLabel)}</span>
        </div>`;
      })
      .join('');

    chart.innerHTML = `<div class="an-chart-shell">
      <div class="an-yaxis">
        <span>${niceMax}</span>
        <span>${midVal}</span>
        <span>0</span>
      </div>
      <div class="an-plot">
        <div class="an-gridlines" aria-hidden="true">
          <span></span>
          <span></span>
          <span></span>
        </div>
        <div class="an-cols">${colsHtml}</div>
      </div>
    </div>`;

    const chRows =
      curPlat === 'youtube'
        ? [{ key: 'yt_comment', label: 'YouTube Comments' }]
        : [
            { key: 'ig_dm', label: 'Instagram DMs' },
            { key: 'ig_comment', label: 'Instagram Comments' },
            { key: 'ig_mention', label: 'Story Mentions' },
          ];
    const chMax = Math.max(1, ...chRows.map((c) => data.byChannel[c.key] || 0));
    document.getElementById('analyticsChannels').innerHTML = chRows
      .map((c) => {
        const count = data.byChannel[c.key] || 0;
        const pct = Math.round((count / chMax) * 100);
        return `<div class="ch-bar-row">
          <div class="row" style="justify-content:space-between;font-size:0.84rem;">
            <span>${esc(c.label)}</span>
            <strong class="mono">${count}</strong>
          </div>
          <div class="ch-bar-track"><div class="ch-bar-fill" style="width:${pct}%"></div></div>
        </div>`;
      })
      .join('');

    const topEl = document.getElementById('analyticsTopRules');
    if (data.topRules.length === 0) {
      topEl.innerHTML = `<div class="muted">No automated replies yet in this period.</div>`;
    } else {
      topEl.innerHTML = data.topRules
        .map(
          (r) => `<div class="log-card" style="padding:10px 12px;">
            <div class="row" style="justify-content:space-between;">
              <div class="row" style="gap:8px;">
                <strong style="font-size:0.86rem;">${esc(r.name)}</strong>
                <span class="badge ${r.channel === 'yt_comment' ? 'yt-badge' : 'accent'}">${esc(CHANNEL_LABELS[r.channel] || r.channel)}</span>
              </div>
              <strong class="mono">${r.count}</strong>
            </div>
          </div>`
        )
        .join('');
    }

    // Highlights strip
    const hl = data.highlights || {};
    const hlRule = document.getElementById('anHlRule');
    const hlRuleSub = document.getElementById('anHlRuleSub');
    if (hlRule && hlRuleSub) {
      if (hl.bestRule) {
        hlRule.textContent = hl.bestRule.name;
        hlRuleSub.textContent = `${hl.bestRule.count} replies · ${CHANNEL_LABELS[hl.bestRule.channel] || hl.bestRule.channel}`;
      } else {
        hlRule.textContent = 'No data yet';
        hlRuleSub.textContent = `Last ${data.days} days`;
      }
    }
    const hlDay = document.getElementById('anHlDay');
    const hlDaySub = document.getElementById('anHlDaySub');
    if (hlDay && hlDaySub) {
      if (hl.topDayReplies) {
        hlDay.textContent = fmtShortDate(hl.topDayReplies.date);
        hlDaySub.textContent = `${hl.topDayReplies.count} automated replies`;
      } else {
        hlDay.textContent = 'No data yet';
        hlDaySub.textContent = `Last ${data.days} days`;
      }
    }
    const hlCh = document.getElementById('anHlChannel');
    const hlChSub = document.getElementById('anHlChannelSub');
    if (hlCh && hlChSub) {
      if (hl.topChannel) {
        hlCh.textContent = CHANNEL_LABELS[hl.topChannel.channel] || hl.topChannel.channel;
        hlChSub.textContent = `${hl.topChannel.count} replies sent`;
      } else {
        hlCh.textContent = 'No data yet';
        hlChSub.textContent = `Last ${data.days} days`;
      }
    }

    // Hourly Activity bar chart
    const hourlyEl = document.getElementById('analyticsHourlyChart');
    const hourlyTotEl = document.getElementById('anHourlyTotal');
    const hourly = Array.isArray(data.hourly) ? data.hourly : [];
    const hMax = Math.max(1, ...hourly.map((h) => h.total));
    const hSum = hourly.reduce((acc, h) => acc + h.replied, 0);
    if (hourlyTotEl) hourlyTotEl.textContent = `${hSum} replied`;
    if (hourlyEl) {
      hourlyEl.innerHTML = hourly.length
        ? hourly
            .map((h) => {
              const pct = h.total > 0 ? Math.max(6, Math.round((h.total / hMax) * 100)) : 2;
              const label = `${String(h.hour).padStart(2, '0')}:00`;
              const showLbl = h.hour % 6 === 0 || h.hour === 23;
              return `<div class="an-hr-col" title="${label} UTC: ${h.replied} replied / ${h.total} total">
                <div class="an-hr-bar ${h.total > 0 ? 'has-data' : ''}" style="height:${pct}%"></div>
                <span class="an-date ${showLbl ? '' : 'is-hidden'}">${String(h.hour).padStart(2, '0')}h</span>
              </div>`;
            })
            .join('')
        : `<div class="muted">No hourly data yet.</div>`;
    }

    // Recent Activity tab
    const actEl = document.getElementById('anRecentActivityList');
    const recent = Array.isArray(data.recentActivity) ? data.recentActivity : [];
    if (actEl) {
      if (recent.length === 0) {
        actEl.innerHTML = `<div class="empty-state">No activity yet. Once your automations receive messages, they&rsquo;ll show up here.</div>`;
      } else {
        actEl.innerHTML = recent
          .map(
            (ev) => `<div class="log-card" style="padding:10px 12px;">
              <div class="row" style="justify-content:space-between;gap:8px;flex-wrap:wrap;">
                <div class="row" style="gap:8px;">
                  <span class="badge ${ev.status === 'replied' ? 'good' : ev.status === 'error' ? 'bad' : 'warn'}">${esc(statusMeta(ev.status).label)}</span>
                  <span class="badge">${esc(CHANNEL_LABELS[ev.channel] || ev.channel)}</span>
                  <span class="muted" style="font-size:0.78rem;">${esc(ev.senderLabel)}</span>
                </div>
                <span class="muted" style="font-size:0.74rem;">${esc(formatRelativeTime(ev.createdAt))}</span>
              </div>
              <div style="font-size:0.84rem;font-weight:600;margin-top:4px;">${esc(ev.incomingText || '(no text)')}</div>
              ${ev.replyText ? `<div class="log-reply-line">${esc(ev.replyText)}</div>` : ''}
              ${ev.errorMessage ? `<div style="font-size:0.78rem;color:var(--bad-text);">${esc(ev.errorMessage)}</div>` : ''}
            </div>`
          )
          .join('');
      }
    }

    // Content Performance table (Instagram cached media)
    const cpWrap = document.getElementById('anContentPerfWrap');
    if (cpWrap && state.selectedAccountId) {
      const mediaEntry = state.igMediaCache[state.selectedAccountId];
      const items = mediaEntry?.media || [];
      if (items.length === 0) {
        cpWrap.innerHTML = `<div class="empty-state">Open <strong>My Content</strong> once to load your recent Instagram posts &amp; Reels here.</div>`;
      } else {
        cpWrap.innerHTML = `<table class="cf-table">
          <thead><tr><th>Content</th><th>Comments</th><th>Rule Active</th><th>Trigger Rate</th></tr></thead>
          <tbody>${items
            .slice(0, 8)
            .map((m) => {
              const cap = (m.caption || '').trim() || `Post ${m.id.slice(-6)}`;
              const thumb = m.thumbnailUrl || m.mediaUrl || '';
              const cmts = Number(m.commentsCount || 0);
              const isAuto = state.rules.some((r) => r.isActive && (r.targetMediaId === m.id || !r.targetMediaId));
              return `<tr>
                <td><div class="row" style="gap:10px;flex-wrap:nowrap;">
                  ${thumb ? `<img src="${esc(thumb)}" alt="" style="width:36px;height:44px;border-radius:7px;object-fit:cover;flex-shrink:0;" referrerpolicy="no-referrer" />` : ''}
                  <span style="font-size:0.82rem;font-weight:600;max-width:260px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(cap)}</span>
                </div></td>
                <td class="mono">${cmts}</td>
                <td><span class="badge ${isAuto ? 'good' : ''}">${isAuto ? 'Automated' : 'Not set'}</span></td>
                <td class="mono">${isAuto && cmts > 0 ? 'Active' : '—'}</td>
              </tr>`;
            })
            .join('')}</tbody>
        </table>`;
      }
    }
  } catch (err) {
    toast(err.message, 'bad');
  }
}

/* Audience Insights (/advanced-analytics style) */
state.audienceFilter = 'all';
let lastAudienceData = null;

function renderAudienceView(data) {
  if (!data) return;
  const curPlat = state.platform === 'youtube' ? 'youtube' : 'instagram';
  const belongsToPlatform = (ch) =>
    curPlat === 'youtube' ? ch === 'yt_comment' : ch !== 'yt_comment';
  const aud = data.audience || { totalComments: 0, uniqueUsers: 0, avgPerUser: 0, topCommenters: [], superfans: [], topKeywords: [] };
  const filter = state.audienceFilter || 'all';
  const matchCh = (ch) => belongsToPlatform(ch) && (filter === 'all' || ch === filter);

  const filteredTop = (aud.topCommenters || []).filter((u) => matchCh(u.channel));
  const filteredSuper = (aud.superfans || []).filter((u) => matchCh(u.channel));
  const filterCount = (key) => (key === 'all' ? aud.totalComments : (data.byChannel?.[key] || 0));

  document.getElementById('audFilterAllCount').textContent = String(filterCount('all'));
  document.getElementById('audFilterDmCount').textContent = String(filterCount('ig_dm'));
  document.getElementById('audFilterIgCmtCount').textContent = String(filterCount('ig_comment'));
  const mEl = document.getElementById('audFilterMentionCount');
  if (mEl) mEl.textContent = String(filterCount('ig_mention'));
  document.getElementById('audFilterYtCount').textContent = String(filterCount('yt_comment'));

  const total = filter === 'all' ? aud.totalComments : filteredTop.reduce((s, u) => s + u.count, 0);
  const uniq = filter === 'all' ? aud.uniqueUsers : filteredTop.length;
  const avg = uniq > 0 ? (total / uniq).toFixed(1) : '0';

  document.getElementById('audTotal').textContent = String(total);
  document.getElementById('audUnique').textContent = String(uniq);
  document.getElementById('audAvg').textContent = String(avg);

  const topBox = document.getElementById('audTopCommenters');
  if (filteredTop.length === 0) {
    topBox.innerHTML = `<div class="empty-state">No commenters or senders found in this period yet.</div>`;
  } else {
    topBox.innerHTML = filteredTop
      .map((u, idx) => {
        const init = (u.label || 'U').replace(/^[@User\s·]+/, '').slice(0, 2).toUpperCase() || 'U';
        return `<div class="aud-user-row">
          <div class="row" style="gap:10px;min-width:0;">
            <span class="aud-rank">${idx + 1}</span>
            <span class="aud-av">${esc(init)}</span>
            <div style="min-width:0;">
              <div class="row" style="gap:6px;">
                <strong style="font-size:0.86rem;">${esc(u.label)}</strong>
                <span class="badge ${u.channel === 'yt_comment' ? 'yt-badge' : 'accent'}">${esc(CHANNEL_LABELS[u.channel] || u.channel)}</span>
              </div>
              <div class="muted" style="font-size:0.75rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:340px;">${esc(u.lastMessage || 'No preview')}</div>
            </div>
          </div>
          <div style="text-align:right;flex-shrink:0;">
            <strong class="mono" style="font-size:0.88rem;">${u.count}</strong>
            <div class="muted" style="font-size:0.7rem;">${u.repliedCount} replied</div>
          </div>
        </div>`;
      })
      .join('');
  }

  const sfBox = document.getElementById('audSuperfans');
  if (filteredSuper.length === 0) {
    sfBox.innerHTML = `<div class="empty-state">No superfans detected yet. People who interact 3+ times or across multiple days appear here.</div>`;
  } else {
    sfBox.innerHTML = filteredSuper
      .map(
        (u) => `<div class="aud-user-row">
          <div class="row" style="gap:10px;">
            <span class="badge good">Superfan</span>
            <strong style="font-size:0.86rem;">${esc(u.label)}</strong>
            <span class="badge">${esc(CHANNEL_LABELS[u.channel] || u.channel)}</span>
          </div>
          <div class="muted" style="font-size:0.76rem;"><strong class="mono">${u.count}</strong> msgs &middot; ${u.daysActive} day${u.daysActive === 1 ? '' : 's'}</div>
        </div>`
      )
      .join('');
  }

  const kwBox = document.getElementById('audTopKeywords');
  const kws = aud.topKeywords || [];
  kwBox.innerHTML = kws.length
    ? kws.map((k) => `<span class="kw-chip mono">${esc(k.word)} <strong>${k.count}</strong></span>`).join('')
    : `<span class="muted" style="font-size:0.8rem;">Keywords people message most will appear here automatically.</span>`;
}

async function loadAudienceInsights(days = 14) {
  state.analyticsDays = days;
  try {
    const curPlat = state.platform === 'youtube' ? 'youtube' : 'instagram';
    const data = await api(`/api/analytics?days=${encodeURIComponent(days)}&platform=${encodeURIComponent(curPlat)}`);
    lastAudienceData = data;
    renderAudienceView(data);
  } catch (err) {
    toast(err.message, 'bad');
  }
}

document.getElementById('sbAnalyticsToggle')?.addEventListener('click', (e) => {
  const btn = e.currentTarget;
  const sub = document.getElementById('sbAnalyticsSub');
  const next = btn.getAttribute('aria-expanded') !== 'true';
  btn.setAttribute('aria-expanded', String(next));
  sub?.classList.toggle('hidden', !next);
});

document.querySelectorAll('#analyticsSubTabs [data-an-tab]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const tab = btn.dataset.anTab;
    document.querySelectorAll('#analyticsSubTabs [data-an-tab]').forEach((b) => b.classList.toggle('active', b === btn));
    document.getElementById('anTabPerformance')?.classList.toggle('hidden', tab !== 'performance');
    document.getElementById('anTabActivity')?.classList.toggle('hidden', tab !== 'activity');
  });
});

document.getElementById('anJumpLogsBtn')?.addEventListener('click', () => switchView('logs'));

document.querySelectorAll('#audienceRangeTabs [data-aud-days]').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('#audienceRangeTabs [data-aud-days]').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    void loadAudienceInsights(Number(btn.dataset.audDays));
  });
});
document.getElementById('refreshAudienceBtn')?.addEventListener('click', () => {
  void loadAudienceInsights(state.analyticsDays || 14);
});
document.querySelectorAll('[data-aud-filter]').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.audienceFilter = btn.dataset.audFilter;
    document.querySelectorAll('[data-aud-filter]').forEach((b) => b.classList.toggle('active', b === btn));
    renderAudienceView(lastAudienceData);
  });
});

document.querySelectorAll('#analyticsRangeTabs .tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('#analyticsRangeTabs .tab-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    void loadAnalytics(Number(btn.dataset.days));
  });
});
document.getElementById('refreshAnalyticsBtn')?.addEventListener('click', () => {
  void loadAnalytics(state.analyticsDays || 14);
});

/* YouTube Comment Automation View */
async function loadYouTube(prefetched = null) {
  const statusEl = document.getElementById('ytSetupStatus');
  const contentEl = document.getElementById('ytContent');
  try {
    const res = prefetched || await api('/api/youtube/channels');
    state.ytChannels = res.channels || [];
    document.getElementById('ytConnectBtn')?.classList.toggle('hidden', state.ytChannels.length > 0);
    document.getElementById('ytBannerCard')?.classList.toggle('hidden', state.ytChannels.length > 0);
    updatePlatformGateStatus();
    updateHeaderAccountBadge();
    if (!res.configured) {
      document.getElementById('ytBannerCard')?.classList.remove('hidden');
      statusEl.innerHTML =
        'Add <code>GOOGLE_CLIENT_ID</code> and <code>GOOGLE_CLIENT_SECRET</code> in Vercel Environment Variables to enable Google OAuth for YouTube comments.';
    } else {
      statusEl.textContent =
        'Connect your YouTube channel to reply to viewer comments automatically every 15 minutes.';
    }

    if (state.ytChannels.length === 0) {
      contentEl.innerHTML = `<article class="bento-card"><div class="empty-state">No YouTube channel connected yet. Click <strong>+ Connect YouTube</strong> above to link your channel.</div></article>`;
      return;
    }

    const cards = [];
    for (const ch of state.ytChannels) {
      const detail = await api(`/api/youtube/channels/${encodeURIComponent(ch.id)}`);
      state.ytRulesByCh[ch.id] = detail.rules || [];
      const lastPolled = ch.lastPolledAt
        ? new Date(ch.lastPolledAt).toLocaleString()
        : 'Never polled yet';
      const rulesHtml = detail.rules.length
        ? detail.rules
            .map(
              (r) => {
                const ytThumb = r.targetVideoId
                  ? `https://i.ytimg.com/vi/${encodeURIComponent(r.targetVideoId)}/hqdefault.jpg`
                  : '';
                const thumbHtml = r.targetVideoId
                  ? `<a class="rule-media-thumb yt-rule-thumb-link" href="https://www.youtube.com/watch?v=${encodeURIComponent(r.targetVideoId)}" target="_blank" rel="noopener" title="Open video ${esc(r.targetVideoId)}">
                      <img src="${ytThumb}" alt="Video thumbnail" loading="lazy" />
                      <span class="rule-media-play">&#9654;</span>
                      <span class="rule-media-tag">YT</span>
                    </a>`
                  : '';
                return `<div class="rule-card ${r.targetVideoId ? 'has-media' : ''}">
                  ${thumbHtml}
                  <div class="rule-card-main">
                    <div class="row" style="justify-content:space-between;gap:10px;">
                      <strong style="font-size:0.96rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(r.name)}</strong>
                      <div class="row" style="gap:8px;flex-shrink:0;">
                        <label class="switch">
                          <input type="checkbox" data-yt-toggle-rule="${esc(r.id)}" data-yt-ch="${esc(ch.id)}" ${r.isActive ? 'checked' : ''} />
                          <span class="switch-track"><span class="switch-thumb"></span></span>
                        </label>
                        <button type="button" class="btn-danger btn-sm" data-yt-del-rule="${esc(r.id)}" data-yt-ch="${esc(ch.id)}">Delete</button>
                      </div>
                    </div>
                    <div class="chip-row">${r.keywords.map((k) => `<span class="kw-chip">${esc(k === '.*' ? 'Any word' : k)}</span>`).join('')}</div>
                    <div class="rule-reply-preview" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(r.replyText)}</div>
                  </div>
                </div>`;
              }
            )
            .join('')
        : `<div class="yt-empty-rules">
            <span class="yt-empty-icon" aria-hidden="true">
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
            </span>
            <strong class="yt-empty-title">No YouTube reply rules yet</strong>
            <p class="yt-empty-sub">Create your first rule to reply automatically on Videos, Shorts, and Live streams.</p>
            <button type="button" class="btn btn-shimmer btn-sm" data-yt-open-builder="${esc(ch.id)}">+ Create First Rule</button>
          </div>`;

      const logsHtml = detail.logs.length
        ? detail.logs
            .slice(0, 15)
            .map(
              (l) => `<div class="log-card">
                <div class="row" style="justify-content:space-between;">
                  <div class="row" style="gap:8px;">
                    <span class="badge ${['replied', 'posted', 'updated', 'uploaded', 'undone'].includes(l.status) ? 'good' : l.status === 'error' ? 'bad' : 'warn'}">${esc(statusMeta(l.status).label)}</span>
                    <span class="muted">${esc(l.authorName)}</span>
                    ${
                      l.videoId
                        ? `<a class="badge" href="https://www.youtube.com/shorts/${encodeURIComponent(l.videoId)}" target="_blank" rel="noopener" style="text-decoration:none;">${esc(l.videoId)} &nearr;</a>`
                        : ''
                    }
                  </div>
                  <div class="row" style="gap:8px;">
                    ${
                      l.videoId
                        ? `<button type="button" class="log-quick-rule" data-yt-target-vid="${esc(l.videoId)}" data-yt-target-kw="${esc(l.incomingText.slice(0, 32))}" data-yt-ch="${esc(ch.id)}">+ Rule for this Short</button>`
                        : ''
                    }
                    <span class="muted">${esc(formatRelativeTime(l.createdAt))}</span>
                    <button type="button" class="btn-danger btn-icon btn-sm" data-yt-del-log="${esc(l.id)}" data-yt-ch="${esc(ch.id)}" title="Delete this comment log" aria-label="Delete log" style="padding:4px 6px;border-radius:7px;">
                      <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/></svg>
                    </button>
                  </div>
                </div>
                <div style="font-size:0.88rem;font-weight:600;">${esc(l.incomingText)}</div>
                ${l.replyText ? `<div class="log-reply-line">${esc(l.replyText)}</div>` : ''}
                ${l.errorMessage ? `<div style="font-size:0.8rem;color:var(--bad-text);">${esc(l.errorMessage)}</div>` : ''}
              </div>`
            )
            .join('')
        : `<div class="empty-state">No YouTube comment activity yet. New comments are checked automatically in the background.</div>`;

      const activeRulesCount = detail.rules.filter((r) => r.isActive).length;
      const repliedLogsCount = detail.logs.filter((l) => l.status === 'replied').length;

      cards.push(`<div class="stack yt-channel-stack" style="gap:16px;">
        <article class="bento-card yt-hero-card">
          <div class="yt-hero-top">
            <div class="yt-hero-id">
              <span class="yt-ch-avatar yt-hero-av ${ch.isActive ? 'is-live' : ''}" data-yt-avatar="${esc(ch.handle || ch.title)}">${getFallbackLogoHtml('youtube')}</span>
              <div class="yt-hero-meta">
                <div class="row" style="gap:8px;flex-wrap:wrap;align-items:center;">
                  <strong class="yt-hero-name">${esc(ch.title)}</strong>
                  ${ch.isActive ? '<span class="badge good"><span class="pulse-dot"></span>Auto-checking</span>' : '<span class="badge warn">Paused</span>'}
                </div>
                <div class="yt-hero-handle">${ch.handle ? esc(ch.handle) : 'YouTube Channel'} &middot; Background comment sync</div>
              </div>
            </div>
            <div class="yt-hero-actions">
              <button type="button" class="btn btn-shimmer btn-sm" data-yt-open-builder="${esc(ch.id)}">+ New Rule</button>
              <label class="yt-auto-switch" title="Pause or resume YouTube auto-replies">
                <span class="yt-auto-switch-lbl">${ch.isActive ? 'On' : 'Off'}</span>
                <span class="switch">
                  <input type="checkbox" data-yt-toggle-ch="${esc(ch.id)}" ${ch.isActive ? 'checked' : ''} />
                  <span class="switch-track"><span class="switch-thumb"></span></span>
                </span>
              </label>
              <span class="yt-action-sep" aria-hidden="true"></span>
              <button type="button" class="btn-danger btn-sm" data-yt-disconnect="${esc(ch.id)}">Disconnect</button>
            </div>
          </div>
          <div class="yt-hero-stats">
            <div class="yt-stat-cell">
              <span class="yt-stat-label">Active Rules</span>
              <strong class="yt-stat-val">${activeRulesCount}<span class="yt-stat-sub"> / ${detail.rules.length}</span></strong>
            </div>
            <div class="yt-stat-cell">
              <span class="yt-stat-label">Replies Sent</span>
              <strong class="yt-stat-val">${repliedLogsCount}</strong>
            </div>
            <div class="yt-stat-cell">
              <span class="yt-stat-label">Last Checked</span>
              <strong class="yt-stat-val yt-stat-val-sm">${esc(lastPolled)}</strong>
            </div>
          </div>
        </article>

        <form class="rule-card form-stack yt-builder-card hidden" data-yt-add-rule="${esc(ch.id)}">
          <div class="row" style="justify-content:space-between;align-items:flex-start;gap:12px;">
            <div class="settings-section-head">
              <strong style="font-size:0.98rem;">Create Comment Reply Rule</strong>
              <span class="muted" style="font-size:0.8rem;">Pick a quick template below or fill out the 3 steps.</span>
            </div>
            <button type="button" class="btn-ghost btn-sm" data-yt-close-builder="${esc(ch.id)}" aria-label="Close">&times; Close</button>
          </div>

          <div class="yt-tpl-strip">
            <button type="button" class="yt-tpl-btn" data-yt-tpl="welcome">
              <strong>Welcome Reply</strong>
              <span>Triggers on hi, hello, hey</span>
            </button>
            <button type="button" class="yt-tpl-btn" data-yt-tpl="link">
              <strong>Link / Setup Request</strong>
              <span>Triggers on link, setup, pc</span>
            </button>
            <button type="button" class="yt-tpl-btn" data-yt-tpl="thanks">
              <strong>Subscribe Thanks</strong>
              <span>Triggers on sub, love, support</span>
            </button>
          </div>

          <div class="yt-step-block">
            <div class="yt-step-label"><span class="yt-step-num">1</span> When a viewer comments</div>
            <div class="form-2col">
              <label class="field">
                <span class="field-label">Rule name</span>
                <input class="input" name="name" placeholder="e.g. Welcome reply" required />
              </label>
              <label class="field">
                <span class="field-label">Keywords viewers type</span>
                <input class="input" name="keywords" placeholder="e.g. hi, link, info" required />
              </label>
            </div>
            <label class="field" style="max-width:300px;">
              <span class="field-label">How to match</span>
              <select name="matchType">
                <option value="contains">Contains keyword (recommended)</option>
                <option value="exact">Exact word match</option>
                <option value="starts_with">Starts with keyword</option>
                <option value="regex">Advanced pattern (regex)</option>
              </select>
            </label>
          </div>

          <div class="yt-step-block">
            <div class="row" style="justify-content:space-between;gap:8px;flex-wrap:wrap;">
              <div class="yt-step-label"><span class="yt-step-num">2</span> Pick a Video, Short, or Live <span class="muted" style="font-weight:500;">(optional)</span></div>
              <button type="button" class="btn-ghost btn-sm" data-yt-refresh-vids="${esc(ch.id)}">Refresh list</button>
            </div>
            <div class="tabs media-picker-tabs" data-yt-filter-tabs="${esc(ch.id)}">
              <button type="button" class="tab-btn active" data-yt-cat="video">Videos</button>
              <button type="button" class="tab-btn" data-yt-cat="short">Shorts</button>
              <button type="button" class="tab-btn" data-yt-cat="live">Lives</button>
            </div>
            <div class="media-picker-grid" data-yt-picker="${esc(ch.id)}">
              <div class="muted" style="padding:8px;font-size:0.78rem;">Loading your YouTube Videos, Shorts &amp; Lives…</div>
            </div>
            <details class="yt-paste-toggle">
              <summary class="muted">Or paste a YouTube link / video ID manually</summary>
              <input class="input" name="targetVideoId" placeholder="Leave blank for all content, or paste a video link / ID" style="margin-top:8px;" />
            </details>
          </div>

          <div class="yt-step-block">
            <div class="yt-step-label"><span class="yt-step-num">3</span> Your automatic reply</div>
            <label class="field">
              <span class="field-label">Reply message <span class="inline-hint">Use <code>{{username}}</code> for viewer&rsquo;s name</span></span>
              <textarea name="replyText" rows="2" placeholder="e.g. Thanks for watching {{username}}! Here&rsquo;s the link you asked for." required></textarea>
            </label>
          </div>

          <div class="row" style="justify-content:flex-end;">
            <button type="submit" class="btn btn-shimmer">+ Save Reply Rule</button>
          </div>
        </form>

        <article class="bento-card yt-rules-card">
          <div class="yt-rules-head">
            <div class="row" style="gap:8px;align-items:center;">
              <strong style="font-size:1rem;letter-spacing:-0.01em;">Comment Reply Rules</strong>
              <span class="badge">${detail.rules.length}</span>
            </div>
            ${
              detail.rules.length > 0
                ? `<button type="button" class="btn-ghost btn-sm" data-yt-open-builder="${esc(ch.id)}">+ Add rule</button>`
                : ''
            }
          </div>
          <div class="stack" style="gap:10px;">
            ${rulesHtml}
          </div>
        </article>
      </div>`);
    }

    contentEl.innerHTML = cards.join('');
    contentEl.querySelectorAll('[data-yt-avatar]').forEach((slot) => {
      applyAvatarToSlot(slot, 'youtube', slot.dataset.ytAvatar, slot.dataset.ytAvatar);
    });

    contentEl.querySelectorAll('[data-yt-toggle-ch]').forEach((inp) => {
      inp.addEventListener('change', async () => {
        await api(`/api/youtube/channels/${encodeURIComponent(inp.dataset.ytToggleCh)}`, {
          method: 'PATCH',
          body: JSON.stringify({ isActive: inp.checked }),
        });
        toast(`YouTube automation ${inp.checked ? 'enabled' : 'paused'}.`);
        await loadYouTube();
      });
    });

    // Save active channel IDs for silent background auto-sync while tab is open
    state.ytActiveChannelIds = res.channels.filter((c) => c.isActive).map((c) => c.id);

    contentEl.querySelectorAll('[data-yt-disconnect]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (!confirm('Disconnect this YouTube channel and delete its rules/logs?')) return;
        await api(`/api/youtube/channels/${encodeURIComponent(btn.dataset.ytDisconnect)}`, { method: 'DELETE' });
        toast('YouTube channel disconnected.');
        await loadYouTube();
      });
    });

    contentEl.querySelectorAll('[data-yt-open-builder]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const form = contentEl.querySelector(`[data-yt-add-rule="${CSS.escape(btn.dataset.ytOpenBuilder)}"]`);
        if (!form) return;
        form.classList.remove('hidden');
        form.scrollIntoView({ behavior: 'smooth', block: 'start' });
        form.querySelector('[name="name"]')?.focus();
      });
    });

    contentEl.querySelectorAll('[data-yt-close-builder]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const form = contentEl.querySelector(`[data-yt-add-rule="${CSS.escape(btn.dataset.ytCloseBuilder)}"]`);
        form?.classList.add('hidden');
      });
    });

    const YT_TEMPLATES = {
      welcome: {
        name: 'Welcome Reply',
        keywords: 'hi, hello, hey, bro',
        matchType: 'contains',
        replyText: 'Hey {{username}}! Thanks so much for commenting — glad you are here!',
      },
      link: {
        name: 'Link / Setup Request',
        keywords: 'link, setup, settings, pc, specs',
        matchType: 'contains',
        replyText: 'Hey {{username}}! Check the pinned description link for my full setup & details.',
      },
      thanks: {
        name: 'Subscribe Thanks',
        keywords: 'sub, subscribed, support, love, op',
        matchType: 'contains',
        replyText: 'Thank you for the support {{username}}! Much love!',
      },
    };
    contentEl.querySelectorAll('[data-yt-tpl]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tpl = YT_TEMPLATES[btn.dataset.ytTpl];
        const form = btn.closest('form');
        if (!tpl || !form) return;
        form.querySelector('[name="name"]').value = tpl.name;
        form.querySelector('[name="keywords"]').value = tpl.keywords;
        form.querySelector('[name="matchType"]').value = tpl.matchType;
        form.querySelector('[name="replyText"]').value = tpl.replyText;
        toast(`Prefilled "${tpl.name}" template — customize and save!`);
      });
    });

    contentEl.querySelectorAll('[data-yt-add-rule]').forEach((form) => {
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(form);
        try {
          await api(`/api/youtube/channels/${encodeURIComponent(form.dataset.ytAddRule)}/rules`, {
            method: 'POST',
            body: JSON.stringify({
              name: fd.get('name'),
              keywords: fd.get('keywords'),
              matchType: fd.get('matchType'),
              replyText: fd.get('replyText'),
              targetVideoId: fd.get('targetVideoId'),
            }),
          });
          toast('YouTube rule added.');
          await loadYouTube();
        } catch (err) {
          toast(err.message, 'bad');
        }
      });
    });

    contentEl.querySelectorAll('[data-yt-target-vid]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const chId = btn.dataset.ytCh;
        const vid = btn.dataset.ytTargetVid;
        const kw = btn.dataset.ytTargetKw;
        const form = contentEl.querySelector(`[data-yt-add-rule="${CSS.escape(chId)}"]`);
        if (!form) return;
        form.classList.remove('hidden');
        form.querySelector('[name="targetVideoId"]').value = `https://www.youtube.com/shorts/${vid}`;
        form.querySelector('[name="keywords"]').value = kw;
        form.querySelector('[name="name"]').value = `Short ${vid.slice(0, 6)}`;
        form.querySelectorAll('[data-pick-yt]').forEach((t) => {
          t.classList.toggle('is-selected', t.dataset.pickYt === vid);
        });
        form.scrollIntoView({ behavior: 'smooth', block: 'center' });
        form.querySelector('[name="replyText"]').focus();
      });
    });

    // Visual YouTube Videos / Shorts / Lives thumbnail picker
    const ytActiveCat = {};
    const renderYtPicker = (chId, cached) => {
      const box = contentEl.querySelector(`[data-yt-picker="${CSS.escape(chId)}"]`);
      const tabsEl = contentEl.querySelector(`[data-yt-filter-tabs="${CSS.escape(chId)}"]`);
      const form = contentEl.querySelector(`[data-yt-add-rule="${CSS.escape(chId)}"]`);
      if (!box || !form) return;

      const grouped = cached?.grouped || {
        videos: (cached?.videos || []).filter((v) => v.type === 'video' || !v.type),
        shorts: (cached?.videos || []).filter((v) => v.type === 'short'),
        lives: (cached?.videos || []).filter((v) => v.type === 'live'),
      };
      const allItems = [...grouped.videos, ...grouped.shorts, ...grouped.lives];
      const warning = cached?.warning || null;
      const activeCat = ytActiveCat[chId] || 'video';

      if (tabsEl) {
        const counts = {
          video: grouped.videos.length,
          short: grouped.shorts.length,
          live: grouped.lives.length,
        };
        const labels = { video: 'Videos', short: 'Shorts', live: 'Lives' };
        tabsEl.querySelectorAll('[data-yt-cat]').forEach((t) => {
          const cat = t.dataset.ytCat;
          t.textContent = `${labels[cat]} (${counts[cat]})`;
          t.classList.toggle('active', cat === activeCat);
        });
      }

      const items =
        activeCat === 'video'
          ? grouped.videos
          : activeCat === 'short'
            ? grouped.shorts
            : activeCat === 'live'
              ? grouped.lives
              : allItems;

      box.classList.toggle('is-shorts', activeCat === 'short');

      const input = form.querySelector('[name="targetVideoId"]');
      const curVal = (input?.value || '').trim();
      const checkSvg = '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12 5 5L20 7"/></svg>';
      const allTile = `<button type="button" class="media-tile media-tile-all ${!curVal ? 'is-selected' : ''}" data-pick-yt="">
        <span>All Content</span>
        <span class="media-tile-check">${checkSvg}</span>
      </button>`;

      const badgeMeta = (type) => {
        if (type === 'short') return { text: 'SHORT', cls: 'is-short' };
        if (type === 'live') return { text: 'LIVE', cls: 'is-live' };
        return { text: 'VIDEO', cls: '' };
      };

      const tiles = items.map((v) => {
        const selected = curVal && curVal.includes(v.id);
        const bm = badgeMeta(v.type);
        const targetUrl =
          v.url ||
          (v.type === 'short'
            ? `https://www.youtube.com/shorts/${v.id}`
            : `https://www.youtube.com/watch?v=${v.id}`);
        const thumb = v.thumbnailUrl
          ? `<img src="${esc(v.thumbnailUrl)}" alt="${esc(v.title)}" loading="lazy" />`
          : `<span class="muted" style="font-size:0.7rem;">No preview</span>`;
        return `<button type="button" class="media-tile ${selected ? 'is-selected' : ''}" data-pick-yt="${esc(v.id)}" data-pick-url="${esc(targetUrl)}" title="${esc(v.title)}">
          <div class="media-tile-thumb">${thumb}<span class="media-tile-badge ${bm.cls}">${bm.text}</span><span class="media-tile-check">${checkSvg}</span></div>
          <div class="media-tile-caption">${esc(v.title)}</div>
        </button>`;
      });

      if (items.length === 0) {
        const emptyMsg = warning
          ? `Could not load YouTube content (${esc(warning)}). You can still paste a link below.`
          : activeCat === 'all'
            ? 'No Videos, Shorts, or Lives found yet.'
            : `No ${activeCat === 'live' ? 'Lives' : activeCat === 'short' ? 'Shorts' : 'Videos'} found on this channel yet.`;
        box.innerHTML = allTile + `<div class="muted" style="grid-column:span 2;padding:12px 8px;font-size:0.78rem;">${emptyMsg}</div>`;
      } else {
        box.innerHTML = allTile + tiles.join('');
      }

      box.querySelectorAll('[data-pick-yt]').forEach((tile) => {
        tile.addEventListener('click', () => {
          const vid = tile.dataset.pickYt;
          input.value = vid ? (tile.dataset.pickUrl || `https://www.youtube.com/watch?v=${vid}`) : '';
          box.querySelectorAll('[data-pick-yt]').forEach((t) => {
            t.classList.toggle('is-selected', t.dataset.pickYt === vid);
          });
        });
      });
    };

    const loadYtPicker = async (chId, force = false) => {
      if (!force && state.ytVideosCache[chId]) {
        renderYtPicker(chId, state.ytVideosCache[chId]);
        return;
      }
      try {
        const r = await api(`/api/youtube/channels/${encodeURIComponent(chId)}/videos`);
        state.ytVideosCache[chId] = {
          videos: r.videos || [],
          grouped: r.grouped || null,
          warning: r.warning || null,
        };
        renderYtPicker(chId, state.ytVideosCache[chId]);
      } catch (err) {
        renderYtPicker(chId, { videos: [], grouped: { videos: [], shorts: [], lives: [] }, warning: err.message });
      }
    };

    contentEl.querySelectorAll('[data-yt-filter-tabs]').forEach((tabsEl) => {
      const chId = tabsEl.dataset.ytFilterTabs;
      tabsEl.querySelectorAll('[data-yt-cat]').forEach((btn) => {
        btn.addEventListener('click', () => {
          ytActiveCat[chId] = btn.dataset.ytCat;
          if (state.ytVideosCache[chId]) {
            renderYtPicker(chId, state.ytVideosCache[chId]);
          }
        });
      });
    });

    for (const ch of res.channels) {
      void loadYtPicker(ch.id, false);
    }

    contentEl.querySelectorAll('[data-yt-refresh-vids]').forEach((btn) => {
      btn.addEventListener('click', () => void loadYtPicker(btn.dataset.ytRefreshVids, true));
    });

    contentEl.querySelectorAll('[data-yt-toggle-rule]').forEach((inp) => {
      inp.addEventListener('change', async () => {
        await api(`/api/youtube/channels/${encodeURIComponent(inp.dataset.ytCh)}/rules/${encodeURIComponent(inp.dataset.ytToggleRule)}`, {
          method: 'PATCH',
          body: JSON.stringify({ isActive: inp.checked }),
        });
        toast(`YouTube rule ${inp.checked ? 'enabled' : 'disabled'}.`);
      });
    });

    contentEl.querySelectorAll('[data-yt-del-rule]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        await api(`/api/youtube/channels/${encodeURIComponent(btn.dataset.ytCh)}/rules/${encodeURIComponent(btn.dataset.ytDelRule)}`, {
          method: 'DELETE',
        });
        toast('YouTube rule deleted.');
        await loadYouTube();
      });
    });

    contentEl.querySelectorAll('[data-yt-del-log]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          await api(`/api/youtube/channels/${encodeURIComponent(btn.dataset.ytCh)}/logs/${encodeURIComponent(btn.dataset.ytDelLog)}`, {
            method: 'DELETE',
          });
          toast('YouTube log deleted.');
          await loadYouTube();
        } catch (err) {
          toast(err.message, 'bad');
        }
      });
    });

    contentEl.querySelectorAll('[data-yt-clear-logs]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (!confirm('Delete all YouTube comment logs for this channel?')) return;
        try {
          const r = await api(`/api/youtube/channels/${encodeURIComponent(btn.dataset.ytClearLogs)}/logs`, {
            method: 'DELETE',
          });
          toast(`Deleted ${r.deletedCount ?? 0} YouTube log entries.`);
          await loadYouTube();
        } catch (err) {
          toast(err.message, 'bad');
        }
      });
    });
  } catch (err) {
    toast(err.message, 'bad');
  }
}

// Silent background auto-check every 60s while the YouTube tab is open & visible
let ytAutoPollInFlight = false;
setInterval(async () => {
  if (ytAutoPollInFlight || document.hidden || !state.authenticated || state.activeView !== 'youtube') return;
  const ids = state.ytActiveChannelIds || [];
  if (ids.length === 0) return;
  ytAutoPollInFlight = true;
  let anyChanged = false;
  try {
    for (const id of ids) {
      try {
        const r = await api(`/api/youtube/channels/${encodeURIComponent(id)}/poll`, { method: 'POST' });
        if (r.result && (r.result.replied > 0 || r.result.skippedNoMatch > 0 || r.result.errors > 0)) {
          anyChanged = true;
        }
      } catch {
        // Silent retry on next tick
      }
    }
    if (anyChanged && state.activeView === 'youtube') {
      void loadYouTube();
    }
  } finally {
    ytAutoPollInFlight = false;
  }
}, 60_000);

/* ============================================================
   CreatorFlow-style Trigger Picker, My Content & Split Builder
   ============================================================ */
function showPickerStep(step) {
  const isMedia = step === 'media';
  document.getElementById('pickerStepTriggers')?.classList.toggle('hidden', isMedia);
  document.getElementById('pickerStepMedia')?.classList.toggle('hidden', !isMedia);
  document.getElementById('pickerBackBtn')?.classList.toggle('hidden', !isMedia);
  const title = document.getElementById('pickerTitle');
  const sub = document.getElementById('pickerSubtitle');
  if (title) title.textContent = isMedia ? 'Which Reel or Post?' : 'Create an auto-reply';
  if (sub) {
    sub.textContent = isMedia
      ? 'Pick a specific Reel or Post, or apply to all of them.'
      : 'Choose where you want FLECT to reply automatically.';
  }
}

function openTriggerPicker() {
  if (!state.selectedAccountId) {
    toast('Connect or select an Instagram account first.', 'bad');
    return;
  }
  showPickerStep('triggers');
  document.getElementById('triggerPickerModal')?.classList.remove('hidden');
}

function closeTriggerPicker() {
  document.getElementById('triggerPickerModal')?.classList.add('hidden');
  showPickerStep('triggers');
}

async function openPickerMediaStep() {
  showPickerStep('media');
  const grid = document.getElementById('pickerMediaGrid');
  if (!grid) return;
  const accId = state.selectedAccountId;
  if (!accId) {
    grid.innerHTML = `<div class="empty-state" style="grid-column:1 / -1;">Connect an Instagram account first.</div>`;
    return;
  }

  let cached = state.igMediaCache[accId];
  if (!cached || !Array.isArray(cached.media)) {
    grid.innerHTML = `<div class="empty-state" style="grid-column:1 / -1;">Loading your Instagram posts &amp; Reels…</div>`;
    try {
      const res = await api(`/api/accounts/${encodeURIComponent(accId)}/media?limit=12`);
      cached = { media: res.media || [], warning: res.warning || null };
      state.igMediaCache[accId] = cached;
      saveDashCache();
    } catch (err) {
      grid.innerHTML = `<div class="empty-state" style="grid-column:1 / -1;">${esc(err.message)}</div>`;
      return;
    }
  }

  const items = cached.media || [];
  if (items.length === 0) {
    grid.innerHTML = `<div class="empty-state" style="grid-column:1 / -1;">No posts or Reels found yet. You can still choose <strong>All Posts &amp; Reels</strong> above.</div>`;
    return;
  }

  grid.innerHTML = items
    .map((m) => {
      const cap = (m.caption || '').trim() || `Post ${m.id.slice(-6)}`;
      const isReel = m.mediaType === 'VIDEO' || m.productType === 'REELS';
      const thumb = m.thumbnailUrl || m.mediaUrl || '';
      const isAuto = state.rules.some((r) => r.isActive && r.targetMediaId === m.id);
      return `<button type="button" class="picker-media-tile" data-picker-media="${esc(m.id)}">
        <div class="picker-media-thumb">
          ${thumb ? `<img src="${esc(thumb)}" alt="" loading="lazy" referrerpolicy="no-referrer" />` : `<span class="muted">${isReel ? 'REEL' : 'POST'}</span>`}
          <span class="media-tile-badge ${isReel ? 'is-short' : ''}">${isReel ? 'REEL' : 'POST'}</span>
          ${isAuto ? `<span class="yt-gal-status is-on">Active</span>` : ''}
        </div>
        <span class="picker-media-cap">${esc(cap)}</span>
      </button>`;
    })
    .join('');

  grid.querySelectorAll('[data-picker-media]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mediaId = btn.dataset.pickerMedia;
      const existing = state.rules.find((r) => r.targetMediaId === mediaId) || null;
      closeTriggerPicker();
      openBuilder('comment', existing, { targetMediaId: mediaId });
    });
  });
}

document.getElementById('openTriggerPickerBtn')?.addEventListener('click', () => {
  if (state.platform === 'youtube') {
    switchView('youtube');
    setTimeout(() => {
      const form = document.querySelector('[data-yt-add-rule]');
      if (form) {
        form.classList.remove('hidden');
        form.scrollIntoView({ behavior: 'smooth', block: 'start' });
        form.querySelector('[name="name"]')?.focus();
      } else {
        window.location.href = '/connect-youtube';
      }
    }, 120);
    return;
  }
  openTriggerPicker();
});

// Expandable sidebar groups + direct jumps (Instagram & YouTube)
document.getElementById('sbContentToggle')?.addEventListener('click', (e) => {
  const btn = e.currentTarget;
  const sub = document.getElementById('sbContentSub');
  const next = btn.getAttribute('aria-expanded') !== 'true';
  btn.setAttribute('aria-expanded', String(next));
  sub?.classList.toggle('hidden', !next);
});
document.getElementById('sbYtContentToggle')?.addEventListener('click', (e) => {
  const btn = e.currentTarget;
  const sub = document.getElementById('sbYtContentSub');
  const next = btn.getAttribute('aria-expanded') !== 'true';
  btn.setAttribute('aria-expanded', String(next));
  sub?.classList.toggle('hidden', !next);
});
document.getElementById('sbYtToolsToggle')?.addEventListener('click', (e) => {
  const btn = e.currentTarget;
  const sub = document.getElementById('sbYtToolsSub');
  const next = btn.getAttribute('aria-expanded') !== 'true';
  btn.setAttribute('aria-expanded', String(next));
  sub?.classList.toggle('hidden', !next);
});
window.switchView = switchView;
document.querySelectorAll('[data-jump-templates]').forEach((btn) => {
  btn.addEventListener('click', () => {
    switchView('rules');
    document.getElementById('ruleTemplatesGrid')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  });
});
function switchContentTab(tab) {
  const isPosts = tab !== 'stories';
  document.getElementById('contentPostsPane')?.classList.toggle('hidden', !isPosts);
  document.getElementById('contentStoriesPane')?.classList.toggle('hidden', isPosts);
  document.querySelectorAll('[data-content-jump]').forEach((b) => {
    b.classList.toggle('active', b.dataset.contentJump === (isPosts ? 'posts' : 'stories'));
  });
  syncDashboardUrl('content');
  if (!isPosts) void loadStoriesView(false);
}

document.querySelectorAll('[data-content-jump]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const tab = btn.dataset.contentJump;
    switchView('content');
    switchContentTab(tab);
  });
});
document.querySelectorAll('[data-yt-jump-cat]').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.ytContentCat = btn.dataset.ytJumpCat || 'video';
    switchView('ytcontent');
  });
});

async function loadYtContentGallery(force = false) {
  const grid = document.getElementById('ytContentGrid');
  if (!grid) return;
  const ch = (state.ytChannels || [])[0] || null;
  if (!ch) {
    grid.innerHTML = `<div class="empty-state" style="grid-column:1 / -1;">No YouTube channel connected yet. <a href="/connect-youtube" style="color:var(--accent);font-weight:700;">Connect YouTube &rarr;</a></div>`;
    return;
  }

  let cached = !force ? state.ytVideosCache[ch.id] : null;
  if (!cached) {
    grid.innerHTML = `<div class="empty-state" style="grid-column:1 / -1;">Loading your YouTube Videos, Shorts &amp; Lives…</div>`;
    try {
      const [vRes, detail] = await Promise.all([
        api(`/api/youtube/channels/${encodeURIComponent(ch.id)}/videos`),
        state.ytRulesByCh[ch.id] && !force
          ? Promise.resolve({ rules: state.ytRulesByCh[ch.id] })
          : api(`/api/youtube/channels/${encodeURIComponent(ch.id)}`).catch(() => ({ rules: [] })),
      ]);
      state.ytRulesByCh[ch.id] = detail.rules || [];
      cached = {
        videos: vRes.videos || [],
        grouped: vRes.grouped || null,
        warning: vRes.warning || null,
      };
      state.ytVideosCache[ch.id] = cached;
    } catch (err) {
      grid.innerHTML = `<div class="empty-state" style="grid-column:1 / -1;">${esc(err.message)}</div>`;
      return;
    }
  } else if (!state.ytRulesByCh[ch.id]) {
    try {
      const detail = await api(`/api/youtube/channels/${encodeURIComponent(ch.id)}`);
      state.ytRulesByCh[ch.id] = detail.rules || [];
    } catch {}
  }

  const all = cached.videos || [];
  const grp = cached.grouped || {
    videos: all.filter((v) => !v.isShort && !v.isLive),
    shorts: all.filter((v) => v.isShort),
    lives: all.filter((v) => v.isLive),
  };
  const cat = state.ytContentCat || 'video';
  const tabsWrap = document.getElementById('ytContentSubTabs');
  if (tabsWrap) {
    const labels = {
      video: `Videos (${grp.videos.length})`,
      short: `Shorts (${grp.shorts.length})`,
      live: `Lives (${grp.lives.length})`,
    };
    tabsWrap.querySelectorAll('[data-ytc-tab]').forEach((b) => {
      const k = b.dataset.ytcTab;
      b.textContent = labels[k] || k;
      b.classList.toggle('active', k === cat);
    });
  }

  const rules = state.ytRulesByCh[ch.id] || [];
  const targetedIds = new Set(rules.filter((r) => r.targetVideoId).map((r) => r.targetVideoId));
  const hasCatchAll = rules.some((r) => r.isActive && !r.targetVideoId);

  const list = cat === 'short' ? grp.shorts : cat === 'live' ? grp.lives : grp.videos;
  grid.classList.toggle('is-shorts', cat === 'short');

  if (list.length === 0) {
    grid.innerHTML = `<div class="empty-state" style="grid-column:1 / -1;">No ${cat === 'short' ? 'Shorts' : cat === 'live' ? 'Lives' : 'Videos'} found on this channel yet.</div>`;
    return;
  }

  grid.innerHTML = list
    .map((v) => {
      const badgeCls = v.isLive ? 'is-live' : v.isShort ? 'is-short' : '';
      const badgeLabel = v.isLive ? 'LIVE' : v.isShort ? 'SHORT' : 'VIDEO';
      const isAuto = targetedIds.has(v.id) || hasCatchAll;
      return `<article class="yt-gal-card ${cat === 'short' ? 'is-short' : ''}" data-ytc-setup="${esc(v.id)}" data-ytc-ch="${esc(ch.id)}" data-ytc-cat="${esc(cat)}" data-ytc-title="${esc(v.title)}">
        <div class="yt-gal-thumb">
          ${v.thumbnailUrl ? `<img src="${esc(v.thumbnailUrl)}" alt="" loading="lazy" referrerpolicy="no-referrer" />` : `<span class="muted">No image</span>`}
          <span class="media-tile-badge ${badgeCls}">${badgeLabel}</span>
          <span class="yt-gal-status ${isAuto ? 'is-on' : ''}">${isAuto ? 'Automated' : 'Not set'}</span>
        </div>
        <div class="yt-gal-body">
          <div class="yt-gal-title">${esc(v.title)}</div>
          <button type="button" class="btn btn-shimmer btn-sm" style="width:100%;">Set up Automation</button>
        </div>
      </article>`;
    })
    .join('');

  grid.querySelectorAll('[data-ytc-setup]').forEach((card) => {
    card.addEventListener('click', () => {
      const vid = card.dataset.ytcSetup;
      const chId = card.dataset.ytcCh;
      const c = card.dataset.ytcCat;
      const title = card.dataset.ytcTitle || vid;
      switchView('youtube');
      const openSetup = () => {
        const form = document.querySelector(`[data-yt-add-rule="${CSS.escape(chId)}"]`);
        if (!form) {
          setTimeout(openSetup, 140);
          return;
        }
        form.classList.remove('hidden');
        const catBtn = form.querySelector(`[data-yt-filter-tabs] [data-yt-cat="${c}"]`);
        if (catBtn) catBtn.click();
        const vidInput = form.querySelector('[name="targetVideoId"]');
        if (vidInput) {
          vidInput.value = vid;
          const details = vidInput.closest('details');
          if (details) details.open = true;
        }
        setTimeout(() => {
          form.querySelectorAll('[data-pick-yt]').forEach((t) => {
            t.classList.toggle('is-selected', t.dataset.pickYt === vid);
          });
        }, 120);
        const nameInput = form.querySelector('[name="name"]');
        if (nameInput && !nameInput.value) {
          nameInput.value = `Reply: ${title.slice(0, 26)}`;
        }
        form.scrollIntoView({ behavior: 'smooth', block: 'start' });
        form.querySelector('[name="keywords"]')?.focus();
        toast(`Selected "${title.slice(0, 32)}" — finish setting up your rule.`);
      };
      setTimeout(openSetup, 120);
    });
  });
}

document.querySelectorAll('#ytContentSubTabs [data-ytc-tab]').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.ytContentCat = btn.dataset.ytcTab;
    syncDashboardUrl('ytcontent');
    void loadYtContentGallery(false);
  });
});
document.getElementById('refreshYtContentBtn')?.addEventListener('click', () => {
  void loadYtContentGallery(true);
});
document.getElementById('closeTriggerPickerBtn')?.addEventListener('click', closeTriggerPicker);
document.getElementById('triggerPickerModal')?.addEventListener('click', (e) => {
  if (e.target.id === 'triggerPickerModal') closeTriggerPicker();
});
document.getElementById('pickerBrowseTemplatesBtn')?.addEventListener('click', () => {
  closeTriggerPicker();
  switchView('templates');
});
document.getElementById('pickerBackBtn')?.addEventListener('click', () => showPickerStep('triggers'));
document.getElementById('pickerAllPostsBtn')?.addEventListener('click', () => {
  closeTriggerPicker();
  openBuilder('comment', null, { targetMediaId: '' });
});
document.querySelectorAll('[data-start-mode]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const mode = btn.dataset.startMode;
    if (mode === 'comment') {
      void openPickerMediaStep();
      return;
    }
    closeTriggerPicker();
    openBuilder(mode, null);
  });
});

// Home "Today's actions" IG Post/Reel Carousel (matches CreatorFlow Image 1!)
function renderHomePostsCarousel(items, warning) {
  const box = document.getElementById('homePostsCarousel');
  const sub = document.getElementById('homeActionsSub');
  if (!box) return;
  const handle = state.selectedAccount?.username || 'account';
  const av = handle.slice(0, 2).toUpperCase();

  if (!state.selectedAccountId) {
    if (sub) sub.textContent = 'Connect an Instagram account to see your recent posts & Reels.';
    box.innerHTML = `<div class="empty-state" style="width:100%;">Connect Instagram to load your posts &amp; Reels.</div>`;
    return;
  }
  if (!items || items.length === 0) {
    if (sub) sub.textContent = warning ? `Could not load posts (${warning})` : 'No recent Instagram posts found.';
    box.innerHTML = `<div class="empty-state" style="width:100%;">${warning ? esc(warning) : 'No Instagram posts or Reels found yet.'}</div>`;
    return;
  }

  const unautomated = items.filter((m) => !state.rules.some((r) => r.isActive && r.targetMediaId === m.id)).length;
  if (sub) {
    sub.textContent =
      unautomated > 0
        ? `${unautomated} recent post${unautomated === 1 ? '' : 's'} don't have an automation yet.`
        : 'All recent posts have active automations!';
  }

  box.innerHTML = items
    .map((m) => {
      const cap = (m.caption || '').trim() || `Post ${m.id.slice(-6)}`;
      const isAuto = state.rules.some((r) => r.isActive && r.targetMediaId === m.id);
      const isVideo = m.mediaType === 'VIDEO' || m.productType === 'REELS';
      const ago = m.timestamp ? formatRelativeTime(Date.parse(m.timestamp)).toUpperCase() : '';
      const thumb = m.thumbnailUrl
        ? `<img src="${esc(m.thumbnailUrl)}" alt="${esc(cap.slice(0, 40))}" loading="lazy" />`
        : '';
      const likes = typeof m.likeCount === 'number' ? m.likeCount : '';
      const cmts = typeof m.commentsCount === 'number' ? m.commentsCount : 0;
      return `<div class="cf-home-post-card">
        <div class="cf-home-post-head">
          <span class="row" style="gap:7px;min-width:0;">
            <span class="cf-ig-mini-av">${esc(av)}</span>
            <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(handle)}</span>
          </span>
          <span style="opacity:0.6;">&bull;&bull;&bull;</span>
        </div>
        <div class="cf-home-post-thumb">
          ${thumb}
          ${isVideo ? '<span class="cf-play-badge">&#9654;</span>' : ''}
        </div>
        <div class="cf-home-post-body">
          <div class="cf-home-post-icons">
            <span class="stat">&#9825;${likes !== '' ? ` ${likes}` : ''}</span>
            <span>&#9711;</span>
            <span>&#10148;</span>
            <span style="margin-left:auto;">&#9734;</span>
          </div>
          <div class="cf-home-post-cap"><strong>${esc(handle)}</strong> ${esc(cap)}</div>
          ${cmts > 0 ? `<div class="cf-home-post-meta">View all ${cmts} comment${cmts === 1 ? '' : 's'}</div>` : ''}
          <div class="cf-home-post-meta" style="font-size:0.62rem;text-transform:uppercase;">${esc(ago)}</div>
          <button type="button" class="cf-home-setup-btn ${isAuto ? 'is-auto' : ''}" data-home-setup-media="${esc(m.id)}">
            ${isAuto ? 'Edit Automation' : 'Set up Automation'}
          </button>
        </div>
      </div>`;
    })
    .join('');

  box.querySelectorAll('[data-home-setup-media]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mediaId = btn.dataset.homeSetupMedia;
      const existing = state.rules.find((r) => r.targetMediaId === mediaId) || null;
      openBuilder('comment', existing, { targetMediaId: mediaId });
    });
  });
}

async function loadHomePostsCarousel(force = false) {
  const accId = state.selectedAccountId;
  if (!accId) {
    renderHomePostsCarousel([], null);
    return;
  }
  if (!force && state.igMediaCache[accId]) {
    renderHomePostsCarousel(state.igMediaCache[accId].media, state.igMediaCache[accId].warning);
    return;
  }
  try {
    const res = await api(`/api/accounts/${encodeURIComponent(accId)}/media?limit=12`);
    state.igMediaCache[accId] = { media: res.media || [], warning: res.warning || null };
    saveDashCache();
    renderHomePostsCarousel(state.igMediaCache[accId].media, state.igMediaCache[accId].warning);
  } catch (err) {
    renderHomePostsCarousel([], err.message);
  }
}

document.getElementById('homeRefreshPostsBtn')?.addEventListener('click', () => void loadHomePostsCarousel(true));
document.getElementById('homeViewAllPostsBtn')?.addEventListener('click', () => switchView('content'));
document.querySelectorAll('[data-home-mode]').forEach((btn) => {
  btn.addEventListener('click', () => openBuilder(btn.dataset.homeMode, null));
});

/* My Content View (Posts & Reels + Stories) */
function renderContentView(items, warning) {
  const carousel = document.getElementById('contentCarousel');
  const tableWrap = document.getElementById('contentTableWrap');
  if (!carousel) return;

  const handle = state.selectedAccount?.username || 'account';
  const av = handle.slice(0, 2).toUpperCase();

  if (!items || items.length === 0) {
    const msg = warning
      ? `Could not load Instagram content (${esc(warning)}).`
      : 'No Instagram posts or Reels found yet.';
    carousel.innerHTML = `<div class="empty-state" style="width:100%;">${msg}</div>`;
    if (tableWrap) tableWrap.innerHTML = `<div style="padding:18px;"><div class="empty-state">${msg}</div></div>`;
    return;
  }

  carousel.innerHTML = items
    .map((m) => {
      const cap = (m.caption || '').trim() || `Post ${m.id.slice(-6)}`;
      const isAuto = state.rules.some((r) => r.isActive && r.targetMediaId === m.id);
      const dateStr = m.timestamp ? formatRelativeTime(Date.parse(m.timestamp)) : '';
      const thumb = m.thumbnailUrl
        ? `<img src="${esc(m.thumbnailUrl)}" alt="${esc(cap.slice(0, 40))}" loading="lazy" />`
        : '';
      return `<div class="cf-post-card">
        <div class="cf-post-head">
          <span class="cf-ig-mini-av">${esc(av)}</span>
          <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(handle)}</span>
        </div>
        <div class="cf-post-thumb">${thumb}</div>
        <div class="cf-post-body">
          <div class="row" style="gap:10px;font-size:0.86rem;color:#fff;">
            <span>&#9825;</span><span>&#9711;</span><span>&#10148;</span><span style="margin-left:auto;">&#9734;</span>
          </div>
          <div class="cf-post-cap"><strong>${esc(handle)}</strong> ${esc(cap)}</div>
          <div style="font-size:0.62rem;color:rgba(255,255,255,0.5);text-transform:uppercase;">${esc(dateStr)}</div>
          <button type="button" class="btn-sm ${isAuto ? 'btn-primary' : ''}" data-setup-media="${esc(m.id)}" style="width:100%;margin-top:auto;">
            ${isAuto ? 'Edit Automation' : 'Set up Automation'}
          </button>
        </div>
      </div>`;
    })
    .join('');

  if (tableWrap) {
    tableWrap.innerHTML = `<table class="cf-table">
    <thead>
      <tr>
        <th>Post</th>
        <th>Type</th>
        <th>Status</th>
        <th style="text-align:right;">Action</th>
      </tr>
    </thead>
    <tbody>
      ${items
        .map((m) => {
          const cap = (m.caption || '').trim() || `Post ${m.id.slice(-6)}`;
          const isAuto = state.rules.some((r) => r.isActive && r.targetMediaId === m.id);
          const typeLabel = m.productType === 'REELS' ? 'REEL' : m.mediaType === 'VIDEO' ? 'VIDEO' : 'POST';
          const dateStr = m.timestamp ? formatRelativeTime(Date.parse(m.timestamp)) : '';
          return `<tr>
            <td>
              <div class="row" style="gap:12px;">
                ${m.thumbnailUrl ? `<img class="cf-row-thumb" src="${esc(m.thumbnailUrl)}" alt="" loading="lazy" />` : `<div class="cf-row-thumb"></div>`}
                <div style="min-width:0;max-width:420px;">
                  <div style="font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(cap)}</div>
                  <div class="muted" style="font-size:0.74rem;">${esc(dateStr)}</div>
                </div>
              </div>
            </td>
            <td><span class="badge">${typeLabel}</span></td>
            <td><span class="badge ${isAuto ? 'good' : ''}">${isAuto ? 'Automated' : 'Not Automated'}</span></td>
            <td style="text-align:right;">
              <button type="button" class="btn-primary btn-sm" data-setup-media="${esc(m.id)}">
                ${isAuto ? 'Edit' : 'Set up Automation'}
              </button>
            </td>
          </tr>`;
        })
        .join('')}
    </tbody>
  </table>`;
  }

  const bindSetup = (root) => {
    if (!root) return;
    root.querySelectorAll('[data-setup-media]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mediaId = btn.dataset.setupMedia;
        const existing = state.rules.find((r) => r.targetMediaId === mediaId) || null;
        openBuilder('comment', existing, { targetMediaId: mediaId });
      });
    });
  };
  bindSetup(carousel);
  bindSetup(tableWrap);
}

function renderStoriesView(stories, warning) {
  const grid = document.getElementById('contentStoriesGrid');
  const emptyCard = document.getElementById('contentStoriesEmpty');
  const emptySub = document.getElementById('contentStoriesEmptySub');
  const rulesList = document.getElementById('contentStoriesRulesList');
  const rulesCount = document.getElementById('contentStoriesRulesCount');

  const storyRules = (state.rules || []).filter(
    (r) => Array.isArray(r.channels) && r.channels.includes('mention')
  );
  if (rulesCount) rulesCount.textContent = String(storyRules.length);
  if (rulesList) {
    if (storyRules.length === 0) {
      rulesList.innerHTML = `<div class="muted" style="font-size:0.84rem;padding:8px 2px;">No story rules yet. Click <strong>+ New Story Rule</strong> to auto-reply whenever someone replies to or mentions your Story.</div>`;
    } else {
      rulesList.innerHTML = storyRules
        .map(
          (r) => `<div class="rule-card" style="padding:14px 16px;">
            <div class="row" style="justify-content:space-between;gap:10px;flex-wrap:wrap;">
              <div class="row" style="gap:8px;flex-wrap:wrap;align-items:center;">
                <strong>${esc(r.name)}</strong>
                <span class="badge ${r.isActive ? 'good' : 'warn'}">${r.isActive ? 'Active' : 'Paused'}</span>
                <span class="badge">${r.targetMediaId ? 'Specific Story' : 'All Stories'}</span>
              </div>
              <button type="button" class="btn-ghost btn-sm" data-edit-story-rule="${esc(r.id)}">Edit</button>
            </div>
            <div class="chip-row" style="margin-top:8px;">${r.keywords.map((k) => `<span class="kw-chip mono">${esc(k === '.*' ? 'Any reply' : k)}</span>`).join('')}</div>
            <div class="rule-reply-preview" style="margin-top:8px;">${esc(r.replyText)}</div>
          </div>`
        )
        .join('');
      rulesList.querySelectorAll('[data-edit-story-rule]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const rule = state.rules.find((r) => r.id === btn.dataset.editStoryRule) || null;
          openBuilder('mention', rule);
        });
      });
    }
  }

  if (!grid || !emptyCard) return;
  if (!stories || stories.length === 0) {
    grid.classList.add('hidden');
    grid.innerHTML = '';
    emptyCard.classList.remove('hidden');
    if (emptySub) {
      emptySub.textContent = warning
        ? `Could not load active stories (${warning}). You can still create a Story Reply & Mention rule right now!`
        : 'Instagram only shares active stories from the last 24 hours. You can still set up a Story Reply & Mention automation right now!';
    }
    return;
  }

  emptyCard.classList.add('hidden');
  grid.classList.remove('hidden');
  grid.innerHTML = stories
    .map((s) => {
      const isAuto = storyRules.some((r) => r.isActive && (!r.targetMediaId || r.targetMediaId === s.id));
      const ago = s.timestamp ? formatRelativeTime(Date.parse(s.timestamp)) : 'Active Story';
      const thumb = s.thumbnailUrl
        ? `<img src="${esc(s.thumbnailUrl)}" alt="Instagram Story" loading="lazy" />`
        : '';
      return `<div class="cf-story-card">
        <div class="cf-story-thumb">
          ${thumb}
          ${s.mediaType === 'VIDEO' ? '<span class="cf-play-badge">&#9654;</span>' : ''}
          <span class="cf-story-age">${esc(ago)}</span>
        </div>
        <div class="cf-story-body">
          <button type="button" class="cf-home-setup-btn ${isAuto ? 'is-auto' : ''}" data-setup-story-id="${esc(s.id)}">
            ${isAuto ? 'Edit Automation' : 'Set up Automation'}
          </button>
        </div>
      </div>`;
    })
    .join('');

  grid.querySelectorAll('[data-setup-story-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const storyId = btn.dataset.setupStoryId;
      const existing = storyRules.find((r) => r.targetMediaId === storyId) || null;
      openBuilder('mention', existing, { targetMediaId: storyId });
    });
  });
}

async function loadStoriesView(force = false) {
  const accId = state.selectedAccountId;
  if (!accId) {
    renderStoriesView([], 'Select an Instagram account first');
    return;
  }
  state.igStoriesCache = state.igStoriesCache || {};
  if (!force && state.igStoriesCache[accId]) {
    renderStoriesView(state.igStoriesCache[accId].stories, state.igStoriesCache[accId].warning);
    return;
  }
  try {
    const res = await api(`/api/accounts/${encodeURIComponent(accId)}/stories`);
    state.igStoriesCache[accId] = { stories: res.stories || [], warning: res.warning || null };
    saveDashCache();
    renderStoriesView(state.igStoriesCache[accId].stories, state.igStoriesCache[accId].warning);
  } catch (err) {
    renderStoriesView([], err.message);
  }
}

async function loadContentView(force = false) {
  const accId = state.selectedAccountId;
  if (!accId) {
    renderContentView([], 'Select an Instagram account first');
    renderStoriesView([], 'Select an Instagram account first');
    return;
  }
  const storiesVisible = !document.getElementById('contentStoriesPane')?.classList.contains('hidden');
  if (storiesVisible || force) {
    void loadStoriesView(force);
  }
  if (!force && state.igMediaCache[accId]) {
    renderContentView(state.igMediaCache[accId].media, state.igMediaCache[accId].warning);
    return;
  }
  try {
    const res = await api(`/api/accounts/${encodeURIComponent(accId)}/media?limit=18`);
    state.igMediaCache[accId] = { media: res.media || [], warning: res.warning || null };
    saveDashCache();
    renderContentView(state.igMediaCache[accId].media, state.igMediaCache[accId].warning);
  } catch (err) {
    renderContentView([], err.message);
  }
}

document.getElementById('refreshContentBtn')?.addEventListener('click', () => void loadContentView(true));
document.getElementById('setupStoryAutoBtn')?.addEventListener('click', () => openBuilder('mention', null));
document.getElementById('setupStoryAutoHeaderBtn')?.addEventListener('click', () => openBuilder('mention', null));

/* Split-Screen Live Phone Builder */
let builderReturnView = 'rules';
let builderPreviewMode = 'dm';

function setBuilderPreviewMode(mode) {
  builderPreviewMode = mode;
  document.querySelectorAll('#builderPreviewTabs .tab-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.prevMode === mode);
  });
  document.getElementById('cfPrevPost')?.classList.toggle('hidden', mode !== 'post');
  document.getElementById('cfPrevStory')?.classList.toggle('hidden', mode !== 'story');
  document.getElementById('cfPrevDm')?.classList.toggle('hidden', mode !== 'dm');
}

document.querySelectorAll('#builderPreviewTabs .tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => setBuilderPreviewMode(btn.dataset.prevMode));
});

function addBuilderQrRow(title = '', payload = '', url = '') {
  const box = document.getElementById('builderQrContainer');
  if (!box) return;
  if (box.children.length >= 13) {
    toast('Instagram supports up to 13 buttons.', 'bad');
    return;
  }
  const row = document.createElement('div');
  row.className = 'row';
  row.style.gap = '6px';
  row.style.flexWrap = 'wrap';
  row.innerHTML = `
    <input class="input b-qr-title" placeholder="Button label (max 20)" maxlength="20" value="${esc(title)}" style="flex:1;min-width:110px;" />
    <input class="input b-qr-url" placeholder="https://link (optional URL)" value="${esc(url)}" style="flex:1.4;min-width:150px;" />
    <input class="input b-qr-payload" placeholder="Trigger payload" value="${esc(payload)}" style="flex:1;min-width:100px;" />
    <button type="button" class="btn-danger btn-sm">&times;</button>
  `;
  row.querySelector('input.b-qr-title').addEventListener('input', updateBuilderPreview);
  row.querySelector('input.b-qr-url').addEventListener('input', updateBuilderPreview);
  row.querySelector('button').onclick = () => {
    row.remove();
    updateBuilderPreview();
  };
  box.appendChild(row);
  updateBuilderPreview();
}

function renderBuilderMiniPicker(items, kind = 'post') {
  const box = document.getElementById('builderMediaPicker');
  const label = document.getElementById('builderSelectedMediaLabel');
  if (!box) return;
  const isStory = kind === 'story';
  const curId = (document.getElementById('builderTargetMediaId')?.value || '').trim();
  const checkSvg = '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12 5 5L20 7"/></svg>';
  if (!items || items.length === 0) {
    box.innerHTML = isStory
      ? `<div class="muted" style="grid-column:span 3;font-size:0.74rem;padding:6px;">No active stories in the last 24h. Post a Story or toggle &ldquo;Any story&rdquo; to cover all Stories.</div>`
      : `<div class="muted" style="grid-column:span 3;font-size:0.74rem;padding:6px;">No posts found yet. Click Refresh or toggle Any post.</div>`;
    if (label) label.textContent = isStory ? 'No active stories right now' : 'Click a post or reel above';
    return;
  }
  box.innerHTML = items
    .map((m) => {
      const sel = curId === m.id;
      const thumb = m.thumbnailUrl
        ? `<img src="${esc(m.thumbnailUrl)}" alt="" loading="lazy" />`
        : `<span class="muted" style="font-size:0.65rem;">${isStory ? 'Story' : 'Post'}</span>`;
      const tileTitle = isStory
        ? (m.timestamp ? `Story · ${formatRelativeTime(Date.parse(m.timestamp))}` : m.id)
        : (m.caption || m.id);
      return `<button type="button" class="media-tile ${sel ? 'is-selected' : ''}" data-b-pick="${esc(m.id)}" title="${esc(tileTitle)}">
        <div class="media-tile-thumb ig">${thumb}<span class="media-tile-check">${checkSvg}</span></div>
      </button>`;
    })
    .join('');

  if (label) {
    const found = items.find((m) => m.id === curId);
    label.textContent = found
      ? isStory
        ? `Selected story (${found.timestamp ? formatRelativeTime(Date.parse(found.timestamp)) : found.id.slice(-6)})`
        : `Selected: ${(found.caption || found.id).slice(0, 34)}`
      : isStory
        ? 'Click an active story above'
        : 'Click a post or reel above';
  }

    box.querySelectorAll('[data-b-pick]').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.getElementById('builderTargetMediaId').value = btn.dataset.bPick;
      document.getElementById('builderSpecificPostToggle').checked = true;
      document.getElementById('builderAnyPostToggle').checked = false;
      renderBuilderMiniPicker(items, kind);
      updateBuilderPreview();
      syncDashboardUrl('builder');
      saveBuilderDraft();
    });
  });
}

async function loadBuilderMedia(force = false) {
  const accId = state.selectedAccountId;
  if (!accId) return;
  const mode = document.getElementById('builderModeInput')?.value || 'dm';
  if (mode === 'mention') {
    state.igStoriesCache = state.igStoriesCache || {};
    if (!force && state.igStoriesCache[accId]) {
      renderBuilderMiniPicker(state.igStoriesCache[accId].stories, 'story');
      updateBuilderPreview();
      return;
    }
    try {
      const res = await api(`/api/accounts/${encodeURIComponent(accId)}/stories`);
      state.igStoriesCache[accId] = { stories: res.stories || [], warning: res.warning || null };
      renderBuilderMiniPicker(state.igStoriesCache[accId].stories, 'story');
      updateBuilderPreview();
    } catch {
      renderBuilderMiniPicker([], 'story');
    }
    return;
  }
  if (!force && state.igMediaCache[accId]) {
    renderBuilderMiniPicker(state.igMediaCache[accId].media, 'post');
    updateBuilderPreview();
    return;
  }
  try {
    const res = await api(`/api/accounts/${encodeURIComponent(accId)}/media?limit=18`);
    state.igMediaCache[accId] = { media: res.media || [], warning: res.warning || null };
    renderBuilderMiniPicker(state.igMediaCache[accId].media, 'post');
    updateBuilderPreview();
  } catch {
    renderBuilderMiniPicker([], 'post');
  }
}

function updateBuilderPreview() {
  const handle = state.selectedAccount?.username || 'account';
  const av = handle.slice(0, 2).toUpperCase();
  const mode = document.getElementById('builderModeInput')?.value || 'dm';
  const anyWord = Boolean(document.getElementById('builderAnyWordToggle')?.checked);
  const kws = (document.getElementById('builderKeywordsInput')?.value || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const firstKw = anyWord ? 'Hey!' : (kws[0] || 'LINK').toUpperCase();
  const replyRaw = document.getElementById('builderReplyInput')?.value || '';
  const replyText = replyRaw
    ? replyRaw.replace(/\{\{\s*username\s*\}\}/gi, handle).replace(/\{\{\s*keyword\s*\}\}/gi, kws[0] || 'link')
    : 'Set up a message on the right to preview it here.';
  const followOn = Boolean(document.getElementById('builderFollowGateToggle')?.checked);
  const followPrompt =
    (document.getElementById('builderFollowPromptInput')?.value || '').trim() ||
    `Hey! Follow @${handle} first, then tap the button below to unlock your reply.`;
  const pubOn = mode === 'comment' && Boolean(document.getElementById('builderPublicReplyToggle')?.checked);
  const pubText = (document.getElementById('builderPublicReplyInput')?.value || '').trim();
  const targetMediaId = (document.getElementById('builderTargetMediaId')?.value || '').trim();

  // Character counter
  const counter = document.getElementById('builderCharCount');
  if (counter) counter.textContent = `${replyRaw.length}/1000`;
  saveBuilderDraft();

  // Suggested keyword active highlight
  const kwLower = new Set(kws.map((k) => k.toLowerCase()));
  document.querySelectorAll('[data-sug-kw]').forEach((btn) => {
    btn.classList.toggle('active', kwLower.has(btn.dataset.sugKw));
  });

  // Handles & avatars
  ['cfPrevPostAv', 'cfPrevStoryAv', 'cfPrevDmAv'].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.textContent = av;
  });
  const pt = document.getElementById('cfPrevPostHandleTop');
  if (pt) pt.textContent = handle;
  ['cfPrevPostHandle', 'cfPrevStoryHandle', 'cfPrevDmHandle'].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.textContent = `@${handle}`;
  });

  // DM Preview
  const trig = document.getElementById('cfPrevDmTrigger');
  if (trig) trig.textContent = firstKw;
  const gate = document.getElementById('cfPrevDmGate');
  if (gate) {
    gate.style.display = followOn ? 'block' : 'none';
    gate.textContent = followPrompt.replace(/\{\{\s*username\s*\}\}/gi, handle) + '\n[Followed! Unlock]';
  }
  const rep = document.getElementById('cfPrevDmReply');
  if (rep) rep.textContent = replyText;
  const qrs = Array.from(document.querySelectorAll('#builderQrContainer .row'))
    .map((r) => ({
      title: (r.querySelector('.b-qr-title')?.value || '').trim(),
      url: (r.querySelector('.b-qr-url')?.value || '').trim(),
    }))
    .filter((q) => q.title.length > 0);
  const qrBox = document.getElementById('cfPrevDmQrs');
  if (qrBox) {
    qrBox.innerHTML = qrs
      .map((q) =>
        q.url
          ? `<span class="cf-dm-qr-pill is-link">${esc(q.title)} &nearr;</span>`
          : `<span class="cf-dm-qr-pill">${esc(q.title)}</span>`
      )
      .join('');
  }

  // Post Preview
  const mediaList = state.igMediaCache[state.selectedAccountId]?.media || [];
  const selMedia = mediaList.find((m) => m.id === targetMediaId) || mediaList[0] || null;
  const mediaBox = document.getElementById('cfPrevPostMedia');
  if (mediaBox) {
    mediaBox.innerHTML = selMedia?.thumbnailUrl
      ? `<img src="${esc(selMedia.thumbnailUrl)}" alt="" />`
      : `<div class="cf-ig-media-empty">Select a post or reel &rarr;</div>`;
  }
  const capEl = document.getElementById('cfPrevPostCaption');
  if (capEl) {
    const capTxt = selMedia?.caption || `Comment "${kws[0] || 'LINK'}" to get the details in your DM!`;
    capEl.innerHTML = `<strong>@${esc(handle)}</strong> ${esc(capTxt)}`;
  }
  const pubBox = document.getElementById('cfPrevPublicReplyBox');
  if (pubBox) {
    pubBox.classList.toggle('hidden', !pubOn || !pubText);
    pubBox.textContent = pubText ? `Auto-reply: ${pubText}` : '';
  }

  // Story Preview
  const storyInp = document.getElementById('cfPrevStoryInput');
  if (storyInp) storyInp.textContent = anyWord ? 'Any reply triggers DM...' : `Reply "${kws[0] || 'LINK'}"...`;
}

function openBuilder(mode = 'dm', existing = null, opts = {}) {
  if (!state.selectedAccountId) {
    toast('Connect or select an Instagram account first.', 'bad');
    return;
  }
  if (state.activeView !== 'builder') builderReturnView = state.activeView;

  document.getElementById('builderModeInput').value = mode;
  document.getElementById('builderEditRuleId').value = existing ? existing.id : '';

  const tpl = opts.template ? RULE_TEMPLATES[opts.template] : null;
  const defaultNames = {
    comment: 'Reel / Post Comment Automation',
    mention: 'Story Reply Automation',
    dm: 'Auto DM',
  };
  document.getElementById('builderNameInput').value =
    existing?.name || tpl?.name || defaultNames[mode] || 'New Automation';

  // Step visibility & numbering
  const isComment = mode === 'comment';
  const isStory = mode === 'mention';
  const hasTargetPicker = isComment || isStory;
  document.getElementById('cfStepTarget').classList.toggle('hidden', !hasTargetPicker);
  document.getElementById('builderPublicReplyBox').classList.toggle('hidden', !isComment);
  const step1Title = document.getElementById('cfStep1Title');
  const stepSpecLbl = document.getElementById('cfStepSpecificLabel');
  const stepAnyLbl = document.getElementById('cfStepAnyLabel');
  if (step1Title) step1Title.textContent = isStory ? 'When someone replies to' : 'When a user comments on';
  if (stepSpecLbl) stepSpecLbl.textContent = isStory ? 'A specific active story' : 'A specific post or reel';
  if (stepAnyLbl) stepAnyLbl.textContent = isStory ? 'Any story (or mention)' : 'Any post or reel';
  document.getElementById('cfStepNumKw').textContent = hasTargetPicker ? '2' : '1';
  document.getElementById('cfStepNumGate').textContent = hasTargetPicker ? '3' : '2';
  document.getElementById('cfStepNumReply').textContent = hasTargetPicker ? '4' : '3';
  document.getElementById('cfStepKwTitle').textContent = isComment
    ? 'And his/her comment has'
    : isStory
      ? 'And his/her story reply has'
      : 'When someone DMs you with';

  // Target media
  const targetId = existing?.targetMediaId || opts.targetMediaId || '';
  document.getElementById('builderTargetMediaId').value = targetId;
  const specPost = Boolean(targetId);
  document.getElementById('builderSpecificPostToggle').checked = specPost;
  document.getElementById('builderAnyPostToggle').checked = !specPost;
  document.getElementById('builderMediaPickWrap').classList.toggle('hidden', !specPost);

  // Keywords vs Any word
  const isAnyWord = Boolean(
    existing && existing.matchType === 'regex' && existing.keywords.length === 1 && existing.keywords[0] === '.*'
  );
  document.getElementById('builderAnyWordToggle').checked = isAnyWord;
  document.getElementById('builderSpecificKwToggle').checked = !isAnyWord;
  document.getElementById('builderKwWrap').classList.toggle('hidden', isAnyWord);
  document.getElementById('builderKeywordsInput').value = isAnyWord
    ? ''
    : existing
      ? existing.keywords.join(', ')
      : tpl
        ? tpl.keywords
        : '';

  // Public comment reply (ON by default for new Instagram Comment rules, editable!)
  const defaultPub = isComment && !existing ? 'Check your DMs! Just sent it over 👋' : '';
  const pubVal = existing?.publicReplyText || tpl?.publicReplyText || defaultPub;
  const pubOn = Boolean(pubVal);
  document.getElementById('builderPublicReplyToggle').checked = pubOn;
  document.getElementById('builderPublicReplyInput').value = pubVal;
  document.getElementById('builderPublicReplyWrap')?.classList.toggle('hidden', !pubOn);

  // Follow Gate
  const fgOn = Boolean(existing?.requireFollow);
  document.getElementById('builderFollowGateToggle').checked = fgOn;
  document.getElementById('builderFollowPromptWrap').classList.toggle('hidden', !fgOn);
  document.getElementById('builderFollowPromptInput').value = existing?.followPromptText || '';

  // Reply & Advanced
  document.getElementById('builderReplyInput').value = existing?.replyText || tpl?.replyText || '';
  document.getElementById('builderMatchType').value =
    existing && !isAnyWord ? existing.matchType : 'contains';
  document.getElementById('builderPriorityInput').value = String(existing?.priority ?? tpl?.priority ?? 50);
  document.getElementById('builderCaseSensitive').checked = Boolean(existing?.caseSensitive);

  // Quick Replies
  const qrBox = document.getElementById('builderQrContainer');
  qrBox.innerHTML = '';
  for (const qr of existing?.quickReplies || tpl?.quickReplies || []) {
    addBuilderQrRow(qr.title, qr.payload, qr.url || '');
  }

  switchView('builder');
  setBuilderPreviewMode(isComment ? 'post' : isStory ? 'story' : 'dm');
  if (isComment || isStory) void loadBuilderMedia(false);
  updateBuilderPreview();
  saveBuilderDraft();
}

async function saveBuilderRule(isActive) {
  if (!state.selectedAccountId) return;
  const mode = document.getElementById('builderModeInput').value || 'dm';
  const editId = document.getElementById('builderEditRuleId').value;
  const name = document.getElementById('builderNameInput').value.trim() || 'Untitled Automation';
  const anyWord = document.getElementById('builderAnyWordToggle').checked;
  const rawKws = document.getElementById('builderKeywordsInput').value.trim();
  const matchType = anyWord ? 'regex' : document.getElementById('builderMatchType').value;
  const keywords = anyWord ? '.*' : rawKws;
  const replyText = document.getElementById('builderReplyInput').value.trim();

  if (!keywords) {
    toast('Add at least one keyword or toggle "Any word" ON.', 'bad');
    return;
  }
  if (!replyText) {
    toast('Write a DM reply message before saving.', 'bad');
    return;
  }

  const specPost =
    (mode === 'comment' || mode === 'mention') &&
    document.getElementById('builderSpecificPostToggle').checked;
  const targetMediaId = specPost ? document.getElementById('builderTargetMediaId').value.trim() : '';
  const pubOn = mode === 'comment' && document.getElementById('builderPublicReplyToggle').checked;
  const publicReplyText = pubOn ? document.getElementById('builderPublicReplyInput').value.trim() : '';
  const requireFollow = document.getElementById('builderFollowGateToggle').checked;
  const followPromptText = requireFollow
    ? document.getElementById('builderFollowPromptInput').value.trim()
    : '';
  const quickReplies = Array.from(document.querySelectorAll('#builderQrContainer .row'))
    .map((r) => {
      const title = r.querySelector('.b-qr-title').value.trim();
      const payload = r.querySelector('.b-qr-payload').value.trim() || title;
      const url = (r.querySelector('.b-qr-url')?.value || '').trim();
      return url ? { title, payload, url } : { title, payload };
    })
    .filter((q) => q.title.length > 0);

  const payload = {
    name,
    matchType,
    keywords,
    replyText,
    publicReplyText,
    targetMediaId,
    channels: [mode],
    requireFollow,
    followPromptText,
    priority: Number(document.getElementById('builderPriorityInput').value) || 50,
    caseSensitive: document.getElementById('builderCaseSensitive').checked,
    isActive,
    quickReplies,
  };

  try {
    if (editId) {
      await api(`/api/accounts/${encodeURIComponent(state.selectedAccountId)}/rules/${encodeURIComponent(editId)}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
    } else {
      await api(`/api/accounts/${encodeURIComponent(state.selectedAccountId)}/rules`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    }
    toast(isActive ? 'Automation started!' : 'Draft saved.');
    clearBuilderDraft();
    await selectAccount(state.selectedAccountId);
    switchView('rules');
  } catch (err) {
    toast(err.message, 'bad');
  }
}

document.getElementById('builderBackBtn')?.addEventListener('click', () => {
  clearBuilderDraft();
  switchView(builderReturnView || 'rules');
});
document.getElementById('builderSaveDraftBtn')?.addEventListener('click', () => void saveBuilderRule(false));
document.getElementById('builderStartBtn')?.addEventListener('click', () => void saveBuilderRule(true));
document.getElementById('builderAddQrBtn')?.addEventListener('click', () => addBuilderQrRow());
document.getElementById('builderAddLinkBtn')?.addEventListener('click', () => addBuilderQrRow('Open Link', 'link', 'https://'));
document.getElementById('builderRefreshMediaBtn')?.addEventListener('click', () => void loadBuilderMedia(true));

document.getElementById('builderSpecificPostToggle')?.addEventListener('change', (e) => {
  const on = e.target.checked;
  document.getElementById('builderAnyPostToggle').checked = !on;
  document.getElementById('builderMediaPickWrap').classList.toggle('hidden', !on);
  if (on) void loadBuilderMedia(false);
  updateBuilderPreview();
});
document.getElementById('builderAnyPostToggle')?.addEventListener('change', (e) => {
  const on = e.target.checked;
  document.getElementById('builderSpecificPostToggle').checked = !on;
  document.getElementById('builderMediaPickWrap').classList.toggle('hidden', on);
  if (on) document.getElementById('builderTargetMediaId').value = '';
  updateBuilderPreview();
});
document.getElementById('builderSpecificKwToggle')?.addEventListener('change', (e) => {
  const on = e.target.checked;
  document.getElementById('builderAnyWordToggle').checked = !on;
  document.getElementById('builderKwWrap').classList.toggle('hidden', !on);
  updateBuilderPreview();
});
document.getElementById('builderAnyWordToggle')?.addEventListener('change', (e) => {
  const on = e.target.checked;
  document.getElementById('builderSpecificKwToggle').checked = !on;
  document.getElementById('builderKwWrap').classList.toggle('hidden', on);
  updateBuilderPreview();
});
document.getElementById('builderPublicReplyToggle')?.addEventListener('change', (e) => {
  const on = e.target.checked;
  document.getElementById('builderPublicReplyWrap')?.classList.toggle('hidden', !on);
  if (on && !document.getElementById('builderPublicReplyInput').value.trim()) {
    document.getElementById('builderPublicReplyInput').value = 'Check your DMs! Just sent it over 👋';
  }
  updateBuilderPreview();
});
document.querySelectorAll('[data-pub-preset]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const inp = document.getElementById('builderPublicReplyInput');
    if (inp) inp.value = btn.dataset.pubPreset || '';
    const tog = document.getElementById('builderPublicReplyToggle');
    if (tog) tog.checked = true;
    document.getElementById('builderPublicReplyWrap')?.classList.remove('hidden');
    updateBuilderPreview();
  });
});
document.getElementById('builderFollowGateToggle')?.addEventListener('change', (e) => {
  document.getElementById('builderFollowPromptWrap').classList.toggle('hidden', !e.target.checked);
  updateBuilderPreview();
});

['builderKeywordsInput', 'builderPublicReplyInput', 'builderFollowPromptInput', 'builderReplyInput'].forEach((id) => {
  document.getElementById(id)?.addEventListener('input', updateBuilderPreview);
});

document.querySelectorAll('[data-sug-kw]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const kw = btn.dataset.sugKw;
    const inp = document.getElementById('builderKeywordsInput');
    const list = inp.value.split(',').map((s) => s.trim()).filter(Boolean);
    const idx = list.findIndex((s) => s.toLowerCase() === kw);
    if (idx >= 0) list.splice(idx, 1);
    else list.push(kw);
    inp.value = list.join(', ');
    updateBuilderPreview();
  });
});

document.querySelectorAll('[data-b-tpl]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const tpl = RULE_TEMPLATES[btn.dataset.bTpl];
    if (!tpl) return;
    document.getElementById('builderReplyInput').value = tpl.replyText;
    if (tpl.publicReplyText) {
      document.getElementById('builderPublicReplyToggle').checked = true;
      document.getElementById('builderPublicReplyInput').value = tpl.publicReplyText;
      document.getElementById('builderPublicReplyWrap')?.classList.remove('hidden');
    }
    updateBuilderPreview();
  });
});

document.querySelectorAll('[data-b-insert]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const ta = document.getElementById('builderReplyInput');
    ta.value += btn.dataset.bInsert;
    ta.focus();
    updateBuilderPreview();
  });
});

/* ============================================================
   Platform Workspace Chooser (Instagram-ONLY vs YouTube-ONLY)
   ============================================================ */
function updatePlatformGateStatus() {
  const igEl = document.getElementById('gateIgStatus');
  const ytEl = document.getElementById('gateYtStatus');
  const igCta = document.getElementById('gateIgCtaLabel');
  const ytCta = document.getElementById('gateYtCtaLabel');
  const hasIg = state.accounts.length > 0;
  const ytChs = state.ytChannels || [];
  const hasYt = ytChs.length > 0;
  if (igEl) {
    if (hasIg) {
      igEl.className = 'badge good';
      igEl.innerHTML = `<span class="pulse-dot"></span>@${esc(state.accounts[0].username)}`;
    } else {
      igEl.className = 'badge';
      igEl.textContent = state.authenticated ? 'Not connected' : 'Sign in';
    }
  }
  if (igCta) {
    igCta.textContent = hasIg ? 'Open Instagram' : 'Connect Instagram';
  }
  if (ytEl) {
    if (hasYt) {
      ytEl.className = `badge ${ytChs[0].isActive ? 'good' : 'warn'}`;
      ytEl.innerHTML = ytChs[0].isActive
        ? `<span class="pulse-dot"></span>${esc(ytChs[0].title)}`
        : esc(ytChs[0].title);
    } else {
      ytEl.className = 'badge';
      ytEl.textContent = 'Connect channel';
    }
  }
  if (ytCta) {
    ytCta.textContent = hasYt ? 'Open YouTube' : 'Connect YouTube';
  }
}

function selectPlatform(platform, initialView = null) {
  state.platform = platform === 'youtube' ? 'youtube' : 'instagram';
  state.audienceFilter = 'all';
  lastAudienceData = null;
  if (window.thState) {
    window.thState.items = [];
    window.thState.selectedId = '';
    window.thState.img = null;
    window.thState.imgUrl = '';
  }
  document.querySelectorAll('[data-aud-filter]').forEach((b) => {
    b.classList.toggle('active', b.dataset.audFilter === 'all');
  });
  const shell = document.getElementById('dockShell');
  const gate = document.getElementById('platformGate');
  const label = document.getElementById('switchPlatformLabel');
  if (shell) {
    shell.setAttribute('data-platform', state.platform);
    shell.classList.remove('hidden');
  }
  if (gate) gate.classList.add('hidden');
  document.body.classList.add('in-dashboard');
  if (label) label.textContent = state.platform === 'youtube' ? 'YouTube' : 'Instagram';

  const fallbackView = state.platform === 'youtube' ? 'youtube' : 'overview';
  const targetView =
    initialView && VIEW_TITLES[initialView]
      ? initialView
      : fallbackView;
  switchView(targetView);
  updateHeaderAccountBadge();
  renderOverview();
}

function showPlatformGate() {
  updatePlatformGateStatus();
  document.body.classList.remove('in-dashboard');
  document.getElementById('platformGate')?.classList.remove('hidden');
  document.getElementById('dockShell')?.classList.add('hidden');
  try {
    window.history.replaceState(null, '', window.location.pathname);
  } catch {}
}

let dashboardLoadPromise = null;

async function handlePlatformPick(platform) {
  const chosen = platform === 'youtube' ? 'youtube' : 'instagram';
  if (dashboardLoadPromise) {
    try {
      await dashboardLoadPromise;
    } catch {}
  }
  const hasIg = state.authenticated && state.accounts.length > 0;
  const hasYt = state.authenticated && (state.ytChannels || []).length > 0;
  if (chosen === 'instagram' && !hasIg) {
    window.location.href = '/connect';
    return;
  }
  if (chosen === 'youtube' && !hasYt) {
    window.location.href = '/connect-youtube';
    return;
  }
  selectPlatform(chosen);
}

document.querySelectorAll('[data-select-platform]').forEach((btn) => {
  btn.addEventListener('click', () => { void handlePlatformPick(btn.dataset.selectPlatform); });
});
document.getElementById('switchPlatformBtn')?.addEventListener('click', showPlatformGate);
document.getElementById('stageThemeToggleBtn')?.addEventListener('click', () => {
  const next = getTheme() === 'dark' ? 'light' : 'dark';
  setTheme(next);
  toast(`Switched to ${next} theme.`);
});
document.getElementById('gateThemeToggleBtn')?.addEventListener('click', () => {
  const next = getTheme() === 'dark' ? 'light' : 'dark';
  setTheme(next);
});

// Paint cached snapshot immediately (<10ms) so refresh has zero flash/lag, then revalidate live
hydrateDashCache();

// Restore active platform, view, sub-tab & live Builder draft on refresh via URL query params
let pendingUrlRestore = null;
try {
  const qs = new URLSearchParams(window.location.search);
  const qp = qs.get('platform');
  const qv = qs.get('view');
  const qMode = qs.get('mode');
  const qRule = qs.get('rule');
  const qMedia = qs.get('media');
  const qTab = qs.get('tab');
  if (qp === 'instagram' || qp === 'youtube') {
    if (qv === 'rules' && (qTab === 'comment' || qTab === 'mention' || qTab === 'dm')) {
      state.ruleTypeFilter = qTab;
    }
    if (qv === 'ytcontent' && (qTab === 'video' || qTab === 'short' || qTab === 'live')) {
      state.ytContentCat = qTab;
    }
    if (qv === 'content' && qTab === 'stories') {
      document.getElementById('contentPostsPane')?.classList.add('hidden');
      document.getElementById('contentStoriesPane')?.classList.remove('hidden');
      document.querySelectorAll('[data-content-jump]').forEach((b) => {
        b.classList.toggle('active', b.dataset.contentJump === 'stories');
      });
    }
    if (qv === 'builder') {
      pendingUrlRestore = {
        mode: qMode === 'comment' || qMode === 'mention' || qMode === 'dm' ? qMode : 'dm',
        ruleId: qRule || '',
        mediaId: qMedia || '',
        draft: loadBuilderDraft(),
      };
    }
    selectPlatform(qp, qv);
  }
} catch {}

dashboardLoadPromise = loadDashboard(true).then(() => {
  updatePlatformGateStatus();
  if (pendingUrlRestore) {
    const r = pendingUrlRestore;
    pendingUrlRestore = null;
    const existing = r.ruleId ? state.rules.find((x) => x.id === r.ruleId) || null : null;
    const mode = r.draft?.mode || r.mode;
    const targetMediaId = r.draft?.targetMediaId || r.mediaId || '';
    openBuilder(mode, existing, targetMediaId ? { targetMediaId } : {});
    if (r.draft && (!r.draft.editRuleId || r.draft.editRuleId === r.ruleId)) {
      const d = r.draft;
      if (d.name) document.getElementById('builderNameInput').value = d.name;
      if (d.replyText) document.getElementById('builderReplyInput').value = d.replyText;
      document.getElementById('builderAnyWordToggle').checked = Boolean(d.anyWord);
      document.getElementById('builderSpecificKwToggle').checked = !d.anyWord;
      document.getElementById('builderKwWrap')?.classList.toggle('hidden', Boolean(d.anyWord));
      if (!d.anyWord && d.keywords) document.getElementById('builderKeywordsInput').value = d.keywords;
      if (typeof d.specificPost === 'boolean' && (mode === 'comment' || mode === 'mention')) {
        document.getElementById('builderSpecificPostToggle').checked = d.specificPost;
        document.getElementById('builderAnyPostToggle').checked = !d.specificPost;
        document.getElementById('builderMediaPickWrap')?.classList.toggle('hidden', !d.specificPost);
        if (d.specificPost && d.targetMediaId) {
          document.getElementById('builderTargetMediaId').value = d.targetMediaId;
        }
      }
      if (mode === 'comment') {
        document.getElementById('builderPublicReplyToggle').checked = Boolean(d.publicReplyOn);
        document.getElementById('builderPublicReplyWrap')?.classList.toggle('hidden', !d.publicReplyOn);
        if (d.publicReplyText) document.getElementById('builderPublicReplyInput').value = d.publicReplyText;
      }
      document.getElementById('builderFollowGateToggle').checked = Boolean(d.requireFollow);
      document.getElementById('builderFollowPromptWrap')?.classList.toggle('hidden', !d.requireFollow);
      if (d.followPromptText) document.getElementById('builderFollowPromptInput').value = d.followPromptText;
      if (d.matchType) document.getElementById('builderMatchType').value = d.matchType;
      if (d.priority) document.getElementById('builderPriorityInput').value = String(d.priority);
      document.getElementById('builderCaseSensitive').checked = Boolean(d.caseSensitive);
      if (Array.isArray(d.quickReplies) && d.quickReplies.length > 0) {
        const qrBox = document.getElementById('builderQrContainer');
        if (qrBox) {
          qrBox.innerHTML = '';
          d.quickReplies.forEach((qr) => addBuilderQrRow(qr.title, qr.payload, qr.url || ''));
        }
      }
      updateBuilderPreview();
    }
    if (mode === 'comment' || mode === 'mention') {
      void loadBuilderMedia(false);
    }
  }
});

/* Mobile navigation drawer (clean 56px top bar on phones for Instagram & YouTube) */
(function initMobileNav() {
  const sidebar = document.querySelector('.cf-sidebar');
  const toggleBtn = document.getElementById('mobileMenuBtn');
  if (!sidebar || !toggleBtn) return;

  function setOpen(open) {
    sidebar.classList.toggle('is-open', open);
    toggleBtn.setAttribute('aria-expanded', String(open));
  }

  toggleBtn.addEventListener('click', () => {
    setOpen(!sidebar.classList.contains('is-open'));
  });

  sidebar.querySelectorAll('[data-view], .cf-sb-sublink, #openTriggerPickerBtn').forEach((el) => {
    el.addEventListener('click', () => setOpen(false));
  });

  document.addEventListener('click', (e) => {
    if (!sidebar.classList.contains('is-open')) return;
    if (!sidebar.contains(e.target)) setOpen(false);
  });
})();

/* Hide native scrollbar on carousels and wire Left / Right arrow buttons */
(function initCarouselArrows() {
  const ids = ['homePostsCarousel', 'contentCarousel'];
  function update(id) {
    const scroller = document.getElementById(id);
    const prevBtn = document.querySelector(`[data-carousel-prev="${id}"]`);
    const nextBtn = document.querySelector(`[data-carousel-next="${id}"]`);
    if (!scroller || !prevBtn || !nextBtn) return;
    const maxScroll = Math.max(0, scroller.scrollWidth - scroller.clientWidth);
    prevBtn.classList.toggle('hidden', scroller.scrollLeft <= 4 || maxScroll <= 4);
    nextBtn.classList.toggle('hidden', scroller.scrollLeft >= maxScroll - 4 || maxScroll <= 4);
  }
  ids.forEach((id) => {
    const scroller = document.getElementById(id);
    const prevBtn = document.querySelector(`[data-carousel-prev="${id}"]`);
    const nextBtn = document.querySelector(`[data-carousel-next="${id}"]`);
    if (!scroller) return;
    prevBtn?.addEventListener('click', () => {
      scroller.scrollBy({ left: -480, behavior: 'smooth' });
    });
    nextBtn?.addEventListener('click', () => {
      scroller.scrollBy({ left: 480, behavior: 'smooth' });
    });
    scroller.addEventListener('scroll', () => update(id), { passive: true });
    if (typeof MutationObserver !== 'undefined') {
      new MutationObserver(() => {
        setTimeout(() => update(id), 80);
      }).observe(scroller, { childList: true });
    }
    update(id);
  });
  window.addEventListener('resize', () => ids.forEach(update), { passive: true });
})();

/* ============================================================
   Instagram Automation Inbox (grouped chat threads)
   ============================================================ */
state.inboxFilter = 'all';
state.inboxSearch = '';
state.inboxActiveThread = null;

function renderInbox() {
  const listEl = document.getElementById('inboxThreadsList');
  const msgsEl = document.getElementById('inboxMessages');
  const titleEl = document.getElementById('inboxChatTitle');
  const shell = document.getElementById('inboxShell');
  if (!listEl || !msgsEl) return;

  const logs = state.logs || [];
  const threadMap = new Map();
  for (const l of logs) {
    const key = l.senderIgsid || 'unknown';
    if (!threadMap.has(key)) {
      threadMap.set(key, {
        key,
        label: key === 'unknown' ? 'Instagram User' : `User ··${key.slice(-4)}`,
        items: [],
        hasReplied: false,
        needsReply: false,
        lastAt: 0,
        lastText: '',
      });
    }
    const t = threadMap.get(key);
    t.items.push(l);
    if (l.status === 'replied') t.hasReplied = true;
    else t.needsReply = true;
    if (l.createdAt >= t.lastAt) {
      t.lastAt = l.createdAt;
      t.lastText = l.incomingText || '';
    }
  }

  const q = (state.inboxSearch || '').trim().toLowerCase();
  const threads = Array.from(threadMap.values())
    .filter((t) => {
      if (state.inboxFilter === 'automated' && !t.hasReplied) return false;
      if (state.inboxFilter === 'needs_reply' && !t.needsReply) return false;
      if (q) {
        return (
          t.label.toLowerCase().includes(q) ||
          t.items.some((i) => (i.incomingText || '').toLowerCase().includes(q) || (i.replyText || '').toLowerCase().includes(q))
        );
      }
      return true;
    })
    .sort((a, b) => b.lastAt - a.lastAt);

  if (threads.length === 0) {
    listEl.innerHTML = `<div class="empty-state">No conversations match this filter yet.</div>`;
    msgsEl.innerHTML = `<div class="empty-state">Once Instagram DMs or comments arrive, conversations grouped by person appear here.</div>`;
    if (titleEl) titleEl.textContent = 'No conversation selected';
    shell?.classList.remove('has-active');
    return;
  }

  if (!state.inboxActiveThread || !threads.some((t) => t.key === state.inboxActiveThread)) {
    state.inboxActiveThread = window.innerWidth > 860 ? threads[0].key : null;
  }

  listEl.innerHTML = threads
    .map((t) => {
      const activeCls = t.key === state.inboxActiveThread ? 'active' : '';
      return `<button type="button" class="inbox-thread-item ${activeCls}" data-inbox-thread="${esc(t.key)}">
        <div class="row" style="gap:9px;min-width:0;flex:1;">
          <span class="aud-av">${esc(t.label.slice(-2))}</span>
          <div style="min-width:0;flex:1;">
            <div class="row" style="justify-content:space-between;gap:6px;flex-wrap:nowrap;">
              <strong style="font-size:0.84rem;white-space:nowrap;">${esc(t.label)}</strong>
              <span class="muted" style="font-size:0.68rem;">${esc(formatRelativeTime(t.lastAt))}</span>
            </div>
            <div class="muted" style="font-size:0.74rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(t.lastText || '(no message)')}</div>
          </div>
        </div>
        <span class="badge ${t.hasReplied ? 'good' : 'warn'}" style="font-size:0.62rem;">${t.hasReplied ? 'Auto' : 'Needs'}</span>
      </button>`;
    })
    .join('');

  listEl.querySelectorAll('[data-inbox-thread]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.inboxActiveThread = btn.dataset.inboxThread;
      shell?.classList.add('has-active');
      renderInbox();
    });
  });

  const active = threads.find((t) => t.key === state.inboxActiveThread);
  if (!active) {
    shell?.classList.remove('has-active');
    return;
  }

  if (titleEl) {
    titleEl.innerHTML = `<strong style="color:var(--text);">${esc(active.label)}</strong> <span class="muted" style="font-size:0.76rem;">&middot; ${active.items.length} event${active.items.length === 1 ? '' : 's'}</span>`;
  }
  const ordered = active.items.slice().sort((a, b) => a.createdAt - b.createdAt);
  msgsEl.innerHTML = ordered
    .map(
      (l) => `<div class="inbox-bubble-group">
        <div class="inbox-msg in">
          <div>${esc(l.incomingText || '(no text)')}</div>
          <div class="inbox-msg-meta">
            <span>${esc(CHANNEL_LABELS[l.channel] || l.channel)}</span>
            <span>&middot;</span>
            <span>${esc(formatRelativeTime(l.createdAt))}</span>
          </div>
        </div>
        ${
          l.replyText
            ? `<div class="inbox-msg out">
                <div>${esc(l.replyText)}</div>
                <div class="inbox-msg-meta"><span>FLECT Auto-Reply${l.matchedRuleName ? ` · ${esc(l.matchedRuleName)}` : ''}</span></div>
              </div>`
            : `<div class="row" style="gap:6px;padding-left:4px;">
                <span class="badge ${l.status === 'error' ? 'bad' : 'warn'}" style="font-size:0.65rem;">${esc(statusMeta(l.status).label)}</span>
                <button type="button" class="log-quick-rule" data-inbox-mkrule="${esc(l.incomingText || '')}" data-inbox-ch="${esc(l.channel || 'ig_dm')}">+ Create rule</button>
              </div>`
        }
      </div>`
    )
    .join('');
  msgsEl.scrollTop = msgsEl.scrollHeight;

  msgsEl.querySelectorAll('[data-inbox-mkrule]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const ch = btn.dataset.inboxCh;
      const mode = ch === 'ig_comment' ? 'comment' : ch === 'ig_mention' ? 'mention' : 'dm';
      const kw = (btn.dataset.inboxMkrule || '').trim().slice(0, 60);
      openRuleModal(null, {
        name: `Reply to "${kw.slice(0, 22)}"`,
        matchType: 'contains',
        keywords: kw,
        priority: 30,
        channels: [mode],
        publicReplyText: mode === 'comment' ? 'Sent you a DM!' : '',
        replyText: 'Thanks for reaching out! How can we help?',
        quickReplies: [],
      });
    });
  });
}

document.querySelectorAll('#inboxFilterTabs [data-inbox-filter]').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.inboxFilter = btn.dataset.inboxFilter;
    document.querySelectorAll('#inboxFilterTabs [data-inbox-filter]').forEach((b) => b.classList.toggle('active', b === btn));
    renderInbox();
  });
});
document.getElementById('inboxSearchInput')?.addEventListener('input', (e) => {
  state.inboxSearch = e.target.value;
  renderInbox();
});
document.getElementById('inboxBackBtn')?.addEventListener('click', () => {
  document.getElementById('inboxShell')?.classList.remove('has-active');
});
document.getElementById('refreshInboxBtn')?.addEventListener('click', async () => {
  if (state.selectedAccountId) {
    await selectAccount(state.selectedAccountId);
    renderInbox();
    toast('Inbox refreshed.');
  }
});

/* ============================================================
   Dedicated YouTube Logs View (search, filter, delete one/all)
   ============================================================ */
state.ytLogFilter = 'all';
state.ytLogSearch = '';
state.ytAllLogs = [];

async function loadYtLogsView() {
  const listEl = document.getElementById('ytLogsList');
  if (!listEl) return;
  const chs = state.ytChannels || [];
  if (chs.length === 0) {
    listEl.innerHTML = `<div class="empty-state">No YouTube channel connected yet.</div>`;
    return;
  }
  try {
    const details = await Promise.all(
      chs.map((ch) => api(`/api/youtube/channels/${encodeURIComponent(ch.id)}`).then((d) => ({ ch, logs: d.logs || [] })))
    );
    const merged = [];
    for (const { ch, logs } of details) {
      for (const l of logs) {
        merged.push({ ...l, _chId: ch.id, _chTitle: ch.title });
      }
    }
    merged.sort((a, b) => b.createdAt - a.createdAt);
    state.ytAllLogs = merged;
    const badge = document.getElementById('navYtLogsCount');
    if (badge) badge.textContent = String(merged.length);
    renderYtLogsView();
  } catch (err) {
    listEl.innerHTML = `<div class="empty-state">${esc(err.message)}</div>`;
  }
}

function renderYtLogsView() {
  const listEl = document.getElementById('ytLogsList');
  if (!listEl) return;
  const f = state.ytLogFilter || 'all';
  const q = (state.ytLogSearch || '').trim().toLowerCase();
  const rows = (state.ytAllLogs || []).filter((l) => {
    if (f === 'replied' && l.status !== 'replied') return false;
    if (f === 'error' && l.status !== 'error') return false;
    if (f === 'skipped' && (l.status === 'replied' || l.status === 'error')) return false;
    if (q) {
      return (
        (l.incomingText || '').toLowerCase().includes(q) ||
        (l.replyText || '').toLowerCase().includes(q) ||
        (l.authorName || '').toLowerCase().includes(q)
      );
    }
    return true;
  });

  if (rows.length === 0) {
    listEl.innerHTML = `<div class="empty-state">No YouTube comment logs match this filter.</div>`;
    return;
  }

  listEl.innerHTML = rows
    .map(
      (l) => `<div class="log-card">
        <div class="yt-log-row">
          ${
            l.videoId
              ? `<a class="yt-log-thumb" href="https://www.youtube.com/watch?v=${encodeURIComponent(l.videoId)}" target="_blank" rel="noopener" title="Watch video">
                  <img src="https://i.ytimg.com/vi/${encodeURIComponent(l.videoId)}/mqdefault.jpg" alt="Video thumbnail" loading="lazy" />
                </a>`
              : ''
          }
          <div class="yt-log-body">
            <div class="row" style="justify-content:space-between;gap:8px;flex-wrap:wrap;">
              <div class="row" style="gap:8px;">
                <span class="badge ${['replied', 'posted', 'updated', 'uploaded', 'undone'].includes(l.status) ? 'good' : l.status === 'error' ? 'bad' : 'warn'}">${esc(statusMeta(l.status).label)}</span>
                <span class="muted">${esc(l.authorName)}</span>
              </div>
              <div class="row" style="gap:8px;">
                <span class="muted" style="font-size:0.74rem;">${esc(formatRelativeTime(l.createdAt))}</span>
                <button type="button" class="btn-danger btn-icon btn-sm" data-ytlv-del="${esc(l.id)}" data-ytlv-ch="${esc(l._chId)}" title="Delete this log" aria-label="Delete log" style="padding:4px 6px;border-radius:7px;">
                  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/></svg>
                </button>
              </div>
            </div>
            <div style="font-size:0.86rem;font-weight:600;margin-top:4px;">${esc(l.incomingText)}</div>
            ${l.replyText ? `<div class="log-reply-line">${esc(l.replyText)}</div>` : ''}
            ${l.errorMessage ? `<div style="font-size:0.78rem;color:var(--bad-text);">${esc(l.errorMessage)}</div>` : ''}
          </div>
        </div>
      </div>`
    )
    .join('');

  listEl.querySelectorAll('[data-ytlv-del]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        await api(`/api/youtube/channels/${encodeURIComponent(btn.dataset.ytlvCh)}/logs/${encodeURIComponent(btn.dataset.ytlvDel)}`, { method: 'DELETE' });
        toast('Log deleted.');
        await loadYtLogsView();
      } catch (err) {
        toast(err.message, 'bad');
      }
    });
  });
}

document.querySelectorAll('#ytLogsFilterTabs [data-ytlog-filter]').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.ytLogFilter = btn.dataset.ytlogFilter;
    document.querySelectorAll('#ytLogsFilterTabs [data-ytlog-filter]').forEach((b) => b.classList.toggle('active', b === btn));
    renderYtLogsView();
  });
});
document.getElementById('ytLogSearchInput')?.addEventListener('input', (e) => {
  state.ytLogSearch = e.target.value;
  renderYtLogsView();
});
document.getElementById('refreshYtLogsBtn')?.addEventListener('click', () => void loadYtLogsView());
document.getElementById('clearAllYtLogsBtn')?.addEventListener('click', async () => {
  const chs = state.ytChannels || [];
  if (chs.length === 0) return;
  if (!confirm('Delete ALL YouTube comment logs? This cannot be undone.')) return;
  try {
    await Promise.all(chs.map((ch) => api(`/api/youtube/channels/${encodeURIComponent(ch.id)}/logs`, { method: 'DELETE' })));
    toast('All YouTube logs deleted.');
    await loadYtLogsView();
  } catch (err) {
    toast(err.message, 'bad');
  }
});

/* ============================================================
   Thumbnail Studio (YouTube 1280x720 & Reels/Shorts 1080x1920)
   ============================================================ */
const thState = (window.thState = {
  format: '16:9',
  preset: 'bold-fire',
  fx: 'glow-orbs',
  accent: '#ff6a00',
  headline: '*PRO* VIDEO TITLE\nGOES HERE',
  badge: 'NEW',
  subtext: '',
  zoom: 1.06,
  darken: 0.4,
  textScale: 1,
  img: null,
  imgUrl: '',
  selectedId: '',
  items: [],
  variantIdx: 0,
});

const TH_POWER_WORDS = new Set([
  'free', 'best', 'pro', 'live', 'new', 'top', 'insane', 'secret', 'epic', 'crazy',
  'how', 'why', 'win', 'op', 'vip', 'max', 'fast', 'easy', 'ultimate', 'viral',
  'guide', 'tips', 'hack', 'boost', 'clutch', 'ranked', 'setup', 'build', 'review',
  'gameplay', 'montage', 'update', 'vs', 'challenge', 'full', 'real', 'first',
]);

function thExtractVibrantColor(img) {
  try {
    const c = document.createElement('canvas');
    c.width = 48;
    c.height = 48;
    const g = c.getContext('2d');
    if (!g) return null;
    g.drawImage(img, 0, 0, 48, 48);
    const data = g.getImageData(0, 0, 48, 48).data;
    let bestHex = null;
    let bestScore = -1;
    for (let i = 0; i < data.length; i += 16) {
      const r = data[i];
      const gr = data[i + 1];
      const b = data[i + 2];
      const mx = Math.max(r, gr, b);
      const mn = Math.min(r, gr, b);
      const sat = mx === 0 ? 0 : (mx - mn) / mx;
      const lum = (0.299 * r + 0.587 * gr + 0.114 * b) / 255;
      if (lum < 0.28 || lum > 0.88) continue;
      const score = sat * 1.6 + (1 - Math.abs(lum - 0.58));
      if (score > bestScore && sat > 0.42) {
        bestScore = score;
        bestHex = `#${r.toString(16).padStart(2, '0')}${gr.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
      }
    }
    return bestHex;
  } catch {
    return null;
  }
}

function thAnalyzeVideo(rawTitle) {
  const s = String(rawTitle || '').toLowerCase();
  if (/live|stream|broadcast/.test(s)) {
    return { badge: 'LIVE NOW', subtext: 'Join the stream', accent: '#ef4444', preset: 'bold-fire', fx: 'glow-orbs' };
  }
  if (/gaming|game|free\s*fire|ff|bgmi|pubg|valorant|minecraft|gta|clutch|rank|gameplay|headshot|montage|ff/.test(s)) {
    return { badge: 'PRO GAMING', subtext: 'Watch till the end', accent: '#ff6a00', preset: 'bold-fire', fx: 'speed-rays' };
  }
  if (/tutorial|how\s+to|guide|setup|settings|step/.test(s)) {
    return { badge: 'FULL GUIDE', subtext: 'Step-by-step breakdown', accent: '#22d3ee', preset: 'clean-split', fx: 'tech-grid' };
  }
  if (/top\s*\d|best|tips|tricks|secret|hack/.test(s)) {
    return { badge: 'TOP TIPS', subtext: 'Save this for later', accent: '#facc15', preset: 'impact-center', fx: 'speed-rays' };
  }
  if (/review|unbox|test|laptop|asus|phone|pc|build/.test(s)) {
    return { badge: 'HONEST REVIEW', subtext: 'Worth it in 2026?', accent: '#22d3ee', preset: 'creator-pro', fx: 'tech-grid' };
  }
  if (/vs|versus|battle|challenge/.test(s)) {
    return { badge: 'CHALLENGE', subtext: 'Who wins this?', accent: '#a855f7', preset: 'impact-center', fx: 'glow-orbs' };
  }
  if (/loyalty|dog|pet|love|story|life|vlog|friend/.test(s)) {
    return { badge: 'MUST WATCH', subtext: 'Pure emotion', accent: '#ff6a00', preset: 'creator-pro', fx: 'glow-orbs' };
  }
  return { badge: 'NEW', subtext: 'Watch now', accent: '#ff6a00', preset: 'bold-fire', fx: 'glow-orbs' };
}

function thSuggestHeadline(rawTitle) {
  const cleaned = String(rawTitle || '')
    .replace(/#[\w]+/g, '')
    .replace(/[^\p{L}\p{N}\s!?'’\-:&]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '*NEW* VIDEO\nWATCH NOW';
  const rawWords = cleaned.split(' ').filter((w) => w.length > 0).slice(0, 7);
  if (rawWords.length === 0) return '*NEW* VIDEO';
  let hiIdx = rawWords.findIndex((w) => TH_POWER_WORDS.has(w.toLowerCase()));
  if (hiIdx < 0) hiIdx = rawWords.length > 1 ? 1 : 0;
  const upper = rawWords.map((w, i) =>
    i === hiIdx ? `*${w.toUpperCase()}*` : w.toUpperCase()
  );
  if (upper.length <= 3) return upper.join(' ');
  const mid = Math.ceil(upper.length / 2);
  return `${upper.slice(0, mid).join(' ')}\n${upper.slice(mid).join(' ')}`;
}

function thSyncUiFromState() {
  const hl = document.getElementById('thHeadlineInput');
  const bd = document.getElementById('thBadgeInput');
  const sb = document.getElementById('thSubtextInput');
  const zs = document.getElementById('thZoomSlider');
  const ds = document.getElementById('thDarkenSlider');
  const ss = document.getElementById('thSizeSlider');
  if (hl) hl.value = thState.headline;
  if (bd) bd.value = thState.badge;
  if (sb) sb.value = thState.subtext;
  if (zs) zs.value = String(Math.round(thState.zoom * 100));
  if (ds) ds.value = String(Math.round(thState.darken * 100));
  if (ss) ss.value = String(Math.round(thState.textScale * 100));
  document.querySelectorAll('#thPresetGrid [data-th-preset]').forEach((b) => b.classList.toggle('active', b.dataset.thPreset === thState.preset));
  document.querySelectorAll('#thFxGrid [data-th-fx]').forEach((b) => b.classList.toggle('active', b.dataset.thFx === thState.fx));
  document.querySelectorAll('#thSwatches [data-th-color]').forEach((b) => b.classList.toggle('active', b.dataset.thColor.toLowerCase() === thState.accent.toLowerCase()));
}

function thAutoGenerate(cycle = false) {
  const picked = thState.items.find((x) => x.id === thState.selectedId) || null;
  const title = picked ? picked.title : thState.headline;
  const analysis = thAnalyzeVideo(title);
  const presets = ['bold-fire', 'creator-pro', 'impact-center', 'clean-split'];
  const fxs = ['glow-orbs', 'speed-rays', 'tech-grid', 'clean'];
  const colors = ['#ff6a00', '#facc15', '#ef4444', '#22d3ee', '#22c55e', '#a855f7'];
  const extracted = thState.img ? thExtractVibrantColor(thState.img) : null;

  if (cycle) {
    thState.variantIdx = (thState.variantIdx + 1) % 6;
    thState.preset = presets[thState.variantIdx % presets.length];
    thState.fx = fxs[(thState.variantIdx + 1) % fxs.length];
    thState.accent = thState.variantIdx === 2 && extracted ? extracted : colors[(thState.variantIdx * 2) % colors.length];
    thState.zoom = 1.06 + (thState.variantIdx % 3) * 0.1;
    thState.darken = 0.34 + (thState.variantIdx % 3) * 0.08;
    thState.textScale = 0.96 + (thState.variantIdx % 2) * 0.1;
  } else {
    thState.variantIdx = 0;
    thState.preset = analysis.preset;
    thState.fx = analysis.fx;
    thState.accent = extracted && analysis.badge === 'NEW' ? extracted : analysis.accent;
    thState.headline = thSuggestHeadline(title);
    thState.badge = analysis.badge;
    thState.subtext = analysis.subtext;
    thState.zoom = 1.1;
    thState.darken = 0.38;
    thState.textScale = 1.04;
  }
  thSyncUiFromState();
  renderThumbnailCanvas();
}

function thLoadImageUrl(url) {
  if (!url) {
    thState.img = null;
    thState.imgUrl = '';
    renderThumbnailCanvas();
    return;
  }
  const proxied = url.startsWith('data:')
    ? url
    : `/api/media/proxy?url=${encodeURIComponent(url)}`;
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.onload = () => {
    thState.img = img;
    thState.imgUrl = url;
    renderThumbnailCanvas();
  };
  img.onerror = () => {
    // Fallback to direct URL for display preview if proxy rejects
    const direct = new Image();
    direct.onload = () => {
      thState.img = direct;
      thState.imgUrl = url;
      renderThumbnailCanvas();
    };
    direct.src = url;
  };
  img.src = proxied;
}

function thParseLineTokens(line) {
  const tokens = [];
  const parts = line.split(/(\*[^*]+\*)/g);
  for (const part of parts) {
    if (!part) continue;
    const isHi = part.startsWith('*') && part.endsWith('*') && part.length > 2;
    const text = isHi ? part.slice(1, -1) : part;
    const words = text.split(/(\s+)/);
    for (const w of words) {
      if (!w) continue;
      tokens.push({ text: w, highlight: isHi });
    }
  }
  return tokens;
}

function thWrapLines(ctx, rawText, maxWidth) {
  const out = [];
  for (const para of String(rawText || '').split('\n')) {
    const tokens = thParseLineTokens(para.trim());
    if (tokens.length === 0) continue;
    let cur = [];
    let curW = 0;
    for (const tok of tokens) {
      const tw = ctx.measureText(tok.text).width;
      if (cur.length > 0 && tok.text.trim() && curW + tw > maxWidth) {
        while (cur.length && !cur[cur.length - 1].text.trim()) cur.pop();
        out.push(cur);
        cur = [tok];
        curW = tw;
      } else {
        if (cur.length === 0 && !tok.text.trim()) continue;
        cur.push(tok);
        curW += tw;
      }
    }
    while (cur.length && !cur[cur.length - 1].text.trim()) cur.pop();
    if (cur.length) out.push(cur);
  }
  return out;
}

function thDrawStyledLine(ctx, tokens, x, y, align, accent, strokeW) {
  let totalW = 0;
  for (const tok of tokens) totalW += ctx.measureText(tok.text).width;
  let cx = align === 'center' ? x - totalW / 2 : x;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;
  for (const tok of tokens) {
    if (strokeW > 0) {
      ctx.lineWidth = strokeW;
      ctx.strokeStyle = 'rgba(0,0,0,0.88)';
      ctx.strokeText(tok.text, cx, y);
    }
    ctx.fillStyle = tok.highlight ? accent : '#ffffff';
    ctx.fillText(tok.text, cx, y);
    cx += ctx.measureText(tok.text).width;
  }
}

function thRoundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function renderThumbnailCanvas() {
  const canvas = document.getElementById('thCanvas');
  if (!canvas) return;
  const isVert = thState.format === '9:16';
  const W = isVert ? 1080 : 1280;
  const H = isVert ? 1920 : 720;
  if (canvas.width !== W || canvas.height !== H) {
    canvas.width = W;
    canvas.height = H;
  }
  const badgeEl = document.getElementById('thDimBadge');
  if (badgeEl) badgeEl.textContent = `${W} × ${H}`;

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  // 1. Base background
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#101014');
  bg.addColorStop(1, '#1d1410');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // 2. Source image (cover fit + zoom)
  if (thState.img) {
    const img = thState.img;
    const iw = img.naturalWidth || img.width;
    const ih = img.naturalHeight || img.height;
    const baseScale = Math.max(W / iw, H / ih) * thState.zoom;
    const dw = iw * baseScale;
    const dh = ih * baseScale;
    const dx = (W - dw) / 2;
    const dy = (H - dh) / 2;
    ctx.drawImage(img, dx, dy, dw, dh);
  } else {
    // Crisp decorative glow when no photo selected yet
    const rg = ctx.createRadialGradient(W * 0.72, H * 0.35, 30, W * 0.72, H * 0.35, Math.max(W, H) * 0.55);
    rg.addColorStop(0, `${thState.accent}55`);
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = rg;
    ctx.fillRect(0, 0, W, H);
  }

  // 3. Preset overlays
  const dk = thState.darken;
  const preset = thState.preset;
  if (preset === 'bold-fire') {
    const g = ctx.createLinearGradient(0, 0, W, 0);
    g.addColorStop(0, `rgba(0,0,0,${Math.min(0.92, dk + 0.44)})`);
    g.addColorStop(0.62, `rgba(0,0,0,${Math.min(0.75, dk + 0.14)})`);
    g.addColorStop(1, `rgba(0,0,0,${dk * 0.3})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    // Bold diagonal accent bar
    ctx.fillStyle = thState.accent;
    ctx.fillRect(0, 0, isVert ? 22 : 18, H);
    const bot = ctx.createLinearGradient(0, H * 0.55, 0, H);
    bot.addColorStop(0, 'rgba(0,0,0,0)');
    bot.addColorStop(1, `${thState.accent}44`);
    ctx.fillStyle = bot;
    ctx.fillRect(0, 0, W, H);
  } else if (preset === 'creator-pro') {
    const g = ctx.createLinearGradient(0, H * 0.18, 0, H);
    g.addColorStop(0, `rgba(0,0,0,${dk * 0.35})`);
    g.addColorStop(0.58, `rgba(0,0,0,${Math.min(0.82, dk + 0.25)})`);
    g.addColorStop(1, `rgba(0,0,0,${Math.min(0.96, dk + 0.52)})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  } else if (preset === 'impact-center') {
    ctx.fillStyle = `rgba(0,0,0,${Math.min(0.82, dk + 0.16)})`;
    ctx.fillRect(0, 0, W, H);
    const vig = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.18, W / 2, H / 2, Math.max(W, H) * 0.72);
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, 'rgba(0,0,0,0.68)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, W, H);
  } else if (preset === 'clean-split') {
    ctx.fillStyle = `rgba(0,0,0,${dk * 0.65})`;
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(10,10,14,0.92)';
    if (isVert) {
      ctx.fillRect(0, H * 0.58, W, H * 0.42);
      ctx.fillStyle = thState.accent;
      ctx.fillRect(0, H * 0.58, W, 12);
    } else {
      ctx.fillRect(0, 0, W * 0.54, H);
      ctx.fillStyle = thState.accent;
      ctx.fillRect(W * 0.54, 0, 12, H);
    }
  }

  // 3b. Built-in FX / Lighting Engine (100% custom, zero external APIs)
  if (thState.fx === 'glow-orbs') {
    const o1 = ctx.createRadialGradient(W * 0.14, H * 0.16, 10, W * 0.14, H * 0.16, Math.max(W, H) * 0.42);
    o1.addColorStop(0, `${thState.accent}52`);
    o1.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = o1;
    ctx.fillRect(0, 0, W, H);
    const o2 = ctx.createRadialGradient(W * 0.88, H * 0.84, 10, W * 0.88, H * 0.84, Math.max(W, H) * 0.38);
    o2.addColorStop(0, `${thState.accent}44`);
    o2.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = o2;
    ctx.fillRect(0, 0, W, H);
  } else if (thState.fx === 'speed-rays') {
    ctx.save();
    ctx.translate(W * 0.5, H * 0.5);
    const rays = 18;
    const len = Math.max(W, H) * 1.1;
    for (let i = 0; i < rays; i += 1) {
      const a0 = (i / rays) * Math.PI * 2;
      const a1 = a0 + Math.PI / (rays * 2.6);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, len, a0, a1);
      ctx.closePath();
      ctx.fillStyle = i % 2 === 0 ? `${thState.accent}1f` : 'rgba(255,255,255,0.06)';
      ctx.fill();
    }
    ctx.restore();
  } else if (thState.fx === 'tech-grid') {
    ctx.save();
    ctx.strokeStyle = `${thState.accent}24`;
    ctx.lineWidth = 2;
    const step = isVert ? 72 : 64;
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
  }

  // 4. Text styling
  const padX = isVert ? 74 : 72;
  const maxTextW = preset === 'clean-split' && !isVert ? W * 0.44 : W - padX * 2;
  const baseFont = Math.round((isVert ? 98 : 88) * thState.textScale);
  ctx.font = `900 ${baseFont}px "Plus Jakarta Sans", system-ui, -apple-system, sans-serif`;
  const lines = thWrapLines(ctx, thState.headline, maxTextW);
  const lineH = baseFont * 1.08;
  const totalTextH = lines.length * lineH;

  let textX = padX;
  let textY = H * 0.5 - totalTextH / 2;
  let align = 'left';

  if (preset === 'creator-pro') {
    textY = H - totalTextH - (isVert ? 190 : 96);
  } else if (preset === 'impact-center') {
    align = 'center';
    textX = W / 2;
    textY = H * 0.5 - totalTextH / 2;
  } else if (preset === 'clean-split' && isVert) {
    textY = H * 0.66;
  }

  // 5. Badge pill
  const badgeText = (thState.badge || '').trim().toUpperCase();
  if (badgeText) {
    const bf = Math.round((isVert ? 34 : 28) * thState.textScale);
    ctx.font = `800 ${bf}px "Plus Jakarta Sans", system-ui, sans-serif`;
    const bw = ctx.measureText(badgeText).width + 44;
    const bh = bf + 24;
    const bx = align === 'center' ? W / 2 - bw / 2 : padX;
    const by =
      preset === 'creator-pro'
        ? isVert ? 92 : 52
        : Math.max(46, textY - bh - 26);
    ctx.fillStyle = thState.accent;
    thRoundRect(ctx, bx, by, bw, bh, bh / 2);
    ctx.fill();
    ctx.fillStyle = thState.accent === '#ffffff' || thState.accent === '#facc15' ? '#000000' : '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(badgeText, bx + bw / 2, by + bh / 2 + 1);
  }

  // 6. Headline lines
  ctx.font = `900 ${baseFont}px "Plus Jakarta Sans", system-ui, -apple-system, sans-serif`;
  const strokeW = preset === 'clean-split' ? 0 : Math.max(8, Math.round(baseFont * 0.14));
  lines.forEach((toks, i) => {
    thDrawStyledLine(ctx, toks, textX, textY + i * lineH, align, thState.accent, strokeW);
  });

  // 7. Subtext caption
  const sub = (thState.subtext || '').trim();
  if (sub) {
    const sf = Math.round((isVert ? 36 : 30) * thState.textScale);
    ctx.font = `700 ${sf}px "Plus Jakarta Sans", system-ui, sans-serif`;
    ctx.fillStyle = 'rgba(255,255,255,0.88)';
    ctx.textAlign = align;
    ctx.textBaseline = 'top';
    ctx.shadowColor = 'rgba(0,0,0,0.65)';
    ctx.shadowBlur = 12;
    ctx.fillText(sub, textX, textY + totalTextH + 18);
    ctx.shadowBlur = 0;
  }

  // 8. Crisp border frame
  ctx.strokeStyle = 'rgba(255,255,255,0.14)';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, W - 4, H - 4);
}

function renderThumbnailMediaGrid() {
  const grid = document.getElementById('thMediaGrid');
  if (!grid) return;
  if (!thState.items || thState.items.length === 0) {
    const platLabel = state.platform === 'youtube' ? 'YouTube videos' : 'Instagram posts or reels';
    grid.innerHTML = `<div class="muted" style="grid-column:1 / -1;font-size:0.76rem;padding:8px;">No ${platLabel} loaded yet. Upload a photo or click Refresh.</div>`;
    return;
  }
  grid.innerHTML = thState.items
    .map(
      (item) => `<button type="button" class="th-media-item ${thState.selectedId === item.id ? 'is-selected' : ''}" data-th-pick="${esc(item.id)}" title="${esc(item.title)}">
        ${item.thumb ? `<img src="${esc(item.thumb)}" alt="" loading="lazy" />` : ''}
        <span class="th-m-lbl">${esc(item.title)}</span>
      </button>`
    )
    .join('');

  grid.querySelectorAll('[data-th-pick]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const picked = thState.items.find((x) => x.id === btn.dataset.thPick);
      if (!picked) return;
      thState.selectedId = picked.id;
      const suggested = thSuggestHeadline(picked.title);
      thState.headline = suggested;
      const hlInp = document.getElementById('thHeadlineInput');
      if (hlInp) hlInp.value = suggested;
      if (picked.isShort) {
        thState.format = '9:16';
        document.querySelectorAll('#thFormatTabs [data-th-format]').forEach((b) => b.classList.toggle('active', b.dataset.thFormat === '9:16'));
      }
      const note = document.getElementById('thSourceNote');
      if (note) note.textContent = `Based on: ${picked.title.slice(0, 72)}`;
      const promptInp = document.getElementById('thAiPromptInput');
      if (promptInp) promptInp.value = picked.title.replace(/#[\w]+/g, '').trim().slice(0, 220);
      const frameRow = document.getElementById('thFrameRow');
      const isYtPick = state.platform === 'youtube' && picked.id;
      if (frameRow) {
        frameRow.classList.toggle('hidden', !isYtPick);
        frameRow.querySelectorAll('[data-th-frame]').forEach((b) => {
          b.classList.toggle('active', b.dataset.thFrame === '2');
        });
      }
      const initialImg = isYtPick
        ? `https://i.ytimg.com/vi/${encodeURIComponent(picked.id)}/2.jpg`
        : picked.thumb;
      renderThumbnailMediaGrid();
      thAutoGenerate(false);
      thLoadImageUrl(initialImg);
    });
  });
}

async function loadThumbnailStudio(force = false) {
  const grid = document.getElementById('thMediaGrid');
  if (grid && (!thState.items.length || force)) {
    grid.innerHTML = `<div class="muted" style="grid-column:1 / -1;font-size:0.76rem;padding:8px;">Loading your content&hellip;</div>`;
  }
  const items = [];
  if (state.platform === 'youtube') {
    const ch = (state.ytChannels || [])[0] || null;
    if (ch) {
      let cached = !force ? state.ytVideosCache[ch.id] : null;
      if (!cached) {
        try {
          const res = await api(`/api/youtube/channels/${encodeURIComponent(ch.id)}/videos?limit=24`);
          cached = { videos: res.videos || [], shorts: res.shorts || [], lives: res.lives || [] };
          state.ytVideosCache[ch.id] = cached;
        } catch {}
      }
      if (cached) {
        for (const v of [...(cached.videos || []), ...(cached.shorts || []), ...(cached.lives || [])]) {
          items.push({
            id: v.id,
            title: v.title || `Video ${v.id}`,
            thumb: v.thumbnailUrl || `https://i.ytimg.com/vi/${encodeURIComponent(v.id)}/hqdefault.jpg`,
            isShort: (cached.shorts || []).some((s) => s.id === v.id),
          });
        }
      }
    }
  } else {
    const accId = state.selectedAccountId;
    if (accId) {
      let cached = !force ? state.igMediaCache[accId] : null;
      if (!cached) {
        try {
          const res = await api(`/api/accounts/${encodeURIComponent(accId)}/media?limit=18`);
          cached = { media: res.media || [], warning: res.warning || null };
          state.igMediaCache[accId] = cached;
        } catch {}
      }
      for (const m of cached?.media || []) {
        items.push({
          id: m.id,
          title: (m.caption || '').trim() || `Post ${m.id.slice(-6)}`,
          thumb: m.thumbnailUrl || '',
          isShort: m.productType === 'REELS' || m.mediaType === 'VIDEO',
        });
      }
    }
  }
  thState.items = items;
  renderThumbnailMediaGrid();
  if (!thState.img && items.length > 0 && items[0].thumb && !thState.selectedId) {
    const first = items[0];
    thState.selectedId = first.id;
    thState.headline = thSuggestHeadline(first.title);
    const hlInp = document.getElementById('thHeadlineInput');
    if (hlInp) hlInp.value = thState.headline;
    const promptInp = document.getElementById('thAiPromptInput');
    if (promptInp) promptInp.value = first.title.replace(/#[\w]+/g, '').trim().slice(0, 220);
    const isYtFirst = state.platform === 'youtube' && first.id;
    const frameRow = document.getElementById('thFrameRow');
    if (frameRow) {
      frameRow.classList.toggle('hidden', !isYtFirst);
      frameRow.querySelectorAll('[data-th-frame]').forEach((b) => {
        b.classList.toggle('active', b.dataset.thFrame === '2');
      });
    }
    renderThumbnailMediaGrid();
    thAutoGenerate(false);
    thLoadImageUrl(
      isYtFirst
        ? `https://i.ytimg.com/vi/${encodeURIComponent(first.id)}/2.jpg`
        : first.thumb
    );
  } else {
    renderThumbnailCanvas();
  }
}

document.querySelectorAll('#thFrameRow [data-th-frame]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const vid = thState.selectedId;
    if (!vid || state.platform !== 'youtube') return;
    const f = btn.dataset.thFrame || '2';
    const url = f === 'hq'
      ? `https://i.ytimg.com/vi/${encodeURIComponent(vid)}/hqdefault.jpg`
      : `https://i.ytimg.com/vi/${encodeURIComponent(vid)}/${f}.jpg`;
    document.querySelectorAll('#thFrameRow [data-th-frame]').forEach((b) => b.classList.toggle('active', b === btn));
    thLoadImageUrl(url);
  });
});
document.getElementById('thAiGenerateBtn')?.addEventListener('click', async () => {
  const promptInp = document.getElementById('thAiPromptInput');
  const btn = document.getElementById('thAiGenerateBtn');
  const lbl = document.getElementById('thAiGenerateLabel');
  const prompt = (promptInp?.value || thState.headline || '').replace(/[*]/g, '').trim();
  if (!prompt || prompt.length < 2) {
    toast('Describe the thumbnail scene you want to generate first.', 'bad');
    promptInp?.focus();
    return;
  }
  if (btn) btn.disabled = true;
  if (lbl) lbl.textContent = 'Generating...';
  try {
    const res = await api('/api/thumbnails/generate', {
      method: 'POST',
      body: JSON.stringify({
        prompt,
        format: thState.format,
        style: thState.preset,
      }),
    });
    if (res && res.imageDataUrl) {
      thState.selectedId = '';
      renderThumbnailMediaGrid();
      thLoadImageUrl(res.imageDataUrl);
      const note = document.getElementById('thSourceNote');
      if (note) note.textContent = `AI-generated from your API: "${prompt.slice(0, 68)}"`;
      toast('AI thumbnail generated!');
    } else {
      toast('No image returned from your AI API.', 'bad');
    }
  } catch (err) {
    toast(err.message || 'Could not generate AI thumbnail.', 'bad');
  } finally {
    if (btn) btn.disabled = false;
    if (lbl) lbl.textContent = 'Generate with My AI';
  }
});
document.getElementById('thAutoGenBtn')?.addEventListener('click', () => {
  thAutoGenerate(false);
  toast('Auto-generated thumbnail design!');
});
document.getElementById('thShuffleBtn')?.addEventListener('click', () => {
  thAutoGenerate(true);
});
document.querySelectorAll('#thFxGrid [data-th-fx]').forEach((btn) => {
  btn.addEventListener('click', () => {
    thState.fx = btn.dataset.thFx || 'glow-orbs';
    document.querySelectorAll('#thFxGrid [data-th-fx]').forEach((b) => b.classList.toggle('active', b === btn));
    renderThumbnailCanvas();
  });
});
document.getElementById('thRefreshMediaBtn')?.addEventListener('click', () => void loadThumbnailStudio(true));
document.querySelectorAll('#thFormatTabs [data-th-format]').forEach((btn) => {
  btn.addEventListener('click', () => {
    thState.format = btn.dataset.thFormat || '16:9';
    document.querySelectorAll('#thFormatTabs [data-th-format]').forEach((b) => b.classList.toggle('active', b === btn));
    renderThumbnailCanvas();
  });
});
document.querySelectorAll('#thPresetGrid [data-th-preset]').forEach((btn) => {
  btn.addEventListener('click', () => {
    thState.preset = btn.dataset.thPreset || 'bold-fire';
    document.querySelectorAll('#thPresetGrid [data-th-preset]').forEach((b) => b.classList.toggle('active', b === btn));
    renderThumbnailCanvas();
  });
});
document.querySelectorAll('#thSwatches [data-th-color]').forEach((btn) => {
  btn.addEventListener('click', () => {
    thState.accent = btn.dataset.thColor || '#ff6a00';
    document.querySelectorAll('#thSwatches [data-th-color]').forEach((b) => b.classList.toggle('active', b === btn));
    renderThumbnailCanvas();
  });
});
document.getElementById('thHeadlineInput')?.addEventListener('input', (e) => {
  thState.headline = e.target.value;
  renderThumbnailCanvas();
});
document.getElementById('thBadgeInput')?.addEventListener('input', (e) => {
  thState.badge = e.target.value;
  renderThumbnailCanvas();
});
document.getElementById('thSubtextInput')?.addEventListener('input', (e) => {
  thState.subtext = e.target.value;
  renderThumbnailCanvas();
});
document.getElementById('thZoomSlider')?.addEventListener('input', (e) => {
  thState.zoom = Number(e.target.value) / 100;
  renderThumbnailCanvas();
});
document.getElementById('thDarkenSlider')?.addEventListener('input', (e) => {
  thState.darken = Number(e.target.value) / 100;
  renderThumbnailCanvas();
});
document.getElementById('thSizeSlider')?.addEventListener('input', (e) => {
  thState.textScale = Number(e.target.value) / 100;
  renderThumbnailCanvas();
});
document.getElementById('thUploadInput')?.addEventListener('change', (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    thState.selectedId = '';
    renderThumbnailMediaGrid();
    thLoadImageUrl(String(reader.result));
    const note = document.getElementById('thSourceNote');
    if (note) note.textContent = `Uploaded photo: ${file.name}`;
  };
  reader.readAsDataURL(file);
});
document.getElementById('thDownloadBtn')?.addEventListener('click', () => {
  const canvas = document.getElementById('thCanvas');
  if (!canvas) return;
  try {
    const url = canvas.toDataURL('image/png');
    const slug = (thState.headline || 'thumbnail')
      .replace(/[*]/g, '')
      .replace(/[^a-zA-Z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .toLowerCase()
      .slice(0, 40) || 'thumbnail';
    const a = document.createElement('a');
    a.href = url;
    a.download = `flect-${slug}-${thState.format === '9:16' ? '9x16' : '16x9'}.png`;
    a.click();
    toast('Thumbnail PNG downloaded!');
  } catch {
    toast('Could not export this image — try uploading it directly.', 'bad');
  }
});
