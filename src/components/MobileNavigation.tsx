'use client';
import { useEffect, useRef, useState } from 'react';
import type { NavItem } from './Shell';
import NavLinks from './NavLinks';
import BrandLogo from './BrandLogo';
import Icon from './Icon';

export default function MobileNavigation({ nav, portal }: { nav: NavItem[]; portal: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = previous; };
  }, [open]);
  function close() { dialog.current?.close(); setOpen(false); }
  return <div className="lg:hidden">
    <button type="button" className="btn btn-ghost px-2" aria-label="Open navigation" aria-haspopup="dialog" aria-expanded={open} onClick={() => { dialog.current?.showModal(); setOpen(true); }}><Icon name="menu" /></button>
    <dialog ref={dialog} onClose={() => setOpen(false)} onClick={e => { if (e.target === e.currentTarget) close(); }} aria-label="Navigation" className="m-0 h-dvh max-h-none w-[min(20rem,88vw)] max-w-none border-0 bg-brand-900 p-0 text-white backdrop:bg-brand-950/50">
      <div className="flex min-h-full flex-col">
        <div className="flex items-center justify-between px-6 py-5"><BrandLogo dark className="!w-40" /><button onClick={close} type="button" className="rounded-lg p-2 text-white hover:bg-white/10" aria-label="Close navigation"><Icon name="close" /></button></div>
        <p className="mx-7 border-b border-white/10 pb-4 text-xs text-brand-200">{portal}</p>
        <NavLinks nav={nav} onNavigate={close} />
      </div>
    </dialog>
  </div>;
}
