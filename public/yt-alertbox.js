/**
 * FLECT Live Studio — Alert Box, 15 Widgets Gallery & 6 Original Theme Presets.
 * Reuses existing YouTube auth & backend persistence (`youtube_feature_settings`).
 * Zero copyrighted assets, zero fake Pro upsells, zero internal hosting notes.
 */

const ALERT_EVENTS = [
  { key: 'subscribers', label: 'Subscribers', icon: '🔔' },
  { key: 'members', label: 'Members', icon: '⭐' },
  { key: 'superchats', label: 'Super Chats', icon: '💬' },
  { key: 'superstickers', label: 'Super Stickers', icon: '🎉' },
  { key: 'tips', label: 'Tips', icon: '💎' },
  { key: 'custom', label: 'Custom Event', icon: '⚡' },
];

const FONTS = ['Plus Jakarta Sans', 'Inter', 'Poppins', 'Montserrat', 'Space Grotesk'];
const esc = (v) =>
  String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const localState = {
  alertSection: 'subscribers',
  previewBg: 'checker',
  showAlertUrl: false,
  widgetCat: 'All',
  widgetSearch: '',
  activeWidgetId: '',
};

export function renderAlertBoxTab({ root, shellHtml, bindShellNav, apiJson, notify, channelId, studioData, onRefresh, onOpenThemes }) {
  const ab = studioData.alertBox;
  const overlayUrl = studioData.overlayUrls?.alertbox || '';
  const previewUrl = overlayUrl ? `${overlayUrl}&preview=1` : '';
  const sec = localState.alertSection;
  const isGeneral = sec === 'general';
  const ev = !isGeneral ? ab.events?.[sec] || ab.events.subscribers : null;

  const subTabs = [
    { key: 'general', label: 'General Settings' },
    ...ALERT_EVENTS.map((e) => ({ key: e.key, label: `${e.icon} ${e.label}` })),
  ];

  const maskedUrl = overlayUrl ? overlayUrl.replace(/sig=[^&]+/, 'sig=••••••••••••') : '';

  const editorHtml = isGeneral
    ? `
      <div class="stack" style="gap:12px;">
        <h3 style="margin:0;font-size:1rem;">General Alert Settings</h3>
        <div class="form-2col">
          <label class="field">
            <span class="field-label">Alert Delay (seconds)</span>
            <input id="abAlertDelay" class="input" type="number" min="0" max="30" value="${Number(ab.alertDelaySec || 0)}" />
          </label>
          <label class="field">
            <span class="field-label">Moderation Delay (seconds)</span>
            <input id="abModDelay" class="input" type="number" min="0" max="600" value="${Number(ab.moderationDelaySec || 0)}" />
          </label>
        </div>
        <label class="field">
          <span class="field-label">Profanity Filter</span>
          <select id="abProfanity" class="input">
            <option value="mask" ${ab.profanityFilter !== 'off' ? 'selected' : ''}>Replace bad words with ***</option>
            <option value="off" ${ab.profanityFilter === 'off' ? 'selected' : ''}>Off</option>
          </select>
        </label>
        <label class="field">
          <span class="field-label">Custom Bad Words (comma separated)</span>
          <textarea id="abBadWords" class="input" rows="2" placeholder="word1, word2...">${esc((ab.badWords || []).join(', '))}</textarea>
        </label>
        <label class="yt-check-row"><input id="abAnonNames" type="checkbox" ${ab.anonymizeBadNames ? 'checked' : ''} /><span>Hide viewer names that contain blocked words</span></label>
        <label class="yt-check-row"><input id="abParries" type="checkbox" ${ab.parriesEnabled ? 'checked' : ''} /><span>Allow new alerts to interrupt the current alert (Alert Parries)</span></label>
        <div class="row" style="justify-content:flex-end;">
          <button type="button" id="abSaveGeneralBtn" class="btn-primary">Save General Settings</button>
        </div>
      </div>
    `
    : `
      <div class="stack" style="gap:12px;">
        <div class="row" style="justify-content:space-between;align-items:center;">
          <h3 style="margin:0;font-size:1rem;">${esc(ALERT_EVENTS.find((x) => x.key === sec)?.label || sec)} Alert</h3>
          <label class="switch">
            <span class="yt-switch-state" style="font-size:0.78rem;font-weight:700;color:${ev.enabled ? 'var(--good)' : 'var(--muted)'};">${ev.enabled ? 'ON' : 'OFF'}</span>
            <input id="abEvEnabled" type="checkbox" ${ev.enabled ? 'checked' : ''} />
            <span class="switch-track"><span class="switch-thumb"></span></span>
          </label>
        </div>

        <label class="field">
          <span class="field-label">Message Template <span class="muted" style="font-weight:400;">(use {name} and {amount})</span></span>
          <input id="abEvTemplate" class="input" maxlength="160" value="${esc(ev.messageTemplate)}" />
        </label>

        <div class="form-2col">
          <label class="field">
            <span class="field-label">Layout</span>
            <select id="abEvLayout" class="input">
              <option value="above" ${ev.layout === 'above' ? 'selected' : ''}>Icon Above Text</option>
              <option value="side" ${ev.layout === 'side' ? 'selected' : ''}>Icon Beside Text</option>
            </select>
          </label>
          <label class="field">
            <span class="field-label">Animation</span>
            <select id="abEvAnim" class="input">
              <option value="bounce" ${ev.animation === 'bounce' ? 'selected' : ''}>Bounce In</option>
              <option value="slide" ${ev.animation === 'slide' ? 'selected' : ''}>Slide In</option>
              <option value="pop" ${ev.animation === 'pop' ? 'selected' : ''}>Pop</option>
              <option value="fade" ${ev.animation === 'fade' ? 'selected' : ''}>Fade</option>
            </select>
          </label>
        </div>

        <div class="form-2col">
          <label class="field">
            <span class="field-label">Duration (${Number(ev.durationSec)}s)</span>
            <input id="abEvDuration" type="range" min="2" max="20" value="${Number(ev.durationSec)}" />
          </label>
          <label class="field">
            <span class="field-label">Font Size (${Number(ev.fontSize)}px)</span>
            <input id="abEvFontSize" type="range" min="16" max="48" value="${Number(ev.fontSize)}" />
          </label>
        </div>

        <div class="form-2col">
          <label class="field">
            <span class="field-label">Font</span>
            <select id="abEvFont" class="input">
              ${FONTS.map((f) => `<option value="${f}" ${ev.font === f ? 'selected' : ''}>${f}</option>`).join('')}
            </select>
          </label>
          ${['superchats', 'superstickers', 'tips'].includes(sec) ? `
            <label class="field">
              <span class="field-label">Minimum Amount</span>
              <input id="abEvMin" class="input" type="number" min="0" value="${Number(ev.minAmount || 0)}" />
            </label>
          ` : `<div></div>`}
        </div>

        <div class="form-2col">
          <label class="field"><span class="field-label">Text Color</span><input id="abEvTextColor" class="input" type="color" value="${esc(ev.textColor.startsWith('#') ? ev.textColor : '#ffffff')}" style="height:38px;padding:3px;" /></label>
          <label class="field"><span class="field-label">Highlight Color</span><input id="abEvHlColor" class="input" type="color" value="${esc(ev.highlightColor.startsWith('#') ? ev.highlightColor : '#ff6a00')}" style="height:38px;padding:3px;" /></label>
        </div>

        <div class="form-2col">
          <label class="yt-check-row"><input id="abEvSound" type="checkbox" ${ev.soundEnabled ? 'checked' : ''} /><span>Play chime sound (${ev.soundVolume}%)</span></label>
          <label class="yt-check-row"><input id="abEvTts" type="checkbox" ${ev.ttsEnabled ? 'checked' : ''} /><span>Read message aloud (TTS)</span></label>
        </div>
        <div class="form-2col">
          <label class="field"><span class="field-label">Sound Volume</span><input id="abEvSoundVol" type="range" min="0" max="100" value="${Number(ev.soundVolume)}" /></label>
          <label class="field"><span class="field-label">TTS Volume</span><input id="abEvTtsVol" type="range" min="0" max="100" value="${Number(ev.ttsVolume)}" /></label>
        </div>

        <div class="row" style="justify-content:space-between;flex-wrap:wrap;gap:8px;padding-top:6px;">
          <button type="button" id="abApplyAllBtn" class="btn-ghost btn-sm">Apply Style to All Alerts</button>
          <button type="button" id="abSaveEvBtn" class="btn-primary">Save Alert Settings</button>
        </div>
      </div>
    `;

  const html = `
    <article class="bento-card stack" style="gap:12px;">
      <div class="row" style="justify-content:space-between;flex-wrap:wrap;gap:10px;align-items:center;">
        <div>
          <strong style="font-size:0.95rem;">Alert Box Browser Source URL</strong>
          <div class="muted" style="font-size:0.76rem;">Paste into OBS: <strong>Sources &rarr; + &rarr; Browser</strong> (keep this link private).</div>
        </div>
        <button type="button" id="abBrowseThemesBtn" class="btn-ghost btn-sm">Browse Themes</button>
      </div>
      <div class="row" style="gap:8px;flex-wrap:wrap;">
        <input id="abUrlInput" class="input" readonly value="${esc(localState.showAlertUrl ? overlayUrl : maskedUrl)}" style="flex:1;min-width:220px;font-size:0.76rem;" />
        <button type="button" id="abToggleUrlBtn" class="btn-ghost btn-sm">${localState.showAlertUrl ? 'Hide' : 'Show'}</button>
        <button type="button" id="abCopyUrlBtn" class="btn-primary btn-sm">Copy URL</button>
      </div>
    </article>

    <div class="ls-alert-layout">
      <aside class="bento-card ls-alert-nav">
        ${subTabs.map((t) => `<button type="button" class="ls-alert-nav-btn ${sec === t.key ? 'active' : ''}" data-ab-sec="${t.key}">${esc(t.label)}</button>`).join('')}
      </aside>

      <article class="bento-card">${editorHtml}</article>

      <article class="bento-card stack" style="gap:12px;">
        <div class="row" style="justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
          <strong style="font-size:0.95rem;">Live Preview</strong>
          <div class="ls-chip-row">
            ${[['checker', 'Clear'], ['dark', 'Black'], ['green', 'Green']].map(([bg, lbl]) => `<button type="button" class="ls-chip ${localState.previewBg === bg ? 'active' : ''}" data-ab-bg="${bg}">${lbl}</button>`).join('')}
          </div>
        </div>
        <div class="ls-alert-stage bg-${localState.previewBg}">
          <iframe id="abPreviewFrame" src="${esc(previewUrl)}" title="Alert Box Preview"></iframe>
        </div>
        <div class="stack" style="gap:6px;">
          <span class="muted" style="font-size:0.74rem;font-weight:700;">SEND A TEST ALERT (also triggers OBS):</span>
          <div class="ls-test-grid">
            <button type="button" class="btn-ghost btn-sm" data-ab-test="subscribers">🔔 Subscriber</button>
            <button type="button" class="btn-ghost btn-sm" data-ab-test="members">⭐ Member</button>
            <button type="button" class="btn-ghost btn-sm" data-ab-test="superchats">💬 Super Chat</button>
            <button type="button" class="btn-ghost btn-sm" data-ab-test="superstickers">🎉 Sticker</button>
          </div>
        </div>
      </article>
    </div>
  `;

  root.innerHTML = shellHtml(html, false, 'Refresh');
  bindShellNav(onRefresh);

  root.querySelectorAll('[data-ab-sec]').forEach((b) => {
    b.addEventListener('click', () => {
      localState.alertSection = b.dataset.abSec || 'subscribers';
      renderAlertBoxTab({ root, shellHtml, bindShellNav, apiJson, notify, channelId, studioData, onRefresh, onOpenThemes });
    });
  });
  root.querySelectorAll('[data-ab-bg]').forEach((b) => {
    b.addEventListener('click', () => {
      localState.previewBg = b.dataset.abBg || 'checker';
      renderAlertBoxTab({ root, shellHtml, bindShellNav, apiJson, notify, channelId, studioData, onRefresh, onOpenThemes });
    });
  });
  document.getElementById('abToggleUrlBtn')?.addEventListener('click', () => {
    localState.showAlertUrl = !localState.showAlertUrl;
    renderAlertBoxTab({ root, shellHtml, bindShellNav, apiJson, notify, channelId, studioData, onRefresh, onOpenThemes });
  });
  document.getElementById('abCopyUrlBtn')?.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(overlayUrl); notify('Alert Box URL copied! Paste into OBS Browser Source.'); }
    catch { notify('Click Show, then select and press Ctrl+C.', 'bad'); }
  });
  document.getElementById('abBrowseThemesBtn')?.addEventListener('click', onOpenThemes);

  const enInp = document.getElementById('abEvEnabled');
  enInp?.addEventListener('change', () => {
    const lbl = enInp.closest('.switch')?.querySelector('.yt-switch-state');
    if (lbl) { lbl.textContent = enInp.checked ? 'ON' : 'OFF'; lbl.style.color = enInp.checked ? 'var(--good)' : 'var(--muted)'; }
  });

  const collectEvent = () => ({
    enabled: Boolean(document.getElementById('abEvEnabled')?.checked),
    messageTemplate: document.getElementById('abEvTemplate')?.value || '',
    layout: document.getElementById('abEvLayout')?.value || 'above',
    animation: document.getElementById('abEvAnim')?.value || 'bounce',
    durationSec: Number(document.getElementById('abEvDuration')?.value || 6),
    fontSize: Number(document.getElementById('abEvFontSize')?.value || 28),
    font: document.getElementById('abEvFont')?.value || 'Plus Jakarta Sans',
    minAmount: Number(document.getElementById('abEvMin')?.value || 0),
    textColor: document.getElementById('abEvTextColor')?.value || '#ffffff',
    highlightColor: document.getElementById('abEvHlColor')?.value || '#ff6a00',
    soundEnabled: Boolean(document.getElementById('abEvSound')?.checked),
    soundVolume: Number(document.getElementById('abEvSoundVol')?.value || 65),
    ttsEnabled: Boolean(document.getElementById('abEvTts')?.checked),
    ttsVolume: Number(document.getElementById('abEvTtsVol')?.value || 70),
  });

  document.getElementById('abSaveGeneralBtn')?.addEventListener('click', async () => {
    try {
      const next = {
        ...ab,
        alertDelaySec: Number(document.getElementById('abAlertDelay')?.value || 0),
        moderationDelaySec: Number(document.getElementById('abModDelay')?.value || 0),
        profanityFilter: document.getElementById('abProfanity')?.value || 'mask',
        badWords: (document.getElementById('abBadWords')?.value || '').split(',').map((s) => s.trim()).filter(Boolean),
        anonymizeBadNames: Boolean(document.getElementById('abAnonNames')?.checked),
        parriesEnabled: Boolean(document.getElementById('abParries')?.checked),
      };
      const saved = await apiJson(`/api/youtube/channels/${encodeURIComponent(channelId)}/live-studio/alert-box`, {
        method: 'PUT', body: JSON.stringify(next),
      });
      studioData.alertBox = saved.alertBox;
      notify('General alert settings saved!');
    } catch (err) { notify(err.message, 'bad'); }
  });

  document.getElementById('abSaveEvBtn')?.addEventListener('click', async () => {
    try {
      const updated = { ...ab, events: { ...ab.events, [sec]: { ...ev, ...collectEvent() } } };
      const saved = await apiJson(`/api/youtube/channels/${encodeURIComponent(channelId)}/live-studio/alert-box`, {
        method: 'PUT', body: JSON.stringify(updated),
      });
      studioData.alertBox = saved.alertBox;
      notify('Alert saved! Click a Test Alert button to preview it.');
    } catch (err) { notify(err.message, 'bad'); }
  });

  document.getElementById('abApplyAllBtn')?.addEventListener('click', async () => {
    try {
      const style = collectEvent();
      const events = {};
      for (const e of ALERT_EVENTS) {
        events[e.key] = {
          ...ab.events[e.key],
          layout: style.layout, animation: style.animation, font: style.font,
          fontSize: style.fontSize, textColor: style.textColor, highlightColor: style.highlightColor,
          durationSec: style.durationSec, soundEnabled: style.soundEnabled, soundVolume: style.soundVolume,
        };
      }
      const saved = await apiJson(`/api/youtube/channels/${encodeURIComponent(channelId)}/live-studio/alert-box`, {
        method: 'PUT', body: JSON.stringify({ ...ab, events }),
      });
      studioData.alertBox = saved.alertBox;
      notify('Style applied to all alerts!');
    } catch (err) { notify(err.message, 'bad'); }
  });

  root.querySelectorAll('[data-ab-test]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        const res = await apiJson(`/api/youtube/channels/${encodeURIComponent(channelId)}/live-studio/alert-box/test`, {
          method: 'POST', body: JSON.stringify({ eventKey: btn.dataset.abTest }),
        });
        studioData.alertBox = res.alertBox;
        notify('Test alert triggered!');
      } catch (err) { notify(err.message, 'bad'); }
    });
  });
}

