/**
 * Streamlabs-inspired FLECT Alert Box, 15 OBS Browser Widgets & 6 Original Theme Presets.
 * Stored inside the existing `youtube_feature_settings` table (SQLite + Postgres parity, RLS enabled).
 * All assets are original CSS/SVG/Canvas/Web Audio — zero copyrighted third-party themes or sounds.
 */

export type AlertEventKey =
  | 'subscribers'
  | 'members'
  | 'superchats'
  | 'superstickers'
  | 'tips'
  | 'custom';

export interface AlertEventConfig {
  enabled: boolean;
  layout: 'above' | 'overlay' | 'side';
  messageTemplate: string;
  minAmount: number;
  durationSec: number;
  textDelaySec: number;
  animation: 'bounce' | 'slide' | 'pop' | 'fade';
  font: string;
  fontSize: number;
  textColor: string;
  highlightColor: string;
  soundEnabled: boolean;
  soundVolume: number;
  ttsEnabled: boolean;
  ttsVolume: number;
}

export interface AlertBoxConfig {
  themeId: string;
  alertDelaySec: number;
  moderationDelaySec: number;
  profanityFilter: 'off' | 'mask';
  badWords: string[];
  anonymizeBadNames: boolean;
  parriesEnabled: boolean;
  events: Record<AlertEventKey, AlertEventConfig>;
  lastTestEvent: {
    id: string;
    eventKey: AlertEventKey;
    name: string;
    amount: string;
    message: string;
    createdAt: number;
  } | null;
}

export type LiveWidgetId =
  | 'alertbox'
  | 'chatbox'
  | 'eventlist'
  | 'viewers'
  | 'chathighlight'
  | 'subgoal'
  | 'scgoal'
  | 'membergoal'
  | 'poll'
  | 'jar'
  | 'wheel'
  | 'boss'
  | 'ticker'
  | 'credits'
  | 'banner';

export interface ThemePreset {
  id: string;
  name: string;
  tagline: string;
  accentColor: string;
  secondaryColor: string;
  textColor: string;
  bgColor: string;
  font: string;
  animation: AlertEventConfig['animation'];
}

export const THEME_PRESETS: ThemePreset[] = [
  {
    id: 'flect-orange',
    name: 'FLECT Orange',
    tagline: 'Signature bright orange & dark glass',
    accentColor: '#ff6a00',
    secondaryColor: '#ffb36b',
    textColor: '#ffffff',
    bgColor: 'rgba(14, 14, 18, 0.88)',
    font: 'Plus Jakarta Sans',
    animation: 'bounce',
  },
  {
    id: 'neon-cyber',
    name: 'Neon Cyber',
    tagline: 'Electric cyan & magenta esports glow',
    accentColor: '#06b6d4',
    secondaryColor: '#ec4899',
    textColor: '#f8fafc',
    bgColor: 'rgba(10, 14, 28, 0.9)',
    font: 'Space Grotesk',
    animation: 'slide',
  },
  {
    id: 'crimson-pro',
    name: 'Crimson Pro',
    tagline: 'High-contrast red & championship gold',
    accentColor: '#ef4444',
    secondaryColor: '#facc15',
    textColor: '#ffffff',
    bgColor: 'rgba(20, 10, 12, 0.9)',
    font: 'Montserrat',
    animation: 'pop',
  },
  {
    id: 'clean-minimal',
    name: 'Clean Minimal',
    tagline: 'Crisp studio white & slate minimalism',
    accentColor: '#f8fafc',
    secondaryColor: '#94a3b8',
    textColor: '#0f172a',
    bgColor: 'rgba(255, 255, 255, 0.92)',
    font: 'Inter',
    animation: 'fade',
  },
  {
    id: 'arcade-retro',
    name: 'Arcade Retro',
    tagline: 'Synth purple & warm arcade amber',
    accentColor: '#a855f7',
    secondaryColor: '#f59e0b',
    textColor: '#faf5ff',
    bgColor: 'rgba(24, 12, 36, 0.9)',
    font: 'Poppins',
    animation: 'bounce',
  },
  {
    id: 'emerald-squad',
    name: 'Emerald Squad',
    tagline: 'Fresh tactical green & obsidian',
    accentColor: '#10b981',
    secondaryColor: '#6ee7b7',
    textColor: '#ecfdf5',
    bgColor: 'rgba(8, 22, 18, 0.9)',
    font: 'Plus Jakarta Sans',
    animation: 'slide',
  },
];

