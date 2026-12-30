/**
 * FLECT Pro Gaming Thumbnail Agent
 * Stage 1: Analyze 3–5 reference frames + title (game, hero character, mood, exciting moment,
 *          3 punchy 2–4 word hook choices, and 4 genuinely different story concepts).
 * Stage 2: Build strict zero-HUD, zero-text cinematic thumbnail prompts keeping character outfits
 *          and game art style faithful to the supplied reference frames.
 *
 * Inspired by the Thumbnail Designer Agent pattern in darkzOGx/youtube-automation-agent (MIT License).
 */

import type { ReferenceImagePart, ThumbnailImageProvider } from './imageProvider';

export type ThumbnailFormat = '16:9' | '9:16';

export interface FrameAnalysis {
  game: string;
  mainCharacter: string;
  mood: string;
  excitingMoment: string;
}

export interface ThumbnailConcept {
  id: string;
  label: string;
  angle: string;
  sceneSummary: string;
  headline: string;
  accentColor: string;
  textSide: 'left' | 'right';
  artPrompt: string;
}

export interface AnalyzePipelineResult {
  analysis: FrameAnalysis;
  hooks: string[];
  concepts: ThumbnailConcept[];
  mode: 'ai' | 'fallback';
}

const VALID_SIDES = new Set<'left' | 'right'>(['left', 'right']);

function sanitizeHex(raw: unknown, fallback: string): string {
  return typeof raw === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw.trim()) ? raw.trim() : fallback;
}

