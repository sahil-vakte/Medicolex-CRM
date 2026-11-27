'use client';
import { appPath } from '@/lib/app-path';
import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Consultation recorder. Audio is recorded in the browser (desktop, tablet or phone).
 * Every finished recording is first written to an encrypted IndexedDB queue on the device
 * (AES-GCM, non-extractable key) and then uploaded. If the connection drops, the queue
 * uploads automatically when the device comes back online.
 */
type Queued = { id: string; caseId: number; label: string; duration: number; mime: string; iv: number[]; data: ArrayBuffer; createdAt: number; source: string; error?: string };

const DB = 'medicolex-recordings';
function idb(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('queue', { keyPath: 'id' }); r.result.createObjectStore('keys'); };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
async function store<T>(name: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await idb();
  return new Promise((res, rej) => { const tx = db.transaction(name, mode); const req = fn(tx.objectStore(name)); req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error); });
}
async function deviceKey(): Promise<CryptoKey> {
  const k = await store<CryptoKey | undefined>('keys', 'readonly', (s) => s.get('k') as IDBRequest<CryptoKey | undefined>);
  if (k) return k;
  const nk = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  await store('keys', 'readwrite', (s) => s.put(nk, 'k'));
  return nk;
}

export default function Recorder({ caseId, consented }: { caseId: number; consented: boolean }) {
  const [state, setState] = useState<'idle' | 'recording' | 'paused'>('idle');
  const [secs, setSecs] = useState(0);
  const [label, setLabel] = useState('Consultation with claimant');
  const [queue, setQueue] = useState<Queued[]>([]);
  const [msg, setMsg] = useState('');
  const [online, setOnline] = useState(true);
  const rec = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const uploading = useRef(false);

  const refresh = useCallback(async () => {
    const all = await store<Queued[]>('queue', 'readonly', (s) => s.getAll() as IDBRequest<Queued[]>);
    setQueue(all.filter((q) => q.caseId === caseId));
  }, [caseId]);

  const flush = useCallback(async () => {
    if (uploading.current || !navigator.onLine) return;
    uploading.current = true;
    try {
      const key = await deviceKey();
      const items = (await store<Queued[]>('queue', 'readonly', (s) => s.getAll() as IDBRequest<Queued[]>)).filter((q) => q.caseId === caseId);
      for (const q of items) {
        try {
          const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: new Uint8Array(q.iv) }, key, q.data);
          const fd = new FormData();
          const ext = q.mime.includes('mp4') ? 'm4a' : q.mime.includes('ogg') ? 'ogg' : q.mime.includes('wav') ? 'wav' : q.mime.includes('mpeg') ? 'mp3' : 'webm';
          fd.append('file', new File([plain], `${q.label.replace(/[^a-z0-9]+/gi, '-')}.${ext}`, { type: q.mime }));
          fd.append('caseId', String(caseId)); fd.append('label', q.label); fd.append('duration', String(q.duration)); fd.append('source', q.source); fd.append('clientId', q.id);
          const res = await fetch(appPath('/api/recordings'), { method: 'POST', body: fd });
          const j = await res.json().catch(() => ({}));
          if (res.ok) { await store('queue', 'readwrite', (s) => s.delete(q.id)); setMsg(`Uploaded "${q.label}". Transcription has started.`); }
          else { q.error = j.error || `Upload failed (${res.status})`; await store('queue', 'readwrite', (s) => s.put(q)); if (res.status >= 400 && res.status < 500) setMsg(q.error!); }
        } catch { /* network: keep in queue */ }
      }
    } finally { uploading.current = false; await refresh(); }
  }, [caseId, refresh]);

  useEffect(() => {
    setOnline(navigator.onLine);
    refresh().then(flush);
    const on = () => { setOnline(true); flush(); };
    const off = () => setOnline(false);
    window.addEventListener('online', on); window.addEventListener('offline', off);
    const iv = setInterval(flush, 30000);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); clearInterval(iv); };
  }, [flush, refresh]);

  async function enqueue(blob: Blob, duration: number, source: string, lbl: string) {
    const key = await deviceKey();
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, await blob.arrayBuffer());
    const item: Queued = { id: `rec-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, caseId, label: lbl, duration, mime: blob.type || 'audio/webm', iv: Array.from(iv), data, createdAt: Date.now(), source };
    await store('queue', 'readwrite', (s) => s.put(item));
    await refresh();
    flush();
  }

  async function start() {
    setMsg('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      const mime = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg'].find((m) => MediaRecorder.isTypeSupported(m)) || '';
      const r = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      chunks.current = [];
      r.ondataavailable = (e) => e.data.size && chunks.current.push(e.data);
      r.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunks.current, { type: r.mimeType || 'audio/webm' });
        await enqueue(blob, secsRef.current, navigator.onLine ? 'live' : 'offline', label);
      };
      r.start(5000);
      rec.current = r; setSecs(0); secsRef.current = 0; setState('recording');
      timer.current = setInterval(() => { secsRef.current += 1; setSecs(secsRef.current); }, 1000);
    } catch { setMsg('Microphone access was blocked. Allow microphone access in your browser settings.'); }
  }
  const secsRef = useRef(0);
  function pause() { rec.current?.pause(); setState('paused'); if (timer.current) clearInterval(timer.current); }
  function resume() { rec.current?.resume(); setState('recording'); timer.current = setInterval(() => { secsRef.current += 1; setSecs(secsRef.current); }, 1000); }
  function stop() { rec.current?.stop(); setState('idle'); if (timer.current) clearInterval(timer.current); }

  async function uploadExisting(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]; if (!f) return;
    await enqueue(f, 0, 'upload', f.name.replace(/\.[^.]+$/, ''));
    e.target.value = '';
  }

  if (!consented) return <div className="rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-800">Recording is blocked until the claimant has signed the consent form.</div>;
  const mm = String(Math.floor(secs / 60)).padStart(2, '0'), ss = String(secs % 60).padStart(2, '0');
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <label className="block flex-1"><span className="label">Recording label</span>
          <select className="input" value={label} onChange={(e) => setLabel(e.target.value)} disabled={state !== 'idle'}>
            <option>Consultation with claimant</option><option>Dictation – examination remarks</option><option>Dictation – opinion</option>
          </select></label>
        <div className={`rounded-md px-3 py-2 font-mono text-lg ${state === 'recording' ? 'bg-red-50 text-red-700' : 'bg-slate-100 text-slate-700'}`}>{state === 'recording' && <span className="mr-2 inline-block h-2 w-2 animate-pulse rounded-full bg-red-600" />}{mm}:{ss}</div>
        {state === 'idle' && <button type="button" onClick={start} className="btn-primary">● Start recording</button>}
        {state === 'recording' && <><button type="button" onClick={pause} className="btn">Pause</button><button type="button" onClick={stop} className="btn-danger">Stop and save</button></>}
        {state === 'paused' && <><button type="button" onClick={resume} className="btn">Resume</button><button type="button" onClick={stop} className="btn-danger">Stop and save</button></>}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <label className="btn cursor-pointer">Upload existing audio (MP3, M4A, WAV)<input type="file" accept="audio/*,.m4a,.mp3,.wav" className="hidden" onChange={uploadExisting} /></label>
        <span className={`chip ${online ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'}`}>{online ? 'Online' : 'Offline – recordings are kept encrypted on this device'}</span>
      </div>
      {msg && <div className="rounded-md bg-slate-100 px-3 py-2 text-sm">{msg}</div>}
      {queue.length > 0 && (
        <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm">
          <div className="mb-1 font-medium text-amber-900">Waiting to upload ({queue.length})</div>
          <ul className="space-y-1">{queue.map((q) => <li key={q.id} className="flex justify-between gap-2"><span>{q.label} · {Math.round(q.data.byteLength / 1024)} KB · {new Date(q.createdAt).toLocaleTimeString('en-GB')}</span><span className="text-xs text-amber-800">{q.error || 'queued'}</span></li>)}</ul>
          <button type="button" onClick={flush} className="btn btn-sm mt-2">Retry now</button>
        </div>
      )}
      <p className="hint">Tip: an external clip-on microphone improves transcription accuracy. Refresh the page to see new transcripts.</p>
    </div>
  );
}
