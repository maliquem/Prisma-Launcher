/** Backup de saves no modo TV (mock 2026-11-28, aba 6): o bloco da página do jogo e a tela dos slots. */
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import * as api from "../../data/api";
import { useT } from "../../data/i18n";
import { useRunning } from "../../data/running";
import {
  cleanLabel,
  openSavesPrisma,
  orderSlots,
  saveOf,
  slotLimit,
  steamModeOf,
  useSaveEnable,
  useSaves,
  useSaveSlotEdit,
  useSaveSlots,
  type SaveGame,
  type SaveSlot,
  type SteamBack,
  type SteamMode,
} from "../../data/saves";
import { useLibrary } from "../../desktop/LibraryContext";
import { steamBackGames, steamBackText, useBackupNow, useCandidate, useLauncherOnly, usePickFolder, useRunRestore } from "../../desktop/saves/dialogs";
import { libIds, mb, saveErrorText, StateChip, stateText, when, whenText } from "../../desktop/saves/parts";
import { PinIcon } from "../../ui/icons";
import Skeleton from "../../ui/Skeleton";
import { useToast } from "../../ui/Toast";
import { useFocus, useFocusAction } from "../focus/Focus";
import { buttonNames } from "../glyphs";
import type { Action } from "../input/pad";
import { usePadKind } from "../input/useInput";
import { useLayer } from "../overlays/layer";
import type { HintAction } from "../ui/Glyph";
import { HintBar } from "../ui/HintBar";
import { Press } from "./Achievements";
import { TextEntry } from "./Edit";
import "../../desktop/saves/saves.css";

type Game = { id: number; name: string };

/** Nas gavetas, X e Y são da tela de baixo. */
const swallow = (a: Action) => a === "filters" || a === "details";

/** Bloco Saves da página do jogo: o estado, o último backup e quantos slots. A abre a tela. */
export function SavesTile({ game, onPress }: { game: Game; onPress(): void }) {
  const t = useT();
  const kind = usePadKind();
  const o = useSaves().data;
  const s = saveOf(o, game);
  const a = buttonNames(kind, t("common.guide")).a;
  let body;
  if (!o) body = <Skeleton height={56} />;
  else if (o.bridge !== "ready")
    body = (
      <>
        <b>{t("tv.saves.needPrisma")}</b>
        <span>{t(o.bridge === "noPrisma" ? "saves.noPrisma.title" : "saves.noLogin.title")}</span>
      </>
    );
  else if (!s)
    body = (
      <>
        <b>{t("tv.saves.off")}</b>
        <span>{t("tv.saves.tileEnable", { a })}</span>
      </>
    );
  else
    body = (
      <>
        <StateChip state={s.state} text={stateText(s, t)} />
        <span>
          {s.last ? t("tv.saves.tileLast", { when: whenText(s.last.at, t), pc: s.last.pc }) : t("saves.never")}
          <small>{t("tv.saves.tileSlots", { count: s.slotCount, n: slotLimit(s, o.config), a })}</small>
        </span>
      </>
    );
  return (
    <Press className="tv-panel tv-svtile" onPress={onPress} data-testid="tv-saves-tile">
      {body}
    </Press>
  );
}

// O fundo do teclado é 97% opaco: sem isto, a barra e a lista vazam entre as teclas. visibility guarda as caixas para o foco voltar.
const HIDE = { visibility: "hidden" } as const;

/** Os slots de um jogo, por cima da página dele: A restaura (com gaveta de confirmação), X faz backup, Y fixa, B volta. */

