import * as api from "../data/api";
import { useT } from "../data/i18n";
import {
  useAddToCollection,
  useBackloggdGame,
  useBackloggdStatus,
  useCaptures,
  useCollections,
  useGameMenuInfo,
  useHltbGame,
  usePcgw,
  useRaMatch,
  useIgnoreGame,
  useRemoveFromCollection,
  useRemoveGame,
  useUnignoreGame,
  useSaveGameEdit,
  useSetFavorite,
  useSetHidden,
} from "../data/queries";
import { BACKLOGGD_STATUSES, type GameSummary } from "../data/types";
import type { ConfirmOptions } from "../desktop/edit/ConfirmDialog";
import { formatBytes } from "../desktop/edit/game/tabs/Install";
import { storesOf } from "../desktop/grid/storeChoice";
import { useLaunch } from "../desktop/grid/useLaunch";
import type { MenuEntry, MenuItem } from "./ContextMenu";
import {
  ArrowRightIcon,
  BanIcon,
  CopyIcon,
  DiskIcon,
  EyeOffIcon,
  FlagIcon,
  FolderIcon,
  LinkIcon,
  ListIcon,
  PencilIcon,
  PlayIcon,
  ShortcutIcon,
  StarIcon,
  StoreIcon,
  TrashIcon,
  UninstallIcon,
} from "./icons";
import { useErrorToast, useToast } from "./Toast";

/**
 * O que muda entre o menu da janela e a gaveta do Select na TV (Plano 19, item 19). A lista, a
 * ordem e as regras são as mesmas; a TV não tem atalho, copiar nome, pastas nem arte.
 */
export interface MenuHost {
  tv: boolean;
  confirm(o: ConfirmOptions): Promise<boolean>;
  nameCollection(ids: number[]): void;
  /** Antes de tirar jogos da biblioteca: fecha a página deles. */
  onRemoving(ids: number[]): void;
  edit(id: number): void;
  /** "Ir para": a ação de cada seção que este lugar tem. */
  goTo(section: "achievements" | "sessions" | "captures" | "saves"): (() => void) | null;
  /** O item Prisma (submenu na janela, subtela na TV); null sem o Prisma instalado. */
  prisma: MenuEntry;
  /** Metadados (submenu na janela, só "o que falta" na TV). */
  metadata: MenuEntry;
  /** Arte (só na janela). */
  art: MenuEntry;
}

