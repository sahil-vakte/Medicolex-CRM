import { requireDoctor } from '@/lib/auth';
import { PageHeader } from '@/components/ui';
import ThreadList from '@/components/ThreadList';

export default async function DoctorMessages() {
  const u = await requireDoctor();
  return <><PageHeader title="Messages" subtitle="Conversations with Medicolex. You never message solicitors directly." /><ThreadList user={u} hrefFor={(id) => `/doctor/cases/${id}?tab=messages`} /></>;
}