export function Saves({ game, onBack }: { game: Game; onBack(): void }) {
  const t = useT();
  const root = useRef<HTMLDivElement>(null);
  const focus = useFocus();
  const q = useSaves();
  const o = q.data;
  const s = saveOf(o, game);
  const slotsQ = useSaveSlots(o?.bridge === "ready" && s && s.state !== "nopath" ? s.name : null);
  const slots = useMemo(() => orderSlots(slotsQ.data ?? []), [slotsQ.data]);
  const backup = useBackupNow();
  const pin = useSaveSlotEdit();
  const toast = useToast();
  const pick = usePickFolder();
  const libGame = useLibrary().games.find((g) => g.id === game.id);
  // Com o jogo aberto a pasta do save está em uso: restaurar espera ele fechar.
  const ids = libIds(libGame);
  const running = useRunning(ids);
  const [back, showBack, closeBack] = useSteamBackDrawer();
  const restore = useRunRestore(ids, showBack);
  const [ask, setAsk] = useState<SaveSlot | null>(null);
  // O jogo abriu com a gaveta aberta: ela fecha (restaurar espera o jogo fechar).
  useEffect(() => {
    if (running) setAsk(null);
  }, [running]);
  const [naming, setNaming] = useState<SaveSlot | null>(null);
  const [enabling, setEnabling] = useState(false);

  const { pushLayer, setFocus } = focus;
  useEffect(() => (root.current ? pushLayer(root.current) : undefined), [pushLayer]);
  // Ao chegar (e quando os slots ou o estado mudam de forma), o foco vai ao primeiro slot que dá para restaurar.
  const shape = `${o?.bridge}-${!!s}-${s?.state === "nopath"}-${slotsQ.isSuccess}`;
  useEffect(() => {
    const el = root.current;
    // O mais novo que dá para restaurar; os fixos no topo só se não houver outro.
    setFocus(
      el?.querySelector<HTMLElement>(".tv-svslot:not([data-cur]):not([data-pin])") ??
        el?.querySelector<HTMLElement>(".tv-svslot:not([data-cur])") ??
        el?.querySelector<HTMLElement>("[data-f]"),
    );
  }, [setFocus, shape]);

  const busy = !!s && (backup.pending === s.name || s.state === "up");
  const ready = o?.bridge === "ready" && !!s && s.state !== "nopath";
  const f = focus.focused;
  const shown = slots.find((x) => x.name === f?.dataset.slot);
  useFocusAction(root, (a) => {
    if (a === "back") onBack();
    else if (a === "details") {
      if (ready && !busy && s) backup.run(s.name);
    } else if (a === "view") {
      if (s && shown && !pin.isPending) setNaming(shown);
    } else if (a === "filters") {
      if (s && shown && !pin.isPending)
        pin.mutate(
          { game: s.name, slot: shown.name, pinned: !shown.pinned },
          { onError: (e) => toast.show(saveErrorText(e, t), { tone: "error" }) },
        );
    } else return false;
    return true;
  });

  const hints: [HintAction, string][] = [
    ...(f?.dataset.slot !== undefined
      ? shown && !shown.sameAsLocal && !running
        ? [["confirm", t("saves.restore")] as [HintAction, string]]
        : []
      : f && f.dataset.inert === undefined
        ? [["confirm", t("tv.select")] as [HintAction, string]]
        : []),
    ...(shown ? [["filters", t(shown.pinned ? "saves.slot.unpin" : "saves.slot.pinShort")] as [HintAction, string]] : []),
    ...(shown ? [["view", t("saves.slot.name")] as [HintAction, string]] : []),
    ...(ready && !busy ? [["details", t("saves.backupNow")] as [HintAction, string]] : []),
    ["back", t("tv.back")],
  ];

  let main;
  if (q.isLoading) main = <Skeleton height={420} />;
  else if (q.isError || !o)
    main = (
      <Message title={t("state.loadFailed")} body={saveErrorText(q.error, t)}>
        <Press className="tv-pill tv-sesretry" onPress={() => void q.refetch()}>
          {t("common.retry")}
        </Press>
      </Message>
    );
  else if (o.bridge !== "ready") {
    const noPrisma = o.bridge === "noPrisma";
    main = (
      <Message title={t(noPrisma ? "saves.noPrisma.title" : "saves.noLogin.title")} body={t(noPrisma ? "saves.noPrisma.body" : "saves.noLogin.body")}>
        <Press className="tv-pill tv-sesretry" onPress={() => void (noPrisma ? api.downloadPrisma() : openSavesPrisma()).catch((e) => toast.show(saveErrorText(e, t), { tone: "error" }))}>
          {t(noPrisma ? "saves.noPrisma.download" : "saves.noLogin.open")}
        </Press>
      </Message>
    );
  } else if (!s)
    main = (
      <Message title={t("tv.saves.off")} body={t("saves.add.body")}>
        <Press className="tv-pill tv-sesretry" onPress={() => setEnabling(true)}>
          {t("saves.add.confirm")}
        </Press>
      </Message>
    );
  else if (s.state === "nopath")
    main = (
      <Message title={t("saves.nopath.title")} body={t("saves.nopath.body", { game: s.name })}>
        <Press className="tv-pill tv-sesretry" onPress={() => pick(s.name)}>
          {t("saves.pickFolder")}
        </Press>
      </Message>
    );
  else
    main = (
      <div className="tv-sv">
        <div className="tv-svcol">
          <StateChip state={s.state} text={stateText(s, t)} />
          {slotsQ.isLoading ? (
            <Skeleton height={320} />
          ) : slotsQ.isError ? (
            <Press className="tv-pill tv-sesretry" onPress={() => void slotsQ.refetch()}>
              {t("common.retry")}
            </Press>
          ) : (
            <div className="tv-sl" data-sy data-pad="8">
              {slots.map((x, k) => {
                const w = when(x.at, t);
                return (
                  <Press
                    key={x.name}
                    className="tv-svslot"
                    data-slot={x.name}
                    data-cur={x.sameAsLocal ? "" : undefined}
                    data-before={x.beforeRestore ? "" : undefined}
                    data-pin={x.pinned ? "" : undefined}
                    style={{ "--k": k } as CSSProperties}
                    onPress={() => !x.sameAsLocal && !running && setAsk(x)}
                  >
                    <span>
                      <b>{x.label ?? `${w.day}, ${w.time}`}</b>
                      {x.pinned && (
                        <span className="sv-tag" data-k="pin">
                          <PinIcon filled /> {t("saves.tag.pinned")}
                        </span>
                      )}
                      {x.sameAsLocal ? (
                        <span className="sv-tag" data-k="cur">{t("saves.tag.cur")}</span>
                      ) : x.beforeRestore ? (
                        <span className="sv-tag" data-k="bef">{t("tv.saves.before")}</span>
                      ) : null}
                    </span>
                    <span className="tv-svpc">{x.pc}</span>
                  </Press>
                );
              })}
            </div>
          )}
        </div>
        {shown && <SlotDetail key={shown.name} game={s} slot={shown} running={running} />}
      </div>
    );

  return (
    <div ref={root} className="tv-screen tv-achs" data-testid="tv-saves">
      <div className="tv-bar tv-abar" style={naming ? HIDE : undefined}>
        <span className="tv-acrumb">
          {game.name} <b>{t("nav.saves")}</b>
        </span>
      </div>
      <div className="tv-svwrap" style={naming ? HIDE : undefined}>
        {main}
      </div>
      {!ask && !enabling && !naming && !back && <HintBar items={hints} />}
      {ask && s && o && (
        <RestoreDrawer
          game={s}
          slot={ask}
          limit={slotLimit(s, o.config)}
          together={steamModeOf(s, o.config) === "together"}
          onClose={() => setAsk(null)}
          onConfirm={() => {
            setAsk(null);
            restore(s, ask, false);
          }}
        />
      )}
      {naming && s && (
        <TextEntry
          label={t("saves.slot.name")}
          initial={naming.label ?? ""}
          onClose={() => setNaming(null)}
          onDone={(v) =>
            pin.mutate(
              { game: s.name, slot: naming.name, label: cleanLabel(v) },
              { onError: (e) => toast.show(saveErrorText(e, t), { tone: "error" }) },
            )
          }
        />
      )}
      {back && s && <SteamBackDrawer files={back} game={s.name} onClose={closeBack} />}
      {enabling && o && <EnableDrawer game={game} steamMode={o.config.steamMode} steamRunning={o.steamRunning} onClose={() => setEnabling(false)} />}
    </div>
  );
}

