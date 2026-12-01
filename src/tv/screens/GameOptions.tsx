import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import * as api from "../../data/api";
import { errorText } from "../../data/errors";
import { useT } from "../../data/i18n";
import { keys } from "../../data/keys";
import { useGame, usePrisma, usePrismaOptions } from "../../data/queries";
import { fpsParse, fpsValue } from "../../data/format";
import type { GameOption, GameOptions as Opts, HdrMode, PrismaOptions, PrismaSet, ReplayResolution, ShareMode } from "../../data/types";
import {
  autoHdrOptions,
  autoHdrParse,
  autoHdrValue,
  deviceOptions,
  eqOptions,
  fpsCycleOptions,
  hasCap,
  hdrModes,
  nativeOptions,
  nativeParse,
  nativeValue,
  padProfileOptions,
  powerPlanOptions,
  presetOptions,
  replayRangeOptions,
  replayResolutionOptions,
  replaySecsOptions,
  replayTargetOptions,
  volumeCycleOptions,
} from "../../data/prismaOptions";
import { enableGameOptions, useHdrInfo } from "../../desktop/game/PrismaBar";
import { useToast } from "../../ui/Toast";
import { buttonNames } from "../glyphs";
import { usePadKind } from "../input/useInput";
import { OptionRow } from "../ui/OptionRow";
import { ActionRow } from "../ui/Rows";
import { markOnce, OVERLAY_WARNED_KEY, steamRestartOverlayOff, useOverlayGame } from "../../data/overlay";

/** Valores enquanto o Prisma não responde ou não está ligado; as linhas ficam desativadas. */
const EMPTY: Pick<
  Opts,
  | "meter"
  | "fpsLimit"
  | "autoHdr"
  | "hdrOnLaunch"
  | "hdrMode"
  | "nativeHdr"
  | "shaders"
  | "shaderPreset"
  | "shaderPresets"
  | "fullscreenizer"
  | "optimize"
  | "volume"
  | "audioOut"
  | "audioOutId"
  | "audioIn"
  | "audioInId"
  | "eqProfile"
  | "eqProfiles"
  | "replay"
> = {
  meter: "off",
  fpsLimit: "off",
  autoHdr: null,
  hdrOnLaunch: false,
  hdrMode: "default",
  nativeHdr: null,
  shaders: false,
  shaderPreset: "",
  shaderPresets: [],
  fullscreenizer: false,
  optimize: false,
  volume: null,
  audioOut: [],
  audioOutId: "",
  audioIn: [],
  audioInId: "",
  eqProfile: "",
  eqProfiles: [],
  replay: { on: false, secs: 30, target: "screen", resolution: "native", hdr: false },
};

/** Linha só de leitura: o que o launcher sabe mas não muda daqui. O foco passa direto. */
function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="tv-info">
      {label}
      <b>{value}</b>
    </div>
  );
}

/**
 * Jogo cujo exe o launcher não conhece (aberto pela Steam e nunca visto rodando): as opções ficam
 * desligadas até ela habilitar. Como no desktop: o exe sai da pasta do jogo; com mais de um, ela escolhe.
 */
function Enable({ gameId, onDone }: { gameId: number; onDone(): void }) {
  const t = useT();
  const toast = useToast();
  const [list, setList] = useState<string[] | null>(null);
  const [pick, setPick] = useState("");
  const [busy, setBusy] = useState(false);
  const file = (p: string) => p.split(/[\/]/).pop() ?? p;

  async function run(f: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    try {
      await f();
    } catch (e) {
      toast.show(errorText(e), { tone: "error" });
    } finally {
      setBusy(false);
    }
  }
  const enable = (exe: string) => run(async () => {
    await enableGameOptions(gameId, exe);
    onDone();
  });
  const start = () => run(async () => {
    const found = await api.prismaExeCandidates(gameId);
    if (found.length === 1) {
      await enableGameOptions(gameId, found[0]);
      return onDone();
    }
    setList(found);
    setPick(found[0] ?? "");
  });

  if (list?.length === 0) return <p className="tv-note">{t("prisma.enableNone")}</p>;
  return (
    <>
      {list && (
        <OptionRow
          kind="cycle"
          label={t("prisma.enablePick")}
          value={pick}
          options={list.map((p) => ({ value: p, label: file(p) }))}
          onChange={setPick}
        />
      )}
      <ActionRow
        label={t("prisma.enable")}
        hint={list ? undefined : t("prisma.enableAsk")}
        onPress={() => void (list ? enable(pick) : start())}
      />
    </>
  );
}

