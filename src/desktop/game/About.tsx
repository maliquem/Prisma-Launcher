import { useMemo } from "react";
import { openExternal } from "../../data/api";
import { useT } from "../../data/i18n";
import type { GameDetail, GameEdit } from "../../data/types";
import { descriptionHtml } from "../edit/game/sanitize";
import { eff } from "../edit/game/useEditDraft";
import { termList } from "./DataBlock";
import SectionTitle from "./SectionTitle";

export default function About({ game, edit }: { game: GameDetail; edit?: GameEdit }) {
  const t = useT();
  const text = (edit ? eff(edit.general.description) : game.text.description)?.trim();
  const html = useMemo(() => (text ? descriptionHtml(text) : ""), [text]);
  const chips = [...termList(edit, "features"), ...termList(edit, "categories")];
  if (!text && chips.length === 0) return null;
  return (
    <section>
      <SectionTitle n="03">{t("section.about")}</SectionTitle>
      {text && (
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
      )}
      {chips.length > 0 && (
        <div className="data-tags about-chips" aria-label={t("data.features")}>
          {chips.map((c) => (
            <span key={c} className="data-tag mono">
              {c}
            </span>
          ))}
        </div>
      )}
    </section>
  );
}
