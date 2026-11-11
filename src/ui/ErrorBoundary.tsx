import { Component, type ErrorInfo, type ReactNode } from "react";
import { t } from "../data/i18n";
import "./components.css";

interface Props {
  children: ReactNode;
  /** Recarrega a janela. Trocável nos testes. */
  onReload?: () => void;
}

/**
 * Último recurso contra erro de render: em vez da janela em branco, a mensagem traduzida e um
 * botão para recarregar a interface (o núcleo continua rodando).
 */
export default class ErrorBoundary extends Component<Props, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  componentDidCatch(error: unknown, info: ErrorInfo): void {
    console.error("render failed", error, info.componentStack);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    const reload = this.props.onReload ?? (() => window.location.reload());
    return (
      <div className="app-crash" role="alert" data-testid="app-crash">
        <p>{t("error.unknown")}</p>
        <button type="button" className="app-crash-reload mono" onClick={reload}>
          {t("common.reload")}
        </button>
      </div>
    );
  }
}
