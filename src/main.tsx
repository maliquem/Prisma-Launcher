import "./ui/fonts";
import "./ui/tokens.css";
import React from "react";
import ReactDOM from "react-dom/client";
import { windowLabel } from "./data/window";
import { pickRoot } from "./windows";

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    {pickRoot(windowLabel())}
  </React.StrictMode>,
);