export const WIDGET_CATALOG: Array<{
  id: LiveWidgetId;
  name: string;
  category: 'Alerts & Chat' | 'Goals' | 'Interactive' | 'Overlay Flair';
  desc: string;
}> = [
  { id: 'alertbox', name: 'Alert Box', category: 'Alerts & Chat', desc: 'Animated popups for subscribers, members & Super Chats.' },
  { id: 'chatbox', name: 'Chat Box', category: 'Alerts & Chat', desc: 'Clean live YouTube chat overlay with hide timers.' },
  { id: 'eventlist', name: 'Event List', category: 'Alerts & Chat', desc: 'Stacked list of your latest supporters & chat events.' },
  { id: 'viewers', name: 'Viewer Count', category: 'Alerts & Chat', desc: 'Compact LIVE badge showing real-time viewer count.' },
  { id: 'chathighlight', name: 'Chat Highlight', category: 'Alerts & Chat', desc: 'Pin a featured viewer message right on stream.' },
  { id: 'subgoal', name: 'Subscriber Goal', category: 'Goals', desc: 'Live progress bar tracking your subscriber target.' },
  { id: 'scgoal', name: 'Super Chat Goal', category: 'Goals', desc: 'Track progress toward your Super Chat goal.' },
  { id: 'membergoal', name: 'Member Goal', category: 'Goals', desc: 'Display progress toward your channel member goal.' },
  { id: 'poll', name: 'Live Poll', category: 'Interactive', desc: 'Show live polls & update votes on stream instantly.' },
  { id: 'jar', name: 'Tip & Event Jar', category: 'Interactive', desc: 'Glowing jar that fills with tokens as events arrive.' },
  { id: 'wheel', name: 'Spin Wheel', category: 'Interactive', desc: 'Editable prize/challenge wheel triggered from FLECT.' },
  { id: 'boss', name: 'Stream Boss', category: 'Interactive', desc: 'HP bar boss battle damaged by subs & Super Chats.' },
  { id: 'ticker', name: 'Super Chat Ticker', category: 'Overlay Flair', desc: 'Smooth scrolling marquee of recent supporters.' },
  { id: 'credits', name: 'End Credits', category: 'Overlay Flair', desc: 'Rolling stream credits listing your supporters.' },
  { id: 'banner', name: 'Sponsor Banner', category: 'Overlay Flair', desc: 'Rotating promo or sponsor callout card.' },
];

export const VALID_WIDGET_IDS = new Set<LiveWidgetId>(WIDGET_CATALOG.map((w) => w.id));

const ALLOWED_FONTS = new Set([
  'Plus Jakarta Sans',
  'Inter',
  'Poppins',
  'Montserrat',
  'Space Grotesk',
]);

function safeColor(v: unknown, fallback: string): string {
  const s = typeof v === 'string' ? v.trim() : '';
  if (/^#[0-9a-fA-F]{3,8}$/.test(s)) return s;
  if (/^rgba?\([\d\s.,%]+\)$/.test(s)) return s;
  return fallback;
}

function safeFont(v: unknown, fallback = 'Plus Jakarta Sans'): string {
  const s = typeof v === 'string' ? v.trim() : '';
  return ALLOWED_FONTS.has(s) ? s : fallback;
}

function safeNum(v: unknown, fallback: number, min: number, max: number): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(Math.max(n, min), max);
}

function safeStr(v: unknown, fallback: string, maxLen = 200): string {
  return typeof v === 'string' ? v.trim().slice(0, maxLen) : fallback;
}

function defaultEvent(messageTemplate: string, minAmount = 0): AlertEventConfig {
  return {
    enabled: true,
    layout: 'above',
    messageTemplate,
    minAmount,
    durationSec: 6,
    textDelaySec: 0,
    animation: 'bounce',
    font: 'Plus Jakarta Sans',
    fontSize: 28,
    textColor: '#ffffff',
    highlightColor: '#ff6a00',
    soundEnabled: true,
    soundVolume: 65,
    ttsEnabled: false,
    ttsVolume: 70,
  };
}

export function getDefaultAlertBoxConfig(): AlertBoxConfig {
  return {
    themeId: 'flect-orange',
    alertDelaySec: 0,
    moderationDelaySec: 0,
    profanityFilter: 'mask',
    badWords: [],
    anonymizeBadNames: false,
    parriesEnabled: false,
    events: {
      subscribers: defaultEvent('{name} just subscribed!', 0),
      members: defaultEvent('{name} became a channel member!', 0),
      superchats: defaultEvent('{name} sent {amount} Super Chat!', 1),
      superstickers: defaultEvent('{name} sent a Super Sticker ({amount})!', 1),
      tips: defaultEvent('{name} tipped {amount}!', 1),
      custom: defaultEvent('{name} triggered {amount}!', 0),
    },
    lastTestEvent: null,
  };
}

