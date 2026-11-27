import { PDFDocument, PDFFont, PDFImage, PDFPage, StandardFonts, rgb } from 'pdf-lib';
import fs from 'fs';
import path from 'path';

const BRAND = rgb(11 / 255, 31 / 255, 58 / 255);
const ACCENT = rgb(0, 194 / 255, 184 / 255);
const INK = rgb(0.13, 0.15, 0.17);
const MUTED = rgb(0.42, 0.45, 0.48);
const RULE = rgb(0.85, 0.87, 0.89);

const WIN_ANSI_EXTRA = '€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ';
export function safe(t: string): string {
  return (t || '')
    .replace(/[‐‑‒]/g, '-')
    .replace(/≤/g, '<=').replace(/≥/g, '>=').replace(/→/g, '->').replace(/↔/g, '<->')
    .replace(/\t/g, '    ')
    .split('')
    .filter((ch) => ch === '\n' || (ch.charCodeAt(0) >= 32 && ch.charCodeAt(0) <= 255) || WIN_ANSI_EXTRA.includes(ch))
    .join('');
}

export type Block =
  | { type: 'heading'; text: string }
  | { type: 'para'; text: string; muted?: boolean; size?: number }
  | { type: 'kv'; rows: [string, string][] }
  | { type: 'table'; head: string[]; rows: string[][]; widths?: number[] }
  | { type: 'image'; png: Uint8Array; width: number; caption?: string }
  | { type: 'spacer'; h: number }
  | { type: 'rule' };

export type DocOptions = { title: string; subtitle?: string; footerRef: string; company: string; legalLine: string; watermark?: string };

