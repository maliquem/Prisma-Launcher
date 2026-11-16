/** Chaves das consultas. Compartilhadas por queries.ts e events.ts. */
export const keys = {
  games: ["games"] as const,
  /** Prefixo de todos os detalhes de jogo. */
  gameAll: ["game"] as const,
  game: (id: number) => ["game", id] as const,
  achievements: (id: number) => ["achievements", id] as const,
  achievementHighlights: ["achievementHighlights"] as const,
  autostart: ["autostart"] as const,
  stores: ["stores"] as const,
  captures: (id: number) => ["captures", id] as const,
  prisma: ["prisma"] as const,
  prismaOptions: ["prismaOptions"] as const,
  tags: ["tags"] as const,
  collections: ["collections"] as const,
  smartLists: ["smartLists"] as const,
  setting: (key: string) => ["setting", key] as const,
  credential: (key: string) => ["credential", key] as const,
  /** Prefixo de todas as listas de candidatos. */
  candidatesAll: ["candidates"] as const,
  candidates: (id: number) => ["candidates", id] as const,
  gameEdit: (id: number) => ["gameEdit", id] as const,
  terms: (field: string) => ["terms", field] as const,
  termsAll: ["terms"] as const,
  artSearch: (id: number, kind: string) => ["artSearch", id, kind] as const,
  playActions: (id: number) => ["playActions", id] as const,
  social: {
    /** Prefixo de tudo do social. */
    all: ["social"] as const,
    status: ["social", "status"] as const,
    friends: ["social", "friends"] as const,
    presence: ["social", "presence"] as const,
    conversations: ["social", "conversations"] as const,
    messagesAll: ["social", "messages"] as const,
    messages: (conv: string) => ["social", "messages", conv] as const,
    settings: ["social", "settings"] as const,
    audio: ["social", "audio"] as const,
  },
};
