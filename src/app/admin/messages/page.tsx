import { requireStaff } from '@/lib/auth';
import { PageHeader } from '@/components/ui';
import ThreadList from '@/components/ThreadList';

export default async function AdminMessages() {
  const u = await requireStaff();
  return <><PageHeader title="Messages" subtitle="Every case has two separate threads: Medicolex ↔ solicitor, and Medicolex ↔ expert." /><ThreadList user={u} hrefFor={(id, t) => `/admin/cases/${id}?tab=${t === 'doctor' ? 'msg-doctor' : 'msg-solicitor'}`} /></>;
}
