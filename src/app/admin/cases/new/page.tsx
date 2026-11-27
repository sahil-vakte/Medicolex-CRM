import { PageHeader } from '@/components/ui';
import NewCaseForm from '@/components/NewCaseForm';
import { requireStaff } from '@/lib/auth';
import { newCaseProps } from '@/lib/new-case';
import { adminCreateCaseAction } from '@/lib/admin-actions';

export default async function AdminNewCase() {
  await requireStaff();
  return (
    <div className="max-w-4xl">
      <PageHeader title="New case (on behalf of a firm)" back={{ href: '/admin/cases', label: 'Cases' }} />
      <NewCaseForm {...newCaseProps(true)} action={adminCreateCaseAction} />
    </div>
  );
}
