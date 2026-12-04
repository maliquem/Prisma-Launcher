import "./ui/styles";
import React from "react";
import ReactDOM from "react-dom/client";
import { getLang, loadLang } from "./data/i18n";
import { windowLabel } from "./data/window";
import { pickRoot, rootLoader } from "./windows";

const label = windowLabel();
await Promise.all([loadLang(getLang()), rootLoader(label)()]);

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    {pickRoot(label)}
  </React.StrictMode>,
);
