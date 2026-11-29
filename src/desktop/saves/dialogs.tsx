/** Diálogos da aba Saves: restaurar um slot, configurar o jogo e ligar o backup num jogo novo. */
import { useCallback, useMemo, useRef, useState, type ReactNode } from "react";
import { AnimatePresence } from "motion/react";
import * as api from "../../data/api";
import { useT } from "../../data/i18n";
import { usePcgw } from "../../data/queries";
import { isRunning, useRunning } from "../../data/running";
import {
  cleanLabel,
  downloadSlot,
  LABEL_MAX,
  slotLimit,
  steamModeOf,
  useSaveBackup,
  useSaveEmuBackup,
  useSavesEmulator,
  useSaveSlotEdit,
  useSaveEnable,
  useSaveGame,
  SaveError,
  useSaveRestore,
  type SaveEmulator,
  type SaveGame,
  type SavesOverview,
  type SaveSlot,
  type SteamBack,
  type SteamMode,
} from "../../data/saves";
import Button from "../../ui/Button";
import Segmented from "../../ui/Segmented";
import { useToast } from "../../ui/Toast";
import DialogFrame from "../edit/DialogFrame";
import type { GameSummary, SourceId } from "../../data/types";
import { useLibrary } from "../LibraryContext";
import { normalize } from "../library";
import { Check } from "../settings/layout";
import { cloudText, GameIcon, offDoneText, saveErrorText, SlotsInput, when, whenText, type Translate } from "./parts";

/** Os arquivos do `steamBack` numa frase curta: os três primeiros e quantos sobram. */
export function steamBackText(files: SteamBack, t: Translate): string {
  const list = files.slice(0, 3).join(", ");
  return files.length > 3 ? t("saves.back.more", { list, n: files.length - 3 }) : list;
}

/** Os jogos do `steamBack`: o do pedido, ou os da troca geral (`"<jogo>: <arquivo>"`). */
export function steamBackGames(files: SteamBack, game: string | null): string[] {
  // Nome de arquivo no Windows não tem ":": o último ": " separa o jogo, mesmo em "Hollow Knight: Silksong".
  return game !== null ? [game] : [...new Set(files.map((f) => f.slice(0, f.lastIndexOf(": "))))];
}

/** Passa os jogos para Só o Launcher: o Prisma desliga o Steam Cloud deles antes de a Steam abrir. */
export function useLauncherOnly() {
  const t = useT();
  const toast = useToast();
  const set = useSaveGame();
  return useCallback(
    (games: string[]) =>
      games.forEach((game) =>
        void set.mutateAsync({ game, steamMode: "launcherOnly" }).catch((e) => toast.show(saveErrorText(e, t), { tone: "error" })),
      ),
    [set, t, toast],
  );
}

/** Religa o backup de um jogo que acabou de ser desligado, já em Só o Launcher (o Prisma desliga o Steam Cloud de novo). */
function useKeepLauncherOnly() {
  const t = useT();
  const toast = useToast();
  const enable = useSaveEnable();
  const set = useSaveGame();
  return useCallback(
    ({ name, gameId, source, savePath }: SaveGame) =>
      void enable
        .mutateAsync({ name, gameId, source, savePath })
        .then(() => set.mutateAsync({ game: name, steamMode: "launcherOnly" }))
        .catch((e) => toast.show(saveErrorText(e, t), { tone: "error" })),
    [enable, set, t, toast],
  );
}

/**
 * O aviso do `steamBack` na janela: fica até ser fechado e oferece Só o Launcher. `game: null` = troca geral;
 * `off`: o jogo cujo backup acabou de ser desligado (a oferta é religar o backup em Só o Launcher).
 */
