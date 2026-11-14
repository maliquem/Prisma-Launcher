import { useT } from "../data/i18n";
import Button from "./Button";
import "./components.css";

/** Biblioteca vazia depois da importação: explica e oferece os dois caminhos. */
export default function EmptyLibrary({
  onAdd,
  onRefresh,
  refreshDisabled,
}: {
  onAdd: () => void;
  onRefresh: () => void;
  refreshDisabled?: boolean;
}) {
  const t = useT();
  return (
    <div className="empty-library" data-testid="empty-library">
      <h2>{t("empty.title")}</h2>
      <p>{t("empty.body")}</p>
      <div className="empty-actions">
        <Button className="empty-btn" data-primary onClick={onAdd}>
          {t("empty.add")}
        </Button>
        <Button
          variant="outline"
          className="empty-btn"
          onClick={onRefresh}
          disabled={refreshDisabled}
        >
          {t("empty.refresh")}
        </Button>
      </div>
    </div>
  );
}
