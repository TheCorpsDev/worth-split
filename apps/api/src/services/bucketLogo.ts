import { AvatarError, parseRasterDataUrl, type AvatarMime } from './avatar.js';

/** Logos are shown at most ~56 px wide: the client sends 128 px and the cap stays small. */
export const BUCKET_LOGO_MAX_BYTES = 64 * 1024;
// A 64 KB image is about 88 000 base64 characters; the margin covers the data URL prefix.
export const BUCKET_LOGO_MAX_DATA_URL_LENGTH = 90_000;

const logoVersion = (alias: string) =>
  `CASE WHEN ${alias}logo_updated_at IS NULL THEN NULL
    ELSE (extract(epoch FROM ${alias}logo_updated_at)*1000)::bigint::text END AS "logoVersion"`;

/**
 * Version of the logo, used as a cache-busting query parameter. It is null when
 * the bucket has no logo, so the client knows there is nothing to request.
 * Two constants, not a function, so SQL text only ever receives code constants.
 */
export const bucketLogoVersionColumn = logoVersion('');
/** The same column for queries that alias the buckets table as `b`. */
export const bucketLogoVersionColumnB = logoVersion('b.');

export const LOGO_BACKGROUNDS = ['auto', 'white', 'black', 'color'] as const;

export class BucketLogoError extends Error {
  constructor(readonly code: 'BUCKET_LOGO_INVALID' | 'BUCKET_LOGO_TOO_LARGE') {
    super(code);
  }
}

export function parseBucketLogo(value: string): { mime: AvatarMime; bytes: Buffer } {
  try {
    return parseRasterDataUrl(value, BUCKET_LOGO_MAX_BYTES);
  } catch (error) {
    if (error instanceof AvatarError) {
      throw new BucketLogoError(error.code === 'AVATAR_TOO_LARGE' ? 'BUCKET_LOGO_TOO_LARGE' : 'BUCKET_LOGO_INVALID');
    }
    throw error;
  }
}
