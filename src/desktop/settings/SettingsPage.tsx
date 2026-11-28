import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { useT } from "../../data/i18n";
import { modalOpen } from "../../ui/focusTrap";
import Button from "../../ui/Button";
import ViewSwap from "../../ui/ViewSwap";
import Appearance from "./Appearance";
import EmulatorsPage from "./emulators/EmulatorsPage";
import General from "./General";
import Library from "./Library";
import { CATEGORIES, Category, catNumber, Row, SearchQuery, type CategoryId } from "./layout";
import { Integrations } from "./PrismaSettings";
import IgdbProxy from "./IgdbProxy";
import Scripts from "./Scripts";
import SocialSettings, { RelaySettings } from "./SocialSettings";
import SavesSettings from "../saves/SavesSettings";
import "../edit/edit.css";
import "./settings.css";
import { ArrowLeftIcon } from "../../ui/icons";

function isTyping(el: EventTarget | null): boolean {
  return (
    el instanceof HTMLElement &&
    (el.isContentEditable ||
      ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName))
  );
}

const reducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

/**
 * As configurações, no lugar da área da biblioteca: página única com o índice fixo à esquerda (que
 * acompanha a rolagem) e a busca que filtra as opções. Esc volta (fora de um campo).
 */
export default function SettingsPage({
  onBack,
  initialSub = null,
}: {
  onBack: () => void;
  /** Abre direto numa subpágina (a aba Saves leva a Emuladores). */
  initialSub?: "emulators" | null;
}) {
  const t = useT();
  const root = useRef<HTMLDivElement | null>(null);
  const search = useRef<HTMLInputElement | null>(null);
  const navRef = useRef<HTMLOListElement | null>(null);
  // A subpágina Emuladores fica no lugar das seções; voltar (ou Esc) volta às configurações.
  const [sub, setSub] = useState<"emulators" | null>(initialSub);
  // Emuladores com rascunho não salvo pergunta antes de sair.
  const canLeave = useRef<(() => Promise<boolean>) | null>(null);
  const [query, setQuery] = useState("");
  const [empty, setEmpty] = useState(false);
  const [active, setActive] = useState<CategoryId>("general");
  const back = sub
    ? () => void (canLeave.current?.() ?? Promise.resolve(true)).then((ok) => ok && setSub(null))
    : onBack;

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (modalOpen()) return;
      if (e.key === "Escape" && !isTyping(e.target)) {
        e.preventDefault();
        back();
      } else if (!sub && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") {
        e.preventDefault();
        search.current?.focus();
        search.current?.select();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [back, sub]);

  // Ao abrir e a cada troca de subpágina: o botão que abriu sumiu, o foco não cai no body.
  useEffect(() => {
    root.current?.focus({ preventScroll: true });
  }, [sub]);

  // As linhas já se esconderam (efeitos dos filhos rodam antes); sobrou alguma?
  useEffect(() => {
    if (sub) return;
    setEmpty(!!query.trim() && !root.current?.querySelector(".set-opt:not([hidden])"));
  }, [query, sub]);

  // O índice acompanha a rolagem: vale a última categoria cujo título já passou do topo.
  useEffect(() => {
    if (sub) return;
    const scroller = root.current?.closest<HTMLElement>(".library-area");
    if (!scroller) return;
    function onScroll() {
      const top = scroller!.getBoundingClientRect().top + 96;
      let cur: CategoryId = CATEGORIES[0].id;
      for (const c of CATEGORIES) {
        const el = document.getElementById(`set-${c.id}`);
        if (el && el.getClientRects().length > 0 && el.getBoundingClientRect().top <= top) cur = c.id;
      }
      setActive(cur);
    }
    onScroll();
    scroller.addEventListener("scroll", onScroll, { passive: true });
    return () => scroller.removeEventListener("scroll", onScroll);
  }, [sub, query]);

  function go(id: CategoryId) {
    setActive(id);
    document.getElementById(`set-${id}`)?.scrollIntoView?.({
      behavior: reducedMotion() ? "auto" : "smooth",
      block: "start",
    });
    document.getElementById(`set-${id}-h`)?.focus({ preventScroll: true });
  }

  // Setas, Home e End andam pelo índice; Enter (o próprio botão) leva à categoria.
  function onNavKey(e: ReactKeyboardEvent) {
    const items = [...(navRef.current?.querySelectorAll<HTMLButtonElement>("button") ?? [])];
    const i = items.indexOf(document.activeElement as HTMLButtonElement);
    if (i < 0) return;
    const next =
      e.key === "ArrowDown" ? (i + 1) % items.length
      : e.key === "ArrowUp" ? (i - 1 + items.length) % items.length
      : e.key === "Home" ? 0
      : e.key === "End" ? items.length - 1
      : -1;
    if (next < 0) return;
    e.preventDefault();
    items[next].focus();
  }

  const nav = (
    <aside className="set-aside">
      <Button variant="ghost" className="settings-back" onClick={back}>
        <ArrowLeftIcon /> {t("page.back")}
      </Button>
      <h1 className="set-page-title">{t("settings.title")}</h1>
      <input
        ref={search}
        className="field set-search"
        type="search"
        value={query}
        placeholder={t("settings.search")}
        aria-label={t("settings.searchLabel")}
        aria-keyshortcuts="Control+F"
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape" && query) {
            e.preventDefault();
            setQuery("");
          }
        }}
      />
      <nav aria-label={t("settings.nav")}>
        <ol ref={navRef} onKeyDown={onNavKey}>
          {CATEGORIES.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                tabIndex={c.id === active ? 0 : -1}
                aria-current={c.id === active ? "true" : undefined}
                onClick={() => go(c.id)}
              >
                <span className="mono" aria-hidden>
                  {catNumber(c.id)}
                </span>
                {t(c.title)}
              </button>
            </li>
          ))}
        </ol>
      </nav>
    </aside>
  );

  return (
    <div
      className="settings"
      ref={root}
      tabIndex={-1}
      data-testid="settings-page"
      data-wide={sub ? "" : undefined}
      data-searching={query.trim() ? "" : undefined}
    >
      {sub && (
        <div className="settings-head">
          <Button variant="ghost" className="settings-back" onClick={back}>
            <ArrowLeftIcon /> {t("page.back")}
          </Button>
          <h1 className="mono">{t("emu.title")}</h1>
        </div>
      )}
      <ViewSwap view={sub ?? "main"}>
        {sub === "emulators" ? (
          <EmulatorsPage canLeave={canLeave} />
        ) : (
          <div className="set-page">
            {nav}
            <div className="set-content">
              <SearchQuery.Provider value={query}>
                <General />
                <Appearance />
                <Library />
                <Category id="emulators" title={t("emu.title")}>
                  <Row name={t("settings.row.emulators")} hint={t("emu.openHint")}>
                    <Button variant="outline" className="edit-btn" onClick={() => setSub("emulators")}>
                      {t("emu.open")}
                    </Button>
                  </Row>
                </Category>
                <Integrations />
                <SavesSettings onEmulators={() => setSub("emulators")} />
                <SocialSettings />
                <Category id="advanced" title={t("settings.advanced")}>
                  <Scripts />
                  <RelaySettings />
                  <IgdbProxy />
                </Category>
              </SearchQuery.Provider>
              {empty && (
                <div className="set-empty" role="status">
                  <p>{t("settings.searchEmpty", { q: query.trim() })}</p>
                  <Button
                    variant="outline"
                    className="edit-btn"
                    onClick={() => {
                      setQuery("");
                      search.current?.focus();
                    }}
                  >
                    {t("settings.searchClear")}
                  </Button>
                </div>
              )}
            </div>
          </div>
        )}
      </ViewSwap>
    </div>
  );
}
