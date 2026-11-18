import "./components.css";
import { useT } from "../data/i18n";
import { useWindowFrame } from "../data/window";
import Button from "./Button";
import { CloseIcon, MaximizeIcon, MinimizeIcon, RestoreIcon } from "./icons";

/** Minimizar, maximizar/restaurar e fechar da janela sem moldura (barra de título do Prisma). */
export default function WindowControls({ className = "" }: { className?: string }) {
  const t = useT();
  const win = useWindowFrame();
  const label = win.maximized ? t("window.restore") : t("window.maximize");
  return (
    <div className={`win-controls ${className}`}>
      <Button
        variant="icon"
        size="sm"
        className="win-btn tx-color"
        aria-label={t("window.minimize")}
        title={t("window.minimize")}
        onClick={win.minimize}
      >
        <MinimizeIcon />
      </Button>
      <Button
        variant="icon"
        size="sm"
        className="win-btn tx-color"
        aria-label={label}
        title={label}
        onClick={win.toggleMaximize}
      >
        {win.maximized ? <RestoreIcon /> : <MaximizeIcon />}
      </Button>
      <Button
        variant="icon"
        size="sm"
        className="win-btn win-close tx-color"
        aria-label={t("window.close")}
        title={t("window.close")}
        onClick={win.close}
      >
        <CloseIcon />
      </Button>
    </div>
  );
}
