import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import * as api from "../data/api";
import { errorText } from "../data/errors";
import { getLang, useT } from "../data/i18n";
import { keys } from "../data/keys";
import { useAchievements, useAfkMode, usePrisma, usePrismaOptions, useSessions, useSetting } from "../data/queries";
import { afkSecs, played, SESSION_KEYS } from "../data/sessions";
import { useFriends, usePresence, useSocialStatus } from "../data/social/queries";
import { Avatar } from "../social/Avatar";
import { GameArt, useGameArt } from "../social/GameArt";
import { dotOf, photoOf, statusText } from "../social/presence";
import "../social/social.css";
import { fpsParse, fpsValue } from "../data/format";
import type { GameOption, PrismaSet, ShareMode } from "../data/types";
import InvitePanel from "../desktop/game/InvitePanel";
import { formatBytes, formatSpeed } from "../data/format";
import {
  activeTransfersOf,
  downloadablePeersOf,
  hasFilesCap,
  transferPercent,
  usePrismaFiles,
  usePrismaFilesActions,
} from "../data/prismaFiles";
import Button from "../ui/Button";
import { FilesIcon, MeterIcon, PrismaMark, ReplayIcon, ShareIcon, SoundIcon } from "../ui/icons";
import { useToast } from "../ui/Toast";
import { clock } from "./nav";
import { PadSelect } from "./PadSelect";

import { deviceOptions, FPS_STEPS, hasCap, recordingState } from "../data/prismaOptions";

/** Gravar com o tempo correndo enquanto grava. */
function useTicker(on: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [on]);
  return now;
}

export interface RecState {
  since: number | null;
  set: (since: number | null) => void;
}

