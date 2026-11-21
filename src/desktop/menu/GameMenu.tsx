import { createContext, useCallback, useContext, useMemo, useRef, useState, type FormEvent, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import { AnimatePresence } from "motion/react";
import { useQueryClient } from "@tanstack/react-query";
import * as api from "../../data/api";
import { useT } from "../../data/i18n";
import { keys } from "../../data/keys";
import {
  useAddToCollection,
  useBackloggdGame,
  useBackloggdStatus,
  useCaptures,
  useCollections,
  useCreateCollection,
  useGameMenuInfo,
  useHltbGame,
  usePcgw,
  usePrisma,
  usePrismaOptions,
  useRaMatch,
  useRemoveFromCollection,
  useRemoveGame,
  useSaveGameEdit,
  useSetFavorite,
  useSetHidden,
} from "../../data/queries";
import {
  BACKLOGGD_STATUSES,
  type ArtKind,
  type GameOption,
  type GameSummary,
  type PrismaSet,
  type ShareMode,
} from "../../data/types";
import Button from "../../ui/Button";
import ContextMenu, { type MenuEntry, type MenuItem } from "../../ui/ContextMenu";
import {
  ArrowRightIcon,
  CopyIcon,
  DiskIcon,
  DownloadIcon,
  EyeOffIcon,
  FlagIcon,
  FolderIcon,
  ImageIcon,
  LinkIcon,
  ListIcon,
  PencilIcon,
  PlayIcon,
  PrismaIcon,
  ShortcutIcon,
  StarIcon,
  StoreIcon,
  TrashIcon,
  UninstallIcon,
} from "../../ui/icons";
import { useErrorToast, useToast } from "../../ui/Toast";
import { useConfirm, type ConfirmOptions } from "../edit/ConfirmDialog";
import DialogFrame from "../edit/DialogFrame";
import { formatBytes } from "../edit/game/tabs/Install";
import { storesOf } from "../grid/storeChoice";
import { useLaunch } from "../grid/useLaunch";
import { useLibrary } from "../LibraryContext";

/** Pedido de abrir o menu: os jogos (um, ou os marcados na Grade), o ponto e quem recebe o foco de volta. */
export interface MenuRequest {
  ids: number[];
  x: number;
  y: number;
  opener: HTMLElement | null;
}

const Ctx = createContext<(r: MenuRequest) => void>(() => {});
/** Abre o menu de botão direito do jogo. */
export const useOpenGameMenu = () => useContext(Ctx);

/** A tecla Menu ou Shift+F10: o mesmo que o botão direito, pelo teclado. */
export function isMenuKey(e: { key: string; shiftKey: boolean }): boolean {
  return e.key === "ContextMenu" || (e.shiftKey && e.key === "F10");
}

/** Onde o menu aberto pelo teclado aparece: um pouco para dentro do item focado. */
export function keyPoint(el: Element): { x: number; y: number } {
  const r = el.getBoundingClientRect();
  return { x: r.left + 24, y: r.top + 24 };
}

/**
 * Botão direito e tecla Menu numa área de um jogo só (faixa de destaque, herói da página). O foco
 * volta a quem o tinha.
 */
export function useGameMenuTarget(id: number) {
  const open = useOpenGameMenu();
  return {
    onContextMenu: (e: ReactMouseEvent) => {
      e.preventDefault();
      const focused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      open({ ids: [id], x: e.clientX, y: e.clientY, opener: focused });
    },
    onKeyDown: (e: ReactKeyboardEvent) => {
      if (!isMenuKey(e) || !(e.target instanceof HTMLElement)) return;
      e.preventDefault();
      open({ ids: [id], ...keyPoint(e.target), opener: e.target });
    },
  };
}

// "Compartilhar": a escolha fica até a próxima abertura, como na barra do Prisma.
let shareWhat: ShareMode = "screen";

const ART: [ArtKind, string][] = [
  ["cover", "menu.art.cover"],
  ["banner", "menu.art.banner"],
  ["logo", "menu.art.logo"],
  ["background", "menu.art.background"],
];

/** Rola a página do jogo até a seção quando ela aparecer (a página pode estar abrindo ou carregando). */
function scrollToSection(id: number, section: string) {
  let tries = 0;
  const step = () => {
    const el = document.querySelector(`.game-page[data-game="${id}"] [data-section="${section}"]`);
    if (el) el.scrollIntoView({ block: "start", behavior: "smooth" });
    else if (++tries < 120) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/**
 * O que sobrevive ao menu: ele fecha antes da ação rodar, então a confirmação e o nome da coleção
 * nova moram no provedor.
 */
const Tools = createContext<{ confirm: (o: ConfirmOptions) => Promise<boolean>; nameCollection: (ids: number[]) => void }>({
  confirm: () => Promise.resolve(false),
  nameCollection: () => {},
});

/** Ações comuns ao menu de um jogo e ao de um grupo. */
function useShared() {
  const t = useT();
  const toast = useToast();
  const fail = useErrorToast();
  const lib = useLibrary();
  const cols = useCollections().data ?? [];
  const add = useAddToCollection();
  const remove = useRemoveFromCollection();
  const favorite = useSetFavorite();
  const hidden = useSetHidden();
  const removeGame = useRemoveGame();
  const bk = useBackloggdStatus().data;
  const { confirm, nameCollection } = useContext(Tools);

  const collections = (games: GameSummary[]): MenuEntry[] => [
    ...cols.map((c): MenuItem => {
      const all = games.every((g) => g.collections.includes(c.id));
      return {
        label: c.name,
        checked: all,
        onSelect: () => {
          for (const g of games)
            if (all) void remove.mutateAsync({ id: c.id, gameId: g.id }).catch(fail);
            else if (!g.collections.includes(c.id)) void add.mutateAsync({ id: c.id, gameId: g.id }).catch(fail);
        },
      };
    }),
    "-",
    { label: t("menu.newCollection"), onSelect: () => nameCollection(games.map((g) => g.id)) },
  ];

  const states = (ids: number[]): MenuEntry[] =>
    BACKLOGGD_STATUSES.map((s) => ({
      label: t(`backloggd.status${s}`),
      onSelect: () => {
        // Um de cada vez: o Backloggd é um site, não aguenta rajada.
        void ids
          .reduce((p, id) => p.then(() => api.backloggdMark(id, s)), Promise.resolve())
          .then(() => toast.show(t("backloggd.marked", { status: t(`backloggd.status${s}`) })))
          .catch(fail);
      },
    }));

  async function removeAll(games: GameSummary[]) {
    const one = games.length === 1;
    const ok = await confirm({
      title: one ? t("menu.removeTitle", { name: games[0].name }) : t("menu.removeManyTitle", { n: games.length }),
      message: t("menu.removeMsg"),
      confirmLabel: t("common.remove"),
    });
    if (!ok) return;
    if (games.some((g) => g.id === lib.state.selectedId)) {
      lib.closePage();
      lib.select(null);
    }
    let done = 0;
    for (const g of games) await removeGame.mutateAsync(g.id).then(() => done++, fail);
    if (done === 0) return;
    toast.show(one ? t("menu.removed", { name: games[0].name }) : t("menu.removedMany", { n: done }));
  }

  return {
    t,
    toast,
    fail,
    lib,
    favorite,
    hidden,
    backloggd: !!bk?.enabled && bk.signedIn,
    collections,
    states,
    removeAll,
    confirm,
  };
}

/** "Nova coleção…": o nome, e os jogos do menu entram nela. */
function NewCollection({ ids, onClose }: { ids: number[]; onClose: () => void }) {
  const t = useT();
  const fail = useErrorToast();
  const create = useCreateCollection();
  const add = useAddToCollection();
  const [name, setName] = useState("");

  async function submit(e: FormEvent) {
    e.preventDefault();
    const n = name.trim();
    if (!n) return;
    try {
      const id = await create.mutateAsync(n);
      for (const gameId of ids) await add.mutateAsync({ id, gameId });
      onClose();
    } catch (err) {
      fail(err);
    }
  }

  return (
    <DialogFrame title={t("menu.newCollection")} onClose={onClose} testId="new-collection">
      <form className="edit-form" onSubmit={(e) => void submit(e)}>
        <label className="edit-field">
          <span className="mono">{t("menu.collectionName")}</span>
          <input type="text" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
        </label>
        <div className="edit-actions">
          <Button variant="outline" className="edit-btn" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" className="edit-btn" disabled={!name.trim() || create.isPending}>
            {t("edit.collectionCreate")}
          </Button>
        </div>
      </form>
    </DialogFrame>
  );
}

/** O submenu Prisma: só o que o protocolo aceita; HDR do Prisma e shaders chegam com o item 2. */
function usePrismaEntries(id: number): MenuEntry | null {
  const t = useT();
  const toast = useToast();
  const fail = useErrorToast();
  const qc = useQueryClient();
  const prisma = usePrisma().data;
  const connected = !!prisma?.connected;
  const opts = usePrismaOptions(id, connected).data;
  if (!prisma?.installed) return null;
  const head = { label: "Prisma", icon: <PrismaIcon /> };
  if (!connected) return { ...head, sub: [{ label: t("menu.prisma.closed"), disabled: true }] };
  if (!opts) return { ...head, sub: [{ label: t("common.loading"), disabled: true }] };

  const has = (c: string) => prisma.caps.includes(c);
  const set = (c: PrismaSet) =>
    api
      .prismaSet(id, c)
      .catch(fail)
      .finally(() => void qc.invalidateQueries({ queryKey: keys.prismaOptions }));
  const profile: MenuEntry = has("page.game_profile") && {
    label: t("menu.prisma.profile"),
    onSelect: () => void api.prismaOpenPage("game_profile").catch(fail),
  };
  const pad: MenuEntry = opts.pad && {
    label: t("menu.prisma.pad"),
    value: opts.pad.active || t("prisma.padNone"),
    sub: [
      opts.pad.active === "" && { label: t("prisma.padNone"), radio: true, checked: true },
      ...opts.pad.profiles.map((p) => ({
        label: p,
        radio: true,
        checked: p === opts.pad?.active,
        onSelect: () => void set({ key: "pad_profile", value: p }),
      })),
    ],
  };

  const g = opts.game;
  if (!g) {
    const note = !has("options") ? t("prisma.needsUpdate") : t("prisma.needsExe");
    return { ...head, sub: [{ label: note, disabled: true }, pad, "-", profile] };
  }
  const game = (value: GameOption) => void set({ key: "game", value });
  const check = (label: string, on: boolean, cap: string, flip: (on: boolean) => void): MenuEntry =>
    has(cap) && { label, checked: on, onSelect: () => flip(!on) };

  const fps = g.fpsLimit;
  const fpsValue = fps === "off" ? t("prisma.off") : fps === "auto" ? t("prisma.fpsAuto") : String(fps.manual);
  const fpsRadio = (label: string, v: typeof fps): MenuItem => ({
    label,
    radio: true,
    checked: JSON.stringify(v) === JSON.stringify(fps),
    onSelect: () => game({ fps_limit: v }),
  });
  const outName = g.audioOut.find((d) => d.id === g.audioOutId)?.name;

  return {
    ...head,
    sub: [
      check(t("menu.prisma.meter"), g.meter !== "off", "meter.on_launch", (on) => game({ meter: on ? "compact" : "off" })),
      has("meter.fps_limit") && {
        label: t("prisma.fpsLimit"),
        value: fpsValue,
        sub: [
          fpsRadio(t("prisma.off"), "off"),
          fpsRadio(t("prisma.fpsAuto"), "auto"),
          ...[30, 60, 120].map((n) => fpsRadio(String(n), { manual: n })),
        ],
      },
      (has("hdr.auto") || has("hdr.on_launch")) && {
        label: "HDR",
        value: g.autoHdr ? t("prisma.autoHdr") : undefined,
        sub: [
          check(t("prisma.autoHdr"), g.autoHdr === true, "hdr.auto", (on) => game({ auto_hdr: on })),
          check(t("prisma.hdrOnLaunch"), g.hdrOnLaunch, "hdr.on_launch", (on) => game({ hdr_on_launch: on })),
        ],
      },
      pad,
      (has("sound.devices") || has("sound.game_volume")) && {
        label: t("menu.prisma.sound"),
        sub: [
          has("sound.devices") && {
            label: t("prisma.output"),
            value: outName ?? t("menu.prisma.windows"),
            sub: [
              { label: t("prisma.deviceDefault"), radio: true, checked: !g.audioOutId, onSelect: () => game({ audio_out: "" }) },
              ...g.audioOut.map((d) => ({
                label: d.name,
                radio: true,
                checked: d.id === g.audioOutId,
                onSelect: () => game({ audio_out: d.id }),
              })),
            ],
          },
          check(t("prisma.gameVolume"), g.volume != null, "sound.game_volume", (on) => game({ volume: on ? 100 : null })),
        ],
      },
      (has("share_invite") || has("share.invite_game")) && {
        label: t("menu.prisma.share"),
        sub: [
          ...(["screen", "game"] as const).map((m) => ({
            label: t(m === "screen" ? "prisma.shareScreen" : "prisma.shareGame"),
            radio: true,
            checked: shareWhat === m,
            onSelect: () => {
              shareWhat = m;
            },
          })),
          "-",
          shareWhat === "game"
            ? has("share.invite_game") && {
                label: t("prisma.invite"),
                onSelect: () => void set({ key: "invite_for_game" }).then(() => toast.show(t("prisma.inviteArmed"))),
              }
            : has("share_invite") && {
                label: t("prisma.invite"),
                onSelect: () =>
                  void api
                    .prismaShareInvite()
                    .then((inv) => navigator.clipboard.writeText(inv.link))
                    .then(() => toast.show(t("menu.inviteCopied")))
                    .catch(fail),
              },
        ],
      },
      (has("replay.options") || has("save_replay")) && {
        label: t("menu.prisma.replay"),
        sub: [
          check(t("prisma.replayOn"), g.replay.on, "replay.options", (on) => game({ replay: { ...g.replay, on } })),
          has("save_replay") && {
            label: t("prisma.saveReplay"),
            onSelect: () =>
              void api
                .prismaSaveReplay()
                .then(() => toast.show(t("prisma.replaySaved")))
                .catch(fail),
          },
        ],
      },
      check(t("menu.prisma.fullscreen"), g.fullscreenizer, "fullscreenizer", (on) => game({ fullscreenizer: on })),
      check(t("menu.prisma.optimize"), g.optimize, "optimize", (on) => game({ optimize: on })),
      "-",
      profile,
    ],
  };
}

/** Links que o jogo tem: loja, PCGamingWiki, HowLongToBeat, Backloggd, RetroAchievements. */
function useLinks(g: GameSummary): MenuEntry[] {
  const t = useT();
  const pcgw = usePcgw(g.id).data;
  const hltb = useHltbGame(g.id).data;
  const slug = useBackloggdGame(g.id).data;
  const ra = useRaMatch(g.id).data;
  const open = (url: string) => () => void api.openExternal(url);
  return [
    g.source === "steam" && {
      label: t("menu.links.store"),
      onSelect: open(`https://store.steampowered.com/app/${g.sourceId}`),
    },
    pcgw?.eligible && pcgw.state === "ok" && { label: "PCGamingWiki", onSelect: open(pcgw.url) },
    !!hltb && { label: "HowLongToBeat", onSelect: () => void api.openHltbPage(hltb.hltbId) },
    !!slug && { label: "Backloggd", onSelect: () => void api.openBackloggdPage(slug) },
    ra?.state === "matched" &&
      ra.game && { label: "RetroAchievements", onSelect: open(`https://retroachievements.org/game/${ra.game.id}`) },
  ];
}

function present(entries: MenuEntry[]): boolean {
  return entries.some((e) => e && e !== "-");
}

/** O menu de um jogo, na ordem do mock aprovado (Plano 19, item 19). */
function SingleMenu({ g, req, onClose }: { g: GameSummary; req: MenuRequest; onClose: (refocus: boolean) => void }) {
  const s = useShared();
  const { t, toast, fail, lib } = s;
  const launch = useLaunch();
  const info = useGameMenuInfo(g.id, true);
  const prisma = usePrismaEntries(g.id);
  const links = useLinks(g);
  const captures = useCaptures(g.id).data ?? [];
  const saveEdit = useSaveGameEdit();
  if (info.isPending) return null;
  const folders = info.data?.folders ?? [];
  const uninstall = info.data?.uninstall ?? [];
  const inst = g.installed;
  const ready = storesOf(g).filter((x) => x.installed && !x.off);
  const storeName = (rowId: number) => t(`source.${storesOf(g).find((x) => x.id === rowId)?.source ?? g.source}`);
  const recent = g.lastPlayed !== null && Date.now() / 1000 - g.lastPlayed < 30 * 86400;

  const goTo = (section: string) => () => {
    if (lib.mode === "grid") lib.openPage(g.id);
    else lib.select(g.id);
    scrollToSection(g.id, section);
  };
  const folder = (kind: api.GameFolder) => () => void api.openGameFolder(g.id, kind).catch(fail);
  const uninstallRow = (rowId: number) => async () => {
    const ok = await s.confirm({
      title: t("menu.uninstallTitle", { name: g.name }),
      message: t("menu.uninstallMsg", { store: storeName(rowId) }),
      confirmLabel: t("menu.uninstallConfirm"),
    });
    if (ok) await api.uninstallGame(rowId).catch(fail);
  };
  const goto: MenuEntry[] = [
    !!g.achievements?.total && { label: t("menu.goto.achievements"), onSelect: goTo("achievements") },
    recent && { label: t("menu.goto.sessions"), onSelect: goTo("sessions") },
    captures.length > 0 && { label: t("menu.goto.captures"), onSelect: goTo("captures") },
  ];

  const entries: MenuEntry[] = [
    inst
      ? { label: t("menu.play"), icon: <PlayIcon />, kbd: "Enter", main: true, onSelect: () => void launch(g) }
      : { label: t("menu.install"), icon: <PlayIcon />, main: true, onSelect: () => void launch(g) },
    ready.length > 1 && {
      label: t("menu.playVia"),
      icon: <StoreIcon />,
      sub: ready.map((x) => ({
        label: t(`source.${x.source}`),
        onSelect: () => void launch({ ...g, storeDefault: x.id }),
      })),
    },
    "-",
    prisma,
    present(links) && { label: t("menu.links"), icon: <LinkIcon />, sub: links },
    present(goto) && { label: t("menu.goto"), icon: <ArrowRightIcon />, sub: goto },
    {
      label: t("menu.copyName"),
      icon: <CopyIcon />,
      onSelect: () =>
        void navigator.clipboard
          .writeText(g.name)
          .then(() => toast.show(t("menu.copied")))
          .catch(fail),
    },
    "-",
    {
      label: t("menu.openFolder"),
      icon: <FolderIcon />,
      sub: [
        inst
          ? folders.includes("install") && { label: t("menu.folder.install"), onSelect: folder("install") }
          : { label: t("menu.folder.notInstalled"), disabled: true },
        folders.includes("captures") && { label: t("menu.folder.captures"), onSelect: folder("captures") },
        folders.includes("saves") && { label: t("menu.folder.saves"), onSelect: folder("saves") },
      ],
    },
    inst && {
      label: t("menu.shortcut"),
      icon: <ShortcutIcon />,
      onSelect: () =>
        void api
          .createDesktopShortcut(g.id)
          .then(() => toast.show(t("menu.shortcutDone")))
          .catch(fail),
    },
    inst &&
      !!g.installDir && {
        label: t("menu.size"),
        icon: <DiskIcon />,
        onSelect: () => {
          const stop = toast.show(t("gameEdit.measuring"));
          void api
            .measureInstallSize(g.installDir)
            .then(async (n) => {
              stop();
              if (n === null) return;
              await saveEdit.mutateAsync({ id: g.id, patch: { installSize: n } });
              toast.show(t("menu.sizeDone", { size: formatBytes(n) }));
            })
            .catch((e: unknown) => {
              stop();
              fail(e);
            });
        },
      },
    "-",
    {
      label: t(g.favorite ? "menu.unfavorite" : "menu.favorite"),
      icon: <StarIcon filled={g.favorite} />,
      checked: g.favorite,
      onSelect: () => void s.favorite.mutateAsync({ id: g.id, on: !g.favorite }).catch(fail),
    },
    {
      label: t(g.hidden ? "menu.unhide" : "menu.hide"),
      icon: <EyeOffIcon />,
      checked: g.hidden,
      onSelect: () => void s.hidden.mutateAsync({ id: g.id, on: !g.hidden }).catch(fail),
    },
    { label: t("menu.addToCollection"), icon: <ListIcon />, sub: s.collections([g]) },
    s.backloggd && { label: t("menu.state"), icon: <FlagIcon />, sub: s.states([g.id]) },
    "-",
    { label: t("menu.edit"), icon: <PencilIcon />, kbd: "F3", onSelect: () => lib.editGame(g.id) },
    {
      label: t("menu.metadata"),
      icon: <DownloadIcon />,
      sub: [
        { label: t("menu.meta.missing"), onSelect: () => lib.editGame(g.id, { meta: "missing" }) },
        { label: t("menu.meta.all"), onSelect: () => lib.editGame(g.id, { meta: "all" }) },
        { label: t("menu.meta.choose"), onSelect: () => lib.chooseMetadata(g.id) },
      ],
    },
    {
      label: t("menu.art"),
      icon: <ImageIcon />,
      sub: ART.map(([art, key]) => ({ label: t(key), onSelect: () => lib.editGame(g.id, { tab: "media", art }) })),
    },
    "-",
    uninstall.length === 1 && {
      label: t("menu.uninstall"),
      icon: <UninstallIcon />,
      danger: true,
      onSelect: () => void uninstallRow(uninstall[0])(),
    },
    uninstall.length > 1 && {
      label: t("menu.uninstall"),
      icon: <UninstallIcon />,
      danger: true,
      sub: uninstall.map((rowId) => ({ label: storeName(rowId), onSelect: () => void uninstallRow(rowId)() })),
    },
    {
      label: t("menu.remove"),
      icon: <TrashIcon />,
      danger: true,
      onSelect: () => void s.removeAll([g]),
    },
  ];

  return <ContextMenu x={req.x} y={req.y} entries={entries} label={t("menu.label", { name: g.name })} onClose={onClose} />;
}

/** O menu dos jogos marcados na Grade (Ctrl/Shift+clique). */
function GroupMenu({ games, req, onClose }: { games: GameSummary[]; req: MenuRequest; onClose: (refocus: boolean) => void }) {
  const s = useShared();
  const { t, toast, fail } = s;
  const allFav = games.every((g) => g.favorite);
  const allHidden = games.every((g) => g.hidden);
  const ids = games.map((g) => g.id);
  const head = t("menu.selected", { n: games.length });

  const entries: MenuEntry[] = [
    {
      label: t(allFav ? "menu.unfavorite" : "menu.favoriteMany"),
      icon: <StarIcon filled={allFav} />,
      onSelect: () => {
        for (const g of games) if (g.favorite === allFav) void s.favorite.mutateAsync({ id: g.id, on: !allFav }).catch(fail);
      },
    },
    {
      label: t(allHidden ? "menu.unhide" : "menu.hideMany"),
      icon: <EyeOffIcon />,
      onSelect: () => {
        for (const g of games) if (g.hidden === allHidden) void s.hidden.mutateAsync({ id: g.id, on: !allHidden }).catch(fail);
      },
    },
    { label: t("menu.addToCollection"), icon: <ListIcon />, sub: s.collections(games) },
    s.backloggd && { label: t("menu.state"), icon: <FlagIcon />, sub: s.states(ids) },
    "-",
    {
      label: t("menu.meta.missingMany"),
      icon: <DownloadIcon />,
      onSelect: () =>
        void api
          .requeueGamesMetadata(ids)
          .then((n) => toast.show(t("menu.meta.queued", { n })))
          .catch(fail),
    },
    "-",
    { label: t("menu.remove"), icon: <TrashIcon />, danger: true, onSelect: () => void s.removeAll(games) },
  ];

  return <ContextMenu x={req.x} y={req.y} entries={entries} head={head} label={head} onClose={onClose} />;
}

function GameMenu({ req, onClose }: { req: MenuRequest; onClose: (refocus: boolean) => void }) {
  const lib = useLibrary();
  const games = req.ids.map((id) => lib.games.find((g) => g.id === id)).filter((g): g is GameSummary => !!g);
  if (games.length === 0) return null;
  return games.length === 1 ? (
    <SingleMenu g={games[0]} req={req} onClose={onClose} />
  ) : (
    <GroupMenu games={games} req={req} onClose={onClose} />
  );
}

/**
 * Guarda o menu aberto. Um pedido seleciona o jogo (um só) e abre o menu no ponto; ao fechar por
 * teclado ou escolha, o foco volta a quem abriu.
 */
export function GameMenuProvider({ children }: { children: ReactNode }) {
  const lib = useLibrary();
  const [req, setReq] = useState<MenuRequest | null>(null);
  const current = useRef<MenuRequest | null>(null);
  const { select } = lib;
  const [confirm, confirmNode] = useConfirm();
  const [naming, setNaming] = useState<number[] | null>(null);
  const tools = useMemo(() => ({ confirm, nameCollection: setNaming }), [confirm]);

  const open = useCallback(
    (r: MenuRequest) => {
      if (r.ids.length === 1) select(r.ids[0]);
      current.current = r;
      setReq(r);
    },
    [select],
  );
  const close = useCallback((refocus: boolean) => {
    const opener = current.current?.opener;
    current.current = null;
    setReq(null);
    if (refocus && opener?.isConnected) opener.focus({ preventScroll: true });
  }, []);

  return (
    <Ctx.Provider value={open}>
      <Tools.Provider value={tools}>
        {children}
        <AnimatePresence>
          {req && <GameMenu key={`${req.ids.join(",")}@${req.x},${req.y}`} req={req} onClose={close} />}
        </AnimatePresence>
        {confirmNode}
        <AnimatePresence>{naming && <NewCollection ids={naming} onClose={() => setNaming(null)} />}</AnimatePresence>
      </Tools.Provider>
    </Ctx.Provider>
  );
}
