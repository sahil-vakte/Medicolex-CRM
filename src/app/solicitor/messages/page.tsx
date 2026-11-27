import { requireSolicitor } from '@/lib/auth';
import { PageHeader } from '@/components/ui';
import ThreadList from '@/components/ThreadList';

export default async function SolicitorMessages() {
  const u = await requireSolicitor();
  return <><PageHeader title="Messages" subtitle="Conversations with Medicolex about your cases." /><ThreadList user={u} hrefFor={(id) => `/solicitor/cases/${id}?tab=messages`} /></>;
}
