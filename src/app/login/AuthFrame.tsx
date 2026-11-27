import BrandLogo from '@/components/BrandLogo';
import Icon from '@/components/Icon';

export default function AuthFrame({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) {
  return <div className="auth-layout">
    <aside className="auth-story">
      <BrandLogo dark className="!w-64" />
      <div className="relative z-10 my-auto py-16">
        <p className="eyebrow text-accent-500">The Medicolex workspace</p>
        <h2 className="mt-6 max-w-lg text-4xl font-extrabold leading-[1.2] tracking-tight text-white xl:text-5xl">Expertise, connected.<br /><span className="text-brand-200">Every case, together.</span></h2>
        <p className="mt-6 max-w-md text-base leading-7 text-brand-200">A shared workspace for the people behind every medico-legal report.</p>
        <div className="mt-12 space-y-6">
          {[
            ['cases', 'From instruction to resolution', 'Keep case details, appointments and documents together.'],
            ['users', 'One connected team', 'Coordinate solicitors, medical experts and case managers.'],
            ['shield', 'Clarity at every stage', 'Review progress, manage reports and see what needs attention.'],
          ].map(([icon, heading, text]) => <div key={heading} className="auth-step"><span className="auth-step-icon"><Icon name={icon} /></span><div><h3 className="text-sm font-bold text-white">{heading}</h3><p className="mt-1 max-w-sm text-sm leading-6 text-brand-200">{text}</p></div></div>)}
        </div>
      </div>
      <p className="relative z-10 text-xs text-brand-300">Independent Medico-Legal Experts</p>
    </aside>
    <main className="auth-panel">
      <div className="w-full max-w-[440px]">
        <BrandLogo className="mb-12 !w-52 lg:hidden" />
        <div className="mb-6 flex h-12 w-12 items-center justify-center rounded-2xl bg-accent-50 text-accent-600"><Icon name="lock" className="h-6 w-6" /></div>
        <p className="eyebrow mb-3 text-accent-600">Your secure workspace</p>
        <h1 className="text-3xl">{title}</h1>
        {subtitle && <p className="mt-3 text-sm leading-6 text-slate-500">{subtitle}</p>}
        <div className="mt-8">{children}</div>
        <p className="mt-10 border-t border-slate-100 pt-6 text-xs leading-6 text-slate-500">Medicolex is a trading name of ARANATH MEDICOLEGAL LIMITED (Company No. 17036313). Data is hosted in the UK.</p>
      </div>
    </main>
  </div>;
}
