import { useEffect, useState } from "react";
import { useT } from "../../data/i18n";
import { useSetting } from "../../data/queries";
import Button from "../../ui/Button";
import { AlertIcon } from "../../ui/icons";
import { Group, Row } from "./layout";
import { isRelayUrl } from "./SocialSettings";
import { useSave } from "./useSave";

/** Avançado → "Proxy do IGDB": só https; vazio volta ao padrão (`IGDB_PROXY_URL`, vazio até o Worker ser publicado). */
export default function IgdbProxy() {
  const t = useT();
  const save = useSave();
  const saved = useSetting("igdb.proxy_url", "").value;
  const [url, setUrl] = useState(saved);
  const [bad, setBad] = useState(false);
  useEffect(() => setUrl(saved), [saved]);

  const put = () => {
    const v = url.trim();
    if (v && !isRelayUrl(v)) return setBad(true);
    setBad(false);
    save("igdb.proxy_url", v, saved);
  };

  return (
    <Group title={t("settings.grp.igdbProxy")}>
      <Row name={t("settings.igdbProxy.name")} hint={t("settings.igdbProxy.hint")} htmlFor="igdb-proxy">
        <input
          id="igdb-proxy"
          className="field set-url"
          type="url"
          spellCheck={false}
          placeholder="https://"
          aria-invalid={bad || undefined}
          aria-describedby={bad ? "igdb-proxy-err" : undefined}
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && put()}
        />
        <Button variant="outline" className="edit-btn" disabled={url.trim() === saved} onClick={put}>
          {t("common.save")}
        </Button>
      </Row>
      {bad && (
        <p className="err-text" id="igdb-proxy-err" role="alert">
          <AlertIcon />
          {t("settings.igdbProxy.bad")}
        </p>
      )}
    </Group>
  );
}
