import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { AnimatePresence } from "motion/react";
import * as api from "../../data/api";
import { useT } from "../../data/i18n";
import {
  openSaveFolder,
  openSavesPrisma,
  orderSlots,
  slotLimit,
  steamModeOf,
  useSaves,
  useSaveEnable,
  useSaveGame,
  useSaveSlots,
  type SaveEmulator,
  type SaveGame,
  type SaveSlot,
  type SavesOverview,
} from "../../data/saves";
import Button from "../../ui/Button";
import { CloudUpIcon, DownloadIcon, FolderIcon, GearIcon, PcIcon, PinIcon, PlusIcon, ExternalIcon } from "../../ui/icons";
import LoadError from "../../ui/LoadError";
import Skeleton from "../../ui/Skeleton";
import { useToast } from "../../ui/Toast";
import { useRunning } from "../../data/running";
import type { GameSummary } from "../../data/types";
import { useLibrary } from "../LibraryContext";
import { normalize } from "../library";
import { AddDialog, GameConfigDialog, PickGameDialog, SlotDialog, StateWarning, useBackupNow, useCandidate, useDownloadSlot, useEmuBackupNow, usePickFolder, useRestore, useSteamBackToast, type AddCandidate } from "./dialogs";
import { cloudMeta, GameIcon, libIds, libLookup, mb, noBridgeText, offDoneText, saveErrorText, StateChip, stateFromText, stateText, when, whenText, type Translate } from "./parts";
import "../../ui/fields.css";
import "../sessions/sessions.css";
import "./saves.css";

type Sel = { kind: "game" | "emu" | "drive"; name: string };

