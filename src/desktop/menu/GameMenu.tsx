import { createContext, useCallback, useContext, useMemo, useRef, useState, type FormEvent, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import { AnimatePresence } from "motion/react";
import { useQueryClient } from "@tanstack/react-query";
import * as api from "../../data/api";
import { useT } from "../../data/i18n";
import { keys } from "../../data/keys";
import { useAddToCollection, useCreateCollection, usePrisma, usePrismaOptions } from "../../data/queries";
import type { ArtKind, GameOption, GameSummary, HdrMode, PrismaSet, ShareMode } from "../../data/types";
import Button from "../../ui/Button";
import ContextMenu, { type MenuEntry, type MenuItem } from "../../ui/ContextMenu";
import { useGameEntries, useMenuActions, type MenuHost } from "../../ui/gameMenu";
import { DownloadIcon, EyeOffIcon, FlagIcon, ImageIcon, ListIcon, PrismaIcon, StarIcon, TrashIcon } from "../../ui/icons";
import { useErrorToast, useToast } from "../../ui/Toast";
import { useConfirm } from "../edit/ConfirmDialog";
import DialogFrame from "../edit/DialogFrame";
import { deviceOptions, hdrCaps, hdrModes, nativeOptions, nativeParse, nativeValue, padProfileOptions, presetLabel, presetOptions } from "../../data/prismaOptions";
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

/**
 * Rola a página do jogo até a seção quando ela aparecer. A página pode estar abrindo ou carregando
 * (conquistas e PCGamingWiki chegam da rede e empurram o resto), então espera até 12 s e, depois de
 * achar, alinha de novo se algo acima mudou de altura.
 */
function scrollToSection(id: number, section: string) {
  const start = performance.now();
  let last = 0;
  let stopped = false;
  // Quem rola ou toca na página assume o controle: não puxa de volta.
  const stop = () => {
    stopped = true;
    window.removeEventListener("wheel", stop);
    window.removeEventListener("touchstart", stop);
    window.removeEventListener("keydown", stop);
  };
  const step = (now: number) => {
    if (stopped) return;
    if (now - start > 12000) return stop();
    const el = document.querySelector(`.game-page[data-game="${id}"] [data-section="${section}"]`);
    if (el) {
      const page = el.closest(".game-page");
      const off = el.getBoundingClientRect().top - (page?.getBoundingClientRect().top ?? 0);
      const atEnd = !!page && page.scrollTop + page.clientHeight >= page.scrollHeight - 1;
      const aligned = Math.abs(off) <= 8 || atEnd;
      if (!last || (!aligned && now - last > 700)) {
        el.scrollIntoView({ block: "start", behavior: last ? "auto" : "smooth" });
        last = now;
      } else if (aligned && now - last > 1500) return stop();
    }
    requestAnimationFrame(step);
  };
  window.addEventListener("wheel", stop, { passive: true });
  window.addEventListener("touchstart", stop, { passive: true });
  window.addEventListener("keydown", stop);
  requestAnimationFrame(step);
}

/**
 * O que sobrevive ao menu: ele fecha antes da ação rodar, então a confirmação e o nome da coleção
 * nova moram no provedor.
 */
const Tools = createContext<Pick<MenuHost, "confirm" | "nameCollection" | "onRemoving">>({
  confirm: () => Promise.resolve(false),
  nameCollection: () => {},
  onRemoving: () => {},
});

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

/** O submenu Prisma: só o que o protocolo aceita e o Prisma anuncia. */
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
    value: opts.pad.mapping ? opts.pad.active || t("prisma.padNone") : t("prisma.off"),
    disabled: !opts.pad.mapping,
    sub: opts.pad.mapping
      ? padProfileOptions(opts.pad, t("prisma.padNone")).map((o) => ({
          label: o.label,
          radio: true,
          checked: o.value === opts.pad?.active,
          ...(o.value ? { onSelect: () => void set({ key: "pad_profile", value: o.value }) } : {}),
        }))
      : undefined,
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

  const hc = hdrCaps(prisma.caps);
  const modeRadio = (m: HdrMode): MenuItem => ({
    label: t(`prisma.hdr.modes.${m}`),
    radio: true,
    checked: g.hdrMode === m,
    onSelect: () => game({ hdr_mode: m }),
  });
  const natives = nativeOptions(t);
  const presets = presetOptions(g, t("prisma.shaders.noPreset"));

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
      (has("hdr.auto") || has("hdr.on_launch") || hc.mode || hc.native) && {
        label: "HDR",
        value: g.hdrMode !== "default" ? t(`prisma.hdr.modes.${g.hdrMode}`) : g.autoHdr ? t("prisma.autoHdr") : undefined,
        sub: [
          check(t("prisma.autoHdr"), g.autoHdr === true, "hdr.auto", (on) => game({ auto_hdr: on })),
          check(t("prisma.hdrOnLaunch"), g.hdrOnLaunch, "hdr.on_launch", (on) => game({ hdr_on_launch: on })),
          hc.mode && {
            label: t("prisma.hdr.mode"),
            value: t(`prisma.hdr.modes.${g.hdrMode}`),
            sub: hdrModes(hc.nvidia, g.hdrMode).map(modeRadio),
          },
          hc.native && {
            label: t("prisma.hdr.native"),
            value: natives.find((o) => o.value === nativeValue(g.nativeHdr))?.label,
            sub: natives.map((o) => ({
              label: o.label,
              radio: true,
              checked: nativeValue(g.nativeHdr) === o.value,
              onSelect: () => game({ native_hdr: nativeParse(o.value) }),
            })),
          },
        ],
      },
      (hc.shaders || hc.preset) && {
        label: t("prisma.shaders.title"),
        value: g.shaders ? t("prisma.on") : t("prisma.off"),
        sub: [
          hc.shaders && { label: t("prisma.on"), checked: g.shaders, onSelect: () => game({ shaders: !g.shaders }) },
          hc.preset && {
            label: t("prisma.shaders.preset"),
            value: g.shaderPreset ? presetLabel(g.shaderPreset) : t("prisma.shaders.noPreset"),
            sub: presets.map((o) => ({
              label: o.label,
              radio: true,
              checked: o.value === g.shaderPreset,
              onSelect: () => game({ shader_preset: o.value }),
            })),
          },
        ],
      },
      pad,
      (has("sound.devices") || has("sound.game_volume")) && {
        label: t("menu.prisma.sound"),
        sub: [
          has("sound.devices") && {
            label: t("prisma.output"),
            value: outName ?? t("menu.prisma.windows"),
            sub: deviceOptions(g.audioOut, t("prisma.deviceDefault")).map((o) => ({
              label: o.label,
              radio: true,
              checked: o.value === g.audioOutId,
              onSelect: () => game({ audio_out: o.value }),
            })),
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

/** O menu de um jogo: a lista comum (`ui/gameMenu`) com o que só a janela tem. */
function SingleMenu({ g, req, onClose }: { g: GameSummary; req: MenuRequest; onClose: (refocus: boolean) => void }) {
  const t = useT();
  const lib = useLibrary();
  const tools = useContext(Tools);
  const prisma = usePrismaEntries(g.id);
  const goTo = (section: string) => () => {
    // Conquistas e Saves têm aba própria; as outras seções são da página do jogo.
    if (section === "achievements") return lib.openAchievements(g.id);
    if (section === "saves") return lib.openSaves(g.id);
    if (lib.mode === "grid") {
      if (!(lib.state.pageOpen && lib.state.selectedId === g.id)) lib.openPage(g.id);
    } else {
      lib.select(g.id);
    }
    scrollToSection(g.id, section);
  };
  const entries = useGameEntries(g, {
    tv: false,
    ...tools,
    edit: (id) => lib.editGame(id),
    goTo,
    prisma,
    metadata: {
      label: t("menu.metadata"),
      icon: <DownloadIcon />,
      sub: [
        { label: t("menu.meta.missing"), onSelect: () => lib.editGame(g.id, { meta: "missing" }) },
        { label: t("menu.meta.all"), onSelect: () => lib.editGame(g.id, { meta: "all" }) },
        { label: t("menu.meta.choose"), onSelect: () => lib.chooseMetadata(g.id) },
      ],
    },
    art: {
      label: t("menu.art"),
      icon: <ImageIcon />,
      sub: ART.map(([art, key]) => ({ label: t(key), onSelect: () => lib.editGame(g.id, { tab: "media", art }) })),
    },
  });
  if (!entries) return null;
  return <ContextMenu x={req.x} y={req.y} entries={entries} label={t("menu.label", { name: g.name })} onClose={onClose} />;
}

/** O menu dos jogos marcados na Grade (Ctrl/Shift+clique). */
function GroupMenu({ games, req, onClose }: { games: GameSummary[]; req: MenuRequest; onClose: (refocus: boolean) => void }) {
  const s = useMenuActions(useContext(Tools));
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
  const { closePage, state } = lib;
  const shown = state.selectedId;
  const tools = useMemo(
    () => ({
      confirm,
      nameCollection: setNaming,
      onRemoving: (ids: number[]) => {
        if (shown === null || !ids.includes(shown)) return;
        closePage();
        select(null);
      },
    }),
    [confirm, closePage, select, shown],
  );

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
