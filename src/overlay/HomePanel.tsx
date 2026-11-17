import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import * as api from "../data/api";
import { errorText } from "../data/errors";
import { useT } from "../data/i18n";
import { keys } from "../data/keys";
import { useAchievements, usePrisma, usePrismaOptions } from "../data/queries";
import { useFriends, usePresence, useSocialStatus } from "../data/social/queries";
import type { FpsLimit, GameOption, PrismaSet } from "../data/types";
import InvitePanel from "../desktop/game/InvitePanel";
import { MeterIcon, ReplayIcon, ShareIcon, SoundIcon } from "../ui/icons";
import { useToast } from "../ui/Toast";
import { clock } from "./nav";

const FPS_STEPS = [30, 60, 90, 120, 144, 165, 240];

const fpsValue = (f: FpsLimit) => (typeof f === "string" ? f : String(f.manual));
const fpsParse = (v: string): FpsLimit => (v === "off" || v === "auto" ? v : { manual: Number(v) });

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
  const has = (c: string) => !!prisma?.caps.includes(c);
  const opts = usePrismaOptions(gameId, connected, true).data;
  const g = opts?.game ?? null;
  const [inviting, setInviting] = useState(false);
  const [vol, setVol] = useState<number | null>(null);
  const beforeMute = useRef(100);
  const now = useTicker(true);

  // Volume: vale ao soltar (um pedido por arraste, como na barra).
  useEffect(() => {
    if (vol === null) return;
    const id = setTimeout(() => void game({ volume: vol }).then(() => setVol(null)), 250);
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

  async function record() {
    const r = await change({ key: "record", value: "screen" });
    if (r?.on != null) rec.set(r.on ? Date.now() : null);
  }

  const volume = vol ?? g?.volume ?? 100;
  const muted = volume === 0;
  function toggleMute() {
    if (!muted) beforeMute.current = volume;
    setVol(muted ? beforeMute.current || 100 : 0);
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
          <button
            type="button"
            className={`ov-tile rec${rec.since ? " on" : ""}`}
            disabled={!has("capture.record_screen")}
            onClick={() => void record()}
          >
            <span className="ic" aria-hidden>
              <svg viewBox="0 0 24 24" fill={rec.since ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2">
                {rec.since ? <rect x="7" y="7" width="10" height="10" rx="2" /> : <circle cx="12" cy="12" r="6" />}
              </svg>
            </span>
            <span>
              {rec.since && <span className="tm">{clock((now - rec.since) / 1000)}</span>}
              <h3>{t(rec.since ? "prisma.recordStop" : "prisma.recordStart")}</h3>
              <p>{t("overlay.recordHint")}</p>
            </span>
          </button>
          <button
            type="button"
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
          </button>
          {inviting ? (
            <div className="ov-tile inv ov-inv" role="group" aria-label={t("overlay.invite")}>
              <span className="ic" aria-hidden>
                <ShareIcon />
              </span>
              <InvitePanel />
            </div>
          ) : (
            <button
              type="button"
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
            </button>
          )}
          <div className="ov-ctl">
            <section className="ov-card" aria-label={t("prisma.meter")}>
              <h3 className="ov-lbl">
                <MeterIcon /> {t("overlay.gameCard")}
              </h3>
              {gameNote && <p className="ov-note">{gameNote}</p>}
              <div className="ov-row">
                <span className="ov-rl">{t("overlay.meter")}</span>
                <button
                  type="button"
                  role="switch"
                  className="ov-sw"
                  aria-label={t("overlay.meter")}
                  aria-checked={!!g && g.meter !== "off"}
                  disabled={!g || !has("meter.on_launch")}
                  onClick={() => g && void game({ meter: g.meter === "off" ? "compact" : "off" })}
                />
              </div>
              <div className="ov-row">
                <label htmlFor="ov-fps">{t("prisma.fpsLimit")}</label>
                <select
                  id="ov-fps"
                  className="ov-select"
                  value={fps}
                  disabled={!g || !has("meter.fps_limit")}
                  onChange={(e) => void game({ fps_limit: fpsParse(e.target.value) })}
                >
                  <option value="off">{t("prisma.off")}</option>
                  <option value="auto">{t("prisma.fpsAuto")}</option>
                  {fpsOpts.map((v) => (
                    <option key={v} value={v}>
                      {v} FPS
                    </option>
                  ))}
                </select>
              </div>
            </section>
            <section className="ov-card" aria-label={t("prisma.sound")}>
              <h3 className="ov-lbl">
                <SoundIcon /> {t("overlay.soundCard")}
              </h3>
              <div className="ov-row">
                <div className="ov-vol">
                  <button
                    type="button"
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
                  </button>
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
                {(g?.audioOut ?? []).map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    role="radio"
                    className="ov-dev"
                    aria-checked={g?.audioOutId === d.id}
                    disabled={!has("sound.devices")}
                    onClick={() => void game({ audio_out: d.id })}
                  >
                    <span className="rd" aria-hidden />
                    {d.name}
                  </button>
                ))}
              </div>
            </section>
          </div>
        </>
      ) : (
        <section className="ov-card ov-noprisma">
          <span aria-hidden>◆</span>
          <div>
            <h3>{t("overlay.noPrisma")}</h3>
            <p>{t("overlay.noPrismaHint")}</p>
          </div>
        </section>
      )}
      <Side gameId={gameId} sessionStart={sessionStart} now={now} />
    </div>
  );
}

function Side({ gameId, sessionStart, now }: { gameId: number; sessionStart: number | null; now: number }) {
  const t = useT();
  const ach = useAchievements(gameId).data;
  const me = useSocialStatus().data;
  const on = !!me?.enabled;
  const friends = useFriends(on).data ?? [];
  const presence = usePresence(on).data ?? {};
  const online = friends.filter((f) => presence[f.nodeId]?.online);
  const pct = ach && ach.total ? Math.round((ach.unlocked / ach.total) * 100) : 0;
  return (
    <div className="ov-side">
      <section className="ov-card">
        <h3 className="ov-lbl">{t("overlay.session")}</h3>
        <div className="ov-big">{sessionStart ? clock(now / 1000 - sessionStart) : "—"}</div>
      </section>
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
          {online.slice(0, 5).map((f) => (
            <div className="ov-fr" key={f.nodeId}>
              <i aria-hidden />
              {f.name}
              {presence[f.nodeId]?.game && <small>{presence[f.nodeId]?.game}</small>}
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
