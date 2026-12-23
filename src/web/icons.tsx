// Icone disegnate a mano su una griglia 24×24, tratto 1.8.
const PATHS = {
  sieve: 'M3 7a9 3 0 1 0 18 0A9 3 0 1 0 3 7M3 7l3 9c.6 1.8 3.1 3 6 3s5.4-1.2 6-3l3-9M8 9.6l1.4 9M16 9.6l-1.4 9M4.8 12.4c2 1 4.5 1.6 7.2 1.6s5.2-.6 7.2-1.6',
  list: 'M9 6h11M9 12h11M9 18h11M4 6h.5M4 12h.5M4 18h.5',
  board: 'M4 4h4.5v16H4zM10 4h4.5v10H10zM16 4h4.5v13H16z',
  report: 'M6 3h9l4 4v14H6zM15 3v4h4M9 12h7M9 16h7',
  sliders: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4',
  sources: 'M5 12a7 7 0 0 1 7 7M5 6a13 13 0 0 1 13 13M5.5 18.5h.5',
  search: 'M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13M15.5 15.5 20 20',
  refresh: 'M20 11a8 8 0 0 0-14.3-4M4 4v4h4M4 13a8 8 0 0 0 14.3 4M20 20v-4h-4',
  plus: 'M12 5v14M5 12h14',
  download: 'M12 4v11M7 10.5l5 5 5-5M5 20h14',
  command: 'M8 8h8v8H8zM8 8H6a2.5 2.5 0 1 1 2-2.5zM16 8V6a2.5 2.5 0 1 1 2.5 2zM16 16h2a2.5 2.5 0 1 1-2 2.5zM8 16v2a2.5 2.5 0 1 1-2.5-2z',
  keyboard: 'M3 6h18v12H3zM7 10h.5M11 10h.5M15 10h.5M8 14h8',
  flask: 'M9 3h6M10 3v6l-5.5 9.5A1.6 1.6 0 0 0 6 21h12a1.6 1.6 0 0 0 1.5-2.500L14 9V3M7.5 15h9',
  check: 'M5 12.5 10 17 19 7',
  cross: 'M6 6l12 12M18 6 6 18',
  question: 'M9 9a3 3 0 1 1 4 2.8c-.7.3-1 .9-1 1.7v.5M12 18h.01',
  dots: 'M5 12h.5M11.75 12h.5M18.5 12h.5',
  open: 'M14 4h6v6M20 4l-9 9M18 14v6H4V6h6',
  bookmark: 'M7 4h10v16l-5-4-5 4z',
  send: 'M4 12 20 4l-5 16-3.5-6.500zM11.5 13.5 20 4',
  clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M12 7v5l3.5 2',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5',
  grip: 'M9 6h.5M14.5 6h.5M9 12h.5M14.5 12h.5M9 18h.5M14.5 18h.5',
  up: 'M12 19V5M6 11l6-6 6 6',
  down: 'M12 5v14M6 13l6 6 6-6',
  wide: 'M3 6h18v12H3zM8 12h8M8 12l2.5-2.500M8 12l2.5 2.500M16 12l-2.5-2.500M16 12l-2.5 2.5',
  narrow: 'M7 6h10v12H7zM2 12h3M19 12h3',
  eye: 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12M12 9.500a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5',
  hide: 'M4 4l16 16M9.5 6a9 9 0 0 1 2.5-.5c6 0 9.5 6.5 9.5 6.500a17 17 0 0 1-2.5 3.200M6.5 7.500A17 17 0 0 0 2.5 12S6 18.5 12 18.500a9 9 0 0 0 4-.9',
  chevronUp: 'M6 15l6-6 6 6',
  chevronDown: 'M6 9l6 6 6-6',
  layout: 'M4 4h16v7H4zM4 14h7v6H4zM14 14h6v6h-6z',
  rows: 'M4 5h16M4 10h16M4 15h16M4 20h16',
  rowsWide: 'M4 6h16M4 12h16M4 18h16',
  sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.500M17.5 17.5 19 19M5 19l1.5-1.500M17.5 6.5 19 5',
  moon: 'M20 14.500A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5',
  auto: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M12 3v18M12 7h6M12 12h9M12 17h6',
  undo: 'M9 7 4 12l5 5M4 12h11a5 5 0 0 1 0 10',
  apply: 'M4 12.5 9 17l11-11M4 21h16',
  train: 'M7 3h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2M5 11h14M9 14h.5M14.5 14h.5M8 21l2-4M16 21l-2-4',
  pin: 'M12 21s7-6.200 7-11.500a7 7 0 0 0-14 0C5 14.800 12 21 12 21M12 7.500a2 2 0 1 0 0 4 2 2 0 0 0 0-4',
} as const;
export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" focusable="false" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d={PATHS[name]} />
    </svg>
  );
}
