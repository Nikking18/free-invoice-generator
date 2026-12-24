import { createHash, randomUUID } from 'node:crypto';
import sharp, { type Metadata } from 'sharp';
import { ApiError } from './http';

export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024; // 5 MB
export const MAX_ATTACHMENTS_PER_INVOICE = 5;
export const MAX_ATTACHMENT_CONTENT_LENGTH = 6_000_000;

export type AllowedAttachmentMime =
  | 'application/pdf'
  | 'image/png'
  | 'image/jpeg'
  | 'image/webp';

export interface SniffedAttachment {
  contentType: AllowedAttachmentMime;
  ext: 'pdf' | 'png' | 'jpg' | 'webp';
  sha256: string;
  sizeBytes: number;
}

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const PDF_MAGIC = Buffer.from('%PDF-', 'ascii');

function startsWithUnsafeMarkupOrBinary(buf: Buffer): boolean {
  const headText = buf
    .subarray(0, 512)
    .toString('utf8')
    .replace(/^\uFEFF/, '')
    .trimStart()
    .toLowerCase();

  if (
    headText.startsWith('<!doctype') ||
    headText.startsWith('<html') ||
    headText.startsWith('<script') ||
    headText.startsWith('<svg') ||
    headText.startsWith('<?xml') ||
    headText.includes('<script') ||
    headText.includes('<svg') ||
    headText.includes('<html')
  ) {
    return true;
  }

  // Reject ZIP / Office containers (PK\x03\x04), PE/MZ executables, ELF binaries, Mach-O, shebang scripts
  if (buf.byteLength >= 2) {
    if (buf[0] === 0x50 && buf[1] === 0x4b) return true; // PK (ZIP/DOCX/XLSX)
    if (buf[0] === 0x4d && buf[1] === 0x5a) return true; // MZ (EXE/DLL)
    if (buf[0] === 0x23 && buf[1] === 0x21) return true; // #! script
  }
  if (buf.byteLength >= 4) {
    if (buf[0] === 0x7f && buf[1] === 0x45 && buf[2] === 0x4c && buf[3] === 0x46) {
      return true; // ELF
    }
  }

  return false;
}

function sniffMagicBytes(
  buf: Buffer
): { contentType: AllowedAttachmentMime; ext: 'pdf' | 'png' | 'jpg' | 'webp'; sharpFormat?: 'png' | 'jpeg' | 'webp' } | null {
  if (buf.byteLength >= 5 && buf.subarray(0, 5).equals(PDF_MAGIC)) {
    return { contentType: 'application/pdf', ext: 'pdf' };
  }
  if (buf.byteLength >= 8 && buf.subarray(0, 8).equals(PNG_MAGIC)) {
    return { contentType: 'image/png', ext: 'png', sharpFormat: 'png' };
  }
  if (buf.byteLength >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { contentType: 'image/jpeg', ext: 'jpg', sharpFormat: 'jpeg' };
  }
  if (
    buf.byteLength >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { contentType: 'image/webp', ext: 'webp', sharpFormat: 'webp' };
  }
  return null;
}

/**
 * Validates attachment size, magic bytes, and image integrity (blocking HTML/SVG/executables/polyglots).
 */
export async function validateAttachmentBuffer(buf: Buffer): Promise<SniffedAttachment> {
  if (buf.byteLength === 0) {
    throw new ApiError(400, 'validation_error', 'Uploaded attachment file is empty.');
  }
  if (buf.byteLength > MAX_ATTACHMENT_BYTES) {
    throw new ApiError(
      413,
      'payload_too_large',
      'Attachment file must be 5 MB or smaller.'
    );
  }

  if (startsWithUnsafeMarkupOrBinary(buf)) {
    throw new ApiError(
      400,
      'validation_error',
      'Unsupported or unsafe file type. Only PDF, PNG, JPEG, and WebP files are allowed.'
    );
  }

  const sniffed = sniffMagicBytes(buf);
  if (!sniffed) {
    throw new ApiError(
      400,
      'validation_error',
      'Unsupported file format. Only PDF, PNG, JPEG, and WebP files are allowed.'
    );
  }

  if (sniffed.sharpFormat) {
    let metadata: Metadata;
    try {
      metadata = await sharp(buf, {
        limitInputPixels: 25_000_000,
        failOn: 'error',
      }).metadata();
    } catch {
      throw new ApiError(
        400,
        'validation_error',
        'Corrupted or invalid image file. Only valid PNG, JPEG, and WebP images are allowed.'
      );
    }

    if (metadata.format !== sniffed.sharpFormat) {
      throw new ApiError(
        400,
        'validation_error',
        'Image content does not match a valid PNG, JPEG, or WebP format.'
      );
    }
  }

  const sha256 = createHash('sha256').update(buf).digest('hex');
  return {
    contentType: sniffed.contentType,
    ext: sniffed.ext,
    sha256,
    sizeBytes: buf.byteLength,
  };
}

/**
 * Strips path separators, quotes, semicolons, newlines, and ASCII control characters
 * so filenames are safe inside `Content-Disposition: attachment; filename="..."`.
 */
export function sanitizeAttachmentFileName(
  rawName: string | undefined | null,
  fallbackExt: 'pdf' | 'png' | 'jpg' | 'webp' = 'pdf'
): string {
  const base = (rawName || '')
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .replace(/[\r\n";/\\]/g, '_')
    .trim()
    .replace(/^\.+/, '');

  const cleaned = base.slice(0, 180).trim();
  if (!cleaned) {
    return `attachment.${fallbackExt}`;
  }
  return cleaned;
}

export function makeAttachmentStorageKey(
  organizationId: string,
  invoiceId: string,
  ext: 'pdf' | 'png' | 'jpg' | 'webp'
): string {
  const safeOrg = organizationId.replace(/[^a-zA-Z0-9_-]/g, '');
  const safeInv = invoiceId.replace(/[^a-zA-Z0-9_-]/g, '');
  if (!safeOrg || !safeInv) {
    throw new Error('Invalid organizationId or invoiceId for attachment key');
  }
  return `attachments/${safeOrg}/${safeInv}/${randomUUID()}.${ext}`;
}

export function buildAttachmentDownloadHeaders(
  fileName: string,
  contentType: string
): Record<string, string> {
  const safeName = sanitizeAttachmentFileName(fileName);
  const asciiName =
    safeName
      .replace(/[^\x20-\x7E]/g, '_')
      .replace(/["\\;/\r\n]/g, '_')
      .replace(/^\.+/, '')
      .trim() || 'attachment';

  const wellFormedName =
    typeof safeName.toWellFormed === 'function'
      ? safeName.toWellFormed()
      : safeName.replace(/[\uD800-\uDFFF]/g, '_');

  const encodedName = encodeURIComponent(wellFormedName).replace(
    /['()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`
  );

  const safeMime =
    contentType === 'application/pdf' ||
    contentType === 'image/png' ||
    contentType === 'image/jpeg' ||
    contentType === 'image/webp'
      ? contentType
      : 'application/octet-stream';

  return {
    'Content-Type': safeMime,
    'Content-Disposition': `attachment; filename="${asciiName}"; filename*=UTF-8''${encodedName}`,
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; sandbox",
    'Cache-Control': 'no-store',
    'X-Robots-Tag': 'noindex, nofollow',
  };
}
