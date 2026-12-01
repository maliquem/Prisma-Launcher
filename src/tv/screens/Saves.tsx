/** Backup de saves no modo TV (mock 2026-11-28, aba 6): o bloco da página do jogo, a tela dos slots e a aba do Início. */
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import * as api from "../../data/api";
import { useT } from "../../data/i18n";
import { useRunning } from "../../data/running";
import {
  cleanLabel,
  openSavesPrisma,
  orderSlots,
  saveOf,
  slotLimit,
  SLOTS_MAX,
  SLOTS_MIN,
  SOURCE_LABEL,
  steamModeOf,
  useSaveEnable,
  useSaveGame,
  useSaves,
  useSavesEmulator,
  useSaveSlotEdit,
  useSaveSlots,
  type SaveEmulator,
  type SaveGame,
  type SavesOverview,
  type SaveSlot,
  type SteamBack,
  type SteamMode,
} from "../../data/saves";
import { useLibrary } from "../../desktop/LibraryContext";
import {
  steamBackGames,
  steamBackText,
  useBackupNow,
  useCandidate,
  useEmuBackupNow,
  useEmuPickFolder,
  useKeepLauncherOnly,
  useLauncherOnly,
  usePickFolder,
  useRunRestore,
} from "../../desktop/saves/dialogs";
import { cloudText, libIds, libLookup, mb, noBridgeText, offDoneText, saveErrorText, StateChip, stateFromText, stateText, when, whenText } from "../../desktop/saves/parts";
import AnimatedNumber from "../../ui/AnimatedNumber";
import { GearIcon, PinIcon } from "../../ui/icons";
import Skeleton from "../../ui/Skeleton";
import { useToast } from "../../ui/Toast";
import { useFocus, useFocusAction } from "../focus/Focus";
import { buttonNames } from "../glyphs";
import type { Action } from "../input/pad";
import { usePadKind } from "../input/useInput";
import { useLayer } from "../overlays/layer";
import type { HintAction } from "../ui/Glyph";
import { HintBar } from "../ui/HintBar";
import { OptionRow } from "../ui/OptionRow";
import { Press } from "../ui/Press";
import { ActionRow, useRowsScreen } from "../ui/Rows";
import { TextEntry } from "./Edit";
import "../../desktop/saves/saves.css";

const SLOT_STEPS = [SLOTS_MIN, 2, 3, 5, 10, 15, 20, 30, 50, 100, 200, 500, SLOTS_MAX];