function Message({ title, body, children }: { title: string; body: string; children: ReactNode }) {
  return (
    <div className="tv-svmsg" role="status">
      <h2>{title}</h2>
      <p>{body}</p>
      {children}
    </div>
  );
}

/** O slot em foco, grande: quando, de que PC, o tamanho do .zip e onde está no Drive. */
function SlotDetail({ game, slot, running }: { game: SaveGame; slot: SaveSlot; running: boolean }) {
  const t = useT();
  const w = when(slot.at, t);
  return (
    <div className="tv-svdet" aria-live="polite">
      <span className="tv-lbl">{t(slot.sameAsLocal ? "saves.tag.cur" : slot.beforeRestore ? "saves.tag.before" : "tv.saves.slot")}</span>
      <div className="tv-svwhen">{slot.label ?? `${w.day}, ${w.time}`}</div>
      <dl>
        {slot.label && (
          <>
            <dt>{t("saves.col.when")}</dt>
            <dd>
              {w.day}, {w.time}
            </dd>
          </>
        )}
        {slot.pinned && (
          <>
            <dt>{t("saves.tag.pinned")}</dt>
            <dd>{t("saves.slot.pinnedNote")}</dd>
          </>
        )}
        <dt>{t("saves.col.pc")}</dt>
        <dd>{slot.pc}</dd>
        <dt>{t("saves.col.size")}</dt>
        <dd className="mono">.zip · {mb(slot.size)}</dd>
        <dt>{t("saves.num.drive")}</dt>
        <dd className="mono">{`Game Saves/Jogos de PC/${game.name}/${slot.name}`}</dd>
      </dl>
      {running && !slot.sameAsLocal && (
        <p className="sv-warn" role="note">
          {t("saves.restore.close")}
        </p>
      )}
    </div>
  );
}

