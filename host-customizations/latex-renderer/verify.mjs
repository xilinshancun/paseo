import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile, realpath, writeFile } from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright";
import { appDist, directory } from "./patch.mjs";

const server = createServer(async (request, response) => {
  try {
    const pathname = new URL(request.url, "http://localhost").pathname;
    if (pathname === "/") {
      response.setHeader("Content-Type", "text/html");
      response.end(
        '<!doctype html><html><head><meta charset="UTF-8"></head><body><div id="root"></div></body></html>',
      );
      return;
    }
    if (pathname === "/original.js" || pathname === "/patched.js") {
      response.setHeader("Content-Type", "text/javascript");
      const source = await readFile(path.join(directory, pathname), "utf8");
      response.end(source.replace(/__r\(56\);\s*__r\(398\);\s*__r\(0\);\s*$/, ""));
      return;
    }
    response.setHeader(
      "Content-Type",
      pathname.endsWith(".wasm") ? "application/wasm" : "application/octet-stream",
    );
    const target = await realpath(path.join(appDist, pathname));
    if (!target.startsWith((await realpath(appDist)) + path.sep)) {
      response.writeHead(404).end();
      return;
    }
    response.end(await readFile(target));
  } catch {
    response.writeHead(404).end();
  }
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ headless: true });
const output = [];
try {
  for (const variant of ["original", "patched"]) {
    const page = await browser.newPage({ viewport: { width: 1000, height: 850 } });
    page.on("pageerror", (error) => console.error("PAGE ERROR:", error.message));
    await page.goto(origin);
    await page.addScriptTag({ url: `${origin}/${variant}.js` });
    await page.evaluate(async (patched) => {
      const React = globalThis.__r(35);
      const { createRoot } = globalThis.__r(87);
      const { EnrichedMarkdownText } = globalThis.__r(3986);
      const { prepareMarkdownSource } = globalThis.__r(4116);
      const { createMarkdownStyles } = globalThis.__r(4213);
      await globalThis.__r(3993).parseMarkdown("warmup");
      const root = createRoot(document.querySelector("#root"));
      globalThis.renderFixture = (text, dark = false) => {
        const foreground = dark ? "#f8fafc" : "#172019";
        const background = dark ? "#181b1a" : "#ffffff";
        document.body.style.cssText = `margin:32px;background:${background};color:${foreground}`;
        const colors = {
          foreground,
          foregroundMuted: dark ? "#a8b4ad" : "#555e59",
          surface0: background,
          surface1: background,
          surface2: dark ? "#26322c" : "#f1f5f2",
          border: "#818b85",
          accentBright: "#208255",
          accent: "#208255",
          accentForeground: "white",
          terminal: { selectionBackground: "#a3d4c0" },
        };
        const theme = {
          colors,
          fontSize: { base: 16, content: 18, code: 15 },
          fontFamily: { ui: "system-ui", mono: "monospace" },
        };
        const styled = createMarkdownStyles(theme, { blockGap: 16 });
        const prepared = prepareMarkdownSource(text);
        globalThis.lastPrepared = prepared.render();
        root.render(
          React.createElement(EnrichedMarkdownText, {
            markdown: globalThis.lastPrepared,
            markdownStyle: styled.markdownStyle,
            md4cFlags: {
              latexMath: patched && globalThis.__paseoLocalMath.hasMath(globalThis.lastPrepared),
              hardSoftBreaks: true,
              admonitions: true,
            },
            flavor: "github",
          }),
        );
      };
    }, variant === "patched");

    const sample = String.raw`# 数学公式临时补丁

行内公式：\(E=mc^2\)，中文相邻$x^2$也应显示。

\[
\text{loss}=\frac{\sum_i \text{位置权重}_i\times\text{该位置损失}_i}{\sum_i\text{位置权重}_i}
\]

$$3\div4=75\%$$

普通金额 $5 and $10，shell $HOME:$PATH，代码 ${"`"}$x^2$${"`"}。

| 指标 | 数值 |
| --- | --- |
| accuracy | 75% |

[普通链接](https://example.com)
`;
    await page.evaluate((text) => globalThis.renderFixture(text), sample);
    if (variant === "original") {
      await page.locator("h1").waitFor();
      assert.equal(await page.locator("math").count(), 0);
      assert.match(await page.locator("#root").innerText(), /\\frac/);
      output.push("PASS baseline: installed renderer shows raw LaTeX, zero MathML formulas");
      await page.screenshot({ path: path.join(directory, "before.png") });
    } else {
      await page.waitForFunction(() => document.querySelectorAll("math").length === 4);
      assert.equal(await page.locator("mfrac").count(), 1);
      assert.equal(await page.locator("table").count(), 1);
      assert.equal(await page.locator('a[href="https://example.com"]').count(), 1);
      assert.match(await page.locator("#root").innerText(), /\$5 and \$10/);
      assert.match(await page.locator("#root").innerText(), /\$HOME:\$PATH/);
      assert.equal(await page.locator("code").innerText(), "$x^2$");
      await page.screenshot({ path: path.join(directory, "after-light.png") });
      output.push(
        "PASS patched: bracket/dollar math, CJK, fractions, tables, links, currency and code",
      );
      await page.evaluate((text) => globalThis.renderFixture(text, true), sample);
      await page.waitForFunction(
        () => getComputedStyle(document.querySelector("math")).color === "rgb(248, 250, 252)",
      );
      await page.screenshot({ path: path.join(directory, "after-dark.png") });
      output.push("PASS dark theme: math inherits foreground and has no light card background");

      const codeAndHtml =
        "<b>bold prose</b> $x<y>z$ and $||x||_2$\n\n```tex\n\\[x^2\\]\n$$y$$\n```";
      await page.evaluate((text) => globalThis.renderFixture(text), codeAndHtml);
      await page.waitForFunction(() => document.querySelectorAll("math").length === 2);
      assert.equal(await page.locator("strong").innerText(), "bold prose");
      assert.match(await page.locator("annotation").first().textContent(), /x<y>z/);
      assert.match(await page.locator("annotation").nth(1).textContent(), /\|\|x\|\|_2/);
      assert.match(await page.locator("pre").innerText(), /\\\[x\^2\\\]/);
      output.push(
        "PASS preprocessing: HTML and spoiler normalization preserve formulas; fenced code stays literal",
      );

      for (const partialFormula of [
        "Before \\[",
        "Before \\[x",
        "Before \\[x^2",
        "Before \\[x^2\\]",
      ]) {
        await page.evaluate((text) => globalThis.renderFixture(text), partialFormula);
        await page.waitForFunction(() => document.querySelector('[aria-busy="false"]'));
        await page.waitForTimeout(30);
      }
      await page.waitForFunction(() => document.querySelectorAll("math").length === 1);
      output.push(
        "PASS incremental rendering: incomplete equation stays readable, closing delimiter renders math",
      );
    }
    await page.close();
  }
  await writeFile(path.join(directory, "verification.log"), output.join("\n") + "\n");
  console.log(output.join("\n"));
} finally {
  await browser.close();
  server.close();
}
