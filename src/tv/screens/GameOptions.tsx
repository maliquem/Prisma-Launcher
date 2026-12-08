import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import * as api from "../../data/api";
import { errorText } from "../../data/errors";
import { useT } from "../../data/i18n";
import { keys } from "../../data/keys";
import { useGame, usePrisma, usePrismaOptions } from "../../data/queries";
import { fpsParse, fpsValue } from "../../data/format";
import type {
  GameOption,
  GameOptions as Opts,
  HdrMode,
  PrismaInvite,
  PrismaOptions,
  PrismaSet,
  ReplayResolution,
  ShareMode,
} from "../../data/types";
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
  recordingState,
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
import { ActionRow, notifyPadManual } from "../ui/Rows";
import { markOnce, OVERLAY_WARNED_KEY, steamRestartOverlayOff, useOverlayGame } from "../../data/overlay";

/** Linha só de leitura: o que o launcher sabe mas não muda daqui. O foco passa direto. */
function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="tv-info">
      {label}
      <b>{value}</b>
    </div>
  );
}

const exeFile = (p: string) => p.split(/[\\/]/).pop() ?? p;

/**
 * Jogo cujo exe o launcher não conhece (aberto pela Steam e nunca visto rodando): as opções ficam
 * escondidas até confirmar qual `.exe` abre o jogo. Se a pasta não tiver candidatos, mantém ações
 * focáveis (escolher `.exe` ou tentar de novo) para o foco nunca ficar preso.
 */