/** Uma opção da gaveta (como as do menu do jogo). */
function Opt({ i, label, sub, onPress }: { i: number; label: string; sub?: string; onPress(): void }) {
  const ref = useRef<HTMLLIElement>(null);
  useFocusAction(ref, (a) => {
    if (a !== "confirm") return false;
    onPress();
    return true;
  });
  return (
    <li ref={ref} data-f style={{ "--k": i } as CSSProperties}>
      <span className="tv-gm-l">{label}</span>
      {sub && <span className="tv-gm-v">{sub}</span>}
    </li>
  );
}

/** Gaveta de confirmação: o foco começa em Cancelar, como no diálogo da janela. */
function Drawer({
  title,
  testId,
  children,
  confirm,
  sub,
  cancel,
  onConfirm,
  onClose,
}: {
  title: string;
  testId: string;
  children: ReactNode;
  confirm: string;
  sub?: string;
  /** O texto da primeira opção (fecha sem fazer nada); padrão Cancelar. */
  cancel?: string;
  onConfirm(): void;
  onClose(): void;
}) {
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);
  // A camada põe o foco no primeiro item: Cancelar.
  useLayer(ref, onClose, swallow);
  return (
    <div ref={ref} className="tv-ov tv-menu tv-gmenu tv-svask" data-testid={testId}>
      <div className="tv-dim" />
      <div className="tv-drawer right" role="dialog" aria-label={title}>
        <h2>{title}</h2>
        <div className="tv-svbody">{children}</div>
        <ul>
          <Opt i={0} label={cancel ?? t("common.cancel")} onPress={onClose} />
          <Opt i={1} label={confirm} sub={sub} onPress={onConfirm} />
        </ul>
      </div>
      <HintBar
        items={[
          ["confirm", t("tv.select")],
          ["back", cancel ?? t("common.cancel")],
        ]}
      />
    </div>
  );
}

