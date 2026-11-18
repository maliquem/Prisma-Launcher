import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as api from "../../data/api";
import { errorText } from "../../data/errors";
import { useT } from "../../data/i18n";
import { keys } from "../../data/keys";
import { useToast } from "../../ui/Toast";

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
    <div className="set-field">
      <label className="edit-check">
        <input
          type="checkbox"
          checked={cur.enabled}
          onChange={(e) => change({ ...cur, enabled: e.target.checked })}
        />
        <span>{t("settings.autostart")}</span>
      </label>
      <label className="edit-check" data-disabled={!cur.enabled}>
        <input
          type="checkbox"
          checked={cur.minimized}
          disabled={!cur.enabled}
          onChange={(e) => change({ ...cur, minimized: e.target.checked })}
        />
        <span>{t("settings.autostartMinimized")}</span>
      </label>
    </div>
  );
}
