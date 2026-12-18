import { randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { mkdir, open, unlink } from 'node:fs/promises';
import { extname, isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ChatError, badInput } from './chatErrors.js';

export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const storageRoot = () => {
  const custom = process.env.CHATIO_UPLOAD_DIR;
  if (custom && !isAbsolute(custom)) throw new Error('CHATIO_UPLOAD_DIR must be absolute');
  return custom || fileURLToPath(new URL('../../uploads/', import.meta.url));
};
export const isStorageKey = (key) => typeof key === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(key);

export const storagePath = (key) => {
  if (!isStorageKey(key)) throw new Error('Invalid storage key');
  return join(storageRoot(), key);
};

const unsupported = () => new ChatError(415, 'UNSUPPORTED_FILE_TYPE', 'File type or contents are not allowed');

// Conservative allowlist and signature checks. Not a malware scanner or a full format parser.
export const validateAttachment = (name, bytes) => {
  if (typeof name !== 'string' || !name.trim() || [...name].length > 255 ||
      /[\\/\x00-\x1f\x7f]/.test(name) || name === '.' || name === '..') {
    throw badInput('Invalid file name');
  }
  if (!Buffer.isBuffer(bytes) || !bytes.length) throw badInput('Empty file');
  if (bytes.length > MAX_FILE_BYTES) throw new ChatError(413, 'FILE_TOO_LARGE', 'File exceeds 10 MiB');
  const ext = extname(name).toLowerCase();
  let mimeType;
  if (ext === '.png' && bytes.length >= 45 && bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) &&
      bytes.subarray(12, 16).toString('ascii') === 'IHDR' &&
      bytes.subarray(-12).equals(Buffer.from('0000000049454e44ae426082', 'hex'))) {
    mimeType = 'image/png';
  } else if (['.jpg', '.jpeg'].includes(ext) && bytes.length >= 4 &&
      bytes.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex')) && bytes.subarray(-2).equals(Buffer.from('ffd9', 'hex'))) {
    mimeType = 'image/jpeg';
  } else if (ext === '.pdf' && /^%PDF-[12]\.\d/.test(bytes.subarray(0, 12).toString('ascii')) &&
      /%%EOF\s*$/.test(bytes.subarray(-1024).toString('latin1'))) {
    mimeType = 'application/pdf';
  } else if (ext === '.txt') {
    let text;
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
    catch { throw unsupported(); }
    if (/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(text)) throw unsupported();
    mimeType = 'text/plain';
  } else {
    throw unsupported();
  }
  return { originalName: name, mimeType, sizeBytes: bytes.length };
};

export const storeAttachment = async (bytes) => {
  await mkdir(storageRoot(), { recursive: true, mode: 0o700 });
  const key = randomUUID();
  const path = storagePath(key);
  const handle = await open(path, 'wx', 0o600);
  try {
    await handle.writeFile(bytes);
    await handle.sync();
    await handle.close();
    return key;
  } catch (error) {
    await handle.close().catch(() => {});
    await unlink(path).catch(() => {});
    throw error;
  }
};

export const readAttachment = async (key, expectedSize) => {
  if (!Number.isSafeInteger(expectedSize) || expectedSize < 1 || expectedSize > MAX_FILE_BYTES) throw new Error('Invalid stored file size');
  const handle = await open(storagePath(key), constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size !== expectedSize) throw new Error('Stored file unavailable');
    const bytes = await handle.readFile();
    if (bytes.length !== expectedSize) throw new Error('Stored file unavailable');
    return bytes;
  } finally {
    await handle.close();
  }
};

export const unlinkAttachment = async (key) => unlink(storagePath(key));

export const publicAttachment = (row) => ({
  id: row.id,
  originalName: row.original_name,
  mimeType: row.mime_type,
  sizeBytes: Number(row.size_bytes),
  downloadUrl: `/api/files/${row.id}/download`,
});
