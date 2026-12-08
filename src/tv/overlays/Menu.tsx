import { useRef } from "react";
import * as api from "../../data/api";
import { useT } from "../../data/i18n";
import { usePrisma } from "../../data/queries";
import { HintBar } from "../ui/HintBar";
import { useControllerToggles } from "../../ui/ControllersHud";
import { PrismaMark } from "../../ui/icons";
import { useLayer } from "./layer";
import { NavIcon, type NavIconName } from "../../ui/NavIcon";
import { tvSound } from "../sounds";
import { Press } from "../ui/Press";
import { notifyPadManual } from "../ui/Rows";

function Item({ icon, label, i, onPress }: { icon: NavIconName; label: string; i: number; onPress(): void }) {
  return (
    <Press as="li" onPress={onPress} style={{ "--k": i } as React.CSSProperties}>
      <NavIcon name={icon} />
      {label}
    </Press>
  );
}

/** Menu Start: gaveta pela esquerda. Menu ou B fecha. */
export function Menu({
  onClose,
  onSearch,
  onLibrary,
  onAddGame,
  onSettings,
  onFriends,
  onAchievements,
  onExit,
}: {
  onClose(): void;
  onSearch(): void;
  onLibrary(): void;
  onAddGame(): void;
  onSettings(): void;
  onFriends(): void;
  onAchievements(): void;
  onExit(): void;
}) {
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);
  const prisma = usePrisma().data;
  const padCtl = useControllerToggles(prisma?.caps ?? [], !!prisma?.connected, null);
  const hasPads = padCtl.canMap || padCtl.canBridge || padCtl.canKeyboard;
  useLayer(ref, onClose, (a) => {
    if (a !== "menu") return false;
    onClose();
    return true;
  });
  return (
    <div ref={ref} className="tv-ov tv-menu">
      <div className="tv-dim" />
      <nav className="tv-drawer left" data-sy data-pad="60">
        <div className="tv-brand">
          <PrismaMark size={34} />
          Prisma
        </div>
        <ul>
          <Item icon="search" i={0} label={t("tv.menu.search")} onPress={onSearch} />
          <Item icon="library" i={1} label={t("tv.menu.library")} onPress={onLibrary} />
          <Item icon="add" i={2} label={t("add.title")} onPress={onAddGame} />
          <Item icon="achievements" i={3} label={t("tv.menu.achievements")} onPress={onAchievements} />
          <Item icon="friends" i={4} label={t("tv.menu.friends")} onPress={onFriends} />
          <Item icon="settings" i={5} label={t("tv.menu.settings")} onPress={onSettings} />
        </ul>
        <hr />
        <ul>
          <Item icon="desktop" i={6} label={t("tv.menu.desktop")} onPress={onExit} />
          <Item icon="quit" i={7} label={t("tv.menu.quit")} onPress={() => void api.quitLauncher(false)} />
        </ul>
        {hasPads && (
          <>
            <hr />
            <div className="tv-menu-sec" role="group" aria-label={t("tv.menu.controllers")}>
              <span className="tv-lbl">{t("tv.menu.controllers")}</span>
              <div className="tv-menu-pads">
                {padCtl.canMap && (
                  <Press
                    className="tv-menu-chip"
                    aria-pressed={!!padCtl.pad?.mapping}
                    aria-disabled={!padCtl.pad || undefined}
                    onPress={() => {
                      if (!padCtl.pad) {
                        tvSound("error");
                        return;
                      }
                      notifyPadManual();
                      void padCtl.apply({ key: "pad_map", value: !padCtl.pad.mapping });
                    }}
                  >
                    <span className="tv-mc-l">{t("prisma.padMap")}</span>
                    <b>{t(padCtl.pad?.mapping ? "prisma.on" : "prisma.off")}</b>
                  </Press>
                )}
                {padCtl.canMap && (
                  <Press
                    className="tv-menu-chip"
                    aria-pressed={!!padCtl.pad?.stopped}
                    aria-disabled={!padCtl.pad?.mapping || undefined}
                    onPress={() => {
                      if (!padCtl.pad?.mapping) {
                        tvSound("error");
                        return;
                      }
                      void padCtl.apply({ key: "pad_stop", value: !padCtl.pad.stopped });
                    }}
                  >
                    <span className="tv-mc-l">{t("prisma.padStop")}</span>
                    <b>{t(padCtl.pad?.stopped ? "prisma.on" : "prisma.off")}</b>
                  </Press>
                )}
                {padCtl.canBridge && (
                  <Press
                    className="tv-menu-chip"
                    aria-pressed={padCtl.bridgeOn ?? undefined}
                    onPress={() =>
                      void padCtl.apply({
                        key: "pad_bridge",
                        value: padCtl.bridgeOn == null ? null : !padCtl.bridgeOn,
                      })
                    }
                  >
                    <span className="tv-mc-l">{t("prisma.padBridge")}</span>
                    <b>{padCtl.bridgeOn == null ? "—" : t(padCtl.bridgeOn ? "prisma.on" : "prisma.off")}</b>
                  </Press>
                )}
                {padCtl.canKeyboard && (
                  <Press
                    className="tv-menu-chip"
                    aria-pressed={padCtl.kbOn ?? undefined}
                    onPress={() =>
                      void padCtl.apply({
                        key: "keyboard",
                        value: padCtl.kbOn == null ? null : !padCtl.kbOn,
                      })
                    }
                  >
                    <span className="tv-mc-l">{t("prisma.keyboard")}</span>
                    <b>{padCtl.kbOn == null ? "—" : t(padCtl.kbOn ? "prisma.on" : "prisma.off")}</b>
                  </Press>
                )}
              </div>
            </div>
          </>
        )}
      </nav>
      <HintBar
        items={[
          ["confirm", t("tv.select")],
          ["back", t("tv.close")],
        ]}
      />
    </div>
  );
}
