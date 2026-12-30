/**
 * Swappable Server-Side AI Image & Frame Analysis Provider.
 *
 * Provider selection via env var `IMAGE_PROVIDER`:
 *   - `auto`        (default): uses Gemini/OpenAI for frame analysis; for images tries Cloudflare -> custom (THUMBNAIL_API_URL) -> Gemini -> MuAPI -> HF -> OpenAI
 *   - `cloudflare`  : Cloudflare Workers AI (@cf/black-forest-labs/flux-2-klein-4b, dedicated file cloudflareProvider.ts)
 *   - `custom`      : Self-hosted FastAPI service (THUMBNAIL_API_URL, THUMBNAIL_API_KEY)
 *   - `gemini`      : Google Gemini API (GEMINI_API_KEY, GEMINI_IMAGE_MODEL default gemini-2.5-flash-image)
 *   - `muapi`       : MuAPI backend used by Anil-matcha/Open-Generative-AI (MUAPI_API_KEY, MUAPI_IMAGE_MODEL default flux-dev)
 *   - `huggingface` : Hugging Face Inference Router (HF_TOKEN, HF_IMAGE_MODEL default black-forest-labs/FLUX.1-schnell)
 *   - `openai`      : OpenAI Images & Vision (OPENAI_API_KEY, OPENAI_IMAGE_MODEL default gpt-image-1)
 *
 * Security rule: Provider names, API keys, model IDs, and raw upstream errors stay
 * strictly server-side and are never serialized to frontend responses.
 */

import { CloudflareWorkersAIProvider, CloudflareProviderError } from './cloudflareProvider';

export type ProviderId = 'cloudflare' | 'gemini' | 'muapi' | 'huggingface' | 'openai' | 'custom' | 'none';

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
  hfToken?: string;
  hfImageModel?: string;
  muapiApiKey?: string;
  muapiImageModel?: string;
  cloudflareAccountId?: string;
  cloudflareApiToken?: string;
  cloudflareImageModel?: string;
  customImageApiUrl?: string;
  customImageApiKey?: string;
}

