import { act, render, screen } from "@testing-library/react";
import { useState } from "react";
import { expect, test, vi } from "vitest";
import { FocusProvider, useFocus, type FocusApi } from "../focus/Focus";
import { Keyboard } from "./Keyboard";

let api: FocusApi;
function Grab() {
  api = useFocus();
  return null;
}

test("teclado digita e apaga", () => {
  const onDone = vi.fn();
  function K() {
    const [v, setV] = useState("");
    return <Keyboard value={v} onChange={setV} onDone={onDone} />;
  }
  render(
    <FocusProvider>
      <Grab />
      <K />
    </FocusProvider>,
  );
  const press = (name: string | RegExp) => {
    act(() => api.setFocus(screen.getByRole("button", { name })));
    act(() => void api.act("confirm"));
  };
  press("A");
  press("B");
  press(/apagar|backspace/i);
  press("OK");
  expect(onDone).toHaveBeenCalledWith("a");
});

test("maiúsculas: ⇧ troca a caixa das letras", () => {
  const onDone = vi.fn();
  function K() {
    const [v, setV] = useState("");
    return <Keyboard value={v} onChange={setV} onDone={onDone} />;
  }
  render(
    <FocusProvider>
      <Grab />
      <K />
    </FocusProvider>,
  );
  const press = (name: string | RegExp) => {
    act(() => api.setFocus(screen.getByRole("button", { name })));
    act(() => void api.act("confirm"));
  };
  press(/maiúsculas|shift/i);
  press("A");
  press(/maiúsculas|shift/i);
  press("B");
  press("OK");
  expect(onDone).toHaveBeenCalledWith("Ab");
});
