/**
 * Dedicated Cloudflare Workers AI Image Provider
 * Model: @cf/black-forest-labs/flux-2-klein-4b (fixed 4-step distilled model)
 *
 * Official REST format (developers.cloudflare.com):
 *   POST https://api.cloudflare.com/client/v4/accounts/{ACCOUNT_ID}/ai/run/@cf/black-forest-labs/flux-2-klein-4b
 *   Authorization: Bearer {CLOUDFLARE_API_TOKEN}
 *   Body: multipart/form-data (prompt, width, height, input_image_0..input_image_3)
 *   Response: { result: { image: "<base64>" }, success: true, errors: [] }
 *
 * Limits:
 *   - Up to 4 reference images (`input_image_0` through `input_image_3`), <= 512x512 recommended
 *   - `steps` is fixed at 4 and must NOT be sent
 *
 * Swap this file out anytime to change the image generation provider.
 */

export const CLOUDFLARE_FLUX_MODEL = '@cf/black-forest-labs/flux-2-klein-4b';
export const CLOUDFLARE_MAX_REF_IMAGES = 4;
export const CLOUDFLARE_MAX_REF_DIM = 512;

export interface CloudflareRefImage {
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  data: string; // raw base64 without data: prefix
}

export interface CloudflareGenerateInput {
  prompt: string;
  format: '16:9' | '9:16';
  referenceFrames: CloudflareRefImage[];
}

export interface CloudflareGenerateOutput {
  imageDataUrl: string;
  mimeType: string;
}

export class CloudflareProviderError extends Error {
  readonly statusCode: number;
  constructor(message: string, statusCode = 502) {
    super(message);
    this.statusCode = statusCode;
  }
}

export interface CloudflareProviderConfig {
  accountId?: string;
  apiToken?: string;
  model?: string;
}

function sniffImageMime(buf: Buffer, fallback: string): string {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }
  if (buf.length >= 4 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return 'image/png';
  }
  if (buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
    return 'image/webp';
  }
  return fallback;
}

export class CloudflareWorkersAIProvider {
  private readonly accountId: string;
  private readonly apiToken: string;
  private readonly model: string;
  private readonly fetchImpl: typeof fetch;

  constructor(cfg: CloudflareProviderConfig, fetchImpl: typeof fetch = fetch) {
    this.accountId = (cfg.accountId || '').trim();
    this.apiToken = (cfg.apiToken || '').trim();
    this.model = (cfg.model || CLOUDFLARE_FLUX_MODEL).trim() || CLOUDFLARE_FLUX_MODEL;
    this.fetchImpl = fetchImpl;
  }

  isConfigured(): boolean {
    return Boolean(this.accountId && this.apiToken);
  }

  private buildMultipartForm(input: CloudflareGenerateInput, width: number, height: number): FormData {
    const form = new FormData();
    form.append('prompt', input.prompt.slice(0, 2000));
    form.append('width', String(width));
    form.append('height', String(height));
    // Note: Do NOT append `steps` — FLUX.2 [klein] 4B uses a fixed 4-step distilled schedule.

    const refs = input.referenceFrames.slice(0, CLOUDFLARE_MAX_REF_IMAGES);
    refs.forEach((ref, idx) => {
      const bin = Buffer.from(ref.data, 'base64');
      const ext = ref.mimeType === 'image/png' ? 'png' : ref.mimeType === 'image/webp' ? 'webp' : 'jpg';
      const blob = new Blob([bin], { type: ref.mimeType });
      form.append(`input_image_${idx}`, blob, `ref_${idx}.${ext}`);
    });
    return form;
  }

