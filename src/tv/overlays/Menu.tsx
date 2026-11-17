import { useRef } from "react";
import * as api from "../../data/api";
import { useT } from "../../data/i18n";
import { useFocusAction } from "../focus/Focus";
import { HintBar } from "../ui/HintBar";
import { PrismaMark } from "../../ui/icons";
import { useLayer } from "./layer";

function Item({ label, i, onPress }: { label: string; i: number; onPress(): void }) {
  const ref = useRef<HTMLLIElement>(null);
  useFocusAction(ref, (a) => {
    if (a !== "confirm") return false;
    onPress();
    return true;
  });
  return (
    <li ref={ref} data-f style={{ "--k": i } as React.CSSProperties} onClick={onPress}>
      {label}
    </li>
  );
}

/** Menu Start: gaveta pela esquerda. Menu ou B fecha. */
export function Menu({
  onClose,
  onSearch,
  onSettings,
  onFriends,
  onAchievements,
  onExit,
}: {
  onClose(): void;
  onSearch(): void;
  onSettings(): void;
  onFriends(): void;
  onAchievements(): void;
  onExit(): void;
}) {
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);
  useLayer(ref, onClose, (a) => {
    if (a !== "menu") return false;
    onClose();
    return true;
  });
  return (
    <div ref={ref} className="tv-ov tv-menu">
      <div className="tv-dim" />
      <nav className="tv-drawer left">
        <div className="tv-brand">
          <PrismaMark size={34} />
          Prisma
        </div>
        <ul>
          <Item i={0} label={t("tv.menu.search")} onPress={onSearch} />
          <Item i={1} label={t("tv.menu.library")} onPress={onClose} />
          <Item i={2} label={t("tv.menu.achievements")} onPress={onAchievements} />
          <Item i={3} label={t("tv.menu.friends")} onPress={onFriends} />
          <Item i={4} label={t("tv.menu.settings")} onPress={onSettings} />
        </ul>
        <hr />
        <ul>
          <Item i={5} label={t("tv.menu.desktop")} onPress={onExit} />
          <Item i={6} label={t("tv.menu.quit")} onPress={() => void api.quitLauncher(false)} />
        </ul>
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
