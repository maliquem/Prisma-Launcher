import { useQueryClient } from "@tanstack/react-query";
import { useT } from "../data/i18n";
import { keys } from "../data/keys";
import { socialAnswer, socialAnswerGroup } from "../data/social/api";
import { dropGroupInvite, useGroupInvites } from "../data/social/events";
import type { Friend } from "../data/social/types";
import Button from "../ui/Button";
import { useErrorToast } from "../ui/Toast";
import { Avatar } from "./Avatar";

/** Pedidos de amizade recebidos e convites de grupo, com Aceitar e Recusar. Some quando não há nenhum. */
export function Requests({ friends }: { friends: Friend[] }) {
  const t = useT();
  const qc = useQueryClient();
  const fail = useErrorToast();
  const groups = useGroupInvites();
  const asks = friends.filter((f) => f.state === "requestReceived");
  const names = Object.fromEntries(friends.map((f) => [f.nodeId, f.name]));
  if (!asks.length && !groups.length) return null;

  const answer = async (nodeId: string, accept: boolean) => {
    await socialAnswer(nodeId, accept).catch(fail);
    void qc.invalidateQueries({ queryKey: keys.social.friends });
  };
  const answerGroup = async (conv: string, accept: boolean) => {
    try {
      await socialAnswerGroup(conv, accept);
    } catch (e) {
      // O convite fica na lista para tentar de novo.
      fail(e);
      return;
    }
    dropGroupInvite(conv);
    void qc.invalidateQueries({ queryKey: keys.social.conversations });
  };

  return (
    <section className="reqs" aria-label={t("social.req.title")}>
      <div className="sec">
        <span>{t("social.req.title")}</span>
        <span>{asks.length + groups.length}</span>
      </div>
      {asks.map((f) => (
        <div className="req" key={f.nodeId}>
          <Avatar decorative id={f.nodeId} name={f.name} size={32} />
          <span className="nm">
            <b>{f.name}</b>
            <small>{t("social.req.friend")}</small>
          </span>
          <Button size="sm" onClick={() => void answer(f.nodeId, true)}>
            {t("social.req.accept")}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => void answer(f.nodeId, false)}>
            {t("social.req.decline")}
          </Button>
        </div>
      ))}
      {groups.map((g) => (
        <div className="req" key={g.conv}>
          <Avatar decorative id={g.conv} name={g.name} size={32} />
          <span className="nm">
            <b>{g.name}</b>
            <small>{t("social.req.group", { name: names[g.from] ?? t("social.unknown") })}</small>
          </span>
          <Button size="sm" onClick={() => void answerGroup(g.conv, true)}>
            {t("social.req.accept")}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => void answerGroup(g.conv, false)}>
            {t("social.req.decline")}
          </Button>
        </div>
      ))}
    </section>
  );
}
