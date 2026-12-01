import "./components.css";

/** Ícones de traço das abas (desktop e tela cheia) e do menu Start (viewBox 24). */
const PATHS = {
  home: "M4 11 12 4l8 7v8.5a.5.5 0 0 1-.5.5H15v-6H9v6H4.5a.5.5 0 0 1-.5-.5z",
  add: "M12 5v14M5 12h14",
  search: "M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM15.5 15.5 20 20",
  library: "M4 5h4v14H4zM10 5h4v14h-4zM16.2 5.6l3.8-.9 3 13.6-3.8.9z",
  collections: "M4 8h16v11H4zM6 5h12M8 2.5h8",
  achievements: "M8 4h8v5a4 4 0 0 1-8 0zM8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8.5 20h7M10 17h4v3h-4z",
  sessions: "M4 20h16M7 20v-6M12 20V5M17 20v-9",
  saves: "M6.75 17.25H6a4.5 4.5 0 0 1-.45-9 6 6 0 0 1 11.4-1.5A4.5 4.5 0 0 1 18 17.25h-.75M12 20.25v-9M8.7 14.25 12 10.95l3.3 3.3",
  captures: "M4 8h3l1.5-2.5h7L17 8h3v11H4zM12 16.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z",
  friends: "M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20a6.5 6.5 0 0 1 13 0M16 4.3a3.5 3.5 0 0 1 0 6.4M18 13.6a6.5 6.5 0 0 1 3.5 6.4",
  settings:
    "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1",
  recent: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3.5 2",
  favorites: "M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z",
  desktop: "M3 5h18v11H3zM8.5 20h7M12 16v4",
  quit: "M12 3v8M6.6 6.6a7.5 7.5 0 1 0 10.8 0",
} as const;

export type NavIconName = keyof typeof PATHS;

export function NavIcon({ name }: { name: NavIconName }) {
  return (
    <svg className="nav-ic" viewBox="0 0 24 24" aria-hidden>
      <path d={PATHS[name]} />
    </svg>
  );
}
