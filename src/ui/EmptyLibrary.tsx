import { useT } from "../data/i18n";
import { CornerButton } from "./Corners";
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
        <CornerButton className="empty-btn mono" data-primary onClick={onAdd}>
          {t("empty.add")}
        </CornerButton>
        <CornerButton
          className="empty-btn mono"
          onClick={onRefresh}
          disabled={refreshDisabled}
        >
          {t("empty.refresh")}
        </CornerButton>
      </div>
    </div>
  );
}
