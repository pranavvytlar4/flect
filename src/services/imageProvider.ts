/**
 * Swappable Server-Side AI Image & Frame Analysis Provider.
 *
 * Provider selection via env var `IMAGE_PROVIDER`:
 *   - `auto`   (default): uses first configured provider (gemini -> openai -> custom)
 *   - `gemini`: Google Gemini API (GEMINI_API_KEY, GEMINI_IMAGE_MODEL default gemini-2.5-flash-image, GEMINI_TEXT_MODEL default gemini-2.5-flash)
 *   - `openai`: OpenAI Images & Vision (OPENAI_API_KEY, OPENAI_IMAGE_MODEL default gpt-image-1, OPENAI_TEXT_MODEL default gpt-4o-mini)
 *   - `custom`: Self-hosted HTTP service (CUSTOM_IMAGE_API_URL, CUSTOM_IMAGE_API_KEY)
 *
 * Security rule: Provider names, API keys, model IDs, and raw upstream errors stay
 * strictly server-side and are never serialized to frontend responses.
 */

export type ProviderId = 'gemini' | 'openai' | 'custom' | 'none';

export interface ReferenceImagePart {
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  data: string; // raw base64 without data: prefix
}

export interface GenerateImageRequest {
  prompt: string;
  format: '16:9' | '9:16';
  referenceFrames: ReferenceImagePart[];
  style?: string;
}

export interface GenerateImageResult {
  imageDataUrl: string;
  mimeType: string;
}

export interface AnalyzeJsonRequest {
  systemPrompt: string;
  userPrompt: string;
  referenceFrames: ReferenceImagePart[];
}

export interface ProviderConfig {
  imageProvider?: string;
  geminiApiKey?: string;
  geminiImageModel?: string;
  geminiTextModel?: string;
  openaiApiKey?: string;
  openaiImageModel?: string;
  openaiTextModel?: string;
  customImageApiUrl?: string;
  customImageApiKey?: string;
}

export function resolveActiveProvider(cfg: ProviderConfig): ProviderId {
  const pref = (cfg.imageProvider || 'auto').trim().toLowerCase();
  if (pref === 'gemini') return cfg.geminiApiKey ? 'gemini' : 'none';
  if (pref === 'openai') return cfg.openaiApiKey ? 'openai' : 'none';
  if (pref === 'custom') return cfg.customImageApiUrl ? 'custom' : 'none';

  // auto priority
  if (cfg.geminiApiKey) return 'gemini';
  if (cfg.openaiApiKey) return 'openai';
  if (cfg.customImageApiUrl) return 'custom';
  return 'none';
}

export function parseSafeDataUrl(raw: unknown): ReferenceImagePart | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2_000_000) return null;
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(trimmed);
  if (!m) return null;
  return {
    mimeType: m[1] as ReferenceImagePart['mimeType'],
    data: m[2],
  };
}

export function parseReferenceFrames(input: unknown, maxFrames = 5): ReferenceImagePart[] {
  if (!Array.isArray(input)) return [];
  const out: ReferenceImagePart[] = [];
  for (const item of input) {
    if (out.length >= maxFrames) break;
    const parsed = parseSafeDataUrl(item);
    if (parsed) out.push(parsed);
  }
  return out;
}

export class ThumbnailImageProviderError extends Error {
  readonly statusCode: number;
  constructor(message: string, statusCode = 502) {
    super(message);
    this.statusCode = statusCode;
  }
}

export class ThumbnailImageProvider {
  private readonly cfg: ProviderConfig;
  private readonly fetchImpl: typeof fetch;

  constructor(cfg: ProviderConfig, fetchImpl: typeof fetch = fetch) {
    this.cfg = cfg;
    this.fetchImpl = fetchImpl;
  }

  get activeId(): ProviderId {
    return resolveActiveProvider(this.cfg);
  }

  isConfigured(): boolean {
    return this.activeId !== 'none';
  }

  /**
   * Multimodal JSON analysis of 3–5 reference video frames + title.
   * Returns raw parsed JSON or null if unavailable / failed.
   */
  async analyzeJson(req: AnalyzeJsonRequest): Promise<Record<string, unknown> | null> {
    const provider = this.activeId;
    if (provider === 'gemini' && this.cfg.geminiApiKey) {
      return this.analyzeWithGemini(req);
    }
    if (provider === 'openai' && this.cfg.openaiApiKey) {
      return this.analyzeWithOpenAI(req);
    }
    return null;
  }

