import { PageHeader } from '@/components/ui';
import NewCaseForm from '@/components/NewCaseForm';
import { requireSolicitor } from '@/lib/auth';
import { newCaseProps } from '@/lib/new-case';
import { createCaseAction } from './actions';

export default async function NewCasePage() {
  await requireSolicitor();
  return (
    <div className="max-w-4xl">
      <PageHeader title="New instruction" subtitle="Instruct a Shoulder & Elbow or Hand & Wrist report. Whiplash RTA claims must go through MedCo." back={{ href: '/solicitor/cases', label: 'Cases' }} />
      <NewCaseForm {...newCaseProps(false)} action={createCaseAction} />
    </div>
  );
}
