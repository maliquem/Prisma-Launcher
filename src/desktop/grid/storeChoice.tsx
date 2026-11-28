import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";
import type { useT } from "../../data/i18n";
import type { SaveStamp } from "../../data/saves";
import type { Game, SourceId, StoreRef } from "../../data/types";

/** Lojas que abrem a instalação no próprio app. */
const INSTALLABLE: ReadonlySet<SourceId> = new Set<SourceId>(["steam", "epic", "gog"]);

export type Entry = Pick<Game, "id" | "name" | "source" | "installed" | "stores" | "storeDefault"> & Partial<Pick<Game, "launch">>;

/** "X:\jogos\FF7 (Disc 2).chd" → "FF7 (Disc 2).chd". */
export const fileName = (p: string) => p.split(/[\\/]/).pop() ?? p;

/** Os discos de um jogo de emulador com mais de um; senão, vazio (não há o que perguntar). */
export function discsOf(g: Entry): string[] {
  const discs = g.launch?.kind === "emulator" ? (g.launch.discs ?? []) : [];
  return discs.length > 1 ? discs : [];
}

/** O que o Jogar faz: abrir ou instalar numa loja, ou perguntar em qual. */
export type StorePlan =
  | { kind: "launch" | "install"; id: number }
  | { kind: "ask"; mode: "launch" | "install"; options: StoreRef[] };

/** As lojas da entrada; um jogo sozinho é a própria loja. */
export function storesOf(g: Entry): StoreRef[] {
  return g.stores?.length ? g.stores : [{ id: g.id, source: g.source, installed: g.installed, off: false }];
}

/** "Steam, GOG": as lojas da entrada. */
export function storeNames(g: Entry, t: ReturnType<typeof useT>): string {
  return storesOf(g)
    .map((s) => t(`source.${s.source}`))
    .join(", ");
}

/**
 * Instalada em uma loja ligada: abre. Em várias: a padrão, senão pergunta. Em nenhuma: instala
 * na padrão ou na única que instala, senão pergunta. Sem loja que instale, tenta abrir a entrada
 * (o núcleo diz o que falta).
 */
export function storePlan(g: Entry): StorePlan {
  const all = storesOf(g);
  // Todas desligadas é o mesmo que nenhuma: Editar não deixa, mas não prende a entrada.
  const on = all.some((s) => !s.off) ? all.filter((s) => !s.off) : all;
  const ready = on.filter((s) => s.installed);
  const mode = ready.length ? "launch" : "install";
  const options = ready.length ? ready : on.filter((s) => INSTALLABLE.has(s.source));
  const pick = options.find((s) => s.id === g.storeDefault) ?? (options.length === 1 ? options[0] : undefined);
  if (pick) return { kind: mode, id: pick.id };
  return options.length ? { kind: "ask", mode, options } : { kind: "launch", id: g.id };
}

export interface StoreAsk {
  name: string;
  mode: "launch" | "install";
  options: StoreRef[];
}

/** "Começar em qual disco?": a resposta é o índice em `discs`. */
export interface DiscAsk {
  name: string;
  mode: "disc";
  discs: string[];
}

/** "Qual save manter?" antes de abrir (backup em Só o Launcher): este PC mudou depois do slot do outro PC. */
export interface SaveAsk {
  name: string;
  mode: "save";
  /** Quando este PC mudou o save. */
  localChangedAt: number;
  /** O slot do outro PC. */
  slot: SaveStamp;
}

export type LaunchAsk = StoreAsk | DiscAsk | SaveAsk;
export type SaveKeep = "local" | "remote";
export type LaunchAnswer = StoreRef | number | SaveKeep | null;

type Choose = {
  (ask: StoreAsk): Promise<StoreRef | null>;
  (ask: DiscAsk): Promise<number | null>;
  (ask: SaveAsk): Promise<SaveKeep | null>;
};

// Sem quem pergunte (testes antigos, janelas sem Jogar): não escolhe.
const Ctx = createContext<Choose>(() => Promise.resolve(null));

/** Quem pergunta a loja ou o disco: a janela usa um diálogo, a TV uma gaveta com o controle. */
export const useStoreChoice = () => useContext(Ctx);

/** Guarda a pergunta aberta; `view` desenha (ou não, com `ask` nulo) e responde. */
export function StoreChoiceProvider({
  children,
  view,
}: {
  children: ReactNode;
  view: (ask: LaunchAsk | null, answer: (s: LaunchAnswer) => void) => ReactNode;
}) {
  const [ask, setAsk] = useState<LaunchAsk | null>(null);
  const resolver = useRef<((s: LaunchAnswer) => void) | null>(null);
  const choose = useCallback((a: LaunchAsk) => {
    resolver.current?.(null);
    setAsk(a);
    return new Promise<LaunchAnswer>((resolve) => {
      resolver.current = resolve;
    });
  }, []) as Choose;
  const answer = useCallback((s: LaunchAnswer) => {
    resolver.current?.(s);
    resolver.current = null;
    setAsk(null);
  }, []);
  return (
    <Ctx.Provider value={choose}>
      {children}
      {view(ask, answer)}
    </Ctx.Provider>
  );
}
