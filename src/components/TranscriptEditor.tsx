'use client';
import { useRef, useState } from 'react';

type Seg = { start: number; end: number; speaker: string; text: string };
export default function TranscriptEditor({ recordingId, audioUrl, segments, speakers, action, readOnly }: { recordingId: number; audioUrl: string | null; segments: Seg[]; speakers: Record<string, string>; action: (fd: FormData) => void; readOnly?: boolean }) {
  const [segs, setSegs] = useState(segments);
  const [names, setNames] = useState<Record<string, string>>({ doctor: speakers.doctor || 'Doctor', patient: speakers.patient || 'Claimant', ...speakers });
  const audio = useRef<HTMLAudioElement>(null);
  const jump = (t: number) => { if (audio.current) { audio.current.currentTime = t; audio.current.play().catch(() => {}); } };
  const fmt = (t: number) => `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="recording_id" value={recordingId} />
      <input type="hidden" name="segments" value={JSON.stringify(segs)} />
      <input type="hidden" name="speakers" value={JSON.stringify(names)} />
      {audioUrl ? <audio ref={audio} controls src={audioUrl} className="w-full" preload="none" /> : <div className="text-xs text-slate-500">Audio deleted under the retention policy. Transcript kept.</div>}
      {!readOnly && (
        <div className="grid gap-2 sm:grid-cols-2">
          {Object.keys(names).map((k) => (
            <label key={k} className="block"><span className="label">Name for “{k}”</span><input className="input" value={names[k]} onChange={(e) => setNames({ ...names, [k]: e.target.value })} /></label>
          ))}
        </div>
      )}
      <div className="max-h-[460px] space-y-2 overflow-y-auto rounded-md border border-slate-200 p-3">
        {segs.map((s, i) => (
          <div key={i} className="grid grid-cols-[64px_120px_1fr] items-start gap-2">
            <button type="button" onClick={() => jump(s.start)} className="rounded bg-slate-100 px-1.5 py-1 font-mono text-xs text-brand-700 hover:bg-brand-50" title="Play from here">▶ {fmt(s.start)}</button>
            {readOnly ? <span className={`text-xs font-semibold ${s.speaker === 'patient' ? 'text-violet-700' : 'text-brand-700'}`}>{names[s.speaker] || s.speaker}</span> : (
              <select className="input py-1 text-xs" value={s.speaker} onChange={(e) => setSegs(segs.map((x, j) => (j === i ? { ...x, speaker: e.target.value } : x)))}>
                {Object.keys(names).map((k) => <option key={k} value={k}>{names[k]}</option>)}
              </select>
            )}
            {readOnly ? <p className="text-sm">{s.text}</p> : <textarea className="input py-1 text-sm" rows={Math.max(1, Math.ceil(s.text.length / 90))} value={s.text} onChange={(e) => setSegs(segs.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))} />}
          </div>
        ))}
      </div>
      {!readOnly && <button className="btn-primary">Save corrections as a new version</button>}
    </form>
  );
}
