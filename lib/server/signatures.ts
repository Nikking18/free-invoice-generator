import sharp from 'sharp';
import { sanitizePlainTextNote } from './delivery';
import { ApiError } from './http';
import { SAFE_PNG_DATA_URI_RE } from './schemas';

export const MAX_DRAWN_SIGNATURE_BYTES = 150 * 1024; // 150 KB decoded PNG
export const MAX_DRAWN_SIGNATURE_WIDTH = 1200;
export const MAX_DRAWN_SIGNATURE_HEIGHT = 400;

export interface ValidatedEstimateSignature {
  approverName: string;
  signatureType: 'typed' | 'drawn';
  signatureData: string;
  signerTitle: string | null;
  signerEmail: string | null;
}

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

export async function validateAndSanitizeDrawnSignature(
  dataUri: string
): Promise<string> {
  const trimmed = dataUri.trim();
  if (!SAFE_PNG_DATA_URI_RE.test(trimmed)) {
    throw new ApiError(
      400,
      'validation_error',
      'Drawn signature must be a valid PNG data URI.'
    );
  }

  const commaIdx = trimmed.indexOf(',');
  const b64 = commaIdx >= 0 ? trimmed.slice(commaIdx + 1) : '';
  const decoded = Buffer.from(b64, 'base64');

  if (decoded.byteLength === 0) {
    throw new ApiError(400, 'validation_error', 'Drawn signature image is empty.');
  }
  if (decoded.byteLength > MAX_DRAWN_SIGNATURE_BYTES) {
    throw new ApiError(
      400,
      'validation_error',
      'Drawn signature PNG must be 150 KB or smaller.'
    );
  }
  if (decoded.byteLength < 8 || !decoded.subarray(0, 8).equals(PNG_MAGIC)) {
    throw new ApiError(
      400,
      'validation_error',
      'Drawn signature must be a valid PNG image.'
    );
  }

  try {
    const img = sharp(decoded, {
      limitInputPixels: MAX_DRAWN_SIGNATURE_WIDTH * MAX_DRAWN_SIGNATURE_HEIGHT,
      failOn: 'error',
    });
    const metadata = await img.metadata();
    if (metadata.format !== 'png') {
      throw new ApiError(
        400,
        'validation_error',
        'Drawn signature must be a valid PNG image.'
      );
    }
    const width = metadata.width ?? 0;
    const height = metadata.height ?? 0;
    if (
      width < 1 ||
      height < 1 ||
      width > MAX_DRAWN_SIGNATURE_WIDTH ||
      height > MAX_DRAWN_SIGNATURE_HEIGHT
    ) {
      throw new ApiError(
        400,
        'validation_error',
        `Drawn signature dimensions must be within ${MAX_DRAWN_SIGNATURE_WIDTH}x${MAX_DRAWN_SIGNATURE_HEIGHT}px.`
      );
    }

    // Re-encode clean PNG stripping EXIF/text chunks/polyglot trailing bytes
    const cleanPng = await img.png({ compressionLevel: 9 }).toBuffer();
    if (cleanPng.byteLength > MAX_DRAWN_SIGNATURE_BYTES) {
      throw new ApiError(
        400,
        'validation_error',
        'Drawn signature PNG must be 150 KB or smaller.'
      );
    }
    return `data:image/png;base64,${cleanPng.toString('base64')}`;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw new ApiError(
      400,
      'validation_error',
      'Invalid or corrupted signature PNG image.'
    );
  }
}

export async function validateAndSanitizeEstimateSignature(input: {
  approverName: string;
  signatureType?: 'typed' | 'drawn';
  signatureData?: string;
  signerTitle?: string;
  signerEmail?: string;
}): Promise<ValidatedEstimateSignature> {
  const approverName = sanitizePlainTextNote(input.approverName)
    .replace(/[\r\n]+/g, ' ')
    .trim()
    .slice(0, 120);

  if (!approverName) {
    throw new ApiError(400, 'validation_error', 'Please enter a valid approver name.');
  }

  const signatureType: 'typed' | 'drawn' =
    input.signatureType === 'drawn' ? 'drawn' : 'typed';

  let signatureData: string;
  if (signatureType === 'drawn') {
    if (!input.signatureData) {
      throw new ApiError(
        400,
        'validation_error',
        'Please draw your signature before submitting.'
      );
    }
    signatureData = await validateAndSanitizeDrawnSignature(input.signatureData);
  } else {
    const rawTyped = input.signatureData ?? approverName;
    if (/^data:/i.test(rawTyped.trim())) {
      throw new ApiError(
        400,
        'validation_error',
        'Typed signature must be plain text.'
      );
    }
    const cleaned = sanitizePlainTextNote(rawTyped)
      .replace(/[\r\n]+/g, ' ')
      .trim()
      .slice(0, 120);
    signatureData = cleaned || approverName;
  }

  const cleanTitle = input.signerTitle
    ? sanitizePlainTextNote(input.signerTitle)
        .replace(/[\r\n]+/g, ' ')
        .trim()
        .slice(0, 120) || null
    : null;

  const cleanEmail = input.signerEmail?.trim()
    ? input.signerEmail.trim().slice(0, 320)
    : null;

  return {
    approverName,
    signatureType,
    signatureData,
    signerTitle: cleanTitle,
    signerEmail: cleanEmail,
  };
}