export function useSteamBackToast() {
  const t = useT();
  const toast = useToast();
  const only = useLauncherOnly();
  const keep = useKeepLauncherOnly();
  return useCallback(
    // Devolve o que fecha o aviso (o Desfazer o tira: o save de antes já tem os arquivos).
    (files: SteamBack, game: string | null, off?: SaveGame): (() => void) => {
      if (!files.length) return () => {};
      const body = t("saves.back.body", { files: steamBackText(files, t) });
      return toast.show(`${body} ${t(off ? "saves.back.offerOff" : "saves.back.offer")}`, {
        duration: 0,
        stacked: true,
        action: off
          ? { label: t("saves.back.keepOn"), onClick: () => keep(off) }
          : { label: t("saves.back.switch"), onClick: () => only(steamBackGames(files, game)) },
      });
    },
    [keep, only, t, toast],
  );
}

/**
 * Restaura um slot já confirmado: o aviso "Restaurando" e, depois, "restaurado" com Desfazer (que
 * restaura o slot "Antes de restaurar"). Serve à janela e à TV.
 */
export function useRunRestore(ids: readonly number[], onSteamBack?: (files: SteamBack, game: string) => void) {
  const t = useT();
  const toast = useToast();
  const restore = useSaveRestore();
  const backToast = useSteamBackToast();
  const shown = useRef<() => void>(undefined);
  const back = useCallback(
    (files: SteamBack, game: string) => {
      if (onSteamBack) onSteamBack(files, game);
      else shown.current = backToast(files, game);
    },
    [backToast, onSteamBack],
  );
  const idsNow = useRef(ids);
  idsNow.current = ids;
  const run = useCallback(
    // `ids` fica preso ao jogo do primeiro pedido: o Desfazer vale para ele mesmo que a tela já mostre outro.
    (game: SaveGame, slot: SaveSlot, undo: boolean, gameIds: readonly number[] = idsNow.current) => {
      // O jogo abriu depois da confirmação (ou antes do Desfazer): a pasta está em uso.
      if (isRunning(gameIds)) return void toast.show(t("saves.restore.close"), { tone: "error" });
      const w = when(slot.at, t);
      if (undo) shown.current?.();
      const done = toast.show(t(undo ? "saves.restore.undoing" : "saves.restore.running", { day: w.day, time: w.time }), { duration: 0 });
      // `mutateAsync`: o `onSuccess` do `mutate` não roda se a tela fechar antes da resposta, e o aviso sumiria.
      void restore.mutateAsync({ game: game.name, slot: slot.name }).then(
          ({ before, steamBack }) => {
            done();
            if (undo) toast.show(t("saves.restore.undone"));
            else
              toast.show(t("saves.restore.done", { day: w.day, time: w.time }), {
                duration: 10000,
                action: { label: t("saves.restore.undo"), onClick: () => run(game, before, true, gameIds) },
              });
            if (steamBack.length) back(steamBack, game.name);
          },
          (e) => {
            done();
            // Em `together` o Prisma desliga o Steam Cloud do jogo, e só com a Steam fechada: pede para fechar e repete.
            if (e instanceof SaveError && e.code === "steam_open")
              toast.show(t("saves.restore.steamOpen"), {
                tone: "error",
                duration: 0,
                action: { label: t("common.retry"), onClick: () => run(game, slot, undo, gameIds) },
              });
            else toast.show(saveErrorText(e, t), { tone: "error" });
          },
      );
    },
    [back, restore, t, toast],
  );
  return run;
}

