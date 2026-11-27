'use client';
import { useFormStatus } from 'react-dom';
export default function SubmitButton({ children, className = 'btn-primary', confirm, name, value, disabled }: { children: React.ReactNode; className?: string; confirm?: string; name?: string; value?: string; disabled?: boolean }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" name={name} value={value} className={className} disabled={pending || disabled}
      onClick={(e) => { if (confirm && !window.confirm(confirm)) e.preventDefault(); }}>
      {pending ? 'Working…' : children}
    </button>
  );
}
