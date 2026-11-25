import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { errorText } from "../../data/errors";
import { useT } from "../../data/i18n";
import { overlayBrowser, overlayBrowserClose, overlayBrowserGo, useTvBrowserClosed, useTvBrowserUrl } from "../../data/overlay";
import { ChevronLeftIcon, ChevronRightIcon, CloseIcon, ReloadIcon } from "../../ui/icons";
import { siteOf } from "../../ui/siteOf";
import { useToast } from "../../ui/Toast";
import { useFocusAction } from "../focus/Focus";
import type { Action } from "../input/pad";
import { HintBar } from "../ui/HintBar";
import { useLayer } from "./layer";

type Go = "back" | "forward" | "reload" | "focus";
const DIRS = new Set<Action>(["up", "down", "left", "right"]);
const go = (a: Go) => void overlayBrowserGo(a).catch(() => undefined);

// Abrir e fechar em fila: um fechar que chegasse antes de a janela nascer a deixaria aberta sem a camada.
let queue: Promise<unknown> = Promise.resolve();
function inOrder<T>(f: () => Promise<T>): Promise<T> {
  const p = queue.then(f);
  queue = p.catch(() => undefined);
  return p;
}

function BarButton({ label, onPress, children }: { label: string; onPress(): void; children: ReactNode }) {
  const ref = useRef<HTMLButtonElement>(null);
  useFocusAction(ref, (a) => {
    if (a !== "confirm") return false;
    onPress();
    return true;
  });
  return (
    <button ref={ref} type="button" tabIndex={-1} className="tv-pill tv-web-b" aria-label={label} data-f>
      {children}
    </button>
  );
}

/**
 * Link aberto pela TV no navegador do Prisma (o mesmo do overlay): a página é uma janela própria, sem
 * acesso ao launcher, posta sobre o quadro entre a barra e as dicas. Com ela em foco, o analógico
 * esquerdo é o cursor, o direito rola, A clica, LB/RB voltam e avançam e B fecha (pelo launcher).
 * Na barra, o direcional e o A valem como em toda a TV, e baixo volta à página. Ao fechar, o foco volta à placa que abriu.
 */
export function TvBrowser({ url, onClose }: { url: string; onClose(): void }) {
  const t = useT();
  const toast = useToast();
  const ref = useRef<HTMLDivElement>(null);
  const page = useRef<HTMLDivElement>(null);
  const [addr, setAddr] = useState(url);
  useLayer(ref, onClose, (a) => {
    if (a === "prev") go("back");
    else if (a === "next") go("forward");
    // Para baixo da barra fica a página: o foco (e o controle como mouse) volta a ela.
    else if (a === "down") go("focus");
    // Nada passa para a tela de trás (menu, gaveta do jogo): a página está por cima dela.
    return a === "down" || !DIRS.has(a);
  });
  useTvBrowserClosed(onClose);
  useTvBrowserUrl(setAddr);
  useEffect(() => {
    const el = page.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const k = window.devicePixelRatio || 1;
    inOrder(() => overlayBrowser(
      url,
      {
        x: Math.round((window.screenX + r.left) * k),
        y: Math.round((window.screenY + r.top) * k),
        w: Math.round(r.width * k),
        h: Math.round(r.height * k),
      },
      true,
    )).catch((e) => {
      toast.show(errorText(e), { tone: "error" });
      onClose();
    });
    // Fechar por qualquer caminho (B, Esc, botão, sair da tela cheia) desmonta e fecha a página.
    return () => void inOrder(overlayBrowserClose).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url]);
  const site = siteOf(addr);
  return createPortal(
    <div ref={ref} className="tv-ov tv-web" role="dialog" aria-label={t("tv.browser.title")}>
      <header className="tv-web-bar">
        <BarButton label={t("overlay.back")} onPress={() => go("back")}>
          <ChevronLeftIcon />
        </BarButton>
        <BarButton label={t("overlay.forward")} onPress={() => go("forward")}>
          <ChevronRightIcon />
        </BarButton>
        <BarButton label={t("overlay.reload")} onPress={() => go("reload")}>
          <ReloadIcon />
        </BarButton>
        <div className="tv-web-addr" aria-label={t("overlay.address")}>
          <b>{site.host}</b>
          <span>{addr}</span>
        </div>
        <BarButton label={t("tv.close")} onPress={onClose}>
          <CloseIcon />
        </BarButton>
      </header>
      <div ref={page} className="tv-web-page">
        <p>{t("tv.browser.sticks")}</p>
      </div>
      <HintBar
        items={[
          ["confirm", t("tv.browser.click")],
          ["lbrb", t("tv.browser.history")],
          ["back", t("tv.close")],
        ]}
      />
    </div>,
    document.querySelector("[data-stage]") ?? document.body,
  );
}
