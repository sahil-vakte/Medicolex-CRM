import { appPath } from '@/lib/app-path';

export default function BrandLogo({ dark = false, tagline = false, className = '' }: { dark?: boolean; tagline?: boolean; className?: string }) {
  return <img src={appPath(`/brand/${dark ? 'logo-dark' : tagline ? 'logo-tagline' : 'logo'}.svg`)} alt="Medicolex" width="1295" height="340" className={`brand-logo ${className}`} />;
}
