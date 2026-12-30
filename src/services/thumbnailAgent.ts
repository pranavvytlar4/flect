/**
 * FLECT Thumbnail Designer Agent
 * Inspired by the Thumbnail Designer Agent pattern in darkzOGx/youtube-automation-agent (MIT License).
 * Runs 100% server-side so provider names, models, and API keys are never exposed to the frontend.
 */

export type ThumbnailTemplateId =
  | 'bold-creator'
  | 'clean-minimal'
  | 'tutorial'
  | 'before-after'
  | 'podcast'
  | 'reaction';

export type ThumbnailFormat = '16:9' | '9:16';

export interface ThumbnailConcept {
  id: string;
  label: string;
  headline: string;
  badge: string;
  templateId: ThumbnailTemplateId;
  accentColor: string;
  textSide: 'left' | 'right' | 'center';
  artPrompt: string;
}

const VALID_TEMPLATES = new Set<ThumbnailTemplateId>([
  'bold-creator',
  'clean-minimal',
  'tutorial',
  'before-after',
  'podcast',
  'reaction',
]);

const VALID_SIDES = new Set<'left' | 'right' | 'center'>(['left', 'right', 'center']);

function sanitizeHex(raw: unknown, fallback: string): string {
  return typeof raw === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw.trim()) ? raw.trim() : fallback;
}

function clampWords(raw: string, fallback: string): string {
  const cleaned = raw.replace(/\s+/g, ' ').trim();
  if (!cleaned) return fallback;
  const words = cleaned.split(' ').slice(0, 4);
  if (!words.some((w) => /\*[^*]+\*/.test(w))) {
    const idx = Math.min(words.length - 1, words.length > 1 ? 1 : 0);
    words[idx] = `*${words[idx].replace(/\*/g, '')}*`;
  }
  return words.join(' ').slice(0, 42);
}

