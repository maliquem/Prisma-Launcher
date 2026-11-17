import { useQueryClient } from "@tanstack/react-query";
import * as api from "../../data/api";
import { errorText } from "../../data/errors";
import { useT } from "../../data/i18n";
import { keys } from "../../data/keys";
import { markOnce, OVERLAY_WARNED_KEY, useOverlayGame } from "../../data/overlay";
import { usePrisma, usePrismaOptions } from "../../data/queries";
import { useToast } from "../../ui/Toast";

/**
 * Overlay do launcher para este jogo (Plano 11), com os avisos: janela ou janela sem bordas (uma
 * vez, ao ligar), DirectX 9 e, com o Prisma, ligar o Fullscreenizer junto.
 */
export default function OverlayToggle({ gameId }: { gameId: number }) {
  const t = useT();
  const toast = useToast();
  const qc = useQueryClient();
  const ov = useOverlayGame(gameId);
  const prisma = usePrisma().data;
  const connected = !!prisma?.connected;
  const g = usePrismaOptions(gameId, connected).data?.game ?? null;
  const canFsz = !!g && !!prisma?.caps.includes("fullscreenizer") && !g.fullscreenizer;

  async function set(on: boolean, fsz = false) {
    try {
      await ov.set(on);
      if (fsz) {
        await api.prismaSet(gameId, { key: "game", value: { fullscreenizer: true } });
        void qc.invalidateQueries({ queryKey: keys.prismaOptions });
      }
      if (on && !(await markOnce(OVERLAY_WARNED_KEY, gameId))) toast.show(t("overlay.warnWindow"));
    } catch (e) {
      toast.show(errorText(e), { tone: "error" });
    }
  }

  return (
    <div className="prisma-bar overlay-bar" data-testid="overlay-toggle">
      <button
        type="button"
        role="switch"
        aria-checked={ov.on}
        className="prisma-btn prisma-switch"
        title={t("overlay.gameToggleHint")}
        onClick={() => void set(!ov.on)}
      >
        <span className="pswitch-label">{t("overlay.gameToggle")}</span>
        <span className="pswitch-knob" aria-hidden />
      </button>
      {canFsz && (
        <>
          <span className="pmenu-note">{t("overlay.warnFullscreenizer")}</span>
          <button type="button" className="pmenu-action" onClick={() => void set(true, true)}>
            {t("overlay.bothOn")}
          </button>
        </>
      )}
      {ov.on && ov.dx9 && <span className="pmenu-note">{t("overlay.warnDx9")}</span>}
    </div>
  );
}
