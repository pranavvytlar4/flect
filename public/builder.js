/* ============================================================
   FLECT Content Hub, Trigger Chooser & Live Split Flow Builder
   ============================================================ */
(function () {
  const SUGGESTED_KEYWORDS = ['link', 'shop', 'order', 'buy', 'price', 'discount', 'info', 'details'];

  const builderState = {
    open: false,
    editRuleId: null,
    mode: 'comment', // 'comment' | 'mention' | 'dm'
    previewTab: 'trigger', // 'trigger' | 'dm'
    anyPost: true,
    targetMediaId: '',
    anyWord: false,
    keywords: 'link',
    publicReplyEnabled: false,
    publicReplyText: 'Just sent you a DM!',
    requireFollow: false,
    followPromptText: '',
    replyText: '',
    quickReplies: [],
    name: '',
    matchType: 'contains',
    priority: 50,
    caseSensitive: false,
    contentTab: 'posts', // 'posts' | 'stories'
    storiesCache: {},
  };

  function el(id) {
    return document.getElementById(id);
  }

  function safeEsc(s) {
    return String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function shortAge(iso) {
    if (!iso) return '';
    const ms = Date.now() - Date.parse(iso);
    if (!Number.isFinite(ms) || ms < 0) return '';
    const days = Math.floor(ms / 86400000);
    if (days < 1) return 'Today';
    if (days < 30) return `${days}d ago`;
    const months = Math.floor(days / 30);
    if (months < 12) return `${months} month${months === 1 ? '' : 's'} ago`;
    const years = Math.floor(months / 12);
    return `${years} year${years === 1 ? '' : 's'} ago`;
  }

  function getSelectedIgMedia() {
    const accId = state.selectedAccountId;
    const list = (accId && state.igMediaCache[accId]?.media) || [];
    return list.find((m) => m.id === builderState.targetMediaId) || list[0] || null;
  }

  /* ---- 1. Content Hub (Posts & Reels + Stories) ---- */
  window.loadContentHub = async function loadContentHub(force = false) {
    const postsPanel = el('contentPostsPanel');
    const storiesPanel = el('contentStoriesPanel');
    if (!postsPanel || !storiesPanel) return;

    postsPanel.classList.toggle('hidden', builderState.contentTab !== 'posts');
    storiesPanel.classList.toggle('hidden', builderState.contentTab !== 'stories');
    document.querySelectorAll('[data-content-tab]').forEach((b) => {
      b.classList.toggle('active', b.dataset.contentTab === builderState.contentTab);
    });

    if (!state.selectedAccountId) {
      postsPanel.innerHTML = `<article class="bento-card"><div class="empty-state">Connect or select an Instagram account to view your Posts, Reels &amp; Stories.</div></article>`;
      storiesPanel.innerHTML = `<article class="bento-card"><div class="empty-state">Connect or select an Instagram account to view your Stories.</div></article>`;
      return;
    }

    const accId = state.selectedAccountId;
    const handle = state.selectedAccount?.username || 'account';
    const initials = handle.slice(0, 2).toUpperCase();

    if (builderState.contentTab === 'posts') {
      if (force || !state.igMediaCache[accId]) {
        postsPanel.innerHTML = `<article class="bento-card"><div class="empty-state">Loading your Instagram Posts &amp; Reels…</div></article>`;
        try {
          const r = await api(`/api/accounts/${encodeURIComponent(accId)}/media?limit=24`);
          state.igMediaCache[accId] = { media: r.media || [], warning: r.warning || null };
        } catch (err) {
          state.igMediaCache[accId] = { media: [], warning: err.message };
        }
      }
      const { media, warning } = state.igMediaCache[accId];
      if (!media || media.length === 0) {
        postsPanel.innerHTML = `<article class="bento-card"><div class="empty-state">${
          warning
            ? `Could not load Posts/Reels: ${safeEsc(warning)}`
            : 'No Instagram Posts or Reels found on this account yet.'
        }</div></article>`;
        return;
      }

      const automatedByMedia = new Map();
      for (const r of state.rules || []) {
        if (r.isActive && r.targetMediaId) {
          automatedByMedia.set(r.targetMediaId, r);
        }
      }

      const cards = media
        .slice(0, 10)
        .map((m) => {
          const rule = automatedByMedia.get(m.id);
          const typeLabel = m.productType === 'REELS' ? 'REEL' : m.mediaType === 'VIDEO' ? 'VIDEO' : 'POST';
          const cap = (m.caption || '').trim() || `Post ${m.id.slice(-6)}`;
          const likes = typeof m.likeCount === 'number' ? m.likeCount : '—';
          const cmts = typeof m.commentsCount === 'number' ? m.commentsCount : '—';
          return `<article class="cf-ig-card">
            <div class="cf-ig-head">
              <span class="row" style="gap:7px;min-width:0;">
                <span class="cf-ig-avatar">${safeEsc(initials)}</span>
                <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${safeEsc(handle)}</span>
              </span>
              <span class="muted">&middot;&middot;&middot;</span>
            </div>
            <div class="cf-ig-media">
              ${m.thumbnailUrl ? `<img src="${safeEsc(m.thumbnailUrl)}" alt="${safeEsc(cap.slice(0, 40))}" loading="lazy" />` : `<span class="muted" style="font-size:0.75rem;">No preview</span>`}
              <span class="media-tile-badge">${typeLabel}</span>
            </div>
            <div class="cf-ig-body">
              <div class="cf-ig-actions">
                <span class="cf-ig-icons">
                  <span class="cf-ig-stat" title="Likes">&#9825; ${likes}</span>
                  <span class="cf-ig-stat" title="Comments">&#128172; ${cmts}</span>
                </span>
                ${rule ? '<span class="badge good" style="font-size:0.62rem;">Live</span>' : ''}
              </div>
              <div class="cf-ig-caption"><strong>${safeEsc(handle)}</strong> ${safeEsc(cap)}</div>
              <div class="cf-ig-date">${safeEsc(shortAge(m.timestamp))}</div>
              <button type="button" class="cf-ig-cta ${rule ? 'is-automated' : ''}" data-setup-media="${safeEsc(m.id)}" data-edit-rule-id="${rule ? safeEsc(rule.id) : ''}">
                ${rule ? 'Edit Automation' : 'Set up Automation'}
              </button>
            </div>
          </article>`;
        })
        .join('');

      const rows = media
        .map((m) => {
          const rule = automatedByMedia.get(m.id);
          const cap = (m.caption || '').trim() || `Post ${m.id.slice(-6)}`;
          const likes = typeof m.likeCount === 'number' ? m.likeCount : '-';
          const cmts = typeof m.commentsCount === 'number' ? m.commentsCount : '-';
          return `<tr>
            <td>
              <div class="cf-post-cell">
                <div class="cf-post-thumb">
                  ${m.thumbnailUrl ? `<img src="${safeEsc(m.thumbnailUrl)}" alt="" loading="lazy" />` : ''}
                </div>
                <div style="min-width:0;">
                  <div class="cf-post-title">${safeEsc(cap)}</div>
                  <div class="muted" style="font-size:0.72rem;">${safeEsc(shortAge(m.timestamp))}</div>
                </div>
              </div>
            </td>
            <td>${rule ? `<span class="badge good">Automated</span>` : `<span class="badge">Not Automated</span>`}</td>
            <td class="mono">${likes}</td>
            <td class="mono">${cmts}</td>
            <td style="text-align:right;">
              <button type="button" class="btn-primary btn-sm" data-setup-media="${safeEsc(m.id)}" data-edit-rule-id="${rule ? safeEsc(rule.id) : ''}">
                ${rule ? 'Edit Rule' : 'Set up Automation'}
              </button>
            </td>
          </tr>`;
        })
        .join('');

      postsPanel.innerHTML = `
        <div class="stack" style="gap:10px;">
          <div>
            <h2 style="margin:0;font-size:1rem;">Recent Posts</h2>
            <div class="muted" style="font-size:0.8rem;">Your latest Instagram posts &amp; reels. Set up automations when people comment.</div>
          </div>
          <div class="cf-carousel-wrap">
            <div class="cf-carousel">${cards}</div>
          </div>
        </div>
        <div class="stack" style="gap:10px;">
          <div>
            <h2 style="margin:0;font-size:1rem;">All Content</h2>
            <div class="muted" style="font-size:0.8rem;">View and manage automations for all your posts and reels.</div>
          </div>
          <div class="cf-table-wrap">
            <table class="cf-table">
              <thead>
                <tr>
                  <th>Post</th>
                  <th>Status</th>
                  <th>Likes</th>
                  <th>Comments</th>
                  <th style="text-align:right;">Action</th>
                </tr>
              </thead>
              <tbody>${rows}</tbody>
            </table>
          </div>
        </div>`;

      postsPanel.querySelectorAll('[data-setup-media]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const ruleId = btn.dataset.editRuleId;
          if (ruleId) {
            const existing = state.rules.find((r) => r.id === ruleId);
            if (existing) {
              window.openFlowBuilder({ existing });
              return;
            }
          }
          window.openFlowBuilder({ mode: 'comment', targetMediaId: btn.dataset.setupMedia });
        });
      });
    } else {
      if (force || !builderState.storiesCache[accId]) {
        storiesPanel.innerHTML = `<article class="bento-card"><div class="empty-state">Checking active Instagram Stories…</div></article>`;
        try {
          const r = await api(`/api/accounts/${encodeURIComponent(accId)}/stories`);
          builderState.storiesCache[accId] = { stories: r.stories || [], warning: r.warning || null };
        } catch (err) {
          builderState.storiesCache[accId] = { stories: [], warning: err.message };
        }
      }
      const { stories } = builderState.storiesCache[accId];
      if (!stories || stories.length === 0) {
        storiesPanel.innerHTML = `
          <div class="stack" style="gap:14px;">
            <div>
              <h2 style="margin:0;font-size:1rem;">Recent Stories</h2>
              <div class="muted" style="font-size:0.8rem;">Your latest Instagram stories (last 24 hours). Set up automations to reply when viewers react or mention you.</div>
            </div>
            <article class="bento-card cf-story-empty">
              <div class="cf-story-empty-ico">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="18" x="3" y="3" rx="3"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.09-3.09a2 2 0 0 0-2.82 0L6 21"/></svg>
              </div>
              <strong style="font-size:0.98rem;">No Stories Available</strong>
              <div class="muted" style="max-width:380px;">We couldn&rsquo;t find any active stories right now. You can still set up a Story automation for all future stories!</div>
              <button type="button" class="btn-primary btn-sm" id="setupAnyStoryBtn" style="margin-top:6px;">+ Set up Story Automation</button>
            </article>
          </div>`;
        el('setupAnyStoryBtn')?.addEventListener('click', () => {
          window.openFlowBuilder({ mode: 'mention' });
        });
      } else {
        const cards = stories
          .map(
            (s) => `<article class="cf-ig-card">
              <div class="cf-ig-head">
                <span class="row" style="gap:7px;"><span class="cf-ig-avatar">${safeEsc(initials)}</span><span>${safeEsc(handle)}</span></span>
                <span class="badge accent" style="font-size:0.6rem;">STORY</span>
              </div>
              <div class="cf-ig-media">
                ${s.thumbnailUrl ? `<img src="${safeEsc(s.thumbnailUrl)}" alt="Story" loading="lazy" />` : `<span class="muted">Story</span>`}
              </div>
              <div class="cf-ig-body">
                <div class="cf-ig-date">${safeEsc(shortAge(s.timestamp) || 'Active')}</div>
                <button type="button" class="cf-ig-cta" data-setup-story="${safeEsc(s.id)}">Set up Automation</button>
              </div>
            </article>`
          )
          .join('');
        storiesPanel.innerHTML = `<div class="stack" style="gap:10px;">
          <h2 style="margin:0;font-size:1rem;">Active Stories (${stories.length})</h2>
          <div class="cf-carousel">${cards}</div>
        </div>`;
        storiesPanel.querySelectorAll('[data-setup-story]').forEach((btn) => {
          btn.addEventListener('click', () => {
            window.openFlowBuilder({ mode: 'mention', targetMediaId: btn.dataset.setupStory });
          });
        });
      }
    }
  };

  /* ---- 2. Trigger Chooser Modal (Screenshot 8) ---- */
  window.openTriggerChooser = function openTriggerChooser() {
    if (!state.selectedAccountId) {
      toast('Select or connect an Instagram account first.', 'bad');
      return;
    }
    el('triggerChooserModal')?.classList.remove('hidden');
  };

  window.closeTriggerChooser = function closeTriggerChooser() {
    el('triggerChooserModal')?.classList.add('hidden');
  };

  /* ---- 3. Split Live Flow Builder (Screenshots 3-7) ---- */
  function renderPhonePreview() {
    const screen = el('builderPhoneScreen');
    if (!screen) return;
    const handle = state.selectedAccount?.username || 'pranavvaitla';
    const initials = handle.slice(0, 2).toUpperCase();
    const firstKw = (builderState.keywords || 'LINK').split(',')[0].trim() || 'LINK';
    const previewKw = builderState.anyWord ? 'Nice reel!' : firstKw.toUpperCase();
    const replyPreview = (builderState.replyText || 'Set up a message').replace(/\{\{\s*username\s*\}\}/gi, handle).replace(/\{\{\s*keyword\s*\}\}/gi, firstKw);
    const gatePreview = (builderState.followPromptText || `Hey! Follow @${handle} first, then tap the button below to unlock your reply.`).replace(/\{\{\s*username\s*\}\}/gi, handle);

    const tabs = el('builderPreviewTabs');
    if (tabs) {
      tabs.classList.toggle('hidden', builderState.mode === 'dm');
      tabs.querySelectorAll('[data-bp-tab]').forEach((b) => {
        b.classList.toggle('active', b.dataset.bpTab === builderState.previewTab);
      });
    }

    if (builderState.previewTab === 'trigger' && builderState.mode === 'comment') {
      const m = getSelectedIgMedia();
      const cap = m?.caption || 'Your post caption appears here...';
      const likes = typeof m?.likeCount === 'number' ? `${m.likeCount} likes` : 'Likes';
      screen.innerHTML = `
        <div class="bp-post-head">
          <span class="row" style="gap:7px;">
            <span class="cf-ig-avatar">${safeEsc(initials)}</span>
            <span>${safeEsc(handle)}</span>
          </span>
          <span style="opacity:0.6;">&middot;&middot;&middot;</span>
        </div>
        <div class="bp-post-img">
          ${m?.thumbnailUrl ? `<img src="${safeEsc(m.thumbnailUrl)}" alt="Preview" />` : `<span style="color:rgba(255,255,255,0.45);font-size:0.78rem;">Select a Post or Reel</span>`}
        </div>
        <div class="bp-post-meta">
          <div style="display:flex;gap:12px;font-size:0.86rem;">&#9825; &#128172; &#10148;</div>
          <strong>${safeEsc(likes)}</strong>
          <div style="color:rgba(255,255,255,0.85);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;"><strong>${safeEsc(handle)}</strong> ${safeEsc(cap)}</div>
        </div>
        <div class="bp-comment-pill">
          <div style="font-size:0.64rem;color:rgba(255,255,255,0.5);text-transform:uppercase;letter-spacing:0.06em;">Incoming Comment</div>
          <div style="font-size:0.76rem;"><strong>viewer</strong> ${safeEsc(previewKw)}</div>
          ${builderState.publicReplyEnabled && builderState.publicReplyText ? `<div style="font-size:0.7rem;color:#cde738;padding-left:10px;border-left:2px solid #cde738;"><strong>${safeEsc(handle)}</strong> ${safeEsc(builderState.publicReplyText)}</div>` : ''}
        </div>`;
      return;
    }

    if (builderState.previewTab === 'trigger' && builderState.mode === 'mention') {
      screen.innerHTML = `
        <div class="bp-story-screen">
          <div class="bp-story-top">
            <div class="bp-story-progress"><span></span></div>
            <div class="row" style="justify-content:space-between;font-size:0.74rem;font-weight:700;">
              <span class="row" style="gap:7px;"><span class="cf-ig-avatar">${safeEsc(initials)}</span><span>${safeEsc(handle)}</span> <span style="opacity:0.55;">7m</span></span>
              <span style="opacity:0.65;">&times;</span>
            </div>
          </div>
          <div class="bp-story-center">
            <span style="font-size:1.5rem;">&#10024;</span>
            <span>Your Story Content</span>
          </div>
          <div class="bp-story-input">
            <span>${safeEsc(previewKw)}</span>
            <span style="opacity:0.7;">&#9825; &#10148;</span>
          </div>
        </div>`;
      return;
    }

    // DM Reply Preview
    const qrHtml = (builderState.quickReplies || [])
      .filter((q) => q.title)
      .map((q) => `<span class="bp-qr-chip">${safeEsc(q.title)}</span>`)
      .join('');

    screen.innerHTML = `
      <div class="bp-dm-head">
        <span style="opacity:0.65;">&larr;</span>
        <span class="cf-ig-avatar">${safeEsc(initials)}</span>
        <span>${safeEsc(handle)}</span>
      </div>
      <div class="bp-dm-thread">
        <div style="text-align:center;font-size:0.62rem;color:rgba(255,255,255,0.4);">Today 9:08 AM</div>
        <div class="bp-bubble-in">${safeEsc(previewKw)}</div>
        ${builderState.requireFollow ? `<div class="bp-bubble-gate">${safeEsc(gatePreview)}</div><div class="bp-qr-row"><span class="bp-qr-chip">Followed! Unlock</span></div>` : ''}
        <div class="bp-bubble-out">${safeEsc(replyPreview)}</div>
        ${qrHtml ? `<div class="bp-qr-row">${qrHtml}</div>` : ''}
      </div>
      <div class="bp-dm-bar">Message...</div>`;
  }

  function renderBuilderSteps() {
    const panel = el('builderSidebar');
    if (!panel) return;
    const isComment = builderState.mode === 'comment';
    const isStory = builderState.mode === 'mention';
    const stepKwNum = isComment || isStory ? 2 : 1;
    const stepGateNum = isComment ? 3 : 2;
    const stepReplyNum = isComment ? 4 : isStory ? 2 : 3;

    const accId = state.selectedAccountId;
    const mediaItems = (accId && state.igMediaCache[accId]?.media) || [];

    const mediaStripHtml = isComment
      ? `<div class="b-step">
          <div class="b-step-head"><span class="b-step-num">1</span><span>When a user comments on</span></div>
          <div class="b-option-row">
            <span>A specific post or reel</span>
            <label class="switch">
              <input type="checkbox" id="bSpecificPostToggle" ${!builderState.anyPost ? 'checked' : ''} />
              <span class="switch-track"><span class="switch-thumb"></span></span>
            </label>
          </div>
          ${!builderState.anyPost ? `<div class="b-media-strip" id="bMediaStrip">
            ${mediaItems.length === 0 ? `<div class="muted" style="grid-column:span 3;font-size:0.74rem;padding:6px;">No Reels loaded yet.</div>` : mediaItems.map((m) => {
              const sel = builderState.targetMediaId === m.id;
              return `<button type="button" class="media-tile ${sel ? 'is-selected' : ''}" data-b-media="${safeEsc(m.id)}" title="${safeEsc(m.caption || m.id)}">
                <div class="media-tile-thumb ig">
                  ${m.thumbnailUrl ? `<img src="${safeEsc(m.thumbnailUrl)}" alt="" loading="lazy" />` : `<span class="muted" style="font-size:0.65rem;">Post</span>`}
                  <span class="media-tile-check">&#10003;</span>
                </div>
              </button>`;
            }).join('')}
          </div>` : ''}
          <div class="b-or">OR</div>
          <div class="b-option-row">
            <span>Any post or reel</span>
            <label class="switch">
              <input type="checkbox" id="bAnyPostToggle" ${builderState.anyPost ? 'checked' : ''} />
              <span class="switch-track"><span class="switch-thumb"></span></span>
            </label>
          </div>
        </div>`
      : isStory
        ? `<div class="b-step">
            <div class="b-step-head"><span class="b-step-num">1</span><span>When a user replies to</span></div>
            <div class="b-option-row">
              <span>Any story or mention</span>
              <span class="badge good">Active</span>
            </div>
          </div>`
        : '';

    const kwHeading = isComment
      ? 'And his/her comment has'
      : isStory
        ? 'And his/her reply contains'
        : 'When someone DMs you with';

    const gateHtml = !isStory
      ? `<div class="b-step">
          <div class="b-step-head"><span class="b-step-num">${stepGateNum}</span><span>They will optionally get</span></div>
          <div class="b-option-row">
            <div>
              <div style="font-size:0.8rem;font-weight:700;">Require Follow to Unlock</div>
              <div class="muted" style="font-size:0.7rem;">Ask them to follow before sending the link</div>
            </div>
            <label class="switch">
              <input type="checkbox" id="bRequireFollowToggle" ${builderState.requireFollow ? 'checked' : ''} />
              <span class="switch-track"><span class="switch-thumb"></span></span>
            </label>
          </div>
          ${builderState.requireFollow ? `<textarea id="bFollowPromptInput" class="input" style="min-height:62px;font-size:0.78rem;" placeholder="Hey! Follow @{{username}} first, then tap below to unlock your reply.">${safeEsc(builderState.followPromptText)}</textarea>` : ''}
        </div>`
      : '';

    const qrRows = (builderState.quickReplies || [])
      .map(
        (q, i) => `<div class="row" style="gap:6px;">
          <input class="input" data-b-qr-title="${i}" maxlength="20" placeholder="Label (max 20)" value="${safeEsc(q.title)}" style="flex:1;padding:6px 8px;font-size:0.76rem;" />
          <input class="input" data-b-qr-payload="${i}" placeholder="Trigger" value="${safeEsc(q.payload)}" style="flex:1;padding:6px 8px;font-size:0.76rem;" />
          <button type="button" class="btn-danger btn-sm" data-b-qr-del="${i}">&times;</button>
        </div>`
      )
      .join('');

    const finalReplyStepNum = isStory ? 3 : stepReplyNum;

    panel.innerHTML = `
      ${mediaStripHtml}

      <div class="b-step">
        <div class="b-step-head"><span class="b-step-num">${stepKwNum}</span><span>${kwHeading}</span></div>
        <div class="b-option-row">
          <span>A specific keyword</span>
          <label class="switch">
            <input type="checkbox" id="bSpecificKwToggle" ${!builderState.anyWord ? 'checked' : ''} />
            <span class="switch-track"><span class="switch-thumb"></span></span>
          </label>
        </div>
        ${!builderState.anyWord ? `
          <input id="bKeywordsInput" class="input" style="font-size:0.82rem;" placeholder="e.g. link, price, info" value="${safeEsc(builderState.keywords)}" />
          <div class="b-kw-chips">
            ${SUGGESTED_KEYWORDS.map((kw) => `<button type="button" class="b-kw-chip" data-b-add-kw="${kw}">${kw}</button>`).join('')}
          </div>
        ` : ''}
        <div class="b-or">OR</div>
        <div class="b-option-row">
          <span>Any word</span>
          <label class="switch">
            <input type="checkbox" id="bAnyWordToggle" ${builderState.anyWord ? 'checked' : ''} />
            <span class="switch-track"><span class="switch-thumb"></span></span>
          </label>
        </div>
        ${isComment ? `
          <div class="b-option-row">
            <div>
              <div style="font-size:0.79rem;font-weight:700;">Public comment reply</div>
              <div class="muted" style="font-size:0.69rem;">Boost engagement under the Reel</div>
            </div>
            <label class="switch">
              <input type="checkbox" id="bPubReplyToggle" ${builderState.publicReplyEnabled ? 'checked' : ''} />
              <span class="switch-track"><span class="switch-thumb"></span></span>
            </label>
          </div>
          ${builderState.publicReplyEnabled ? `<input id="bPubReplyInput" class="input" style="font-size:0.8rem;" placeholder="Just sent you a DM!" value="${safeEsc(builderState.publicReplyText)}" />` : ''}
        ` : ''}
      </div>

      ${gateHtml}

      <div class="b-step">
        <div class="b-step-head"><span class="b-step-num">${finalReplyStepNum}</span><span>And they will get a DM with</span></div>
        <div class="row" style="gap:6px;">
          <button type="button" class="b-kw-chip" data-b-insert="{{username}}">+ {{username}}</button>
          <button type="button" class="b-kw-chip" data-b-insert="{{keyword}}">+ {{keyword}}</button>
        </div>
        <textarea id="bReplyInput" class="input" maxlength="1000" style="min-height:92px;font-size:0.82rem;" placeholder="Enter your message here...">${safeEsc(builderState.replyText)}</textarea>
        <div class="b-char-count" id="bCharCount">${(builderState.replyText || '').length}/1000 characters</div>
        <div class="stack" style="gap:6px;">
          ${qrRows}
          <button type="button" class="btn btn-sm" id="bAddQrBtn" style="width:100%;">+ Add Quick Reply Button</button>
        </div>
      </div>

      <div class="b-step">
        <details class="b-details">
          <summary><span>Advanced Settings</span><span>&#9662;</span></summary>
          <div class="stack" style="gap:10px;padding-top:10px;">
            <label class="field">Match Type
              <select id="bMatchType" class="input">
                <option value="contains" ${builderState.matchType === 'contains' ? 'selected' : ''}>Contains keyword</option>
                <option value="exact" ${builderState.matchType === 'exact' ? 'selected' : ''}>Exact match</option>
                <option value="starts_with" ${builderState.matchType === 'starts_with' ? 'selected' : ''}>Starts with</option>
                <option value="regex" ${builderState.matchType === 'regex' ? 'selected' : ''}>Regex</option>
              </select>
            </label>
            <label class="field">Priority (lower runs first)
              <input id="bPriority" class="input" type="number" value="${builderState.priority}" />
            </label>
            <label class="switch">
              <input id="bCaseSensitive" type="checkbox" ${builderState.caseSensitive ? 'checked' : ''} />
              <span class="switch-track"><span class="switch-thumb"></span></span>
              <span style="font-size:0.78rem;">Case sensitive</span>
            </label>
          </div>
        </details>
      </div>
    `;

    // Bind events
    el('bSpecificPostToggle')?.addEventListener('change', (e) => {
      builderState.anyPost = !e.target.checked;
      renderBuilderSteps();
      renderPhonePreview();
    });
    el('bAnyPostToggle')?.addEventListener('change', (e) => {
      builderState.anyPost = e.target.checked;
      renderBuilderSteps();
      renderPhonePreview();
    });
    panel.querySelectorAll('[data-b-media]').forEach((tile) => {
      tile.addEventListener('click', () => {
        builderState.targetMediaId = tile.dataset.bMedia;
        builderState.previewTab = 'trigger';
        renderBuilderSteps();
        renderPhonePreview();
      });
    });

    el('bSpecificKwToggle')?.addEventListener('change', (e) => {
      builderState.anyWord = !e.target.checked;
      renderBuilderSteps();
      renderPhonePreview();
    });
    el('bAnyWordToggle')?.addEventListener('change', (e) => {
      builderState.anyWord = e.target.checked;
      renderBuilderSteps();
      renderPhonePreview();
    });
    el('bKeywordsInput')?.addEventListener('input', (e) => {
      builderState.keywords = e.target.value;
      renderPhonePreview();
    });
    panel.querySelectorAll('[data-b-add-kw]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const kw = btn.dataset.bAddKw;
        const list = (builderState.keywords || '').split(',').map((x) => x.trim()).filter(Boolean);
        if (!list.includes(kw)) list.push(kw);
        builderState.keywords = list.join(', ');
        renderBuilderSteps();
        renderPhonePreview();
      });
    });

    el('bPubReplyToggle')?.addEventListener('change', (e) => {
      builderState.publicReplyEnabled = e.target.checked;
      renderBuilderSteps();
      renderPhonePreview();
    });
    el('bPubReplyInput')?.addEventListener('input', (e) => {
      builderState.publicReplyText = e.target.value;
      renderPhonePreview();
    });

    el('bRequireFollowToggle')?.addEventListener('change', (e) => {
      builderState.requireFollow = e.target.checked;
      builderState.previewTab = 'dm';
      renderBuilderSteps();
      renderPhonePreview();
    });
    el('bFollowPromptInput')?.addEventListener('input', (e) => {
      builderState.followPromptText = e.target.value;
      renderPhonePreview();
    });

    el('bReplyInput')?.addEventListener('input', (e) => {
      builderState.replyText = e.target.value;
      builderState.previewTab = 'dm';
      const cnt = el('bCharCount');
      if (cnt) cnt.textContent = `${e.target.value.length}/1000 characters`;
      renderPhonePreview();
    });
    panel.querySelectorAll('[data-b-insert]').forEach((btn) => {
      btn.addEventListener('click', () => {
        builderState.replyText += btn.dataset.bInsert;
        builderState.previewTab = 'dm';
        renderBuilderSteps();
        renderPhonePreview();
      });
    });

    el('bAddQrBtn')?.addEventListener('click', () => {
      if (builderState.quickReplies.length >= 13) return;
      builderState.quickReplies.push({ title: 'Get Link', payload: 'link' });
      builderState.previewTab = 'dm';
      renderBuilderSteps();
      renderPhonePreview();
    });
    panel.querySelectorAll('[data-b-qr-title]').forEach((inp) => {
      inp.addEventListener('input', (e) => {
        builderState.quickReplies[Number(inp.dataset.bQrTitle)].title = e.target.value;
        renderPhonePreview();
      });
    });
    panel.querySelectorAll('[data-b-qr-payload]').forEach((inp) => {
      inp.addEventListener('input', (e) => {
        builderState.quickReplies[Number(inp.dataset.bQrPayload)].payload = e.target.value;
      });
    });
    panel.querySelectorAll('[data-b-qr-del]').forEach((btn) => {
      btn.addEventListener('click', () => {
        builderState.quickReplies.splice(Number(btn.dataset.bQrDel), 1);
        renderBuilderSteps();
        renderPhonePreview();
      });
    });

    el('bMatchType')?.addEventListener('change', (e) => { builderState.matchType = e.target.value; });
    el('bPriority')?.addEventListener('input', (e) => { builderState.priority = Number(e.target.value) || 50; });
    el('bCaseSensitive')?.addEventListener('change', (e) => { builderState.caseSensitive = e.target.checked; });
  }

  window.openFlowBuilder = async function openFlowBuilder(opts = {}) {
    if (!state.selectedAccountId) {
      toast('Select or connect an Instagram account first.', 'bad');
      return;
    }
    window.closeTriggerChooser();
    const existing = opts.existing || null;
    if (existing) {
      const ch = existing.channels?.[0] || 'dm';
      builderState.editRuleId = existing.id;
      builderState.mode = ch === 'comment' ? 'comment' : ch === 'mention' ? 'mention' : 'dm';
      builderState.anyPost = !existing.targetMediaId;
      builderState.targetMediaId = existing.targetMediaId || '';
      builderState.anyWord = existing.matchType === 'regex' && existing.keywords?.[0] === '.*';
      builderState.keywords = builderState.anyWord ? '' : (existing.keywords || []).join(', ');
      builderState.publicReplyEnabled = Boolean(existing.publicReplyText);
      builderState.publicReplyText = existing.publicReplyText || '';
      builderState.requireFollow = Boolean(existing.requireFollow);
      builderState.followPromptText = existing.followPromptText || '';
      builderState.replyText = existing.replyText || '';
      builderState.quickReplies = (existing.quickReplies || []).map((q) => ({ ...q }));
      builderState.name = existing.name || 'Untitled Automation';
      builderState.matchType = builderState.anyWord ? 'contains' : existing.matchType || 'contains';
      builderState.priority = existing.priority ?? 50;
      builderState.caseSensitive = Boolean(existing.caseSensitive);
    } else {
      builderState.editRuleId = null;
      builderState.mode = opts.mode || 'comment';
      builderState.anyPost = !opts.targetMediaId;
      builderState.targetMediaId = opts.targetMediaId || '';
      builderState.anyWord = false;
      builderState.keywords = opts.mode === 'mention' ? 'story_mention' : 'link';
      builderState.publicReplyEnabled = builderState.mode === 'comment';
      builderState.publicReplyText = 'Just sent you a DM!';
      builderState.requireFollow = false;
      builderState.followPromptText = '';
      builderState.replyText =
        opts.mode === 'mention'
          ? 'Thanks so much for mentioning @{{username}} in your story!'
          : 'Hey! Here is the link you asked for: https://';
      builderState.quickReplies = [];
      builderState.name =
        opts.mode === 'comment'
          ? 'Reel Comment → DM'
          : opts.mode === 'mention'
            ? 'Story Reply Automation'
            : 'DM Keyword Auto-Reply';
      builderState.matchType = 'contains';
      builderState.priority = 50;
      builderState.caseSensitive = false;
    }

    builderState.previewTab = builderState.mode === 'dm' ? 'dm' : 'trigger';
    builderState.open = true;
    el('builderRuleName').value = builderState.name;
    el('builderOverlay').classList.remove('hidden');

    if (builderState.mode === 'comment' && !state.igMediaCache[state.selectedAccountId]) {
      renderBuilderSteps();
      renderPhonePreview();
      try {
        const r = await api(`/api/accounts/${encodeURIComponent(state.selectedAccountId)}/media?limit=18`);
        state.igMediaCache[state.selectedAccountId] = { media: r.media || [], warning: r.warning || null };
      } catch {}
    }

    renderBuilderSteps();
    renderPhonePreview();
  };

  window.closeFlowBuilder = function closeFlowBuilder() {
    builderState.open = false;
    el('builderOverlay')?.classList.add('hidden');
  };

  async function saveFlowBuilder(isActive) {
    if (!state.selectedAccountId) return;
    const name = (el('builderRuleName')?.value || '').trim() || 'Untitled Automation';
    const keywords = builderState.anyWord ? '.*' : (builderState.keywords || '').trim();
    const matchType = builderState.anyWord ? 'regex' : builderState.matchType;
    const replyText = (builderState.replyText || '').trim();

    if (!keywords) {
      toast('Enter at least one keyword or enable "Any word".', 'bad');
      return;
    }
    if (!replyText) {
      toast('Enter the DM reply message first.', 'bad');
      return;
    }

    const payload = {
      name,
      matchType,
      keywords,
      priority: builderState.priority,
      replyText,
      publicReplyText: builderState.mode === 'comment' && builderState.publicReplyEnabled ? builderState.publicReplyText : '',
      targetMediaId: builderState.mode === 'comment' && !builderState.anyPost ? builderState.targetMediaId : '',
      channels: [builderState.mode],
      requireFollow: builderState.mode === 'mention' ? false : builderState.requireFollow,
      followPromptText: builderState.followPromptText,
      caseSensitive: builderState.caseSensitive,
      quickReplies: builderState.quickReplies.filter((q) => q.title.trim().length > 0),
      isActive,
    };

    try {
      if (builderState.editRuleId) {
        await api(`/api/accounts/${encodeURIComponent(state.selectedAccountId)}/rules/${encodeURIComponent(builderState.editRuleId)}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        toast(isActive ? 'Automation updated & live!' : 'Draft saved.');
      } else {
        await api(`/api/accounts/${encodeURIComponent(state.selectedAccountId)}/rules`, {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        toast(isActive ? 'Automation started!' : 'Draft saved.');
      }
      window.closeFlowBuilder();
      await selectAccount(state.selectedAccountId);
      if (state.activeView === 'content') {
        void window.loadContentHub(false);
      }
    } catch (err) {
      toast(err.message, 'bad');
    }
  }

  /* Bind static DOM listeners */
  document.querySelectorAll('[data-content-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      builderState.contentTab = btn.dataset.contentTab;
      void window.loadContentHub(false);
    });
  });
  el('refreshContentBtn')?.addEventListener('click', () => void window.loadContentHub(true));
  el('contentNewAutoBtn')?.addEventListener('click', () => window.openTriggerChooser());

  el('closeTriggerChooserBtn')?.addEventListener('click', () => window.closeTriggerChooser());
  el('triggerChooserModal')?.addEventListener('click', (e) => {
    if (e.target.id === 'triggerChooserModal') window.closeTriggerChooser();
  });
  document.querySelectorAll('[data-choose-trigger]').forEach((btn) => {
    btn.addEventListener('click', () => window.openFlowBuilder({ mode: btn.dataset.chooseTrigger }));
  });
  el('chooserTemplatesLink')?.addEventListener('click', () => {
    window.closeTriggerChooser();
    switchView('rules');
  });

  el('builderBackBtn')?.addEventListener('click', () => window.closeFlowBuilder());
  el('builderSaveDraftBtn')?.addEventListener('click', () => void saveFlowBuilder(false));
  el('builderPublishBtn')?.addEventListener('click', () => void saveFlowBuilder(true));
  el('builderPreviewTabs')?.querySelectorAll('[data-bp-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      builderState.previewTab = btn.dataset.bpTab;
      renderPhonePreview();
    });
  });
})();