  async generateImage(input: CloudflareGenerateInput): Promise<CloudflareGenerateOutput> {
    if (!this.isConfigured()) {
      throw new CloudflareProviderError(
        'Image generation service is not configured on the server yet.',
        503
      );
    }

    const endpoint = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(
      this.accountId
    )}/ai/run/${this.model}`;

    const isVertical = input.format === '9:16';
    const primaryW = isVertical ? 720 : 1280;
    const primaryH = isVertical ? 1280 : 720;
    const fallbackW = isVertical ? 576 : 1024;
    const fallbackH = isVertical ? 1024 : 576;

    const sendOnce = async (w: number, h: number): Promise<Response> => {
      const form = this.buildMultipartForm(input, w, h);
      return this.fetchImpl(endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.apiToken}`,
          // Leave Content-Type unset so fetch generates the multipart/form-data boundary automatically.
        },
        body: form,
      });
    };

    let res: Response;
    try {
      res = await sendOnce(primaryW, primaryH);
      // If upstream rejects 1280x720, retry cleanly with exact 16:9 1024x576
      if (res.status === 400) {
        const firstErr = await res.text().catch(() => '');
        console.error(`[cloudflare-ai] HTTP 400 on ${primaryW}x${primaryH}: ${firstErr.slice(0, 500)}`);
        res = await sendOnce(fallbackW, fallbackH);
      }
    } catch (err) {
      console.error('[cloudflare-ai] Network error:', err instanceof Error ? err.message : String(err));
      throw new CloudflareProviderError('Could not reach the thumbnail generator. Please try again.', 502);
    }

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      // Log full safe error on the server for debugging (never logs API token or account ID).
      console.error(`[cloudflare-ai] HTTP ${res.status}: ${errText.slice(0, 800)}`);
      if (res.status === 429) {
        throw new CloudflareProviderError('Generator quota reached for now. Please try again later.', 429);
      }
      if (res.status === 401 || res.status === 403) {
        throw new CloudflareProviderError('Server image generation credentials are invalid or missing permissions.', 502);
      }
      throw new CloudflareProviderError(`Could not generate artwork right now (code ${res.status}). Please retry.`, 502);
    }

    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (ct.startsWith('image/') || ct === 'application/octet-stream') {
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length < 256) {
        console.error('[cloudflare-ai] Received empty binary image buffer.');
        throw new CloudflareProviderError('Generator returned an empty image. Please retry.', 502);
      }
      const mime = sniffImageMime(buf, ct.startsWith('image/') ? ct.split(';')[0].trim() : 'image/png');
      return {
        imageDataUrl: `data:${mime};base64,${buf.toString('base64')}`,
        mimeType: mime,
      };
    }

    const rawBody = await res.text().catch(() => '');
    let parsed: {
      success?: boolean;
      result?: { image?: string } | string;
      errors?: unknown[];
    } | null = null;
    try {
      parsed = JSON.parse(rawBody);
    } catch {
      console.error(`[cloudflare-ai] Non-JSON response (${ct}): ${rawBody.slice(0, 400)}`);
      throw new CloudflareProviderError('Generator returned an unexpected response. Please retry.', 502);
    }

    if (parsed?.success === false) {
      console.error(`[cloudflare-ai] API returned success=false: ${JSON.stringify(parsed.errors || []).slice(0, 600)}`);
      throw new CloudflareProviderError('Image generation failed on the server. Please retry.', 502);
    }

    const b64 =
      typeof parsed?.result === 'string'
        ? parsed.result
        : typeof parsed?.result?.image === 'string'
          ? parsed.result.image
          : '';

    if (!b64) {
      console.error(`[cloudflare-ai] Missing result.image in response: ${rawBody.slice(0, 400)}`);
      throw new CloudflareProviderError('Generator did not return an image. Please retry.', 502);
    }

    const cleanB64 = b64.replace(/^data:image\/[a-zA-Z+]+;base64,/, '').trim();
    const buf = Buffer.from(cleanB64, 'base64');
    if (buf.length < 256) {
      console.error('[cloudflare-ai] Decoded base64 image was unexpectedly small.');
      throw new CloudflareProviderError('Generator returned an invalid image. Please retry.', 502);
    }
    const mime = sniffImageMime(buf, 'image/jpeg');
    return {
      imageDataUrl: `data:${mime};base64,${buf.toString('base64')}`,
      mimeType: mime,
    };
  }
}
