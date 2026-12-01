import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import * as api from "../data/api";
import { errorText } from "../data/errors";
import { useT } from "../data/i18n";
import { keys } from "../data/keys";
import { usePrisma, usePrismaControllers } from "../data/queries";
import type { ControllerInfo, PrismaSet } from "../data/types";
import { BoltIcon, PadIcon } from "./icons";
import { useToast } from "./Toast";

export function formatControllerText(p: ControllerInfo): string {
  const link = p.link.toLowerCase() === "bluetooth" ? "BT" : "USB";
  const parts = [link];
  if (p.battery != null) parts.push(`${p.battery}%`);
  if (p.rateHz != null) parts.push(`${p.rateHz} Hz`);
  return parts.join(" · ");
}

/** Bateria, conexão e Hz dos controles ao vivo no cabeçalho da TV e do Overlay. */
export function ControllersHud({ className, active = true }: { className?: string; active?: boolean }) {
  const t = useT();
  const prisma = usePrisma().data;
  const enabled = !!prisma?.connected && prisma.caps.includes("controllers") && active;
  const pads = usePrismaControllers(enabled, active ? 4000 : false).data?.pads ?? [];
  if (!enabled || pads.length === 0) return null;
  const shown = pads.slice(0, 2);
  const extra = pads.length - shown.length;
  return (
    <div className={className ? `pad-hud ${className}` : "pad-hud"} role="status" aria-label={t("prisma.controllersLabel")}>
      {shown.map((p, i) => {
        const text = formatControllerText(p);
        const label = `${p.name} — ${text}${p.charging ? ` (${t("prisma.padCharging")})` : ""}`;
        return (
          <span key={`${p.name}-${p.link}-${i}`} className="pad-chip" title={label} aria-label={label}>
            <PadIcon />
            <span>{text}</span>
            {p.charging && (
              <span className="pad-chg" aria-hidden>
                <BoltIcon />
              </span>
            )}
          </span>
        );
      })}
      {extra > 0 && <span className="pad-chip pad-more">+{extra}</span>}
    </div>
  );
}

/** Alternâncias rápidas de controle (mapeamento, pausa, ponte Xbox e teclado virtual) quando anunciadas. */
export function useControllerToggles(caps: readonly string[], connected: boolean, gameId: number | null) {
  const toast = useToast();
  const qc = useQueryClient();
  const has = (c: string) => connected && caps.includes(c);
  const canMap = has("controllers.mapping");
  const canBridge = has("controllers.bridge");
  const canKeyboard = has("controllers.keyboard");
  const ctrl = usePrismaControllers(connected && (has("controllers") || canMap || canBridge), connected ? 5000 : false).data;
  const [bridgeOverride, setBridgeOverride] = useState<boolean | null>(null);
  const [kbOn, setKbOn] = useState<boolean | null>(null);

  useEffect(() => {
    if (!connected) {
      setBridgeOverride(null);
      setKbOn(null);
    }
  }, [connected]);

  const padBridge = ctrl?.pad?.bridge;
  useEffect(() => {
    if (padBridge !== undefined) setBridgeOverride(null);
  }, [padBridge]);

  const bridgeOn = bridgeOverride ?? ctrl?.pad?.bridge ?? null;

  async function apply(change: PrismaSet) {
    try {
      const r = await api.prismaSet(gameId, change);
      if (change.key === "pad_bridge" && r?.on != null) setBridgeOverride(r.on);
      if (change.key === "keyboard" && r?.on != null) setKbOn(r.on);
      return r;
    } catch (e) {
      toast.show(errorText(e), { tone: "error" });
      return null;
    } finally {
      void qc.invalidateQueries({ queryKey: keys.prismaControllers });
      void qc.invalidateQueries({ queryKey: keys.prismaOptions });
    }
  }

  return {
    pad: ctrl?.pad ?? null,
    canMap,
    canBridge,
    canKeyboard,
    bridgeOn,
    kbOn,
    apply,
  };
}
