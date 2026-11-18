import { useT } from "../../data/i18n";
import { useUnreadTotal } from "../../data/social/events";
import { NavIcon } from "../../ui/NavIcon";

/** Item "Amigos" da barra de cima, com a contagem de não lidas; abre a janela própria. */
export function FriendsNavButton({ onClick }: { onClick: () => void }) {
  const t = useT();
  const n = useUnreadTotal();
  return (
    <button
      type="button"
      className="topnav-item"
      title={t("nav.friends")}
      onClick={onClick}
    >
      <NavIcon name="friends" />
      <span className="topnav-label">{t("nav.friends")}</span>
      {n > 0 && (
        <span className="badge" key={n} role="img" aria-label={t("social.unreadCount", { n })}>
          {n > 99 ? "99+" : n}
        </span>
      )}
    </button>
  );
}
