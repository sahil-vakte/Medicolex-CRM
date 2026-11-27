'use server';
import { redirect } from 'next/navigation';
import { requireSolicitor } from '@/lib/auth';
import { createCase } from '@/lib/new-case';

export async function createCaseAction(_prev: unknown, fd: FormData) {
  const u = await requireSolicitor();
  const r = await createCase(fd, u.firm_id!, u.id, u);
  if (r.id) redirect(`/solicitor/cases/${r.id}?ok=` + encodeURIComponent('Instruction submitted. We will appoint an expert and send your client a booking link.'));
  return r;
}
