import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as api from "../../data/api";
import { errorText } from "../../data/errors";
import { useT } from "../../data/i18n";
import { keys } from "../../data/keys";
import { useToast } from "../../ui/Toast";
import { Check } from "./layout";

/** "Abrir com o Windows" e, abaixo, "Abrir escondido na bandeja". Também usado na boas-vindas. */
export default function Autostart() {
  const t = useT();
  const qc = useQueryClient();
  const toast = useToast();
  const cur = useQuery({ queryKey: keys.autostart, queryFn: api.getAutostart }).data;
  if (!cur) return null;

  function change(next: api.AutostartState) {
    const prev = cur;
    qc.setQueryData(keys.autostart, next);
    api.setAutostart(next).catch((e) => {
      qc.setQueryData(keys.autostart, prev);
      toast.show(errorText(e), { tone: "error" });
    });
  }

  return (
    <>
      <Check label={t("settings.autostart")} checked={cur.enabled} onChange={(v) => change({ ...cur, enabled: v })} />
      <Check
        sub
        label={t("settings.autostartMinimized")}
        checked={cur.minimized}
        disabled={!cur.enabled}
        onChange={(v) => change({ ...cur, minimized: v })}
      />
    </>
  );
}
