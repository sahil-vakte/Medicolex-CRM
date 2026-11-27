import { redirect, unstable_rethrow } from 'next/navigation';

export function withMsg(path: string, key: 'ok' | 'err', msg: string) {
  const [base, hash] = path.split('#');
  const u = base + (base.includes('?') ? '&' : '?') + key + '=' + encodeURIComponent(msg);
  return hash ? `${u}#${hash}` : u;
}
/** Run a server action body; redirect back with a success or error message */
export async function guard(path: string, fn: () => Promise<string | void> | string | void, okPath?: string): Promise<never> {
  let msg: string | void;
  try {
    msg = await fn();
  } catch (e: any) {
    unstable_rethrow(e);
    redirect(withMsg(path, 'err', String(e?.message || e)));
  }
  redirect(withMsg(okPath || path, 'ok', msg || 'Saved.'));
}