// ---------------- Widgets Gallery & Customizer (15 Widgets) ----------------
function widgetFieldsHtml(id, cfg) {
  if (id === 'subgoal' || id === 'scgoal' || id === 'membergoal') {
    return `
      <label class="field"><span class="field-label">Goal Title</span><input data-wf="title" class="input" value="${esc(cfg.title || '')}" /></label>
      <div class="form-2col">
        <label class="field"><span class="field-label">Target</span><input data-wf="target" data-num="1" class="input" type="number" value="${Number(cfg.target || 100)}" /></label>
        <label class="field"><span class="field-label">${id === 'subgoal' ? 'Bonus Start' : 'Current Amount'}</span><input data-wf="${id === 'subgoal' ? 'start' : 'current'}" data-num="1" class="input" type="number" value="${Number(id === 'subgoal' ? cfg.start || 0 : cfg.current || 0)}" /></label>
      </div>
      <div class="form-2col">
        <label class="field"><span class="field-label">Bar Color</span><input data-wf="barColor" class="input" type="color" value="${esc((cfg.barColor || '#ff6a00').slice(0, 7))}" style="height:38px;padding:3px;" /></label>
        <label class="field"><span class="field-label">Thickness (px)</span><input data-wf="thickness" data-num="1" class="input" type="number" min="12" max="48" value="${Number(cfg.thickness || 22)}" /></label>
      </div>
    `;
  }
  if (id === 'chatbox') {
    return `
      <div class="form-2col">
        <label class="field"><span class="field-label">Font Size</span><input data-wf="fontSize" data-num="1" class="input" type="number" min="12" max="32" value="${Number(cfg.fontSize || 16)}" /></label>
        <label class="field"><span class="field-label">Accent Color</span><input data-wf="accentColor" class="input" type="color" value="${esc((cfg.accentColor || '#ff6a00').slice(0, 7))}" style="height:38px;padding:3px;" /></label>
      </div>
      <label class="yt-check-row"><input data-wf="hideCommands" type="checkbox" ${cfg.hideCommands !== false ? 'checked' : ''} /><span>Hide !command messages from chat overlay</span></label>
    `;
  }
  if (id === 'eventlist') {
    return `
      <div class="form-2col">
        <label class="field"><span class="field-label">Max Events Shown</span><input data-wf="maxEvents" data-num="1" class="input" type="number" min="1" max="15" value="${Number(cfg.maxEvents || 5)}" /></label>
        <label class="field"><span class="field-label">Accent Color</span><input data-wf="accentColor" class="input" type="color" value="${esc((cfg.accentColor || '#ff6a00').slice(0, 7))}" style="height:38px;padding:3px;" /></label>
      </div>
    `;
  }
  if (id === 'viewers') {
    return `
      <div class="form-2col">
        <label class="field"><span class="field-label">Label Text</span><input data-wf="label" class="input" value="${esc(cfg.label || 'watching')}" /></label>
        <label class="field"><span class="field-label">Font Size</span><input data-wf="fontSize" data-num="1" class="input" type="number" min="12" max="42" value="${Number(cfg.fontSize || 20)}" /></label>
      </div>
      <label class="field"><span class="field-label">Accent Color</span><input data-wf="accentColor" class="input" type="color" value="${esc((cfg.accentColor || '#ff6a00').slice(0, 7))}" style="height:38px;padding:3px;" /></label>
    `;
  }
  if (id === 'chathighlight') {
    return `
      <label class="field"><span class="field-label">Viewer Name</span><input data-wf="author" class="input" value="${esc(cfg.author || '')}" /></label>
      <label class="field"><span class="field-label">Highlighted Message</span><textarea data-wf="message" class="input" rows="2">${esc(cfg.message || '')}</textarea></label>
      <label class="yt-check-row"><input data-wf="visible" type="checkbox" ${cfg.visible !== false ? 'checked' : ''} /><span>Show highlight on stream</span></label>
    `;
  }
  if (id === 'poll') {
    const opts = Array.isArray(cfg.options) ? cfg.options : [];
    return `
      <label class="field"><span class="field-label">Poll Question</span><input data-wf="title" class="input" value="${esc(cfg.title || '')}" /></label>
      <label class="field"><span class="field-label">Options (one per line: Label | Votes)</span><textarea id="wfPollOpts" class="input" rows="4">${esc(opts.map((o) => `${o.label} | ${o.votes || 0}`).join('\n'))}</textarea></label>
      <label class="field"><span class="field-label">Bar Color</span><input data-wf="barColor" class="input" type="color" value="${esc((cfg.barColor || '#ff6a00').slice(0, 7))}" style="height:38px;padding:3px;" /></label>
    `;
  }
  if (id === 'jar') {
    return `
      <div class="form-2col">
        <label class="field"><span class="field-label">Jar Title</span><input data-wf="title" class="input" value="${esc(cfg.title || 'Supporter Jar')}" /></label>
        <label class="field"><span class="field-label">Max Tokens</span><input data-wf="maxCount" data-num="1" class="input" type="number" min="5" max="40" value="${Number(cfg.maxCount || 30)}" /></label>
      </div>
      <div class="row" style="gap:8px;">
        <button type="button" class="btn-ghost btn-sm" id="wfJarDropBtn">+ Drop Token</button>
        <button type="button" class="btn-danger btn-sm" id="wfJarEmptyBtn">Empty Jar</button>
      </div>
    `;
  }
  if (id === 'wheel') {
    return `
      <label class="field"><span class="field-label">Wheel Title</span><input data-wf="title" class="input" value="${esc(cfg.title || 'Challenge Wheel')}" /></label>
      <label class="field"><span class="field-label">Slices (one per line)</span><textarea id="wfWheelSlices" class="input" rows="4">${esc((cfg.slices || []).join('\n'))}</textarea></label>
      <button type="button" class="btn-primary btn-sm" id="wfWheelSpinBtn">Spin Wheel Now!</button>
    `;
  }
  if (id === 'boss') {
    return `
      <label class="field"><span class="field-label">Boss Name</span><input data-wf="bossName" class="input" value="${esc(cfg.bossName || 'Shadow Dragon')}" /></label>
      <div class="form-2col">
        <label class="field"><span class="field-label">Current HP</span><input data-wf="currentHp" data-num="1" class="input" type="number" value="${Number(cfg.currentHp ?? 740)}" /></label>
        <label class="field"><span class="field-label">Max HP</span><input data-wf="maxHp" data-num="1" class="input" type="number" value="${Number(cfg.maxHp ?? 1000)}" /></label>
      </div>
      <div class="row" style="gap:8px;flex-wrap:wrap;">
        <button type="button" class="btn-ghost btn-sm" id="wfBossHitBtn">Deal 120 Damage</button>
        <button type="button" class="btn-ghost btn-sm" id="wfBossHealBtn">Reset HP</button>
      </div>
    `;
  }
  if (id === 'ticker') {
    return `
      <div class="form-2col">
        <label class="field"><span class="field-label">Prefix Label</span><input data-wf="prefix" class="input" value="${esc(cfg.prefix || 'Recent Supporters')}" /></label>
        <label class="field"><span class="field-label">Scroll Speed (s)</span><input data-wf="speedSec" data-num="1" class="input" type="number" min="8" max="60" value="${Number(cfg.speedSec || 20)}" /></label>
      </div>
    `;
  }
  if (id === 'credits') {
    return `
      <label class="field"><span class="field-label">Title</span><input data-wf="title" class="input" value="${esc(cfg.title || 'Thanks For Watching!')}" /></label>
      <label class="field"><span class="field-label">Subtitle</span><input data-wf="subtitle" class="input" value="${esc(cfg.subtitle || '')}" /></label>
      <label class="field"><span class="field-label">Supporters (one per line)</span><textarea id="wfCreditsList" class="input" rows="4">${esc((cfg.supporters || []).join('\n'))}</textarea></label>
      <button type="button" class="btn-primary btn-sm" id="wfRollCreditsBtn">Roll Credits Now</button>
    `;
  }
  return `
    <label class="field"><span class="field-label">Rotating Messages (one per line)</span><textarea id="wfBannerItems" class="input" rows="4">${esc((cfg.items || []).join('\n'))}</textarea></label>
    <label class="field"><span class="field-label">Rotate Every (seconds)</span><input data-wf="showSec" data-num="1" class="input" type="number" min="3" max="60" value="${Number(cfg.showSec || 8)}" /></label>
  `;
}

