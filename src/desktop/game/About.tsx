import { useMemo } from "react";
import { openExternal } from "../../data/api";
import { useT } from "../../data/i18n";
import type { GameDetail } from "../../data/types";
import { descriptionHtml } from "../edit/game/sanitize";
import SectionTitle from "./SectionTitle";

export default function About({ game }: { game: GameDetail }) {
  const t = useT();
  const text = game.text.description?.trim();
  const html = useMemo(() => (text ? descriptionHtml(text) : ""), [text]);
  if (!text) return null;
  return (
    <section>
      <SectionTitle n="02">{t("section.about")}</SectionTitle>
      <div
        className="about-text"
        // Saneado por lista de permissões (spec §8); links vão para o navegador do sistema.
        dangerouslySetInnerHTML={{ __html: html }}
        onClick={(e) => {
          const a = (e.target as Element).closest("a");
          if (!a) return;
          e.preventDefault();
          void openExternal(a.href);
        }}
      />
    </section>
  );
}
