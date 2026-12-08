/** Ordem global das fontes de metadados (Plano 16). Espelha `metadata/order.rs`: mesmos ids e padrões. */
export type OrderKind = "text" | "art";
export type SourceEntry = { id: string; on: boolean };

export const SOURCE_DEFAULTS: Record<OrderKind, readonly string[]> = {
  text: ["igdb", "steam", "gog"],
  art: ["steam_local", "steamgriddb", "igdb", "xbox_local"],
};

export const orderKey = (kind: OrderKind) => `metadata.order.${kind}`;

/** Valor ausente ou ilegível dá o padrão; id desconhecido some; id que falta entra no fim, ligado. */
export function parseOrder(kind: OrderKind, raw: string): SourceEntry[] {
  const known = SOURCE_DEFAULTS[kind];
  const out: SourceEntry[] = [];
  for (const part of raw.split(",")) {
    const item = part.trim();
    const off = item.startsWith("-");
    const id = off ? item.slice(1) : item;
    if (known.includes(id) && !out.some((e) => e.id === id)) out.push({ id, on: !off });
  }
  for (const id of known) if (!out.some((e) => e.id === id)) out.push({ id, on: true });
  return out;
}

export const serializeOrder = (entries: SourceEntry[]) =>
  entries.map((e) => (e.on ? e.id : `-${e.id}`)).join(",");

/** Espelha `SourceOrders::skips`: desligada quando aparece desligada em alguma lista e ligada em nenhuma. */
export function isSourceSkipped(id: string, textRaw: string, artRaw: string): boolean {
  const states = [parseOrder("text", textRaw), parseOrder("art", artRaw)]
    .map((list) => list.find((e) => e.id === id)?.on)
    .filter((v): v is boolean => v !== undefined);
  return states.includes(false) && !states.includes(true);
}
