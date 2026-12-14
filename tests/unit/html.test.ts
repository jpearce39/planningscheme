import { describe, expect, it } from "vitest";
import { canonicalizeProvisionHtml, extractText, sanitizeProvisionHtml, blockAt } from "@/lib/content/html";

describe("provision HTML sanitising", () => {
  it("removes scripts, event handlers, iframes and javascript: links", () => {
    const out = sanitizeProvisionHtml(`<p onclick="x()">Hi<script>alert(1)</script></p><iframe src="https://e.x"></iframe><a href="javascript:alert(1)">bad</a><style>p{}</style>`);
    expect(out).not.toMatch(/script|onclick|iframe|javascript:|<style/i);
    expect(out).toContain("<p>Hi</p>");
  });
  it("hardens external links", () => {
    const out = sanitizeProvisionHtml(`<a href="https://example.org">x</a>`);
    expect(out).toContain('rel="noopener noreferrer nofollow"');
  });
});

describe("canonical HTML and text extraction", () => {
  it("assigns block ids and keeps text offsets consistent with DOM text", () => {
    const c = canonicalizeProvisionHtml(`<h3>Title</h3><p>First <em>para</em>.</p><ul><li>One</li><li>Two</li></ul>`);
    expect(c.html).toMatch(/data-block-id="/);
    const { text, blocks } = extractText(c.html);
    expect(text).toBe(c.text);
    const i = text.indexOf("para");
    expect(blockAt(blocks, i)?.id).toBeTruthy();
    expect(text).toContain("Two");
  });
  it("is stable: canonicalising twice gives the same hash", () => {
    const a = canonicalizeProvisionHtml(`<p>Same  text</p>`);
    const b = canonicalizeProvisionHtml(a.html);
    expect(b.hash).toBe(a.hash);
  });
});
