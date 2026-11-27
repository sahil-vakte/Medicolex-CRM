'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { NavItem } from './Shell';

export default function NavLinks({ nav }: { nav: NavItem[] }) {
  const path = usePathname();
  return (
    <nav className="flex flex-col gap-0.5 px-3">
      {nav.map((n) => {
        const active = path === n.href || (n.href.split('/').length > 2 && path.startsWith(n.href + '/')) || (path.startsWith(n.href) && n.href.split('/').length > 2);
        return (
          <Link key={n.href} href={n.href}
            className={`flex items-center justify-between rounded-md px-3 py-2 text-sm no-underline ${active ? 'bg-brand-700 text-white' : 'text-brand-100 hover:bg-brand-800 hover:text-white'}`}>
            <span>{n.label}</span>
            {n.badge ? <span className="rounded-full bg-accent-500 px-2 text-xs font-semibold text-white">{n.badge}</span> : null}
          </Link>
        );
      })}
    </nav>
  );
}
