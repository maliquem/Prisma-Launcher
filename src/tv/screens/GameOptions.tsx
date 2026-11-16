import { useQueryClient } from "@tanstack/react-query";
import * as api from "../../data/api";
import { errorText } from "../../data/errors";
import { useT } from "../../data/i18n";
import { keys } from "../../data/keys";
import { usePrisma, usePrismaOptions } from "../../data/queries";
import type { FpsLimit, GameOption, GameOptions as Opts, PrismaOptions } from "../../data/types";
import { useToast } from "../../ui/Toast";
import { OptionRow } from "../ui/OptionRow";

const FPS = ["off", "auto", "30", "60", "120", "144"];
const VOLUMES = ["none", "40", "60", "80", "100"];

const fpsValue = (f: FpsLimit) => (typeof f === "string" ? f : String(f.manual));
const fpsParse = (v: string): FpsLimit => (v === "off" || v === "auto" ? v : { manual: Number(v) });
const hdrValue = (v: boolean | null) => (v === null ? "win" : v ? "on" : "off");

/** Valores enquanto o Prisma não responde ou não está ligado; as linhas ficam desativadas. */
const EMPTY: Pick<Opts, "meter" | "fpsLimit" | "autoHdr" | "hdrOnLaunch" | "fullscreenizer" | "optimize" | "volume" | "audioOut" | "audioOutId"> = {
  meter: "off",
  fpsLimit: "off",
  autoHdr: null,
  hdrOnLaunch: false,
  fullscreenizer: false,
  optimize: false,
  volume: null,
  audioOut: [],
  audioOutId: "",
};

/** Opções do Prisma para este jogo, as mesmas da barra do desktop, como linhas de controle. */
export function GameOptions({ gameId }: { gameId: number }) {
  const t = useT();
  const toast = useToast();
  const qc = useQueryClient();
  const prisma = usePrisma().data;
  const connected = !!prisma?.connected;
  const opts = usePrismaOptions(gameId, connected).data;
  const g = opts?.game ?? null;
  const v = g ?? EMPTY;
  const off = !g;
  const note = !connected
    ? t("tv.options.needsPrisma")
    : opts && !g
      ? opts.exeKnown
        ? t("prisma.needsUpdate")
        : t("prisma.needsExe")
      : null;

  const qk = [...keys.prismaOptions, gameId];
  async function set(value: GameOption, patch: Partial<Opts>) {
    if (off) return;
    // O valor aparece na hora; a releitura confirma o que o Prisma guardou.
    qc.setQueryData<PrismaOptions>(qk, (o) => (o?.game ? { ...o, game: { ...o.game, ...patch } } : o));
    try {
      await api.prismaSet(gameId, { key: "game", value });
    } catch (e) {
      toast.show(errorText(e), { tone: "error" });
    } finally {
      void qc.invalidateQueries({ queryKey: qk });
    }
  }

  const fpsOpts = FPS.map((x) => ({
    value: x,
    label: x === "off" ? t("prisma.off") : x === "auto" ? t("prisma.fpsAuto") : `${x} FPS`,
  }));
  const volOpts = VOLUMES.map((x) => ({ value: x, label: x === "none" ? t("tv.opt.noVolume") : `${x}%` }));

  return (
    <div className="tv-panel tv-opts">
      {note && <p className="tv-note">{note}</p>}
      <OptionRow
        kind="cycle"
        label={t("tv.opt.meter")}
        disabled={off}
        value={v.meter}
        options={[
          { value: "off", label: t("prisma.off") },
          { value: "compact", label: t("prisma.compact") },
          { value: "full", label: t("prisma.full") },
        ]}
        onChange={(x) => void set({ meter: x as Opts["meter"] }, { meter: x as Opts["meter"] })}
      />
      <OptionRow
        kind="cycle"
        label={t("prisma.fpsLimit")}
        disabled={off}
        value={fpsValue(v.fpsLimit)}
        options={fpsOpts}
        onChange={(x) => void set({ fps_limit: fpsParse(x) }, { fpsLimit: fpsParse(x) })}
      />
      <OptionRow
        kind="cycle"
        label={t("prisma.autoHdr")}
        disabled={off}
        value={hdrValue(v.autoHdr)}
        options={[
          { value: "win", label: t("prisma.autoHdrWindows") },
          { value: "on", label: t("prisma.on") },
          { value: "off", label: t("prisma.off") },
        ]}
        onChange={(x) => {
          const h = x === "win" ? null : x === "on";
          void set({ auto_hdr: h }, { autoHdr: h });
        }}
      />
      <OptionRow
        kind="toggle"
        label={t("prisma.hdrOnLaunch")}
        disabled={off}
        value={v.hdrOnLaunch}
        onChange={(x) => void set({ hdr_on_launch: x }, { hdrOnLaunch: x })}
      />
      <OptionRow
        kind="toggle"
        label={t("tv.opt.fullscreenizer")}
        hint={t("tv.opt.fullscreenizerHint")}
        disabled={off}
        value={v.fullscreenizer}
        onChange={(x) => void set({ fullscreenizer: x }, { fullscreenizer: x })}
      />
      <OptionRow
        kind="toggle"
        label={t("tv.opt.optimize")}
        hint={t("tv.opt.optimizeHint")}
        disabled={off}
        value={v.optimize}
        onChange={(x) => void set({ optimize: x }, { optimize: x })}
      />
      <OptionRow
        kind="cycle"
        label={t("prisma.gameVolume")}
        disabled={off}
        value={v.volume === null ? "none" : String(v.volume)}
        options={volOpts}
        onChange={(x) => {
          const n = x === "none" ? null : Number(x);
          void set({ volume: n }, { volume: n });
        }}
      />
      {v.audioOut.length > 0 && (
        <OptionRow
          kind="cycle"
          label={t("tv.opt.audioOut")}
          disabled={off}
          value={v.audioOutId}
          options={v.audioOut.map((d) => ({ value: d.id, label: d.name }))}
          onChange={(x) => void set({ audio_out: x }, { audioOutId: x })}
        />
      )}
    </div>
  );
}