/** Passos de slots 1–1000 garantindo que o valor atual fique na volta do controle. */
export function slotStepOptions(current: number) {
  return [...new Set([...SLOT_STEPS, current])]
    .filter((n) => n >= SLOTS_MIN && n <= SLOTS_MAX)
    .sort((a, b) => a - b)
    .map((n) => ({ value: String(n), label: String(n) }));
}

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
        <span>{noBridgeText(o, t).title}</span>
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
  const isDrive = !s && !!o?.driveGames.includes(game.name);
  const slotsQ = useSaveSlots(o?.bridge === "ready" && (isDrive || (s && s.state !== "nopath")) ? (s?.name ?? game.name) : null);
  const slots = useMemo(() => orderSlots(slotsQ.data ?? []), [slotsQ.data]);
  const backup = useBackupNow();
  const pin = useSaveSlotEdit();
  const enable = useSaveEnable();
  const toast = useToast();
  const pick = usePickFolder();
  const libGame = useLibrary().games.find((g) => g.id === game.id);
  // Com o jogo aberto a pasta do save está em uso: restaurar espera ele fechar.
  const ids = libIds(libGame);
  const running = useRunning(ids);
  const [back, showBack, closeBack] = useSteamBackDrawer();
  const restore = useRunRestore(ids, (files) => showBack(files));
  const [ask, setAsk] = useState<SaveSlot | null>(null);
  // O jogo abriu com a gaveta aberta: ela fecha (restaurar espera o jogo fechar).
  useEffect(() => {
    if (running) setAsk(null);
  }, [running]);
  const [naming, setNaming] = useState<SaveSlot | null>(null);
  const [enabling, setEnabling] = useState(false);
  const [config, setConfig] = useState(false);

  const { pushLayer, setFocus } = focus;
  useEffect(() => (root.current ? pushLayer(root.current) : undefined), [pushLayer]);
  // Ao chegar (e quando os slots ou o estado mudam de forma), o foco vai ao primeiro slot que dá para restaurar.
  const shape = `${o?.bridge}-${!!s}-${isDrive}-${s?.state === "nopath"}-${slotsQ.isSuccess}`;
  useEffect(() => {
    const el = root.current;
    // O mais novo que dá para restaurar; os fixos no topo só se não houver outro.
    setFocus(
      el?.querySelector<HTMLElement>(".tv-svslot:not([data-cur]):not([data-pin])") ??
        el?.querySelector<HTMLElement>(".tv-svslot:not([data-cur])") ??
        el?.querySelector<HTMLElement>(".tv-svmsg [data-f]") ??
        el?.querySelector<HTMLElement>("[data-f]"),
    );
  }, [setFocus, shape]);

  const busy = !!s && (backup.pending === s.name || s.state === "up");
  const ready = o?.bridge === "ready" && !!s && s.state !== "nopath";
  const f = focus.focused;
  const shown = slots.find((x) => x.name === f?.dataset.slot);
  useFocusAction(root, (a) => {
    if (config) return false;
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

  const linkDrive = () =>
    void api
      .pickFolder()
      .then((dir) => {
        if (!dir) return;
        return enable.mutateAsync({
          name: game.name,
          gameId: libGame?.id ?? (game.id >= 0 ? game.id : null),
          source: libGame ? (SOURCE_LABEL[libGame.source] ?? "PC") : "PC",
          savePath: dir,
        });
      })
      .catch((e) => toast.show(saveErrorText(e, t), { tone: "error" }));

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
  else if (o.bridge !== "ready") main = <NoBridge o={o} onRetry={() => void q.refetch()} />;
  else if (isDrive)
    main = (
      <Message title={t("saves.inDrive")} body={t("saves.inDriveNote", { game: game.name })}>
        {slots.length > 0 && <p className="tv-svpc">{t("saves.inDriveSlots", { count: slots.length })}</p>}
        <Press className="tv-pill tv-sesretry" onPress={linkDrive}>
          {t("saves.pickFolder")}
        </Press>
      </Message>
    );
  else if (!s)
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
      <div className="tv-bar tv-abar" style={naming || config ? HIDE : undefined}>
        <span className="tv-acrumb">
          {game.name} <b>{t("nav.saves")}</b>
        </span>
        {s && o?.bridge === "ready" && (
          <Press className="tv-pill sm tv-svcfg-btn" onPress={() => setConfig(true)}>
            <GearIcon /> {t("saves.configure")}
          </Press>
        )}
      </div>
      <div className="tv-svwrap" style={naming || config ? HIDE : undefined}>
        {main}
      </div>
      {!ask && !enabling && !naming && !back && !config && <HintBar items={hints} />}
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
      {config && s && o?.bridge === "ready" && (
        <GameConfigOverlay
          game={s}
          overview={o}
          onClose={() => setConfig(false)}
          onSteamBack={(files, offGame) => showBack(files, offGame)}
        />
      )}
      {back && <SteamBackDrawer files={back.files} game={s?.name ?? back.off?.name ?? game.name} off={back.off} onClose={closeBack} />}
      {enabling && o && <EnableDrawer game={game} steamMode={o.config.steamMode} steamRunning={o.steamRunning} onClose={() => setEnabling(false)} />}
    </div>
  );
}

/** Sem o Prisma pronto (não instalado, sem login, função Backup desligada ou versão velha): o que fazer, com o botão. */
function NoBridge({ o, onRetry }: { o: SavesOverview; onRetry: () => void }) {
  const t = useT();
  const toast = useToast();
  const text = noBridgeText(o, t);
  return (
    <Message title={text.title} body={text.body}>
      <div className="tv-acts">
        <Press
          className="tv-pill tv-sesretry"
          onPress={() => void (o.bridge === "noPrisma" ? api.downloadPrisma() : openSavesPrisma()).catch((e) => toast.show(saveErrorText(e, t), { tone: "error" }))}
        >
          {text.action}
        </Press>
        {o.bridge === "disabled" && (
          <Press className="tv-pill tv-sesretry" onPress={onRetry}>
            {t("common.retry")}
          </Press>
        )}
      </div>
    </Message>
  );
}

