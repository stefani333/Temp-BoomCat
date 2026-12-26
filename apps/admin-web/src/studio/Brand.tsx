export function Brand() {
  return <svg aria-hidden="true" width="42" height="42" viewBox="0 0 48 48">
    <rect width="48" height="48" rx="13" fill="#ff8648"/>
    <path fill="#193c35" d="M8 26 10 9l11 7h6l11-7 2 17q0 13-16 13T8 26"/>
    <path stroke="#fff9e9" strokeWidth="3" strokeLinecap="round" d="M17 24v3m14-3v3"/>
    <path fill="#ffab75" d="M21 29h6l-3 3z"/>
  </svg>;
}

const paths: Record<string,string> = {
  dashboard:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  players:'M12 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M1 21q0-6 7-6t7 6 M16 5q6 3 0 6 M17 15q5 1 5 6',
  rooms:'M2 10 12 2l10 8 M5 9v12h14V9 M10 21v-7h4v7',
  games:'M6 5h14v16H6z M3 17V2h13 M13 9l3 4-3 4-3-4z',
  statistics:'M4 3v18h17 M9 16v-5m5 5V4m5 12V8',
  'audit-logs':'M5 3h14v18H5z M9 8h6m-6 4h6m-6 4h3',
  system:'M2 12h5l3-8 4 16 3-8h5',
  admins:'M15 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M3 21q0-7 8-7 M17 13l5 2q0 5-5 7-5-2-5-7z',
  roles:'M12 2l9 4v6q-1 7-9 10-8-3-9-10V6z M8 12l3 3 5-6',
};

export function NavIcon({ path }: { path: string }) {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={paths[path.slice(1)]}/>
  </svg>;
}
