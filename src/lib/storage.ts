import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { get, run } from './db';
import { sha256 } from './util';

/**
 * All files (case documents, audio, PDFs, signatures, photos) are stored on the
 * application server under STORAGE_DIR, encrypted with AES-256-GCM.
 * The database keeps only metadata and the IV / auth tag.
 */
function storageDir() {
  const d = path.resolve(process.cwd(), process.env.STORAGE_DIR || './storage');
  fs.mkdirSync(d, { recursive: true });
  return d;
}
function key(): Buffer {
  const hex = process.env.FILE_ENCRYPTION_KEY || '6d65646963616c65786465766b65793132333435363738393031323334353637';
  const k = Buffer.from(hex, 'hex');
  if (k.length !== 32) throw new Error('FILE_ENCRYPTION_KEY must be 64 hex characters');
  return k;
}

export type FileRow = {
  id: string; original_name: string; mime: string; size: number; stored_path: string;
  sha256: string; iv: string; auth_tag: string; uploaded_by: number | null; scan_status: string; created_at: string;
};

const BLOCKED_EXT = ['.exe', '.bat', '.cmd', '.js', '.vbs', '.scr', '.ps1', '.msi', '.dll', '.jar', '.sh'];
const EICAR = 'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*';

/** Basic malware screening. Plug a ClamAV daemon in here for production (see README). */
export function scanBuffer(name: string, buf: Buffer): 'clean' | 'infected' {
  const ext = path.extname(name).toLowerCase();
  if (BLOCKED_EXT.includes(ext)) return 'infected';
  if (buf.includes(Buffer.from(EICAR))) return 'infected';
  if (buf.length > 2 && buf[0] === 0x4d && buf[1] === 0x5a) return 'infected'; // Windows executable header
  return 'clean';
}

export function saveFile(buf: Buffer, originalName: string, mime: string, uploadedBy?: number | null): FileRow {
  const scan = scanBuffer(originalName, buf);
  if (scan === 'infected') throw new Error(`File "${originalName}" was blocked by the virus scan.`);
  const id = crypto.randomUUID();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const enc = Buffer.concat([cipher.update(buf), cipher.final()]);
  const tag = cipher.getAuthTag();
  const sub = id.slice(0, 2);
  const dir = path.join(storageDir(), sub);
  fs.mkdirSync(dir, { recursive: true });
  const rel = path.join(sub, id + '.bin');
  fs.writeFileSync(path.join(storageDir(), rel), enc);
  run(`INSERT INTO files (id, original_name, mime, size, stored_path, sha256, iv, auth_tag, uploaded_by, scan_status)
       VALUES (?,?,?,?,?,?,?,?,?,?)`,
    [id, originalName, mime || 'application/octet-stream', buf.length, rel, sha256(buf), iv.toString('hex'), tag.toString('hex'), uploadedBy ?? null, scan]);
  return get<FileRow>('SELECT * FROM files WHERE id = ?', [id])!;
}

export async function saveUpload(f: File, uploadedBy?: number | null): Promise<FileRow> {
  const buf = Buffer.from(await f.arrayBuffer());
  return saveFile(buf, f.name || 'upload', f.type, uploadedBy);
}

export function fileRow(id: string): FileRow | undefined {
  return get<FileRow>('SELECT * FROM files WHERE id = ?', [id]);
}

export function readFile(id: string): { row: FileRow; data: Buffer } | null {
  const row = fileRow(id);
  if (!row) return null;
  const p = path.join(storageDir(), row.stored_path);
  if (!fs.existsSync(p)) return null;
  const enc = fs.readFileSync(p);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key(), Buffer.from(row.iv, 'hex'));
  decipher.setAuthTag(Buffer.from(row.auth_tag, 'hex'));
  const data = Buffer.concat([decipher.update(enc), decipher.final()]);
  return { row, data };
}

/** Rough page count for PDFs; other formats count as 1 page */
export function pageCount(buf: Buffer, mime: string): number {
  if (mime === 'application/pdf' || buf.slice(0, 4).toString() === '%PDF') {
    const m = buf.toString('latin1').match(/\/Type\s*\/Page[^s]/g);
    return m ? m.length : 1;
  }
  return 1;
}

export function deleteFileData(id: string) {
  const row = fileRow(id);
  if (!row) return;
  const p = path.join(storageDir(), row.stored_path);
  if (fs.existsSync(p)) fs.unlinkSync(p);
}
