/**
 * YouTube Title, Description, Hashtags & Tags Optimizer.
 * Reuses the existing server-side free-tier text model helper (`ThumbnailImageProvider.analyzeJson`).
 * Zero provider names, API keys, or model names are ever returned to the browser.
 */

import type { ThumbnailImageProvider } from './imageProvider';

export interface MetadataSuggestionResult {
  titles: string[];
  description: string;
  hashtags: string[];
  tags: string[];
  mode: 'ai' | 'template';
}

function clampTitle(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim().slice(0, 100);
}

function sanitizeTags(rawTags: string[]): string[] {
  const out: string[] = [];
  let totalChars = 0;
  const seen = new Set<string>();
  for (const item of rawTags) {
    const clean = item.replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 60);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    // YouTube enforces 500 total chars across tags (commas counted conservatively)
    const addLen = clean.length + (out.length > 0 ? 1 : 0);
    if (totalChars + addLen > 480) break;
    seen.add(key);
    out.push(clean);
    totalChars += addLen;
  }
  return out;
}

function sanitizeHashtags(rawTags: string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of rawTags) {
    const clean = item.replace(/^#+/, '').replace(/[^\p{L}\p{N}_]/gu, '').slice(0, 32);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(`#${clean}`);
    if (out.length >= 6) break;
  }
  return out;
}

export function buildFallbackOptimization(input: {
  title: string;
  description: string;
  tags: string[];
}): MetadataSuggestionResult {
  const base = clampTitle(input.title || 'My New Video').replace(/\|.*$/, '').trim() || 'My New Video';
  const shortBase = base.slice(0, 68);
  const words = base
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3)
    .slice(0, 6);

  const titles = [
    clampTitle(shortBase),
    clampTitle(`${shortBase} (Full Moment)`),
    clampTitle(`You Won't Believe This: ${shortBase}`),
    clampTitle(`${shortBase} — Gone Wrong!`),
    clampTitle(`Why Everyone Is Talking About ${shortBase}`),
  ];

  const hashtags = sanitizeHashtags([...words.slice(0, 3), 'YouTube', 'Gaming']);
  const tags = sanitizeTags([...input.tags, ...words, base.slice(0, 40)]);
  const desc = (input.description || '').trim()
    ? `${input.description.trim().slice(0, 4400)}\n\n${hashtags.join(' ')}`
    : `${base}\n\nWatch till the end and drop a comment with your favorite moment!\n\n${hashtags.join(' ')}`;

  return {
    titles,
    description: desc.slice(0, 5000),
    hashtags,
    tags,
    mode: 'template',
  };
}

export async function generateVideoOptimization(options: {
  provider: ThumbnailImageProvider;
  title: string;
  description: string;
  tags: string[];
  notes?: string;
}): Promise<MetadataSuggestionResult> {
  const fallback = buildFallbackOptimization(options);
  const systemPrompt = [
    'You are an experienced YouTube SEO and title strategist.',
    'Return ONLY strict JSON matching this schema:',
    '{"titles": string[5], "description": string, "hashtags": string[], "tags": string[]}',
    'Rules:',
    '- Provide exactly 5 distinct, high-CTR, honest titles (no clickbait lies), each under 95 characters.',
    '- Description should open with a strong 2-sentence hook, include brief chapters/CTA placeholders only if helpful, and stay under 1800 characters.',
    '- hashtags: 3 to 5 relevant hashtags without spaces (e.g. "#GTARP").',
    '- tags: 8 to 15 relevant search tags, total characters under 450.',
    '- Do not mention AI, prompts, or APIs.',
  ].join('\n');

  const userPrompt = [
    `Current title: ${options.title}`,
    `Current description: ${(options.description || '(empty)').slice(0, 1200)}`,
    `Current tags: ${options.tags.join(', ') || '(none)'}`,
    options.notes ? `Creator notes: ${options.notes.slice(0, 300)}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const json = await options.provider.analyzeJson({
    systemPrompt,
    userPrompt,
    referenceFrames: [],
  });

  if (!json) return fallback;

  const rawTitles = Array.isArray(json.titles)
    ? json.titles.map((t) => clampTitle(String(t))).filter(Boolean)
    : [];
  const titles = Array.from(new Set([...rawTitles, ...fallback.titles])).slice(0, 5);
  const description =
    typeof json.description === 'string' && json.description.trim()
      ? json.description.trim().slice(0, 5000)
      : fallback.description;
  const hashtags = Array.isArray(json.hashtags)
    ? sanitizeHashtags(json.hashtags.map(String))
    : fallback.hashtags;
  const tags = Array.isArray(json.tags)
    ? sanitizeTags(json.tags.map(String))
    : fallback.tags;

  return {
    titles,
    description,
    hashtags: hashtags.length > 0 ? hashtags : fallback.hashtags,
    tags: tags.length > 0 ? tags : fallback.tags,
    mode: 'ai',
  };
}
