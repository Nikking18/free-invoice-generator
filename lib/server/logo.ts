import { randomUUID } from 'node:crypto';
import sharp, { type Metadata } from 'sharp';
import { ApiError } from './http';
import { getObjectStorage } from './storage';

export const MAX_LOGO_BYTES = 2 * 1024 * 1024; // 2 MB raw input cap
const MAX_INPUT_PIXELS = 25_000_000; // Blocks decompression bombs (e.g. 5000x5000 max)
const ALLOWED_FORMATS = new Set(['png', 'jpeg', 'webp']);

/**
 * Decodes, validates format (rejects SVG/GIF/polyglots), auto-orients, strips all EXIF/XMP,
 * bounds to 600x240, and re-encodes as PNG (guaranteed embeddable by @react-pdf/renderer).
 */
export async function sanitizeLogoBuffer(raw: Buffer): Promise<Buffer> {
  if (raw.byteLength === 0) {
    throw new ApiError(400, 'validation_error', 'Logo file is empty.');
  }
  if (raw.byteLength > MAX_LOGO_BYTES) {
    throw new ApiError(413, 'payload_too_large', 'Logo file must be under 2 MB.');
  }

  let metadata: Metadata;
  try {
    metadata = await sharp(raw, {
      limitInputPixels: MAX_INPUT_PIXELS,
      failOn: 'error',
    }).metadata();
  } catch {
    throw new ApiError(
      400,
      'validation_error',
      'Unsupported or corrupted image file. Use PNG, JPEG, or WebP.'
    );
  }

  if (!metadata.format || !ALLOWED_FORMATS.has(metadata.format)) {
    throw new ApiError(
      400,
      'validation_error',
      'Only PNG, JPEG, and WebP logos are allowed.'
    );
  }

  try {
    return await sharp(raw, {
      limitInputPixels: MAX_INPUT_PIXELS,
      failOn: 'error',
    })
      .rotate()
      .resize({ width: 600, height: 240, fit: 'inside', withoutEnlargement: true })
      .png({ compressionLevel: 9, palette: false })
      .toBuffer();
  } catch {
    throw new ApiError(
      400,
      'validation_error',
      'Could not process the logo image. Please upload a valid PNG, JPEG, or WebP file.'
    );
  }
}

export function decodeLogoDataUrl(dataUrl: string): Buffer {
  const match = /^data:image\/(png|jpe?g|webp);base64,([A-Za-z0-9+/=\s]+)$/i.exec(
    dataUrl.trim()
  );
  if (!match) {
    throw new ApiError(
      400,
      'validation_error',
      'Logo must be a valid PNG, JPEG, or WebP image.'
    );
  }
  const buf = Buffer.from(match[2], 'base64');
  if (buf.byteLength === 0) {
    throw new ApiError(400, 'validation_error', 'Logo file is empty.');
  }
  if (buf.byteLength > MAX_LOGO_BYTES) {
    throw new ApiError(413, 'payload_too_large', 'Logo file must be under 2 MB.');
  }
  return buf;
}

export function makeLogoStorageKey(organizationId: string): string {
  const safeOrg = organizationId.replace(/[^a-zA-Z0-9_-]/g, '');
  if (!safeOrg) {
    throw new Error('Invalid organizationId for logo key');
  }
  return `logos/${safeOrg}/${randomUUID()}.png`;
}

/** Loads an org's sanitized cloud logo as a PNG data URI for @react-pdf/renderer. */
export async function loadOrgLogoDataUri(
  logoStorageKey: string | null | undefined
): Promise<string> {
  if (!logoStorageKey) return '';
  try {
    const obj = await getObjectStorage().get(logoStorageKey);
    if (!obj) return '';
    return `data:image/png;base64,${obj.body.toString('base64')}`;
  } catch (err) {
    console.error('[logo] failed loading cloud logo for PDF render:', err);
    return '';
  }
}
