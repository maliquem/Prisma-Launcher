import { act, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, test, vi } from "vitest";
import { FocusProvider, useFocus, type FocusApi } from "../focus/Focus";
import { OptionRow } from "./OptionRow";

let api: FocusApi;
function Grab() {
  api = useFocus();
  return null;
}

const OPTS = ["60", "120", "144", "off"].map((v) => ({ value: v, label: v }));

function Cycle({ start }: { start: string }) {
  const [v, setV] = useState(start);
  return <OptionRow kind="cycle" label="Limite" value={v} options={OPTS} onChange={setV} />;
}

const focusRow = () => act(() => api.setFocus(screen.getByRole("button")));
const send = (a: Parameters<FocusApi["act"]>[0]) => act(() => void api.act(a));

describe("linha de opção", () => {
  test("toggle: confirm alterna", () => {
    const onChange = vi.fn();
    render(
      <FocusProvider>
        <Grab />
        <OptionRow kind="toggle" label="HDR" value={false} onChange={onChange} />
      </FocusProvider>,
    );
    focusRow();
    send("confirm");
    expect(onChange).toHaveBeenCalledWith(true);
    expect(api.act("right")).toBe(false);
  });

  test("cycle: confirm e direita avançam, esquerda volta, com volta no fim", () => {
    render(
      <FocusProvider>
        <Grab />
        <Cycle start="144" />
      </FocusProvider>,
    );
    focusRow();
    send("confirm");
    expect(screen.getByRole("button")).toHaveTextContent("off");
    send("right");
    expect(screen.getByRole("button")).toHaveTextContent("60");
    send("left");
    expect(screen.getByRole("button")).toHaveTextContent("off");
  });

  test("cycle com 1 opção igual ao valor atual não dispara onChange", () => {
    const onChange = vi.fn();
    render(
      <FocusProvider>
        <Grab />
        <OptionRow kind="cycle" label="Único" value="a" options={[{ value: "a", label: "A" }]} onChange={onChange} />
      </FocusProvider>,
    );
    focusRow();
    send("right");
    send("left");
    expect(onChange).not.toHaveBeenCalled();
  });

  test("disabled não grava", () => {
    const onChange = vi.fn();
    render(
      <FocusProvider>
        <Grab />
        <OptionRow kind="cycle" label="L" value="60" options={OPTS} onChange={onChange} disabled />
      </FocusProvider>,
    );
    focusRow();
    send("confirm");
    send("right");
    expect(onChange).not.toHaveBeenCalled();
  });
});