export function normalizeAlertEvent(
  raw: Partial<AlertEventConfig> | undefined,
  fallback: AlertEventConfig
): AlertEventConfig {
  const layout = raw?.layout === 'overlay' || raw?.layout === 'side' ? raw.layout : fallback.layout;
  const anim =
    raw?.animation === 'slide' || raw?.animation === 'pop' || raw?.animation === 'fade' || raw?.animation === 'bounce'
      ? raw.animation
      : fallback.animation;
  return {
    enabled: raw?.enabled !== undefined ? Boolean(raw.enabled) : fallback.enabled,
    layout,
    messageTemplate: safeStr(raw?.messageTemplate, fallback.messageTemplate, 160) || fallback.messageTemplate,
    minAmount: safeNum(raw?.minAmount, fallback.minAmount, 0, 100000),
    durationSec: Math.round(safeNum(raw?.durationSec, fallback.durationSec, 2, 30)),
    textDelaySec: Math.round(safeNum(raw?.textDelaySec, fallback.textDelaySec, 0, 10)),
    animation: anim,
    font: safeFont(raw?.font, fallback.font),
    fontSize: Math.round(safeNum(raw?.fontSize, fallback.fontSize, 14, 64)),
    textColor: safeColor(raw?.textColor, fallback.textColor),
    highlightColor: safeColor(raw?.highlightColor, fallback.highlightColor),
    soundEnabled: raw?.soundEnabled !== undefined ? Boolean(raw.soundEnabled) : fallback.soundEnabled,
    soundVolume: Math.round(safeNum(raw?.soundVolume, fallback.soundVolume, 0, 100)),
    ttsEnabled: raw?.ttsEnabled !== undefined ? Boolean(raw.ttsEnabled) : fallback.ttsEnabled,
    ttsVolume: Math.round(safeNum(raw?.ttsVolume, fallback.ttsVolume, 0, 100)),
  };
}

export function normalizeAlertBoxConfig(raw: Partial<AlertBoxConfig> | null | undefined): AlertBoxConfig {
  const def = getDefaultAlertBoxConfig();
  const keys: AlertEventKey[] = ['subscribers', 'members', 'superchats', 'superstickers', 'tips', 'custom'];
  const events = {} as Record<AlertEventKey, AlertEventConfig>;
  for (const k of keys) {
    events[k] = normalizeAlertEvent(raw?.events?.[k], def.events[k]);
  }
  const badWords = Array.isArray(raw?.badWords)
    ? Array.from(new Set(raw.badWords.map((w) => String(w).trim().toLowerCase()).filter(Boolean))).slice(0, 100)
    : [];
  return {
    themeId: THEME_PRESETS.some((t) => t.id === raw?.themeId) ? raw!.themeId! : def.themeId,
    alertDelaySec: Math.round(safeNum(raw?.alertDelaySec, def.alertDelaySec, 0, 30)),
    moderationDelaySec: Math.round(safeNum(raw?.moderationDelaySec, def.moderationDelaySec, 0, 600)),
    profanityFilter: raw?.profanityFilter === 'off' ? 'off' : 'mask',
    badWords,
    anonymizeBadNames: Boolean(raw?.anonymizeBadNames),
    parriesEnabled: Boolean(raw?.parriesEnabled),
    events,
    lastTestEvent: raw?.lastTestEvent ?? null,
  };
}

export type LiveWidgetsConfig = Record<string, Record<string, unknown>>;