/** Aba Saves (mock 2026-11-28, direção A): os jogos e emuladores à esquerda, o cofre do escolhido à direita. */
/** `initialId`: jogo pedido pelo menu do jogo. Com backup, abre já nele; sem, abre o diálogo de ligar. */
export default function SavesPage({ onEmulators, initialId = null }: { onEmulators(): void; initialId?: number | null }) {
  const t = useT();
  const q = useSaves();
  const lib = useLibrary();
  const [picked, setPicked] = useState<Sel | null>(null);
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState<"pick" | AddCandidate | null>(null);
  const [ask, setAsk] = useState(initialId);
  const askGame = ask !== null ? (lib.games.find((g) => g.id === ask) ?? null) : null;
  const ready = q.data?.bridge === "ready" ? q.data : null;
  const askOn = askGame && ready?.games.find((s) => s.gameId === askGame.id || normalize(s.name) === normalize(askGame.name));
  const cand = useCandidate(ready && askGame && !askOn ? askGame : null);
  useEffect(() => {
    if (ask === null || !ready) return;
    if (askOn) setPicked({ kind: "game", name: askOn.name });
    else if (askGame) {
      if (!cand) return; // a PCGamingWiki ainda está respondendo
      setAdding(cand);
    }
    setAsk(null);
  }, [ask, ready, askOn, askGame, cand]);

  if (q.isLoading) return <Loading />;
  if (q.isError || !q.data) {
    return (
      <div className="sess-page">
        <LoadError className="sess-loading" error={q.error} onRetry={() => void q.refetch()} />
      </div>
    );
  }
  const o = q.data;
  if (o.bridge !== "ready") return <NoBridge o={o} onRetry={() => void q.refetch()} />;

  const libOf = libLookup(lib.games);
  const emus = o.emulators.filter((e) => e.saves);
  const alive =
    picked &&
    (picked.kind === "game"
      ? o.games.some((g) => g.name === picked.name)
      : picked.kind === "emu"
        ? emus.some((e) => e.id === picked.name)
        : o.driveGames.includes(picked.name));
  const sel: Sel | null = alive
    ? picked
    : o.games[0]
      ? { kind: "game", name: o.games[0].name }
      : emus[0]
        ? { kind: "emu", name: emus[0].id }
        : o.driveGames[0]
          ? { kind: "drive", name: o.driveGames[0] }
          : null;
  const wanted = normalize(query.trim());
  const hit = (name: string) => !wanted || normalize(name).includes(wanted);
  const add = (
    <>
      <AnimatePresence>
        {adding === "pick" && <PickGameDialog overview={o} onClose={() => setAdding(null)} onPick={setAdding} />}
      </AnimatePresence>
      <AnimatePresence>
        {adding && adding !== "pick" && <AddDialog game={adding} overview={o} onClose={() => setAdding(null)} />}
      </AnimatePresence>
    </>
  );

  if (o.games.length === 0 && emus.length === 0 && o.driveGames.length === 0) {
    return (
      <div className="sess-page sv-page">
        <Banner o={o} />
        <Empty title={t("saves.none.title")} body={t("saves.none.body")}>
          <Button onClick={() => setAdding("pick")}>
            <PlusIcon /> {t("saves.none.pick")}
          </Button>
          <Button variant="ghost" onClick={onEmulators}>
            {t("emu.title")}
          </Button>
        </Empty>
        {add}
      </div>
    );
  }

  const game = sel?.kind === "game" ? o.games.find((g) => g.name === sel.name) : undefined;
  const emu = sel?.kind === "emu" ? o.emulators.find((e) => e.id === sel.name) : undefined;
  const driveGame = sel?.kind === "drive" ? sel.name : undefined;
  let i = 0;
  return (
    <div className="sess-page sv-page">
      <Banner o={o} />
      <aside className="sess-games">
        <div>
          <h1>{t("nav.saves")}</h1>
          <p className="sv-lbl">
            {t("saves.count", { count: o.games.length })} · {t(o.prismaOpen ? "saves.driveOn" : "saves.prismaClosed")}
          </p>
        </div>
        <input
          className="field"
          type="search"
          value={query}
          placeholder={t("saves.search")}
          aria-label={t("saves.search")}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape" && query) {
              e.preventDefault();
              setQuery("");
            }
          }}
        />
        <div className="sess-games-scroll">
          {o.games.length > 0 && (
            <>
              <h2 className="sess-label mono">{t("saves.pcGames")}</h2>
              <ul>
                {o.games.filter((g) => hit(g.name)).map((g) => (
                  <li key={g.name} style={{ "--i": i++ } as CSSProperties}>
                    <button
                      type="button"
                      className="sess-row sv-row"
                      aria-pressed={game?.name === g.name}
                      onClick={() => setPicked({ kind: "game", name: g.name })}
                    >
                      <GameIcon game={libOf(g)} name={g.name} />
                      <strong title={g.name}>{g.name}</strong>
                      <span className="sv-s2">
                        <StateChip state={g.state} text={stateText(g, t)} />
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
          {emus.length > 0 && (
            <>
              <h2 className="sess-label mono">{t("saves.emulators")}</h2>
              <ul>
                {emus.filter((e) => hit(e.name)).map((e) => (
                  <li key={e.id} style={{ "--i": i++ } as CSSProperties}>
                    <button
                      type="button"
                      className="sess-row sv-row"
                      aria-pressed={emu?.id === e.id}
                      onClick={() => setPicked({ kind: "emu", name: e.id })}
                    >
                      <GameIcon name={e.name} />
                      <strong title={e.name}>{e.name}</strong>
                      <span className="sv-s2">{t(e.states ? "saves.emu.both" : "saves.emu.savesOnly")}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
          {o.driveGames.length > 0 && (
            <>
              <h2 className="sess-label mono">{t("saves.inDrive")}</h2>
              <ul>
                {o.driveGames.filter(hit).map((name) => (
                  <li key={name} style={{ "--i": i++ } as CSSProperties}>
                    <button
                      type="button"
                      className="sess-row sv-row"
                      aria-pressed={driveGame === name}
                      onClick={() => setPicked({ kind: "drive", name })}
                    >
                      <GameIcon name={name} />
                      <strong title={name}>{name}</strong>
                      <span className="sv-s2">{t("saves.inDriveTag")}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
          {wanted && i === 0 && <p className="sess-dim">{t("sessions.noMatch")}</p>}
        </div>
        <div>
          <Button variant="ghost" size="sm" onClick={() => setAdding("pick")}>
            <PlusIcon /> {t("saves.addOther")}
          </Button>
        </div>
      </aside>
      {game ? (
        <GameDetail key={game.name} game={game} o={o} lib={libOf(game)} />
      ) : emu ? (
        <EmuDetail key={emu.id} emu={emu} onEmulators={onEmulators} />
      ) : driveGame ? (
        <DriveDetail key={driveGame} name={driveGame} o={o} onEnabled={(n) => setPicked({ kind: "game", name: n })} />
      ) : null}
      {add}
    </div>
  );
}

function Loading() {
  return (
    <div className="sess-page" aria-busy="true">
      <aside className="sess-games">
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} height={40} />
        ))}
      </aside>
      <section className="sess-main">
        <Skeleton height={48} width="50%" />
        <Skeleton height={60} />
        <Skeleton height={280} />
      </section>
    </div>
  );
}

/** Sem Prisma, função desligada ou sem conta: explica e leva ao Prisma. O Launcher nunca pede senha. */
function NoBridge({ o, onRetry }: { o: SavesOverview; onRetry: () => void }) {
  const t = useT();
  const toast = useToast();
  const fail = (e: unknown) => toast.show(saveErrorText(e, t), { tone: "error" });
  const text = noBridgeText(o, t);
  return (
    <div className="sess-page sv-page">
      {o.bridge === "noPrisma" ? (
        <Empty title={text.title} body={text.body}>
          <Button onClick={() => void api.downloadPrisma().catch(fail)}><DownloadIcon /> {text.action}</Button>
          <Button variant="ghost" onClick={() => void api.prismaLearnMore().catch(fail)}>
            <ExternalIcon /> {t("status.learnPrisma")}
          </Button>
        </Empty>
      ) : (
        <Empty title={text.title} body={text.body}>
          <Button onClick={() => void openSavesPrisma().catch(fail)}><ExternalIcon /> {text.action}</Button>
          {o.bridge === "disabled" && (
            <Button variant="ghost" onClick={onRetry}>{t("common.retry")}</Button>
          )}
        </Empty>
      )}
    </div>
  );
}

function Empty({ title, body, children }: { title: string; body: string; children: ReactNode }) {
  return (
    <section className="sv-empty" aria-label={title}>
      <h2>{title}</h2>
      <p>{body}</p>
      <div className="sv-acts">{children}</div>
    </section>
  );
}

/** Faixa de cima: o Drive não respondeu, ou o Prisma está fechado (e tudo funciona). */
function Banner({ o }: { o: SavesOverview }) {
  const t = useT();
  const q = useSaves();
  if (o.driveErrorAt !== null) {
    return (
      <div className="sv-banner" data-tone="err" role="alert">
        <p>{t("saves.driveError", { when: whenText(o.driveErrorAt, t) })}</p>
        <Button variant="outline" size="sm" onClick={() => void q.refetch()}>
          {t("common.retry")}
        </Button>
      </div>
    );
  }
  if (!o.prismaOpen) {
    return (
      <div className="sv-banner" role="status">
        <p>{t("saves.closedNote")}</p>
      </div>
    );
  }
  return null;
}

function GameDetail({ game, o, lib }: { game: SaveGame; o: SavesOverview; lib?: GameSummary }) {
  const t = useT();
  const ids = libIds(lib);
  const running = useRunning(ids);
  const toast = useToast();
  const slotsQ = useSaveSlots(game.state === "nopath" && !game.last && !game.slotCount ? null : game.name);
  const [restore, restoreDialog] = useRestore(ids);
  const backup = useBackupNow();
  const pick = usePickFolder();
  const download = useDownloadSlot();
  const set = useSaveGame();
  const back = useSteamBackToast();
  const [config, setConfig] = useState(false);
  const [editing, setEditing] = useState<SaveSlot | null>(null);
  const n = slotLimit(game, o.config);
  const slots = useMemo(() => orderSlots(slotsQ.data ?? []), [slotsQ.data]);
  const local = slots.find((s) => s.sameAsLocal);
  // Restaurou (o slot igual a este PC mudou): a linha pisca.
  const [flash, setFlash] = useState<string | null>(null);
  const prev = useRef(local?.name);
  useEffect(() => {
    if (prev.current && local && prev.current !== local.name) setFlash(local.name);
    prev.current = local?.name;
  }, [local]);
  const fail = (e: unknown) => toast.show(saveErrorText(e, t), { tone: "error" });
  const busy = backup.pending === game.name || game.state === "up";

  const meta = [
    game.source,
    game.fromPcgw ? t("saves.meta.pcgw") : game.savePath ? t("saves.meta.manual") : null,
    cloudMeta(game, o.config, t),
    game.keep !== null ? t("saves.meta.own", { n: game.keep }) : null,
  ].filter(Boolean);

  return (
    <section className="sess-main sv-main" aria-label={game.name}>
      <header className="sv-head">
        <div>
          <h2>{game.name}</h2>
          <p className="sv-meta">
            {meta.map((m, k) => (
              <span key={k}>{m}</span>
            ))}
          </p>
          {game.savePath && <code className="sv-path">{game.savePath}</code>}
        </div>
        <div className="sv-acts">
          {game.state === "nopath" ? (
            <Button variant="outline" size="sm" onClick={() => pick(game.name)}>{t("saves.pickFolder")}</Button>
          ) : (
            <>
              <Button variant="ghost" size="sm" onClick={() => void openSaveFolder(game.name).catch(fail)}>
                <FolderIcon /> {t("saves.openFolder")}
              </Button>
              <Button variant="outline" size="sm" onClick={() => setConfig(true)}>
                <GearIcon /> {t("saves.configure")}
              </Button>
              <Button disabled={busy} onClick={() => backup.run(game.name)}>
                <CloudUpIcon /> {t("saves.backupNow")}
              </Button>
            </>
          )}
        </div>
      </header>
      {running && (
        <p className="sv-warn" role="status">
          {t("saves.restore.close")}
        </p>
      )}

      {game.state === "nopath" ? (
        <>
          <div className="sv-empty sv-empty-in">
            <h2>{t("saves.nopath.title")}</h2>
            <p>{t("saves.nopath.body", { game: game.name })}</p>
            <div className="sv-acts">
              <Button onClick={() => pick(game.name)}>{t("saves.pickFolder")}</Button>
              <Button
                variant="ghost"
                onClick={() => {
                  void set.mutateAsync({ game: game.name, on: false }).then((r) => {
                    toast.show(offDoneText(game, o, t));
                    back(r, game.name, game);
                  }, fail);
                }}
              >
                {t("saves.nopath.off")}
              </Button>
            </div>
          </div>
          {slots.length > 0 && (
            <SlotsTable
              gameName={game.name}
              slots={slots}
              o={o}
              local={local}
              remoteAt={game.remote?.at}
              flash={flash}
              running={running}
              onDownload={download}
              onEdit={setEditing}
              onRestore={(s) => restore(game, s, n, steamModeOf(game, o.config) === "together")}
            />
          )}
        </>
      ) : (
        <>
          <StatusLine game={game} t={t} />
          <dl className="sv-nums">
            <div>
              <dt className="sess-label mono">{t("saves.num.last")}</dt>
              <dd>
                {game.last ? (
                  <>
                    <b>
                      {when(game.last.at, t).day} <small>{when(game.last.at, t).time}</small>
                    </b>
                    <span>{game.last.pc}</span>
                  </>
                ) : (
                  <b>{t("saves.never")}</b>
                )}
              </dd>
            </div>
            <div>
              <dt className="sess-label mono">{t("saves.num.slots")}</dt>
              <dd>
                <b data-testid="slot-count">
                  {game.slotCount}
                  <small>/{n}</small>
                </b>
                <span>{t(game.keep !== null ? "saves.num.own" : "saves.num.general")}</span>
              </dd>
            </div>
            <div>
              <dt className="sess-label mono">{t("saves.num.drive")}</dt>
              <dd>
                <b>{mb(game.driveBytes)}</b>
                <span>{t("saves.num.zip")}</span>
              </dd>
            </div>
          </dl>

          <div className="sv-sec">
            <h3 className="sess-label mono">
              <span aria-hidden>01</span> {t("saves.slots")}
            </h3>
            <p className="sv-note">{t("saves.slotsNote", { n })}</p>
            {!o.canDownload && <p className="sv-note">{t("saves.download.old", { v: o.prismaVersion })}</p>}
          </div>
          {slotsQ.isLoading ? (
            <Skeleton height={240} />
          ) : slotsQ.isError ? (
            <LoadError error={slotsQ.error} onRetry={() => void slotsQ.refetch()} />
          ) : (
            <SlotsTable
              gameName={game.name}
              slots={slots}
              o={o}
              local={local}
              remoteAt={game.remote?.at}
              flash={flash}
              running={running}
              onDownload={download}
              onEdit={setEditing}
              onRestore={(s) => restore(game, s, n, steamModeOf(game, o.config) === "together")}
            />
          )}
        </>
      )}
      {restoreDialog}
      <AnimatePresence>{config && <GameConfigDialog game={game} overview={o} onClose={() => setConfig(false)} />}</AnimatePresence>
      <AnimatePresence>{editing && <SlotDialog game={game} slot={editing} limit={n} onClose={() => setEditing(null)} />}</AnimatePresence>
    </section>
  );
}

function SlotsTable({
  gameName,
  slots,
  o,
  local,
  remoteAt,
  flash,
  running,
  onDownload,
  onEdit,
  onRestore,
}: {
  gameName: string;
  slots: SaveSlot[];
  o: SavesOverview;
  local?: SaveSlot;
  remoteAt?: number;
  flash?: string | null;
  running?: boolean;
  onDownload(game: string, slot: string): void;
  onEdit?: (slot: SaveSlot) => void;
  onRestore?: (slot: SaveSlot) => void;
}) {
  const t = useT();
  return (
    <table className="sv-slots">
      <thead>
        <tr>
          <th>{t("saves.col.when")}</th>
          <th>{t("saves.col.pc")}</th>
          <th>{t("saves.col.size")}</th>
          <th>
            <span className="sr-only">{t("saves.col.tag")}</span>
          </th>
          <th>
            <span className="sr-only">{t("saves.col.actions")}</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {slots.map((s, k) => {
          const w = when(s.at, t);
          const newer = !s.sameAsLocal && !s.beforeRestore && (local ? s.at > local.at : s.at === remoteAt);
          return (
            <tr key={s.name} data-before={s.beforeRestore || undefined} data-flash={flash === s.name || undefined} style={{ "--i": k } as CSSProperties}>
              <td className="sv-w">
                {s.label ? (
                  <>
                    <b>{s.label}</b>
                    <small>
                      {w.day}, {w.time}
                    </small>
                  </>
                ) : (
                  <>
                    {w.day}
                    <small>{w.time}</small>
                  </>
                )}
              </td>
              <td>
                <span className="sv-pc">
                  <PcIcon /> {s.pc}
                </span>
              </td>
              <td className="sv-n">.zip · {mb(s.size)}</td>
              <td>
                <span className="sv-tags">
                  {s.pinned && (
                    <span className="sv-tag" data-k="pin">
                      <PinIcon filled /> {t("saves.tag.pinned")}
                    </span>
                  )}
                  {s.sameAsLocal ? (
                    <span className="sv-tag" data-k="cur">{t("saves.tag.cur")}</span>
                  ) : s.beforeRestore ? (
                    <span className="sv-tag" data-k="bef">{t("saves.tag.before")}</span>
                  ) : newer ? (
                    <span className="sv-tag" data-k="newer">{t("saves.tag.newer")}</span>
                  ) : null}
                </span>
              </td>
              <td className="sv-a">
                {onEdit && (
                  <Button variant="ghost" size="sm" onClick={() => onEdit(s)} aria-label={t("saves.slot.editLabel", { when: whenText(s.at, t) })}>
                    {t("saves.slot.edit")}
                  </Button>
                )}
                {o.canDownload && (
                  <Button variant="icon" size="sm" onClick={() => onDownload(gameName, s.name)} aria-label={t("saves.download.label", { when: whenText(s.at, t) })} title={t("saves.download")}>
                    <DownloadIcon />
                  </Button>
                )}
                {onRestore && !s.sameAsLocal && (
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={running}
                    title={running ? t("saves.restore.close") : undefined}
                    onClick={() => onRestore(s)}
                  >
                    {t("saves.restore")}
                  </Button>
                )}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function DriveDetail({ name, o, onEnabled }: { name: string; o: SavesOverview; onEnabled(name: string): void }) {
  const t = useT();
  const toast = useToast();
  const slotsQ = useSaveSlots(name);
  const enable = useSaveEnable();
  const download = useDownloadSlot();
  const slots = useMemo(() => orderSlots(slotsQ.data ?? []), [slotsQ.data]);
  const link = () =>
    void api
      .pickFolder()
      .then(async (dir) => {
        if (!dir) return;
        await enable.mutateAsync({ name, gameId: null, source: "PC", savePath: dir });
        onEnabled(name);
      })
      .catch((e) => toast.show(saveErrorText(e, t), { tone: "error" }));

  return (
    <section className="sess-main sv-main" aria-label={name}>
      <header className="sv-head">
        <div>
          <h2>{name}</h2>
          <p className="sv-meta">
            <span>{t("saves.inDriveTag")}</span>
          </p>
        </div>
        <div className="sv-acts">
          <Button disabled={enable.isPending} onClick={link}>
            {t("saves.pickFolder")}
          </Button>
        </div>
      </header>
      <p className="sv-note">{t("saves.inDriveNote", { game: name })}</p>
      {!o.canDownload && <p className="sv-note">{t("saves.download.old", { v: o.prismaVersion })}</p>}
      {slotsQ.isLoading ? (
        <Skeleton height={240} />
      ) : slotsQ.isError ? (
        <LoadError error={slotsQ.error} onRetry={() => void slotsQ.refetch()} />
      ) : (
        <SlotsTable gameName={name} slots={slots} o={o} onDownload={download} />
      )}
    </section>
  );
}

/** A caixa de aviso de cima do detalhe: o outro PC tem mais novo, os dois mudaram, ou subindo. */
function StatusLine({ game, t }: { game: SaveGame; t: Translate }) {
  if (game.state === "newer" && game.remote) {
    return <p className="sv-warn">{t("saves.line.newer", { pc: game.remote.pc, when: whenText(game.remote.at, t) })}</p>;
  }
  if (game.state === "conflict" && game.remote && game.localChangedAt) {
    return (
      <p className="sv-warn">
        {t("saves.line.conflict", { local: whenText(game.localChangedAt, t), pc: game.remote.pc, when: whenText(game.remote.at, t) })}
      </p>
    );
  }
  if (game.state === "up") {
    return (
      <div className="sv-warn sv-up" role="status">
        <b>{t("saves.line.up")}</b>
        <span>{t("saves.line.upHint", { size: mb(game.uploading ?? 0) })}</span>
        <i className="sv-bar" aria-hidden />
      </div>
    );
  }
  return null;
}

function EmuDetail({ emu, onEmulators }: { emu: SaveEmulator; onEmulators(): void }) {
  const t = useT();
  const send = useEmuBackupNow();
  const from = stateFromText(emu, t);
  return (
    <section className="sess-main sv-main" aria-label={emu.name}>
      <header className="sv-head">
        <div>
          <h2>{emu.name}</h2>
          <p className="sv-meta">
            <span>{t(emu.states ? "saves.emu.both" : "saves.emu.savesOnly")}</span>
            <span>{t("saves.emu.noSlots")}</span>
            <span>{t("saves.emu.version", { v: emu.version })}</span>
          </p>
        </div>
        <div className="sv-acts">
          <Button variant="outline" size="sm" onClick={onEmulators}>
            {t("saves.emu.configure")}
          </Button>
          <Button disabled={send.pending} onClick={() => send.run(emu)}>
            <CloudUpIcon /> {t("saves.emu.sendNow")}
          </Button>
        </div>
      </header>
      <p className="sv-note">{t("saves.emu.note", { emu: emu.name })}</p>
      {emu.states && <StateWarning emu={emu} short />}
      {from && (
        <p className="sv-warn" role="status">
          {from}
        </p>
      )}
      <table className="sv-slots">
        <thead>
          <tr>
            <th>{t("saves.col.file")}</th>
            <th>{t("saves.col.kind")}</th>
            <th>{t("saves.col.changed")}</th>
            <th>{t("saves.col.pc")}</th>
          </tr>
        </thead>
        <tbody>
          {emu.files.map((f, k) => (
            <tr key={f.name} style={{ "--i": k } as CSSProperties}>
              <td className="sv-w sv-n">{f.name}</td>
              <td>{t(f.kind === "state" ? "saves.kind.state" : "saves.kind.save")}</td>
              <td>{whenText(f.changedAt, t)}</td>
              <td>{f.pc && <span className="sv-pc"><PcIcon /> {f.pc}</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
