import { describe, expect, it } from "vitest";
import { descriptionHtml, sanitizeHtml } from "./sanitize";

describe("sanitizeHtml", () => {
  it("remove script, on*, javascript: e img sem https", () => {
    const out = sanitizeHtml(
      '<p onclick="x()">oi<script>alert(1)</script></p><a href="javascript:alert(1)">ruim</a><img src="http://a/b.png"><img src="data:image/png;base64,AA">',
    );
    expect(out).toBe("<p>oi</p>ruim");
  });

  it("mantém p, b, ul e a[href^=http]", () => {
    const html = '<p><b>forte</b></p><ul><li>um</li></ul><a href="https://x.com">x</a><img src="https://x.com/a.png" alt="a">';
    expect(sanitizeHtml(html)).toBe(html);
  });

  it("tag desconhecida sai e deixa o texto", () => {
    expect(sanitizeHtml('<div class="c"><span style="color:red">texto</span></div>')).toBe("texto");
  });

  it("texto puro vira parágrafos", () => {
    expect(descriptionHtml("um\ndois\n\ntrês")).toBe("<p>um<br>dois</p><p>três</p>");
  });
});
