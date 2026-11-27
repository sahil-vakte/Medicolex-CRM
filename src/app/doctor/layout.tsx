import RoleShell from '@/components/RoleShell';
import { requireDoctor } from '@/lib/auth';

export const dynamic = 'force-dynamic';
export default async function Layout({ children }: { children: React.ReactNode }) {
  const u = await requireDoctor();
  return <RoleShell user={u}>{children}</RoleShell>;
}
