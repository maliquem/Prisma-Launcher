/** Peças da aba Saves que a janela, as Configurações e a TV usam. */
import { useEffect, useRef, useState } from "react";
import { assetUrl } from "../../data/assets";
import { errorText } from "../../data/errors";
import { getLang, useT, type t as tr } from "../../data/i18n";
import { SaveError, SLOTS_MAX, SLOTS_MIN, steamModeOf, type SaveConfig, type SaveEmulator, type SaveGame, type SavesOverview, type SaveState, type SaveStamp } from "../../data/saves";
import { dayMonth, isoTime } from "../../data/sessions";
import type { GameSummary } from "../../data/types";
import { MinusIcon, PlusIcon } from "../../ui/icons";
import { formatBytes } from "../edit/game/tabs/Install";
import { normalize } from "../library";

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

/** O aviso sem o backup: sem Prisma, função desligada, Prisma sem o backup (ou de outro protocolo, contrato 5.5.5) ou sem conta. */
export function noBridgeText(o: Pick<SavesOverview, "bridge" | "oldPrisma">, t: Translate): { title: string; body: string; action: string } {
  if (o.bridge === "noLogin") return { title: t("saves.noLogin.title"), body: t("saves.noLogin.body"), action: t("saves.noLogin.open") };
  if (o.bridge === "disabled") return { title: t("saves.disabled.title"), body: t("saves.disabled.body"), action: t("saves.disabled.open") };
  const old = o.oldPrisma;
  if (!old) return { title: t("saves.noPrisma.title"), body: t("saves.noPrisma.body"), action: t("saves.noPrisma.download") };
  return {
    title: t("saves.oldPrisma.title"),
    body: t(old.mismatch ? "saves.oldPrisma.mismatch" : "saves.oldPrisma.body", { v: old.version }),
    action: t("saves.oldPrisma.download"),
  };
}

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

/** O save state mais novo veio de outra versão do emulador: o aviso; `null` quando não há o que avisar. */
export function stateFromText(e: Pick<SaveEmulator, "name" | "version" | "states" | "stateFrom">, t: Translate): string | null {
  const f = e.stateFrom;
  // Versão vazia (Launcher antigo do outro lado): sem como saber, não avisa.
  if (!e.states || !f || !f.version || !e.version || f.version === e.version) return null;
  return t("saves.emu.stateFrom", { emu: e.name, pc: f.pc, there: f.version, here: e.version });
}

/** A entrada da biblioteca de um jogo do backup: pelo id, ou pelo nome quando o Prisma não sabe o id. */
export function libLookup(games: GameSummary[]): (g: Pick<SaveGame, "gameId" | "name">) => GameSummary | undefined {
  const byId = new Map(games.map((x) => [x.id, x]));
  const byName = new Map(games.map((x) => [normalize(x.name), x]));
  return (g) => (g.gameId !== null ? byId.get(g.gameId) : byName.get(normalize(g.name)));
}

/** Os ids que as sessões usam para este jogo: a entrada e as lojas dela. */
export const libIds = (g?: GameSummary): number[] => (g ? [g.id, ...(g.stores ?? []).map((s) => s.id)] : []);

/** Seletor − n + do mock. Grava 600 ms depois do último clique, para cinco cliques virarem um pedido só. */
export function SlotsInput({ value, onCommit, id, disabled, "aria-label": label }: { value: number; onCommit(n: number): void; id?: string; disabled?: boolean; "aria-label"?: string }) {
  const t = useT();
  const [draft, setDraft] = useState<number | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const latest = useRef({ onCommit, value, pending: null as number | null });
  latest.current = { ...latest.current, onCommit, value };
  const flush = () => {
    clearTimeout(timer.current);
    const { pending, value: cur, onCommit: commit } = latest.current;
    latest.current.pending = null;
    if (pending !== null && pending !== cur) commit(pending);
  };
  // Saiu da tela antes dos 600 ms (fechou o diálogo): grava assim mesmo.
  useEffect(() => flush, []);
  const n = draft ?? value;
  const step = (d: number) => {
    const v = Math.min(SLOTS_MAX, Math.max(SLOTS_MIN, n + d));
    setDraft(v);
    latest.current.pending = v;
    clearTimeout(timer.current);
    timer.current = setTimeout(flush, 600);
  };
  // O rascunho sai quando o valor novo chega de fora, sem voltar ao antigo enquanto o pedido corre.
  useEffect(() => setDraft(null), [value]);
  return (
    <span className="sv-stepper" role="group" aria-label={label}>
      <button type="button" aria-label={t("saves.slots.less")} disabled={disabled || n <= SLOTS_MIN} onClick={() => step(-1)}>
        <MinusIcon />
      </button>
      <output id={id} aria-live="polite">{n}</output>
      <button type="button" aria-label={t("saves.slots.more")} disabled={disabled || n >= SLOTS_MAX} onClick={() => step(1)}>
        <PlusIcon />
      </button>
    </span>
  );
}

/** Usado pela TV e pela janela para a linha "Último backup". */
export function useLastText() {
  const t = useT();
  return (s: SaveStamp | null) => (s ? `${whenText(s.at, t)} · ${s.pc}` : t("saves.never"));
}
