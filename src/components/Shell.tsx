import Link from 'next/link';
import { get } from '@/lib/db';
import type { User } from '@/lib/auth';
import { initials } from '@/lib/util';
import NavLinks from './NavLinks';

export type NavItem = { href: string; label: string; badge?: number };

const ROLE_LABEL: Record<string, string> = {
  super_admin: 'Medicolex Super Admin', case_manager: 'Case Manager', qa_reviewer: 'QA Reviewer', finance: 'Finance',
  firm_admin: 'Firm admin', fee_earner: 'Fee-earner', doctor: 'Expert',
};

export default function Shell({ user, nav, children, portal }: { user: User; nav: NavItem[]; children: React.ReactNode; portal: string }) {
  const unread = get<{ n: number }>(`SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND channel = 'in_app' AND read_at IS NULL`, [user.id])?.n || 0;
  const firm = user.firm_id ? get<{ name: string }>('SELECT name FROM firms WHERE id = ?', [user.firm_id])?.name : null;
  return (
    <div className="flex min-h-screen">
      <aside className="hidden w-60 shrink-0 flex-col bg-brand-900 text-brand-50 md:flex">
        <div className="px-5 py-5">
          <Link href="/" className="text-xl font-bold tracking-tight text-white no-underline">Medicolex</Link>
          <div className="mt-0.5 text-xs text-brand-200">{portal}</div>
        </div>
        <NavLinks nav={nav} />
        <div className="mt-auto border-t border-brand-800 px-5 py-4 text-xs text-brand-200">
          Medicolex is a trading name of ARANATH MEDICOLEGAL LIMITED
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 py-3 md:px-8">
          <details className="md:hidden">
            <summary className="btn btn-sm cursor-pointer list-none">Menu</summary>
            <div className="absolute left-2 z-20 mt-2 w-64 rounded-md bg-brand-900 p-2 shadow-lg"><NavLinks nav={nav} /></div>
          </details>
          <div className="hidden text-sm text-slate-500 md:block">{firm ? firm : ROLE_LABEL[user.role]}</div>
          <div className="flex items-center gap-3">
            <Link href="/notifications" className="relative rounded-full p-2 text-slate-500 hover:bg-slate-100" title="Notifications">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" /><path d="M13.7 21a2 2 0 0 1-3.4 0" /></svg>
              {unread > 0 && <span className="absolute -right-0.5 -top-0.5 rounded-full bg-red-600 px-1.5 text-[10px] font-bold text-white">{unread > 99 ? '99+' : unread}</span>}
            </Link>
            <Link href="/account" className="flex items-center gap-2 no-underline">
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-100 text-xs font-semibold text-brand-800">{initials(user.name)}</span>
              <span className="hidden text-sm text-slate-700 sm:block">{user.name}<span className="block text-xs text-slate-400">{ROLE_LABEL[user.role]}</span></span>
            </Link>
            <form action="/logout" method="post"><button className="btn btn-sm">Sign out</button></form>
          </div>
        </header>
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 md:px-8">{children}</main>
      </div>
    </div>
  );
}
