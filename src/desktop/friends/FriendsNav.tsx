import { useT } from "../../data/i18n";
import { useUnreadTotal } from "../../data/social/events";
import { NavIcon } from "../../ui/NavIcon";

/** Item "Amigos" da barra de cima, com a contagem de não lidas. */
export function FriendsNavButton({ active, onClick }: { active: boolean; onClick: () => void }) {
  const t = useT();
  const n = useUnreadTotal();
  return (
    <button
      type="button"
      className="topnav-item"
      aria-current={active ? "page" : undefined}
      onClick={onClick}
    >
      <NavIcon name="friends" />
      {t("nav.friends")}
      {n > 0 && (
        <span className="badge" key={n} aria-label={t("social.unreadCount", { n })}>
          {n > 99 ? "99+" : n}
        </span>
      )}
    </button>
  );
}