/** Opções do Prisma para este jogo, as mesmas da barra do desktop, como linhas de controle. */
export function GameOptions({ gameId }: { gameId: number }) {
  const t = useT();
  const toast = useToast();
  const qc = useQueryClient();
  const kind = usePadKind();
  const prisma = usePrisma().data;
  const ov = useOverlayGame(gameId);
  const steam = useGame(gameId).data?.source === "steam";
  // Reiniciar a Steam derruba downloads: o primeiro aperto só pede a confirmação.
  const [steamArmed, setSteamArmed] = useState(false);
  const [steamBusy, setSteamBusy] = useState(false);
  async function restartSteam() {
    if (!steamArmed) return setSteamArmed(true);
    if (steamBusy) return;
    setSteamBusy(true);
    try {
      const why = await steamRestartOverlayOff(gameId);
      toast.show(t(why ? `overlay.steamRestart.${why}` : "overlay.steamRestart.done"), why ? { tone: "error" } : undefined);
    } catch (e) {
      toast.show(errorText(e), { tone: "error" });
    } finally {
      setSteamBusy(false);
      setSteamArmed(false);
    }
  }
  const connected = !!prisma?.connected;
  const has = (c: string) => hasCap(prisma?.caps, c);
  const opts = usePrismaOptions(gameId, connected).data;
  const g = opts?.game ?? null;
  const v = g ?? EMPTY;
  const off = !g;
  const hdr = useHdrInfo(gameId, g);

  /** Liga ou desliga o overlay; o aviso de janela aparece uma vez por jogo. */
  async function setOverlay(on: boolean) {
    try {
      await ov.set(on);
      if (on && !(await markOnce(OVERLAY_WARNED_KEY, gameId))) toast.show(t("overlay.warnWindow"));
    } catch (e) {
      toast.show(errorText(e), { tone: "error" });
    }
  }
  // Sem o exe, ela habilita aqui (como na barra do desktop); sem a capacidade, falta atualizar o Prisma.
  const canEnable = connected && !!opts && !opts.exeKnown && has("options");
  const note = !connected ? t("tv.options.needsPrisma") : opts && !g && !canEnable ? t("prisma.needsUpdate") : null;

  const qk = [...keys.prismaOptions, gameId];
  async function change(c: PrismaSet, patch?: (o: PrismaOptions) => PrismaOptions) {
    if (!connected) return;
    if (patch) qc.setQueryData<PrismaOptions>(qk, (o) => (o ? patch(o) : o));
    try {
      await api.prismaSet(gameId, c);
    } catch (e) {
      toast.show(errorText(e), { tone: "error" });
    } finally {
      void qc.invalidateQueries({ queryKey: qk });
    }
  }
  async function set(value: GameOption, patch: Partial<Opts>) {
    if (off) return;
    // O valor aparece na hora; a releitura confirma o que o Prisma guardou.
    await change({ key: "game", value }, (o) => (o.game ? { ...o, game: { ...o.game, ...patch } } : o));
  }

  const fpsOpts = fpsCycleOptions(t, v.fpsLimit);
  const volOpts = volumeCycleOptions(t, v.volume);
  const noReplay = off || !has("replay.options");
  const setReplay = (patch: Partial<Opts["replay"]>) => {
    const next = { ...v.replay, ...patch };
    void set({ replay: next }, { replay: next });
  };

  return (
    <div className="tv-panel tv-opts">
      <OptionRow
        kind="toggle"
        label={t("overlay.gameToggle")}
        hint={
          ov.on && ov.dx9
            ? t("overlay.warnDx9")
            : ov.everywhere
              ? t("settings.overlay.lockedHint")
              : t("overlay.gameToggleHint", buttonNames(kind, t("common.guide")))
        }
        value={ov.on}
        disabled={ov.everywhere}
        onChange={(x) => void setOverlay(x)}
      />
      {g && !g.fullscreenizer && prisma?.caps.includes("fullscreenizer") && (
        <ActionRow
          label={t("overlay.bothOn")}
          hint={t("overlay.warnFullscreenizer")}
          onPress={() =>
            void setOverlay(true).then(() => set({ fullscreenizer: true }, { fullscreenizer: true }))
          }
        />
      )}
      {ov.on && steam && !ov.everywhere && (
        <ActionRow
          label={t(
            steamBusy ? "overlay.steamRestart.busy" : steamArmed ? "overlay.steamRestart.confirm" : "overlay.steamRestart.button",
          )}
          hint={t(steamArmed ? "overlay.steamRestart.ask" : "overlay.steamRestart.hint")}
          onPress={() => void restartSteam()}
        />
      )}
      {note && <p className="tv-note">{note}</p>}
      {canEnable && (
        <Enable gameId={gameId} onDone={() => void qc.invalidateQueries({ queryKey: qk })} />
      )}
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
      <OptionRow
        kind="cycle"
        label={t("prisma.power")}
        disabled={!connected || !opts?.power}
        value={opts?.power?.fixed ?? ""}
        options={powerPlanOptions(opts?.power, t("prisma.powerAuto"))}
        onChange={(x) =>
          void change({ key: "power_plan", value: x }, (o) =>
            o.power ? { ...o, power: { ...o.power, fixed: x } } : o,
          )
        }
      />
      <OptionRow
        kind="cycle"
        label={t("overlay.padProfile")}
        disabled={!connected || !opts?.pad}
        value={opts?.pad?.active ?? ""}
        options={padProfileOptions(opts?.pad, t("prisma.padNone"))}
        onChange={(x) =>
          void change({ key: "pad_profile", value: x }, (o) =>
            o.pad ? { ...o, pad: { ...o.pad, active: x } } : o,
          )
        }
      />
      {(has("sound.devices") || v.audioOut.length > 0) && (
        <OptionRow
          kind="cycle"
          label={t("tv.opt.audioOut")}
          disabled={off || !has("sound.devices")}
          value={v.audioOutId}
          options={deviceOptions(v.audioOut, t("prisma.deviceDefault"), v.audioOutId)}
          onChange={(x) => void set({ audio_out: x }, { audioOutId: x })}
        />
      )}
      {(has("sound.devices") || v.audioIn.length > 0) && (
        <OptionRow
          kind="cycle"
          label={t("tv.opt.audioIn")}
          disabled={off || !has("sound.devices")}
          value={v.audioInId}
          options={deviceOptions(v.audioIn, t("prisma.deviceDefault"), v.audioInId)}
          onChange={(x) => void set({ audio_in: x }, { audioInId: x })}
        />
      )}
      {has("sound.eq") && (
        <OptionRow
          kind="cycle"
          label={t("prisma.soundEq")}
          disabled={off}
          value={v.eqProfile}
          options={eqOptions(v, t("prisma.eqDefault"))}
          onChange={(x) => void set({ eq_profile: x }, { eqProfile: x })}
        />
      )}
      <div className="tv-opts-head">
        <span className="tv-lbl">{t("prisma.hdr.title")}</span>
        {hdr.adjusted && <span className="tv-tag">{t("prisma.hdr.adjusted")}</span>}
      </div>
      <OptionRow
        kind="toggle"
        label={t("prisma.hdrOnLaunch")}
        disabled={off}
        value={v.hdrOnLaunch}
        onChange={(x) => void set({ hdr_on_launch: x }, { hdrOnLaunch: x })}
      />
      <OptionRow
        kind="cycle"
        label={t("prisma.autoHdr")}
        disabled={off}
        value={autoHdrValue(v.autoHdr)}
        options={autoHdrOptions(t)}
        onChange={(x) => {
          const h = autoHdrParse(x);
          void set({ auto_hdr: h }, { autoHdr: h });
        }}
      />
      {hdr.caps.mode && (
        <OptionRow
          kind="cycle"
          label={t("prisma.hdr.mode")}
          disabled={off}
          value={v.hdrMode}
          options={hdrModes(hdr.caps.nvidia, v.hdrMode).map((m) => ({ value: m, label: t(`prisma.hdr.modes.${m}`) }))}
          onChange={(x) => void set({ hdr_mode: x as HdrMode }, { hdrMode: x as HdrMode })}
        />
      )}
      {hdr.caps.native && (
        <OptionRow
          kind="cycle"
          label={t("prisma.hdr.native")}
          disabled={off}
          value={nativeValue(v.nativeHdr)}
          options={nativeOptions(t)}
          onChange={(x) => void set({ native_hdr: nativeParse(x) }, { nativeHdr: nativeParse(x) })}
        />
      )}
      <InfoRow label={t(hdr.caps.native ? "prisma.hdr.wikiLabel" : "prisma.hdr.native")} value={t(hdr.wiki)} />
      {(hdr.caps.shaders || hdr.caps.preset) && (
        <div className="tv-opts-head">
          <span className="tv-lbl">{t("prisma.shaders.title")}</span>
        </div>
      )}
      {hdr.caps.shaders && (
        <OptionRow
          kind="toggle"
          label={t("prisma.shaders.on")}
          disabled={off}
          value={v.shaders}
          onChange={(x) => void set({ shaders: x }, { shaders: x })}
        />
      )}
      {hdr.caps.preset && (
        <OptionRow
          kind="cycle"
          label={t("prisma.shaders.preset")}
          disabled={off}
          value={v.shaderPreset}
          options={presetOptions(v, t("prisma.shaders.noPreset"))}
          onChange={(x) => void set({ shader_preset: x }, { shaderPreset: x })}
        />
      )}
      <ActionRow
        label={t("prisma.hdr.adjust")}
        hint={
          !hdr.canProfile
            ? t(connected ? "prisma.needsUpdate" : "tv.options.needsPrisma")
            : hdr.caps.any
              ? undefined
              : t("prisma.hdr.why")
        }
        disabled={!hdr.canProfile}
        onPress={() =>
          void api.prismaOpenPage("game_profile").catch((e) => toast.show(errorText(e), { tone: "error" }))
        }
      />
      <div className="tv-opts-head">
        <span className="tv-lbl">{t("overlay.secReplay")}</span>
      </div>
      <OptionRow
        kind="toggle"
        label={t("prisma.replayOn")}
        disabled={noReplay}
        value={v.replay.on}
        onChange={(on) => setReplay({ on })}
      />
      <OptionRow
        kind="cycle"
        label={t("prisma.replayLength")}
        disabled={noReplay}
        value={String(v.replay.secs)}
        options={replaySecsOptions(t, v.replay.secs)}
        onChange={(x) => setReplay({ secs: Number(x) })}
      />
      <OptionRow
        kind="cycle"
        label={t("prisma.replayTarget")}
        disabled={noReplay}
        value={v.replay.target}
        options={replayTargetOptions(t)}
        onChange={(x) => setReplay({ target: x as ShareMode })}
      />
      <OptionRow
        kind="cycle"
        label={t("prisma.resolution")}
        disabled={noReplay}
        value={v.replay.resolution}
        options={replayResolutionOptions(t)}
        onChange={(x) => setReplay({ resolution: x as ReplayResolution })}
      />
      <OptionRow
        kind="cycle"
        label={t("prisma.range")}
        disabled={noReplay}
        value={v.replay.hdr ? "hdr" : "sdr"}
        options={replayRangeOptions()}
        onChange={(x) => setReplay({ hdr: x === "hdr" })}
      />
      <ActionRow
        label={t("prisma.saveReplay")}
        disabled={!connected || !has("save_replay")}
        onPress={() =>
          void api
            .prismaSaveReplay()
            .then(() => toast.show(t("prisma.replaySaved")))
            .catch((e) => toast.show(errorText(e), { tone: "error" }))
        }
      />
    </div>
  );
}