/** Restaurar com confirmação: o diálogo, com o foco em Cancelar. */
export function useRestore(ids: readonly number[]): [(game: SaveGame, slot: SaveSlot, limit: number, together?: boolean) => void, ReactNode] {
  const t = useT();
  const run = useRunRestore(ids);
  const running = useRunning(ids);
  const [ask, setAsk] = useState<{ game: SaveGame; slot: SaveSlot; limit: number; together: boolean } | null>(null);

  const open = useCallback(
    (game: SaveGame, slot: SaveSlot, limit: number, together = false) => setAsk({ game, slot, limit, together }),
    [],
  );
  const w = ask && when(ask.slot.at, t);
  const dialog = (
    <AnimatePresence>
      {ask && w && (
        <DialogFrame className="sv-dialog" title={t("saves.restore.title", { day: w.day, time: w.time })} onClose={() => setAsk(null)} testId="restore-dialog">
          <div className="sv-dlg">
            <p>{t("saves.restore.body", { game: ask.game.name, pc: ask.slot.pc })}</p>
            <ul>
              <li>{t("saves.restore.before", { n: ask.limit })}</li>
              <li>{t("saves.restore.close")}</li>
            </ul>
            {ask.together && (
              <p className="sv-warn" role="note">
                {t("saves.restore.steam")}
              </p>
            )}
            {ask.game.savePath && <code className="sv-path">{ask.game.savePath}</code>}
          </div>
          <div className="edit-actions">
            <Button variant="outline" className="edit-btn" data-autofocus onClick={() => setAsk(null)}>
              {t("common.cancel")}
            </Button>
            <Button
              className="edit-btn"
              disabled={running}
              onClick={() => {
                setAsk(null);
                run(ask.game, ask.slot, false);
              }}
            >
              {t("saves.restore.confirm")}
            </Button>
          </div>
        </DialogFrame>
      )}
    </AnimatePresence>
  );
  return [open, dialog];
}

/** Nome e fixo de um slot: sem nome mostra a data e a hora; fixo não conta nos N e a rotação nunca apaga. */
export function SlotDialog({ game, slot, limit, onClose }: { game: SaveGame; slot: SaveSlot; limit: number; onClose(): void }) {
  const t = useT();
  const toast = useToast();
  const edit = useSaveSlotEdit();
  const [label, setLabel] = useState(slot.label ?? "");
  const [pinned, setPinned] = useState(slot.pinned);
  const w = whenText(slot.at, t);
  const save = () => {
    edit.mutate(
      { game: game.name, slot: slot.name, label: cleanLabel(label), pinned },
      { onSuccess: onClose, onError: (e) => toast.show(saveErrorText(e, t), { tone: "error" }) },
    );
  };
  return (
    <DialogFrame className="sv-dialog" title={t("saves.slot.title", { when: w })} onClose={onClose} testId="slot-dialog">
      <form
        className="edit-form"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <div className="edit-field">
          <label className="mono" htmlFor="sv-label">
            {t("saves.slot.name")}
          </label>
          <input id="sv-label" type="text" value={label} maxLength={LABEL_MAX} placeholder={w} onChange={(e) => setLabel(e.target.value)} />
          <p className="set-hint">{t("saves.slot.nameHint")}</p>
        </div>
        <Check label={t("saves.slot.pin")} hint={t("saves.slot.pinHint", { n: limit })} checked={pinned} onChange={setPinned} />
        <div className="edit-actions">
          <Button type="button" variant="outline" className="edit-btn" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" className="edit-btn" disabled={edit.isPending}>
            {t("common.save")}
          </Button>
        </div>
      </form>
    </DialogFrame>
  );
}

/** "Fazer backup agora": o aviso de subida e o de guardado. */
export function useBackupNow() {
  const t = useT();
  const toast = useToast();
  const backup = useSaveBackup();
  return {
    pending: backup.isPending ? backup.variables : undefined,
    run: (game: string) => {
      const done = toast.show(t("saves.backup.running"), { duration: 0 });
      backup.mutate(game, {
        onSuccess: (slot) => {
          done();
          toast.show(slot ? t("saves.backup.done", { when: whenText(slot.at, t), pc: slot.pc }) : t("saves.backup.same"));
        },
        onError: (e) => {
          done();
          toast.show(saveErrorText(e, t), { tone: "error" });
        },
      });
    },
  };
}

