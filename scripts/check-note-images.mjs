// Runs inside the isolated Electron process created by check-notes.mjs.
export async function checkNoteImages(win, output) {
  const assert = require("node:assert/strict");
  const { readFileSync, writeFileSync } = require("node:fs");
  const { join } = require("node:path");
  const wc = win.webContents;
  wc.on("console-message", (e) => {
    if (e.level === "error") console.error(e.message.slice(0, 400));
  });
  const js = (fn, arg) =>
    wc.executeJavaScript(`(${fn})(${JSON.stringify(arg)})`, true);
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const until = async (fn, attempts = 180, arg) => {
    for (let i = 0; i < attempts; i++) {
      if (await js(fn, arg)) return;
      await wait(40);
    }
    throw Error("Image test timeout: " + fn);
  };
  const shot = async (name) =>
    writeFileSync(
      join(output, name + ".png"),
      (await wc.capturePage()).toPNG(),
    );
  wc.debugger.attach("1.3");
  await wc.debugger.sendCommand("Emulation.setFocusEmulationEnabled", {
    enabled: true,
  });
  const mouse = async (type, point, down = false) => {
    await wc.debugger.sendCommand("Input.dispatchMouseEvent", {
      type,
      ...point,
      button: down || type === "mouseReleased" ? "left" : "none",
      buttons: down ? 1 : 0,
      clickCount: type === "mouseMoved" ? 0 : 1,
    });
    await wait(85);
  };
  const images = () =>
    [...document.querySelectorAll(".writing-image-line img")].map((img) => {
      const { x, y, width, height } = img.getBoundingClientRect();
      return { x, y, width, height };
    });
  const loaded = () =>
    !document.querySelector(".asset-image-skeleton") &&
    document.querySelectorAll(".writing-image-line img").length === 2 &&
    [...document.querySelectorAll(".writing-image-line img")].every(
      (i) => i.naturalWidth === 600,
    );
  const saved = () => !!document.querySelector("[data-save-state=saved]");
  await js(() => {
    location.hash = "/notes";
  });
  await until(() => !!document.querySelector('[aria-label="新建文稿"]'));
  await js(() => document.querySelector('[aria-label="新建文稿"]').click());
  await until(() => !!document.querySelector(".tiptap")?.editor);
  const insertImages = async (count) => {
    const files = new DataTransfer();
    const canvas = document.createElement("canvas");
    canvas.width = 600;
    canvas.height = 300;
    const ctx = canvas.getContext("2d");
    let bytes;
    for (const [name, color] of [
      ["first.jpg", "#098279"],
      ["second.jpg", "#8e79ca"],
      ["third.jpg", "#c88743"],
      ["fourth.jpg", "#376782"],
      ["fifth.jpg", "#dec749"],
      ["sixth.jpg", "#678199"],
    ].slice(0, count)) {
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, 600, 300);
      const blob = await new Promise((r) => canvas.toBlob(r, "image/jpeg"));
      files.items.add(new File([blob], name, { type: "image/jpeg" }));
      bytes ??= Array.from(new Uint8Array(await blob.arrayBuffer()));
    }
    const picker = document.querySelector("input[type=file]:not([accept])");
    picker.files = files.files;
    picker.dispatchEvent(new Event("change", { bubbles: true }));
    return bytes;
  };
  if (process.env.NOMI_DETACH_IMAGES === "1" || process.env.NOMI_DELETE_IMAGES === "1") {
    await js(insertImages, 6);
    const ready = () =>
      document.querySelectorAll(".writing-image-line img").length === 6 &&
      [...document.querySelectorAll(".writing-image-line img")].every((img) => img.naturalWidth);
    await until(ready);
    const layout = () =>
      [...document.querySelectorAll(".writing-image-line")].map((row) =>
        [...row.querySelectorAll("[data-writing-block]")].map((el) => el.dataset.writingBlock),
      );
    const initial = await js(layout);
    assert.deepEqual(initial.map((line) => line.length), [4, 2]);
    const [first, second, third, fourth] = initial[0];
    const detached = [[first], [second, third, fourth], initial[1]];
    const drag = async (index, selector, beside = false) => {
      const img = (await js(images))[index];
      const start = { x: img.x + img.width / 2, y: img.y + img.height / 2 };
      const end = await js(({ selector, beside }) => {
        const r = document.querySelector(selector).getBoundingClientRect();
        if (beside) return { x: r.right - 10, y: r.top + r.height / 2 };
        return { x: r.left + r.width / 2, y: r.bottom - 2 };
      }, { selector, beside });
      await mouse("mouseMoved", start);
      await mouse("mousePressed", start, true);
      await mouse("mouseMoved", { ...start, y: start.y - 12 }, true);
      await mouse("mouseMoved", end, true);
      if (beside) {
        assert.equal(await js(() => document.querySelector(".writing-drop-line")?.dataset.side), "right");
      } else assert(await js(() => {
        const line = document.querySelector(".writing-drop-line")?.getBoundingClientRect();
        const row = document.querySelector(".writing-image-line").getBoundingClientRect();
        return line && line.width === row.width && line.left === row.left;
      }), "Expected a full-row drop marker");
      await mouse("mouseReleased", end);
      await until(ready);
      await until(saved);
    };
    const history = (shiftKey) =>
      js((shiftKey) => document.querySelector(".writing-title").dispatchEvent(
        new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "z", metaKey: true, shiftKey }),
      ), shiftKey);
    if (process.env.NOMI_DELETE_IMAGES === "1") {
      const initialSizes = await js(images);
      const width = await js(() => document.querySelector(".writing-image-line").clientWidth);
      const press = async (key) => {
        for (const type of ["keyDown", "keyUp"])
          await wc.debugger.sendCommand("Input.dispatchKeyEvent", {
            type, key, code: key, windowsVirtualKeyCode: key === "Backspace" ? 8 : 46,
          });
      };
      const remove = async (index, key) => {
        const r = (await js(images))[index];
        const point = { x: r.x + r.width / 2, y: r.y + r.height / 2 };
        await mouse("mouseMoved", point);
        await mouse("mousePressed", point, true);
        await mouse("mouseReleased", point);
        await until(() => !!document.querySelector(".writing-image-toolbar"));
        await press(key);
        await until(() => !document.querySelector(".writing-image-toolbar"));
        await until(saved);
      };
      const undo = async () => {
        await history(false);
        await until(ready);
        assert.deepEqual(await js(layout), initial);
        assert.deepEqual(await js(images), initialSizes);
      };
      await remove(1, "Delete");
      assert.deepEqual(await js(layout), [[first, third, fourth], initial[1]]);
      const three = await js(images);
      assert.ok(Math.abs(three[2].x + three[2].width - three[0].x - width) < 1);
      assert.equal(three[3].width, initialSizes[4].width);
      await undo();
      const a = initialSizes[0], b = initialSizes[1];
      await mouse("mouseMoved", { x: a.x - 85, y: a.y + 10 });
      await mouse("mousePressed", { x: a.x - 85, y: a.y + 10 }, true);
      await mouse("mouseMoved", { x: b.x + 20, y: b.y + 40 }, true);
      await mouse("mouseReleased", { x: b.x + 20, y: b.y + 40 });
      await until(() => document.querySelectorAll("[data-block-selected]").length === 2);
      await press("Delete");
      await until(() => document.querySelectorAll(".writing-image-line img").length === 4);
      assert.deepEqual(await js(layout), [[third, fourth], initial[1]]);
      assert.equal((await js(images))[0].width, initialSizes[4].width);
      await undo();
      await mouse("mouseMoved", { x: a.x + 30, y: a.y + 20 });
      const grip = await js(() => {
        const box = document.querySelector(".writing-block-image .writing-block-gutter button[draggable] svg:last-child").getBoundingClientRect();
        return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
      });
      await mouse("mouseMoved", grip);
      await until(() => !!document.querySelector(".writing-block-menu .danger"));
      await js(() => document.querySelector(".writing-block-menu .danger").click());
      await until(() => document.querySelectorAll(".writing-image-line img").length === 5);
      assert.deepEqual(await js(layout), [[second, third, fourth], initial[1]]);
      assert.equal((await js(images))[0].width, three[0].width);
      await undo();
      await remove(5, "Backspace");
      const checkSingle = async () => {
        assert.deepEqual(await js(layout), [initial[0], [initial[1][0]]]);
        const single = (await js(images)).at(-1);
        assert.equal(single.width, width);
        assert.equal(single.height, width / 2);
      };
      await checkSingle();
      await undo();
      await history(true);
      await until(() => document.querySelectorAll(".writing-image-line img").length === 5);
      await until(saved);
      await new Promise((resolve) => { wc.once("did-finish-load", resolve); win.reload(); });
      await until(() => !!document.querySelector('img[alt="fifth.jpg"]')?.naturalWidth);
      await checkSingle();
      await shot("images-deleted");
      console.log("Image deletion passed: keys, marquee, menu, undo/redo and reload");
      return;
    }
    await drag(0, ".tiptap p");
    assert.deepEqual(await js(layout), detached);
    await history(false);
    await until(() => document.querySelectorAll(".writing-image-line").length === 2);
    assert.deepEqual(await js(layout), initial);
    await drag(3, ".writing-image-line + .writing-block-markdown .tiptap p");
    assert.deepEqual(await js(layout), [[first, second, third], [fourth], initial[1]]);
    await history(false);
    await until(() => document.querySelectorAll(".writing-image-line").length === 2);
    await drag(0, '.writing-image-line img[alt="third.jpg"]');
    assert.deepEqual(await js(layout), [[second, third, fourth], [first], initial[1]]);
    await history(false);
    await until(() => document.querySelectorAll(".writing-image-line").length === 2);
    await js(() => {
      document.querySelector(".tiptap").editor.commands.setContent("沿途的风景。");
    });
    await until(saved);
    await js(() => document.querySelector(".asset-image-open").click());
    await until(() => !!document.querySelector(".image-add-caption"));
    await js(() => document.querySelector(".image-add-caption").click());
    await until(() => document.activeElement.matches(".asset-caption"));
    await wc.insertText("晨光");
    await js(() => document.activeElement.blur());
    await until(saved);
    const before = await js(images);
    await drag(0, ".tiptap p");
    assert.deepEqual(await js(layout), detached);
    const after = await js(images);
    assert.ok(after[0].width > before[0].width);
    assert.ok(Math.abs(after[1].x - before[0].x) < 1);
    assert.ok(Math.abs(after[3].x + after[3].width - before[3].x - before[3].width) < 1);
    assert.equal(after[4].width, before[4].width);
    await history(false);
    await until(() => document.querySelectorAll(".writing-image-line").length === 2);
    assert.deepEqual(await js(layout), initial);
    await history(true);
    await until(() => document.querySelectorAll(".writing-image-line").length === 3);
    await until(saved);
    await new Promise((resolve) => { wc.once("did-finish-load", resolve); win.reload(); });
    await until(ready);
    assert.deepEqual(await js(layout), detached);
    assert.equal(
      await js(() => document.querySelector(".writing-image-line")?.querySelector(".asset-caption")?.value),
      "晨光",
    );
    await shot("images-detached");
    const [fifth, sixth] = initial[1];
    const moved = [[first, sixth], [second, third, fourth], [fifth]];
    const fullWidth = await js(() => document.querySelector(".writing-image-line").clientWidth);
    const checkLast = async () => {
      assert.deepEqual(await js(layout), moved);
      const last = (await js(images)).at(-1);
      assert.equal(last.width, fullWidth);
      assert.equal(last.height, fullWidth / 2);
    };
    await drag(5, ".writing-image-line img", true);
    await checkLast();
    await history(false);
    await until(() => document.querySelector(".writing-image-line").querySelectorAll("img").length === 1);
    assert.deepEqual(await js(layout), detached);
    await history(true);
    await until(() => document.querySelector(".writing-image-line").querySelectorAll("img").length === 2);
    await until(saved);
    await new Promise((resolve) => { wc.once("did-finish-load", resolve); win.reload(); });
    await until(ready);
    await checkLast();
    await shot("images-one-left");
    console.log("Image detachment passed: drafts, row edges, prose, undo/redo and reload");
    return;
  }
  const original = await js(insertImages, 2);
  await until(loaded);
  await until(saved);
  if (process.env.NOMI_EXTERNAL_IMAGES === "1") {
    // The real drag store hides File objects until drop, unlike new DataTransfer().
    const place = async (selector, side, names, expected = side, items = []) => {
      const { point, marker, wrapped, gap } = await js(({ selector, side }) => {
        const el = document.querySelector(selector);
        el.scrollIntoView({ block: "center", behavior: "instant" });
        const r = el.getBoundingClientRect();
        if (side === "list") {
          const y = r.bottom - 2;
          const x = r.left + 130;
          const next = el.closest("li").nextElementSibling;
          return {
            point: { x, y }, marker: { x: r.left - 8, y },
            wrapped: r.height >= 72 && { x, y: r.top + r.height * 0.56 },
            gap: next && { x, y: next.getBoundingClientRect().top - 1 },
          };
        }
        return {
          point: {
            x: side === "left" ? r.left + 8 : side === "right" ? r.right - 8 : r.left + r.width / 2,
            y: r.top + r.height * 0.55,
          },
        };
      }, { selector, side });
      const files = items.length ? [] : names.map((name) => {
        const path = join(output, name);
        writeFileSync(path, Buffer.from(original));
        return path;
      });
      const dispatch = (type, at = point) => wc.debugger.sendCommand("Input.dispatchDragEvent", {
        type, ...at, data: { items, files, dragOperationsMask: 1 },
      });
      await dispatch("dragEnter", marker);
      if (marker) {
        await dispatch("dragOver", marker);
        await until(() => !!document.querySelector(".writing-drop-line:not([data-nested]):not([data-side])"));
        for (const at of [wrapped, gap].filter(Boolean)) {
          await dispatch("dragOver", at);
          await wait(85);
          await shot(at === wrapped ? "external-wrapped" : "external-gap");
          assert.ok(await js(() => !!document.querySelector(".writing-drop-line[data-nested] > span")),
            "Missing list feedback at " + JSON.stringify(at));
        }
      }
      await dispatch("dragOver", wrapped || point);
      await until(() => !!document.querySelector(".writing-drop-line"));
      if (marker) {
        await until(() => !!document.querySelector(".writing-drop-line[data-nested] > span"));
        assert.ok(await js((selector) => {
          const guide = document.querySelector(".writing-drop-line");
          const line = guide.getBoundingClientRect();
          const item = document.querySelector(selector).getBoundingClientRect();
          return document.querySelectorAll(".writing-drop-item").length === 1 &&
            Math.abs(line.left - item.left) < 1 && Math.abs(line.top - item.bottom) < 1 &&
            Math.abs(guide.firstElementChild.getBoundingClientRect().left - guide.parentElement.getBoundingClientRect().left) < 1;
        }, selector));
      } else {
        assert.equal(await js(() => document.querySelector(".writing-drop-line").dataset.side), expected || undefined);
      }
      if (items.length) {
        assert.ok(wrapped);
        assert.deepEqual(await js(() => window.previewCalls), []);
      }
      await shot("external-" + names[0]);
      await dispatch("drop", wrapped || point);
      await until(() => !document.querySelector(".writing-drop-line,.writing-drop-item"));
      await until(
        (files) => files.every((name) =>
          document.querySelector('img[alt="' + name + '"]')?.naturalWidth,
        ),
        180,
        names,
      );
      await until(saved);
    };
    const lines = () => [...document.querySelectorAll(".writing-image-line")].map(
      (line) => [...line.querySelectorAll("img")].map((img) => img.alt),
    );
    await place('img[alt="first.jpg"]', "right", ["added.jpg"]);
    assert.deepEqual(await js(lines), [["first.jpg", "added.jpg", "second.jpg"]]);
    await place('img[alt="second.jpg"]', "left", ["a.jpg", "b.jpg"]);
    const row = ["first.jpg", "added.jpg", "a.jpg", "b.jpg", "second.jpg"];
    assert.deepEqual(await js(lines), [row]);
    await js(() => document.querySelector(".tiptap").editor.commands.setContent(
      "<p>Before</p><p>Target</p><p>After</p>",
    ));
    await until(() => !!document.querySelector(".tiptap p:nth-child(2)"));
    await until(saved);
    await place(".tiptap p:nth-child(2)", "left", ["left.jpg", "next.jpg"]);
    await until(() => !!document.querySelector(".writing-columns img")?.naturalWidth);
    const columns = () => [...document.querySelector(".writing-columns").children].map(
      (el) => el.querySelector("img")?.alt ?? el.querySelector(".tiptap").textContent,
    );
    assert.deepEqual(await js(columns), ["left.jpg", "next.jpg", "Target"]);
    assert.deepEqual(await js(() => [...document.querySelectorAll(".tiptap p")]
      .map((el) => el.textContent).filter(Boolean)), ["Before", "Target", "After"]);
    await place(".writing-columns .tiptap p", "right", ["right.jpg"]);
    await until(() => !!document.querySelector('img[alt="right.jpg"]')?.naturalWidth);
    const joined = ["left.jpg", "next.jpg", "Target", "right.jpg"];
    assert.deepEqual(await js(columns), joined);
    const history = (shiftKey) => js((shiftKey) =>
      document.querySelector(".writing-title").dispatchEvent(
        new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "z", metaKey: true, shiftKey }),
      ), shiftKey);
    await history(false);
    await until(() => !document.querySelector('img[alt="right.jpg"]'));
    assert.deepEqual(await js(columns), ["left.jpg", "next.jpg", "Target"]);
    await history(true);
    await until(() => !!document.querySelector('img[alt="right.jpg"]')?.naturalWidth);
    await until(saved);
    await new Promise((resolve) => { wc.once("did-finish-load", resolve); win.reload(); });
    await until(() => !!document.querySelector('img[alt="right.jpg"]')?.naturalWidth);
    assert.deepEqual(await js(columns), joined);
    await shot("external-reopened");
    const batch = ["p.jpg", "q.jpg", "r.jpg", "s.jpg", "t.jpg", "u.jpg"];
    await place('img[alt="second.jpg"]', undefined, batch);
    assert.deepEqual((await js(lines)).slice(-3), [row, batch.slice(0, 4), batch.slice(4)]);
    await shot("external-batch");
    const overflow = batch.map((name) => "extra-" + name);
    await place('img[alt="second.jpg"]', "right", overflow, null);
    assert.deepEqual((await js(lines)).slice(-5), [
      row, overflow.slice(0, 4), overflow.slice(4), batch.slice(0, 4), batch.slice(4),
    ]);
    const longItem = "中文和英文混排时，图片可以直接放在这个列表项下方。".repeat(4);
    await js((text) => document.querySelector(".tiptap").editor.commands.setContent(
      "1. Looped Transformer\n2. Computer Use\n\n- **GQA&MLA** " + text + "\n- Models\n  - Nested", { contentType: "markdown" },
    ), longItem);
    await until(() => !!document.querySelector(".tiptap ul ul li p"));
    await until(saved);
    const attached = () => [...document.querySelectorAll(".writing-list-image img")].map(
      (img) => [img.closest("li").querySelector("p").textContent, img.alt],
    );
    // A browser can send HTML and the enclosing link without a File. Stub
    // only the HTTPS response, keeping the real protected Chromium drag store.
    await js((bytes) => {
      window.previewCalls = [];
      window.nomiPreview = {
        load: async (url) => {
          window.previewCalls.push(url);
          return { url, bytes: new Uint8Array(bytes), mime: "image/jpeg" };
        },
      };
    }, original);
    const src = "https://example.com/figure?size=large";
    await place(".tiptap ul > li:first-child > p", "list", ["image.jpg"], "list", [
      { mimeType: "text/uri-list", data: "https://example.com/article" },
      { mimeType: "text/html", data: '<a href="https://example.com/article"><img src="' + src + '"></a>' },
    ]);
    assert.deepEqual(await js(() => window.previewCalls), [src]);
    await js(() => { delete window.nomiPreview; });
    await place(".tiptap ol li p", "list", ["loop.jpg"]);
    await place(".tiptap ol li:nth-child(2) p", "list", ["extensionless"]);
    const single = [["Looped Transformer", "loop.jpg"], ["Computer Use", "extensionless"], ["GQA&MLA " + longItem, "image.jpg"]];
    assert.deepEqual(await js(attached), single);
    await place(".tiptap ul ul li p", "list", ["nest-a.jpg", "nest-b.jpg"]);
    const nested = [...single, ["Nested", "nest-a.jpg"], ["Nested", "nest-b.jpg"]];
    assert.deepEqual(await js(attached), nested);
    await history(false);
    await until(() => !document.querySelector('img[alt="nest-a.jpg"]'));
    assert.deepEqual(await js(attached), single);
    await history(true);
    await until(() => !!document.querySelector('img[alt="nest-b.jpg"]')?.naturalWidth);
    await until(saved);
    await new Promise((resolve) => { wc.once("did-finish-load", resolve); win.reload(); });
    await until(() => !!document.querySelector('img[alt="nest-b.jpg"]')?.naturalWidth);
    assert.deepEqual(await js(attached), nested);
    assert.equal(await js(() => document.querySelectorAll(".tiptap ol > li").length), 2);
    await shot("external-list-reopened");
    console.log("External image drop passed: photo row, paragraph, existing columns, ordered and nested lists, undo/redo and reload");
    return;
  }
  if (process.env.NOMI_LIST_IMAGES === "1") {
    await js(() => {
      document.querySelector(".tiptap").editor.commands.setContent(
        "1. Alpha\n2. Beta\n\n- Gamma\n- Delta\n  - Nested", { contentType: "markdown" },
      );
    });
    await until(() => !!document.querySelector(".tiptap ul ul li p"));
    const move = async (selector, name, { inside = true, cancel = false } = {}) => {
      const { start, end } = await js(({ selector, inside }) => {
        const img = document.querySelector(".writing-image-line img");
        const p = document.querySelector(selector);
        const r = img.getBoundingClientRect(), dest = p.getBoundingClientRect();
        // A parent item's bottom edge includes the gap before its nested list.
        const child = p.parentElement.querySelector(":scope > :is(ul, ol)");
        const bottom = child?.getBoundingClientRect().top ?? dest.bottom;
        return {
          start: { x: r.left + 100, y: r.top + 60 },
          end: { x: inside ? dest.right - 60 : dest.left - 12, y: bottom - 2 },
        };
      }, { selector, inside });
      await mouse("mouseMoved", start);
      await mouse("mousePressed", start, true);
      await mouse("mouseMoved", { ...start, y: start.y - 10 }, true);
      await mouse("mouseMoved", end, true);
      const mark = await js((selector) => {
        const line = document.querySelector(".writing-drop-line");
        const rect = line.getBoundingClientRect();
        const block = line.parentElement.getBoundingClientRect();
        const text = document.querySelector(selector).getBoundingClientRect();
        const prefix = line.firstElementChild;
        const segment = prefix?.getBoundingClientRect();
        const style = prefix && getComputedStyle(prefix);
        return {
          dark: document.documentElement.dataset.theme === "dark",
          color: getComputedStyle(line).backgroundColor,
          dot: getComputedStyle(line, "::before").content,
          height: rect.height,
          indent: rect.left - block.left,
          textIndent: text.left - block.left,
          highlight: !!document.querySelector(".writing-drop-item"),
          prefix: segment && {
            clip: style.backgroundClip,
            left: segment.left - block.left,
            top: segment.top - rect.top,
            height: segment.height,
            gap: rect.left - segment.right + parseFloat(style.borderRightWidth),
            opacity: style.opacity,
            color: style.backgroundColor,
          },
        };
      }, selector);
      await shot("list-image-" + name);
      assert.equal(mark.color, mark.dark ? "rgb(236, 236, 236)" : "rgb(32, 32, 32)");
      assert.equal(mark.dot, "none");
      assert.equal(mark.height, 2);
      assert.equal(mark.highlight, inside);
      assert.equal(mark.indent, inside ? mark.textIndent : 0);
      if (inside) {
        assert.deepEqual(mark.prefix, {
          left: 0,
          top: 0,
          height: 2,
          gap: 2,
          clip: "content-box",
          opacity: "0.4",
          color: mark.color,
        });
      } else assert.equal(mark.prefix, undefined);
      if (cancel) wc.sendInputEvent({type:"keyDown", keyCode:"Escape"});
      await mouse("mouseReleased", end);
      await until(() => !document.querySelector(".writing-drop-line,.writing-drop-item"));
    };
    await js(() => { document.documentElement.dataset.theme = "dark"; });
    await move(".tiptap ul ul li p", "nested", { cancel: true });
    await js(() => { document.documentElement.dataset.theme = "light"; });
    await move(".tiptap ol li p", "outside", { inside: false, cancel: true });
    await move(".tiptap ol li p", "ordered");
    await until(() => !!document.querySelector(".tiptap ol li:first-child .writing-image-line img")?.naturalWidth);
    const history = shiftKey => js(shiftKey => document.querySelector(".writing-title").dispatchEvent(
      new KeyboardEvent("keydown", { bubbles:true, cancelable:true, key:"z", metaKey:true, shiftKey })
    ), shiftKey);
    await history(false);
    await until(() => !document.querySelector(".writing-list-image"));
    await history(true);
    await until(() => !!document.querySelector("ol li .writing-list-image img"));
    await until(saved);
    await new Promise((resolve) => { wc.once("did-finish-load", resolve); win.reload(); });
    await until(loaded);
    await until(() => !!document.querySelector(".tiptap ol li:first-child .writing-image-line img"));
    await shot("list-image-reopened");
    assert.equal(await js(() => document.querySelectorAll(".tiptap ol > li").length), 2);
    await js(() => {
      const editor = document.querySelector(".tiptap").editor;
      const { state, view } = editor;
      const paragraph = state.schema.nodes.paragraph.create(null, state.schema.text("Before"));
      view.dispatch(state.tr.insert(1, state.schema.nodes.listItem.create(null, paragraph)));
    });
    await until(() => !!document.querySelector(".tiptap ol li:nth-child(2) .writing-list-image img")?.naturalWidth);
    await until(saved);
    await new Promise((resolve) => { wc.once("did-finish-load", resolve); win.reload(); });
    await until(loaded);
    await until(() => !!document.querySelector(".tiptap ol li:nth-child(2) .writing-list-image img")?.naturalWidth);
    await move(".tiptap ul li p", "inside");
    await until(() => !!document.querySelector(".tiptap ul li:first-child .writing-image-line img")?.naturalWidth);
    await move(".tiptap ul li:last-child p", "detach", { inside: false });
    await until(() => !document.querySelector(".writing-list-image"));
    await until(loaded);
    console.log("List image drop passed", output);
    return;
  }
  const initialSize = win.getContentSize();
  for (const side of ["left", "right"]) {
    if (side === "right") win.setContentSize(390, 680);
    await wait(150);
    const [image] = await js(images);
    await mouse("mouseMoved", { x: image.x + 15, y: image.y + 15 });
    const point = await js(() => {
      const grip = document.querySelector(
        ".writing-block-image .writing-block-gutter button[draggable] svg:last-child",
      );
      const rect = grip.getBoundingClientRect();
      return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
    });
    await mouse("mouseMoved", point);
    await until(() => !!document.querySelector(".writing-block-menu"));
    await wait(80);
    assert.equal(
      await js(() => {
        const menu = document.querySelector(".writing-block-menu");
        const box = menu.getBoundingClientRect();
        const handle = document
          .querySelector(
            ".writing-block-image .writing-block-gutter button[aria-expanded=true]",
          )
          .getBoundingClientRect();
        if (
          box.left < 0 ||
          box.right > innerWidth ||
          box.top < 0 ||
          box.bottom > innerHeight
        )
          return "clipped";
        if (box.right <= handle.left) return "left";
        if (box.left >= handle.right) return "right";
        return "overlap";
      }),
      side,
    );
    await shot("images-block-menu-" + side);
    await mouse("mouseMoved", { x: 5, y: 5 });
    await until(() => !document.querySelector(".writing-block-menu"));
  }
  win.setContentSize(...initialSize);
  // Restore the sidebar before sampling the positions used after drag and undo.
  const sidebarOpen = () =>
    getComputedStyle(document.querySelector(".desktop-shell"))
      .getPropertyValue("--library-reveal") === "1";
  await until(sidebarOpen);
  const [a, b] = await js(images);
  assert.equal(a.y, b.y);
  assert.ok(b.x - a.x - a.width >= 11 && a.width > 200);
  const grip = await js(() => {
    const el = document.querySelector(
      ".image-resize-handle[data-side=divider]",
    );
    const r = el.getBoundingClientRect();
    return {
      x: r.x + r.width / 2,
      y: r.y + r.height / 2,
      opacity: getComputedStyle(el).opacity,
    };
  });
  const handles = () =>
    [...document.querySelectorAll(".image-resize-handle")].map(
      (el) => el.dataset.side,
    );
  assert.deepEqual(await js(handles), ["divider"]);
  assert.ok(Math.abs(grip.x - (a.x + a.width + b.x) / 2) < 1);
  assert.equal(grip.opacity, "0");
  await mouse("mouseMoved", { x: b.x + 35, y: grip.y });
  await until(
    () =>
      getComputedStyle(document.querySelector(".image-resize-handle"))
        .opacity === "1",
  );
  await shot("images-columns");
  const point = { x: grip.x, y: grip.y };
  await mouse("mouseMoved", point);
  await until(
    () =>
      getComputedStyle(document.querySelector(".image-resize-handle"))
        .opacity === "1",
  );
  assert.equal(
    await js(() => document.querySelectorAll(".asset-caption").length),
    0,
  );
  await shot("images-hover");
  await mouse("mousePressed", point, true);
  const to = { ...point, x: point.x - 66 };
  await mouse("mouseMoved", to, true);
  const [left, right] = await js(images);
  assert.ok(left.width < a.width - 55 && right.width > b.width + 55);
  assert.ok(Math.abs(left.width / left.height - 2) < 0.01);
  await mouse("mouseReleased", to);
  await until(saved);
  assert.deepEqual(await js(images), [left, right]);
  assert.ok(Math.abs(left.width + right.width - a.width - b.width) < 1);
  const lower = await js(() => {
    const el = document.querySelector(".image-resize-handle");
    const r = el.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.bottom - 4, height: r.height };
  });
  assert.ok(Math.abs(lower.height - right.height) < 1);
  await shot("images-resized");
  // Grab the part of the divider below the shorter image, then cancel.
  const lowPoint = { x: lower.x, y: lower.y };
  await mouse("mouseMoved", lowPoint);
  await mouse("mousePressed", lowPoint, true);
  const cancelAt = { ...lowPoint, x: lower.x + 38 };
  await mouse("mouseMoved", cancelAt, true);
  assert.ok((await js(images))[0].width > left.width + 25);
  await wc.debugger.sendCommand("Input.dispatchKeyEvent", {
    type: "keyDown",
    key: "Escape",
    code: "Escape",
  });
  await mouse("mouseReleased", cancelAt);
  assert.deepEqual(await js(images), [left, right]);
  assert.ok(
    await js(
      () =>
        !document.querySelector(
          ".writing-image-drag-preview,.asset-image-lightbox,.writing-image-toolbar",
        ),
    ),
  );
  // Hold the verification step on a cold renderer. Both slots should already
  // have the final dimensions, including the user's asymmetric resize.
  await wc.debugger.sendCommand("Page.enable");
  const { identifier } = await wc.debugger.sendCommand(
    "Page.addScriptToEvaluateOnNewDocument",
    {
      source: `{
      new MutationObserver(() => {
        const tile = document.querySelector(".asset-image-skeleton");
        if (tile && window.firstTileOpacity === undefined)
          window.firstTileOpacity = getComputedStyle(tile).opacity;
      }).observe(document, { childList: true, subtree: true });
      const digest = crypto.subtle.digest.bind(crypto.subtle);
      crypto.subtle.digest = async (...args) => {
        await new Promise(resolve => setTimeout(resolve, 600));
        return digest(...args);
      };
    }`,
    },
  );
  await new Promise((resolve) => {
    wc.once("did-finish-load", resolve);
    win.reload();
  });
  await wc.debugger.sendCommand("Page.removeScriptToEvaluateOnNewDocument", {
    identifier,
  });
  await until(
    () => document.querySelectorAll(".asset-image-skeleton").length === 2,
  );
  const slots = await js(() =>
    [...document.querySelectorAll(".asset-image-skeleton")].map((el) => {
      const { x, y, width, height } = el.getBoundingClientRect();
      return { x, y, width, height, text: el.textContent };
    }),
  );
  assert.deepEqual(
    slots,
    [left, right].map((r) => ({ ...r, text: "" })),
  );
  assert.equal(await js(() => window.firstTileOpacity), "0");
  await until(() => {
    const tile = document.querySelector(".asset-image-skeleton");
    return !!tile && getComputedStyle(tile).opacity === "1";
  });
  await shot("images-skeleton");
  await until(loaded);
  await until(saved);
  assert.deepEqual(await js(images), [left, right]);
  const menu = async () => {
    await js(() => {
      const img = document.querySelector(".asset-image-open img");
      const r = img.getBoundingClientRect();
      img.dispatchEvent(
        new MouseEvent("contextmenu", {
          bubbles: true,
          cancelable: true,
          button: 2,
          clientX: r.x + 60,
          clientY: r.y + 40,
        }),
      );
    });
    await until(
      () =>
        document.querySelector(".asset-image-menu [role=menuitem]") !== null,
    );
  };
  const addCaption = async () => {
    await menu();
    await js(() =>
      [...document.querySelectorAll(".asset-image-menu [role=menuitem]")]
        .find((el) => el.textContent === "添加图片说明")
        .click(),
    );
    await until(() => document.activeElement?.matches(".asset-caption"));
  };
  await addCaption();
  await js(() => document.activeElement.blur());
  await until(() => !document.querySelector(".asset-caption"));
  await menu();
  await shot("images-menu");
  // Capture the real ClipboardItem without changing the user's pasteboard.
  const captureClipboard = () => {
    Object.defineProperty(navigator.clipboard, "write", {
      configurable: true,
      value: async ([item]) => {
        const blob = await item.getType("image/png");
        const bitmap = await createImageBitmap(blob);
        window.testImage = [blob.type, bitmap.width, bitmap.height];
        window.testBlob = blob;
        bitmap.close();
      },
    });
  };
  await js(captureClipboard);
  await js(() =>
    document.querySelector(".asset-image-menu [role=menuitem]").click(),
  );
  await until(() => !!window.testImage);
  assert.deepEqual(await js(() => window.testImage), ["image/png", 600, 300]);
  await menu();
  const waitForDownload = () =>
    new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(Error("Missing download")), 5000);
      wc.session.once("will-download", (_e, item) => {
        const name = item.getFilename();
        const url = item.getURL();
        item.once("done", (_e, state) => {
          clearTimeout(timeout);
          resolve({ state, name, url });
        });
      });
    });
  const download = waitForDownload();
  await js(() =>
    document.querySelector(".asset-image-menu a[download]").click(),
  );
  assert.equal((await download).state, "completed");
  assert.deepEqual(
    readFileSync(join(output, "article.zip")),
    Buffer.from(original),
  );
  // A layout-only edit must not request another asset or flash a loading tile,
  // even if the local disk would answer in less than a frame.
  const urls = () =>
    [...document.querySelectorAll(".writing-image-line img")]
      .map((img) => img.src)
      .sort();
  const beforeLayout = await js(urls);
  await js(() => {
    const reads = IDBObjectStore.prototype.get;
    const counts = (window.layoutCounts = { reads: 0, loading: 0 });
    IDBObjectStore.prototype.get = function (key) {
      if (this.name === "assets" && this.transaction.mode === "readonly")
        counts.reads++;
      return reads.call(this, key);
    };
    const observer = new MutationObserver((records) => {
      for (const record of records)
        for (const el of record.addedNodes) {
          if (
            el instanceof Element &&
            (el.matches(".canvas-asset-loading, .asset-image-skeleton") ||
              el.querySelector(".canvas-asset-loading, .asset-image-skeleton"))
          )
            counts.loading++;
        }
    });
    observer.observe(document.body, {
      subtree: true,
      childList: true,
    });
    window.stopLayoutProbe = () => {
      observer.disconnect();
      IDBObjectStore.prototype.get = reads;
      return counts;
    };
  });
  await menu();
  await js(() =>
    document
      .querySelector(".asset-image-menu [role=menuitem]:last-child")
      .click(),
  );
  await until(
    () => document.querySelectorAll(".writing-image-line").length === 2,
  );
  await until(loaded);
  const [single, below] = await js(images);
  assert.equal(below.y - single.y - single.height, 12);
  assert.deepEqual(await js(handles), ["left", "right", "left", "right"]);
  await shot("images-stacked");
  assert.equal(single.width, 600);
  const start = { x: single.x + 8, y: single.y + single.height / 2 };
  const end = { ...start, x: start.x + 50 };
  for (const cancel of [true, false]) {
    await mouse("mouseMoved", start);
    await mouse("mousePressed", start, true);
    await mouse("mouseMoved", end, true);
    const [small] = await js(images);
    assert.ok(Math.abs(small.width - 500) < 6);
    assert.ok(Math.abs(small.x + small.width / 2 - single.x - 300) < 1);
    if (cancel)
      await js(() => {
        window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
      });
    await mouse("mouseReleased", end);
    await until(saved);
    assert.deepEqual((await js(images))[0], cancel ? single : small);
  }
  const drag = async (side, cancel = false, grip = false) => {
    const [target, source] = await js(images);
    const start = {
      x: source.x + source.width / 2,
      y: source.y + source.height / 2,
    };
    await mouse("mouseMoved", start);
    if (grip)
      Object.assign(
        start,
        await js(() => {
          const r = document
            .querySelectorAll(".writing-image-line button[draggable]")[1]
            .getBoundingClientRect();
          return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
        }),
      );
    await mouse("mouseMoved", start);
    await mouse("mousePressed", start, true);
    await mouse("mouseMoved", { ...start, y: start.y - 12 }, true);
    const dest = {
      x: side === "left" ? target.x + 10 : target.x + target.width - 10,
      y: target.y + 55,
    };
    await mouse("mouseMoved", dest, true);
    const feedback = await js(() => {
      const ghost = document.querySelector(".writing-image-drag-preview");
      const line = document.querySelector(".writing-drop-line");
      return {
        opacity: ghost && Number(getComputedStyle(ghost).opacity),
        side: line?.dataset.side,
        x: ghost?.getBoundingClientRect().x,
      };
    });
    assert.ok(
      feedback.opacity > 0 && feedback.opacity < 1,
      JSON.stringify(feedback),
    );
    assert.equal(feedback.side, side);
    if (!grip) assert.ok(Math.abs(feedback.x + source.width / 2 - dest.x) < 2);
    if (cancel)
      await wc.debugger.sendCommand("Input.dispatchKeyEvent", {
        type: "keyDown",
        key: "Escape",
        code: "Escape",
      });
    else await shot("images-drag-" + side);
    await mouse("mouseReleased", dest);
    await until(
      () =>
        !document.querySelector(
          ".writing-image-drag-preview,.writing-drop-line,.asset-image-lightbox",
        ),
    );
    await until(loaded);
    await until(saved);
  };
  await drag("left", true);
  assert.equal(
    await js(() => document.querySelectorAll(".writing-image-line").length),
    2,
  );
  await drag("right");
  assert.deepEqual(await js(images), [a, b]);
  await drag("left", false, true);
  assert.deepEqual(
    await js(() =>
      [...document.querySelectorAll(".writing-image-line img")].map(
        (el) => el.alt,
      ),
    ),
    ["second.jpg", "first.jpg"],
  );
  const originalNote = await js(
    () => document.querySelector(".writing-article").dataset.searchNote,
  );
  await js(() => document.querySelector('[aria-label="新建文稿"]').click());
  await until(() => !document.querySelector(".writing-image-line"));
  await until(saved);
  await wait(150);
  await js(
    (id) =>
      document
        .querySelector(
          '[data-note-row="' + CSS.escape(id) + '"] .notes-list-select',
        )
        .click(),
    originalNote,
  );
  await until(loaded);
  const counts = await js(() => window.stopLayoutProbe());
  console.log("Layout and navigation asset reads / loading tiles", counts);
  assert.deepEqual(counts, { reads: 0, loading: 0 });
  assert.deepEqual(await js(urls), beforeLayout);
  await addCaption();
  await until(saved);
  for (const text of ["t", "tu", "t", ""]) {
    await wc.debugger.sendCommand("Input.imeSetComposition", {
      text,
      selectionStart: text.length,
      selectionEnd: text.length,
    });
    assert.equal(await js(() => document.activeElement.value), text);
    assert(await js(saved), "Unconfirmed caption entered the save queue");
  }
  wc.insertText("Test caption");
  await until(
    () => document.querySelector(".asset-caption")?.value === "Test caption",
  );
  await js(() => document.activeElement.blur());
  await until(saved);
  await js(() => {
    const transfer = new DataTransfer();
    transfer.items.add(
      new File([window.testBlob], "pasted.png", { type: "image/png" }),
    );
    const editor = [
      ...document.querySelectorAll(".notes-writing-area .tiptap"),
    ].at(-1);
    editor.focus();
    editor.dispatchEvent(
      new ClipboardEvent("paste", {
        clipboardData: transfer,
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  await until(
    () =>
      document.querySelectorAll(".writing-image-line img").length === 3 &&
      document.querySelector('img[alt="pasted.png"]')?.naturalWidth === 600,
  );
  await until(saved);
  await new Promise((resolve) => {
    wc.once("did-finish-load", resolve);
    win.reload();
  });
  await until(
    () => document.querySelectorAll(".writing-image-line img").length === 3,
  );
  assert.equal(
    await js(() => document.querySelector(".asset-caption")?.value),
    "Test caption",
  );
  // A blank editor between image rows should occupy just the gutter.
  // Clicking it must still allow a paragraph to be written between them.
  await until(() => !document.querySelector(".asset-image-skeleton"));
  const gap = await js(() => {
    const [first, next] = document.querySelectorAll(".writing-image-line");
    const a = first.getBoundingClientRect(),
      b = next.getBoundingClientRect();
    const caption = first
      .querySelector(".asset-caption")
      .getBoundingClientRect();
    const image = first.querySelector("img").getBoundingClientRect();
    return {
      x: a.x + 80,
      y: a.bottom + 6,
      height: b.top - a.bottom,
      caption: caption.top - image.bottom,
      captionHeight: caption.height,
    };
  });
  assert.equal(gap.height, 12);
  assert.equal(gap.caption, 4);
  assert.equal(gap.captionHeight, 20);
  const click = { x: gap.x, y: gap.y };
  await mouse("mouseMoved", click);
  await mouse("mousePressed", click, true);
  await mouse("mouseReleased", click);
  await until(() =>
    document.activeElement.matches(
      ".writing-image-line + [data-writing-draft] .tiptap",
    ),
  );
  wc.insertText("A paragraph between two images.");
  await until(
    () =>
      document.querySelector(
        ".writing-image-line + .writing-block-markdown .tiptap",
      )?.textContent === "A paragraph between two images.",
  );
  await js(() => document.activeElement.blur());
  await until(saved);
  const spacing = await js(() => {
    const [first, next] = document.querySelectorAll(".writing-image-line");
    const p = first.nextElementSibling
      .querySelector("p")
      .getBoundingClientRect();
    return [
      p.top - first.getBoundingClientRect().bottom,
      next.getBoundingClientRect().top - p.bottom,
    ];
  });
  assert.deepEqual(spacing, [6, 6]);
  await shot("images-paragraph");
  const clickAt = async (point) => {
    await mouse("mouseMoved", point);
    await mouse("mousePressed", point, true);
    await mouse("mouseReleased", point);
  };
  const pointFor = async (selector) =>
    js((selector) => {
      const el = document.querySelector(selector);
      el.scrollIntoView({ block: "center", behavior: "instant" });
      const r = el.getBoundingClientRect();
      return {
        x: Math.round(r.x + r.width / 2),
        y: Math.round(r.y + r.height / 2),
      };
    }, selector);
  const openImage = async (selector = ".asset-image-open") => {
    const point = await pointFor(selector);
    if (
      await js(
        (sel) =>
          document.querySelector(sel).getAttribute("aria-pressed") !== "true",
        selector,
      )
    ) {
      await clickAt(point);
      await until(() => !!document.querySelector(".writing-image-toolbar"));
      assert.equal(
        await js(() => !!document.querySelector(".asset-image-lightbox")),
        false,
      );
    }
    await clickAt(point);
    await until(() => !!document.querySelector(".image-rotate"));
  };
  async function checkCompressionIcon(selector, size) {
    assert.deepEqual(
      await js((selector) => {
        const control = document.querySelector(selector);
        const icon = control.querySelector("svg.lucide-compress-image");
        return [
          icon?.getBoundingClientRect().width,
          icon?.getAttribute("aria-hidden"),
          (control.getAttribute("aria-label") || control.textContent).includes(
            "压缩图片",
          ),
        ];
      }, selector),
      [size, "true", true],
    );
  }
  const firstPoint = await pointFor(".asset-image-open");
  await clickAt(firstPoint);
  await until(() => !!document.querySelector(".writing-image-toolbar"));
  assert.equal(
    await js(() => !!document.querySelector(".asset-image-lightbox")),
    false,
  );
  await shot("images-toolbar");
  // A crop changes only the displayed frame. Check real pointer capture,
  // a cold read, editing from the original again, cancellation and reset.
  const frame = (selector = ".asset-image-open") => {
    const button = document.querySelector(selector);
    const img = button.querySelector("img");
    const { width, height } = button.getBoundingClientRect();
    return { width, height, src: img.src, natural: img.naturalWidth };
  };
  const cropClick = async (selector) => clickAt(await pointFor(selector));
  const cropDrag = async (handle, dx, dy) => {
    const start = await pointFor('[data-crop-handle="' + handle + '"]');
    const end = { x: start.x + dx, y: start.y + dy };
    await mouse("mousePressed", start, true);
    await mouse("mouseMoved", end, true);
    await mouse("mouseReleased", end);
  };
  const toolbarActions = () =>
    [...document.querySelectorAll(".writing-image-toolbar button")].map(
      (button) => button.getAttribute("aria-label"),
    );
  const originalActions = await js(toolbarActions);
  const full = await js(frame);
  await cropClick(".image-open-crop");
  await until(
    () => document.querySelectorAll("[data-crop-handle]").length === 9,
  );
  await cropDrag(
    "se",
    -Math.round(full.width / 4),
    -Math.round(full.height / 3),
  );
  await cropDrag("move", 20, 18);
  const cropBox = () => {
    const box = document
      .querySelector(".image-crop-box")
      .getBoundingClientRect();
    const bounds = document
      .querySelector(".image-crop-editor")
      .getBoundingClientRect();
    return [box.x - bounds.x, box.y - bounds.y, box.width, box.height];
  };
  const selection = await js(cropBox);
  assert.ok(
    Math.abs(selection[0] - 20) < 1 && Math.abs(selection[1] - 18) < 1,
    JSON.stringify(selection),
  );
  assert.deepEqual(await js(toolbarActions), originalActions);
  assert.ok(
    await js(() => {
      const crop = document.querySelector(
        '.image-open-crop[aria-pressed="true"]',
      );
      const align = document.querySelector(
        '.writing-image-toolbar [data-align][aria-pressed="true"]',
      );
      return (
        crop &&
        align &&
        getComputedStyle(crop).color !== getComputedStyle(align).color
      );
    }),
  );
  await shot("images-cropping");
  const cropArea = await js(() => {
    const bar = document
      .querySelector(".writing-image-toolbar")
      .getBoundingClientRect();
    const image = document
      .querySelector(".image-crop-editor")
      .getBoundingClientRect();
    return {
      x: Math.floor(bar.left - 12),
      y: Math.floor(bar.top - 12),
      width: Math.ceil(bar.width + 24),
      height: Math.ceil(image.bottom - bar.top + 24),
    };
  });
  writeFileSync(
    join(output, "images-crop-toolbar.png"),
    (await wc.capturePage(cropArea)).toPNG(),
  );
  await cropClick(".image-open-crop");
  await until(
    () => !!document.querySelector('.image-open-crop[aria-pressed="false"]'),
  );
  await until(saved);
  const clipped = await js(frame);
  assert.equal(clipped.src, full.src);
  assert.ok(
    Math.abs(clipped.width / clipped.height - selection[2] / selection[3]) <
      0.01,
    JSON.stringify({ clipped, selection }),
  );
  await shot("images-cropped");
  await js(captureClipboard);
  await cropClick(".image-copy");
  await until(() => !!window.testImage);
  assert.deepEqual(await js(() => window.testImage), [
    "image/png",
    Math.round((600 * selection[2]) / full.width),
    Math.round((300 * selection[3]) / full.height),
  ]);
  await new Promise((resolve) => {
    wc.once("did-finish-load", resolve);
    win.reload();
  });
  await until(
    () =>
      document.querySelectorAll(".writing-image-line img").length === 3 &&
      !document.querySelector(".asset-image-skeleton"),
  );
  const reopenedCrop = await js(frame);
  assert.equal(reopenedCrop.width, clipped.width);
  assert.equal(reopenedCrop.height, clipped.height);
  assert.equal(reopenedCrop.natural, 600);
  await cropClick(".asset-image-open");
  await cropClick(".image-open-crop");
  assert.deepEqual(await js(cropBox), selection);
  await cropDrag("w", -15, 0);
  assert.ok((await js(cropBox))[2] > selection[2] + 14);
  await wc.debugger.sendCommand("Input.dispatchKeyEvent", {
    type: "keyDown",
    key: "Escape",
    code: "Escape",
  });
  await until(() => !document.querySelector(".image-crop-editor"));
  assert.deepEqual(await js(frame), reopenedCrop);
  await cropClick(".image-crop-reset");
  await until(saved);
  assert.deepEqual(await js(frame), { ...full, src: reopenedCrop.src });
  console.log(
    "Image crop passed: drag, move, copy, reload, expand, Escape and restore",
  );

  const soloImage = '.asset-image-open:has(img[alt="pasted.png"])';
  await cropClick(soloImage);
  await cropClick(".image-open-crop");
  await cropDrag("nw", 100, 60);
  const commitKey = async (key, code, modifiers = 0) => {
    for (const type of ["keyDown", "keyUp"])
      await wc.debugger.sendCommand("Input.dispatchKeyEvent", {
        type,
        key,
        code,
        modifiers,
      });
    await wait(90);
  };
  await commitKey("Enter", "Enter");
  await until(saved);
  const croppedSingle = await js(frame, soloImage);
  assert.equal(croppedSingle.width, 500);
  assert.equal(croppedSingle.height, 240);
  await cropClick(soloImage);
  await until(() => !!document.querySelector(".image-preview-crop img"));
  const previewCrop = () => {
    const frame = document.querySelector(".image-preview-crop");
    const img = frame.querySelector("img");
    const box = frame.getBoundingClientRect();
    const pixels = img.getBoundingClientRect();
    const scale = pixels.width / img.naturalWidth;
    return {
      src: img.src,
      width: Math.round(box.width),
      height: Math.round(box.height),
      clip: getComputedStyle(frame).overflow,
      bounds: [box.left - pixels.left, box.top - pixels.top, box.width, box.height]
        .map((v) => Math.round(v / scale)),
    };
  };
  const fittedCrop = await js(previewCrop);
  assert.equal(fittedCrop.src, croppedSingle.src);
  assert.deepEqual(fittedCrop.bounds, [100, 60, 500, 240]);
  assert.equal(fittedCrop.clip, "hidden");
  await cropClick(".image-actual");
  const actualCrop = await js(previewCrop);
  assert.deepEqual([actualCrop.width, actualCrop.height], [500, 240]);
  await cropClick(".image-zoom-in");
  assert.deepEqual((await js(previewCrop)).bounds, fittedCrop.bounds);
  await shot("images-cropped-preview");
  await commitKey("Escape", "Escape");
  await until(() => !document.querySelector(".asset-image-lightbox"));
  await commitKey("z", "KeyZ", 4);
  assert.equal((await js(frame, soloImage)).width, 600);
  await commitKey("z", "KeyZ", 12);
  assert.deepEqual(await js(frame, soloImage), croppedSingle);
  await cropClick(".image-open-crop");
  await cropDrag("nw", -75, -40);
  await js(() => document.querySelector(".asset-caption").focus());
  await until(() => !document.querySelector(".image-crop-editor"));
  assert.equal((await js(frame, soloImage)).width, 575);
  await cropClick(soloImage);
  await cropClick(".image-open-crop");
  await cropDrag("w", 30, 0);
  await js(() => document.activeElement.blur());
  await until(() => !document.querySelector(".image-crop-editor"));
  assert.equal((await js(frame, soloImage)).width, 545);
  await cropClick(soloImage);
  await cropClick(".image-open-crop");
  await cropDrag("e", -25, 0);
  await cropClick('.writing-image-toolbar [data-align="center"]');
  assert.equal((await js(frame, soloImage)).width, 520);
  await cropClick(".image-open-crop");
  await cropDrag("w", -20, 0);
  await js(() => window.dispatchEvent(new Event("blur")));
  await until(() => !document.querySelector(".image-crop-editor"));
  assert.equal((await js(frame, soloImage)).width, 540);
  await cropClick(soloImage);
  await cropClick(".image-crop-reset");
  assert.equal((await js(frame, soloImage)).height, 300);
  await cropClick(".asset-image-open");
  await until(saved);

  for (const align of ["right", "left", "center"]) {
    await clickAt(
      await pointFor('.writing-image-toolbar [data-align="' + align + '"]'),
    );
    assert.equal(
      await js(
        () =>
          document.querySelector(".writing-image-line").dataset.align ??
          "center",
      ),
      align,
    );
  }
  await clickAt(await pointFor(".image-add-caption"));
  await until(() => document.activeElement.matches(".asset-caption"));
  await js(() => document.activeElement.blur());
  const doublePoint = await pointFor(".asset-image-open");
  for (const clickCount of [1, 2]) {
    for (const type of ["mousePressed", "mouseReleased"]) {
      await wc.debugger.sendCommand("Input.dispatchMouseEvent", {
        type,
        ...doublePoint,
        button: "left",
        buttons: type === "mousePressed" ? 1 : 0,
        clickCount,
      });
    }
  }
  await until(() => !!document.querySelector(".image-rotate"));
  await wait(280);
  await checkCompressionIcon(".image-compress", 17);
  await shot("images-lightbox");
  const wheel = async (point, deltaY, pinch = false) => {
    await wc.debugger.sendCommand("Input.dispatchMouseEvent", {
      type: "mouseWheel",
      ...point,
      deltaX: 0,
      deltaY,
      modifiers: pinch ? 2 : 0,
    });
    await wait(130);
  };
  const [center, ...margins] = await js(() => [
    { x: Math.floor(innerWidth / 2), y: Math.floor(innerHeight / 2) },
    { x: 8, y: 180 },
    { x: innerWidth - 8, y: 180 },
    { x: 160, y: 8 },
    { x: 160, y: innerHeight - 8 },
  ]);
  await clickAt(center);
  assert.equal(
    await js(() => !!document.querySelector(".image-viewport[data-zoom]")),
    false,
  );
  await wheel(center, -100);
  await until(() => !!document.querySelector(".image-viewport[data-zoom]"));
  for (const margin of margins) {
    await clickAt(margin);
    await until(() => !document.querySelector(".asset-image-lightbox"));
    await openImage();
    await until(() => !!document.querySelector(".image-rotate"));
  }
  await js(() => document.querySelector(".image-rotate").click());
  await until(
    () => document.querySelector(".image-stage img")?.naturalWidth === 300,
  );
  await until(saved);
  await js(() => document.querySelector(".image-compress").click());
  await until(
    () =>
      !!document.querySelector(".image-options [data-mime='image/webp']") &&
      !document.querySelector(".image-spin"),
  );
  await wait(150);
  await shot("images-compress");
  const originalUrl = await js(
    () => document.querySelector(".asset-image-open img").src,
  );
  const stageUrl = () => document.querySelector(".image-stage img").src;
  const originalSelected = () =>
    document
      .querySelector(".image-options button:first-child.image-original")
      ?.getAttribute("aria-pressed") === "true" &&
    document.querySelector(".image-apply")?.disabled &&
    !document.querySelector(".image-compare");
  assert.ok(await js(() => !document.querySelector(".image-smart, [data-recommended]")));
  assert.equal(await js(originalSelected), true);
  const optionPoint = await js(() => {
    const rect = document
      .querySelector(".image-options [data-mime='image/webp']")
      .getBoundingClientRect();
    return {
      x: Math.round(rect.x + rect.width / 2),
      y: Math.round(rect.y + rect.height / 2),
    };
  });
  await mouse("mouseMoved", optionPoint);
  await js(() =>
    document.querySelector(".image-options [data-mime='image/webp']").focus(),
  );
  assert.equal(await js(stageUrl), originalUrl);
  assert.equal(await js(originalSelected), true);
  await clickAt(optionPoint);
  await mouse("mouseMoved", center);
  await js(() => document.querySelector(".image-original").focus());
  assert.notEqual(await js(stageUrl), originalUrl);
  assert.equal(
    await js(() => document.querySelector(".asset-image-open img").src),
    originalUrl,
  );
  await shot("images-selected");
  assert.ok(
    await js(() => {
      const apply = document.querySelector(".image-apply");
      return (
        !apply.textContent &&
        apply.getAttribute("aria-label") &&
        !apply.disabled &&
        !document.querySelector(".image-choices [role=status]").textContent
      );
    }),
  );
  const compare = () => {
    const slider = document.querySelector(".image-compare");
    const line = slider.getBoundingClientRect();
    const frame = slider.parentElement.getBoundingClientRect();
    const [after, before] = document.querySelectorAll(".image-stage img");
    const x = line.x + line.width / 2;
    const y = frame.y + frame.height / 2;
    return {
      split: Number(slider.getAttribute("aria-valuenow")),
      left: frame.left,
      width: frame.width,
      x,
      y,
      aligned:
        JSON.stringify(after.getBoundingClientRect()) ===
        JSON.stringify(before.getBoundingClientRect()),
      original: before.src,
      sides:
        document.elementFromPoint(x - 22, y) === before &&
        document.elementFromPoint(x + 22, y) === after,
      target: document.elementFromPoint(x, y) === slider,
    };
  };
  const moveDivider = async (fraction) => {
    const start = await js(compare);
    assert.ok(start.target, JSON.stringify(start));
    const from = { x: Math.round(start.x), y: Math.round(start.y) };
    const to = {
      x: Math.round(start.left + start.width * fraction),
      y: from.y,
    };
    await mouse("mousePressed", from, true);
    await mouse("mouseMoved", to, true);
    await mouse("mouseReleased", to);
    const end = await js(compare);
    assert.ok(Math.abs(end.split - fraction * 100) < 0.6, JSON.stringify(end));
    assert.ok(end.aligned);
    return end;
  };
  const initialSplit = await js(compare);
  assert.ok(initialSplit.split > 0 && initialSplit.split < 15);
  assert.equal(initialSplit.original, originalUrl);
  const halfway = await moveDivider(0.5);
  assert.ok(halfway.sides);
  await shot("images-compare");
  await moveDivider(1);
  await moveDivider(0);
  await moveDivider(0.4);
  await clickAt({ x: 120, y: 180 });
  await until(() => !document.querySelector(".asset-image-lightbox"));
  await openImage();
  await until(() => !!document.querySelector(".image-compress"));
  await js(() => document.querySelector(".image-compress").click());
  await until(
    () =>
      !!document.querySelector(".image-options [data-mime='image/webp']") &&
      !document.querySelector(".image-spin"),
  );
  console.log(
    "Image choices",
    await js(() => document.querySelector(".image-choices").innerText),
  );
  assert.ok(await js(originalSelected));
  assert.equal(await js(stageUrl), originalUrl);
  assert.equal(await js(originalSelected), true);
  await clickAt(optionPoint);
  const selectedUrl = await js(stageUrl);
  assert.notEqual(selectedUrl, originalUrl);
  await js(() => document.querySelector(".image-zoom-in").click());
  await js(() => document.querySelector(".image-original").click());
  assert.equal(await js(stageUrl), originalUrl);
  assert.equal(await js(originalSelected), true);
  await clickAt(optionPoint);
  assert.equal(await js(stageUrl), selectedUrl);
  assert.equal(
    await js(() => !!document.querySelector(".image-viewport[data-zoom]")),
    true,
  );
  assert.equal(
    await js(() => document.querySelector(".asset-image-open img").src),
    originalUrl,
  );
  await js(() => document.querySelector(".image-apply").click());
  await until(() =>
    document
      .querySelector(".image-compress")
      ?.getAttribute("aria-description")
      ?.includes("WebP"),
  );
  await until(saved);
  await js(() => document.querySelector(".image-close").click());
  await new Promise((resolve) => {
    wc.once("did-finish-load", resolve);
    win.reload();
  });
  await until(
    () => document.querySelector(".asset-image-open img")?.naturalWidth === 300,
  );
  assert.equal(
    await js(
      () => document.querySelector(".asset-image-open img").naturalHeight,
    ),
    600,
  );
  assert.equal(
    await js(() => document.querySelector(".asset-caption").value),
    "Test caption",
  );
  await openImage();
  await until(() =>
    document
      .querySelector(".image-compress")
      ?.getAttribute("aria-description")
      ?.includes("JPEG"),
  );
  await mouse("mouseMoved", await pointFor(".image-compress"));
  await until(() =>
    document.querySelector(".nomi-tooltip")?.textContent.includes("WebP"),
  );
  await wait(170);
  await shot("images-history");
  console.log(
    "After reload",
    await js(() =>
      document
        .querySelector(".image-compress")
        .getAttribute("aria-description"),
    ),
  );
  await js(() => document.querySelector(".image-close").click());
  await js(async () => {
    const c = document.createElement("canvas");
    c.width = 1200;
    c.height = 680;
    const g = c.getContext("2d");
    g.fillStyle = "#13393a";
    g.beginPath();
    g.roundRect(30, 30, 1140, 620, 50);
    g.fill();
    g.fillStyle = "white";
    g.font = "600 54px system-ui";
    g.fillText("Nomi   /   2026", 100, 150);
    g.font = "28px system-ui";
    g.fillText("An image with a transparent edge", 100, 212);
    for (let i = 0; i < 24; i++) {
      const h = 80 + Math.sin(i / 3) * 48 + i * 8;
      g.fillStyle = i % 5 === 0 ? "#ffd99b" : "#74d7c1";
      g.beginPath();
      g.roundRect(100 + 42 * i, 560 - h, 29, h, 13);
      g.fill();
    }
    const blob = await new Promise((resolve) => c.toBlob(resolve));
    const t = new DataTransfer();
    t.items.add(new File([blob], "alpha.png", { type: blob.type }));
    const input = document.querySelector("input[type=file]:not([accept])");
    input.files = t.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await until(
    () => document.querySelector('img[alt="alpha.png"]')?.naturalWidth === 1200,
  );
  await openImage('.asset-image-open:has(img[alt="alpha.png"])');
  await until(() => !!document.querySelector(".image-compress"));
  await js(() => document.querySelector(".image-compress").click());
  await until(
    () =>
      !!document.querySelector(".image-options") &&
      !document.querySelector(".image-spin"),
  );
  await wait(420);
  await shot("images-alpha");
  console.log(
    "Alpha",
    await js(() => document.querySelector(".image-choices").innerText),
  );
  assert.equal(
    await js(
      () => !!document.querySelector(".image-options [data-mime='image/jpeg']"),
    ),
    false,
  );
  assert.equal(
    await js(
      () => !!document.querySelector('.image-options [data-mime="image/png"][data-quality=lossless]'),
    ),
    true,
  );
  await js(() =>
    document.querySelector(".image-options [data-quality=high]").click(),
  );
  await until(
    () =>
      document.querySelector(".image-stage img")?.src !==
      document.querySelector(".asset-image-open img[alt='alpha.png']")?.src,
  );
  assert.equal(
    await js(async () => {
      const option = document.querySelector(".image-stage img");
      if (!option) return "missing";
      const canvas = document.createElement("canvas");
      canvas.width = 1200;
      canvas.height = 680;
      const ctx = canvas.getContext("2d");
      const pixels = async (image) => {
        await image.decode();
        ctx.clearRect(0, 0, 1200, 680);
        ctx.drawImage(image, 0, 0);
        return ctx.getImageData(0, 0, 1200, 680).data;
      };
      const a = await pixels(
        document.querySelector(".asset-image-open img[alt='alpha.png']"),
      );
      const b = await pixels(option);
      return a.every((v, i) => i % 4 !== 3 || v === b[i]);
    }),
    true,
  );
  await js(() => document.querySelector(".image-compress").click());
  await until(() => !document.querySelector(".image-choices"));
  assert.equal(
    await js(stageUrl),
    await js(
      () =>
        document.querySelector(".asset-image-open img[alt='alpha.png']").src,
    ),
  );
  await js(() => document.querySelector(".image-close").click());
  assert.equal(
    await js(() => document.querySelector('img[alt="alpha.png"]').naturalWidth),
    1200,
  );
  // An opaque, detailed source leaves room for both quality levels to shrink.
  await js(async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 1200;
    canvas.height = 680;
    const ctx = canvas.getContext("2d");
    const gradient = ctx.createLinearGradient(0, 0, 1200, 680);
    gradient.addColorStop(0, "#e6e4fc");
    gradient.addColorStop(1, "#fdd49a");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 1200, 680);
    ctx.drawImage(document.querySelector('img[alt="alpha.png"]'), 0, 0);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve));
    const files = new DataTransfer();
    files.items.add(new File([blob], "opaque.png", { type: blob.type }));
    const picker = document.querySelector("input[type=file]:not([accept])");
    picker.files = files.files;
    picker.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await until(
    () =>
      document.querySelector('img[alt="opaque.png"]')?.naturalWidth === 1200,
  );
  const opaque = '.asset-image-open:has(img[alt="opaque.png"])';
  await clickAt(await pointFor(opaque));
  await until(() => !!document.querySelector(".image-open-compress"));
  await checkCompressionIcon(".image-open-compress", 17);
  await shot("images-compress-toolbar");
  await clickAt(await pointFor(".image-open-compress"));
  await until(
    () =>
      !!document.querySelector(".image-options") &&
      !document.querySelector(".image-spin"),
  );
  console.log(
    "Opaque",
    await js(() => document.querySelector(".image-choices").innerText),
  );
  for (const mime of ["image/jpeg", "image/webp"]) {
    const tiers = await js(
      (mime) =>
        [...document.querySelectorAll(".image-options [data-mime]")]
          .filter((el) => el.dataset.mime === mime)
          .map((el) => el.dataset.quality),
      mime,
    );
    assert.deepEqual(tiers, ["high", "balanced"]);
  }
  await js(() =>
    document
      .querySelector(
        '.image-options [data-mime="image/jpeg"][data-quality="balanced"]',
      )
      .click(),
  );
  await until(
    () => document.querySelector(".image-stage img")?.naturalWidth === 1200,
  );
  await wait(300);
  await shot("images-quality-tiers");
  assert.ok(await js(() =>
    !!document.querySelector('.image-options [data-mime="image/png"][data-quality=lossless]') &&
    !document.querySelector(".image-smart")
  ));
  const geometry = () => {
    const img = document.querySelector(".image-stage img");
    const stage = img.parentElement.getBoundingClientRect();
    const { x, y, width, height } = img.getBoundingClientRect();
    return {
      x,
      y,
      width,
      height,
      center: {
        x: Math.round(stage.x + stage.width / 2),
        y: Math.round(stage.y + stage.height / 2),
      },
      right: stage.right,
      bottom: stage.bottom,
      cursor: getComputedStyle(img).cursor,
    };
  };
  const fitted = await js(geometry);
  const from = fitted.center;
  await wheel(from, -Math.log(2) * 100, true);
  const magnified = await js(geometry);
  assert.ok(Math.abs(magnified.width - fitted.width * 2) < 1);
  assert.equal(magnified.cursor, "grab");
  const dest = { x: from.x + 42, y: from.y - 36 };
  await mouse("mousePressed", from, true);
  await mouse("mouseMoved", dest, true);
  assert.equal((await js(geometry)).cursor, "grabbing");
  await mouse("mouseReleased", dest);
  const panned = await js(geometry);
  assert.equal(panned.cursor, "grab");
  assert.ok(Math.abs(panned.x - magnified.x - 42) < 1);
  assert.ok(Math.abs(panned.y - magnified.y + 36) < 1);
  const zoomSplit = await moveDivider(0.35);
  assert.ok(zoomSplit.sides);
  assert.deepEqual(await js(geometry), panned);
  for (const selector of [
    ".image-original",
    '.image-options [data-mime="image/webp"]',
  ]) {
    await js((selector) => document.querySelector(selector).click(), selector);
    await js(() => document.querySelector(".image-stage img").decode());
    assert.deepEqual(await js(geometry), panned);
  }
  assert.equal((await js(compare)).split, zoomSplit.split);
  assert.ok((await js(compare)).aligned);
  await mouse("mousePressed", dest, true);
  const outside = { x: 6, y: 6 };
  await mouse("mouseMoved", outside, true);
  await mouse("mouseReleased", outside);
  const edge = await js(geometry);
  assert.ok(Math.abs(edge.x + edge.width - edge.right) < 1);
  assert.ok(Math.abs(edge.y + edge.height - edge.bottom) < 1);
  await clickAt(from);
  assert.deepEqual(await js(geometry), edge);
  await js(() => document.querySelector(".image-actual").click());
  assert.equal(
    await js(() => document.querySelector(".image-fit").textContent),
    "100%",
  );
  await js(() => document.querySelector(".image-fit").click());
  assert.deepEqual(await js(geometry), fitted);
  await wheel(from, 100);
  assert.ok((await js(geometry)).width < fitted.width);
  await js(() => document.querySelector(".image-fit").click());
  const [winWidth, winHeight] = win.getContentSize();
  win.setContentSize(390, 680);
  await js(() => (document.documentElement.dataset.theme = "dark"));
  await wait(350);
  await shot("images-preview-narrow");
  assert.ok(
    await js(
      () =>
        document.querySelector(".image-apply svg").getBoundingClientRect()
          .width > 0,
    ),
  );
  await moveDivider(0.6);
  assert.equal(
    await js(() =>
      [...document.querySelectorAll(".image-options button")].every(
        (el) => el.scrollWidth <= el.clientWidth + 1,
      ),
    ),
    true,
  );
  assert.equal(
    await js(() =>
      [...document.querySelectorAll(".image-tools button")].every((b) => {
        const r = b.getBoundingClientRect();
        return r.x >= 0 && r.right <= innerWidth && r.bottom <= innerHeight;
      }),
    ),
    true,
  );
  win.setContentSize(winWidth, winHeight);
  await js(() => (document.documentElement.dataset.theme = "light"));
  await wait(200);
  await js(() => document.querySelector(".image-close").click());
  await until(() => !document.querySelector(".asset-image-lightbox"));
  if (
    await js(
      (sel) =>
        document.querySelector(sel).getAttribute("aria-pressed") !== "true",
      opaque,
    )
  )
    await clickAt(await pointFor(opaque));
  await until(() => !!document.querySelector(".writing-image-toolbar"));
  wc.sendInputEvent({ type: "keyDown", keyCode: "Enter" });
  wc.sendInputEvent({ type: "keyUp", keyCode: "Enter" });
  await until(() =>
    document.activeElement.matches(
      ".writing-image-line:has(img[alt='opaque.png']) + .writing-block-markdown .tiptap",
    ),
  );
  assert.equal(
    await js(
      () =>
        !!document.querySelector(
          ".asset-image-lightbox,.writing-image-toolbar",
        ),
    ),
    false,
  );
  await until(saved);
  async function openBatch(attempts) {
    await clickAt(await pointFor(".notes-page-menu"));
    await until(() => !!document.querySelector(".note-compress-images"));
    await checkCompressionIcon(".note-compress-images", 16);
    await clickAt(await pointFor(".note-compress-images"));
    await until(() => !!document.querySelector(".note-compression"));
    await until(
      () => !document.querySelector('.compression-options[aria-busy="true"]'),
      attempts,
    );
    assert.equal(
      await js(() => !!document.querySelector(".note-compression progress")),
      false,
    );
  }
  // Record the first commit even when a small fixture finishes during a click.
  await js(() => {
    const seen = (window.batchStates = {});
    const observer = new MutationObserver(() => {
      const panel = document.querySelector(".note-compression");
      if (!panel) return;
      const options = panel.querySelector(".compression-options");
      if (!seen.open) {
        seen.open = options?.querySelectorAll("thead [data-preset]").length;
        seen.skeleton = !!options?.querySelector(".skeleton");
        seen.progress = !!panel.querySelector("progress");
        options?.querySelector("thead [data-preset]")?.click();
      }
      if (options?.getAttribute("aria-busy") === "true") {
        if (options.querySelector("tbody b")) seen.partial = true;
        if (panel.querySelector(".button-primary:enabled"))
          seen.premature = true;
      } else observer.disconnect();
    });
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
    });
  });
  await openBatch();
  const ready = () =>
    !!document.querySelector(".note-compression .button-primary:enabled");
  assert.deepEqual(await js(() => window.batchStates), {
    open: 6,
    skeleton: true,
    progress: false,
    partial: true,
  });
  await until(ready);
  assert.deepEqual(
    await js(() =>
      [
        ...document.querySelectorAll(
          ".compression-options thead [data-preset]",
        ),
      ].map((l) => [
        l.closest("th").querySelector("strong").textContent,
        l.textContent,
      ]),
    ),
    [
      ["JPG", "高画质"],
      ["JPG", "均衡"],
      ["WebP", "高画质"],
      ["WebP", "均衡"],
      ["PNG", "智能压缩"],
      ["PNG", "无损"],
    ],
  );
  const header = (i) => '.compression-options thead [data-preset="' + i + '"]';
  const cell = (name, i) =>
    '.compression-options tr:has([title="' +
    name +
    '"]) [data-preset="' +
    i +
    '"]';
  const choices = () =>
    [
      ...document.querySelectorAll(
        ".compression-options tbody tr:not(.batch-history)",
      ),
    ]
      .map((tr) => [
        tr.querySelector(".batch-thumbnail").title,
        tr.querySelector('[aria-pressed="true"]')?.dataset.preset ?? "original",
      ])
      .sort();
  assert.ok(
    await js(
      () =>
        !!document.querySelector(
          '.compression-options thead [data-preset="0"][aria-pressed="true"]',
        ),
    ),
  );
  await until(() =>
    [...document.querySelectorAll(".batch-thumbnail img")].every(
      (img) => img.naturalWidth > 0 && img.naturalWidth <= 120,
    ),
  );
  assert.deepEqual(await js(choices), [
    ["alpha.png", "original"],
    ["first.jpg", "original"],
    ["opaque.png", "0"],
    ["pasted.png", "0"],
  ]);
  await clickAt(await pointFor(header(3)));
  assert.deepEqual(await js(choices), [
    ["alpha.png", "3"],
    ["first.jpg", "3"],
    ["opaque.png", "3"],
    ["pasted.png", "3"],
  ]);
  await clickAt(await pointFor(header(3)));
  assert.equal(await js(ready), false);
  await clickAt(await pointFor(header(3)));
  await clickAt(await pointFor(cell("opaque.png", 1)));
  assert.deepEqual(await js(choices), [
    ["alpha.png", "3"],
    ["first.jpg", "3"],
    ["opaque.png", "1"],
    ["pasted.png", "3"],
  ]);
  const batchLanguage = (language) => {
    localStorage.setItem("nomi.app-language", language);
    window.dispatchEvent(
      new StorageEvent("storage", { key: "nomi.app-language" }),
    );
  };
  await js(batchLanguage, "en");
  await wait(150);
  await shot("images-batch-en");
  await js(batchLanguage, "zh-Hans");
  await wait(150);
  await shot("images-batch");
  await clickAt(await pointFor('.batch-thumbnail[title="opaque.png"]'));
  await until(
    () => document.querySelector(".batch-lightbox img")?.naturalWidth === 1200,
  );
  assert.equal((await js(compare)).split, 50);
  await shot("images-batch-preview");
  await moveDivider(0.32);
  for (const [keyCode, name] of [
    ["Right", "first.jpg"],
    ["Left", "opaque.png"],
    ["Up", "alpha.png"],
    ["Down", "opaque.png"],
  ]) {
    wc.sendInputEvent({ type: "keyDown", keyCode });
    wc.sendInputEvent({ type: "keyUp", keyCode });
    await until(
      () =>
        document.querySelector(".batch-lightbox img")?.naturalWidth > 0 &&
        document
          .querySelector(".image-compare")
          .getAttribute("aria-valuenow") === "50",
    );
    await wait(125);
    assert.equal(
      await js(() => document.querySelector(".batch-lightbox img").alt),
      name,
    );
    assert.equal((await js(compare)).split, 50);
  }
  const choiceWidths = () =>
    [...document.querySelectorAll(".batch-choice")].map(
      (button) => button.getBoundingClientRect().width,
    );
  const widths = await js(choiceWidths);
  await clickAt(await pointFor('.batch-choice[data-preset="2"]'));
  assert.deepEqual(await js(choiceWidths), widths);
  assert.ok(
    await js(
      () =>
        !document.querySelector(".batch-choice svg") &&
        !!document.querySelector(
          '.batch-choice[data-preset="2"][aria-pressed=true]',
        ),
    ),
  );
  await shot("images-batch-changed");
  wc.sendInputEvent({ type: "keyDown", keyCode: "Escape" });
  wc.sendInputEvent({ type: "keyUp", keyCode: "Escape" });
  await until(() => !document.querySelector(".batch-lightbox"));
  assert.deepEqual(await js(choices), [
    ["alpha.png", "3"],
    ["first.jpg", "3"],
    ["opaque.png", "2"],
    ["pasted.png", "3"],
  ]);
  await clickAt(
    await pointFor(
      '.compression-options tr:has([title="alpha.png"]) .batch-original',
    ),
  );
  assert.deepEqual(await js(choices), [
    ["alpha.png", "original"],
    ["first.jpg", "3"],
    ["opaque.png", "2"],
    ["pasted.png", "3"],
  ]);
  await clickAt(await pointFor(".note-compression [data-close]"));
  await until(() => !document.querySelector(".note-compression"));
  const unchanged = () =>
    !!document.querySelector('img[alt="alpha.png"]') &&
    !!document.querySelector('img[alt="opaque.png"]');
  assert.ok(await js(unchanged));
  // Fail one image twice, then hold its manual retry to check the save barrier.
  await js(() => {
    const post = Worker.prototype.postMessage;
    let failed, count = 0, attempts = 0;
    Worker.prototype.postMessage = function (message, ...args) {
      if (message?.batch) {
        if (++count === 2) failed = message.blob;
        if (message.blob === failed && ++attempts <= 2) {
          this.dispatchEvent(new MessageEvent("message", { data: "failed" }));
          return;
        }
        if (count === 6) {
          window.resumeRetry = () => post.call(this, message, ...args);
          return;
        }
      }
      return post.call(this, message, ...args);
    };
    window.endBatchProbe = () => {
      Worker.prototype.postMessage = post;
      delete window.resumeRetry;
      delete window.endBatchProbe;
      return count;
    };
  });
  await openBatch();
  const failedName = await js(() => document.querySelector(".batch-failure th")?.textContent);
  assert.ok(failedName);
  await clickAt(await pointFor(header(3)));
  await until(ready);
  await shot("images-batch-retry");
  await clickAt(await pointFor(".batch-retry"));
  await until(() => !!document.querySelector('.batch-retry[aria-busy="true"]:disabled'));
  assert.equal(await js(ready), false);
  await js(() => window.resumeRetry());
  await until(ready);
  assert.equal(await js(() => window.endBatchProbe()), 6);
  for (const [name, choice] of await js(choices))
    assert.equal(choice, name === failedName ? "original" : "3");
  await clickAt(await pointFor(".batch-reset"));
  assert.equal(await js(ready), false);
  assert.ok(await js(() => !document.querySelector(".batch-smart")));
  assert.ok((await js(choices)).every(([, value]) => value === "original"));
  await shot("images-batch-manual");
  await clickAt(await pointFor(header(3)));
  await until(ready);
  await clickAt(await pointFor(".batch-reset"));
  assert.equal(await js(ready), false);
  await clickAt(await pointFor(header(1)));
  await clickAt(await pointFor(cell("first.jpg", 3)));
  await until(ready);
  const applyBatch = async () => {
    await clickAt(await pointFor(".note-compression .button-primary"));
    await until(() => !document.querySelector(".note-compression"));
    await until(saved);
  };
  await applyBatch();
  await until(
    () =>
      !!document.querySelector('img[alt="opaque.jpg"]') &&
      !!document.querySelector('img[alt="first.webp"]') &&
      !!document.querySelector('img[alt="alpha.png"]'),
  );
  await openBatch();
  assert.ok(
    await js(
      () =>
        document.querySelector(".compression-options thead [data-preset]")
          .disabled,
    ),
  );
  const historyNames = () =>
    [...document.querySelectorAll(".batch-history")].map((row) => row.title);
  const mixedHistory = await js(historyNames);
  assert.ok(
    mixedHistory.includes("opaque.jpg") && mixedHistory.includes("first.webp"),
  );
  assert.deepEqual(await js(choices), [["alpha.png", "original"]]);
  await clickAt(await pointFor(header(3)));
  await until(ready);
  assert.deepEqual(await js(choices), [["alpha.png", "3"]]);
  assert.ok(
    await js(
      () =>
        !document.querySelector(
          ".batch-history :is(button, input, [tabindex])",
        ) &&
        document.querySelector(".batch-count").textContent.trim() === "1 / 1",
    ),
  );
  await shot("images-batch-mixed-history");
  win.setContentSize(390, 730);
  await js(() => (document.documentElement.dataset.theme = "dark"));
  await wait(200);
  await shot("images-batch-narrow");
  await js(batchLanguage, "en");
  await wait(150);
  await shot("images-batch-narrow-en");
  assert.ok(
    await js(() => {
      const dialog = document.querySelector(".note-compression");
      const options = dialog.querySelector(".compression-options");
      return (
        options.scrollWidth > options.clientWidth &&
        getComputedStyle(options).overflowX === "auto" &&
        dialog.scrollWidth <= dialog.clientWidth &&
        dialog.getBoundingClientRect().right <= innerWidth
      );
    }),
  );
  await js(batchLanguage, "zh-Hans");
  await applyBatch();
  win.setContentSize(winWidth, winHeight);
  await new Promise((resolve) => {
    wc.once("did-finish-load", resolve);
    win.reload();
  });
  await until(
    () =>
      document.querySelector('img[alt="alpha.webp"]')?.naturalWidth === 1200 &&
      document.querySelector('img[alt="opaque.jpg"]')?.naturalHeight === 680,
  );
  assert.equal(await js(unchanged), false);
  await openBatch();
  assert.deepEqual(
    (await js(historyNames)).sort(),
    [...mixedHistory, "alpha.webp"].sort(),
  );
  assert.ok(
    await js(() => {
      const dialog = document.querySelector(".note-compression");
      return (
        !dialog.querySelector(
          "thead, footer, table :is(button, input, [tabindex])",
        ) &&
        /PNG .+WebP .+/.test(
          dialog.querySelector('.batch-history[title="alpha.webp"]')
            .textContent,
        ) &&
        /PNG .+JPEG .+/.test(
          dialog.querySelector('.batch-history[title="opaque.jpg"]')
            .textContent,
        )
      );
    }),
  );
  const alphaHistory = await js(
    () =>
      document.querySelector('.batch-history[title="alpha.webp"]').textContent,
  );
  await shot("images-batch-history");
  assert.equal(
    await js(ready),
    false,
    "Do not recompress an already compressed note",
  );
  await clickAt(await pointFor(".note-compression [data-close]"));
  await until(() => !document.querySelector(".note-compression"));
  await clickAt(await pointFor('.asset-image-open:has(img[alt="opaque.jpg"])'));
  await until(() => !!document.querySelector(".image-inline-rotate"));
  assert.ok(
    await js(
      () =>
        !!document.querySelector(
          ".writing-image-toolbar .image-add-caption + .image-inline-rotate + .image-open-resize + .image-open-compress + .writing-toolbar-divider + .image-copy + .image-toolbar-download",
        ),
    ),
  );
  await clickAt(await pointFor(".image-inline-rotate"));
  await until(() => {
    const img = document.querySelector('img[alt="opaque.jpg"]');
    return img?.naturalWidth === 680 && img.naturalHeight === 1200;
  });
  await until(saved);
  assert.ok(
    await js(
      () =>
        !document.querySelector(".image-stage") &&
        !!document.querySelector(".writing-image-toolbar"),
    ),
  );
  await js(captureClipboard);
  await clickAt(await pointFor(".image-copy"));
  await until(() => !!window.testImage);
  assert.deepEqual(await js(() => window.testImage), ["image/png", 680, 1200]);
  const url = await js(
    () => document.querySelector('img[alt="opaque.jpg"]').src,
  );
  const toolbarDownload = waitForDownload();
  await clickAt(await pointFor(".image-toolbar-download"));
  assert.deepEqual(await toolbarDownload, {
    state: "completed",
    name: "opaque.jpg",
    url,
  });
  const setEdge = async (value) =>
    js((value) => {
      const input = document.querySelector(".image-resize-options input");
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      ).set.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }, value);
  const resizeReady = () => {
    const after = document.querySelector(".image-stage img");
    return (
      !!document.querySelector(".image-resize-options") &&
      !!document.querySelector(".image-compare") &&
      !!document.querySelector(".image-apply:enabled") &&
      after?.complete &&
      after.naturalWidth > 0
    );
  };
  await clickAt(await pointFor(".image-open-resize"));
  await until(resizeReady);
  const resizeComparison = await js(compare);
  assert.ok(resizeComparison.aligned && resizeComparison.sides);
  assert.equal(resizeComparison.split, 50);
  assert.equal(resizeComparison.original, url);
  assert.notEqual(await js(stageUrl), url);
  await moveDivider(0.35);
  for (const value of ["", "0", "1.2", "1200", "1500", "x"]) {
    await setEdge(value);
    assert.ok(await js(() => document.querySelector(".image-apply").disabled));
  }
  await setEdge("900");
  await setEdge("501");
  assert.equal(
    await js(
      () =>
        document.querySelector(
          ".image-resize-options output span:last-child small",
        )?.textContent,
    ),
    "—",
  );
  assert.ok(await js(() => document.querySelector(".image-apply").disabled));
  await until(resizeReady);
  assert.equal((await js(compare)).split, 35);
  assert.deepEqual(
    await js(() =>
      [...document.querySelectorAll(".image-stage img")].map((img) => [
        img.naturalWidth,
        img.naturalHeight,
      ]),
    ),
    [
      [284, 501],
      [680, 1200],
    ],
  );
  await until(
    () =>
      document.querySelector(".image-resize-options strong")?.textContent ===
      "284 × 501",
  );
  await moveDivider(0.5);
  await shot("images-resize");
  await clickAt(await pointFor(".image-zoom-in"));
  await until(() => !!document.querySelector(".image-viewport[data-zoom]"));
  assert.ok((await moveDivider(0.66)).sides);
  assert.equal(
    await js(() => document.querySelector('img[alt="opaque.jpg"]').src),
    url,
  );
  await clickAt(await pointFor(".image-resize"));
  await until(() => !document.querySelector(".image-resize-options"));
  assert.equal(
    await js(() => document.querySelector(".image-stage img").naturalHeight),
    1200,
  );
  await clickAt(await pointFor(".image-resize"));
  await until(resizeReady);
  await clickAt(await pointFor(".image-apply"));
  await until(
    () =>
      document.querySelector('img[alt="opaque.jpg"]')?.naturalHeight === 501,
  );
  await until(saved);
  await js(() => document.querySelector(".image-close")?.click());
  await openImage('.asset-image-open:has(img[alt="alpha.webp"])');
  // Capture only this test's local blobs. The fixture disables fetch.
  await js(() => {
    const create = URL.createObjectURL.bind(URL);
    window.resizeBlobs = new Map();
    URL.createObjectURL = (blob) => {
      const url = create(blob);
      window.resizeBlobs.set(url, blob);
      return url;
    };
  });
  await clickAt(await pointFor(".image-resize"));
  await setEdge("600");
  await until(resizeReady);
  assert.ok((await js(compare)).aligned);
  const imageDigest = async (selector) => {
    const data = await window.resizeBlobs
      .get(document.querySelector(selector).src)
      .arrayBuffer();
    return [...new Uint8Array(await crypto.subtle.digest("SHA-256", data))];
  };
  const resizedDigest = await js(imageDigest, ".image-stage img");
  const metrics = await js(() => {
    const size = window.resizeBlobs.get(
      document.querySelector(".image-stage img").src,
    ).size;
    const [before, after] = [
      ...document.querySelectorAll(".image-resize-options output small"),
    ].map((el) => el.textContent);
    return { before, after, size };
  });
  assert.ok(alphaHistory.includes("WebP " + metrics.before));
  assert.equal(metrics.after, (metrics.size / 1024).toFixed(1) + " KB");
  await moveDivider(0.5);
  await shot("images-resize-compare");
  await clickAt(await pointFor(".image-apply"));
  await until(
    () => document.querySelector('img[alt="alpha.webp"]')?.naturalWidth === 600,
  );
  assert.deepEqual(
    await js(imageDigest, 'img[alt="alpha.webp"]'),
    resizedDigest,
  );
  await until(saved);
  await new Promise((resolve) => {
    wc.once("did-finish-load", resolve);
    wc.reload();
  });
  await until(
    () =>
      document.querySelector('img[alt="opaque.jpg"]')?.naturalWidth === 284 &&
      document.querySelector('img[alt="alpha.webp"]')?.naturalHeight === 340,
  );
  assert.equal(
    await js(() => {
      const img = document.querySelector('img[alt="alpha.webp"]');
      const ctx = document.createElement("canvas").getContext("2d");
      ctx.drawImage(img, 0, 0);
      return ctx.getImageData(0, 0, 1, 1).data[3];
    }),
    0,
  );
  await openBatch();
  assert.deepEqual(
    (await js(historyNames)).sort(),
    [...mixedHistory, "alpha.webp"].sort(),
  );
  await clickAt(await pointFor(".note-compression [data-close]"));
  await until(() => !document.querySelector(".note-compression"));
  await js(async () => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 450;
    const context = canvas.getContext("2d");
    context.fillStyle = "#387b72";
    context.fillRect(35, 35, 380, 380);
    const data = new DataTransfer();
    const png = await new Promise((resolve) => canvas.toBlob(resolve));
    data.items.add(new File([png], "square.png", { type: "image/png" }));
    const input = document.querySelector("input[type=file]:not([accept])");
    input.files = data.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await until(
    () => document.querySelector('img[alt="square.png"]')?.naturalWidth === 450,
  );
  await openImage('.asset-image-open:has(img[alt="square.png"])');
  await clickAt(await pointFor(".image-resize"));
  await until(
    () =>
      document.activeElement ===
      document.querySelector(".image-resize-options input"),
  );
  await setEdge("225");
  await until(resizeReady);
  win.setContentSize(390, 730);
  await js(batchLanguage, "en");
  await wait(150);
  await shot("images-resize-narrow");
  assert.ok(
    await js(() => {
      const options = document.querySelector(".image-resize-options");
      return (
        options.clientWidth >= options.scrollWidth &&
        options.querySelector("strong").textContent === "225 × 225"
      );
    }),
  );
  wc.sendInputEvent({ type: "keyDown", keyCode: "Enter" });
  wc.sendInputEvent({ type: "keyUp", keyCode: "Enter" });
  await until(
    () =>
      document.querySelector('img[alt="square.png"]')?.naturalHeight === 225,
  );
  await until(saved);
  await js(() => document.querySelector(".image-close")?.click());
  await js(batchLanguage, "zh-Hans");
  win.setContentSize(winWidth, winHeight);
  await js(() => document.querySelector('[aria-label="新建文稿"]').click());
  await until(
    () =>
      !document.querySelector(".writing-image-line") &&
      !!document.querySelector(".tiptap")?.editor,
  );
  await js(insertImages, 3);
  await until(
    () =>
      document.querySelectorAll(".writing-image-line img").length === 3 &&
      !document.querySelector(".asset-image-skeleton"),
  );
  await until(saved);
  assert.deepEqual(await js(handles), ["divider", "divider"]);
  await until(sidebarOpen);
  const triple = await js(images);
  await js(() => document.querySelectorAll(".image-resize-handle")[1].focus());
  await wc.debugger.sendCommand("Input.dispatchKeyEvent", {
    type: "keyDown",
    key: "ArrowRight",
    code: "ArrowRight",
  });
  await wc.debugger.sendCommand("Input.dispatchKeyEvent", {
    type: "keyUp",
    key: "ArrowRight",
    code: "ArrowRight",
  });
  await until(() => {
    const imgs = document.querySelectorAll(".writing-image-line img");
    return imgs[1].width > imgs[2].width;
  });
  await until(saved);
  const adjusted = await js(images);
  assert.deepEqual(adjusted[0], triple[0]);
  assert.ok(
    adjusted[1].width > triple[1].width && adjusted[2].width < triple[2].width,
  );
  assert.ok(
    Math.abs(
      adjusted[2].x + adjusted[2].width - triple[2].x - triple[2].width,
    ) < 1,
  );
  await shot("images-three-columns");
  // Exercise the streaming path above 12 MP in both tools, including reload.
  await js(() => document.querySelector('[aria-label="新建文稿"]').click());
  await until(() => !document.querySelector(".writing-image-line") && !!document.querySelector(".tiptap")?.editor);
  await js(async () => {
    const files = new DataTransfer();
    for (const [name, ink] of [["plot-a.png", "#e04422"], ["plot-b.png", "#1862cf"]]) {
      const canvas = document.createElement("canvas");
      canvas.width = 5040;
      canvas.height = 2520;
      const g = canvas.getContext("2d");
      g.scale(5.25, 5.25);
      g.fillStyle = "white";
      g.fillRect(0, 0, 960, 480);
      g.fillStyle = g.strokeStyle = ink;
      g.font = "24px system-ui";
      g.lineWidth = 3;
      for (let i = 0; i < 10; i++) {
        g.fillText("2026  /  " + i, 16, 38 + i * 44);
        g.beginPath();
        for (let x = 160; x < 940; x += 9)
          g.lineTo(x, 28 + i * 44 + 14 * Math.sin(x * 0.52 + i));
        g.stroke();
      }
      const blob = await new Promise((r) => canvas.toBlob(r));
      files.items.add(new File([blob], name, { type: "image/png" }));
    }
    const input = document.querySelector("input[type=file]:not([accept])");
    input.files = files.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await until(() => document.querySelector('img[alt="plot-b.png"]')?.naturalHeight === 2520);
  await until(saved);
  await openImage('.asset-image-open:has(img[alt="plot-a.png"])');
  await js(() => document.querySelector(".image-compress").click());
  await until(() => !document.querySelector(".image-spin") &&
    !!document.querySelector('.image-options [data-mime="image/png"]'), 600);
  assert.equal(await js(originalSelected), true);
  await js(() => document.querySelector('.image-options [data-mime="image/png"]').click());
  await until(() => !!document.querySelector(".image-apply:enabled"));
  await clickAt(await pointFor(".image-apply"));
  await until(() => !!document.querySelector(".image-saved"));
  await until(saved);
  await js(() => document.querySelector(".image-close").click());
  await until(() => !document.querySelector(".asset-image-lightbox"));
  await openBatch(600);
  assert.deepEqual(await js(historyNames), ["plot-a.png"]);
  assert.equal((await js(choices))[0][1], "original");
  await clickAt(await pointFor('.compression-options tbody td button[data-preset="4"]:enabled, .compression-options tbody td button[data-preset="5"]:enabled'));
  assert.match((await js(choices))[0][1], /^[45]$/);
  await applyBatch();
  await new Promise((resolve) => { wc.once("did-finish-load", resolve); win.reload(); });
  await until(() => document.querySelector('img[alt="plot-b.png"]')?.naturalWidth === 5040);
  await openBatch();
  assert.deepEqual((await js(historyNames)).sort(), ["plot-a.png", "plot-b.png"]);
  await clickAt(await pointFor(".note-compression [data-close]"));
  console.log("12.7 MP PNG passed: manual single and batch selection, apply and reload");
  console.log(
    "Image columns passed: shared dividers, hover, drag, cancel, reload, keyboard and single-image handles",
  );
  console.log(
    "Pixel resize passed: original vs resized divider, zoom, rapid input, longest edge, invalid values, cancellation, JPEG, PNG, alpha WebP, history and reload",
  );
  assert.ok(readFileSync(join(output, "article.zip")).length > 0);
  console.log(
    "Inline image tools passed: grouped actions, rotation, clipboard, download",
  );
  console.log(
    "Batch images passed: per-image estimates, column selection, overrides, centered comparison, arrow navigation, narrow, mixed apply, reload and read-only history",
  );
  console.log(
    "Note images passed: select, align, Enter, wheel, pinch, insert, hover, proportional resize, reopen, PNG clipboard payload and paste, original download, reset, caption opt-in, pointer preview, cancellation, both side drops, click comparison, quality tiers, bounded pan, original and explicit apply",
  );
}
