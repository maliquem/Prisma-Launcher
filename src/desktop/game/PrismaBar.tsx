import { useState, type ReactNode } from "react";
import { AnimatePresence } from "motion/react";
import * as api from "../../data/api";
import { errorText } from "../../data/errors";
import { useT } from "../../data/i18n";
import { usePrisma } from "../../data/queries";
import type { PrismaPage } from "../../data/types";
import Button from "../../ui/Button";
import { MeterIcon, ProfileIcon, ReplayIcon, ShareIcon } from "../../ui/icons";
import { useToast } from "../../ui/Toast";
import InviteDialog from "./InviteDialog";

/** Barra do Prisma: só conectado, e só com um botão por capacidade anunciada. */
export default function PrismaBar() {
  const t = useT();
  const toast = useToast();
  const prisma = usePrisma().data;
  const [invite, setInvite] = useState(false);

  if (!prisma?.connected) return null;
  const has = (c: string) => prisma.caps.includes(c);

  function run(p: Promise<void>, ok?: string) {
    p.then(() => {
      if (ok) toast.show(ok);
    }).catch((e: unknown) => toast.show(errorText(e), { tone: "error" }));
  }
  const open = (page: PrismaPage) => () => run(api.prismaOpenPage(page));

  const buttons: { cap: string; icon: ReactNode; label: string; onClick: () => void }[] = [
    { cap: "page.meter", icon: <MeterIcon />, label: t("prisma.meter"), onClick: open("meter") },
    { cap: "share_invite", icon: <ShareIcon />, label: t("prisma.share"), onClick: () => setInvite(true) },
    {
      cap: "save_replay",
      icon: <ReplayIcon />,
      label: t("prisma.replay"),
      onClick: () => run(api.prismaSaveReplay(), t("prisma.replaySaved")),
    },
    { cap: "page.game_profile", icon: <ProfileIcon />, label: t("prisma.profile"), onClick: open("game_profile") },
  ];

  return (
    <div className="prisma-bar" data-testid="prisma-bar">
      <span className="prisma-bar-title mono">
        {t("prisma.bar")} <span className="dot-on">●</span>
      </span>
      {buttons
        .filter((b) => has(b.cap))
        .map((b) => (
          <Button key={b.cap} variant="outline" className="prisma-btn" onClick={b.onClick}>
            {b.icon}
            {b.label}
          </Button>
        ))}
      <AnimatePresence>{invite && <InviteDialog onClose={() => setInvite(false)} />}</AnimatePresence>
    </div>
  );
}