class Writer {
  doc!: PDFDocument; font!: PDFFont; bold!: PDFFont; page!: PDFPage; logo!: PDFImage; y = 0;
  W = 595.28; H = 841.89; M = 56;
  constructor(public opts: DocOptions) {}
  async init() {
    this.doc = await PDFDocument.create();
    this.doc.setTitle(safe(this.opts.title));
    this.doc.setAuthor(safe(this.opts.company));
    this.doc.setProducer('Medicolex Platform');
    this.font = await this.doc.embedFont(StandardFonts.Helvetica);
    this.bold = await this.doc.embedFont(StandardFonts.HelveticaBold);
    this.logo = await this.doc.embedPng(fs.readFileSync(path.join(process.cwd(), 'public/brand/logo-print.png')));
    this.newPage(true);
  }
  newPage(first = false) {
    this.page = this.doc.addPage([this.W, this.H]);
    this.page.drawRectangle({ x: 0, y: this.H - 6, width: this.W, height: 6, color: BRAND });
    const logoSize = this.logo.scaleToFit(138, 38);
    this.page.drawImage(this.logo, { x: this.M, y: this.H - 50, ...logoSize });
    this.page.drawText(safe(this.opts.footerRef), { x: this.W - this.M - this.font.widthOfTextAtSize(safe(this.opts.footerRef), 8), y: this.H - 33, size: 8, font: this.font, color: MUTED });
    this.y = this.H - 66;
    if (this.opts.watermark) {
      this.page.drawText(safe(this.opts.watermark), { x: 120, y: 300, size: 72, font: this.bold, color: rgb(0.9, 0.9, 0.9), rotate: { type: 'degrees' as any, angle: 35 } as any, opacity: 0.5 });
    }
    if (first) {
      this.page.drawText(safe(this.opts.title), { x: this.M, y: this.y - 14, size: 18, font: this.bold, color: INK });
      this.y -= 24;
      if (this.opts.subtitle) { this.page.drawText(safe(this.opts.subtitle), { x: this.M, y: this.y - 12, size: 10, font: this.font, color: MUTED }); this.y -= 18; }
      this.page.drawRectangle({ x: this.M, y: this.y - 8, width: 48, height: 2, color: ACCENT });
      this.y -= 22;
    }
  }
  ensure(h: number) { if (this.y - h < 64) this.newPage(); }
  wrap(text: string, font: PDFFont, size: number, width: number): string[] {
    const out: string[] = [];
    for (const para of safe(text).split('\n')) {
      const words = para.split(/\s+/).filter(Boolean);
      if (!words.length) { out.push(''); continue; }
      let line = '';
      for (const w of words) {
        const t = line ? line + ' ' + w : w;
        if (font.widthOfTextAtSize(t, size) > width && line) { out.push(line); line = w; }
        else line = t;
      }
      out.push(line);
    }
    return out;
  }
  text(t: string, opts: { size?: number; font?: PDFFont; color?: any; indent?: number; lh?: number } = {}) {
    const size = opts.size || 10, font = opts.font || this.font, lh = opts.lh || size * 1.45;
    const lines = this.wrap(t, font, size, this.W - 2 * this.M - (opts.indent || 0));
    for (const l of lines) {
      this.ensure(lh);
      this.page.drawText(l, { x: this.M + (opts.indent || 0), y: this.y - size, size, font, color: opts.color || INK });
      this.y -= lh;
    }
  }
  async block(b: Block) {
    switch (b.type) {
      case 'heading':
        this.ensure(36);
        this.y -= 8;
        this.text(b.text, { size: 12, font: this.bold, color: BRAND });
        this.y -= 2;
        break;
      case 'para': this.text(b.text, { size: b.size || 10, color: b.muted ? MUTED : INK }); this.y -= 4; break;
      case 'spacer': this.y -= b.h; break;
      case 'rule': this.ensure(10); this.page.drawLine({ start: { x: this.M, y: this.y - 4 }, end: { x: this.W - this.M, y: this.y - 4 }, thickness: 0.6, color: RULE }); this.y -= 10; break;
      case 'kv': {
        for (const [k, v] of b.rows) {
          const lines = this.wrap(v || '—', this.font, 9.5, this.W - 2 * this.M - 150);
          this.ensure(14 * lines.length);
          this.page.drawText(safe(k), { x: this.M, y: this.y - 9.5, size: 9.5, font: this.bold, color: MUTED });
          lines.forEach((l, i) => this.page.drawText(l, { x: this.M + 150, y: this.y - 9.5 - i * 13.5, size: 9.5, font: this.font, color: INK }));
          this.y -= Math.max(1, lines.length) * 13.5 + 2;
        }
        this.y -= 4;
        break;
      }
      case 'table': {
        const total = this.W - 2 * this.M;
        const widths = b.widths || b.head.map(() => 1 / b.head.length);
        const cols = widths.map((w) => w * total);
        const drawRow = (cells: string[], bold: boolean, shade: boolean) => {
          const wrapped = cells.map((c, i) => this.wrap(c ?? '', bold ? this.bold : this.font, 9, cols[i] - 8));
          const h = Math.max(...wrapped.map((w) => w.length)) * 12 + 6;
          this.ensure(h);
          if (shade) this.page.drawRectangle({ x: this.M, y: this.y - h, width: total, height: h, color: rgb(0.94, 0.96, 0.97) });
          let x = this.M;
          wrapped.forEach((lines, i) => {
            lines.forEach((l, j) => this.page.drawText(l, { x: x + 4, y: this.y - 12 - j * 12, size: 9, font: bold ? this.bold : this.font, color: INK }));
            x += cols[i];
          });
          this.y -= h;
          this.page.drawLine({ start: { x: this.M, y: this.y }, end: { x: this.M + total, y: this.y }, thickness: 0.5, color: RULE });
        };
        drawRow(b.head, true, true);
        b.rows.forEach((r) => drawRow(r, false, false));
        this.y -= 8;
        break;
      }
      case 'image': {
        try {
          const img = await this.doc.embedPng(b.png);
          const scale = b.width / img.width;
          const h = img.height * scale;
          this.ensure(h + 20);
          this.page.drawImage(img, { x: this.M, y: this.y - h, width: b.width, height: h });
          this.y -= h + 4;
          if (b.caption) this.text(b.caption, { size: 8.5, color: MUTED });
        } catch { /* ignore bad image */ }
        break;
      }
    }
  }
  async finish(): Promise<Uint8Array> {
    const pages = this.doc.getPages();
    pages.forEach((p, i) => {
      const t = safe(`${this.opts.footerRef}   ·   Page ${i + 1} of ${pages.length}`);
      p.drawLine({ start: { x: this.M, y: 44 }, end: { x: this.W - this.M, y: 44 }, thickness: 0.5, color: RULE });
      p.drawText(t, { x: this.W - this.M - this.font.widthOfTextAtSize(t, 7.5), y: 32, size: 7.5, font: this.font, color: MUTED });
      let legal = safe(this.opts.legalLine);
      while (this.font.widthOfTextAtSize(legal, 7) > this.W - 2 * this.M && legal.length > 10) legal = legal.slice(0, -2);
      p.drawText(legal, { x: this.M, y: 21, size: 7, font: this.font, color: MUTED });
    });
    return this.doc.save();
  }
}

export async function buildPdf(opts: DocOptions, blocks: Block[]): Promise<Buffer> {
  const w = new Writer(opts);
  await w.init();
  for (const b of blocks) await w.block(b);
  return Buffer.from(await w.finish());
}

/** Decode a data:image/png;base64 URL into bytes */
export function pngFromDataUrl(dataUrl: string): Buffer | null {
  const m = /^data:image\/png;base64,(.+)$/.exec(dataUrl || '');
  return m ? Buffer.from(m[1], 'base64') : null;
}