function Enable({ gameId, onDone }: { gameId: number; onDone(): void }) {
  const t = useT();
  const toast = useToast();
  const [list, setList] = useState<string[] | null>(null);
  const [pick, setPick] = useState("");
  const [busy, setBusy] = useState(false);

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
  const enable = (exe: string) =>
    run(async () => {
      await enableGameOptions(gameId, exe);
      onDone();
    });
  const start = () =>
    run(async () => {
      const found = await api.prismaExeCandidates(gameId);
      setList(found);
      setPick(found[0] ?? "");
    });
  const pickManual = () =>
    run(async () => {
      const exe = await api.pickExe();
      if (!exe) return;
      await enableGameOptions(gameId, exe);
      onDone();
    });

  if (list?.length === 0) {
    return (
      <>
        <p className="tv-note">{t("prisma.enableNone")}</p>
        <ActionRow
          label={t("add.pickExe")}
          hint={t("tv.prisma.pickExeHint")}
          disabled={busy}
          onPress={() => void pickManual()}
        />
        <ActionRow label={t("common.retry")} disabled={busy} onPress={() => void start()} />
      </>
    );
  }
  return (
    <>
      {list && (
        <OptionRow
          kind="cycle"
          label={t("prisma.enablePick")}
          hint={pick}
          value={pick}
          options={list.map((p) => ({ value: p, label: exeFile(p) }))}
          onChange={setPick}
        />
      )}
      <ActionRow
        label={t("prisma.enable")}
        hint={list ? t("tv.prisma.enableConfirmHint", { exe: exeFile(pick) }) : t("prisma.enableAsk")}
        disabled={busy || (list !== null && !pick)}
        onPress={() => void (list ? enable(pick) : start())}
      />
      {list && (
        <ActionRow
          label={t("tv.prisma.pickOtherExe")}
          disabled={busy}
          onPress={() => void pickManual()}
        />
      )}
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
  const [reconnecting, setReconnecting] = useState(false);
  const [waitingInvite, setWaitingInvite] = useState(false);
  const [recordWhat, setRecordWhat] = useState<ShareMode>("screen");
  const [shareWhat, setShareWhat] = useState<ShareMode>("screen");
  const [inviting, setInviting] = useState(false);
  const [screenInvite, setScreenInvite] = useState<PrismaInvite | null>(null);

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

  async function reconnect() {
    if (reconnecting) return;
    setReconnecting(true);
    try {
      const st = await api.prismaReconnect();
      qc.setQueryData(keys.prisma, st);
      void qc.invalidateQueries({ queryKey: keys.prismaOptions });
      toast.show(t(st.connected ? "tv.prisma.reconnected" : "settings.prismaDisconnected"), st.connected ? undefined : { tone: "error" });
    } catch (e) {
      toast.show(errorText(e), { tone: "error" });
    } finally {
      setReconnecting(false);
    }
  }

  const connected = !!prisma?.connected;
  const has = (c: string) => hasCap(prisma?.caps, c);
  const qk = [...keys.prismaOptions, gameId];
  const opts = usePrismaOptions(gameId, connected, connected && (waitingInvite || !has("watch")) ? 1500 : false).data;
  const g = opts?.game ?? null;
  const invite = g?.invite ?? null;
  const armed = invite?.state === "armed" || invite?.state === "creating";
  useEffect(() => setWaitingInvite(armed), [armed]);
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

  async function change(c: PrismaSet, patch?: (o: PrismaOptions) => PrismaOptions): Promise<boolean> {
    if (!connected) return false;
    if (patch) qc.setQueryData<PrismaOptions>(qk, (o) => (o ? patch(o) : o));
    try {
      await api.prismaSet(gameId, c);
      return true;
    } catch (e) {
      toast.show(errorText(e), { tone: "error" });
      return false;
    } finally {
      void qc.invalidateQueries({ queryKey: qk });
    }
  }
  async function set(value: GameOption, patch: Partial<Opts>) {
    if (!g) return;
    // O valor aparece na hora; a releitura confirma o que o Prisma guardou.
    await change({ key: "game", value }, (o) => (o.game ? { ...o, game: { ...o.game, ...patch } } : o));
  }

  async function copyLink(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      toast.show(t("menu.inviteCopied"));
    } catch {
      toast.show(t("invite.copyFailed"), { tone: "error" });
    }
  }

  async function createScreenInvite() {
    if (inviting) return;
    setInviting(true);
    try {
      const inv = await api.prismaShareInvite();
      setScreenInvite(inv);
      try {
        await navigator.clipboard.writeText(inv.link);
        toast.show(t("menu.inviteCopied"));
      } catch {
        // Sem área de transferência: o código e o link ficam visíveis nas linhas abaixo.
      }
    } catch (e) {
      toast.show(errorText(e), { tone: "error" });
    } finally {
      setInviting(false);
    }
  }

  const exeKnown = opts?.exeKnown ?? !!g;
  const canEnable = connected && !!opts && !exeKnown && has("options");

  const overlayRows = (
    <>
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
      {g && !g.fullscreenizer && has("fullscreenizer") && (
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
    </>
  );

  if (!connected) {
    return (
      <div className="tv-panel tv-opts">
        {overlayRows}
        <p className="tv-note">
          {prisma?.protocolMismatch
            ? t("prisma.needsUpdate")
            : prisma && !prisma.installed
              ? t("settings.prismaNotInstalled")
              : t("tv.options.needsPrisma")}
        </p>
        {prisma?.installed ? (
          <ActionRow
            label={reconnecting ? t("tv.prisma.reconnecting") : t("tv.prisma.reconnect")}
            hint={t("settings.prismaDisconnected")}
            disabled={reconnecting}
            onPress={() => void reconnect()}
          />
        ) : prisma ? (
          <ActionRow
            label={t("status.learnPrisma")}
            hint={t("settings.row.prismaLearnHint")}
            onPress={() => void api.prismaLearnMore().catch((e) => toast.show(errorText(e), { tone: "error" }))}
          />
        ) : null}
      </div>
    );
  }

  if (!opts) {
    return (
      <div className="tv-panel tv-opts">
        {overlayRows}
        <p className="tv-note">{t("tv.prisma.loading")}</p>
      </div>
    );
  }

  if (!g) {
    return (
      <div className="tv-panel tv-opts">
        {overlayRows}
        {canEnable ? (
          <Enable gameId={gameId} onDone={() => void qc.invalidateQueries({ queryKey: qk })} />
        ) : (
          <p className="tv-note">{t("prisma.needsUpdate")}</p>
        )}
      </div>
    );
  }

  const fpsOpts = fpsCycleOptions(t, g.fpsLimit);
  const volOpts = volumeCycleOptions(t, g.volume);
  const noReplay = !has("replay.options");
  const setReplay = (patch: Partial<Opts["replay"]>) => {
    const next = { ...g.replay, ...patch };
    void set({ replay: next }, { replay: next });
  };
  const { recording, target: recTarget, sendTarget: sendRecTarget, canScreen, canWindow, canRecord } = recordingState(
    prisma?.caps,
    opts,
    g,
    recordWhat,
  );
  const canShareScreen = has("share_invite");
  const canShareGame = has("share.invite_game");
  const shareTarget: ShareMode =
    canShareScreen && canShareGame ? shareWhat : canShareGame ? "game" : "screen";

  return (
    <div className="tv-panel tv-opts">
      {overlayRows}
      <OptionRow
        kind="cycle"
        label={t("tv.opt.meter")}
        value={g.meter}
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
        value={fpsValue(g.fpsLimit)}
        options={fpsOpts}
        onChange={(x) => void set({ fps_limit: fpsParse(x) }, { fpsLimit: fpsParse(x) })}
      />
      <OptionRow
        kind="toggle"
        label={t("tv.opt.fullscreenizer")}
        hint={t("tv.opt.fullscreenizerHint")}
        value={g.fullscreenizer}
        onChange={(x) => void set({ fullscreenizer: x }, { fullscreenizer: x })}
      />
      <OptionRow
        kind="toggle"
        label={t("tv.opt.optimize")}
        hint={t("tv.opt.optimizeHint")}
        value={g.optimize}
        onChange={(x) => void set({ optimize: x }, { optimize: x })}
      />
      <OptionRow
        kind="cycle"
        label={t("prisma.gameVolume")}
        value={g.volume === null ? "none" : String(g.volume)}
        options={volOpts}
        onChange={(x) => {
          const n = x === "none" ? null : Number(x);
          void set({ volume: n }, { volume: n });
        }}
      />
      {opts.power && (
        <OptionRow
          kind="cycle"
          label={t("prisma.power")}
          value={opts.power.fixed ?? ""}
          options={powerPlanOptions(opts.power, t("prisma.powerAuto"))}
          onChange={(x) =>
            void change({ key: "power_plan", value: x }, (o) =>
              o.power ? { ...o, power: { ...o.power, fixed: x } } : o,
            )
          }
        />
      )}
      {opts.pad && (
        <OptionRow
          kind="cycle"
          label={t("overlay.padProfile")}
          hint={!opts.pad.mapping ? t("tv.opt.padMappingOff") : undefined}
          disabled={!opts.pad.mapping}
          value={opts.pad.active ?? ""}
          options={padProfileOptions(opts.pad, t("prisma.padNone"))}
          onChange={(x) => {
            if (!opts.pad?.mapping) return;
            notifyPadManual();
            void change({ key: "pad_profile", value: x }, (o) =>
              o.pad ? { ...o, pad: { ...o.pad, active: x } } : o,
            );
          }}
        />
      )}
      {(has("sound.devices") || g.audioOut.length > 0) && (
        <OptionRow
          kind="cycle"
          label={t("tv.opt.audioOut")}
          disabled={!has("sound.devices")}
          value={g.audioOutId}
          options={deviceOptions(g.audioOut, t("prisma.deviceDefault"), g.audioOutId)}
          onChange={(x) => void set({ audio_out: x }, { audioOutId: x })}
        />
      )}
      {(has("sound.devices") || g.audioIn.length > 0) && (
        <OptionRow
          kind="cycle"
          label={t("tv.opt.audioIn")}
          disabled={!has("sound.devices")}
          value={g.audioInId}
          options={deviceOptions(g.audioIn, t("prisma.deviceDefault"), g.audioInId)}
          onChange={(x) => void set({ audio_in: x }, { audioInId: x })}
        />
      )}
      {has("sound.eq") && (
        <OptionRow
          kind="cycle"
          label={t("prisma.soundEq")}
          value={g.eqProfile}
          options={eqOptions(g, t("prisma.eqDefault"))}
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
        value={g.hdrOnLaunch}
        onChange={(x) => void set({ hdr_on_launch: x }, { hdrOnLaunch: x })}
      />
      <OptionRow
        kind="cycle"
        label={t("prisma.autoHdr")}
        value={autoHdrValue(g.autoHdr)}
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
          value={g.hdrMode}
          options={hdrModes(hdr.caps.nvidia, g.hdrMode).map((m) => ({ value: m, label: t(`prisma.hdr.modes.${m}`) }))}
          onChange={(x) => void set({ hdr_mode: x as HdrMode }, { hdrMode: x as HdrMode })}
        />
      )}
      {hdr.caps.native && (
        <OptionRow
          kind="cycle"
          label={t("prisma.hdr.native")}
          value={nativeValue(g.nativeHdr)}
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
          value={g.shaders}
          onChange={(x) => void set({ shaders: x }, { shaders: x })}
        />
      )}
      {hdr.caps.preset && (
        <OptionRow
          kind="cycle"
          label={t("prisma.shaders.preset")}
          value={g.shaderPreset}
          options={presetOptions(g, t("prisma.shaders.noPreset"))}
          onChange={(x) => void set({ shader_preset: x }, { shaderPreset: x })}
        />
      )}
      {hdr.canProfile && (
        <ActionRow
          label={t("prisma.hdr.adjust")}
          hint={hdr.caps.any ? undefined : t("prisma.hdr.why")}
          onPress={() =>
            void api.prismaOpenPage("game_profile").catch((e) => toast.show(errorText(e), { tone: "error" }))
          }
        />
      )}
      {(has("replay.options") || has("save_replay") || canScreen || canWindow) && (
        <>
          <div className="tv-opts-head">
            <span className="tv-lbl">{t("overlay.secReplay")}</span>
          </div>
          {!noReplay && (
            <>
              <OptionRow
                kind="toggle"
                label={t("prisma.replayOn")}
                value={g.replay.on}
                onChange={(on) => setReplay({ on })}
              />
              <OptionRow
                kind="cycle"
                label={t("prisma.replayLength")}
                value={String(g.replay.secs)}
                options={replaySecsOptions(t, g.replay.secs)}
                onChange={(x) => setReplay({ secs: Number(x) })}
              />
              <OptionRow
                kind="cycle"
                label={t("prisma.replayTarget")}
                value={g.replay.target}
                options={replayTargetOptions(t)}
                onChange={(x) => setReplay({ target: x as ShareMode })}
              />
              <OptionRow
                kind="cycle"
                label={t("prisma.resolution")}
                value={g.replay.resolution}
                options={replayResolutionOptions(t)}
                onChange={(x) => setReplay({ resolution: x as ReplayResolution })}
              />
              <OptionRow
                kind="cycle"
                label={t("prisma.range")}
                value={g.replay.hdr ? "hdr" : "sdr"}
                options={replayRangeOptions()}
                onChange={(x) => setReplay({ hdr: x === "hdr" })}
              />
            </>
          )}
          {has("save_replay") && (
            <ActionRow
              label={t("prisma.saveReplay")}
              onPress={() =>
                void api
                  .prismaSaveReplay()
                  .then(() => toast.show(t("prisma.replaySaved")))
                  .catch((e) => toast.show(errorText(e), { tone: "error" }))
              }
            />
          )}
          {(canScreen || canWindow) && (
            <>
              {canScreen && canWindow && (
                <OptionRow
                  kind="cycle"
                  label={t("prisma.record")}
                  disabled={recording}
                  value={recTarget}
                  options={replayTargetOptions(t)}
                  onChange={(x) => setRecordWhat(x as ShareMode)}
                />
              )}
              <ActionRow
                label={t(recording ? "prisma.recordStop" : "prisma.recordStart")}
                hint={!recording && recTarget === "game" && !opts.gameRunning ? t("prisma.needsGame") : undefined}
                disabled={!canRecord}
                onPress={() => void change({ key: "record", value: sendRecTarget })}
              />
            </>
          )}
        </>
      )}
      {(canShareScreen || canShareGame) && (
        <>
          <div className="tv-opts-head">
            <span className="tv-lbl">{t("prisma.share")}</span>
          </div>
          {canShareScreen && canShareGame && (
            <OptionRow
              kind="cycle"
              label={t("prisma.shareWhat")}
              value={shareTarget}
              options={replayTargetOptions(t)}
              onChange={(x) => {
                setShareWhat(x as ShareMode);
                setScreenInvite(null);
              }}
            />
          )}
          {shareTarget === "game" ? (
            invite ? (
              <>
                {invite.state === "ready" ? (
                  <>
                    <InfoRow label={t("invite.code")} value={invite.code} />
                    <ActionRow
                      label={t("invite.copy")}
                      hint={invite.link}
                      onPress={() => void copyLink(invite.link)}
                    />
                  </>
                ) : invite.state === "failed" ? (
                  <p className="tv-note" role="alert">
                    {invite.reason}
                  </p>
                ) : (
                  <p className="tv-note" role="status">
                    {t(invite.state === "armed" ? "prisma.inviteArmed" : "prisma.inviteCreating")}
                  </p>
                )}
                {invite.state !== "ready" && (
                  <ActionRow
                    label={t("prisma.inviteCancel")}
                    onPress={() => void change({ key: "invite_cancel" })}
                  />
                )}
              </>
            ) : (
              <ActionRow
                label={t("prisma.invite")}
                onPress={() =>
                  void change({ key: "invite_for_game" }).then((ok) => {
                    if (ok) toast.show(t("prisma.inviteArmed"));
                  })
                }
              />
            )
          ) : (
            <>
              {screenInvite && (
                <>
                  <InfoRow label={t("invite.code")} value={screenInvite.code} />
                  <ActionRow
                    label={t("invite.copy")}
                    hint={screenInvite.link}
                    onPress={() => void copyLink(screenInvite.link)}
                  />
                </>
              )}
              <ActionRow
                label={inviting ? t("invite.waiting") : t("prisma.invite")}
                disabled={inviting}
                onPress={() => void createScreenInvite()}
              />
            </>
          )}
        </>
      )}
    </div>
  );
}