export function renderWidgetsTab({ root, shellHtml, bindShellNav, apiJson, notify, channelId, studioData, onRefresh, onOpenAlertBox }) {
  const catalog = studioData.catalog || [];
  const cats = ['All', 'Alerts & Chat', 'Goals', 'Interactive', 'Overlay Flair'];
  const q = localState.widgetSearch.trim().toLowerCase();
  const filtered = catalog.filter((w) => {
    if (localState.widgetCat !== 'All' && w.category !== localState.widgetCat) return false;
    if (q && !w.name.toLowerCase().includes(q) && !w.desc.toLowerCase().includes(q)) return false;
    return true;
  });

  const active = localState.activeWidgetId ? catalog.find((w) => w.id === localState.activeWidgetId) : null;
  const activeCfg = active ? studioData.widgets?.[active.id] || {} : {};
  const activeUrl = active ? studioData.overlayUrls?.[active.id] || '' : '';

  const html = `
    <article class="bento-card row" style="justify-content:space-between;flex-wrap:wrap;gap:12px;align-items:center;">
      <div class="ls-chip-row">
        ${cats.map((c) => `<button type="button" class="ls-chip ${localState.widgetCat === c ? 'active' : ''}" data-wg-cat="${c}">${c}</button>`).join('')}
      </div>
      <input id="wgSearch" class="input" placeholder="Search widgets..." value="${esc(localState.widgetSearch)}" style="width:220px;max-width:100%;" />
    </article>

    ${active && active.id !== 'alertbox' ? `
      <article class="bento-card ls-widget-editor">
        <div class="stack" style="gap:12px;">
          <div class="row" style="justify-content:space-between;align-items:center;">
            <div>
              <h3 style="margin:0;">${esc(active.name)}</h3>
              <div class="muted" style="font-size:0.78rem;">${esc(active.desc)}</div>
            </div>
            <button type="button" id="wgCloseEditorBtn" class="btn-ghost btn-sm">Close</button>
          </div>
          ${widgetFieldsHtml(active.id, activeCfg)}
          <div class="row" style="justify-content:space-between;flex-wrap:wrap;gap:8px;padding-top:4px;">
            <button type="button" id="wgCopyActiveUrlBtn" class="btn-ghost btn-sm">Copy OBS Link</button>
            <button type="button" id="wgSaveBtn" class="btn-primary">Save Widget</button>
          </div>
        </div>
        <div class="stack" style="gap:8px;">
          <span class="muted" style="font-size:0.74rem;font-weight:700;">LIVE PREVIEW</span>
          <div class="ls-overlay-preview">
            <iframe src="${esc(activeUrl)}&preview=1" height="${active.id === 'wheel' || active.id === 'credits' || active.id === 'jar' ? 280 : 190}" title="${esc(active.name)}"></iframe>
          </div>
          <input class="input" readonly value="${esc(activeUrl)}" style="font-size:0.72rem;" />
        </div>
      </article>
    ` : ''}

    <div class="ls-widget-grid">
      ${filtered.map((w) => `
        <article class="bento-card ls-widget-card ${localState.activeWidgetId === w.id ? 'is-active' : ''}">
          <div class="row" style="justify-content:space-between;gap:8px;">
            <span class="badge">${esc(w.category)}</span>
          </div>
          <h4>${esc(w.name)}</h4>
          <p class="muted">${esc(w.desc)}</p>
          <div class="row" style="gap:8px;margin-top:auto;">
            <button type="button" class="btn-primary btn-sm" data-wg-open="${w.id}">${w.id === 'alertbox' ? 'Open Alert Box' : 'Customize'}</button>
            <button type="button" class="btn-ghost btn-sm" data-wg-copy="${esc(studioData.overlayUrls?.[w.id] || '')}">Copy URL</button>
          </div>
        </article>
      `).join('')}
    </div>
  `;

  root.innerHTML = shellHtml(html, false, 'Refresh');
  bindShellNav(onRefresh);

  const rerender = () => renderWidgetsTab({ root, shellHtml, bindShellNav, apiJson, notify, channelId, studioData, onRefresh, onOpenAlertBox });
  root.querySelectorAll('[data-wg-cat]').forEach((b) => b.addEventListener('click', () => { localState.widgetCat = b.dataset.wgCat; rerender(); }));
  document.getElementById('wgSearch')?.addEventListener('input', (e) => { localState.widgetSearch = e.target.value; rerender(); });
  document.getElementById('wgCloseEditorBtn')?.addEventListener('click', () => { localState.activeWidgetId = ''; rerender(); });

  root.querySelectorAll('[data-wg-open]').forEach((b) => b.addEventListener('click', () => {
    const id = b.dataset.wgOpen;
    if (id === 'alertbox') { onOpenAlertBox(); return; }
    localState.activeWidgetId = id;
    rerender();
  }));
  root.querySelectorAll('[data-wg-copy]').forEach((b) => b.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(b.dataset.wgCopy || ''); notify('OBS Browser Source URL copied!'); }
    catch { notify('Could not copy URL.', 'bad'); }
  }));
  document.getElementById('wgCopyActiveUrlBtn')?.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(activeUrl); notify('OBS Browser Source URL copied!'); }
    catch { notify('Could not copy URL.', 'bad'); }
  });

  const saveWidget = async (patch) => {
    const res = await apiJson(`/api/youtube/channels/${encodeURIComponent(channelId)}/live-studio/widgets/${encodeURIComponent(active.id)}`, {
      method: 'PUT', body: JSON.stringify(patch),
    });
    studioData.widgets[active.id] = res.config;
    rerender();
  };

  document.getElementById('wgSaveBtn')?.addEventListener('click', async () => {
    try {
      const patch = {};
      root.querySelectorAll('[data-wf]').forEach((inp) => {
        const k = inp.dataset.wf;
        if (inp.type === 'checkbox') patch[k] = inp.checked;
        else if (inp.dataset.num === '1') patch[k] = Number(inp.value || 0);
        else patch[k] = inp.value;
      });
      if (active.id === 'poll') {
        const lines = (document.getElementById('wfPollOpts')?.value || '').split('\n').map((s) => s.trim()).filter(Boolean);
        patch.options = lines.map((ln) => {
          const [label, v] = ln.split('|');
          return { label: (label || 'Option').trim(), votes: Math.max(0, Number((v || '0').trim()) || 0) };
        });
      }
      if (active.id === 'wheel') {
        patch.slices = (document.getElementById('wfWheelSlices')?.value || '').split('\n').map((s) => s.trim()).filter(Boolean).slice(0, 12);
      }
      if (active.id === 'credits') {
        patch.supporters = (document.getElementById('wfCreditsList')?.value || '').split('\n').map((s) => s.trim()).filter(Boolean).slice(0, 40);
      }
      if (active.id === 'banner') {
        patch.items = (document.getElementById('wfBannerItems')?.value || '').split('\n').map((s) => s.trim()).filter(Boolean).slice(0, 15);
      }
      await saveWidget(patch);
      notify(`${active.name} saved!`);
    } catch (err) { notify(err.message, 'bad'); }
  });

  document.getElementById('wfJarDropBtn')?.addEventListener('click', async () => {
    const next = Math.min(Number(activeCfg.maxCount || 30), Number(activeCfg.count || 0) + 1);
    await saveWidget({ count: next, lastDropAt: Date.now() });
    notify('Token dropped into the jar!');
  });
  document.getElementById('wfJarEmptyBtn')?.addEventListener('click', async () => {
    await saveWidget({ count: 0 });
    notify('Jar emptied.');
  });
  document.getElementById('wfWheelSpinBtn')?.addEventListener('click', async () => {
    const slices = Array.isArray(activeCfg.slices) && activeCfg.slices.length ? activeCfg.slices : ['Option 1'];
    const targetIndex = Math.floor(Math.random() * slices.length);
    await saveWidget({ spinNonce: Date.now(), targetIndex });
    notify(`Spinning! Landing on "${slices[targetIndex]}"`);
  });
  document.getElementById('wfBossHitBtn')?.addEventListener('click', async () => {
    const nextHp = Math.max(0, Number(activeCfg.currentHp ?? 740) - 120);
    await saveWidget({ currentHp: nextHp, lastAttacker: 'Test Hit (-120)' });
    notify(`Hit boss! ${nextHp} HP left.`);
  });
  document.getElementById('wfBossHealBtn')?.addEventListener('click', async () => {
    await saveWidget({ currentHp: Number(activeCfg.maxHp ?? 1000), lastAttacker: 'Fresh Boss' });
    notify('Boss HP reset!');
  });
  document.getElementById('wfRollCreditsBtn')?.addEventListener('click', async () => {
    await saveWidget({ rollNonce: Date.now() });
    notify('Rolling credits on OBS!');
  });
}