/** Baixa o .zip de um slot para a pasta que a pessoa escolher; o aviso mostra onde o Prisma gravou. */
export function useDownloadSlot() {
  const t = useT();
  const toast = useToast();
  return (game: string, slot: string) =>
    void api
      .pickFolder()
      .then(async (dir) => {
        if (!dir) return;
        const done = toast.show(t("saves.download.running"), { duration: 0 });
        const path = await downloadSlot(game, slot, dir).finally(done);
        toast.show(t("saves.download.done", { path }));
      })
      .catch((e) => toast.show(saveErrorText(e, t), { tone: "error" }));
}

/** Escolhe a pasta do save à mão. */
export function usePickFolder() {
  const t = useT();
  const toast = useToast();
  const set = useSaveGame();
  return (game: string) =>
    void api
      .pickFolder()
      .then((dir) => {
        if (dir) return set.mutateAsync({ game, savePath: dir });
      })
      .catch((e) => toast.show(saveErrorText(e, t), { tone: "error" }));
}

/** "Escolher outra pasta…" de um emulador. */
export function useEmuPickFolder() {
  const t = useT();
  const toast = useToast();
  const set = useSavesEmulator();
  return (id: string) =>
    void api
      .pickFolder()
      .then((dir) => {
        if (dir) return set.mutateAsync({ id, dir });
      })
      .catch((e) => toast.show(saveErrorText(e, t), { tone: "error" }));
}

/** "Enviar agora" de um emulador. */
export function useEmuBackupNow() {
  const t = useT();
  const toast = useToast();
  const send = useSaveEmuBackup();
  return {
    pending: send.isPending,
    run: (e: Pick<SaveEmulator, "id" | "name">) => {
      const done = toast.show(t("saves.emu.sending", { emu: e.name }), { duration: 0 });
      send.mutate(e.id, {
        onSuccess: () => {
          done();
          toast.show(t("saves.emu.sent", { emu: e.name }));
        },
        onError: (err) => {
          done();
          toast.show(saveErrorText(err, t), { tone: "error" });
        },
      });
    },
  };
}