function RestoreDrawer({
  game,
  slot,
  limit,
  together,
  onClose,
  onConfirm,
}: {
  game: SaveGame;
  slot: SaveSlot;
  limit: number;
  /** Jogo da Steam com o Steam Cloud junto: o Steam Cloud desliga até a Steam fechar de novo. */
  together: boolean;
  onClose(): void;
  onConfirm(): void;
}) {
  const t = useT();
  const w = when(slot.at, t);
  return (
    <Drawer
      title={t("saves.restore.title", { day: w.day, time: w.time })}
      testId="tv-restore"
      confirm={t("saves.restore.confirm")}
      sub={mb(slot.size)}
      onConfirm={onConfirm}
      onClose={onClose}
    >
      <p>
        {t("saves.restore.body", { game: game.name, pc: slot.pc })} {t("saves.restore.before", { n: limit })}
      </p>
      <p>{t("saves.restore.close")}</p>
      {together && (
        <p className="sv-warn" role="note">
          {t("saves.restore.steam")}
        </p>
      )}
    </Drawer>
  );
}

/**
 * O estado da gaveta do `steamBack`. Com a tela já fechada (B antes da resposta), cai num aviso que some
 * sozinho: o botão do aviso não é alcançável pelo controle.
 */
export function useSteamBackDrawer(): [SteamBack | null, (files: SteamBack) => void, () => void] {
  const t = useT();
  const toast = useToast();
  const [back, setBack] = useState<SteamBack | null>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => void (alive.current = false);
  }, []);
  const show = useCallback(
    (files: SteamBack) => {
      if (alive.current) setBack(files);
      else toast.show(t("saves.back.body", { files: steamBackText(files, t) }), { duration: 10000 });
    },
    [t, toast],
  );
  return [back, show, useCallback(() => setBack(null), [])];
}

/**
 * O `steamBack` na TV (o botão do aviso da janela não é alcançável pelo controle): a nuvem da Steam vai trazer
 * arquivos de volta; oferece Só o Launcher. `game: null` = troca geral (`"<jogo>: <arquivo>"`).
 */
export function SteamBackDrawer({ files, game, onClose }: { files: SteamBack; game: string | null; onClose(): void }) {
  const t = useT();
  const only = useLauncherOnly();
  return (
    <Drawer
      title={t("saves.back.title")}
      testId="tv-steamback"
      cancel={t("saves.back.keep")}
      confirm={t("saves.back.switch")}
      onClose={onClose}
      onConfirm={() => {
        only(steamBackGames(files, game));
        onClose();
      }}
    >
      <p>{t("saves.back.body", { files: steamBackText(files, t) })}</p>
      <p className="sv-warn" role="note">
        {t("saves.back.offer")}
      </p>
    </Drawer>
  );
}

/** Ligar o backup de um jogo sem ele, com a pasta do PCGamingWiki. */
function EnableDrawer({
  game,
  steamMode,
  steamRunning,
  onClose,
}: {
  game: Game;
  /** O modo geral: um jogo novo nasce nele. */
  steamMode: SteamMode;
  steamRunning: boolean;
  onClose(): void;
}) {
  const t = useT();
  const toast = useToast();
  const enable = useSaveEnable();
  const lib = useLibrary();
  const c = useCandidate(lib.games.find((g) => g.id === game.id) ?? null);
  const cloudOff = c?.source === "Steam" && steamMode === "launcherOnly";
  return (
    <Drawer
      title={t("saves.add.title", { game: game.name })}
      testId="tv-enable"
      confirm={t("saves.add.confirm")}
      onClose={onClose}
      onConfirm={() => {
        if (!c || enable.isPending) return;
        enable.mutate(
          { gameId: c.gameId, name: c.name, source: c.source, savePath: c.savePath },
          {
            onSuccess: () => {
              toast.show(t(cloudOff && steamRunning ? "saves.add.doneSteam" : "saves.add.done", { game: c.name }));
              onClose();
            },
            onError: (e) => toast.show(saveErrorText(e, t), { tone: "error" }),
          },
        );
      }}
    >
      <p>{t("saves.add.body")}</p>
      {cloudOff && (
        <p className="sv-warn" role="note">
          {t("saves.add.cloud")} {steamRunning && t("saves.add.steamOpen")}
        </p>
      )}
      <p className="mono">{c?.savePath ?? t("saves.cfg.pathNone")}</p>
    </Drawer>
  );
}