// ---------------- Theme & Overlays Presets ----------------
export function renderThemesTab({ root, shellHtml, bindShellNav, apiJson, notify, channelId, studioData, onRefresh }) {
  const themes = studioData.themes || [];
  const activeId = studioData.alertBox?.themeId || 'flect-orange';

  const html = `
    <article class="bento-card">
      <h3 style="margin:0 0 4px;">Stream Overlay Themes</h3>
      <div class="muted" style="font-size:0.82rem;">Pick one look and apply it across your Alert Box and all 14 stream widgets in a single click.</div>
    </article>
    <div class="ls-theme-grid">
      ${themes.map((t) => `
        <article class="bento-card ls-theme-card ${t.id === activeId ? 'is-active' : ''}">
          <div class="ls-theme-swatch" style="background:${esc(t.bgColor)};border-color:${esc(t.accentColor)};">
            <span class="ls-swatch-pill" style="background:${esc(t.accentColor)};color:#0f0f11;">${esc(t.font)}</span>
            <div class="ls-swatch-bar" style="background:${esc(t.accentColor)};"></div>
          </div>
          <div class="row" style="justify-content:space-between;align-items:center;gap:8px;">
            <strong>${esc(t.name)}</strong>
            ${t.id === activeId ? `<span class="badge good">Active</span>` : ''}
          </div>
          <div class="muted" style="font-size:0.78rem;">${esc(t.tagline)}</div>
          <button type="button" class="${t.id === activeId ? 'btn-ghost' : 'btn-primary'} btn-sm" data-apply-theme="${esc(t.id)}">${t.id === activeId ? 'Re-Apply Theme' : 'Apply Theme'}</button>
        </article>
      `).join('')}
    </div>
  `;

  root.innerHTML = shellHtml(html, false, 'Refresh');
  bindShellNav(onRefresh);

  root.querySelectorAll('[data-apply-theme]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        const res = await apiJson(`/api/youtube/channels/${encodeURIComponent(channelId)}/live-studio/theme`, {
          method: 'POST', body: JSON.stringify({ themeId: btn.dataset.applyTheme }),
        });
        studioData.alertBox = res.alertBox;
        studioData.widgets = res.widgets;
        notify(`Applied "${res.theme.name}" theme across Alert Box & all widgets!`);
        renderThemesTab({ root, shellHtml, bindShellNav, apiJson, notify, channelId, studioData, onRefresh });
      } catch (err) { notify(err.message, 'bad'); }
    });
  });
}
