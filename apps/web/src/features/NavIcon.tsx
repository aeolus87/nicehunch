const paths: Record<string, string> = {
  templates: 'M5 3h10l4 4v14H5z M14 3v5h5 M8 12h8 M8 16h6',
  conversation: 'M4 4h16v12H9l-5 4z',
  overview: 'M3 10 12 3l9 7v10a1 1 0 0 1-1 1h-5v-8H9v8H4a1 1 0 0 1-1-1z',
  chat: 'M20.5 20.5 16 16 M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0',
  leads:
    'M15 20v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2m13-6a4 4 0 0 1 5 4v2M12.5 7.5a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0m3-3a3.4 3.4 0 0 1 0 6',
  watchlists: 'M5 4a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v17l-7-5-7 5z',
  reports: 'M3 13h3v8H3z M10 8h3v13h-3z M17 3h3v18h-3z',
  connections:
    'M10 14a4 4 0 0 0 6 0l4-4a4.3 4.3 0 0 0-6-6l-2 2m2 4a4 4 0 0 0-6 0l-4 4a4.3 4.3 0 0 0 6 6l2-2',
  billing: 'M3 5h18v14H3z M3 10h18 M6 15h4',
}
export function NavIcon({ id }: { id: string }) {
  return (
    <svg
      aria-hidden="true"
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[id]} />
    </svg>
  )
}
