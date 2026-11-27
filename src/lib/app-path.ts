/** Prefix browser URLs that are not handled by Next Link or redirect. */
export function appPath(path: string): string {
  return `${process.env.NEXT_PUBLIC_BASE_PATH || ''}${path}`;
}