  /**
   * Generates a brand-new cinematic thumbnail image guided by 3–5 reference frames.
   */
  async generateImage(req: GenerateImageRequest): Promise<GenerateImageResult> {
    const provider = this.activeId;
    if (provider === 'none') {
      throw new ThumbnailImageProviderError(
        'Thumbnail generation service is not configured on the server yet. Please contact the admin.',
        503
      );
    }
    if (provider === 'gemini') return this.generateWithGemini(req);
    if (provider === 'openai') return this.generateWithOpenAI(req);
    return this.generateWithCustom(req);
  }

  // ---------------- Gemini Adapter ----------------
  private async analyzeWithGemini(req: AnalyzeJsonRequest): Promise<Record<string, unknown> | null> {
    const model = encodeURIComponent((this.cfg.geminiTextModel || 'gemini-2.5-flash').trim());
    const parts: Array<Record<string, unknown>> = [
      { text: `${req.systemPrompt}\n\n${req.userPrompt}` },
    ];
    req.referenceFrames.forEach((f, idx) => {
      parts.push({ text: `Reference frame ${idx + 1}:` });
      parts.push({ inlineData: { mimeType: f.mimeType, data: f.data } });
    });

    try {
      const res = await this.fetchImpl(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': this.cfg.geminiApiKey!,
          },
          body: JSON.stringify({
            contents: [{ parts }],
            generationConfig: {
              responseMimeType: 'application/json',
              temperature: 0.7,
            },
          }),
        }
      );
      if (!res.ok) return null;
      const data = (await res.json().catch(() => ({}))) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text || '';
      const match = /\{[\s\S]*\}/.exec(rawText);
      if (!match) return null;
      return JSON.parse(match[0]) as Record<string, unknown>;
    } catch {
      return null;
    }
  }

  private async generateWithGemini(req: GenerateImageRequest): Promise<GenerateImageResult> {
    const model = encodeURIComponent((this.cfg.geminiImageModel || 'gemini-2.5-flash-image').trim());
    const parts: Array<Record<string, unknown>> = [{ text: req.prompt }];
    if (req.referenceFrames.length > 0) {
      parts.unshift({
        text: `Study these ${req.referenceFrames.length} reference frames ONLY to keep the exact character outfits, colors, mask/helmet details, vehicles, and game art style consistent. Do NOT copy the raw screenshot composition, HUD, chat box, minimap, buttons, banners, speedometers, or watermarks.`,
      });
      req.referenceFrames.forEach((f, idx) => {
        parts.push({ text: `Reference frame ${idx + 1}:` });
        parts.push({ inlineData: { mimeType: f.mimeType, data: f.data } });
      });
    }

    let res: Response;
    try {
      res = await this.fetchImpl(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': this.cfg.geminiApiKey!,
          },
          body: JSON.stringify({
            contents: [{ parts }],
            generationConfig: {
              responseModalities: ['IMAGE'],
              imageConfig: { aspectRatio: req.format },
            },
          }),
        }
      );
    } catch {
      throw new ThumbnailImageProviderError('Could not reach the thumbnail generator. Please try again.', 502);
    }

    const data = (await res.json().catch(() => ({}))) as {
      candidates?: Array<{
        finishReason?: string;
        content?: {
          parts?: Array<{
            inlineData?: { mimeType?: string; data?: string };
            inline_data?: { mime_type?: string; data?: string };
          }>;
        };
      }>;
    };

    if (!res.ok) {
      if (res.status === 429) {
        throw new ThumbnailImageProviderError('Generator is temporarily busy (rate limit). Wait a moment and retry.', 429);
      }
      if (res.status === 401 || res.status === 403) {
        throw new ThumbnailImageProviderError('Server image generation credentials are invalid or restricted.', 502);
      }
      throw new ThumbnailImageProviderError('Could not generate artwork for this prompt. Try adjusting your edit or retrying.', 502);
    }

    const outParts = data.candidates?.[0]?.content?.parts ?? [];
    for (const p of outParts) {
      const idata = p.inlineData;
      const idataSnake = p.inline_data;
      if (idata?.data) {
        const mime = idata.mimeType?.startsWith('image/') ? idata.mimeType : 'image/png';
        return { imageDataUrl: `data:${mime};base64,${idata.data}`, mimeType: mime };
      }
      if (idataSnake?.data) {
        const mime = idataSnake.mime_type?.startsWith('image/') ? idataSnake.mime_type : 'image/png';
        return { imageDataUrl: `data:${mime};base64,${idataSnake.data}`, mimeType: mime };
      }
    }

    throw new ThumbnailImageProviderError(
      'No artwork was returned for that scene description. Try a slightly different edit or click Regenerate.',
      502
    );
  }

  // ---------------- OpenAI Adapter (swappable alternative) ----------------
  private async analyzeWithOpenAI(req: AnalyzeJsonRequest): Promise<Record<string, unknown> | null> {
    const model = (this.cfg.openaiTextModel || 'gpt-4o-mini').trim();
    const content: Array<Record<string, unknown>> = [{ type: 'text', text: req.userPrompt }];
    for (const f of req.referenceFrames) {
      content.push({
        type: 'image_url',
        image_url: { url: `data:${f.mimeType};base64,${f.data}`, detail: 'low' },
      });
    }
    try {
      const res = await this.fetchImpl('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.cfg.openaiApiKey!}`,
        },
        body: JSON.stringify({
          model,
          response_format: { type: 'json_object' },
          temperature: 0.7,
          messages: [
            { role: 'system', content: req.systemPrompt },
            { role: 'user', content },
          ],
        }),
      });
      if (!res.ok) return null;
      const data = (await res.json().catch(() => ({}))) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const raw = data.choices?.[0]?.message?.content || '';
      const match = /\{[\s\S]*\}/.exec(raw);
      return match ? (JSON.parse(match[0]) as Record<string, unknown>) : null;
    } catch {
      return null;
    }
  }

  private async generateWithOpenAI(req: GenerateImageRequest): Promise<GenerateImageResult> {
    const model = (this.cfg.openaiImageModel || 'gpt-image-1').trim();
    const size = req.format === '9:16' ? '1024x1536' : '1536x1024';
    try {
      const res = await this.fetchImpl('https://api.openai.com/v1/images/generations', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.cfg.openaiApiKey!}`,
        },
        body: JSON.stringify({
          model,
          prompt: req.prompt,
          size,
          n: 1,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        data?: Array<{ b64_json?: string; url?: string }>;
      };
      if (!res.ok) {
        if (res.status === 429) {
          throw new ThumbnailImageProviderError('Generator is temporarily busy (rate limit). Retry shortly.', 429);
        }
        throw new ThumbnailImageProviderError('Could not generate artwork right now. Please retry.', 502);
      }
      const b64 = data.data?.[0]?.b64_json || '';
      if (b64) {
        return { imageDataUrl: `data:image/png;base64,${b64}`, mimeType: 'image/png' };
      }
      throw new ThumbnailImageProviderError('No image was returned. Try regenerating.', 502);
    } catch (err) {
      if (err instanceof ThumbnailImageProviderError) throw err;
      throw new ThumbnailImageProviderError('Could not reach the thumbnail generator. Please retry.', 502);
    }
  }

  // ---------------- Custom HTTP Adapter (self-hosted thumbnail-api/) ----------------
  private async generateWithCustom(req: GenerateImageRequest): Promise<GenerateImageResult> {
    const base = (this.cfg.customImageApiUrl || '').replace(/\/+$/, '');
    const width = req.format === '9:16' ? 576 : 1024;
    const height = req.format === '9:16' ? 1024 : 576;
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (this.cfg.customImageApiKey) {
      headers.Authorization = `Bearer ${this.cfg.customImageApiKey}`;
    }

    try {
      const res = await this.fetchImpl(`${base}/generate`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          prompt: req.prompt,
          style: req.style || 'bold-creator',
          width,
          height,
          referenceImages: req.referenceFrames.map((f) => `data:${f.mimeType};base64,${f.data}`),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { imageBase64?: string; mimeType?: string };
      if (!res.ok) {
        throw new ThumbnailImageProviderError('Could not generate artwork right now. Please retry.', 502);
      }
      const b64 = typeof data.imageBase64 === 'string' ? data.imageBase64 : '';
      const mime = typeof data.mimeType === 'string' && data.mimeType.startsWith('image/') ? data.mimeType : 'image/png';
      if (!b64) {
        throw new ThumbnailImageProviderError('Generator did not return an image.', 502);
      }
      return { imageDataUrl: `data:${mime};base64,${b64}`, mimeType: mime };
    } catch (err) {
      if (err instanceof ThumbnailImageProviderError) throw err;
      throw new ThumbnailImageProviderError('Could not reach the thumbnail generator. Please retry.', 502);
    }
  }
}
