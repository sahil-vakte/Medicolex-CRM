export default function AuthFrame({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-brand-900 to-brand-700 px-4 py-10">
      <div className="w-full max-w-md">
        <div className="mb-6 text-center text-white">
          <div className="text-3xl font-bold tracking-tight">Medicolex</div>
          <div className="text-sm text-brand-200">Independent medico-legal reports</div>
        </div>
        <div className="card p-6">
          <h1 className="text-xl">{title}</h1>
          {subtitle && <p className="mt-1 text-sm text-slate-500">{subtitle}</p>}
          <div className="mt-5">{children}</div>
        </div>
        <p className="mt-6 text-center text-xs text-brand-200">Medicolex is a trading name of ARANATH MEDICOLEGAL LIMITED (Company No. 17036313). Data is hosted in the UK.</p>
      </div>
    </div>
  );
}
