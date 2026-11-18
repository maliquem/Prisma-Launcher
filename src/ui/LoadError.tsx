import { useT } from "../data/i18n";
import { errorText } from "../data/errors";
import Button from "./Button";
import { AlertIcon } from "./icons";
import "./components.css";

/**
 * Falha ao carregar: diz que falhou e oferece "Tentar de novo" (guia 1.3.5), em vez de
 * mostrar a tela como vazia.
 */
export default function LoadError({
  error,
  onRetry,
  className,
}: {
  error?: unknown;
  onRetry?: () => void;
  className?: string;
}) {
  const t = useT();
  return (
    <div className={`load-error${className ? ` ${className}` : ""}`} role="alert" data-testid="load-error">
      <span className="load-error-icon">
        <AlertIcon />
      </span>
      <p>
        {t("state.loadFailed")}
        {error !== undefined && error !== null && <small>{errorText(error, t)}</small>}
      </p>
      {onRetry && (
        <Button variant="outline" size="sm" onClick={onRetry}>
          {t("common.retry")}
        </Button>
      )}
    </div>
  );
}
