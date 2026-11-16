import { useEffect, useRef, useState } from "react";
import { useT } from "../../../data/i18n";
import Segmented from "../../../ui/Segmented";
import { descriptionHtml, sanitizeHtml } from "./sanitize";

type Mode = "formatted" | "html";

/** `execCommand` está obsoleto, mas é o que um `contenteditable` tem sem biblioteca nova. */
function exec(cmd: string, arg?: string) {
  document.execCommand?.(cmd, false, arg);
}

/** Descrição em "Formatado" (contenteditable com barra) ou "HTML" cru, com prévia. */
export default function DescriptionEditor({
  id,
  value,
  onChange,
  label,
}: {
  id: string;
  value: string;
  onChange(v: string): void;
  label: string;
}) {
  const t = useT();
  const [mode, setMode] = useState<Mode>("formatted");
  const [preview, setPreview] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);

  // Só reescreve o editor quando o valor muda por fora (troca de modo, Voltar ao original).
  useEffect(() => {
    const el = ref.current;
    if (el && el.innerHTML !== value) el.innerHTML = value ? descriptionHtml(value) : "";
  }, [value, mode, preview]);

  const emit = () => ref.current && onChange(ref.current.innerHTML);
  const tool = (cmd: string, arg?: string) => () => {
    ref.current?.focus();
    exec(cmd, arg);
    emit();
  };
  const tools: { label: string; run: () => void }[] = [
    { label: t("gameEdit.desc.bold"), run: tool("bold") },
    { label: t("gameEdit.desc.italic"), run: tool("italic") },
    { label: t("gameEdit.desc.heading"), run: tool("formatBlock", "h3") },
    { label: t("gameEdit.desc.list"), run: tool("insertUnorderedList") },
    {
      label: t("gameEdit.desc.link"),
      run: () => {
        const url = window.prompt(t("gameEdit.desc.linkPrompt"), "https://");
        if (url && /^https?:\/\//i.test(url)) tool("createLink", url)();
      },
    },
    { label: t("gameEdit.desc.clear"), run: tool("removeFormat") },
  ];

  return (
    <div className="desc-editor">
      <div className="desc-bar">
        <Segmented<Mode>
          label={label}
          value={mode}
          onChange={setMode}
          options={[
            { value: "formatted", label: t("gameEdit.desc.formatted") },
            { value: "html", label: "HTML" },
          ]}
        />
        {mode === "formatted" && !preview && (
          <div className="desc-tools" role="toolbar" aria-label={t("gameEdit.desc.tools")}>
            {tools.map((b) => (
              <button key={b.label} type="button" className="edit-link mono" onMouseDown={(e) => e.preventDefault()} onClick={b.run}>
                {b.label}
              </button>
            ))}
          </div>
        )}
        <button type="button" className="edit-link mono desc-preview-btn" aria-pressed={preview} onClick={() => setPreview((p) => !p)}>
          {t("gameEdit.desc.preview")}
        </button>
      </div>
      {preview ? (
        <div
          className="desc-area about-text"
          data-testid="desc-preview"
          dangerouslySetInnerHTML={{ __html: sanitizeHtml(value) }}
        />
      ) : mode === "formatted" ? (
        <div
          id={id}
          ref={ref}
          className="desc-area"
          role="textbox"
          aria-multiline="true"
          aria-label={label}
          contentEditable
          suppressContentEditableWarning
          onInput={emit}
        />
      ) : (
        <textarea
          id={id}
          className="desc-area mono"
          aria-label={label}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </div>
  );
}
