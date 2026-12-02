import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import * as api from "../../data/api";
import { errorText } from "../../data/errors";
import { useT } from "../../data/i18n";
import { keys } from "../../data/keys";
import { markOnce, OVERLAY_WARNED_KEY, steamRestartOverlayOff, useOverlayGame } from "../../data/overlay";
import { useGame, usePrisma, usePrismaOptions, useSetting } from "../../data/queries";
import { buttonNames, glyphKind, GLYPHS_KEY } from "../../tv/glyphs";
import Button from "../../ui/Button";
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
  const steam = useGame(gameId).data?.source === "steam";
  // Reiniciar a Steam derruba downloads: o primeiro clique só pede a confirmação.
  const [armed, setArmed] = useState(false);
  const [busy, setBusy] = useState(false);
  // Na janela não há controle em uso: o automático mostra o do Xbox.
  const kind = glyphKind(useSetting(GLYPHS_KEY, "auto").value, "xbox");

  async function restartSteam() {
    setBusy(true);
    try {
      const why = await steamRestartOverlayOff(gameId);
      toast.show(t(why ? `overlay.steamRestart.${why}` : "overlay.steamRestart.done"), why ? { tone: "error" } : undefined);
    } catch (e) {
      toast.show(errorText(e), { tone: "error" });
    } finally {
      setBusy(false);
      setArmed(false);
    }
  }

  async function set(on: boolean, fsz = false) {
    try {
      await ov.set(on);
      if (fsz) {
        await api.prismaSet(gameId, { key: "game", value: { fullscreenizer: true } });
        void qc.invalidateQueries({ queryKey: [...keys.prismaOptions, gameId] });
      }
      if (on && !(await markOnce(OVERLAY_WARNED_KEY, gameId))) toast.show(t("overlay.warnWindow"));
    } catch (e) {
      toast.show(errorText(e), { tone: "error" });
    }
  }

  return (
    <div className="prisma-bar overlay-bar" data-testid="overlay-toggle">
      <Button
        variant="outline"
        size="sm"
        role="switch"
        aria-checked={ov.on}
        disabled={ov.everywhere}
        className="prisma-btn prisma-switch"
        title={
          ov.everywhere
            ? t("settings.overlay.lockedHint")
            : t("overlay.gameToggleHint", buttonNames(kind, t("common.guide")))
        }
        onClick={() => void set(!ov.on)}
      >
        <span className="pswitch-label">{t("overlay.gameToggle")}</span>
        <span className="pswitch-knob" aria-hidden />
      </Button>
      {canFsz && (
        <>
          <span className="pmenu-note">{t("overlay.warnFullscreenizer")}</span>
          <Button size="sm" className="pmenu-action" onClick={() => void set(true, true)}>
            {t("overlay.bothOn")}
          </Button>
        </>
      )}
      {ov.on && ov.dx9 && <span className="pmenu-note">{t("overlay.warnDx9")}</span>}
      {ov.on && steam && !ov.everywhere &&
        (armed ? (
          <>
            <span className="pmenu-note">{t("overlay.steamRestart.ask")}</span>
            <Button size="sm" className="pmenu-action" disabled={busy} onClick={() => void restartSteam()}>
              {t(busy ? "overlay.steamRestart.busy" : "overlay.steamRestart.confirm")}
            </Button>
            {!busy && (
              <Button size="sm" className="pmenu-action" onClick={() => setArmed(false)}>
                {t("common.cancel")}
              </Button>
            )}
          </>
        ) : (
          <Button
            size="sm"
            className="pmenu-action"
            title={t("overlay.steamRestart.hint")}
            onClick={() => setArmed(true)}
          >
            {t("overlay.steamRestart.button")}
          </Button>
        ))}
    </div>
  );
}
