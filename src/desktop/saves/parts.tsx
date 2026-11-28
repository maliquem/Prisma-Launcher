/** Peças da aba Saves que a janela, as Configurações e a TV usam. */
import { useState } from "react";
import { assetUrl } from "../../data/assets";
import { errorText } from "../../data/errors";
import { getLang, useT, type t as tr } from "../../data/i18n";
import { SaveError, SLOTS_MAX, SLOTS_MIN, steamModeOf, type SaveConfig, type SaveGame, type SavesOverview, type SaveState, type SaveStamp } from "../../data/saves";
import { dayMonth, isoTime } from "../../data/sessions";
import type { GameSummary } from "../../data/types";
import { formatBytes } from "../edit/game/tabs/Install";

export type Translate = typeof tr;

/** "hoje", "ontem" ou "27 nov", e a hora. */
export function when(at: number, t: Translate, now = Date.now() / 1000): { day: string; time: string } {
  const d0 = new Date(now * 1000);
  d0.setHours(0, 0, 0, 0);
  const days = Math.ceil((d0.getTime() / 1000 - at) / 86400);
  const day = days <= 0 ? t("format.today") : days === 1 ? t("format.yesterday") : dayMonth(at, getLang()).replace(/\.$/, "");
  return { day, time: isoTime(at) };
}

/** "hoje, 21:42". */
export const whenText = (at: number, t: Translate) => {
  const w = when(at, t);
  return `${w.day}, ${w.time}`;
};

export const mb = (bytes: number) => formatBytes(bytes);

/** A falha de um pedido de saves, em texto da tela. */
export const saveErrorText = (e: unknown, t: Translate) =>
  e instanceof SaveError ? t(`saves.fail.${e.code}`) : errorText(e, t);

/** O texto do chip de estado de um jogo. */
export function stateText(g: Pick<SaveGame, "state" | "remote">, t: Translate): string {
  return g.state === "newer" ? t("saves.state.newer", { pc: g.remote?.pc ?? "" }) : t(`saves.state.${g.state}`);
}

/** Estado: bolinha + texto (nunca só a cor). */
export function StateChip({ state, text }: { state: SaveState | "off" | "err"; text: string }) {
  return (
    <span className="sv-st" data-s={state}>
      <i aria-hidden />
      {text}
    </span>
  );
}

/** Ícone do jogo: o da biblioteca, ou a inicial. */
export function GameIcon({ game, name }: { game?: GameSummary; name: string }) {
  const src = game ? assetUrl(game.iconThumb ?? game.coverThumb) : null;
  return (
    <span className="sv-ic" aria-hidden>
      {src ? <img src={src} alt="" draggable={false} /> : name.slice(0, 1)}
    </span>
  );
}

/** A frase do Steam Cloud nas configurações do jogo (só jogos da Steam). */
export function cloudText(g: SaveGame, c: Pick<SaveConfig, "steamMode">, t: Translate): string {
  const off = g.steamCloudOffAt;
  if (steamModeOf(g, c) === "together") return t(off === null ? "saves.cfg.cloudOn" : "saves.cfg.cloudPending");
  if (off === null) return t("saves.cfg.cloudOffSoon");
  return t("saves.cfg.cloudOff", { date: dayMonth(off, getLang()).replace(/\.$/, "") });
}

/** A etiqueta curta do Steam Cloud no cabeçalho do jogo; `null` fora da Steam. */
export function cloudMeta(g: SaveGame, c: Pick<SaveConfig, "steamMode">, t: Translate): string | null {
  const m = steamModeOf(g, c);
  if (m === null) return null;
  if (m === "launcherOnly") return t("saves.meta.cloudOff");
  return t(g.steamCloudOffAt === null ? "saves.meta.cloudOn" : "saves.meta.cloudPending");
}

/**
 * O aviso de backup desligado. Jogo da Steam com o Steam Cloud desligado: o Prisma religa (trabalho `Align`);
 * com a Steam aberta, isso fica para quando ela fechar.
 */
export function offDoneText(g: SaveGame, o: Pick<SavesOverview, "config" | "steamRunning">, t: Translate): string {
  const cloudOff = steamModeOf(g, o.config) === "launcherOnly" || g.steamCloudOffAt !== null;
  return t(cloudOff && o.steamRunning ? "saves.cfg.offDoneSteam" : "saves.cfg.offDone", { game: g.name });
}

/** Campo de slots: guarda ao sair do campo ou no Enter, não a cada tecla. */
export function SlotsInput({ value, onCommit, ...rest }: { value: number; onCommit(n: number): void; id?: string; disabled?: boolean; "aria-label"?: string }) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft === null) return;
    setDraft(null);
    const v = Math.round(Number(draft));
    if (!Number.isFinite(v)) return;
    const n = Math.min(SLOTS_MAX, Math.max(SLOTS_MIN, v));
    if (n !== value) onCommit(n);
  };
  return (
    <input
      {...rest}
      className="field set-num"
      type="number"
      min={SLOTS_MIN}
      max={SLOTS_MAX}
      value={draft ?? String(value)}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === "Enter" && commit()}
    />
  );
}

/** Usado pela TV e pela janela para a linha "Último backup". */
export function useLastText() {
  const t = useT();
  return (s: SaveStamp | null) => (s ? `${whenText(s.at, t)} · ${s.pc}` : t("saves.never"));
}
