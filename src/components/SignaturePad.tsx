'use client';
import { useEffect, useRef, useState } from 'react';

export default function SignaturePad({ name = 'signature', height = 160 }: { name?: string; height?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [data, setData] = useState('');
  const drawing = useRef(false);
  const last = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => {
    const c = ref.current!;
    const ratio = window.devicePixelRatio || 1;
    c.width = c.offsetWidth * ratio; c.height = height * ratio;
    const ctx = c.getContext('2d')!; ctx.scale(ratio, ratio); ctx.lineWidth = 2.2; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#14285a';
  }, [height]);
  const pos = (e: React.PointerEvent) => { const r = ref.current!.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const down = (e: React.PointerEvent) => { drawing.current = true; last.current = pos(e); ref.current!.setPointerCapture(e.pointerId); };
  const move = (e: React.PointerEvent) => {
    if (!drawing.current) return;
    const p = pos(e); const ctx = ref.current!.getContext('2d')!;
    ctx.beginPath(); ctx.moveTo(last.current!.x, last.current!.y); ctx.lineTo(p.x, p.y); ctx.stroke(); last.current = p;
  };
  const up = () => { if (!drawing.current) return; drawing.current = false; setData(ref.current!.toDataURL('image/png')); };
  const clear = () => { const c = ref.current!; c.getContext('2d')!.clearRect(0, 0, c.width, c.height); setData(''); };
  return (
    <div>
      <canvas ref={ref} style={{ height, touchAction: 'none' }} className="w-full cursor-crosshair rounded-md border-2 border-dashed border-slate-300 bg-white"
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerLeave={up} />
      <div className="mt-1 flex items-center justify-between text-xs text-slate-500">
        <span>{data ? 'Signature captured' : 'Sign above with your finger, stylus or mouse'}</span>
        <button type="button" onClick={clear} className="text-brand-700 underline">Clear</button>
      </div>
      <input type="hidden" name={name} value={data} />
    </div>
  );
}
