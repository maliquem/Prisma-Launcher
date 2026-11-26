import { useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import { useT } from "../data/i18n";
import { keys } from "../data/keys";
import { socialAnswer, socialAnswerGroup } from "../data/social/api";
import { dropGroupInvite, useGroupInvites } from "../data/social/events";
import type { Friend } from "../data/social/types";
import Button from "../ui/Button";
import { DUR, EASE_SMOOTH } from "../ui/motion";
import { useErrorToast } from "../ui/Toast";
import { Avatar } from "./Avatar";
import { ChevIcon } from "./icons";

type Ask = { id: string; name: string; group: boolean; sub: string };

/** Pedidos de amizade recebidos e convites de grupo, num formato só. */
function useAsks(friends: Friend[]): Ask[] {
  const t = useT();
  const groups = useGroupInvites();
  const names = Object.fromEntries(friends.map((f) => [f.nodeId, f.name]));
  return [
    ...friends
      .filter((f) => f.state === "requestReceived")
      .map((f) => ({
        id: f.nodeId,
        name: f.name,
        group: false,
        sub: t("social.req.friend"),
      })),
    ...groups.map((g) => ({
      id: g.conv,
      name: g.name,
      group: true,
      sub: t("social.req.group", {
        name: names[g.from] ?? t("social.unknown"),
      }),
    })),
  ];
}

/** Resumo na coluna da esquerda: fotinhas, "2 pedidos" e os nomes. Some quando não há nenhum. */
export function RequestsButton({ friends, onOpen }: { friends: Friend[]; onOpen(): void }) {
  const t = useT();
  const asks = useAsks(friends);
  if (!asks.length) return null;
  return (
    <button type="button" className="a-req" onClick={onOpen}>
      <span className="stack" aria-hidden>
        {asks.slice(0, 3).map((a) => (
          <Avatar decorative key={a.id} id={a.id} name={a.name} size={28} />
        ))}
      </span>
      <span className="tx">
        <b>{asks.length === 1 ? t("social.req.one") : t("social.req.many", { n: asks.length })}</b>
        <small>{asks.map((a) => a.name).join(", ")}</small>
      </span>
      <ChevIcon />
    </button>
  );
}

/** A lista do diálogo Pedidos, com Recusar e Aceitar; quem foi respondido desliza para fora. */
export function Requests({ friends }: { friends: Friend[] }) {
  const t = useT();
  const qc = useQueryClient();
  const fail = useErrorToast();
  const asks = useAsks(friends);

  const answer = async (a: Ask, accept: boolean) => {
    if (!a.group) {
      await socialAnswer(a.id, accept).catch(fail);
      void qc.invalidateQueries({ queryKey: keys.social.friends });
      return;
    }
    try {
      await socialAnswerGroup(a.id, accept);
    } catch (e) {
      // O convite fica na lista para tentar de novo.
      fail(e);
      return;
    }
    dropGroupInvite(a.id);
    void qc.invalidateQueries({ queryKey: keys.social.conversations });
  };

  // A lista fica montada mesmo vazia, para o último respondido também deslizar para fora.
  return (
    <>
      {!asks.length && <p>{t("social.req.none")}</p>}
      <ul className="req-l" aria-label={t("social.req.title")}>
        <AnimatePresence initial={false}>
          {asks.map((a) => (
            <motion.li
              key={a.id}
              exit={{
                opacity: 0,
                x: 24,
                transition: { duration: DUR.medium, ease: EASE_SMOOTH },
              }}
            >
              <Avatar decorative id={a.id} name={a.name} size={40} />
              <span className="tx">
                <b>{a.name}</b>
                <small>{a.sub}</small>
              </span>
              <Button size="sm" variant="ghost" onClick={() => void answer(a, false)}>
                {t("social.req.decline")}
              </Button>
              <Button size="sm" variant="outline" onClick={() => void answer(a, true)}>
                {t("social.req.accept")}
              </Button>
            </motion.li>
          ))}
        </AnimatePresence>
      </ul>
    </>
  );
}
