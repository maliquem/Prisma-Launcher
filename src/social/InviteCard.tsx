import { useState } from "react";
import { useT } from "../data/i18n";
import { socialOpenInvite } from "../data/social/api";
import type { Message } from "../data/social/types";
import Button from "../ui/Button";
import { CheckIcon, PadIcon } from "./icons";

type Props = {
  msg: Message;
  /** Nome de quem mandou. */
  from: string;
  prismaInstalled: boolean;
};

/** Cartão do convite do Prisma: "Preparando convite…" até o link chegar; sem Prisma, só o aviso. */
export function InviteCard({ msg, from, prismaInstalled }: Props) {
  const t = useT();
  const [opening, setOpening] = useState(false);
  if (msg.kind.type !== "invite") return null;
  const { link, game } = msg.kind;
  const ready = link !== "";

  const open = () => {
    setOpening(true);
    socialOpenInvite(link).catch(() => setOpening(false));
  };

  return (
    <div className={`inv${opening ? " taken" : ""}`}>
      <div className="top">
        <div className="art" />
        {game && <span className="ct">{game}</span>}
      </div>
      <div className="bd">
        <span className="ey">{t("social.invite.eyebrow")}</span>
        <p>{t(game ? "social.invite.game" : "social.invite.plain", { name: from })}</p>
        {!ready ? (
          <span className="ft">{t("social.invite.preparing")}</span>
        ) : !prismaInstalled ? (
          <span className="ft">{t("social.invite.noPrisma")}</span>
        ) : (
          <>
            <div className="acts">
              <Button size="sm" onClick={open}>
                <PadIcon />
                {t("social.invite.open")}
              </Button>
            </div>
            <div className="ok">
              <CheckIcon />
              <span>{t("social.invite.opening")}</span>
            </div>
            <span className="ft">{t("social.invite.askFirst")}</span>
          </>
        )}
      </div>
    </div>
  );
}
