import Link from 'next/link';
import { get } from '@/lib/db';
import type { User } from '@/lib/auth';
import { initials } from '@/lib/util';
import { appPath } from '@/lib/app-path';
import NavLinks from './NavLinks';
import BrandLogo from './BrandLogo';
import Icon from './Icon';
import MobileNavigation from './MobileNavigation';

export type NavItem = { href: string; label: string; badge?: number };
const ROLE_LABEL: Record<string, string> = {
  super_admin: 'Super admin', case_manager: 'Case manager', qa_reviewer: 'QA reviewer', finance: 'Finance',
  firm_admin: 'Firm admin', fee_earner: 'Fee-earner', doctor: 'Medical expert',
};
export default function Shell({ user, nav, children, portal }: { user: User; nav: NavItem[]; children: React.ReactNode; portal: string }) {
  const unread = get<{ n: number }>(`SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND channel = 'in_app' AND read_at IS NULL`, [user.id])?.n || 0;
  const firm = user.firm_id ? get<{ name: string }>('SELECT name FROM firms WHERE id = ?', [user.firm_id])?.name : null;
  return (
    <div className="flex min-h-dvh">
      <a href="#main-content" className="skip-link">Skip to content</a>
      <aside className="workspace-sidebar">
        <div className="px-7 pb-2 pt-7">
          <Link href="/" aria-label="Medicolex dashboard"><BrandLogo dark className="!w-full" /></Link>
          <div className="mt-5 flex items-center gap-2 border-b border-white/10 pb-5 text-xs font-medium text-brand-200"><Icon name="shield" className="h-4 w-4 text-accent-500" />{portal}</div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto"><NavLinks nav={nav} /></div>
        <div className="border-t border-white/10 px-7 py-5"><p className="text-xs font-semibold text-brand-100">Independent expertise.<br />Connected care.</p><p className="mt-3 text-[10px] leading-relaxed text-brand-300">A service of Aranath Medicolegal Limited</p></div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="workspace-topbar">
          <div className="flex min-w-0 items-center gap-3">
            <MobileNavigation nav={nav} portal={portal} />
            <div className="hidden lg:block"><p className="text-sm font-bold text-brand-900">{portal}</p><p className="mt-0.5 max-w-72 truncate text-xs text-slate-500">{firm || 'Medicolex operations platform'}</p></div>
            <Link href="/" className="lg:hidden" aria-label="Medicolex dashboard"><BrandLogo className="!w-32 sm:!w-40" /></Link>
          </div>
          <div className="flex items-center gap-2 sm:gap-4">
            <Link href="/notifications" className="relative rounded-xl border border-slate-200 p-3 text-slate-500 transition-colors hover:bg-brand-50" aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}>
              <Icon name="bell" />
              {unread > 0 && <span className="absolute -right-1 -top-1 rounded-md bg-coral-500 px-1.5 text-[10px] font-extrabold text-brand-900">{unread > 99 ? '99+' : unread}</span>}
            </Link>
            <div className="hidden h-8 w-px bg-slate-200 sm:block" />
            <Link href="/account" className="flex items-center gap-3 rounded-xl no-underline" aria-label={`Account: ${user.name}`}>
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent-50 text-sm font-extrabold text-accent-600">{initials(user.name)}</span>
              <span className="hidden text-sm font-bold text-brand-900 sm:block">{user.name}<span className="mt-0.5 block text-xs font-medium text-slate-500">{ROLE_LABEL[user.role]}</span></span>
            </Link>
            <form action={appPath('/logout')} method="post"><button className="btn btn-ghost px-2 sm:px-3" aria-label="Sign out" title="Sign out"><Icon name="logout" /><span className="hidden xl:inline">Sign out</span></button></form>
          </div>
        </header>
        <main id="main-content" tabIndex={-1} className="workspace-content">{children}</main>
        <footer className="px-6 pb-5 text-xs text-slate-500 lg:px-8">Medicolex · Independent Medico-Legal Experts</footer>
      </div>
    </div>
  );
}
