const paths: Record<string, string> = {
  dashboard: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  cases: 'M3 7h6l2-3h5l2 3h3v13H3z M3 11h18',
  plus: 'M12 5v14 M5 12h14',
  allocation: 'M8 4H4v4 M4 4l6 6 M16 20h4v-4 M20 20l-6-6 M16 4h4v4 M20 4l-6 6 M8 20H4v-4 M4 20l6-6',
  shield: 'M12 3l8 3v6c0 5-8 9-8 9S4 17 4 12V6z M8 12l3 3 5-6',
  document: 'M6 3h8l4 4v14H6z M14 3v5h4 M9 12h6 M9 16h6',
  calendar: 'M4 5h16v16H4z M8 3v4 M16 3v4 M4 10h16 M8 14h2 M14 14h2 M8 17h2',
  messages: 'M4 4h16v13H9l-5 4z M8 8h8 M8 12h5',
  building: 'M5 21V3h14v18 M3 21h18 M9 7h1 M14 7h1 M9 11h1 M14 11h1 M10 21v-6h4v6',
  users: 'M15 21v-3a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v3 M17 4a4 4 0 0 1 0 8 M21 21v-3a4 4 0 0 0-3-4 M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0',
  wallet: 'M3 5h16v4 M3 5v15h18V9H3 M16 13h5v4h-5z',
  chart: 'M4 3v17h17 M8 16v-5 M13 16V6 M18 16v-8',
  bell: 'M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9 M10 21h4',
  audit: 'M6 3h12v18H6z M9 7h6 M9 11h6 M9 15h3',
  settings: 'M4 6h16 M4 12h16 M4 18h16 M8 3v6 M16 9v6 M10 15v6',
  logout: 'M10 4H4v16h6 M8 12h13 M17 8l4 4-4 4',
  menu: 'M4 6h16 M4 12h16 M4 18h16',
  close: 'M6 6l12 12 M18 6L6 18',
  lock: 'M5 10h14v11H5z M8 10V7a4 4 0 0 1 8 0v3 M12 14v3',
  chevron: 'M9 5l7 7-7 7',
  check: 'M5 12l4 4L19 6',
};

export default function Icon({ name, className = '' }: { name: string; className?: string }) {
  return <svg className={className} width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name] || paths.document} /></svg>;
}