/** Ações comuns ao menu de um jogo e ao de um grupo. */
export function useMenuActions(host: Pick<MenuHost, "confirm" | "nameCollection" | "onRemoving">) {
  const t = useT();
  const toast = useToast();
  const fail = useErrorToast();
  const cols = useCollections().data ?? [];
  const add = useAddToCollection();
  const remove = useRemoveFromCollection();
  const favorite = useSetFavorite();
  const hidden = useSetHidden();
  const removeGame = useRemoveGame();
  const ignoreGame = useIgnoreGame();
  const unignore = useUnignoreGame();
  const bk = useBackloggdStatus().data;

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
    { label: t("menu.newCollection"), onSelect: () => host.nameCollection(games.map((g) => g.id)) },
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
    const ok = await host.confirm({
      title: one ? t("menu.removeTitle", { name: games[0].name }) : t("menu.removeManyTitle", { n: games.length }),
      message: t("menu.removeMsg"),
      confirmLabel: t("common.remove"),
    });
    if (!ok) return;
    host.onRemoving(games.map((g) => g.id));
    let done = 0;
    for (const g of games) await removeGame.mutateAsync(g.id).then(() => done++, fail);
    if (done === 0) return;
    toast.show(one ? t("menu.removed", { name: games[0].name }) : t("menu.removedMany", { n: done }));
  }

  /** "Não é jogo · Ignorar": confirma, tira e oferece Desfazer (que traz o jogo de volta). */
  async function ignore(g: GameSummary) {
    const ok = await host.confirm({
      title: t("menu.ignoreTitle", { name: g.name }),
      message: t("menu.ignoreMsg"),
      confirmLabel: t("menu.ignoreConfirm"),
    });
    if (!ok) return;
    host.onRemoving([g.id]);
    try {
      await ignoreGame.mutateAsync(g.id);
    } catch (e) {
      return fail(e);
    }
    const exe = g.launch.kind === "exe" ? g.launch.path : undefined;
    toast.show(t("menu.ignored", { name: g.name }), {
      action: {
        label: t("common.undo"),
        onClick: () =>
          void unignore.mutateAsync({ source: g.source, sourceId: g.sourceId, exe, name: g.name }).catch(fail),
      },
    });
  }

  return {
    t,
    toast,
    fail,
    ignore,
    favorite,
    hidden,
    backloggd: !!bk?.enabled && bk.signedIn,
    collections,
    states,
    removeAll,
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

/** Os itens do menu de um jogo, na ordem do mock aprovado; null enquanto o launcher confere o jogo. */
export function useGameEntries(g: GameSummary, host: MenuHost): MenuEntry[] | null {
  const s = useMenuActions(host);
  const { t, toast, fail } = s;
  const launch = useLaunch();
  const info = useGameMenuInfo(g.id, true);
  const links = useLinks(g);
  const captures = useCaptures(g.id).data ?? [];
  const saveEdit = useSaveGameEdit();
  if (info.isPending) return null;
  const desk = !host.tv;
  const folders = info.data?.folders ?? [];
  const uninstall = info.data?.uninstall ?? [];
  const inst = g.installed;
  const ready = storesOf(g).filter((x) => x.installed && !x.off);
  const storeName = (rowId: number) => t(`source.${storesOf(g).find((x) => x.id === rowId)?.source ?? g.source}`);
  const recent = g.lastPlayed !== null && Date.now() / 1000 - g.lastPlayed < 30 * 86400;

  const folder = (kind: api.GameFolder) => () => void api.openGameFolder(g.id, kind).catch(fail);
  const uninstallRow = (rowId: number) => async () => {
    const ok = await host.confirm({
      title: t("menu.uninstallTitle", { name: g.name }),
      message: t("menu.uninstallMsg", { store: storeName(rowId) }),
      confirmLabel: t("menu.uninstallConfirm"),
    });
    if (ok) await api.uninstallGame(rowId).catch(fail);
  };
  const go = (on: boolean, section: "achievements" | "sessions" | "captures" | "saves", label: string): MenuEntry => {
    const run = on && host.goTo(section);
    return !!run && { label, onSelect: run };
  };

  return [
    inst
      ? { label: t("menu.play"), icon: <PlayIcon />, kbd: desk ? "Enter" : undefined, main: true, onSelect: () => void launch(g) }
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
    host.prisma,
    { label: t("menu.links"), icon: <LinkIcon />, sub: links },
    {
      label: t("menu.goto"),
      icon: <ArrowRightIcon />,
      sub: [
        go(!!g.achievements?.total, "achievements", t("menu.goto.achievements")),
        go(recent, "sessions", t("menu.goto.sessions")),
        go(captures.length > 0, "captures", t("menu.goto.captures")),
        // Também liga o backup: a aba Saves abre o diálogo quando o jogo ainda não tem.
        go(g.source !== "emulator", "saves", t("menu.goto.saves")),
      ],
    },
    desk && {
      label: t("menu.copyName"),
      icon: <CopyIcon />,
      onSelect: () =>
        void navigator.clipboard
          .writeText(g.name)
          .then(() => toast.show(t("menu.copied")))
          .catch(fail),
    },
    "-",
    desk && {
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
    desk &&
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
    { label: t("menu.edit"), icon: <PencilIcon />, kbd: desk ? "F3" : undefined, onSelect: () => host.edit(g.id) },
    host.metadata,
    host.art,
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
    { label: t("menu.ignore"), icon: <BanIcon />, danger: true, onSelect: () => void s.ignore(g) },
    { label: t("menu.remove"), icon: <TrashIcon />, danger: true, onSelect: () => void s.removeAll([g]) },
  ];
}
