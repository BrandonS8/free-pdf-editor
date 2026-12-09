export type CompressLevel = 'light' | 'recommended' | 'strong';

export interface LevelSettings {
  /** Images displayed above this resolution are downsampled to it. */
  targetDpi: number;
  /** JPEG quality, 0..1. */
  jpegQuality: number;
  /** Re-deflate streams that are already Flate (level 9). */
  recompressFlate: boolean;
  /** Drop /Info (except Producer) and XMP metadata. */
  stripMetadata: boolean;
  /** Also re-encode images that need no downsampling (some quality loss for more saving). */
  reencodeJpegs: boolean;
}

export const LEVELS: Record<CompressLevel, LevelSettings> = {
  light: { targetDpi: 200, jpegQuality: 0.85, recompressFlate: false, stripMetadata: false, reencodeJpegs: false },
  recommended: { targetDpi: 150, jpegQuality: 0.75, recompressFlate: true, stripMetadata: false, reencodeJpegs: true },
  strong: { targetDpi: 96, jpegQuality: 0.6, recompressFlate: true, stripMetadata: true, reencodeJpegs: true },
};

/** Raw 8-bit pixels, tightly packed: `channels` is 1 (gray) or 3 (RGB). */
export interface RawPixels {
  width: number;
  height: number;
  channels: 1 | 3;
  data: Uint8Array;
}

export type ImageSource = { kind: 'jpeg'; bytes: Uint8Array } | ({ kind: 'raw' } & RawPixels);

export interface EncodedJpeg {
  bytes: Uint8Array;
  width: number;
  height: number;
  /** Colour components in the JPEG that was produced. */
  channels: 1 | 3;
}

/**
 * Turns an image into a (possibly smaller) JPEG of `outWidth` x `outHeight`. The browser
 * implementation uses canvas; tests inject a fake. Return null when the image cannot be handled.
 */
export interface ImageCodec {
  encode(src: ImageSource, outWidth: number, outHeight: number, quality: number): Promise<EncodedJpeg | null>;
}

export interface CompressOptions {
  level: CompressLevel;
  /** Needed to touch images; without it only structural savings are made. */
  codec?: ImageCodec;
  onProgress?: (fraction: number, label: string) => void;
  signal?: AbortSignal;
}

export interface CompressStats {
  imagesRecompressed: number;
  imagesDownsampled: number;
  streamsDeflated: number;
  streamsDeduped: number;
  objectsRemoved: number;
  metadataRemoved: boolean;
}

export interface CompressResult {
  bytes: Uint8Array;
  originalSize: number;
  newSize: number;
  /** True when nothing smaller could be produced and the input was returned as is. */
  unchanged: boolean;
  stats: CompressStats;
  warnings: string[];
}
