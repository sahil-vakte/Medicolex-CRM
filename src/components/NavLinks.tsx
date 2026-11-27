'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { NavItem } from './Shell';
import Icon from './Icon';

function iconFor(href: string) {
  const key = href.split('/').pop() || '';
  return ({ admin: 'dashboard', doctor: 'dashboard', solicitor: 'dashboard', cases: 'cases', new: 'plus', allocation: 'allocation', qa: 'shield', requests: 'document', calendar: 'calendar', availability: 'calendar', messages: 'messages', firms: 'building', firm: 'building', doctors: 'users', invoices: 'wallet', 'doctor-fees': 'wallet', statements: 'wallet', reports: 'chart', notifications: 'bell', audit: 'audit', settings: 'settings', profile: 'users', offers: 'allocation' } as Record<string, string>)[key] || 'document';
}
export default function NavLinks({ nav, onNavigate }: { nav: NavItem[]; onNavigate?: () => void }) {
  const path = usePathname();
  const matched = nav.filter(n => path === n.href || (n.href.split('/').length > 2 && path.startsWith(n.href + '/'))).sort((a,b) => b.href.length-a.href.length)[0]?.href;
  return (
    <nav aria-label="Main navigation" className="space-y-1 px-4 pb-4">
      {nav.map((n, i) => {
        const section = n.href === '/admin/invoices' ? 'Finance & insights' : n.href === '/admin/notifications' ? 'Workspace' : i === 0 ? 'Your workspace' : null;
        return <div key={n.href}>
          {section && <p className="px-3 pb-2 pt-5 text-[10px] font-bold uppercase tracking-[.18em] text-brand-300">{section}</p>}
          <Link href={n.href} onClick={onNavigate} aria-current={matched === n.href ? 'page' : undefined} className={`nav-link ${matched === n.href ? 'nav-link-active' : ''}`}>
            <Icon name={iconFor(n.href)} className="shrink-0 opacity-90" />
            <span className="min-w-0 flex-1 leading-snug">{n.label}</span>
            {!!n.badge && <span className="nav-count">{n.badge}</span>}
          </Link>
        </div>;
      })}
    </nav>
  );
}