/** Saves · {jogo}: liga/desliga, slots, pasta, Steam Cloud e a sincronização antes de abrir. */
export function GameConfigDialog({ game, overview, onClose }: { game: SaveGame; overview: SavesOverview; onClose(): void }) {
  const t = useT();
  const toast = useToast();
  const set = useSaveGame();
  const pick = usePickFolder();
  const back = useSteamBackToast();
  const own = game.keep !== null;
  const n = slotLimit(game, overview.config);
  const mode = steamModeOf(game, overview.config);
  const fail = (e: unknown) => toast.show(saveErrorText(e, t), { tone: "error" });
  return (
    <DialogFrame className="sv-dialog" title={t("saves.cfg.title", { game: game.name })} onClose={onClose} testId="save-config-dialog" wide>
      <div className="edit-form sv-cfg">
        <Check
          label={t("saves.cfg.on")}
          hint={t("saves.cfg.onHint")}
          checked
          onChange={() => {
            void set.mutateAsync({ game: game.name, on: false }).then((r) => {
              toast.show(offDoneText(game, overview, t));
              back(r, game.name, game);
            }, fail);
            onClose();
          }}
        />
        <div className="edit-field">
          <span className="mono">{t("saves.cfg.slots")}</span>
          <div className="edit-inline">
            <Segmented
              label={t("saves.cfg.slots")}
              value={own ? "own" : "general"}
              options={[
                { value: "general", label: t("saves.cfg.slotsGeneral", { n: overview.config.keepDefault }) },
                { value: "own", label: t("saves.cfg.slotsOwn") },
              ]}
              onChange={(v) => set.mutate({ game: game.name, keep: v === "own" ? n : null }, { onError: fail })}
            />
            <SlotsInput
              value={n}
              disabled={!own}
              aria-label={t("saves.cfg.slotsOwn")}
              onCommit={(v) => set.mutate({ game: game.name, keep: v }, { onError: fail })}
            />
          </div>
          <p className="set-hint">{t("saves.cfg.slotsHint")}</p>
        </div>
        <div className="edit-field">
          <span className="mono">{t("saves.cfg.path")}</span>
          {game.savePath && <code className="sv-path">{game.savePath}</code>}
          <p className="set-hint">
            {game.savePath === null
              ? t("saves.cfg.pathNone")
              : game.fromPcgw
                ? `${t("saves.cfg.pathPcgw")}${game.savePath.includes("<user-id>") ? ` ${t("saves.cfg.userId")}` : ""}`
                : t("saves.cfg.pathManual")}
          </p>
          <div>
            <Button variant="outline" size="sm" onClick={() => pick(game.name)}>
              {t("saves.cfg.pickOther")}
            </Button>
          </div>
        </div>
        {mode !== null && (
          <div className="edit-field">
            <span className="mono">{t("saves.cfg.cloud")}</span>
            <Segmented
              label={t("saves.cfg.cloud")}
              value={game.steamMode ?? "general"}
              options={[
                { value: "general", label: t("saves.cfg.modeGeneral", { mode: t(`saves.mode.${overview.config.steamMode}`) }) },
                { value: "together", label: t("saves.mode.together") },
                { value: "launcherOnly", label: t("saves.mode.launcherOnly") },
              ]}
              onChange={(v) =>
                void set
                  .mutateAsync({ game: game.name, steamMode: v === "general" ? null : (v as SteamMode) })
                  .then((r) => back(r, game.name), fail)
              }
            />
            <p className="set-hint">
              {t(`saves.mode.${mode}Hint`)} {cloudText(game, overview.config, t)}
            </p>
          </div>
        )}
        <div className="edit-field">
          <span className="mono">{t("saves.cfg.sync")}</span>
          <p className="set-hint">
            {mode === "together"
              ? t("saves.cfg.syncSteam")
              : t(overview.config.syncBeforeLaunch ? "saves.cfg.syncOn" : "saves.cfg.syncOff")}
          </p>
        </div>
      </div>
      <div className="edit-actions">
        <Button variant="outline" className="edit-btn" onClick={onClose}>
          {t("common.close")}
        </Button>
      </div>
    </DialogFrame>
  );
}

/** Um jogo da biblioteca que pode ganhar backup. */
export interface AddCandidate {
  gameId: number;
  name: string;
  source: string;
  /** A pasta do save do PCGamingWiki, se houver. */
  savePath: string | null;
}

/** Ligar o backup de {jogo}? Mostra a pasta e, no modo Só o Launcher, diz que desliga o Steam Cloud. */
export function AddDialog({ game, overview, onClose }: { game: AddCandidate; overview: SavesOverview; onClose(): void }) {
  const t = useT();
  const toast = useToast();
  const enable = useSaveEnable();
  const cloudOff = game.source === "Steam" && overview.config.steamMode === "launcherOnly";
  return (
    <DialogFrame className="sv-dialog" title={t("saves.add.title", { game: game.name })} onClose={onClose} testId="save-add-dialog">
      <div className="sv-dlg">
        <p>{t("saves.add.body")}</p>
        {cloudOff && (
          <p className="sv-warn" role="note">
            {t("saves.add.cloud")} {overview.steamRunning && t("saves.add.steamOpen")}
          </p>
        )}
        {game.savePath ? <code className="sv-path">{game.savePath}</code> : <p className="set-hint">{t("saves.cfg.pathNone")}</p>}
      </div>
      <div className="edit-actions">
        <Button variant="outline" className="edit-btn" data-autofocus onClick={onClose}>
          {t("common.cancel")}
        </Button>
        <Button
          className="edit-btn"
          disabled={enable.isPending}
          onClick={() =>
            enable.mutate(
              { gameId: game.gameId, name: game.name, source: game.source, savePath: game.savePath },
              {
                onSuccess: () => {
                  toast.show(t(cloudOff && overview.steamRunning ? "saves.add.doneSteam" : "saves.add.done", { game: game.name }));
                  onClose();
                },
                onError: (e) => toast.show(saveErrorText(e, t), { tone: "error" }),
              },
            )
          }
        >
          {t("saves.add.confirm")}
        </Button>
      </div>
    </DialogFrame>
  );
}

