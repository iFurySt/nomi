import { build, uiFixtureAssetLoaders } from "./ui-fixture-assets.mjs";
import { createRequire } from "node:module";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
const require = createRequire(import.meta.url),
  root = fileURLToPath(new URL("../", import.meta.url));
const reports = join(root, ".artifacts/outline");
await mkdir(reports, { recursive: true });
const output = await mkdtemp(join(reports, "run-"));
await build({
  absWorkingDir: root,
  entryPoints: ["scripts/fixtures/outline.tsx"],
  outfile: join(output, "renderer.js"),
  bundle: true,
  format: "iife",
  jsx: "automatic",
  conditions: ["style", "browser"],
  define: { "process.env.NODE_ENV": '"development"' },
  alias: {
    "@nomi/core": join(root, "packages/core/src/index.ts"),
    "@nomi/platform": join(root, "packages/platform/src/index.ts"),
    react: join(root, "apps/web/node_modules/react"),
    "react-dom": join(root, "apps/web/node_modules/react-dom"),
  },
  loader: uiFixtureAssetLoaders,
  logLevel: "warning",
});
await writeFile(
  join(output, "index.html"),
  '<!doctype html><html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="renderer.css"><body><div id="root"></div><script src="renderer.js"></script></body></html>',
);

async function check({ output }) {
  const { app, BrowserWindow } = require("electron");
  const { writeFileSync } = require("node:fs");
  const { join } = require("node:path");
  app.setPath("userData", join(output, "profile"));
  app.disableHardwareAcceleration();
  await app.whenReady();
  const win = new BrowserWindow({
    width: 1200,
    height: 900,
    show: false,
    webPreferences: { backgroundThrottling: false },
  });
  const run = (fn, arg) =>
    win.webContents.executeJavaScript(`(${fn})(${JSON.stringify(arg)})`);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const assert = (ok, message) => {
    if (!ok) throw Error(message);
  };
  const until = async (fn) => {
    for (let i = 0; i < 100; i++) {
      if (await fn()) return;
      await wait(30);
    }
    throw Error("Outline condition timed out: " + fn);
  };
  const shot = async (name, clip) =>
    writeFileSync(
      join(output, name + ".png"),
      (await win.webContents.capturePage(clip)).toPNG(),
    );
  const move = async (x, y) => {
    await win.webContents.debugger.sendCommand("Input.dispatchMouseEvent", {
      type: "mouseMoved",
      x,
      y,
      buttons: 0,
    });
    await wait(50);
  };
  const hoverItem = async (selector, index) => {
    const point = await run(
      ({ selector, index }) => {
        const rect = document
          .querySelectorAll(selector)
          [index].getBoundingClientRect();
        return [rect.left + rect.width / 2, rect.top + rect.height / 2];
      },
      { selector, index },
    );
    await move(...point);
  };
  const rail = ".writing-outline-rail span";
  const rows = '.writing-outline-panel [role="navigation"] button';
  const pin = ".writing-outline header button";
  const checkNotePin = async (note, pinned) => {
    await run((id) => (location.hash = id), note);
    await until(() =>
      run(
        (id) =>
          document.querySelector("article")?.dataset.note === id &&
          !!document.querySelector(".writing-outline-rail span"),
        note,
      ),
    );
    assert(
      (await run(
        () => !!document.querySelector(".writing-outline[data-pinned]"),
      )) === pinned,
      "Unexpected outline pin for " + note,
    );
  };
  const pinGeometry = async () =>
    run(
      ({ pin, rows }) => {
        const panel = document.querySelector(".writing-outline-panel");
        const edge = document
          .querySelector(".notes-scroll")
          .getBoundingClientRect().left;
        const pinBox = document.querySelector(pin).getBoundingClientRect();
        const first = document
          .querySelector(rows + " span")
          .getBoundingClientRect();
        return {
          x: pinBox.x,
          y: pinBox.y,
          titleX: first.x,
          gap: first.top + first.height / 2 - pinBox.top - pinBox.height / 2,
          backdropLeft:
            panel.getBoundingClientRect().left +
            parseFloat(getComputedStyle(panel, "::before").left) -
            edge,
        };
      },
      { pin, rows },
    );
  const clickPin = async (pressed) => {
    await hoverItem(pin, 0);
    await until(() =>
      run(() => {
        const hint = document.querySelector(".nomi-tooltip");
        return (
          hint &&
          hint.getBoundingClientRect().left > 0 &&
          getComputedStyle(hint).opacity === "1"
        );
      }),
    );
    const { x, y, valid } = await run(
      ({ pin, rows, pressed }) => {
        const button = document.querySelector(pin);
        const icon = button.querySelector("svg");
        const box = button.getBoundingClientRect();
        const label = document
          .querySelector(rows + " span")
          .getBoundingClientRect();
        const rect = icon.getBoundingClientRect();
        const style = getComputedStyle(button);
        return {
          x: box.x + box.width / 2,
          y: box.y + box.height / 2,
          valid:
            document.querySelectorAll(".writing-outline header svg").length ===
              1 &&
            button.getAttribute("aria-pressed") === String(pressed) &&
            icon.dataset.icon === (pressed ? "PinFilled" : "Pin") &&
            Math.abs(rect.left - label.left) < 1 &&
            rect.width === 14 &&
            box.width === 28 &&
            box.height === 28 &&
            style.borderRadius === "50%" &&
            style.backgroundColor !== "rgba(0, 0, 0, 0)" &&
            document
              .querySelector(".nomi-tooltip")
              .textContent.includes(pressed ? "取消固定目录" : "固定目录"),
        };
      },
      { pin, rows, pressed },
    );
    assert(valid, "Check pin alignment, size, tooltip and pressed state");
    await shot(pressed ? "unpin-tooltip" : "pin-tooltip", {
      x: 0,
      y: 295,
      width: 250,
      height: 310,
    });
    for (const type of ["mousePressed", "mouseReleased"])
      await win.webContents.debugger.sendCommand("Input.dispatchMouseEvent", {
        type,
        x,
        y,
        button: "left",
        clickCount: 1,
      });
    await until(() =>
      run(
        (p) => !!document.querySelector(".writing-outline[data-pinned]") !== p,
        pressed,
      ),
    );
  };
  const previewPositions = () =>
    run((selector) => {
      const list = document.querySelector(
        '.writing-outline-panel [role="navigation"]',
      );
      return [
        list.scrollTop,
        list.getBoundingClientRect().top,
        ...Array.from(
          document.querySelectorAll(selector),
          (row) => row.getBoundingClientRect().top,
        ),
      ].join(",");
    }, rows);
  const checkWheel = async (index) => {
    assert(
      await run(
        ({ index, rows, rail }) => {
          const titles = document.querySelectorAll(rows);
          const line = document
            .querySelectorAll(rail)
            [index].getBoundingClientRect();
          const label = titles[index].firstElementChild.getBoundingClientRect();
          const opacity = (i) =>
            Number(getComputedStyle(titles[i].firstElementChild).opacity);
          const next = index > 1 ? -1 : 1;
          return (
            Math.abs(
              line.top + line.height / 2 - label.top - label.height / 2,
            ) < 1 &&
            opacity(index) > opacity(index + next) &&
            opacity(index + next) > opacity(index + next * 2) &&
            label.height >
              titles[index + next].firstElementChild.getBoundingClientRect()
                .height &&
            getComputedStyle(titles[index].parentElement).maskImage.includes(
              "linear-gradient",
            )
          );
        },
        { index, rows, rail },
      ),
      "Wheel needs an aligned title and tapered neighbors",
    );
  };
  const checkPreview = async (index) => {
    assert(
      await run(
        ({ index, rail, rows }) => {
          const transparent = (element) =>
            getComputedStyle(element).backgroundColor === "rgba(0, 0, 0, 0)";
          const panel = document.querySelector(".writing-outline-panel");
          const style = getComputedStyle(panel);
          const lines = document.querySelectorAll(rail);
          const titles = document.querySelectorAll(rows);
          return (
            style.boxShadow === "none" &&
            style.borderWidth === "0px" &&
            transparent(panel) &&
            transparent(document.querySelector(".writing-outline-rail")) &&
            transparent(titles[index]) &&
            lines[index].hasAttribute("data-active") &&
            titles[index].hasAttribute("data-highlighted") &&
            getComputedStyle(lines[index], "::before").backgroundColor ===
              getComputedStyle(titles[index]).color &&
            getComputedStyle(titles[index]).color !==
              getComputedStyle(titles[0]).color &&
            titles[0].getAttribute("aria-current") === "location" &&
            document.querySelector(".notes-scroll").scrollTop === 0
          );
        },
        { index, rail, rows },
      ),
      "Hover must link the rail and title without a card or scrolling the document",
    );
  };
  const checkCenter = async () => {
    const bounds = await run(() => {
      const pane = document
        .querySelector(".notes-scroll")
        .getBoundingClientRect();
      const outline = document
        .querySelector(".writing-outline")
        .getBoundingClientRect();
      const parts = [
        ...document.querySelectorAll(
          ".writing-outline-panel, .writing-outline header",
        ),
      ];
      return {
        distance: (outline.top + outline.bottom - pane.top - pane.bottom) / 2,
        fits: parts.every((element) => {
          const r = element.getBoundingClientRect();
          return r.top >= pane.top && r.bottom <= pane.bottom;
        }),
      };
    });
    assert(
      Math.abs(bounds.distance) < 1 && bounds.fits,
      "Outline moved or overflowed: " + JSON.stringify(bounds),
    );
  };
  const viewport = async (width, height = 900) => {
    await win.webContents.debugger.sendCommand(
      "Emulation.setDeviceMetricsOverride",
      {
        width,
        height,
        deviceScaleFactor: 1,
        mobile: false,
      },
    );
    await until(() =>
      run(([w, h]) => innerWidth === w && innerHeight === h, [width, height]),
    );
    await wait(100);
  };
  const geom = () =>
    run(() => {
      const r = document.querySelector(".tiptap").getBoundingClientRect();
      const pane = document.querySelector(".notes-scroll");
      const p = pane.getBoundingClientRect();
      return {
        left: r.left,
        width: r.width,
        right: r.right,
        // Classic scrollbars occupy layout space on CI; compare the usable viewport.
        paneLeft: p.left + pane.clientLeft,
        paneRight: p.left + pane.clientLeft + pane.clientWidth,
      };
    });
  try {
    await win.loadFile(join(output, "index.html"));
    await until(() => run(() => !!document.querySelector(".writing-outline")));
    // Exercise the non-overlay scrollbar geometry even on a trackpad-equipped Mac.
    await win.webContents.insertCSS(
      ".notes-scroll::-webkit-scrollbar { width: 15px; }",
    );
    win.webContents.debugger.attach("1.3");
    await win.webContents.debugger.sendCommand(
      "Emulation.setFocusEmulationEnabled",
      { enabled: true },
    );
    await win.webContents.debugger.sendCommand("Emulation.setEmulatedMedia", {
      features: [{ name: "prefers-reduced-motion", value: "reduce" }],
    });
    // Hosted Macs can clamp native windows to a 1024px display. Exercise explicit
    // CSS viewport sizes so the wide pinned mode is actually available.
    await viewport(1200);
    const original = await geom();
    await checkCenter();
    await shot("centered-rail");
    assert(
      Math.abs(
        original.left -
          original.paneLeft -
          (original.paneRight - original.right),
      ) < 1,
      "Body margins are asymmetric: " + JSON.stringify(original),
    );
    await hoverItem(rail, 1);
    await until(() =>
      run(() => !!document.querySelector('[aria-label="固定目录"]')),
    );
    await checkPreview(1);
    const second = await pinGeometry();
    await hoverItem(rail, 2);
    await checkPreview(2);
    await checkWheel(2);
    const third = await pinGeometry();
    assert(
      second.backdropLeft >= 0 &&
        third.y < second.y &&
        [second, third].every(({ gap }) => gap > 24 && gap < 34),
      "The backdrop must stay in the pane and the pin must follow the first title",
    );
    assert(
      await run(
        (selector) =>
          document
            .querySelectorAll(selector)[2]
            .parentElement.getAnimations({ subtree: true }).length === 0,
        rows,
      ),
      "Reduced motion should skip wheel animation",
    );
    const positions = await previewPositions();
    await shot("hover-rail");
    await checkCenter();
    await shot("hover-detail", { x: 0, y: 340, width: 260, height: 180 });
    const railY = await run((selector) => {
      const rect = document
        .querySelectorAll(selector)[2]
        .getBoundingClientRect();
      return rect.top + rect.height / 2;
    }, rows);
    await move(90, railY);
    await checkPreview(2);
    await hoverItem(rows, 3);
    await checkPreview(3);
    await shot("hover-title");
    await hoverItem(rows, 1);
    await checkPreview(1);
    assert(
      positions === (await previewPositions()),
      "Moving between markers and titles shifted the outline",
    );
    assert(
      JSON.stringify(await geom()) === JSON.stringify(original),
      "Hover shifted the body",
    );
    await move(600, 20);
    await until(() =>
      run(() => !document.querySelector(".writing-outline-panel")),
    );
    await run(() => document.querySelector(".writing-outline-rail").focus());
    for (const type of ["keyDown", "keyUp"]) {
      await win.webContents.debugger.sendCommand("Input.dispatchKeyEvent", {
        type,
        key: "Tab",
        code: "Tab",
        windowsVirtualKeyCode: 9,
      });
    }
    await until(() =>
      run((selector) => {
        const button = document.querySelector(selector);
        return (
          button &&
          button === document.activeElement &&
          getComputedStyle(button).opacity === "1"
        );
      }, pin),
    );
    await run(() => document.activeElement.blur());
    await hoverItem(rail, 0);
    const startPin = await pinGeometry();
    assert(
      startPin.gap > 24 && startPin.gap < 34 && startPin.y > second.y,
      "First tick left a gap above the title",
    );
    await clickPin(false);
    const endPin = await pinGeometry();
    assert(
      startPin.x - endPin.x === 30 && startPin.titleX - endPin.titleX === 30,
      "Pin and titles must reclaim the rail width without motion in reduced mode",
    );
    await until(() =>
      run(() => !!document.querySelector(".writing-outline[data-pinned]")),
    );
    const checkPinned = async (width) => {
      const body = await geom();
      const layout = await run(() => {
        const outline = document.querySelector(".writing-outline[data-pinned]");
        if (!outline) return null;
        const row = outline.querySelectorAll('[role="navigation"] button')[1];
        const css = getComputedStyle(row);
        return {
          width: outline.offsetWidth,
          right: outline.getBoundingClientRect().right,
          clipped:
            row.scrollWidth > row.clientWidth &&
            css.textOverflow === "ellipsis" &&
            css.whiteSpace === "nowrap" &&
            row.title === row.textContent,
        };
      });
      assert(
        layout &&
          layout.width === width &&
          layout.clipped &&
          body.width === original.width &&
          Math.abs(body.left - layout.right - (body.paneRight - body.right)) <
            1 &&
          body.left - layout.right >= 68,
        "Pinned layout: " + JSON.stringify({ body, layout, width }),
      );
    };
    await checkPinned(220);
    assert(
      await run(() => {
        const outline = document.querySelector(".writing-outline");
        const text = document.querySelector(".tiptap").getBoundingClientRect();
        return (
          outline.getBoundingClientRect().right <= text.left - 50 &&
          outline
            .querySelector("header svg[data-icon='PinFilled']")
            .getAttribute("fill") === "currentColor"
        );
      }),
      "Pinned outline overlaps writing controls or has wrong pin icon",
    );
    await move(600, 20);
    assert(
      await run(
        () =>
          getComputedStyle(
            document.querySelector(".writing-outline header button"),
          ).opacity === "0",
      ),
      "Pin icon visible without hover",
    );
    assert(
      await run(
        () =>
          getComputedStyle(
            document.querySelector(".writing-outline button[aria-current]"),
          ).backgroundColor === "rgba(0, 0, 0, 0)",
      ),
      "Active chapter has background",
    );
    await shot("pinned-light");
    await checkCenter();
    await run(() =>
      localStorage.setItem("nomi.notes.outline-pinned.v1", "true"),
    );
    await checkNotePin("second", false);
    await run(() => document.querySelector(".writing-outline-rail").click());
    await until(() =>
      run((selector) => !!document.querySelector(selector), pin),
    );
    await run((selector) => document.querySelector(selector).click(), pin);
    await until(() =>
      run(() => !!document.querySelector(".writing-outline[data-pinned]")),
    );
    // Editing a heading should resize the column without changing prose width.
    await run(() => {
      document.querySelectorAll(".tiptap h2")[1].textContent = "练习";
    });
    await until(() =>
      run(() => {
        const outline = document.querySelector(".writing-outline[data-pinned]");
        return (
          outline && outline.offsetWidth >= 64 && outline.offsetWidth < 150
        );
      }),
    );
    const short = await geom();
    assert(
      short.width === original.width &&
        Math.abs(
          short.left - short.paneLeft - (short.paneRight - short.right),
        ) < 1,
      "Short headings must release unused space",
    );
    await shot("pinned-short-titles");
    await checkNotePin("first", true);
    await hoverItem(rows, 0);
    assert(
      await run(
        () =>
          getComputedStyle(
            document.querySelector(".writing-outline header button"),
          ).opacity === "1",
      ),
      "Pin unavailable on hover",
    );
    await shot("pinned-hover");
    await run(() =>
      document
        .querySelectorAll('.writing-outline [role="navigation"] button')[1]
        .click(),
    );
    await until(() =>
      run(
        () =>
          document
            .querySelectorAll('.writing-outline [role="navigation"] button')[1]
            .getAttribute("aria-current") === "location",
      ),
    );
    await run(() => (document.documentElement.dataset.theme = "dark"));
    await move(600, 20);
    await shot("pinned-dark");
    const scrollbar = await run(() => {
      const pane = document.querySelector(".notes-scroll");
      return pane.offsetWidth - pane.clientWidth;
    });
    await viewport(936 + scrollbar);
    await checkPinned(136);
    await shot("pinned-narrow");
    await viewport(864 + scrollbar);
    await checkPinned(64);
    await shot("pinned-minimum");
    await viewport(863 + scrollbar);
    assert(
      await run(() => !document.querySelector(".writing-outline[data-pinned]")),
      "Outline should collapse below 64px",
    );
    await viewport(864 + scrollbar);
    await checkPinned(64);
    await hoverItem(rows, 0);
    await clickPin(true);
    await hoverItem(rail, 0);
    await clickPin(false);
    await checkPinned(64);
    await move(500, 20);
    await viewport(820);
    await until(() =>
      run(() => !document.querySelector(".writing-outline[data-pinned]")),
    );
    let narrow = await geom();
    assert(
      Math.abs(
        narrow.left - narrow.paneLeft - (narrow.paneRight - narrow.right),
      ) < 1,
      "Compact outline shifts text",
    );
    await shot("compact");
    await hoverItem(rail, 2);
    await checkCenter();
    await shot("hover-compact-dark");
    await move(600, 20);
    await viewport(390);
    narrow = await geom();
    assert(
      Math.abs(
        narrow.left - narrow.paneLeft - (narrow.paneRight - narrow.right),
      ) < 1,
      "Mobile margins asymmetric",
    );
    assert(
      await run(() => document.documentElement.scrollWidth === innerWidth),
      "Mobile overflow",
    );
    await shot("mobile");
    await hoverItem(rail, 2);
    await checkCenter();
    await shot("hover-mobile-dark");
    await move(350, 20);
    await viewport(1200);
    await until(() =>
      run(() => !!document.querySelector(".writing-outline[data-pinned]")),
    );
    await hoverItem(rows, 0);
    await clickPin(true);
    await move(600, 20);
    assert(
      JSON.stringify(await geom()) === JSON.stringify(original),
      "Unpinning shifted body",
    );
    // More headings than rail slots, with the regular fade enabled.
    await win.webContents.debugger.sendCommand("Emulation.setEmulatedMedia", {
      features: [{ name: "prefers-reduced-motion", value: "no-preference" }],
    });
    await run(() => {
      document.documentElement.dataset.theme = "light";
      const body = document.querySelector(".tiptap");
      for (let i = 5; i <= 22; i++) {
        const heading = document.createElement("h2");
        heading.textContent = "第" + i + "节";
        const section = document.createElement("section");
        section.style.minHeight = "120px";
        section.append(heading);
        body.append(section);
      }
      document.querySelector(".notes-scroll").scrollTop = 0;
    });
    await until(() =>
      run(
        (selector) => document.querySelectorAll(selector).length === 12,
        rail,
      ),
    );
    await viewport(1200, 360);
    await hoverItem(rail, 0);
    await wait(180);
    await checkCenter();
    await hoverItem(rail, 3);
    await wait(140);
    await checkPreview(3);
    await checkWheel(3);
    await move(600, 20);
    await hoverItem(rail, 11);
    await wait(180);
    await checkCenter();
    await shot("short-window");
    const beforePin = await pinGeometry();
    await run(() => document.querySelector('[aria-label="固定目录"]').click());
    await until(() =>
      run(() => !!document.querySelector(".writing-outline[data-pinned]")),
    );
    const sliding = await run(() => {
      const panel = document.querySelector(".writing-outline-panel");
      return panel
        .getAnimations()
        .some((a) => a.effect.getKeyframes()[0].translate?.startsWith("30px"));
    });
    assert(sliding, "Pin and list should slide together");
    await wait(220);
    const afterPin = await pinGeometry();
    assert(
      beforePin.x - afterPin.x === 30 &&
        beforePin.titleX - afterPin.titleX === 30,
      "Pin animation ended at the wrong inset",
    );
    await checkCenter();
    await shot("short-pinned");
    await clickPin(true);
    const slidingBack = await run(() => {
      const panel = document.querySelector(".writing-outline-panel");
      const slides = panel
        .getAnimations({ subtree: true })
        .filter((a) =>
          a.effect.getKeyframes()[0].translate?.startsWith("-30px"),
        );
      for (const slide of slides) {
        slide.pause();
        slide.currentTime = 90;
      }
      return (
        slides.length === 2 &&
        slides.every((a) => a.effect.target.parentElement === panel)
      );
    });
    assert(slidingBack, "Unpin must slide both the pin and the titles back");
    const mid = await pinGeometry();
    assert(
      mid.x > afterPin.x &&
        mid.x < beforePin.x &&
        Math.abs(mid.x - afterPin.x - (mid.titleX - afterPin.titleX)) < 1 &&
        mid.backdropLeft >= 0,
      "Return motion misaligned the pin or crossed the divider",
    );
    await move(600, 20);
    assert(
      await run(() => {
        const outline = document.querySelector(
          ".writing-outline[data-returning]",
        );
        if (!outline) return false;
        for (const animation of outline.getAnimations({ subtree: true })) {
          if (animation.playState === "paused") animation.play();
        }
        return true;
      }),
      "Leaving the outline interrupted the return slide",
    );
    await until(() =>
      run(() => !document.querySelector(".writing-outline-panel")),
    );
    await viewport(1200);
    await hoverItem(rail, 4);
    await wait(180);
    await hoverItem(rail, 5);
    await wait(180);
    await checkWheel(5);
    await shot("wheel-detail", { x: 0, y: 280, width: 264, height: 320 });
    // Rewind a long turn to its first frame, then reverse midway. The
    // visual position must be continuous even when several ticks are skipped.
    const sampleTurn = (fraction) =>
      run(
        ({ rows, fraction }) => {
          const row = document.querySelectorAll(rows)[5];
          if (fraction !== null) {
            const animations = row.parentElement.getAnimations();
            if (
              !animations.some(
                (a) => a.transitionProperty === "--outline-scroll",
              )
            ) {
              throw Error("Expected a shared wheel transition");
            }
            for (const animation of animations) {
              animation.pause();
              animation.currentTime =
                animation.effect.getTiming().duration * fraction;
            }
          }
          const label = row.firstElementChild.getBoundingClientRect();
          return (label.top + label.bottom) / 2;
        },
        { rows, fraction },
      );
    const start = await sampleTurn(null);
    await hoverItem(rail, 11);
    const forward = await sampleTurn(0);
    const midway = await sampleTurn(0.5);
    await hoverItem(rail, 2);
    const reverse = await sampleTurn(0);
    const returning = await sampleTurn(0.5);
    assert(
      Math.abs(start - forward) < 1 &&
        midway < start &&
        Math.abs(midway - reverse) < 1 &&
        returning > midway,
      "Wheel jumped when changing direction: " +
        JSON.stringify({ start, forward, midway, reverse, returning }),
    );
    await hoverItem(rail, 11);
    await wait(180);
    await checkCenter();
    await checkPreview(11);
    await checkWheel(11);
    const y = await run((selector) => {
      const tick = document
        .querySelectorAll(selector)[11]
        .getBoundingClientRect();
      return tick.top + tick.height / 2;
    }, rail);
    await move(90, y);
    await checkPreview(11);
    await shot("hover-long");
    for (const type of ["mousePressed", "mouseReleased"])
      await win.webContents.debugger.sendCommand("Input.dispatchMouseEvent", {
        type,
        x: 90,
        y,
        button: "left",
        clickCount: 1,
      });
    await until(() =>
      run(
        (selector) =>
          document.querySelectorAll(selector)[11]?.hasAttribute("aria-current"),
        rows,
      ),
    );
    await move(600, 20);
    await until(() =>
      run(() => !document.querySelector(".writing-outline-panel")),
    );
    await checkCenter();
    await run(() => {
      const pane = document.querySelector(".notes-scroll");
      pane.scrollTop = pane.scrollHeight;
    });
    await until(() =>
      run(
        (selector) =>
          document.querySelectorAll(selector)[11].hasAttribute("data-active"),
        rail,
      ),
    );
    await hoverItem(rail, 11);
    await wait(150);
    await checkCenter();
    const lastPositions = await previewPositions();
    await hoverItem(rows, 20);
    await move(90, y);
    assert(
      lastPositions === (await previewPositions()) &&
        (await run(
          ({ rows, y }) => {
            const last = document.querySelectorAll(rows)[21];
            return (
              last.hasAttribute("data-highlighted") &&
              last.hasAttribute("aria-current") &&
              document.elementFromPoint(17, y).hasAttribute("data-active") &&
              document.elementFromPoint(90, y) === last
            );
          },
          { rows, y },
        )),
      "Last marker and title must remain aligned",
    );
    await shot("hover-last");
    await win.loadFile(join(output, "index.html"));
    await viewport(1200);
    await checkNotePin("first", false);
    await checkNotePin("second", true);
    console.log(
      "Outline passed: per-note pins across navigation and reload, vertical centering, short window, frameless wheel and gradient, first and last marker alignment, navigation, pin and unpin motion, tooltips, keyboard focus, chapter tracking, dark, compact and mobile.",
    );
    app.exit(0);
  } catch (e) {
    console.error(e);
    await shot("failure");
    app.exit(1);
  }
}
await writeFile(
  join(output, "main.cjs"),
  `(${check})(${JSON.stringify({ output })});setTimeout(()=>require('electron').app.exit(1),90000);`,
);
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
const background = require.resolve("./fixtures/background-electron.cjs");
const child = spawn(
  require("electron"),
  [background, join(output, "main.cjs")],
  {
    env,
    stdio: "inherit",
  },
);
process.exitCode = await new Promise((resolve) =>
  child.once("exit", (code) => resolve(code ?? 1)),
);
console.log(output);
