import { getLang } from "./i18n";

/** Guia do usuário no GitHub, no idioma atual. */
export const guideUrl = (lang = getLang()) =>
  `https://github.com/maliquem/Prisma-Launcher/blob/master/docs/guide/${lang === "pt-BR" ? "GUIA" : "GUIDE"}.md`;
