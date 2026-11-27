import zlib from 'zlib';

const CRC_TABLE = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(buf: Buffer) { let c = 0xffffffff; for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function chunk(type: string, data: Buffer) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
export function encodePng(w: number, h: number, rgba: Uint8Array): Buffer {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 4 + 1)] = 0; Buffer.from(rgba.buffer, rgba.byteOffset + y * w * 4, w * 4).copy(raw, y * (w * 4 + 1) + 1); }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
/** Draw a handwriting-like signature stroke (demo data only) */
export function demoSignaturePng(seed: number): Buffer {
  const w = 360, h = 110, px = new Uint8Array(w * h * 4);
  const dot = (x: number, y: number) => {
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      const xi = Math.round(x + dx), yi = Math.round(y + dy);
      if (xi < 0 || yi < 0 || xi >= w || yi >= h) continue;
      const i = (yi * w + xi) * 4; px[i] = 20; px[i + 1] = 40; px[i + 2] = 90; px[i + 3] = 255;
    }
  };
  let prev: [number, number] | null = null;
  for (let t = 0; t <= 1; t += 0.0008) {
    const x = 20 + t * 310;
    const y = 60 + Math.sin(t * (18 + seed)) * 22 * Math.sin(t * Math.PI) + Math.cos(t * (41 + seed * 2)) * 9;
    if (prev) { const steps = 4; for (let s = 0; s <= steps; s++) dot(prev[0] + (x - prev[0]) * s / steps, prev[1] + (y - prev[1]) * s / steps); }
    prev = [x, y];
  }
  for (let x = 30; x < 330; x++) dot(x, 92 + Math.sin(x / 40) * 2);
  return encodePng(w, h, px);
}
/** Small mono WAV (quiet tone) used as demo consultation audio */
export function demoWav(seconds = 4): Buffer {
  const rate = 8000, n = rate * seconds;
  const b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVE', 8); b.write('fmt ', 12); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 220 * i) / rate) * 1200 * Math.exp(-((i % rate) / rate) * 3)), 44 + i * 2);
  return b;
}
