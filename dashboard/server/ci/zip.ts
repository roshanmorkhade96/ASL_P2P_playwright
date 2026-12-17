// Minimal ZIP reader for GitHub Actions artifacts (which are plain ZIP archives). In memory only: nothing is written to
// disk, so entry names can never escape a folder. Reads the central directory, then inflates only the entries the
// caller selects, with limits on entry count, entry size and total size (a crafted archive cannot exhaust memory).
import zlib from 'node:zlib';

export interface ZipLimits {
  maxEntries: number;
  maxEntryBytes: number;
  maxTotalBytes: number;
}

export const DEFAULT_LIMITS: ZipLimits = {
  maxEntries: 20_000,
  maxEntryBytes: 8 * 1024 * 1024,
  maxTotalBytes: 200 * 1024 * 1024,
};

const EOCD = 0x06054b50;
const CEN = 0x02014b50;
const LOC = 0x04034b50;

/** Entries whose name matches `select`, as name -> content. Throws on a malformed or over-limit archive. */
export function readZip(
  buf: Buffer,
  select: (name: string) => boolean,
  limits: ZipLimits = DEFAULT_LIMITS,
): Map<string, Buffer> {
  // End of central directory: within the last 64 KiB + 22 bytes.
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65_557); i--)
    if (buf.readUInt32LE(i) === EOCD) {
      eocd = i;
      break;
    }
  if (eocd < 0) throw new Error('not a ZIP archive (no end of central directory)');
  const count = buf.readUInt16LE(eocd + 10);
  const cdOffset = buf.readUInt32LE(eocd + 16);
  if (count === 0xffff || cdOffset === 0xffffffff) throw new Error('ZIP64 archives are not supported');
  if (count > limits.maxEntries) throw new Error(`archive has ${count} entries (limit ${limits.maxEntries})`);

  const out = new Map<string, Buffer>();
  let total = 0;
  let p = cdOffset;
  for (let n = 0; n < count; n++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== CEN) throw new Error('corrupt central directory');
    const flags = buf.readUInt16LE(p + 8);
    const method = buf.readUInt16LE(p + 10);
    const compSize = buf.readUInt32LE(p + 20);
    const size = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const localOffset = buf.readUInt32LE(p + 42);
    const name = buf.toString(flags & 0x800 ? 'utf8' : 'latin1', p + 46, p + 46 + nameLen).replace(/\\/g, '/');
    p += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith('/') || !select(name)) continue;
    if (flags & 0x1) throw new Error(`encrypted entry ${name}`);
    if (size > limits.maxEntryBytes) throw new Error(`entry ${name} is ${size} bytes (limit ${limits.maxEntryBytes})`);
    total += size;
    if (total > limits.maxTotalBytes) throw new Error(`selected entries exceed ${limits.maxTotalBytes} bytes`);
    if (localOffset + 30 > buf.length || buf.readUInt32LE(localOffset) !== LOC)
      throw new Error(`corrupt entry ${name}`);
    const start = localOffset + 30 + buf.readUInt16LE(localOffset + 26) + buf.readUInt16LE(localOffset + 28);
    const data = buf.subarray(start, start + compSize);
    if (data.length !== compSize) throw new Error(`truncated entry ${name}`);
    let content: Buffer;
    if (method === 0) content = Buffer.from(data);
    else if (method === 8) content = zlib.inflateRawSync(data, { maxOutputLength: limits.maxEntryBytes });
    else throw new Error(`entry ${name} uses unsupported compression method ${method}`);
    if (content.length !== size) throw new Error(`entry ${name} did not inflate to its declared size`);
    out.set(name, content);
  }
  return out;
}