/** Aba Principal: o que mais se usa no meio do jogo, mais a sessão, conquistas e amigos. */
export function HomePanel({
  gameId,
  sessionStart,
  rec,
  replayFlash,
  onSaveReplay,
}: {
  gameId: number;
  /** Início da sessão (s desde 1970). */
  sessionStart: number | null;
  rec: RecState;
  replayFlash: number;
  onSaveReplay: () => void;
}) {
  const t = useT();
  const toast = useToast();
  const qc = useQueryClient();
  const prisma = usePrisma().data;
  const connected = !!prisma?.connected;
  const has = (c: string) => hasCap(prisma?.caps, c);
  const opts = usePrismaOptions(gameId, connected).data;
  const g = opts?.game ?? null;
  const [inviting, setInviting] = useState(false);
  const [recordWhat, setRecordWhat] = useState<ShareMode>("screen");
  const [vol, setVol] = useState<number | null>(null);
  const beforeMute = useRef(100);

  // Volume: vale ao soltar (um pedido por arraste, como na barra).
  useEffect(() => {
    if (vol === null) return;
    const id = setTimeout(() => void game({ volume: vol }).then(() => setVol((v) => (v === vol ? null : v))), 250);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vol]);

  async function change(c: PrismaSet) {
    try {
      return await api.prismaSet(gameId, c);
    } catch (e) {
      toast.show(errorText(e), { tone: "error" });
      return null;
    } finally {
      void qc.invalidateQueries({ queryKey: keys.prismaOptions });
    }
  }
  const game = (value: GameOption) => change({ key: "game", value });

  const { recording, target: recTarget, sendTarget, canScreen, canWindow, canRecord } = recordingState(
    prisma?.caps,
    opts,
    g,
    recordWhat,
    rec.since,
  );

  async function record() {
    const r = await change({ key: "record", value: sendTarget });
    if (r?.on != null) rec.set(r.on ? (rec.since ?? Date.now()) : null);
  }

  const volume = vol ?? g?.volume ?? 100;
  const muted = vol !== null ? vol === 0 : Boolean(g?.muted || volume === 0);
  function toggleMute() {
    if (!muted) {
      beforeMute.current = volume;
      setVol(0);
    } else {
      setVol(volume > 0 ? volume : beforeMute.current || 100);
    }
  }
  const fps = g ? fpsValue(g.fpsLimit) : "off";
  const fpsOpts = [...new Set([...FPS_STEPS.map(String), ...(/^\d+$/.test(fps) ? [fps] : [])])].sort(
    (a, b) => Number(a) - Number(b),
  );
  const gameNote = !opts ? null : !has("options") ? t("prisma.needsUpdate") : !opts.exeKnown ? t("prisma.needsExe") : null;

  return (
    <div className="ov-home">
      {connected ? (
        <>
          <div className={`ov-rec-wrap${canWindow ? " has-modes" : ""}`}>
            <Button
              className={`ov-tile rec${recording ? " on" : ""}`}
              disabled={!canRecord}
              onClick={() => void record()}
            >
              <span className="ic" aria-hidden>
                <svg viewBox="0 0 24 24" fill={recording ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2">
                  {recording ? <rect x="7" y="7" width="10" height="10" rx="2" /> : <circle cx="12" cy="12" r="6" />}
                </svg>
              </span>
              <span>
                {rec.since && <RecClock since={rec.since} />}
                <h3>{t(recording ? "prisma.recordStop" : "prisma.recordStart")}</h3>
                <p>
                  {recTarget === "game"
                    ? opts?.gameRunning
                      ? t("overlay.recordGameHint")
                      : t("prisma.needsGame")
                    : t("overlay.recordHint")}
                </p>
              </span>
            </Button>
            {canWindow && (
              <div className="ov-rec-modes" role="radiogroup" aria-label={t("prisma.record")}>
                {(["screen", "game"] as const).map((m) => (
                  <Button
                    key={m}
                    role="radio"
                    className="ov-rec-mode"
                    aria-checked={recTarget === m}
                    disabled={recording || (m === "screen" && !canScreen) || (m === "game" && !opts?.gameRunning)}
                    onClick={() => setRecordWhat(m)}
                  >
                    {t(m === "screen" ? "prisma.shareScreen" : "prisma.shareGame")}
                  </Button>
                ))}
              </div>
            )}
          </div>
          <Button
            className="ov-tile rep"
            disabled={!has("save_replay")}
            onClick={onSaveReplay}
          >
            {replayFlash > 0 && <span className="fill" key={replayFlash} />}
            <span className="ic" aria-hidden>
              <ReplayIcon />
            </span>
            <span>
              <h3>{t("prisma.saveReplay")}</h3>
              <p>{g?.replay.on ? t("overlay.replayLast", { secs: g.replay.secs }) : t("overlay.replayOff")}</p>
            </span>
          </Button>
          {inviting ? (
            <div className="ov-tile inv ov-inv" role="group" aria-label={t("overlay.invite")}>
              <span className="ic" aria-hidden>
                <ShareIcon />
              </span>
              <InvitePanel />
            </div>
          ) : (
            <Button
              className="ov-tile inv"
              disabled={!has("share_invite")}
              onClick={() => setInviting(true)}
            >
              <span className="ic" aria-hidden>
                <ShareIcon />
              </span>
              <span>
                <h3>{t("overlay.invite")}</h3>
                <p>{t("overlay.inviteHint")}</p>
              </span>
            </Button>
          )}
          <div className="ov-ctl">
            <section className="ov-card" aria-label={t("prisma.meter")}>
              <h3 className="ov-lbl">
                <MeterIcon /> {t("overlay.gameCard")}
              </h3>
              {gameNote && <p className="ov-note">{gameNote}</p>}
              <div className="ov-row">
                <span className="ov-rl">{t("overlay.meter")}</span>
                <Button
                  role="switch"
                  className="ov-sw"
                  aria-label={t("overlay.meter")}
                  aria-checked={!!g && g.meter !== "off"}
                  disabled={!g || !has("meter.on_launch")}
                  onClick={() => g && void game({ meter: g.meter === "off" ? "compact" : "off" })}
                />
              </div>
              <PadSelect
                label={t("prisma.fpsLimit")}
                value={fps}
                disabled={!g || !has("meter.fps_limit")}
                options={[
                  { value: "off", label: t("prisma.off") },
                  { value: "auto", label: t("prisma.fpsAuto") },
                  ...fpsOpts.map((v) => ({ value: v, label: `${v} FPS` })),
                ]}
                onChange={(v) => void game({ fps_limit: fpsParse(v) })}
              />
            </section>
            <section className="ov-card" aria-label={t("prisma.sound")}>
              <h3 className="ov-lbl">
                <SoundIcon /> {t("overlay.soundCard")}
              </h3>
              <div className="ov-row">
                <div className="ov-vol">
                  <Button
                    className="ov-mute"
                    aria-pressed={muted}
                    aria-label={t("overlay.mute")}
                    disabled={!g || !has("sound.game_volume")}
                    onClick={toggleMute}
                  >
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
                      <path d="M4 9h4l5-4v14l-5-4H4z" />
                      {muted ? <path d="M17 9l5 6M22 9l-5 6" /> : <path d="M17 8a5 5 0 0 1 0 8" />}
                    </svg>
                  </Button>
                  <input
                    type="range"
                    className="ov-range"
                    min={0}
                    max={100}
                    step={5}
                    value={volume}
                    aria-label={t("prisma.volume")}
                    disabled={!g || !has("sound.game_volume")}
                    onChange={(e) => setVol(Number(e.target.value))}
                  />
                  <span className="ov-vnum">{volume}%</span>
                </div>
              </div>
              <div className="ov-devs" role="radiogroup" aria-label={t("prisma.output")}>
                {(has("sound.devices") || (g?.audioOut?.length ?? 0) > 0
                  ? deviceOptions(g?.audioOut, t("prisma.deviceDefault"), g?.audioOutId)
                  : []
                ).map((d) => (
                  <Button
                    key={d.value}
                    role="radio"
                    className="ov-dev"
                    aria-checked={(g?.audioOutId ?? "") === d.value}
                    disabled={!has("sound.devices")}
                    onClick={() => void game({ audio_out: d.value })}
                  >
                    <span className="rd" aria-hidden />
                    {d.label}
                  </Button>
                ))}
              </div>
            </section>
          </div>
        </>
      ) : (
        <section className="ov-card ov-noprisma">
          <PrismaMark />
          <div>
            <h3>{t("overlay.noPrisma")}</h3>
            <p>{t("overlay.noPrismaHint")}</p>
          </div>
        </section>
      )}
      <Side gameId={gameId} sessionStart={sessionStart} />
    </div>
  );
}

/** Tempo gravando; o tique de 1 s fica só nele, não no painel inteiro. */
function RecClock({ since }: { since: number }) {
  const now = useTicker(true);
  return <span className="tm">{clock((now - since) / 1000)}</span>;
}

/** Sessão aberta: contador pelo modo AFK, quando começou e se está ausente agora. `now` fixo só nos testes. */
export function SessionCard({ gameId, sessionStart, now: fixed }: { gameId: number; sessionStart: number | null; now?: number }) {
  const t = useT();
  const tick = useTicker(fixed === undefined);
  const now = fixed ?? tick;
  const row = useSessions(gameId).data?.find((s) => s.endedAt === null);
  const afkOn = useSetting(SESSION_KEYS.afk, "on").value !== "off";
  const mode = useAfkMode();
  const secs = now / 1000;
  const start = row?.startedAt ?? sessionStart;
  const since = afkOn ? (row?.afk.find(([, end]) => end === null)?.[0] ?? null) : null;
  const away = afkOn && row ? Math.floor(afkSecs(row, secs) / 60) : 0;
  const at = start === null ? null : new Date(start * 1000);
  const lang = getLang();
  return (
    <section className="ov-card ov-sess" data-st={since === null ? "play" : "afk"} data-mode={mode}>
      <h3 className="ov-lbl">
        {t("overlay.session")}
        {at && afkOn && (
          <span className="ov-sst" role="status">
            <i aria-hidden />
            {since === null ? t("overlay.sessionPlaying") : t("overlay.sessionAfk", { n: Math.floor((secs - since) / 60) })}
          </span>
        )}
      </h3>
      <div className="ov-big">{row ? clock(played(row, mode, secs)) : start !== null ? clock(secs - start) : "—"}</div>
      {at && (
        <p className="ov-since">
          {t("overlay.sessionSince", {
            day: at.toLocaleDateString(lang, { weekday: "short", day: "numeric", month: "short" }),
            time: at.toLocaleTimeString(lang, { hour: "2-digit", minute: "2-digit" }),
          })}
        </p>
      )}
      {away > 0 && <p className="ov-afkt">{t(mode === "discount" ? "overlay.sessionAfkOut" : "overlay.sessionAfkIn", { n: away })}</p>}
    </section>
  );
}

function Side({ gameId, sessionStart }: { gameId: number; sessionStart: number | null }) {
  const t = useT();
  const toast = useToast();
  const ach = useAchievements(gameId).data;
  const me = useSocialStatus().data;
  const on = !!me?.enabled;
  const friends = useFriends(on).data ?? [];
  const presence = usePresence(on).data ?? {};
  const art = useGameArt();
  const prisma = usePrisma().data;
  const canFiles = !!prisma?.connected && hasFilesCap(prisma.caps);
  const files = usePrismaFiles(canFiles).data;
  const fileActions = usePrismaFilesActions();
  const [fileBusy, setFileBusy] = useState<string | null>(null);
  const online = friends.filter((f) => presence[f.nodeId]?.online);
  const pct = ach && ach.total ? Math.round((ach.unlocked / ach.total) * 100) : 0;
  const activeTx = files ? activeTransfersOf(files) : [];
  const remoteItems = files
    ? downloadablePeersOf(files).flatMap((p) => p.items.map((item) => ({ peer: p, item })))
    : [];

  async function runFile(key: string, fn: () => Promise<unknown>, okMsg?: string) {
    setFileBusy(key);
    try {
      await fn();
      if (okMsg) toast.show(okMsg);
    } catch (e) {
      toast.show(errorText(e, t), { tone: "error" });
    } finally {
      setFileBusy((cur) => (cur === key ? null : cur));
    }
  }
  return (
    <div className="ov-side">
      <SessionCard gameId={gameId} sessionStart={sessionStart} />
      {canFiles && (activeTx.length > 0 || remoteItems.length > 0) && (
        <section className="ov-card ov-files" data-testid="ov-files-card">
          <h3 className="ov-lbl">
            <FilesIcon /> {t("prisma.files.title")}
          </h3>
          {activeTx.slice(0, 3).map((tx) => {
            const txPct = transferPercent(tx);
            const txKey = `tx:${tx.id}`;
            return (
              <div className="ov-frow" key={tx.id}>
                <div className="ov-fmeta">
                  <b title={tx.name}>{tx.name}</b>
                  <small className="mono">
                    {txPct}%
                    {tx.rateBps > 0 ? ` · ${formatSpeed(tx.rateBps)}` : ""}
                  </small>
                  <div className="ov-fbar" aria-hidden>
                    <span className="ov-ffill" style={{ ["--p" as string]: txPct / 100 }} />
                  </div>
                </div>
                <Button
                  className="ov-pill ov-fbtn"
                  disabled={fileBusy === txKey}
                  onClick={() => void runFile(txKey, () => fileActions.cancel(tx.id))}
                >
                  {t("prisma.files.cancel")}
                </Button>
              </div>
            );
          })}
          {remoteItems.slice(0, 4).map(({ peer, item }) => {
            const key = `item:${peer.id}:${item.id}`;
            return (
              <div className="ov-frow" key={key}>
                <div className="ov-fmeta">
                  <b title={item.name}>{item.name}</b>
                  <small className="mono" title={peer.name}>
                    {peer.name} · {formatBytes(item.bytes)}
                  </small>
                </div>
                <Button
                  className="ov-pill ov-fbtn"
                  disabled={fileBusy === key}
                  onClick={() =>
                    void runFile(key, () => fileActions.download(peer.id, item.id, null), t("prisma.files.downloadStarted"))
                  }
                >
                  {t("prisma.files.download")}
                </Button>
              </div>
            );
          })}
        </section>
      )}
      {ach && ach.total > 0 && (
        <section className="ov-card">
          <h3 className="ov-lbl">{t("overlay.tab.achievements")}</h3>
          <div className="ov-ach">
            <span className="ov-ring" style={{ ["--p" as string]: pct }}>
              <b>{pct}%</b>
            </span>
            <p>{t("overlay.achCount", { n: ach.unlocked, total: ach.total })}</p>
          </div>
        </section>
      )}
      {on && (
        <section className="ov-card">
          <h3 className="ov-lbl">{t("overlay.friendsOnline", { n: online.length })}</h3>
          {online.slice(0, 5).map((f) => {
            const p = presence[f.nodeId];
            return (
              <div className="ov-fr" key={f.nodeId}>
                {p?.game && <GameArt game={p.game} url={art(p.game)} className="bgart" />}
                <Avatar decorative id={f.nodeId} name={f.name} photo={photoOf(f.avatar)} size={48} presence={dotOf(p)} />
                <span>
                  <b>{f.name}</b>
                  <small>{statusText(p, t("social.list.online"), t)}</small>
                </span>
              </div>
            );
          })}
        </section>
      )}
    </div>
  );
}
