import { useT } from "../../data/i18n";
import type { GameDetail } from "../../data/types";
import SectionTitle from "./SectionTitle";

export default function About({ game }: { game: GameDetail }) {
  const t = useT();
  const text = game.text.description?.trim();
  return (
    <section>
      <SectionTitle n="02">{t("section.about")}</SectionTitle>
      {text ? (
        <p className="about-text">{text}</p>
      ) : (
        <p className="about-text about-empty">{t("about.empty")}</p>
      )}
    </section>
  );
}
