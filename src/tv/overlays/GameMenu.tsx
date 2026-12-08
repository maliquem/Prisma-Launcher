import { useEffect, useLayoutEffect, useRef, useState } from "react";
import * as api from "../../data/api";
import { useT } from "../../data/i18n";
import { useAddToCollection, useCreateCollection, usePrisma } from "../../data/queries";
import type { GameSummary } from "../../data/types";
import type { ConfirmOptions } from "../../desktop/edit/ConfirmDialog";
import { useLibrary } from "../../desktop/LibraryContext";
import { cleanEntries, type MenuItem } from "../../ui/ContextMenu";
import { useGameEntries } from "../../ui/gameMenu";
import { CheckIcon, ChevronRightIcon, DownloadIcon, PrismaIcon } from "../../ui/icons";
import { useErrorToast, useToast } from "../../ui/Toast";
import { useFocus, useFocusAction } from "../focus/Focus";
import { GameOptions } from "../screens/GameOptions";
import { TextEntry } from "../screens/Edit";
import { tvSound } from "../sounds";
import type { HintAction } from "../ui/Glyph";
import { HintBar } from "../ui/HintBar";
import { useLayer } from "./layer";

/** Um nível da gaveta: uma lista (o menu ou um submenu), a confirmação ou as opções do Prisma. */
type Level =
  | { title: string; items: (MenuItem | "-")[] }
  | { title: string; confirm: ConfirmOptions }
  | { title: string; prisma: true };

function Row({ item, i, onPress }: { item: MenuItem; i: number; onPress(el: HTMLElement): void }) {
  const ref = useRef<HTMLLIElement>(null);
  useFocusAction(ref, (a) => {
    if (a !== "confirm") return false;
    if (item.disabled) {
      tvSound("error");
      return false;
    }
    if (ref.current) onPress(ref.current);
    return true;
  });
  const mark = item.radio ? (
    <span className={item.checked ? "dot-on" : "dot-off"} aria-hidden />
  ) : item.checked ? (
    <CheckIcon />
  ) : null;
  return (
    <li
      ref={ref}
      data-f
      data-inert={item.disabled || undefined}
      className={item.danger ? "danger" : undefined}
      style={{ "--k": i } as React.CSSProperties}
    >
      <span className="tv-gm-ic" aria-hidden>
        {item.icon}
      </span>
      <span className="tv-gm-l">{item.label}</span>
      {item.value && <span className="tv-gm-v">{item.value}</span>}
      {mark && <span className="tv-gm-v">{mark}</span>}
      {item.sub && <ChevronRightIcon size="0.8em" />}
    </li>
  );
}

/**
 * Gaveta do Select (Plano 19, item 19): as opções do menu de botão direito da janela para o jogo
 * focado. Submenus, a confirmação e o Prisma abrem como níveis dentro dela; B volta um nível e o
 * foco volta ao item que abriu; Select fecha.
 */
type Props = {
  onClose(): void;
  onEdit(id: number): void;
  onAchievements(id: number): void;
  onRemoving(ids: number[]): void;
};

export function GameMenu({ gameId, ...props }: Props & { gameId: number }) {
  const g = useLibrary().games.find((x) => x.id === gameId);
  // O jogo some da biblioteca (removido em outro lugar): a gaveta fecha.
  const { onClose } = props;
  useEffect(() => {
    if (!g) onClose();
  }, [g, onClose]);
  return g ? <Drawer g={g} {...props} /> : null;
}

