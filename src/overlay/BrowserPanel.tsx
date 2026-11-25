import { useEffect, useRef, useState } from "react";
import { errorText } from "../data/errors";
import { useT } from "../data/i18n";
import { overlayBrowser, overlayBrowserClose, overlayBrowserGo } from "../data/overlay";
import { buttonNames } from "../tv/glyphs";
import { usePadKind } from "../tv/input/useInput";
import Button from "../ui/Button";
import { ArrowRightIcon, ChevronLeftIcon, ChevronRightIcon, ReloadIcon } from "../ui/icons";
import { useToast } from "../ui/Toast";
import { FAVORITES, favoriteUrl } from "./favorites";

/**
 * Aba Navegador: a página abre numa janela própria (sem acesso ao launcher) posta exatamente sobre
 * o quadro desta aba. Sair da aba ou fechar o overlay fecha a página. Os favoritos já abrem a busca
 * do site pelo nome do jogo, para quem está no controle não precisar digitar.
 */
export function BrowserPanel({ game }: { game: string | null }) {
  const t = useT();
  const toast = useToast();
  const kind = usePadKind();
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
        <Button className="ov-nb" aria-label={t("overlay.back")} disabled={!open} onClick={() => nav("back")}>
          <ChevronLeftIcon />
        </Button>
        <Button className="ov-nb" aria-label={t("overlay.forward")} disabled={!open} onClick={() => nav("forward")}>
          <ChevronRightIcon />
        </Button>
        <Button className="ov-nb" aria-label={t("overlay.reload")} disabled={!open} onClick={() => nav("reload")}>
          <ReloadIcon />
        </Button>
        <input
          type="text"
          inputMode="url"
          spellCheck={false}
          value={url}
          placeholder={t("overlay.address")}
          aria-label={t("overlay.address")}
          onChange={(e) => setUrl(e.target.value)}
        />
        <Button type="submit" className="ov-nb" aria-label={t("overlay.go")}>
          <ArrowRightIcon />
        </Button>
      </form>
      <div className="ov-quick" role="toolbar" aria-label={t("overlay.favorites")}>
        {FAVORITES.map((f) => (
          <Button
            key={f.name}
            className="ov-pill"
            title={game ? t("overlay.favoriteSearch", { site: f.name, game }) : f.name}
            onClick={() => {
              const to = favoriteUrl(f, game);
              setUrl(to);
              void go(to);
            }}
          >
            {f.name}
          </Button>
        ))}
      </div>
      <div className="ov-page" ref={frame}>
        {!open && <p>{t("overlay.browserHint", buttonNames(kind, t("common.guide")))}</p>}
      </div>
    </div>
  );
}