export function resolveActiveProvider(cfg: ProviderConfig): ProviderId {
  const pref = (cfg.imageProvider || 'auto').trim().toLowerCase();
  const hasCf = Boolean(cfg.cloudflareAccountId && cfg.cloudflareApiToken);
  if (pref === 'cloudflare' || pref === 'cf') return hasCf ? 'cloudflare' : 'none';
  if (pref === 'custom' || pref === 'selfhosted' || pref === 'local') return cfg.customImageApiUrl ? 'custom' : 'none';
  if (pref === 'gemini') return cfg.geminiApiKey ? 'gemini' : 'none';
  if (pref === 'muapi') return cfg.muapiApiKey ? 'muapi' : 'none';
  if (pref === 'huggingface' || pref === 'hf') return cfg.hfToken ? 'huggingface' : 'none';
  if (pref === 'openai') return cfg.openaiApiKey ? 'openai' : 'none';

  // auto priority: Cloudflare Workers AI first, then self-hosted THUMBNAIL_API_URL, then Gemini -> MuAPI -> HF -> OpenAI
  if (hasCf) return 'cloudflare';
  if (cfg.customImageApiUrl) return 'custom';
  if (cfg.geminiApiKey) return 'gemini';
  if (cfg.muapiApiKey) return 'muapi';
  if (cfg.hfToken) return 'huggingface';
  if (cfg.openaiApiKey) return 'openai';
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
   * Uses Gemini Vision (works on free tier!) or OpenAI Vision whenever a key exists,
   * even when image generation is routed to Hugging Face FLUX.1-schnell!
   */
  async analyzeJson(req: AnalyzeJsonRequest): Promise<Record<string, unknown> | null> {
    if (this.cfg.geminiApiKey) {
      const g = await this.analyzeWithGemini(req);
      if (g) return g;
    }
    if (this.cfg.openaiApiKey) {
      return this.analyzeWithOpenAI(req);
    }
    return null;
  }

  /**
   * Generates a brand-new cinematic thumbnail image guided by 3–5 reference frames.
   * In `auto` mode, if Gemini returns 429 (free-tier quota 0), automatically falls back
   * to Hugging Face (`HF_TOKEN`) when configured!
   */
  async generateImage(req: GenerateImageRequest): Promise<GenerateImageResult> {
    const provider = this.activeId;
    const pref = (this.cfg.imageProvider || 'auto').trim().toLowerCase();
    if (provider === 'none') {
      throw new ThumbnailImageProviderError(
        'Thumbnail generation service is not configured on the server yet. Please contact the admin.',
        503
      );
    }
    if (provider === 'cloudflare') return this.generateWithCloudflare(req);
    if (provider === 'muapi') return this.generateWithMuApi(req);
    if (provider === 'huggingface') return this.generateWithHuggingFace(req);
    if (provider === 'openai') return this.generateWithOpenAI(req);
    if (provider === 'custom') return this.generateWithCustom(req);

    // provider === 'gemini'
    try {
      return await this.generateWithGemini(req);
    } catch (err) {
      if (pref === 'auto' && err instanceof ThumbnailImageProviderError && err.statusCode === 429) {
        if (this.cfg.cloudflareAccountId && this.cfg.cloudflareApiToken) {
          return this.generateWithCloudflare(req);
        }
        if (this.cfg.customImageApiUrl) {
          return this.generateWithCustom(req);
        }
        if (this.cfg.muapiApiKey) {
          return this.generateWithMuApi(req);
        }
        if (this.cfg.hfToken) {
          return this.generateWithHuggingFace(req);
        }
        if (this.cfg.openaiApiKey) {
          return this.generateWithOpenAI(req);
        }
      }
      throw err;
    }
  }

  // ---------------- Cloudflare Workers AI Adapter (dedicated file) ----------------
  private async generateWithCloudflare(req: GenerateImageRequest): Promise<GenerateImageResult> {
    const cf = new CloudflareWorkersAIProvider(
      {
        accountId: this.cfg.cloudflareAccountId,
        apiToken: this.cfg.cloudflareApiToken,
        model: this.cfg.cloudflareImageModel,
      },
      this.fetchImpl
    );
    try {
      return await cf.generateImage({
        prompt: req.prompt,
        format: req.format,
        referenceFrames: req.referenceFrames,
      });
    } catch (err) {
      if (err instanceof CloudflareProviderError) {
        throw new ThumbnailImageProviderError(err.message, err.statusCode);
      }
      throw new ThumbnailImageProviderError('Could not generate artwork right now. Please retry.', 502);
    }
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
      console.error(`[thumbnail-provider] primary-a HTTP ${res.status}`);
      if (res.status === 429) {
        throw new ThumbnailImageProviderError(
          'Image generation quota is currently unavailable (0 free-tier quota or rate limit). Try again later or contact the admin.',
          429
        );
      }
      if (res.status === 401 || res.status === 403) {
        throw new ThumbnailImageProviderError('Server image generation credentials are invalid or restricted.', 502);
      }
      throw new ThumbnailImageProviderError(
        `Could not generate artwork right now (code ${res.status}). Try adjusting your edit or retrying.`,
        502
      );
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

  // ---------------- MuAPI Adapter (backend used by Anil-matcha/Open-Generative-AI, MIT) ----------------
  private async generateWithMuApi(req: GenerateImageRequest): Promise<GenerateImageResult> {
    const modelSlug = encodeURIComponent((this.cfg.muapiImageModel || 'flux-dev').trim());
    const base = 'https://api.muapi.ai/api/v1';
    const isVertical = req.format === '9:16';
    const width = isVertical ? 720 : 1280;
    const height = isVertical ? 1280 : 720;

    let submitRes: Response;
    try {
      submitRes = await this.fetchImpl(`${base}/${modelSlug}`, {
        method: 'POST',
        headers: {
          'x-api-key': this.cfg.muapiApiKey!,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          prompt: req.prompt.slice(0, 1500),
          width,
          height,
        }),
      });
    } catch {
      throw new ThumbnailImageProviderError('Could not reach the thumbnail generator. Please retry.', 502);
    }

    if (!submitRes.ok) {
      console.error(`[thumbnail-provider] primary-b submit HTTP ${submitRes.status}`);
      if (submitRes.status === 429) {
        throw new ThumbnailImageProviderError('Generator quota reached for now. Please retry shortly.', 429);
      }
      if (submitRes.status === 401 || submitRes.status === 403) {
        throw new ThumbnailImageProviderError('Server image generation credentials are invalid.', 502);
      }
      throw new ThumbnailImageProviderError(`Could not start image generation (code ${submitRes.status}). Please retry.`, 502);
    }

    const submitData = (await submitRes.json().catch(() => ({}))) as {
      request_id?: string;
      outputs?: string[];
      output?: string;
    };

    let outputUrl =
      (Array.isArray(submitData.outputs) && typeof submitData.outputs[0] === 'string' && submitData.outputs[0]) ||
      (typeof submitData.output === 'string' ? submitData.output : '');

    // Async submit-then-poll loop (bounded for Vercel serverless timeout safety)
    if (!outputUrl && submitData.request_id) {
      const reqId = encodeURIComponent(submitData.request_id);
      const maxPolls = 18;
      for (let i = 0; i < maxPolls; i++) {
        await new Promise((r) => setTimeout(r, 1500));
        let pollRes: Response;
        try {
          pollRes = await this.fetchImpl(`${base}/predictions/${reqId}/result`, {
            headers: { 'x-api-key': this.cfg.muapiApiKey! },
          });
        } catch {
          continue;
        }
        if (!pollRes.ok) continue;
        const pollData = (await pollRes.json().catch(() => ({}))) as {
          status?: string;
          outputs?: string[];
          output?: string;
        };
        const st = (pollData.status || '').toLowerCase();
        if (st === 'completed' || st === 'succeeded') {
          outputUrl =
            (Array.isArray(pollData.outputs) && typeof pollData.outputs[0] === 'string' && pollData.outputs[0]) ||
            (typeof pollData.output === 'string' ? pollData.output : '');
          break;
        }
        if (st === 'failed' || st === 'cancelled') {
          throw new ThumbnailImageProviderError('Image generation failed on the backend. Try regenerating.', 502);
        }
      }
    }

    if (!outputUrl || !/^https?:\/\//i.test(outputUrl)) {
      throw new ThumbnailImageProviderError('Image generation timed out. Please click Regenerate.', 504);
    }

    // Download generated asset server-side into a safe data URL (avoids CORS issues on canvas export)
    try {
      const imgRes = await this.fetchImpl(outputUrl);
      if (!imgRes.ok) throw new Error('download failed');
      const ct = (imgRes.headers.get('content-type') || 'image/png').split(';')[0].trim();
      const mime = ct.startsWith('image/') ? ct : 'image/png';
      const buf = Buffer.from(await imgRes.arrayBuffer());
      if (buf.length < 256) throw new Error('empty image');
      return { imageDataUrl: `data:${mime};base64,${buf.toString('base64')}`, mimeType: mime };
    } catch {
      throw new ThumbnailImageProviderError('Could not retrieve generated artwork. Please retry.', 502);
    }
  }

  // ---------------- Hugging Face Inference Providers Adapter (SDK auto-routing) ----------------
  private async generateWithHuggingFace(req: GenerateImageRequest): Promise<GenerateImageResult> {
    const primaryModel = (this.cfg.hfImageModel || 'black-forest-labs/FLUX.1-schnell').trim();
    const isVertical = req.format === '9:16';
    const width = isVertical ? 576 : 1024;
    const height = isVertical ? 1024 : 576;

    // Production path: use official @huggingface/inference SDK with provider: "auto"
    // so retired/410 hf-inference models automatically route to live partners.
    if (this.fetchImpl === fetch) {
      const models =
        primaryModel === 'stabilityai/stable-diffusion-xl-base-1.0'
          ? [primaryModel]
          : [primaryModel, 'stabilityai/stable-diffusion-xl-base-1.0'];

      let lastStatus = 0;
      let lastMsg = '';
      try {
        const { InferenceClient } = await import('@huggingface/inference');
        const client = new InferenceClient(this.cfg.hfToken!);

        for (const model of models) {
          try {
            const out = await client.textToImage(
              {
                model,
                provider: 'auto',
                inputs: req.prompt.slice(0, 1400),
                parameters: {
                  width,
                  height,
                  num_inference_steps: model.toLowerCase().includes('schnell') ? 4 : 20,
                },
              },
              { outputType: 'blob' }
            );
            if (out && typeof (out as Blob).arrayBuffer === 'function') {
              const buf = Buffer.from(await (out as Blob).arrayBuffer());
              if (buf.length > 256) {
                const mime = (out as Blob).type && (out as Blob).type.startsWith('image/')
                  ? (out as Blob).type
                  : 'image/png';
                return {
                  imageDataUrl: `data:${mime};base64,${buf.toString('base64')}`,
                  mimeType: mime,
                };
              }
            }
          } catch (innerErr) {
            const msg = innerErr instanceof Error ? innerErr.message : String(innerErr);
            lastMsg = msg;
            const statusMatch = /\b(400|401|402|403|404|410|422|429|500|502|503)\b/.exec(msg);
            lastStatus = statusMatch ? Number(statusMatch[1]) : 0;
            console.error(`[thumbnail-provider] sdk ${model} error (${lastStatus || 'net'}): ${msg.slice(0, 180)}`);
            if (lastStatus === 401 || lastStatus === 403 || lastStatus === 402 || lastStatus === 429) {
              break;
            }
          }
        }
      } catch (loadErr) {
        console.error('[thumbnail-provider] sdk load failed:', loadErr instanceof Error ? loadErr.message : String(loadErr));
      }

      if (lastStatus === 402 || /credit|payment|depleted/i.test(lastMsg)) {
        throw new ThumbnailImageProviderError('Monthly free image generation credits are exhausted.', 402);
      }
      if (lastStatus === 429) {
        throw new ThumbnailImageProviderError('Generator quota reached for now. Please wait a moment and retry.', 429);
      }
      if (lastStatus === 401 || lastStatus === 403) {
        throw new ThumbnailImageProviderError(
          'Image generator token lacks Inference Providers permission. Check server settings.',
          502
        );
      }
      if (lastStatus === 503) {
        throw new ThumbnailImageProviderError('Generator model is warming up. Click Regenerate in 15 seconds.', 503);
      }
      throw new ThumbnailImageProviderError(
        `Could not generate artwork right now${lastStatus ? ` (code ${lastStatus})` : ''}. Try retrying.`,
        502
      );
    }

    // Test-injected fetch path (offline unit tests)
    const url = `https://router.huggingface.co/hf-inference/models/${primaryModel}`;
    const headers = {
      Authorization: `Bearer ${this.cfg.hfToken!}`,
      'Content-Type': 'application/json',
      Accept: '*/*',
    };

    let res: Response;
    try {
      res = await this.fetchImpl(url, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          inputs: req.prompt.slice(0, 1500),
          parameters: { width, height, num_inference_steps: 4 },
        }),
      });
    } catch {
      throw new ThumbnailImageProviderError('Could not reach the thumbnail generator. Please retry.', 502);
    }

    if (!res.ok) {
      throw new ThumbnailImageProviderError(
        `Could not generate artwork right now (code ${res.status}). Try adjusting your edit or retrying.`,
        502
      );
    }

    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (ct.startsWith('image/') || ct === 'application/octet-stream') {
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length < 256) {
        throw new ThumbnailImageProviderError('Generator returned an empty image. Try again.', 502);
      }
      const mime = ct.startsWith('image/') ? ct.split(';')[0].trim() : 'image/png';
      return {
        imageDataUrl: `data:${mime};base64,${buf.toString('base64')}`,
        mimeType: mime,
      };
    }

    throw new ThumbnailImageProviderError('Generator did not return valid image data. Please retry.', 502);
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

  // ---------------- Self-Hosted FastAPI Adapter (THUMBNAIL_API_URL + THUMBNAIL_API_KEY) ----------------
  private async generateWithCustom(req: GenerateImageRequest): Promise<GenerateImageResult> {
    const base = (this.cfg.customImageApiUrl || '').replace(/\/+$/, '');
    const width = req.format === '9:16' ? 720 : 1280;
    const height = req.format === '9:16' ? 1280 : 720;
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (this.cfg.customImageApiKey) {
      headers.Authorization = `Bearer ${this.cfg.customImageApiKey}`;
    }

    const bodyPayload = JSON.stringify({
      prompt: req.prompt,
      style: req.style || 'bold-creator',
      width,
      height,
      referenceImages: req.referenceFrames.slice(0, 4).map((f) => `data:${f.mimeType};base64,${f.data}`),
    });

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 55_000);
    let res: Response;
    try {
      res = await this.fetchImpl(`${base}/generate`, {
        method: 'POST',
        headers,
        body: bodyPayload,
        signal: controller.signal,
      });
    } catch (err) {
      console.error('[selfhosted-api] unreachable:', err instanceof Error ? err.message : String(err));
      throw new ThumbnailImageProviderError('Generator offline', 503);
    } finally {
      clearTimeout(timeout);
    }

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      console.error(`[selfhosted-api] HTTP ${res.status}: ${errText.slice(0, 400)}`);
      if (res.status === 502 || res.status === 503 || res.status === 504) {
        throw new ThumbnailImageProviderError('Generator offline', 503);
      }
      if (res.status === 429) {
        throw new ThumbnailImageProviderError('Generator queue is full right now. Please wait a moment and retry.', 429);
      }
      throw new ThumbnailImageProviderError(`Could not generate artwork right now (code ${res.status}).`, 502);
    }

    const data = (await res.json().catch(() => ({}))) as {
      imageBase64?: string;
      mimeType?: string;
      jobId?: string;
      status?: string;
    };

    // Optional async job polling so slow GPU/CPU generation avoids Vercel function timeout
    if (!data.imageBase64 && data.jobId) {
      const jobId = encodeURIComponent(data.jobId);
      const started = Date.now();
      while (Date.now() - started < 45_000) {
        await new Promise((r) => setTimeout(r, 2000));
        try {
          const poll = await this.fetchImpl(`${base}/jobs/${jobId}`, { headers });
          if (!poll.ok) continue;
          const jd = (await poll.json().catch(() => ({}))) as {
            status?: string;
            imageBase64?: string;
            mimeType?: string;
            error?: string;
          };
          if (jd.status === 'completed' && jd.imageBase64) {
            const mime = typeof jd.mimeType === 'string' && jd.mimeType.startsWith('image/') ? jd.mimeType : 'image/png';
            return { imageDataUrl: `data:${mime};base64,${jd.imageBase64}`, mimeType: mime };
          }
          if (jd.status === 'failed') {
            throw new ThumbnailImageProviderError(jd.error || 'Image generation failed.', 502);
          }
        } catch (err) {
          if (err instanceof ThumbnailImageProviderError) throw err;
        }
      }
      throw new ThumbnailImageProviderError('Generation is still running — please retry in a moment.', 504);
    }

    const b64 = typeof data.imageBase64 === 'string' ? data.imageBase64 : '';
    const mime = typeof data.mimeType === 'string' && data.mimeType.startsWith('image/') ? data.mimeType : 'image/png';
    if (!b64) {
      throw new ThumbnailImageProviderError('Generator did not return an image.', 502);
    }
    return { imageDataUrl: `data:${mime};base64,${b64}`, mimeType: mime };
  }
}