function Drawer({ g, onClose, onEdit, onAchievements, onRemoving }: Props & { g: GameSummary }) {
  const t = useT();
  const toast = useToast();
  const fail = useErrorToast();
  const focus = useFocus();
  const prisma = usePrisma().data;
  const create = useCreateCollection();
  const add = useAddToCollection();
  const ref = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  // Cada nível guarda de qual item da lista de baixo saiu, para o foco voltar a ele.
  const [stack, setStack] = useState<{ level: Level; from: number }[]>([]);
  const [naming, setNaming] = useState<number[] | null>(null);
  const answer = useRef<((ok: boolean) => void) | null>(null);
  // Ligado quando a escolha abriu outro nível (confirmação, Prisma, nome): aí a gaveta fica.
  const kept = useRef(false);
  // O item escolhido agora: o nível que ele abrir volta a ele.
  const origin = useRef<HTMLElement | null>(null);
  const [target, setTarget] = useState(0);

  const push = (level: Level) => {
    kept.current = true;
    const at = [...(list.current?.querySelectorAll<HTMLElement>("[data-f]") ?? [])].indexOf(origin.current!);
    setStack((s) => [...s, { level, from: Math.max(0, at) }]);
    setTarget(0);
  };
  const settle = (ok: boolean) => {
    answer.current?.(ok);
    answer.current = null;
  };
  // A pergunta que ficou aberta quando a gaveta fecha vale "não".
  useEffect(() => () => settle(false), []);

  const entries = useGameEntries(g, {
    tv: true,
    confirm: (o) => {
      settle(false);
      push({ title: o.title, confirm: o });
      return new Promise((r) => (answer.current = r));
    },
    nameCollection: (ids) => {
      kept.current = true;
      setNaming(ids);
    },
    onRemoving,
    edit: onEdit,
    goTo: (section) => (section === "achievements" ? () => onAchievements(g.id) : null),
    prisma: prisma?.installed && { label: "Prisma", icon: <PrismaIcon />, onSelect: () => push({ title: "Prisma", prisma: true }) },
    metadata: {
      label: t("menu.meta.missingMany"),
      icon: <DownloadIcon />,
      onSelect: () =>
        void api
          .requeueGamesMetadata([g.id])
          .then((n) => toast.show(t("menu.meta.queued", { n })))
          .catch(fail),
    },
    art: null,
  });

  const top = stack.at(-1)?.level;
  const level: Level | null = top ?? (entries && { title: g.name, items: cleanEntries(entries) });

  const back = () => {
    if (!stack.length) return onClose();
    if (top && "confirm" in top) settle(false);
    setTarget(stack.at(-1)!.from);
    setStack((s) => s.slice(0, -1));
  };
  useLayer(ref, back, (a) => {
    // Com o teclado do nome aberto, Select não fecha tudo e perde o que foi digitado.
    if (a !== "view" || naming) return false;
    onClose();
    return true;
  });

  // Troca de nível: o foco vai ao primeiro item do novo, ou de volta ao que abriu o de cima.
  useLayoutEffect(() => {
    const all = list.current?.querySelectorAll<HTMLElement>("[data-f]");
    focus.setFocus(all?.[Math.min(target, all.length - 1)]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stack.length, !!entries]);

  const choose = (item: MenuItem, el: HTMLElement) => {
    origin.current = el;
    if (item.sub) return push({ title: item.label, items: cleanEntries(item.sub) });
    kept.current = false;
    item.onSelect?.();
    if (!kept.current) onClose();
  };

  let k = 0;
  const body =
    !level ? null : "prisma" in level ? (
      <GameOptions gameId={g.id} />
    ) : "confirm" in level ? (
      <>
        <p className="tv-sub">{level.confirm.message}</p>
        <ul>
          {/* Como no diálogo da janela, o foco começa em Cancelar. */}
          <Row i={0} item={{ label: t("common.cancel") }} onPress={back} />
          <Row
            i={1}
            item={{ label: level.confirm.confirmLabel, danger: true }}
            onPress={() => {
              settle(true);
              onClose();
            }}
          />
        </ul>
      </>
    ) : (
      <ul>
        {level.items.map((e, i) =>
          e === "-" ? <hr key={`s${i}`} /> : <Row key={`${i}${e.label}`} i={k++} item={e} onPress={(el) => choose(e, el)} />,
        )}
      </ul>
    );

  const inert = focus.focused?.dataset.inert !== undefined;
  return (
    <div ref={ref} className="tv-ov tv-menu tv-gmenu">
      <div className="tv-dim" />
      <nav className="tv-drawer right" aria-label={t("menu.label", { name: g.name })}>
        <h2>{level?.title ?? g.name}</h2>
        {stack.length > 0 && <div className="tv-sub">{g.name}</div>}
        <div ref={list} key={stack.length} className="tv-dbody" data-sy data-pad="80">
          {body}
        </div>
      </nav>
      <HintBar
        items={[
          ...(inert ? [] : [["confirm", t("tv.select")] as [HintAction, string]]),
          ["back", stack.length ? t("tv.back") : t("tv.close")],
          ["view", t("tv.close")],
        ]}
      />
      {naming && (
        <TextEntry
          label={t("menu.collectionName")}
          initial=""
          onClose={() => setNaming(null)}
          onDone={(name) => {
            const n = name.trim();
            if (!n) return;
            void (async () => {
              const id = await create.mutateAsync(n);
              for (const gameId of naming) await add.mutateAsync({ id, gameId });
            })().catch(fail);
            onClose();
          }}
        />
      )}
    </div>
  );
}