function cleanHook(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw.replace(/\*/g, '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return fallback;
  const words = cleaned.split(' ').slice(0, 4);
  return words.join(' ').toUpperCase().slice(0, 32);
}

function extractCoreSubject(topic: string): string {
  return (
    topic
      .replace(/#[\w]+/g, ' ')
      .replace(/\|+/g, ' ')
      .replace(/[^\p{L}\p{N}\s'&!-]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim() || 'intense gaming showdown'
  );
}

/**
 * Niche-aware 4-concept fallback (clearly different story scenes, NOT color variants).
 */
export function buildFallbackAnalysis(topic: string): AnalyzePipelineResult {
  const core = extractCoreSubject(topic);
  const low = core.toLowerCase();

  let game = 'Action Video Game';
  if (/\b(gta|grand ?rp|los santos|rp)\b/.test(low)) game = 'GTA 5 Roleplay';
  else if (/\b(free ?fire|ff|clock ?tower|gloo)\b/.test(low)) game = 'Free Fire';
  else if (/\b(bgmi|pubg|m416|glacier|erangel)\b/.test(low)) game = 'BGMI / PUBG';
  else if (/\bvalorant\b/.test(low)) game = 'Valorant';
  else if (/\bminecraft\b/.test(low)) game = 'Minecraft';

  const isHideSeek = /\b(hide|seek|clock|timer|found|hiding)\b/.test(low);
  const isVs = /\b(vs|versus|batman|human|battle|fight)\b/.test(low);
  const isCrate = /\b(crate|opening|lucky|luckiest|spin|drop|glacier|m416)\b/.test(low);

  if (isHideSeek) {
    return {
      analysis: {
        game,
        mainCharacter: 'Hero character wearing the exact outfit, colors, and gear shown in the reference frames',
        mood: 'high-tension stealth suspense',
        excitingMoment: 'Hiding inches away while a seeker closes in as time runs out',
      },
      hooks: ['FOUND ME?!', '1 SECOND LEFT!', 'SO CLOSE!'],
      concepts: [
        {
          id: 'hiding-close',
          label: 'Hiding Near Enemy',
          angle: 'Extreme tension stealth close-up',
          sceneSummary: 'Hero crouches behind cover in the foreground holding breath while a seeker flashlight sweeps right behind them.',
          headline: 'FOUND ME?!',
          accentColor: '#ff6a00',
          textSide: 'left',
          artPrompt:
            'Close-up tense stealth moment: the hero character matching the exact outfit and style from the reference frames crouches tightly in foreground shadow on the right (occupying 52% of frame height) with wide nervous eyes glancing sideways, while an ominous glowing seeker silhouette with a bright volumetric flashlight beam searches just behind the concrete pillar in the blurred moody background',
        },
        {
          id: 'giant-clock',
          label: 'Giant Clock',
          angle: 'Time-running-out dread',
          sceneSummary: 'Hero sprints beneath a towering glowing clock face (hands only, no numbers/text) casting dramatic orange light.',
          headline: '1 SECOND LEFT!',
          accentColor: '#facc15',
          textSide: 'right',
          artPrompt:
            'Dramatic low-angle cinematic shot: the hero character from the reference frames on the left (50% frame height) looking panicked and sprinting forward as a towering monumental glowing clock face with bright sweeping hands (NO numbers, NO digits, NO text) looms through thick volumetric fog in the background',
        },
        {
          id: 'high-chase',
          label: 'Rooftop Chase',
          angle: 'Dynamic motion pursuit',
          sceneSummary: 'Hero leaps past flying debris toward camera while chasing silhouettes close in through glowing smoke.',
          headline: 'RUN NOW!',
          accentColor: '#ef4444',
          textSide: 'left',
          artPrompt:
            'High-speed dynamic chase action shot: the hero character from the reference frames lunges toward the camera on the right (55% frame height) with explosive speed streaks, flying dust particles, and pursuing dark silhouettes emerging from blinding amber and teal smoke behind',
        },
        {
          id: 'shocked-closeup',
          label: 'Shocked Close-Up',
          angle: 'Pure facial reaction',
          sceneSummary: 'Tight dramatic hero close-up illuminated by stark red danger light on the face against dark blurred depth.',
          headline: 'CAUGHT LIVE!',
          accentColor: '#22d3ee',
          textSide: 'left',
          artPrompt:
            'Ultra-expressive tight portrait close-up of the hero character from the reference frames positioned on the right (58% frame height) reacting in total shock as harsh crimson warning light illuminates one side of the face and cool cyan rim light traces the shoulders over a heavily blurred cinematic night background',
        },
      ],
      mode: 'fallback',
    };
  }

  if (isVs) {
    return {
      analysis: {
        game,
        mainCharacter: 'Lead rival/hero matching the exact armor, mask, vehicle, or outfit in the reference frames',
        mood: 'epic high-stakes rivalry',
        excitingMoment: 'Face-to-face showdown before impact',
      },
      hooks: ['WHO WINS?!', 'NO MERCY!', 'EPIC CLASH!'],
      concepts: [
        {
          id: 'faceoff-showdown',
          label: 'Face-Off Clash',
          angle: 'Hero vs rival confrontation',
          sceneSummary: 'Hero looms large in foreground facing off against the rival silhouette with blazing teal vs orange backlight.',
          headline: 'WHO WINS?!',
          accentColor: '#ff6a00',
          textSide: 'left',
          artPrompt:
            'Epic cinematic showdown inspired by the reference frames: the main hero character matching the exact outfit and game art style stands large and defiant on the right (55% frame height) angled toward a menacing rival silhouette glowing in the blurred background with dramatic split cool-blue and fiery-orange rim lights and floating ember sparks',
        },
        {
          id: 'vehicle-chase',
          label: 'Night Chase',
          angle: 'High-speed vehicle pursuit',
          sceneSummary: 'Hero vehicle bursts out of wet neon mist with headlights blazing and dramatic sparks flying.',
          headline: 'NO ESCAPE!',
          accentColor: '#22d3ee',
          textSide: 'left',
          artPrompt:
            'Intense cinematic night pursuit matching the vehicles and character style from the reference frames: the main character dominates the right foreground (52% height) leaning dynamically in action as sleek dark armored headlights pierce rain-soaked neon street haze and fiery sparks trail across the heavily blurred background',
        },
        {
          id: 'ambush-shadow',
          label: 'Hidden Ambush',
          angle: 'Suspenseful stealth trap',
          sceneSummary: 'Hero lurks silently above glowing spotlights waiting to strike the target below.',
          headline: 'TRAP SET!',
          accentColor: '#facc15',
          textSide: 'right',
          artPrompt:
            'Suspenseful ambush scene faithful to the reference outfits and game style: the hero character stands large on the left side (52% height) half-lit by golden rim light peering down into a moody fog-filled garage with sweeping security beams and deep cinematic shadows',
        },
        {
          id: 'shocked-impact',
          label: 'Shocked Reaction',
          angle: 'Explosive turning point',
          sceneSummary: 'Close-up expressive pose as bright red-gold shockwave erupts behind the character.',
          headline: 'IMPOSSIBLE!',
          accentColor: '#ef4444',
          textSide: 'left',
          artPrompt:
            'Dramatic close-up reaction frame keeping exact reference character details: the hero on the right (58% frame height) turns sharply toward the camera in disbelief as a blazing crimson-and-gold shockwave bursts through the blurred dark background',
        },
      ],
      mode: 'fallback',
    };
  }

  if (isCrate) {
    return {
      analysis: {
        game,
        mainCharacter: 'Player character wearing the exact outfit/weapon skin shown in the reference frames',
        mood: 'electrifying jackpot excitement',
        excitingMoment: 'The instant a mythic rare item erupts from the glowing crate',
      },
      hooks: ['JACKPOT!', 'FIRST TRY?!', 'MYTHIC DROP!'],
      concepts: [
        {
          id: 'crate-burst',
          label: 'Glowing Reveal',
          angle: 'Erupting treasure drop',
          sceneSummary: 'Hero gazes in awe as blinding icy-blue and golden energy erupts from a weapon crate.',
          headline: 'JACKPOT!',
          accentColor: '#22d3ee',
          textSide: 'left',
          artPrompt:
            'Electrifying mythic weapon drop scene matching the exact character outfit and weapon style from the reference frames: the hero stands large on the right (52% height) in amazed celebratory pose holding/reaching toward blinding icy-cyan energy beams erupting out of a cracked crate in a richly blurred dark arena with drifting crystal sparks',
        },
        {
          id: 'shocked-drop',
          label: 'Shocked Close-Up',
          angle: 'Pure disbelief reaction',
          sceneSummary: 'Tight hero portrait bathed in dazzling gold light from off-screen rare pull.',
          headline: 'FIRST TRY?!',
          accentColor: '#facc15',
          textSide: 'left',
          artPrompt:
            'Tight dramatic close-up of the hero character from the reference frames on the right (58% height) hands raised in total disbelief, warm golden jackpot glow washing across the face and rim lighting shoulders over a smooth dark blurred background filled with glowing bokeh embers',
        },
        {
          id: 'vault-hero',
          label: 'Power Pose',
          angle: 'Mythic gear showcase',
          sceneSummary: 'Hero dominates foreground brandishing the glowing mythic item in dramatic moody rain.',
          headline: 'MYTHIC DROP!',
          accentColor: '#ff6a00',
          textSide: 'right',
          artPrompt:
            'Cinematic low-angle hero showcase faithful to the reference game style and character outfit: the hero stands powerfully on the left (55% height) silhouetted by bright orange and electric blue rim lights with dramatic atmospheric fog and sparkling reflections',
        },
        {
          id: 'last-spin',
          label: 'Final Gamble',
          angle: 'All-or-nothing suspense',
          sceneSummary: 'Glowing mystery orb floats inches from hero fingers against deep crimson shadow.',
          headline: 'ALL IN!',
          accentColor: '#ef4444',
          textSide: 'left',
          artPrompt:
            'High-tension suspense scene featuring the character from the reference frames on the right (52% height) staring intensely at a blinding floating mystery sphere radiating fiery crimson light through deep cinematic shadows and heavy background blur',
        },
      ],
      mode: 'fallback',
    };
  }

  return {
    analysis: {
      game,
      mainCharacter: 'Hero character wearing the exact outfit, gear, and colors shown in the reference frames',
      mood: 'bold high-energy gaming action',
      excitingMoment: `Peak dramatic moment from "${core}"`,
    },
    hooks: ['NO WAY!', 'INSANE PLAY!', 'HOW?!'],
    concepts: [
      {
        id: 'hero-action',
        label: 'Hero Action',
        angle: 'Explosive foreground leap',
        sceneSummary: 'Large expressive hero charging into action with blazing rim light and flying sparks.',
        headline: 'INSANE PLAY!',
        accentColor: '#ff6a00',
        textSide: 'left',
        artPrompt: `Explosive cinematic gaming thumbnail artwork faithful to the exact character outfit, gear, and art style in the reference frames: one large hero character positioned on the right (54% frame height) mid-action with intense determined pose, dramatic fiery orange rim light and cool teal shadow fill, rich depth-of-field blurred cinematic background with glowing embers`,
      },
      {
        id: 'close-danger',
        label: 'Close Call',
        angle: 'Enemy right behind hero',
        sceneSummary: 'Hero looks back nervously while a looming threat closes in through volumetric fog.',
        headline: 'NO WAY!',
        accentColor: '#ef4444',
        textSide: 'left',
        artPrompt: `High-tension stealth danger frame matching the reference character and game style: hero crouched large on the right (52% height) glancing nervously over shoulder while a looming menacing silhouette sweeps a bright crimson light beam through thick misty blurred ruins behind`,
      },
      {
        id: 'shocked-face',
        label: 'Shocked Close-Up',
        angle: 'Tight reaction portrait',
        sceneSummary: 'Expressive tight hero close-up lit by stark neon cyan and gold contrast.',
        headline: 'HOW?!',
        accentColor: '#22d3ee',
        textSide: 'right',
        artPrompt: `Tight ultra-expressive close-up reaction of the exact hero character from the reference frames positioned on the left (58% height) with dramatic astonished expression, razor-sharp cyan key light and warm gold rim outline against a deeply blurred dark neon background`,
      },
      {
        id: 'boss-standoff',
        label: 'Epic Standoff',
        angle: 'Calm before the storm',
        sceneSummary: 'Low-angle hero facing towering glowing threat through smoke and backlight.',
        headline: 'GAME OVER?',
        accentColor: '#facc15',
        textSide: 'left',
        artPrompt: `Epic low-angle standoff scene faithful to the reference outfits and style: hero stands commanding on the right (50% height) bathed in brilliant golden backlight piercing volumetric smoke and dark cinematic debris in the heavily blurred background`,
      },
    ],
    mode: 'fallback',
  };
}

/**
 * Enforces every mandatory visual rule for professional YouTube gaming thumbnails.
 */
export function buildStrictGamingArtPrompt(params: {
  conceptPrompt: string;
  analysis?: Partial<FrameAnalysis>;
  format: ThumbnailFormat;
  textSide: 'left' | 'right';
  editInstruction?: string;
}): string {
  const isVertical = params.format === '9:16';
  const sideRule = isVertical
    ? 'vertical 9:16 portrait composition: place the large hero character in the lower 55% and reserve completely clean, dark, uncluttered negative space in the upper 38% for the headline'
    : params.textSide === 'right'
      ? 'widescreen 16:9 composition: place the ONE large hero character (45-60% of frame height) on the LEFT half of the frame, facing slightly inward/camera, and reserve clean, dark, atmospheric uncluttered negative space on the RIGHT half for the headline'
      : 'widescreen 16:9 composition: place the ONE large hero character (45-60% of frame height) on the RIGHT half of the frame, facing slightly inward/camera, and reserve clean, dark, atmospheric uncluttered negative space on the LEFT half for the headline';

  const contextLines: string[] = [];
  if (params.analysis?.game) contextLines.push(`Game/universe: ${params.analysis.game}.`);
  if (params.analysis?.mainCharacter) {
    contextLines.push(`Main hero character appearance (stay faithful to reference frames): ${params.analysis.mainCharacter}.`);
  }
  if (params.analysis?.mood) contextLines.push(`Mood: ${params.analysis.mood}.`);

  const editLine = params.editInstruction?.trim()
    ? `USER EDIT REQUEST (apply prominently): ${params.editInstruction.trim()}.`
    : '';

  return [
    'Create a studio-quality, viral YouTube gaming thumbnail artwork.',
    params.conceptPrompt,
    ...contextLines,
    editLine,
    `COMPOSITION: ${sideRule}.`,
    'MANDATORY QUALITY RULES:',
    '- ONE large hero character filling roughly 45-60% of frame height with a bold, expressive, readable pose and crisp facial/helmet detail.',
    '- Keep character outfit, mask, helmet, colors, weapons, and game art style strictly faithful to the provided reference frames.',
    '- COMPLETELY repaint the background into a cinematic, atmospheric environment with strong depth, creamy background blur (shallow depth of field), volumetric fog/light beams, and dramatic lighting.',
    '- Strong glowing rim light outlining the hero shoulders/head, rich vivid color grading, and unmistakable contrast separating the hero from the darker background.',
    '- COMPLETELY REMOVE ALL game UI, HUD, health bars, minimaps, chat boxes, buttons, banners, speedometers, kill feeds, logos, watermarks, and software icons (such as Photoshop Ps icons).',
    '- STRICTLY ZERO TEXT: do not draw any letters, words, captions, numbers, subtitles, digits, or typography anywhere in the image.',
  ]
    .filter(Boolean)
    .join('\n');
}

/**
 * Runs Stage 1 multimodal analysis using 3–5 selected reference frames + video title.
 */
export async function analyzeFramesAndTitle(params: {
  provider: ThumbnailImageProvider;
  title: string;
  format: ThumbnailFormat;
  referenceFrames: ReferenceImagePart[];
}): Promise<AnalyzePipelineResult> {
  const fallback = buildFallbackAnalysis(params.title);
  if (!params.provider.isConfigured()) {
    return fallback;
  }

  const systemPrompt = [
    'You are an elite YouTube gaming thumbnail director.',
    'Carefully inspect the provided gameplay reference frames and video title.',
    'Identify:',
    '1. game: exact game/universe name',
    '2. mainCharacter: precise description of the main hero outfit, mask/helmet, colors, proportions, and game art style from the frames',
    '3. mood: the emotional tone (e.g., tense stealth suspense, high-speed chaos, triumphant jackpot)',
    '4. excitingMoment: the single most clickable dramatic idea combining the title and what is visible',
    '5. hooks: EXACTLY 3 ultra-punchy 2-4 word thumbnail hooks (uppercase, e.g. "FOUND ME?!", "1 SECOND LEFT!", "WHO WINS?!"). NEVER just shorten or repeat the raw title verbatim.',
    '6. concepts: EXACTLY 4 clearly DIFFERENT story/composition concepts (NOT color variants!) — e.g., intense chase, hiding inches from a close enemy, giant glowing countdown clock (no numbers!), shocked close-up reaction.',
    'Rules for each concept:',
    '- id: short slug',
    '- label: 2-3 word name',
    '- angle: short psychological hook',
    '- sceneSummary: 1 crisp sentence explaining the visual scene',
    '- headline: one of the 2-4 word hooks (uppercase, NO asterisks)',
    '- accentColor: vivid hex code (#ff6a00, #facc15, #ef4444, #22d3ee, #a855f7)',
    '- textSide: "left" or "right" (opposite the hero character)',
    '- artPrompt: detailed cinematic repaint scene keeping exact reference outfits/game style, ONE hero 45-60% frame height, repainted blurred dramatic background, rim lighting, NO game HUD/chat/buttons/speedometer/watermarks/icons, NO text/letters/numbers anywhere.',
    'Return ONLY strict JSON matching: { "analysis": { "game": "...", "mainCharacter": "...", "mood": "...", "excitingMoment": "..." }, "hooks": ["...", "...", "..."], "concepts": [ { "id": "...", "label": "...", "angle": "...", "sceneSummary": "...", "headline": "...", "accentColor": "#...", "textSide": "left|right", "artPrompt": "..." } ] }',
  ].join('\n');

  const userPrompt = `Video title: "${params.title}"\nTarget format: ${params.format === '9:16' ? '9:16 vertical Short' : '16:9 horizontal YouTube thumbnail (1280x720)'}\nNumber of reference frames attached: ${params.referenceFrames.length}.`;

  const parsed = await params.provider.analyzeJson({
    systemPrompt,
    userPrompt,
    referenceFrames: params.referenceFrames,
  });

  if (!parsed) return fallback;

  const rawA = (parsed.analysis ?? {}) as Record<string, unknown>;
  const analysis: FrameAnalysis = {
    game: typeof rawA.game === 'string' && rawA.game.trim() ? rawA.game.trim().slice(0, 60) : fallback.analysis.game,
    mainCharacter:
      typeof rawA.mainCharacter === 'string' && rawA.mainCharacter.trim()
        ? rawA.mainCharacter.trim().slice(0, 260)
        : fallback.analysis.mainCharacter,
    mood: typeof rawA.mood === 'string' && rawA.mood.trim() ? rawA.mood.trim().slice(0, 80) : fallback.analysis.mood,
    excitingMoment:
      typeof rawA.excitingMoment === 'string' && rawA.excitingMoment.trim()
        ? rawA.excitingMoment.trim().slice(0, 180)
        : fallback.analysis.excitingMoment,
  };

  const hooksRaw = Array.isArray(parsed.hooks) ? parsed.hooks : [];
  const hooks = [0, 1, 2].map((i) => cleanHook(hooksRaw[i], fallback.hooks[i]));

  const conceptsRaw = Array.isArray(parsed.concepts) ? parsed.concepts : [];
  const concepts: ThumbnailConcept[] = [0, 1, 2, 3].map((idx) => {
    const obj = (conceptsRaw[idx] ?? {}) as Record<string, unknown>;
    const fb = fallback.concepts[idx];
    const side = typeof obj.textSide === 'string' && VALID_SIDES.has(obj.textSide as 'left' | 'right')
      ? (obj.textSide as 'left' | 'right')
      : fb.textSide;
    return {
      id: typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim().slice(0, 28) : fb.id,
      label: typeof obj.label === 'string' && obj.label.trim() ? obj.label.trim().slice(0, 26) : fb.label,
      angle: typeof obj.angle === 'string' && obj.angle.trim() ? obj.angle.trim().slice(0, 48) : fb.angle,
      sceneSummary:
        typeof obj.sceneSummary === 'string' && obj.sceneSummary.trim()
          ? obj.sceneSummary.trim().slice(0, 160)
          : fb.sceneSummary,
      headline: cleanHook(obj.headline, hooks[idx % hooks.length] || fb.headline),
      accentColor: sanitizeHex(obj.accentColor, fb.accentColor),
      textSide: side,
      artPrompt:
        typeof obj.artPrompt === 'string' && obj.artPrompt.trim().length > 25
          ? obj.artPrompt.trim().slice(0, 650)
          : fb.artPrompt,
    };
  });

  return {
    analysis,
    hooks,
    concepts,
    mode: 'ai',
  };
}
