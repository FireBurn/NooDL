import { randomUUID } from 'node:crypto';
import type { ClassifierVerdict } from '@noodl/shared';
import sharp, { type OutputInfo } from 'sharp';
import { errors } from '../../lib/errors.js';
import type { ImageClassifier } from '../../services/classifier.js';

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const MAX_INPUT_PIXELS = 40_000_000;
const MAX_EDGE = 2048;
const ACCEPTED_FORMATS = new Set(['jpeg', 'png', 'webp']);

export interface ProcessedImage {
  body: Buffer;
  mimeType: 'image/jpeg';
  width: number;
  height: number;
  verdict: ClassifierVerdict;
}

/**
 * Decode and re-encode every upload. Re-encoding drops all metadata (EXIF,
 * GPS, XMP, ICC beyond sRGB conversion) and rejects anything that is not a
 * well-formed JPEG, PNG or WebP, whatever its claimed type.
 */
export async function processImage(
  input: Buffer,
  classifier: ImageClassifier,
): Promise<ProcessedImage> {
  if (input.length === 0) throw errors.validation({ file: 'The image is empty' });
  if (input.length > MAX_UPLOAD_BYTES) throw errors.tooLarge('Images must be 10 MB or smaller.');
  let format: string | undefined;
  try {
    format = (await sharp(input, { limitInputPixels: MAX_INPUT_PIXELS }).metadata()).format;
  } catch {
    throw errors.unsupported('That file is not an image NooDL can read. Use a JPEG, PNG or WebP.');
  }
  if (!format || !ACCEPTED_FORMATS.has(format)) {
    throw errors.unsupported('That file is not an image NooDL can read. Use a JPEG, PNG or WebP.');
  }
  let result: { data: Buffer; info: OutputInfo };
  try {
    result = await sharp(input, { limitInputPixels: MAX_INPUT_PIXELS, failOn: 'error' })
      .rotate()
      .resize({ width: MAX_EDGE, height: MAX_EDGE, fit: 'inside', withoutEnlargement: true })
      .toColourspace('srgb')
      .jpeg({ quality: 82, mozjpeg: true })
      .toBuffer({ resolveWithObject: true });
  } catch {
    throw errors.unsupported('That image appears to be damaged. Try another one.');
  }
  let verdict: ClassifierVerdict;
  try {
    verdict = await classifier.classify(result.data, 'image/jpeg');
  } catch {
    // A failed check is treated exactly like no check: conservatively.
    verdict = 'unknown';
  }
  return {
    body: result.data,
    mimeType: 'image/jpeg',
    width: result.info.width,
    height: result.info.height,
    verdict,
  };
}

export function newStorageKey(ownerId: string): string {
  return `${ownerId}/${randomUUID()}`;
}
