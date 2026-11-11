import "./components.css";

const TONES = ["primary", "secondary", "tertiary"] as const;

function hash(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h;
}

/** Até duas iniciais (primeira letra das duas primeiras palavras). */
export function initials(name: string): string {
  const words = name.split(/[\s\-_:.]+/).filter((w) => /[\p{L}\p{N}]/u.test(w));
  const letters = words
    .slice(0, 2)
    .map((w) => Array.from(w.replace(/^[^\p{L}\p{N}]+/u, ""))[0] ?? "");
  return letters.join("").toUpperCase() || "?";
}

/** Capa gerada para jogo sem arte: fundo na cor de um dos papéis e as iniciais. */
export default function GeneratedCover({ name }: { name: string }) {
  const tone = TONES[hash(name) % TONES.length];
  return (
    <div className="generated-cover" data-tone={tone} data-testid="generated-cover">
      <span>{initials(name)}</span>
    </div>
  );
}
