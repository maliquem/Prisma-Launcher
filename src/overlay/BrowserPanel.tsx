import { useEffect, useRef, useState } from "react";
import { errorText } from "../data/errors";
import { useT } from "../data/i18n";
import { overlayBrowser, overlayBrowserClose, overlayBrowserGo } from "../data/overlay";
import { useToast } from "../ui/Toast";

/**
 * Aba Navegador: a página abre numa janela própria (sem acesso ao launcher) posta exatamente sobre
 * o quadro desta aba. Sair da aba ou fechar o overlay fecha a página.
 */
export function BrowserPanel() {
  const t = useT();
  const toast = useToast();
  const [url, setUrl] = useState("");
  const [open, setOpen] = useState(false);
  const frame = useRef<HTMLDivElement>(null);

  useEffect(() => () => void overlayBrowserClose().catch(() => undefined), []);

  async function go(to = url) {
    const el = frame.current;
    if (!el || !to.trim()) return;
    const r = el.getBoundingClientRect();
    const k = window.devicePixelRatio || 1;
    try {
      await overlayBrowser(to, {
        x: Math.round((window.screenX + r.left) * k),
        y: Math.round((window.screenY + r.top) * k),
        w: Math.round(r.width * k),
        h: Math.round(r.height * k),
      });
      setOpen(true);
    } catch (e) {
      toast.show(errorText(e), { tone: "error" });
    }
  }
  const nav = (a: "back" | "forward" | "reload") => void overlayBrowserGo(a).catch(() => undefined);

  return (
    <div className="ov-brow">
      <form
        className="ov-addr"
        onSubmit={(e) => {
          e.preventDefault();
          void go();
        }}
      >
        <button type="button" className="ov-nb" aria-label={t("overlay.back")} disabled={!open} onClick={() => nav("back")}>
          ‹
        </button>
        <button type="button" className="ov-nb" aria-label={t("overlay.forward")} disabled={!open} onClick={() => nav("forward")}>
          ›
        </button>
        <button type="button" className="ov-nb" aria-label={t("overlay.reload")} disabled={!open} onClick={() => nav("reload")}>
          ↻
        </button>
        <input
          type="text"
          inputMode="url"
          spellCheck={false}
          value={url}
          placeholder={t("overlay.address")}
          aria-label={t("overlay.address")}
          onChange={(e) => setUrl(e.target.value)}
        />
        <button type="submit" className="ov-nb" aria-label={t("overlay.go")}>
          →
        </button>
      </form>
      <div className="ov-page" ref={frame}>
        {!open && <p>{t("overlay.browserHint")}</p>}
      </div>
    </div>
  );
}
