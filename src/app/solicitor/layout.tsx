import RoleShell from '@/components/RoleShell';
import { requireSolicitor } from '@/lib/auth';

export const dynamic = 'force-dynamic';
export default async function Layout({ children }: { children: React.ReactNode }) {
  const u = await requireSolicitor();
  return <RoleShell user={u}>{children}</RoleShell>;
}
