import { useEffect } from "react";
import { useSetting } from "./queries";
import { detectLang, isLang, setLang } from "./i18n";
import { useThemeVars } from "./theme";
import type { ThemeSetting } from "./types";

export const DEFAULT_THEME: ThemeSetting = "system";

export const THEME_KEY = "ui.theme";

export function parseTheme(v: unknown): ThemeSetting {
  return isTheme(v) ? v : DEFAULT_THEME;
}

export function isTheme(v: unknown): v is ThemeSetting {
  return v === "system" || v === "light" || v === "dark";
}

/** `system` remove o atributo e deixa valer `prefers-color-scheme`. */
export function applyTheme(theme: ThemeSetting): void {
  const root = document.documentElement;
  if (theme === "system") root.removeAttribute("data-theme");
  else root.setAttribute("data-theme", theme);
}

/** Lê `lang` e as chaves de tema do núcleo e os aplica (atributo `data-theme` e variáveis de cor). Sem `lang` gravado, segue o idioma do sistema. */
export function useAppearance(): void {
  const lang = useSetting("lang", "");
  const theme = useSetting(THEME_KEY, DEFAULT_THEME);

  useEffect(() => {
    if (lang.isPending) return;
    setLang(isLang(lang.value) ? lang.value : detectLang(navigator.language));
  }, [lang.isPending, lang.value]);

  useEffect(() => {
    applyTheme(parseTheme(theme.value));
  }, [theme.value]);

  useThemeVars();
}