function extractCoreSubject(topic: string): string {
  return (
    topic
      .replace(/#[\w]+/g, ' ')
      .replace(/\|+/g, ' ')
      .replace(/[^\p{L}\p{N}\s'&!-]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim() || 'epic creator moment'
  );
}

/**
 * Deterministic, niche-aware CTR concepts used when no server-side LLM key is set
 * or as a safe fallback if the model call fails.
 */
export function buildRuleBasedConcepts(topic: string, format: ThumbnailFormat): ThumbnailConcept[] {
  const core = extractCoreSubject(topic);
  const low = core.toLowerCase();
  const isVertical = format === '9:16';
  const framing = isVertical ? 'vertical 9:16 portrait composition' : 'widescreen 16:9 composition';

  const isVs = /\bvs\b|\bversus\b|\bbattle\b|\bfight\b/.test(low);
  const isGaming =
    /\b(gta|rp|bgmi|pubg|free ?fire|ff|clutch|1v4|crate|m416|glacier|valorant|minecraft|cod|gaming|game|kill|sniper|rank)\b/.test(
      low
    );
  const isTutorial = /\b(how|guide|tips|tutorial|settings|trick|secret|fix|setup|learn|build|step)\b/.test(low);
  const isCrate = /\b(crate|open|opening|spin|drop|loot|lucky|luckiest|unbox|giveaway|skin)\b/.test(low);

  if (isVs) {
    const parts = core.split(/\bvs\.?\b|\bversus\b/i).map((p) => p.trim()).filter(Boolean);
    const a = parts[0] || 'Hero';
    const b = parts[1] || 'Rival';
    const shortA = a.split(' ').slice(0, 2).join(' ').toUpperCase();
    const shortB = b.split(' ').slice(0, 1).join(' ').toUpperCase();
    return [
      {
        id: 'showdown',
        label: 'Epic Showdown',
        headline: `${shortA} *VS* ${shortB}`,
        badge: 'SHOWDOWN',
        templateId: 'before-after',
        accentColor: '#facc15',
        textSide: 'center',
        artPrompt: `Dramatic cinematic split showdown between ${a} and ${b}, intense blue vs warm orange rim lighting, dynamic sparks flying across the center clash line, ultra-detailed viral YouTube thumbnail art, ${framing}, zero text, zero HUD`,
      },
      {
        id: 'drama',
        label: 'High Drama',
        headline: `WHO *WINS* THIS?`,
        badge: 'INSANE',
        templateId: 'bold-creator',
        accentColor: '#ff6a00',
        textSide: isVertical ? 'center' : 'left',
        artPrompt: `High-contrast cinematic night action scene featuring ${core}, glowing fiery orange rim lighting on the right side, cool cyan shadow atmosphere, clean dark open negative space on the left for bold title text, ${framing}, photorealistic game art, zero text, zero watermark`,
      },
      {
        id: 'reaction',
        label: 'Pure Chaos',
        headline: `UNBELIEVABLE *ENDING*`,
        badge: 'NO WAY!',
        templateId: 'reaction',
        accentColor: '#ef4444',
        textSide: isVertical ? 'center' : 'right',
        artPrompt: `Explosive viral YouTube reaction artwork of ${core}, dramatic wide-angle low camera shot, blazing crimson and gold volumetric light rays, flying debris and ember sparks, crisp sharp focal subject on the left with open space on the right, ${framing}, zero text, zero UI`,
      },
    ];
  }

  if (isCrate) {
    return [
      {
        id: 'jackpot',
        label: 'Mega Luck',
        headline: `JACKPOT *DROP*!`,
        badge: 'SO LUCKY',
        templateId: 'reaction',
        accentColor: '#facc15',
        textSide: isVertical ? 'center' : 'right',
        artPrompt: `Hyper-vibrant glowing treasure crate bursting open with golden electric energy beams and neon ice-blue aura inspired by ${core}, floating sparks and crisp studio reflections, hero object framed on the left with dark clean space on the right, ${framing}, zero text, zero UI`,
      },
      {
        id: 'cinema',
        label: 'Hero Reveal',
        headline: `FINALLY *GOT* IT`,
        badge: 'MYTHIC',
        templateId: 'bold-creator',
        accentColor: '#22d3ee',
        textSide: isVertical ? 'center' : 'left',
        artPrompt: `Cinematic close-up hero reveal inspired by ${core}, dramatic icy cyan and fiery orange rim lights, moody dark studio backdrop, glowing volumetric haze, clean dark negative space on the left, ${framing}, 8k glossy render, zero text, zero HUD`,
      },
      {
        id: 'compare',
        label: 'Odds Twist',
        headline: `BEST *LUCK* EVER`,
        badge: 'EPIC',
        templateId: 'before-after',
        accentColor: '#ff6a00',
        textSide: 'center',
        artPrompt: `High-contrast cinematic transformation scene of ${core}, dim empty dark side transforming into radiant blazing gold and neon aura side, dramatic spotlight rays, ultra crisp professional YouTube art, ${framing}, zero text`,
      },
    ];
  }

  if (isTutorial) {
    return [
      {
        id: 'secret',
        label: 'Pro Secret',
        headline: `THE *PRO* SECRET`,
        badge: 'PRO GUIDE',
        templateId: 'tutorial',
        accentColor: '#22d3ee',
        textSide: isVertical ? 'center' : 'right',
        artPrompt: `Sleek modern studio scene representing ${core}, crisp electric cyan and deep navy rim lighting, dramatic shallow depth of field, sharp hero object on the left with uncluttered dark space on the right for title card, ${framing}, zero text, zero watermark`,
      },
      {
        id: 'mistake',
        label: 'Stop Doing This',
        headline: `STOP *DOING* THIS`,
        badge: 'MUST KNOW',
        templateId: 'bold-creator',
        accentColor: '#ef4444',
        textSide: isVertical ? 'center' : 'left',
        artPrompt: `High-contrast dramatic warning-mood YouTube studio visual illustrating ${core}, blazing red and orange accent lighting, sharp dramatic focal point on the right, clean dark negative space on the left, ${framing}, zero text`,
      },
      {
        id: 'clean',
        label: 'Clean Editorial',
        headline: `MASTER *THIS* FAST`,
        badge: '',
        templateId: 'clean-minimal',
        accentColor: '#ff6a00',
        textSide: 'center',
        artPrompt: `Clean minimalist Apple-grade studio photography for ${core}, soft cinematic key light, rich neutral dark charcoal background with subtle warm orange accent flare, centered hero subject with room at the bottom for title, ${framing}, zero text`,
      },
    ];
  }

  if (isGaming) {
    return [
      {
        id: 'hype',
        label: 'Cinema Action',
        headline: `INSANE *CLUTCH*!`,
        badge: 'MUST WATCH',
        templateId: 'bold-creator',
        accentColor: '#ff6a00',
        textSide: isVertical ? 'center' : 'left',
        artPrompt: `Ultra-vivid cinematic gaming artwork inspired by ${core}, dramatic neon orange and cool teal rim lighting, glowing ember sparks, dynamic action pose framed on the right side with clean dark negative space on the left for bold title text, ${framing}, zero text, zero HUD, zero minimap`,
      },
      {
        id: 'shock',
        label: 'Viral Reaction',
        headline: `NO *WAY* THIS WORKED`,
        badge: 'NO WAY!',
        templateId: 'reaction',
        accentColor: '#ef4444',
        textSide: isVertical ? 'center' : 'right',
        artPrompt: `Explosive high-energy YouTube gaming thumbnail artwork of ${core}, dramatic low-angle shot, intense crimson and gold volumetric backlight, speed energy blur behind subject, razor-sharp hero on the left with open space on the right, ${framing}, zero text, zero UI`,
      },
      {
        id: 'spotlight',
        label: 'Studio Focus',
        headline: `TOP *LEVEL* PLAY`,
        badge: 'EPIC',
        templateId: 'podcast',
        accentColor: '#ff8c2e',
        textSide: isVertical ? 'center' : 'left',
        artPrompt: `Moody dramatic spotlight studio render inspired by ${core}, warm amber circular rim light halo behind central hero subject, rich dark atmospheric shadows, crisp contrast, clean negative space on the left, ${framing}, zero text`,
      },
    ];
  }

  return [
    {
      id: 'curiosity',
      label: 'Bold Hook',
      headline: `THIS *CHANGED* EVERYTHING`,
      badge: 'MUST WATCH',
      templateId: 'bold-creator',
      accentColor: '#ff6a00',
      textSide: isVertical ? 'center' : 'left',
      artPrompt: `Dramatic cinematic YouTube thumbnail artwork illustrating ${core}, rich orange rim lighting and cool teal shadow fill, shallow depth of field, focal subject on the right with clean dark negative space on the left for headline, ${framing}, ultra sharp, zero text, zero watermark`,
    },
    {
      id: 'minimal',
      label: 'Clean Studio',
      headline: `THE *REAL* TRUTH`,
      badge: '',
      templateId: 'clean-minimal',
      accentColor: '#ff6a00',
      textSide: 'center',
      artPrompt: `Clean modern studio photograph representing ${core}, crisp directional lighting, uncluttered dark charcoal backdrop with generous bottom negative space for editorial typography, vivid natural colors, ${framing}, zero text`,
    },
    {
      id: 'contrast',
      label: 'Split Drama',
      headline: `BEFORE *VS* AFTER`,
      badge: 'VS',
      templateId: 'before-after',
      accentColor: '#facc15',
      textSide: 'center',
      artPrompt: `Dramatic high-contrast split-lighting visual representing ${core}, cool desaturated shadow side contrasting against blazing warm golden highlight side, crisp central hero subject, energetic depth, ${framing}, zero text`,
    },
  ];
}

export function buildProArtPrompt(
  rawPrompt: string,
  style: string,
  format: ThumbnailFormat,
  textSide?: string
): string {
  const hints: Record<string, string> = {
    'bold-creator':
      'dramatic cinematic orange rim lighting, cool teal shadow fill, glowing ember sparks, Hollywood color grading, ultra high contrast',
    'clean-minimal':
      'clean modern studio lighting, uncluttered minimalist backdrop, crisp editorial framing, sharp focus',
    tutorial:
      'sharp tech studio atmosphere, electric cyan and deep navy rim lighting, crisp depth of field, sleek high-tech mood',
    'before-after':
      'dramatic high-contrast transformation scene, split cool blue vs warm gold lighting, sharp central focal subject, energetic glow',
    podcast:
      'warm moody studio lighting, soft amber ring light glow behind subject, shallow depth of field bokeh background, rich shadows',
    reaction:
      'explosive high-energy YouTube gaming reaction artwork, intense crimson and gold rim light, dynamic angle, speed energy, ultra vivid colors',
  };
  const spaceHint =
    format === '9:16'
      ? 'vertical 9:16 portrait composition, keep clean dark negative space in the upper third for bold title text'
      : textSide === 'right'
        ? 'widescreen 16:9 composition, place main hero subject on the left half and leave clean dark negative space on the right half for bold title text'
        : textSide === 'center'
          ? 'widescreen 16:9 composition, place main hero subject cleanly centered with moody space along the bottom edge for bold title text'
          : 'widescreen 16:9 composition, place main hero subject on the right half and leave clean dark negative space on the left half for bold title text';

  const hint = hints[style] || hints['bold-creator'];
  return `${rawPrompt}, ${hint}, ${spaceHint}, professional viral YouTube thumbnail artwork, studio lighting, hyper-detailed, crisp sharp focus, vivid saturated colors, no text, no letters, no words, no watermark, no logo, no UI HUD, no chat overlay, no speedometer`;
}

export async function generateThumbnailConceptsWithAgent(params: {
  apiKey?: string;
  textModel?: string;
  topic: string;
  format: ThumbnailFormat;
  fetchImpl?: typeof fetch;
}): Promise<{ concepts: ThumbnailConcept[]; source: 'agent' | 'smart' }> {
  const fallback = buildRuleBasedConcepts(params.topic, params.format);
  const apiKey = (params.apiKey || '').trim();
  if (!apiKey) {
    return { concepts: fallback, source: 'smart' };
  }

  const fetchFn = params.fetchImpl ?? fetch;
  const model = encodeURIComponent((params.textModel || 'gemini-2.5-flash').trim());
  const isVertical = params.format === '9:16';

  const systemPrompt = [
    'You are an elite YouTube Thumbnail Designer Agent specializing in high-CTR viral thumbnails (gaming, creator vlogs, tech, tutorials).',
    'Given a video topic/title and target format, design 3 DISTINCT high-CTR thumbnail concepts with completely different psychological angles (e.g., Epic Showdown, Curiosity/Drama, Shock/Reaction, Pro Secret, Clean Studio).',
    'Rules:',
    '- Each headline must be 2 to 4 punchy words (never repeat the full raw title), wrapping EXACTLY ONE power word in *asterisks* for highlight.',
    '- Keep badge to 0-2 short uppercase words.',
    '- templateId must be one of: bold-creator, clean-minimal, tutorial, before-after, podcast, reaction (pick 3 DIFFERENT templates).',
    '- textSide must be one of: left, right, center (on 9:16 prefer center).',
    '- accentColor must be a vivid hex code like #ff6a00, #facc15, #ef4444, #22d3ee, #ff8c2e, #a855f7.',
    '- artPrompt must describe a brand-new, studio-lit, photorealistic/cinematic artwork scene with NO text, NO letters, NO watermark, NO game UI/chat/minimap HUD, and open negative space matching textSide.',
    'Return ONLY valid JSON: { "concepts": [ { "id": "c1", "label": "...", "headline": "...", "badge": "...", "templateId": "...", "accentColor": "#...", "textSide": "...", "artPrompt": "..." } ] }',
  ].join('\n');

  try {
    const upstream = await fetchFn(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                {
                  text: `${systemPrompt}\n\nTarget format: ${isVertical ? '9:16 vertical Short/Reel' : '16:9 horizontal YouTube video'}\nVideo topic: ${params.topic}`,
                },
              ],
            },
          ],
          generationConfig: {
            responseMimeType: 'application/json',
            temperature: 0.85,
          },
        }),
      }
    );

    if (!upstream.ok) {
      return { concepts: fallback, source: 'smart' };
    }

    const data = (await upstream.json().catch(() => ({}))) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text || '';
    const jsonMatch = /\{[\s\S]*\}/.exec(rawText);
    if (!jsonMatch) return { concepts: fallback, source: 'smart' };

    const parsed = JSON.parse(jsonMatch[0]) as { concepts?: unknown[] };
    if (!Array.isArray(parsed.concepts) || parsed.concepts.length === 0) {
      return { concepts: fallback, source: 'smart' };
    }

    const out: ThumbnailConcept[] = [];
    const usedTemplates = new Set<string>();
    parsed.concepts.slice(0, 3).forEach((raw, idx) => {
      const obj = (raw ?? {}) as Record<string, unknown>;
      const fb = fallback[idx] || fallback[0];
      let tpl = typeof obj.templateId === 'string' && VALID_TEMPLATES.has(obj.templateId as ThumbnailTemplateId)
        ? (obj.templateId as ThumbnailTemplateId)
        : fb.templateId;
      if (usedTemplates.has(tpl)) tpl = fb.templateId;
      usedTemplates.add(tpl);

      const side = typeof obj.textSide === 'string' && VALID_SIDES.has(obj.textSide as 'left' | 'right' | 'center')
        ? (obj.textSide as 'left' | 'right' | 'center')
        : fb.textSide;

      out.push({
        id: typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim().slice(0, 24) : `c-${idx + 1}`,
        label: typeof obj.label === 'string' && obj.label.trim() ? obj.label.trim().slice(0, 22) : fb.label,
        headline: clampWords(typeof obj.headline === 'string' ? obj.headline : '', fb.headline),
        badge: typeof obj.badge === 'string' ? obj.badge.trim().toUpperCase().slice(0, 16) : fb.badge,
        templateId: tpl,
        accentColor: sanitizeHex(obj.accentColor, fb.accentColor),
        textSide: isVertical ? 'center' : side,
        artPrompt:
          typeof obj.artPrompt === 'string' && obj.artPrompt.trim().length > 15
            ? obj.artPrompt.trim().slice(0, 520)
            : fb.artPrompt,
      });
    });

    if (out.length < 2) return { concepts: fallback, source: 'smart' };
    return { concepts: out, source: 'agent' };
  } catch {
    return { concepts: fallback, source: 'smart' };
  }
}
