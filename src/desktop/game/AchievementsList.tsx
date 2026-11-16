import { useState } from "react";
import { useT } from "../../data/i18n";
import type { AchievementView } from "../../data/types";
import DialogFrame from "../edit/DialogFrame";
import { AchievementRow } from "./AchievementParts";

type Filter = "all" | "unlocked" | "locked";

/** Lista completa de conquistas num diálogo, com filtro desbloqueadas/bloqueadas. */
export default function AchievementsList({
  items,
  onClose,
}: {
  items: AchievementView[];
  onClose: () => void;
}) {
  const t = useT();
  return (
    <DialogFrame title={t("section.achievements")} onClose={onClose} wide>
      <FilteredAchievements items={items} />
    </DialogFrame>
  );
}

/** Filtro todas/desbloqueadas/bloqueadas e a lista; usado no diálogo e na aba Conquistas. */
export function FilteredAchievements({ items }: { items: AchievementView[] }) {
  const t = useT();
  const [filter, setFilter] = useState<Filter>("all");
  const shown = items.filter(
    (a) =>
      filter === "all" || (filter === "unlocked") === (a.unlockedAt !== null),
  );
  const filters: [Filter, string][] = [
    ["all", t("achievements.all")],
    ["unlocked", t("achievements.unlocked")],
    ["locked", t("achievements.locked")],
  ];
  return (
    <>
    <div
      className="ach-filters"
      role="group"
      aria-label={t("achievements.filter")}
    >
      {filters.map(([k, label]) => (
        <button
          key={k}
          type="button"
          className="ach-filter mono"
          aria-pressed={filter === k}
          onClick={() => setFilter(k)}
        >
          {label}
        </button>
      ))}
    </div>
    <ul className="ach-list">
      {shown.map((a) => (
        <AchievementRow key={a.apiName} a={a} />
      ))}
    </ul>
    </>
  );
}
