import { useState } from "react";
import { useT } from "../../../../data/i18n";
import { useRaSetGame } from "../../../../data/queries";
import type { RaMatch } from "../../../../data/types";
import Segmented from "../../../../ui/Segmented";
import { RaGameRow } from "../../../game/RaPicker";
import RaPicker from "../../../game/RaPicker";
import "../../../game/ra.css";

type Mode = "auto" | "off" | "pick";

/** O jogo do RetroAchievements deste jogo: automático, sem conquistas ou escolhido a dedo (vale na hora). */
export default function Achievements({
  id,
  match,
  onError,
}: {
  id: number;
  match: RaMatch;
  onError(e: unknown): void;
}) {
  const t = useT();
  const set = useRaSetGame();
  const [picking, setPicking] = useState(false);
  const mode: Mode = match.state === "excluded" ? "off" : match.method === "manual" ? "pick" : "auto";
  const apply = (raId: number | null) => set.mutate({ id, raId }, { onError });

  return (
    <div className="ra-edit">
      <Segmented<Mode>
        label={t("ra.mode.label")}
        value={mode}
        options={[
          { value: "auto", label: t("ra.mode.auto") },
          { value: "off", label: t("ra.mode.off") },
          { value: "pick", label: t("ra.mode.pick") },
        ]}
        onChange={(m) => {
          if (set.isPending) return;
          if (m === "auto") apply(null);
          else if (m === "off") apply(0);
          else setPicking(true);
        }}
      />
      <div className="ra-current" aria-live="polite">
        {match.game ? (
          <>
            <RaGameRow g={match.game} />
            <p className="dialog-note">
              {match.console ? `${match.console} · ` : ""}
              {match.method ? t(`ra.via.${match.method}`) : ""}
            </p>
          </>
        ) : (
          <p className="dialog-note">
            {match.state === "excluded"
              ? t("ra.edit.excluded")
              : match.state === "ambiguous"
                ? t("ra.ambiguous")
                : t("ra.notFound")}
          </p>
        )}
        <p className="dialog-note">{t("ra.edit.instant")}</p>
      </div>
      {picking && (
        <RaPicker
          id={id}
          onClose={() => setPicking(false)}
          onPick={(raId) => {
            setPicking(false);
            apply(raId);
          }}
        />
      )}
    </div>
  );
}