/**
 * A aba Saves do Início: o resumo à esquerda e os jogos e emuladores com backup à direita. A abre os slots
 * do jogo (B volta à aba) ou envia o emulador; X faz o backup do jogo em foco. Vazia, leva à Biblioteca.
 */
export function SavesTab({ onOpen, onLibrary }: { onOpen(game: Game): void; onLibrary(): void }) {
  const t = useT();
  const root = useRef<HTMLDivElement>(null);
  const focus = useFocus();
  const q = useSaves();
  const o = q.data;
  const lib = useLibrary();
  const backup = useBackupNow();
  const send = useEmuBackupNow();
  const [cfgEmuId, setCfgEmuId] = useState<string | null>(null);
  const ready = o?.bridge === "ready" ? o : null;
  const emus = ready?.emulators.filter((e) => e.saves) ?? [];
  const cfgEmu = cfgEmuId ? ready?.emulators.find((e) => e.id === cfgEmuId) ?? null : null;
  const libOf = libLookup(lib.games);

  // Ao chegar o conteúdo, o foco vai à primeira linha; com o foco em outra camada (os slots por cima), não rouba.
  const shape = `${q.status}-${o?.bridge}-${ready?.games.length}-${emus.length}-${ready?.driveGames.length}`;
  const { setFocus } = focus;
  useEffect(() => {
    const el = focus.focused;
    if (el?.isConnected && !root.current?.contains(el)) return;
    if (el?.isConnected && (el.dataset.svg !== undefined || el.dataset.sve !== undefined || el.dataset.svd !== undefined)) return;
    setFocus(root.current?.querySelector<HTMLElement>("[data-f]") ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [setFocus, shape]);

  const f = focus.focused && root.current?.contains(focus.focused) ? focus.focused : null;
  const fg = ready?.games.find((g) => g.name === f?.dataset.svg);
  const fe = emus.find((e) => e.id === f?.dataset.sve);
  const fd = ready?.driveGames.find((d) => d === f?.dataset.svd);
  const busy = (g: SaveGame) => backup.pending === g.name || g.state === "up" || g.state === "nopath";
  useFocusAction(root, (a) => {
    if (cfgEmu) return false;
    if (a === "details") {
      if (fg && !busy(fg)) backup.run(fg.name);
      return true;
    }
    if (a === "view" && fe) {
      setCfgEmuId(fe.id);
      return true;
    }
    // Y: os filtros da biblioteca não valem aqui.
    return a === "filters";
  });

  const hints: [HintAction, string][] = [];
  if (fg) {
    hints.push(["confirm", t("tv.saves.openSlots")]);
    if (!busy(fg)) hints.push(["details", t("saves.backupNow")]);
  } else if (fd) {
    hints.push(["confirm", t("tv.saves.openSlots")]);
  } else if (fe) {
    if (!send.pending) hints.push(["confirm", t("saves.emu.sendNow")]);
    hints.push(["view", t("tv.saves.cfgEmu")]);
  } else if (f?.tagName === "BUTTON") hints.push(["confirm", t("tv.select")]);
  if (f?.dataset.g) hints.push(["view", t("tv.gameMenu")]);
  hints.push(["lbrb", t("tv.sections")], ["menu", t("tv.menu")]);

  // Carregando: o esqueleto já no desenho da aba (resumo e lista).
  if (q.isLoading)
    return (
      <div ref={root} className="tv-abody" data-testid="tv-saves-tab">
        <aside className="tv-aleft tv-asum">
          <Skeleton height={420} />
        </aside>
        <div className="tv-aright">
          <Skeleton height={560} />
        </div>
        <HintBar items={hints} />
      </div>
    );
  let body: ReactNode = null;
  if (q.isError || !o)
    body = (
      <Message title={t("state.loadFailed")} body={saveErrorText(q.error, t)}>
        <Press className="tv-pill tv-sesretry" onPress={() => void q.refetch()}>
          {t("common.retry")}
        </Press>
      </Message>
    );
  else if (!ready) body = <NoBridge o={o} onRetry={() => void q.refetch()} />;
  else if (ready.games.length === 0 && emus.length === 0 && ready.driveGames.length === 0)
    body = (
      <Message title={t("saves.none.title")} body={t("tv.saves.noneBody")}>
        <Press className="tv-pill tv-sesretry" onPress={onLibrary}>
          {t("tv.saves.toLibrary")}
        </Press>
      </Message>
    );
  if (body || !ready)
    return (
      <div ref={root} className="tv-svwrap" data-testid="tv-saves-tab">
        {body}
        <HintBar items={hints} />
      </div>
    );

  const lastAt = Math.max(0, ...ready.games.map((x) => x.last?.at ?? 0), ...emus.map((x) => x.last?.at ?? 0));
  let k = 0;
  return (
    <div ref={root} className="tv-abody" data-testid="tv-saves-tab">
      <aside className="tv-aleft tv-asum">
        <span className="tv-lbl">{t("tv.saves.withBackup")}</span>
        <div className="tv-abig">
          <AnimatedNumber value={ready.games.length} />
        </div>
        <span className="tv-svstatus">{t(ready.prismaOpen ? "saves.driveOn" : "saves.prismaClosed")}</span>
        <dl>
          <div>
            <dt>{t("saves.num.slots")}</dt>
            <dd>{ready.games.reduce((n, x) => n + x.slotCount, 0)}</dd>
          </div>
          <div>
            <dt>{t("saves.num.drive")}</dt>
            <dd>{mb(ready.games.reduce((n, x) => n + x.driveBytes, 0))}</dd>
          </div>
          <div>
            <dt>{t("saves.emulators")}</dt>
            <dd>{emus.length}</dd>
          </div>
          <div>
            <dt>{t("saves.num.last")}</dt>
            <dd>{lastAt ? when(lastAt, t).day : "—"}</dd>
          </div>
        </dl>
      </aside>
      <div className="tv-aright">
        <div className="tv-sl tv-svlist" data-sy data-pad="40">
          {ready.games.length > 0 && <span className="tv-lbl">{t("saves.pcGames")}</span>}
          {ready.games.map((x) => {
            const id = libOf(x)?.id ?? null;
            return (
              <Press
                key={x.name}
                className="tv-svslot tv-svrow"
                data-svg={x.name}
                data-g={id ?? undefined}
                style={{ "--k": Math.min(k++, 12) } as CSSProperties}
                onPress={() => onOpen({ id: id ?? -1, name: x.name })}
              >
                <span>
                  <b>{x.name}</b>
                  <StateChip state={x.state} text={stateText(x, t)} />
                </span>
                <span className="tv-svpc">{x.last ? `${whenText(x.last.at, t)} · ${x.last.pc}` : t("saves.never")}</span>
              </Press>
            );
          })}
          {emus.length > 0 && <span className="tv-lbl">{t("saves.emulators")}</span>}
          {emus.map((e) => {
            const from = stateFromText(e, t);
            return (
              <Fragment key={e.id}>
                <Press
                  className="tv-svslot tv-svrow"
                  data-sve={e.id}
                  style={{ "--k": Math.min(k++, 12) } as CSSProperties}
                  onPress={() => !send.pending && send.run(e)}
                >
                  <span>
                    <b>{e.name}</b>
                  </span>
                  <span className="tv-svpc">{e.last ? `${whenText(e.last.at, t)} · ${e.last.pc}` : t(e.states ? "saves.emu.both" : "saves.emu.savesOnly")}</span>
                </Press>
                {from && (
                  <p className="sv-warn tv-svnote" role="note">
                    {from}
                  </p>
                )}
              </Fragment>
            );
          })}
          {ready.driveGames.length > 0 && <span className="tv-lbl">{t("saves.inDrive")}</span>}
          {ready.driveGames.map((name) => (
            <Press
              key={name}
              className="tv-svslot tv-svrow"
              data-svd={name}
              style={{ "--k": Math.min(k++, 12) } as CSSProperties}
              onPress={() => onOpen({ id: -1, name })}
            >
              <span>
                <b>{name}</b>
              </span>
              <span className="tv-svpc">{t("saves.inDriveTag")}</span>
            </Press>
          ))}
        </div>
      </div>
      {!cfgEmu && <HintBar items={hints} />}
      {cfgEmu && <EmuSavesOverlay emu={cfgEmu} onClose={() => setCfgEmuId(null)} />}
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
  return (
    <Press as="li" onPress={onPress} style={{ "--k": i } as CSSProperties}>
      <span className="tv-gm-l">{label}</span>
      {sub && <span className="tv-gm-v">{sub}</span>}
    </Press>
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

export type SteamBackState = { files: SteamBack; off?: SaveGame };

/**
 * O estado da gaveta do `steamBack`. Com a tela já fechada (B antes da resposta), cai num aviso que some
 * sozinho: o botão do aviso não é alcançável pelo controle.
 */
export function useSteamBackDrawer(): [SteamBackState | null, (files: SteamBack, off?: SaveGame) => void, () => void] {
  const t = useT();
  const toast = useToast();
  const [back, setBack] = useState<SteamBackState | null>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => void (alive.current = false);
  }, []);
  const show = useCallback(
    (files: SteamBack, off?: SaveGame) => {
      if (alive.current) setBack({ files, off });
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
export function SteamBackDrawer({ files, game, off, onClose }: { files: SteamBack; game: string | null; off?: SaveGame; onClose(): void }) {
  const t = useT();
  const only = useLauncherOnly();
  const keep = useKeepLauncherOnly();
  return (
    <Drawer
      title={t("saves.back.title")}
      testId="tv-steamback"
      cancel={t("saves.back.keep")}
      confirm={t(off ? "saves.back.keepOn" : "saves.back.switch")}
      onClose={onClose}
      onConfirm={() => {
        if (off) keep(off);
        else only(steamBackGames(files, game));
        onClose();
      }}
    >
      <p>{t("saves.back.body", { files: steamBackText(files, t) })}</p>
      <p className="sv-warn" role="note">
        {t(off ? "saves.back.offerOff" : "saves.back.offer")}
      </p>
    </Drawer>
  );
}

/** Configuração do backup de um jogo na TV: slots 1–1000, pasta customizada, Steam Cloud e desligar backup. */
export function GameConfigOverlay({
  game,
  overview,
  onClose,
  onSteamBack,
}: {
  game: SaveGame;
  overview: SavesOverview;
  onClose(): void;
  onSteamBack(files: SteamBack, off?: SaveGame): void;
}) {
  const t = useT();
  const toast = useToast();
  const ref = useRef<HTMLDivElement>(null);
  const set = useSaveGame();
  const pick = usePickFolder();
  useRowsScreen(ref, onClose);
  const live = (useSaves().data?.bridge === "ready" ? useSaves().data : null)?.games.find((g) => g.name === game.name) ?? game;
  const liveOverview = (useSaves().data?.bridge === "ready" ? useSaves().data : null) ?? overview;
  const own = live.keep !== null;
  const n = slotLimit(live, liveOverview.config);
  const mode = steamModeOf(live, liveOverview.config);
  const fail = (e: unknown) => toast.show(saveErrorText(e, t), { tone: "error" });

  return (
    <div ref={ref} className="tv-screen tv-lines" data-testid="tv-save-config">
      <div className="tv-rhead">
        <h1>{t("saves.cfg.title", { game: live.name })}</h1>
      </div>
      <div className="tv-rbody" data-sy data-pad="140">
        <OptionRow
          kind="toggle"
          label={t("saves.cfg.on")}
          hint={t("saves.cfg.onHint")}
          value
          onChange={() => {
            void set.mutateAsync({ game: live.name, on: false }).then((r) => {
              toast.show(offDoneText(live, liveOverview, t));
              if (r.length) onSteamBack(r, live);
            }, fail);
            onClose();
          }}
        />
        <OptionRow
          kind="cycle"
          label={t("saves.cfg.slots")}
          hint={t("saves.cfg.slotsHint")}
          value={own ? "own" : "general"}
          options={[
            { value: "general", label: t("saves.cfg.slotsGeneral", { n: liveOverview.config.keepDefault }) },
            { value: "own", label: t("saves.cfg.slotsOwn") },
          ]}
          onChange={(v) => void set.mutateAsync({ game: live.name, keep: v === "own" ? n : null }).catch(fail)}
        />
        <OptionRow
          kind="cycle"
          label={t("saves.cfg.slotsOwn")}
          disabled={!own}
          value={String(n)}
          options={slotStepOptions(n)}
          onChange={(v) => void set.mutateAsync({ game: live.name, keep: Number(v) }).catch(fail)}
        />
        <ActionRow
          label={t("saves.cfg.path")}
          hint={live.savePath ?? t("saves.cfg.pathNone")}
          onPress={() => pick(live.name)}
        />
        {mode !== null && (
          <OptionRow
            kind="cycle"
            label={t("saves.cfg.cloud")}
            hint={`${t(`saves.mode.${mode}Hint`)} ${cloudText(live, liveOverview.config, t)}`}
            value={live.steamMode ?? "general"}
            options={[
              { value: "general", label: t("saves.cfg.modeGeneral", { mode: t(`saves.mode.${liveOverview.config.steamMode}`) }) },
              { value: "together", label: t("saves.mode.together") },
              { value: "launcherOnly", label: t("saves.mode.launcherOnly") },
            ]}
            onChange={(v) =>
              void set
                .mutateAsync({ game: live.name, steamMode: v === "general" ? null : (v as SteamMode) })
                .then((r) => {
                  if (r.length) onSteamBack(r);
                }, fail)
            }
          />
        )}
        <p className="tv-note">
          {t("saves.cfg.sync")}:{" "}
          {mode === "together"
            ? t("saves.cfg.syncSteam")
            : t(liveOverview.config.syncBeforeLaunch ? "saves.cfg.syncOn" : "saves.cfg.syncOff")}
        </p>
      </div>
      <HintBar
        items={[
          ["confirm", t("tv.select")],
          ["back", t("tv.back")],
        ]}
      />
    </div>
  );
}

/** Configuração de backup de saves de um emulador na TV (paridade com EmuSaves). */
export function EmuSavesOverlay({ emu, onClose }: { emu: SaveEmulator; onClose(): void }) {
  const t = useT();
  const toast = useToast();
  const ref = useRef<HTMLDivElement>(null);
  const ov = useSaves().data;
  const cur = (ov?.bridge === "ready" ? ov.emulators.find((x) => x.id === emu.id) : undefined) ?? emu;
  const set = useSavesEmulator();
  const pick = useEmuPickFolder();
  const send = useEmuBackupNow();
  const fail = (e: unknown) => toast.show(saveErrorText(e, t), { tone: "error" });
  const from = stateFromText(cur, t);
  useRowsScreen(ref, onClose);

  return (
    <div ref={ref} className="tv-screen tv-lines" data-testid="tv-emu-saves">
      <div className="tv-rhead">
        <h1>{cur.name}</h1>
      </div>
      <div className="tv-rbody" data-sy data-pad="140">
        {!cur.dir ? (
          <>
            <p className="tv-note">{t("saves.emu.noDir", { emu: cur.name })}</p>
            <ActionRow label={t("saves.emu.pickDir")} onPress={() => pick(cur.id)} />
          </>
        ) : (
          <>
            <OptionRow
              kind="toggle"
              label={t("saves.emu.saves")}
              hint={t(cur.hasStates ? "saves.emu.savesHint" : "saves.emu.noStates")}
              value={!!cur.saves}
              onChange={(v) => set.mutate({ id: cur.id, saves: v, states: v ? cur.states : false }, { onError: fail })}
            />
            {cur.hasStates && (
              <OptionRow
                kind="toggle"
                label={t("saves.emu.states")}
                hint={t("saves.emu.statesHint")}
                value={cur.states}
                disabled={!cur.saves}
                onChange={(v) => set.mutate({ id: cur.id, states: v }, { onError: fail })}
              />
            )}
            <ActionRow label={t("saves.emu.otherFolder")} hint={cur.dir} onPress={() => pick(cur.id)} />
            {cur.saves && (
              <ActionRow
                label={t("saves.emu.sendNow")}
                hint={cur.last ? whenText(cur.last.at, t) : undefined}
                onPress={() => !send.pending && send.run(cur)}
              />
            )}
            {cur.saves && cur.states && (
              <p className="tv-note">{t("saves.stateWarn", { emu: cur.name })}</p>
            )}
            {cur.saves && from && <p className="tv-note">{from}</p>}
            <p className="tv-note">{t("saves.emu.noSlotsNote")}</p>
          </>
        )}
      </div>
      <HintBar
        items={[
          ["confirm", t("tv.select")],
          ["back", t("tv.back")],
        ]}
      />
    </div>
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
