import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { errorText } from "../data/errors";
import { useT } from "../data/i18n";
import { keys } from "../data/keys";
import { socialCreateGroup } from "../data/social/api";
import type { Friend } from "../data/social/types";
import Button from "../ui/Button";
import { Avatar } from "./Avatar";

// shortcut: o limite de 8 (malha de voz) só vale aqui na tela; o crate ainda não recusa grupos maiores. Levar ao crate no Plano 10B.
/** Até 8 pessoas por grupo, contando comigo. */
export const MAX_GROUP = 8;

/** Nome do grupo e quem entra (só amigos). */
export function NewGroup({ friends, onCreated }: { friends: Friend[]; onCreated: (conv: string) => void }) {
  const t = useT();
  const qc = useQueryClient();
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
      className="addf"
      onSubmit={(e) => {
        e.preventDefault();
        if (name.trim() && pick.length) create.mutate();
      }}
    >
      <h2>{t("social.group.new")}</h2>
      <label className="addf-in">
        <span className="ey">{t("social.group.name")}</span>
        <input autoFocus value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
      </label>
      <span className="ey">{t("social.group.who", { n: pick.length, max: MAX_GROUP - 1 })}</span>
      <div className="pick">
        {list.map((f) => (
          <label key={f.nodeId} className="pick-row">
            <input
              type="checkbox"
              checked={pick.includes(f.nodeId)}
              disabled={!pick.includes(f.nodeId) && full}
              onChange={() => toggle(f.nodeId)}
            />
            <Avatar decorative id={f.nodeId} name={f.name} size={28} />
            {f.name}
          </label>
        ))}
        {!list.length && <p className="hint">{t("social.group.noFriends")}</p>}
      </div>
      <Button type="submit" disabled={!name.trim() || !pick.length || create.isPending}>
        {t("social.group.create")}
      </Button>
      {create.isError && (
        <p className="err-line" role="alert">
          {errorText(create.error, t)}
        </p>
      )}
    </form>
  );
}
