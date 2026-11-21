import { readFileSync } from "node:fs";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Avatar } from "./Avatar";
import { photoOf } from "./presence";

describe("Avatar", () => {
  it("shows the photo as a data URL", () => {
    const { container } = render(<Avatar id="n1" name="Ana" photo={photoOf("iVBORw0KGgo=")} />);
    expect(container.querySelector("img")?.getAttribute("src")).toBe("data:image/png;base64,iVBORw0KGgo=");
  });

  it("falls back to the initial when the photo fails to load", () => {
    const { container } = render(<Avatar id="n1" name="Ana" photo="data:image/png;base64,xx" />);
    fireEvent.error(container.querySelector("img")!);
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByRole("img", { name: "Ana" })).toHaveTextContent("A");
  });

  it("tries a new photo after a failed one", () => {
    const { container, rerender } = render(<Avatar id="n1" name="Ana" photo="data:image/png;base64,xx" />);
    fireEvent.error(container.querySelector("img")!);
    rerender(<Avatar id="n1" name="Ana" photo="data:image/png;base64,yy" />);
    expect(container.querySelector("img")).not.toBeNull();
  });
});

// Foto de amigo chega como data URL: sem `data:` no img-src o webview a bloqueia (imagem quebrada).
describe("CSP", () => {
  it("allows data: images in both CSPs", () => {
    const sec = JSON.parse(readFileSync("src-tauri/tauri.conf.json", "utf8")).app.security;
    for (const csp of [sec.csp, sec.devCsp] as string[]) {
      expect(/img-src[^;]*\bdata:/.test(csp)).toBe(true);
      expect(/img-src[^;]*\bblob:/.test(csp)).toBe(true);
    }
  });
});

// A regra "li > span" da TV pegava o próprio avatar (que é um span) e o esticava numa elipse.
describe("TV friends list CSS", () => {
  it("keeps the avatar out of the text-column rule", () => {
    const css = readFileSync("src/social/social.css", "utf8");
    expect(css).toMatch(/\.tvf-side li > span:not\(\.tvf-plus\):not\(\.av\)\s*\{/);
  });
});
