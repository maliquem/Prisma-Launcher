import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { errorText } from "../data/errors";
import { useT } from "../data/i18n";
import { keys } from "../data/keys";
import { socialCreateGroup } from "../data/social/api";
import type { Friend, PresenceView } from "../data/social/types";
import Button from "../ui/Button";
import { Avatar } from "./Avatar";
import { dotOf, photoOf } from "./presence";

// shortcut: o limite de 8 (malha de voz) só vale aqui na tela; o crate ainda não recusa grupos maiores. Levar ao crate no Plano 10B.
/** Até 8 pessoas por grupo, contando comigo. */
export const MAX_GROUP = 8;

type Props = {
  friends: Friend[];
  presence?: Record<string, PresenceView>;
  onCreated: (conv: string) => void;
  onCancel?: () => void;
};

/** Corpo do diálogo Novo grupo: nome e quem entra (só amigos, em duas colunas). */
export function NewGroup({ friends, presence = {}, onCreated, onCancel }: Props) {
  const t = useT();
  const qc = useQueryClient();
  const nameId = useId();
  const [name, setName] = useState("");
  const [pick, setPick] = useState<string[]>([]);
  const list = friends.filter((f) => f.state === "friend");
  const full = pick.length >= MAX_GROUP - 1;
  const create = useMutation({
    mutationFn: () => socialCreateGroup(name.trim(), pick),
    onSuccess: (conv) => {
      void qc.invalidateQueries({ queryKey: keys.social.conversations });
      onCreated(conv.id);
    },
  });

  const toggle = (id: string) =>
    setPick((p) => (p.includes(id) ? p.filter((x) => x !== id) : full ? p : [...p, id]));

  return (
    <form
      className="grp"
      onSubmit={(e) => {
        e.preventDefault();
        if (name.trim() && pick.length) create.mutate();
      }}
    >
      <label className="flabel" htmlFor={nameId}>
        {t("social.group.name")}
      </label>
      <div className="sfield">
        <input id={nameId} value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
      </div>
      <span className="flabel">{t("social.group.who", { n: pick.length, max: MAX_GROUP - 1 })}</span>
      {list.length ? (
        <ul className="grp-l">
          {list.map((f) => (
            <li key={f.nodeId}>
              <label>
                <input
                  type="checkbox"
                  checked={pick.includes(f.nodeId)}
                  disabled={!pick.includes(f.nodeId) && full}
                  onChange={() => toggle(f.nodeId)}
                />
                <Avatar
                  decorative
                  id={f.nodeId}
                  name={f.name}
                  photo={photoOf(f.avatar)}
                  size={28}
                  presence={dotOf(presence[f.nodeId])}
                />
                <span>{f.name}</span>
              </label>
            </li>
          ))}
        </ul>
      ) : (
        <p className="hint">{t("social.group.noFriends")}</p>
      )}
      {create.isError && (
        <p className="err-line" role="alert">
          {errorText(create.error, t)}
        </p>
      )}
      <footer className="soc-foot">
        <Button variant="ghost" onClick={onCancel}>
          {t("common.cancel")}
        </Button>
        <Button type="submit" disabled={!name.trim() || !pick.length || create.isPending}>
          {t("social.group.create")}
        </Button>
      </footer>
    </form>
  );
}
