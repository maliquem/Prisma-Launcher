import type { ReactNode } from "react";
import { useT } from "../../data/i18n";
import type { GameDetail, MetadataState } from "../../data/types";
import SectionTitle from "./SectionTitle";

const META_KEY: Record<MetadataState, string> = {
  done: "data.metaDone",
  needs_confirm: "data.metaNeedsConfirm",
  pending: "data.metaPending",
  none: "data.metaNone",
};

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="data-row">
      <dt className="mono">{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

/**
 * `03 DADOS`. O núcleo não informa o provedor por campo, só o estado de confirmação;
 * por isso "metadados" mostra só esse estado.
 */
export default function DataBlock({ game }: { game: GameDetail }) {
  const t = useT();
  const dash = "—";
  const tone =
    game.metadataState === "done"
      ? "secondary"
      : game.metadataState === "needs_confirm"
        ? "tertiary"
        : "dim";
  return (
    <section>
      <SectionTitle n="03">{t("section.data")}</SectionTitle>
      <dl className="data-list">
        <Row label={t("data.studio")}>{game.text.developer || dash}</Row>
        <Row label={t("data.release")}>{game.text.release_date || dash}</Row>
        <Row label={t("data.source")}>
          <span className="mono">{t(`source.${game.source}`)}</span>
        </Row>
        <Row label={t("data.metadata")}>
          <span className="mono data-meta" data-tone={tone}>
            {t(META_KEY[game.metadataState])}
          </span>
        </Row>
        <Row label={t("data.tags")}>
          {game.tags.length === 0 ? (
            dash
          ) : (
            <span className="data-tags">
              {game.tags.map((tag) => (
                <span key={tag} className="data-tag mono">
                  {tag}
                </span>
              ))}
            </span>
          )}
        </Row>
        <Row label={t("data.folder")}>
          <span className="data-folder" title={game.installDir}>
            {game.installDir || dash}
          </span>
        </Row>
      </dl>
    </section>
  );
}
