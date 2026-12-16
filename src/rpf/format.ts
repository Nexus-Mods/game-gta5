/** RPF7 archive layout shared by the reader and writer. */

export const RPF7_MAGIC = 0x52504637;
export const BLOCK_SIZE = 512;
export const ENTRY_SIZE = 16;
export const DIRECTORY_MARKER = 0x7fffff00;
export const RSC7_MAGIC = 0x37435352;
/** A resource's stored size field holds this when the real size lives in its RSC7 header. */
export const RESOURCE_SIZE_IN_HEADER = 0xffffff;

/** The size a resource header holds in bytes 2, 5, 7 and 14. */
export const resourceSizeFromHeader = (header: Uint8Array) =>
  (header[7] | (header[14] << 8) | (header[5] << 16) | (header[2] << 24)) >>> 0;

/** A copy of a resource's 16-byte header with `size` in bytes 2, 5, 7 and 14. */
export function resourceHeaderWithSize(header: Uint8Array, size: number): Uint8Array {
  const sized = header.slice(0, 16);
  sized[2] = size >>> 24;
  sized[5] = size >>> 16;
  sized[14] = size >>> 8;
  sized[7] = size;
  return sized;
}

export const RpfEncryption = {
  None: 0,
  Open: 0x4e45504f,
  Aes: 0x0ffffff9,
  Ng: 0x0fefffff,
} as const;
export type RpfEncryption = (typeof RpfEncryption)[keyof typeof RpfEncryption];

export interface IRpfDirectory {
  readonly kind: "directory";
  readonly name: string;
  readonly children: readonly RpfEntry[];
}

export interface IRpfBinaryFile {
  readonly kind: "binary";
  readonly name: string;
  /** offset of the data from the archive start, in 512-byte blocks */
  readonly blockOffset: number;
  /** compressed (raw deflate) size; 0 means stored uncompressed */
  readonly storedSize: number;
  readonly uncompressedSize: number;
  readonly encrypted: boolean;
}

export interface IRpfResourceFile {
  readonly kind: "resource";
  readonly name: string;
  readonly blockOffset: number;
  /** bytes on disk, RSC7 header included */
  readonly storedSize: number;
  readonly systemFlags: number;
  readonly graphicsFlags: number;
  readonly encrypted: boolean;
}

export type RpfFileEntry = IRpfBinaryFile | IRpfResourceFile;
export type RpfEntry = IRpfDirectory | RpfFileEntry;

/** Bytes an entry's data takes on disk. */
export function storedLength(entry: RpfFileEntry): number {
  return entry.kind === "binary" && entry.storedSize === 0 ? entry.uncompressedSize : entry.storedSize;
}

/** Bytes a header with this many entries and names takes, rounded up to whole blocks. */
export function headerLength(entryCount: number, namesLength: number): number {
  return Math.ceil((16 + entryCount * ENTRY_SIZE + namesLength) / BLOCK_SIZE) * BLOCK_SIZE;
}