export function getDefaultWidgetsConfig(): LiveWidgetsConfig {
  return {
    chatbox: {
      fontSize: 16,
      textColor: '#ffffff',
      accentColor: '#ff6a00',
      bgColor: 'rgba(14, 14, 18, 0.72)',
      hideCommands: true,
      hideAfterSec: 0,
      animation: 'slide',
    },
    eventlist: {
      maxEvents: 5,
      textColor: '#ffffff',
      accentColor: '#ff6a00',
      bgColor: 'rgba(14, 14, 18, 0.85)',
      showSuperChats: true,
      showComments: true,
      showChat: false,
    },
    viewers: {
      label: 'watching',
      textColor: '#ffffff',
      accentColor: '#ff6a00',
      bgColor: 'rgba(14, 14, 18, 0.88)',
      fontSize: 20,
    },
    chathighlight: {
      author: 'SuperFan',
      message: 'Best stream of the week! Keep going!',
      textColor: '#ffffff',
      accentColor: '#ff6a00',
      bgColor: 'rgba(14, 14, 18, 0.9)',
      visible: true,
    },
    subgoal: {
      title: 'Subscriber Goal',
      target: 1000,
      start: 0,
      barColor: '#ff6a00',
      bgColor: 'rgba(14, 14, 18, 0.88)',
      textColor: '#ffffff',
      thickness: 22,
    },
    scgoal: {
      title: 'Super Chat Goal',
      target: 5000,
      current: 0,
      currency: '₹',
      barColor: '#ff6a00',
      bgColor: 'rgba(14, 14, 18, 0.88)',
      textColor: '#ffffff',
      thickness: 22,
    },
    membergoal: {
      title: 'Member Goal',
      target: 50,
      current: 0,
      barColor: '#ff6a00',
      bgColor: 'rgba(14, 14, 18, 0.88)',
      textColor: '#ffffff',
      thickness: 22,
    },
    poll: {
      title: 'What should we play next?',
      options: [
        { label: 'GTA 5 RP', votes: 14 },
        { label: 'BGMI', votes: 9 },
        { label: 'Free Fire', votes: 6 },
      ],
      barColor: '#ff6a00',
      bgColor: 'rgba(14, 14, 18, 0.9)',
      textColor: '#ffffff',
    },
    jar: {
      title: 'Supporter Jar',
      count: 6,
      maxCount: 30,
      accentColor: '#ff6a00',
      textColor: '#ffffff',
      bgColor: 'rgba(14, 14, 18, 0.84)',
      lastDropAt: 0,
    },
    wheel: {
      title: 'Challenge Wheel',
      slices: ['Drop Guns', 'No Healing', 'Solo Squad', 'Giveaway', 'Dance', 'Shoutout'],
      accentColor: '#ff6a00',
      textColor: '#ffffff',
      spinNonce: 0,
      targetIndex: 0,
    },
    boss: {
      bossName: 'Shadow Dragon',
      maxHp: 1000,
      currentHp: 740,
      lastAttacker: 'Community',
      barColor: '#ef4444',
      accentColor: '#ff6a00',
      textColor: '#ffffff',
      bgColor: 'rgba(14, 14, 18, 0.9)',
    },
    ticker: {
      speedSec: 20,
      prefix: 'Recent Supporters',
      textColor: '#ffffff',
      accentColor: '#ff6a00',
      bgColor: 'rgba(14, 14, 18, 0.88)',
    },
    credits: {
      title: 'Thanks For Watching!',
      subtitle: 'Special thanks to everyone who joined the stream',
      supporters: ['Stream Mod', 'Top Viewer', 'First Sub', 'Channel Member'],
      textColor: '#ffffff',
      accentColor: '#ff6a00',
      rollNonce: 0,
    },
    banner: {
      items: [
        'Join our Discord — type !discord',
        'Subscribe & hit the bell for live alerts!',
        'Follow us for daily highlights & clips!',
      ],
      showSec: 8,
      accentColor: '#ff6a00',
      textColor: '#ffffff',
      bgColor: 'rgba(14, 14, 18, 0.88)',
    },
  };
}

export function mergeWidgetsConfig(raw: LiveWidgetsConfig | null | undefined): LiveWidgetsConfig {
  const def = getDefaultWidgetsConfig();
  const out: LiveWidgetsConfig = {};
  for (const [k, base] of Object.entries(def)) {
    const incoming = raw && typeof raw[k] === 'object' && raw[k] !== null ? raw[k] : {};
    out[k] = { ...base, ...incoming };
  }
  return out;
}

export function applyThemeToConfigs(
  themeId: string,
  alertBox: AlertBoxConfig,
  widgets: LiveWidgetsConfig
): { theme: ThemePreset; alertBox: AlertBoxConfig; widgets: LiveWidgetsConfig } {
  const theme = THEME_PRESETS.find((t) => t.id === themeId) ?? THEME_PRESETS[0];
  const nextEvents = {} as Record<AlertEventKey, AlertEventConfig>;
  for (const [k, ev] of Object.entries(alertBox.events) as Array<[AlertEventKey, AlertEventConfig]>) {
    nextEvents[k] = {
      ...ev,
      font: theme.font,
      textColor: theme.id === 'clean-minimal' ? '#ffffff' : theme.textColor,
      highlightColor: theme.accentColor,
      animation: theme.animation,
    };
  }
  const nextWidgets: LiveWidgetsConfig = {};
  for (const [wk, wv] of Object.entries(widgets)) {
    nextWidgets[wk] = {
      ...wv,
      ...(wv.accentColor !== undefined ? { accentColor: theme.accentColor } : {}),
      ...(wv.barColor !== undefined ? { barColor: wk === 'boss' && theme.id === 'flect-orange' ? '#ef4444' : theme.accentColor } : {}),
      ...(wv.textColor !== undefined ? { textColor: theme.textColor } : {}),
      ...(wv.bgColor !== undefined ? { bgColor: theme.bgColor } : {}),
    };
  }
  return {
    theme,
    alertBox: { ...alertBox, themeId: theme.id, events: nextEvents },
    widgets: nextWidgets,
  };
}