/** O aviso do save state: pode não abrir com outra versão do emulador. */
export function StateWarning({ emu, short }: { emu: Pick<SaveEmulator, "name" | "version">; short?: boolean }) {
  const t = useT();
  return (
    <p className="sv-warn" role="note" data-testid="state-warning">
      {short ? t("saves.stateWarnShort", { v: emu.version }) : t("saves.stateWarn", { emu: emu.name })}
    </p>
  );
}

const SOURCE_LABEL: Partial<Record<SourceId, string>> = {
  steam: "Steam",
  gog: "GOG",
  epic: "Epic",
  xbox: "Xbox",
  manual: "PC",
  recomp: "Recomp",
};

/** Jogos de PC da biblioteca ainda sem backup. */
export function useCandidates(o: SavesOverview | undefined): GameSummary[] {
  const lib = useLibrary();
  return useMemo(() => {
    const on = new Set((o?.games ?? []).map((g) => normalize(g.name)));
    return lib.games
      .filter((g) => g.source !== "emulator" && !on.has(normalize(g.name)))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [lib.games, o]);
}

/** O candidato com a pasta do PCGamingWiki (a de Windows, ou a primeira). */
export function useCandidate(g: GameSummary | null): AddCandidate | null {
  const pcgw = usePcgw(g?.id ?? null);
  if (!g || pcgw.isLoading) return null;
  const saves = pcgw.data?.data?.saves ?? [];
  const path = (saves.find((s) => s.system === "Windows") ?? saves[0])?.path ?? null;
  return { gameId: g.id, name: g.name, source: SOURCE_LABEL[g.source] ?? "PC", savePath: path };
}

/** Escolher o jogo para ligar o backup: busca e lista. */
export function PickGameDialog({ overview, onClose, onPick }: { overview: SavesOverview; onClose(): void; onPick(g: AddCandidate): void }) {
  const t = useT();
  const all = useCandidates(overview);
  const [query, setQuery] = useState("");
  const [chosen, setChosen] = useState<GameSummary | null>(null);
  const cand = useCandidate(chosen);
  const wanted = normalize(query.trim());
  const list = all.filter((g) => !wanted || normalize(g.name).includes(wanted)).slice(0, 60);
  return (
    <DialogFrame className="sv-dialog" title={t("saves.pick.title")} onClose={onClose} testId="save-pick-dialog">
      <div className="edit-form">
        <input
          className="field"
          type="search"
          value={query}
          placeholder={t("saves.search")}
          aria-label={t("saves.search")}
          onChange={(e) => setQuery(e.target.value)}
        />
        <ul className="sv-pick" aria-label={t("saves.pcGames")}>
          {list.map((g) => (
            <li key={g.id}>
              <button type="button" className="sess-row sv-row" aria-pressed={chosen?.id === g.id} onClick={() => setChosen(g)}>
                <GameIcon game={g} name={g.name} />
                <strong title={g.name}>{g.name}</strong>
              </button>
            </li>
          ))}
          {list.length === 0 && <li className="sess-dim">{t("sessions.noMatch")}</li>}
        </ul>
      </div>
      <div className="edit-actions">
        <Button variant="outline" className="edit-btn" onClick={onClose}>
          {t("common.cancel")}
        </Button>
        <Button className="edit-btn" disabled={!cand} onClick={() => cand && onPick(cand)}>
          {t("saves.pick.next")}
        </Button>
      </div>
    </DialogFrame>
  );
}

