import { checkNoteImages } from "./check-note-images.mjs";
import { build, uiFixtureAssetLoaders } from "./ui-fixture-assets.mjs";
import { createRequire } from "node:module";
import { mkdir, mkdtemp, writeFile, rm, copyFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
const require = createRequire(import.meta.url),
  root = fileURLToPath(new URL("../", import.meta.url));
const reports = join(root, ".artifacts/notes");
await mkdir(reports, { recursive: true });
const output = await mkdtemp(join(reports, "run-"));
await build({
  absWorkingDir: root,
  entryPoints: ["packages/host/src/renderer-permissions.ts"],
  outfile: join(output, "permissions.cjs"),
  bundle: true,
  platform: "node",
  format: "cjs",
});
await build({
  absWorkingDir: root,
  entryPoints: ["scripts/fixtures/canvas.tsx"],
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
  '<!doctype html><html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="renderer.css"><body><div id="root"></div><script>localStorage.setItem("nomi.app-language","zh-Hans")</script><script src="renderer.js"></script></body></html>',
);
async function checks(phase) {
  const checkpoint = (step) => console.log("notes-check:", step);
  checkpoint(phase);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const assert = (v, m) => {
    if (!v) throw Error(m);
  };
  const assertManuscriptRule = (divider) => {
    assert(divider, "Missing manuscript divider");
    const style = getComputedStyle(divider);
    assert(
      divider.getBoundingClientRect().height === 28 &&
        style.backgroundPosition === "50% 50%" &&
        style.backgroundSize === "100% 1px" &&
        style.borderTopWidth === "0px" &&
        style.backgroundImage.includes("rgba(128, 128, 128, 0.28)"),
      "Manuscript divider must match the centered Duo hairline",
    );
  };
  const assertActionBar = (bar) => {
    const frame = getComputedStyle(bar);
    assert(frame.paddingTop === "5px" && frame.borderRadius === "22px" && frame.columnGap === "2px",
      "Inconsistent floating frame: " + bar.className);
    const icons = [...bar.querySelectorAll(":scope > :is(button, a):has(> svg:only-child)")];
    assert(icons.length > 0, "Missing actions: " + bar.className);
    for (const icon of icons) {
      const style = getComputedStyle(icon);
      assert(style.width === "32px" && style.height === "32px" && parseFloat(style.borderRadius) >= 16,
        "Inconsistent icon target: " + icon.outerHTML.slice(0, 180));
    }
    const divider = getComputedStyle(bar.querySelector(".action-divider"));
    assert(divider.width === "1px" && divider.height === "18px", "Invalid action divider");
  };
  const until = async (test) => {
    for (let i = 0; i < 300; i++) {
      if (await test()) return;
      await wait(20);
    }
    throw Error(
      "Timed out: " +
        test +
        "\n" +
        document.body.innerText.slice(-1800) +
        "\nFocus/hover: " +
        JSON.stringify({
          focus: document.activeElement?.outerHTML.slice(0, 400),
          hover: [...document.querySelectorAll(":hover")].map(
            (el) => el.tagName + "." + el.className,
          ),
          gutter: document
            .querySelector(".writing-block-gutter")
            ?.outerHTML.slice(0, 500),
        }),
    );
  };
  const centerY = (element) => {
    const rect = element.getBoundingClientRect();
    return rect.top + rect.height / 2;
  };
  const find = (t) =>
    [...document.querySelectorAll("button")].find(
      (b) => b.textContent.trim() === t,
    );
  const setPropertiesVisible = async (visible, row) => {
    const trigger = document.querySelector(
      row ? '[data-note-row="' + row + '"] .notes-row-menu' : ".workspace-actions-slot .notes-page-menu",
    );
    if (!row) {
      const rect = trigger.getBoundingClientRect();
      assert(rect.width > 0 && rect.right <= innerWidth && rect.left > innerWidth / 2, "Missing top-right note menu");
    }
    trigger.dispatchEvent(new PointerEvent("pointerdown", {
      bubbles: true, button: 0, pointerType: "mouse",
    }));
    const item = () => document.querySelector('.notes-context-menu [role="menuitemcheckbox"]');
    await until(item);
    assert(
      item().textContent === (row ? "显示文稿属性" : "文稿属性") &&
        item().getAttribute("aria-label") === "显示文稿属性" &&
        item().getAttribute("aria-checked") === String(!visible),
      "Incorrect note visibility state",
    );
    const shortcuts = document.querySelectorAll('.note-menu-shortcuts [role="menuitem"]');
    if (row) {
      assert(!shortcuts.length, "Sidebar commands must keep their labels");
    } else {
      assert(shortcuts.length >= 2 && shortcuts[0].textContent === "新建子文稿", "Missing page shortcuts");
      shortcuts[0].focus();
      shortcuts[0].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
      assert(document.activeElement === shortcuts[1] && shortcuts[1].textContent === "移动到…", "Shortcut keyboard navigation failed");
      item().focus();
    }
    item().click();
    await until(() => item()?.getAttribute("aria-checked") === String(visible));
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await until(() => !item());
  };
  const chooseKind = async (kind) => {
    const trigger = () => document.querySelector(".property-kind");
    await until(trigger);
    trigger().click();
    const option = () => document.querySelector('.property-kind-menu [role=option][data-value="' + kind + '"]');
    await until(option);
    assert(document.querySelectorAll(".property-kind-menu [role=option]").length === 9, "Incomplete property types");
    const label = option().textContent;
    option().click();
    await until(() => !document.querySelector(".property-kind-menu") && trigger()?.textContent === label);
  };
  const addOptions = async (...items) => {
    const search = () => document.querySelector(".property-form .option-search input");
    await until(search);
    for(const name of items) {
      input(search(), name);
      await until(()=>document.querySelector(".property-form .option-create"));
      document.querySelector(".property-form .option-create").click();
      await until(()=>!search().value);
    }
  };
  const chooseProperty = async (trigger, value, multiple = false) => {
    if (trigger) trigger.click();
    const option = () => Array.from(document.querySelectorAll(".property-choices button[aria-pressed]"))
      .find(item => item.textContent.trim() === value);
    await until(option);
    assert(
      [...document.querySelectorAll(".property-choices button[aria-pressed]")].every(
        (item) => item.querySelector(".property-chip"),
      ),
      "Each choice should display a chip",
    );
    option().click();
    if (!multiple) await until(() => !document.querySelector(".property-choices"));
  };
  const input = (el, value) => {
    Object.getOwnPropertyDescriptor(
      el instanceof HTMLTextAreaElement
        ? HTMLTextAreaElement.prototype
        : HTMLInputElement.prototype,
      "value",
    ).set.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  };
  const repo = window.canvasFixture.repository("local-device");
  const saved = () => repo.load();
  const title = () => document.querySelector("input.writing-title[aria-label]");
  const checkTaskMark = (input) => {
    const box = input.getBoundingClientRect();
    assert(
      input.checked && box.width === 14 && box.height === 14,
      "Checked tasks must keep their 14px box",
    );
    if (matchMedia("(forced-colors: active)").matches) return;
    const mark = getComputedStyle(input, "::before");
    assert(
      mark.maskImage.includes("image/svg+xml") &&
        mark.backgroundColor !== getComputedStyle(input).backgroundColor,
      "Checked tasks must show a contrasting vector checkmark",
    );
  };
  const checkTasks = () => {
    const tasks = [
      ...document.querySelectorAll('.tiptap li[data-type="taskItem"]'),
    ];
    assert(tasks.length > 0, "Task item styling marker is missing");
    for (const task of tasks) {
      const box = task
        .querySelector('input[type="checkbox"]')
        .getBoundingClientRect();
      const paragraph = task.querySelector(":scope > div > p");
      const text = paragraph.getBoundingClientRect();
      const lineHeight = parseFloat(getComputedStyle(paragraph).lineHeight);
      assert(
        text.left >= box.right &&
          Math.abs(box.top + box.height / 2 - text.top - lineHeight / 2) < 2,
        "Task checkbox and first text line are not aligned",
      );
    }
  };
  const openBlockMenu = async (
    editor = document.querySelector(".tiptap"),
    index = 0,
  ) => {
    const node = editor.children[index],
      rect = node.getBoundingClientRect();
    // A new document can put its first row at the previous pointer position.
    // Move within the row, as a stationary pointer keeps editing tools quiet.
    for (const dx of [12, 10]) {
      node.dispatchEvent(
        new PointerEvent("pointermove", {
          bubbles: true,
          pointerType: "mouse",
          clientX: rect.left + dx,
          clientY: rect.top + 4,
        }),
      );
    }
    const frame = editor.closest(".writing-rich-frame");
    await until(() => frame.querySelector('[aria-haspopup="menu"]'));
    const trigger = frame.querySelector('[aria-haspopup="menu"]');
    trigger.dispatchEvent(
      new PointerEvent("pointerover", { bubbles: true, pointerType: "mouse" }),
    );
    await until(() => document.querySelector('[role="menu"]'));
  };
  const menuItem = (text) =>
    [...document.querySelectorAll('[role="menuitem"]')].find(
      (e) => e.textContent.trim() === text,
    );
  const insertFromMenu = async (
    text,
    editor = document.querySelector(".tiptap"),
    index = editor.children.length - 1,
  ) => {
    await openBlockMenu(editor, index);
    const submenu = menuItem("在下方插入");
    if (submenu) {
      submenu.focus();
      submenu.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "ArrowRight",
          bubbles: true,
          cancelable: true,
        }),
      );
      await until(
        () => document.querySelectorAll('[role="menu"]').length === 2,
      );
    }
    const item = menuItem(text);
    assert(item, "Missing insert action: " + text);
    item.click();
    await wait(35);
  };

  if (phase === "link-start" || phase === "math-focus" || phase === "collection" || phase === "properties" || phase === "initial" || phase === "restored" || phase === "svg-attachments" || phase === "table-attachments" || phase === "protected-tasks" || phase === "trash-prepare")
    location.hash = "/notes";
  if (phase !== "trash-purge") await until(() => title());
  if (phase === "link-start") {
    document.querySelector('[aria-label="新建文稿"]').click();
    await until(() => title()?.value === "未命名文稿");
    input(title(), "文稿链接");
    await wait(50);
    const editor = document.querySelector(".tiptap");
    editor.focus();
    const data = new DataTransfer();
    data.setData("text/html", '<p>项目资料</p><p>更多细节请看 <a href="https://example.org/notes"><strong>设计笔记</strong></a>，欢迎补充。</p>');
    editor.dispatchEvent(new ClipboardEvent("paste", {
      bubbles: true, cancelable: true, clipboardData: data,
    }));
    await until(() => editor.querySelector("a"));
    const link = editor.querySelector("a");
    assert(getComputedStyle(link).color !== getComputedStyle(editor).color, "Missing link color");
    assert(getComputedStyle(link).textDecorationLine === "none", "Idle link has an underline");
    const r = link.getBoundingClientRect();
    return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) };
  }
  if (phase === "link-hover") {
    await until(() => document.querySelector(".link-preview button[aria-label='编辑链接']"));
    assert(getComputedStyle(document.querySelector(".tiptap a")).textDecorationLine === "underline", "Hover underline missing");
    const tools = document.querySelector(".link-preview");
    assert(tools.querySelector("a").href === "https://example.org/notes", "Incorrect address");
    const r = tools.querySelector("button[aria-label='编辑链接']").getBoundingClientRect();
    return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) };
  }
  if (phase === "link-edit") {
    assert(getComputedStyle(document.querySelector(".tiptap a")).textDecorationLine === "none", "Underline persisted after pointer left");
    await until(() => document.querySelector("[aria-label='链接文字']"));
    const box = document.querySelector(".writing-link-tools").getBoundingClientRect();
    assert(box.x >= 0 && box.right <= innerWidth && box.y >= 0 && box.bottom <= innerHeight, "Link editor clipped");
    assert(document.activeElement.getAttribute("aria-label") === "链接地址", "URL input lost focus");
    assert(document.querySelector("[aria-label='链接文字']").value === "设计笔记", "Partial label");
    return true;
  }
  if (phase === "link-save") {
    const field = document.querySelector("[aria-label='链接地址']");
    input(field, "javascript:alert(1)");
    await wait(40);
    assert(document.querySelector("[aria-label='保存链接']").disabled && !document.querySelector(".writing-link-tools a"), "Unsafe URL accepted");
    input(field, "https://example.org/new");
    input(document.querySelector("[aria-label='链接文字']"), "新版笔记");
    await wait(40);
    document.querySelector("[aria-label='保存链接']").click();
    await until(() => document.querySelector(".tiptap a")?.textContent === "新版笔记");
    const editor = document.querySelector(".tiptap");
    assert(editor.querySelector("strong").textContent === "新版笔记" && editor.querySelector("a").href === "https://example.org/new", "Rename lost marks or href");
    editor.focus();
    const key = () => editor.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "k", metaKey: true, shiftKey: true, cancelable: true }));
    key();
    await until(() => document.querySelector("[aria-label='链接文字']"));
    input(document.querySelector("[aria-label='链接文字']"), "放弃");
    document.querySelector(".writing-link-tools .property-cancel").click();
    await wait(100);
    assert(editor.querySelector("a").textContent === "新版笔记", "Cancel changed text");
    key();
    await until(() => document.querySelector("[aria-label='移除链接']"));
    document.querySelector("[aria-label='移除链接']").click();
    await until(() => !editor.querySelector("a"));
    assert(editor.querySelector("strong").textContent === "新版笔记" && editor.textContent.endsWith("，欢迎补充。"), "Unlink changed prose");
    return true;
  }
  if (phase === "restored-table-attachments") {
    await until(() => document.querySelector('table[aria-label="drop.csv"] tbody td')?.textContent === "001");
    const original = document.querySelector('[download="阅读清单.CSV"]').closest(".attachment");
    assert(original.dataset.view === "Card" && !original.querySelector("table"), "File view preference was lost");
    original.querySelector('[data-mode="Preview"]').click();
    await until(() => original.querySelector("table"));
    assert(!original.querySelector('[contenteditable=true]'), "Preview became editable");
    return;
  }
  if (phase === "svg-attachments" || phase === "table-attachments") {
    const source =
      '<svg xmlns="http://www.w3.org/2000/svg" width="90" height="56"><rect width="90" height="56" fill="teal"/></svg>';
    const attach = (name, mime, body) => {
      const picker = document.querySelector("input[type=file]:not([accept])");
      const transfer = new DataTransfer();
      transfer.items.add(new File([body], name, { type: mime }));
      picker.files = transfer.files;
      picker.dispatchEvent(new Event("change", { bubbles: true }));
    };
    if (phase === "table-attachments") {
      input(title(), "阅读记录");
      const csv = '\ufeff编号,书名,作者,进度,笔记\r\n001,海底两万里,儒勒·凡尔纳,65%,"第一章, 第二章"\r\n002,瓦尔登湖,亨利·梭罗,100%,"湖边的生活\n冬日的湖"\r\n003,小王子,圣埃克苏佩里,80%,"重读""驯养""一节"';
      attach("阅读清单.CSV", "application/octet-stream", csv);
      const card = () => document.querySelector('[download="阅读清单.CSV"]')?.closest(".attachment");
      await until(() => card()?.querySelector("tbody tr"));
      assert(card().querySelectorAll("th").length === 5 &&
        card().querySelector("tbody td").textContent === "001" &&
        card().querySelector("tbody td:last-child").textContent === "第一章, 第二章", "CSV fields changed");
      assertActionBar(card().querySelector(".attachment-tools"));
      assert(card().tabIndex === 0 && card().getAttribute("aria-label") === "阅读清单.CSV" &&
        !card().querySelector(".attachment-preview .attachment-info") &&
        !card().querySelector(".attachment-preview a[download]") &&
        card().querySelector(".attachment-tools a[download]"),
        "Preview should show only the table and keep the download in the toolbar");
      const original = card().querySelector("a[download]");
      assert(original.download === "阅读清单.CSV" && original.protocol === "blob:", "Original CSV missing");
      await until(async () => (await saved())?.assets.some((a) => a.name === original.download));
      const meta = (await saved()).assets.find((a) => a.name === original.download);
      const bytes = await (await repo.asset(meta.id, meta.sha256)).arrayBuffer();
      assert(new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes) === csv, "CSV original changed");
      const mode = name => card().querySelector('[data-mode="' + name + '"]').click();
      mode("Inline");
      await until(() => card().querySelector(".attachment-inline"));
      const fileStyle = getComputedStyle(card().querySelector(".attachment-inline strong"));
      const proseStyle = getComputedStyle(document.querySelector(".tiptap p"));
      for (const key of ["fontFamily", "fontSize", "fontWeight", "lineHeight"])
        assert(fileStyle[key] === proseStyle[key], "Inline file differs from prose in " + key);
      assert(!card().querySelector("table") && card().querySelector("a[download]"), "Inline file lost its download");
      mode("Card");
      await until(() => card().querySelector(".attachment-card"));
      card().querySelector(".attachment-card").click();
      await until(() => document.querySelector('.attachment-reader table tbody td')?.textContent === "001");
      await wait(280);
      assert(document.activeElement.matches(".attachment-close") && !document.querySelector(".nomi-tooltip"),
        "Opening the reader should not display the Close hint");
      assert(document.querySelector(".attachment-reader a[download]").href === original.href, "Preview changed original");
      const reader = document.querySelector(".attachment-reader");
      const stage = reader.querySelector(".attachment-stage").getBoundingClientRect();
      const body = reader.querySelector(".attachment-reader-body").getBoundingClientRect();
      const tools = reader.querySelector(".attachment-reader-tools").getBoundingClientRect();
      assert(Math.abs(body.left + body.right - innerWidth) < 2 &&
        Math.abs(body.top + body.bottom - stage.top - stage.bottom) < 2 &&
        tools.top > body.bottom && reader.querySelector(".attachment-close").getBoundingClientRect().left > innerWidth / 2,
        "File lightbox should center the preview above its tools with close at top right");
      reader.querySelector("tbody td").click();
      assert(reader.isConnected, "Clicking preview content closed the lightbox");
      const outside = document.elementFromPoint(5, Math.round(innerHeight / 2));
      assert(outside.matches(".image-dismiss"), "File preview blocks outside clicks");
      outside.click();
      await until(() => !document.querySelector(".attachment-reader"));
      assert(card().dataset.view === "Card", "Full screen changed presentation");
      mode("Preview");
      await until(() => card().querySelector("table"));
      attach("摘录.tsv", "text/tab-separated-values", "书名\t摘录\n小王子\t<em>原文</em>");
      await until(() => document.querySelectorAll(".asset-table-preview table").length === 2);
      assert(!document.querySelector(".asset-table-preview em"), "Preview executed markup");
      attach("损坏.csv", "text/csv", 'a,b\n"unfinished');
      await until(() => document.querySelector('.asset-file-card[data-preview-fallback][download="损坏.csv"]'));
      const transfer = new DataTransfer();
      transfer.items.add(new File([csv], "drop.csv", { type: "text/csv" }));
      const fallback = document.querySelector('[download="损坏.csv"]');
      fallback.scrollIntoView({ block: "center" });
      const rect = fallback.getBoundingClientRect();
      for (const type of ["dragover", "drop"]) {
        const event = new DragEvent(type, {
          bubbles: true, cancelable: true, dataTransfer: transfer,
          clientX: rect.left + 20, clientY: rect.bottom - 2,
        });
        fallback.dispatchEvent(event);
        assert(event.defaultPrevented, "File drop not handled");
      }
      await until(() => document.querySelector('table[aria-label="drop.csv"]'));
      assert(document.querySelector('table[aria-label="drop.csv"]').textContent ===
        card().querySelector("table").textContent, "Dropped CSV differs from file picker");
      const wide = Array.from({ length: 40 }, (_, index) => String(index)).join(",");
      attach("wide.csv", "text/csv;charset=utf-8", (wide + "\r\n").repeat(120));
      const wideTable = () => document.querySelector('table[aria-label="wide.csv"]');
      await until(() => wideTable()?.parentElement.hasAttribute("data-fade-right"));
      const frame = wideTable().parentElement;
      assert(frame.scrollHeight > frame.clientHeight && frame.scrollWidth > frame.clientWidth,
        "Large table is not scrollable");
      assert(wideTable().rows.length === 100 && wideTable().rows[0].cells.length === 32 &&
        frame.parentElement.querySelector(".asset-table-limit"), "Partial preview missing");
      assert(!frame.parentElement.querySelector("[contenteditable=true]"), "Partial preview was editable");
      frame.scrollLeft = frame.scrollWidth;
      await until(() => frame.hasAttribute("data-fade-left") && !frame.hasAttribute("data-fade-right"));
      await until(async () => (await saved())?.assets.some((a) => a.name === "wide.csv"));
      attach("data.json", "application/json", '{"count":3}');
      await until(() => document.querySelector(".attachment-preview .pv-tree"));
      const json = document.querySelector(".pv-tree").closest(".attachment");
      assert(!json.querySelector(".attachment-preview .attachment-info"), "JSON preview repeated the file label");
      json.querySelector('.attachment-tools button[aria-label="原文"]').click();
      await until(() => json.querySelector(".pv-body > pre"));
      json.querySelector('.attachment-tools button[aria-label="预览"]').click();
      await until(() => json.querySelector(".pv-tree"));
      card().scrollIntoView({ block: "center" });
      await wait(100);
      const bounds = card().getBoundingClientRect();
      return {
        x: Math.floor(bounds.x) - 18, y: Math.floor(bounds.y) - 18,
        width: Math.ceil(bounds.width) + 36, height: Math.ceil(bounds.height) + 36,
      };
    }
    const avif = new Uint8Array(window.canvasFixture.avif);
    for (const [name, mime, data] of [
      ["diagram.svg", "image/svg+xml", source],
      ["legacy.SVG", "application/octet-stream", source],
      ["photo.avif", "application/octet-stream", avif],
    ]) {
      attach(name, mime, data);
      const selector = `.asset-image-open img[alt="${name}"]`;
      await until(() => document.querySelector(selector)?.naturalWidth === 90);
      const img = document.querySelector(selector);
      assert(img.naturalHeight === 56, "Incorrect image aspect ratio");
      const opener = img.closest("button");
      if (opener.getAttribute("aria-pressed") === "false") {
        opener.click();
        await until(() => opener.getAttribute("aria-pressed") === "true");
        assert(!document.querySelector(".asset-image-lightbox"), "First click should select the image");
      }
      opener.click();
      await until(
        () =>
          document.querySelector(".asset-image-lightbox img")?.naturalWidth ===
          90,
      );
      document.querySelector(".asset-image-lightbox [data-close]").click();
      await until(() => !document.querySelector(".asset-image-lightbox"));
      assert(
        document.querySelector(`.asset-image-download[download="${name}"]`),
        "Image download missing",
      );
    }
    attach("broken.avif", "image/avif", avif.slice(0, 32));
    await until(() => document.querySelector('.asset-file-card[data-preview-fallback][download="broken.avif"]'));
    attach("broken.svg", "image/svg+xml", "invalid");
    await until(() =>
      document.querySelector(
        '.asset-file-card[data-preview-fallback][download="broken.svg"]',
      ),
    );
    await until(() => document.querySelector("[data-save-state=saved]"));
    const doc = await saved();
    const photo = doc.assets.find(a => a.name === "photo.avif");
    assert(photo.mime === "image/avif" && doc.blocks.some(b => b.asset === photo.id && b.type === "image"), "AVIF not saved as image");
    // Simulate an earlier client that saved the same bytes as a generic attachment.
    const asset = { ...photo, name: "legacy.AVIF", id: "legacy.asset", mime: "application/octet-stream" };
    const blob = new Blob([avif], { type: asset.mime });
    doc.assets.push(asset);
    doc.blocks.push({ id: "legacy.block", asset: asset.id, type: "file" });
    doc.notes.find(n => n.blocks.some(id => doc.blocks.some(b => b.id === id && b.asset === photo.id))).blocks.push("legacy.block");
    await repo.save({ ...doc, revision: doc.revision + 1 }, [{ asset, blob }], doc.revision);
    return;
  }
  if (phase === "restored-avif") {
    for (const name of ["photo.avif", "legacy.AVIF"])
      await until(() => document.querySelector('img[alt="' + name + '"]')?.naturalWidth === 90);
    const photo = (await saved()).assets.find(a => a.name === "photo.avif");
    const blob = await repo.asset(photo.id);
    location.hash = "/canvas";
    await until(() => document.querySelector('[aria-label="选择画布附件"]'));
    const picker = document.querySelector('[aria-label="选择画布附件"]');
    const transfer = new DataTransfer();
    transfer.items.add(new File([blob], "canvas.avif", { type: "application/octet-stream" }));
    picker.files = transfer.files;
    picker.dispatchEvent(new Event("change", { bubbles: true }));
    await until(() => document.querySelector('.canvas-image img[alt="canvas.avif"]')?.naturalWidth === 90);
    await until(async () => (await saved()).assets.some(a => a.name === "canvas.avif" && a.mime === "image/avif" && a.height === 56));
    return;
  }
  const replaceDocument = async (next, noteId) => {
    location.hash = "/canvas";
    await until(() => document.querySelector('[aria-label="编辑文档 DSL"]'));
    document.querySelector('[aria-label="编辑文档 DSL"]').click();
    await until(() => document.querySelector('[aria-label="文档 DSL 源码"]'));
    input(
      document.querySelector('[aria-label="文档 DSL 源码"]'),
      JSON.stringify(next),
    );
    [...document.querySelectorAll(".canvas-dsl-actions button")]
      .find((b) => b.textContent.includes("应用"))
      .click();
    await until(() => !document.querySelector('[aria-label="文档 DSL 源码"]'));
    location.hash = "/notes?note=" + encodeURIComponent(noteId);
    await until(
      () => title()?.value === next.notes.find((n) => n.id === noteId).title,
    );
    await until(
      () =>
        document.querySelector(".notes-save")?.dataset.saveState === "saved",
    );
  };
  if (phase === "math-focus" || phase === "math-sidebar") {
    const block = () => document.querySelector(".tiptap .block-math-inner");
    const cell = () =>
      document.querySelector('.tiptap td [data-type="inline-math"]');
    const highlighted = (el) =>
      getComputedStyle(el).backgroundColor !== "rgba(0, 0, 0, 0)";
    const sidebar = (id) =>
      document.querySelector(`[data-note-row="${id}"] .notes-list-select`);
    if (phase === "math-focus") {
      document.querySelector('[aria-label="新建文稿"]').click();
      await until(async () => !!(await saved()));
      const next = await saved();
      next.notes.push({
        id: "equations",
        title: "Equations",
        blocks: ["symbols"],
      });
      next.blocks.push({
        id: "symbols",
        type: "markdown",
        source:
          "$$\nV\n$$\n\n| Symbol | Name |\n| --- | --- |\n| $V$ | Vocabulary |",
      });
      await replaceDocument(next, "equations");
      await until(() => block() && cell());
      await until(() => {
        const gutter = document.querySelector(".writing-block-gutter");
        return gutter && Math.abs(centerY(gutter) - centerY(block())) < 1;
      });
      const initial = highlighted(block());
      cell().click();
      await until(() =>
        document.activeElement.matches(".writing-math-popover textarea"),
      );
      assert(highlighted(cell()), "Missing editing highlight in table");
      const rect = sidebar("equations").getBoundingClientRect();
      return {
        initial,
        x: Math.round(rect.left + 20),
        y: Math.round(rect.top + rect.height / 2),
      };
    }
    await until(() => !document.querySelector(".writing-math-popover"));
    const lingering = highlighted(cell());
    document
      .querySelector(
        '[data-note-row]:not([data-note-row="equations"]) .notes-list-select',
      )
      .click();
    await until(() => title().value !== "Equations");
    sidebar("equations").click();
    await until(() => title().value === "Equations" && block() && cell());
    const reopened = highlighted(block()) || highlighted(cell());
    const editor = block().closest(".tiptap").editor;
    const formula = () => block().closest('[data-type="block-math"]');
    formula().click();
    await until(() =>
      document.activeElement.matches(".writing-math-popover textarea"),
    );
    formula().click();
    await until(
      () =>
        !document.querySelector(".writing-math-popover") &&
        document.querySelector(".writing-formula-toolbar"),
    );
    assertActionBar(document.querySelector(".writing-formula-toolbar"));
    assert(editor.isFocused, "Closing the formula did not restore focus");
    assert(
      highlighted(block()),
      "Focused formula selection lost its highlight",
    );
    sidebar("equations").focus();
    assert(!highlighted(block()), "Block selection survived editor blur");
    return { lingering, reopened };
  }
  if (phase.startsWith("collection")) {
    const q = (selector) => document.querySelector(selector);
    const viewAction = async (selector) => {
      q(".notes-page-menu").dispatchEvent(new PointerEvent("pointerdown", {
        bubbles: true, button: 0, pointerType: "mouse",
      }));
      await until(() => q(".notes-context-menu .note-view-trigger"));
      q(".notes-context-menu .note-view-trigger").click();
      await until(() => q(".note-view-menu " + selector));
      q(".note-view-menu " + selector).click();
      await until(() => !q(".note-view-menu"));
    };
    const board = () => q("[data-index-page] .collection-board");
    const root = async () =>
      (await saved())?.notes.find((n) => n.id === "project");
    const chooseField = async (trigger, label) => {
      trigger.click();
      const option = () => [...document.querySelectorAll(".select-option")].find(el => el.textContent === label);
      await until(option);
      option().click();
      await until(() => !q(".select-popover"));
    };
    const populateRecordColumns = async (section) => {
      assert(section.hasAttribute("data-records") && !section.querySelector("tbody tr"), "New collections should be empty even with existing subnotes");
      for (const name of ["Source", "Date", "Remarks"]) {
        section.querySelector(".collection-field-add").click();
        await until(() => q(".property-title input"));
        input(q(".property-title input"), name);
        await until(() => !q(".property-form .property-save").disabled);
        q(".property-form .property-save").click();
        await until(() => !q(".property-form"));
      }
      await until(() => section.closest(".writing-block-collection").offsetWidth > q(".tiptap").offsetWidth);
    };
    if (phase === "collection-reopen") {
      await until(
        () =>
          board() &&
          q(".note-collection-views [aria-pressed=true]")?.textContent ===
            "按平台",
      );
      assert(
        q(".notes-scroll").scrollWidth <= q(".notes-scroll").clientWidth + 1,
        "Board overflow",
      );
      assert(
        q(
          ".collection-column:last-child .collection-card",
        )?.textContent.includes("RAG"),
        "Missing moved card after reload",
      );
      document.documentElement.dataset.theme = "dark";
      await wait(200);
      return;
    }
    if (phase === "collection-inline") {
      q('[aria-label="显示正文"]').click();
      await until(() => q(".tiptap")?.textContent === "Intro");
      assert(!q(".note-collection"), "Saved index leaked into the body");
      await insertFromMenu("文稿集合");
      await until(() => q(".writing-block-collection .note-collection-table"));
      await populateRecordColumns(q(".writing-block-collection .note-collection"));
      const rect = q(".writing-block-collection").getBoundingClientRect();
      const viewport = q(".writing-block-collection .collection-table-scroll").getBoundingClientRect();
      assert(rect.width > q(".tiptap").clientWidth && rect.left < viewport.left &&
        rect.right > viewport.right, "Collection border must enclose the expanded table");
      return { x: Math.round(rect.left + 10), y: Math.round(rect.top + 20) };
    }
    if (phase === "collection-move") {
      const gutter = q(".writing-block-collection .writing-block-gutter");
      await until(() => gutter && getComputedStyle(gutter).opacity === "1");
      const top = gutter.parentElement.getBoundingClientRect().top;
      assert(Math.abs(centerY(gutter) - top - 24) <= 1, "Collection gutter missed its top inset");
      const end = [...document.querySelectorAll(".tiptap")].at(-1);
      end.editor.commands.setContent("/集合", { contentType: "markdown" });
      end.editor.commands.focus("end");
      await until(() => q('.writing-slash-menu [id$="-collection"]'));
      q('.writing-slash-menu [id$="-collection"]').click();
      await until(
        () =>
          document.querySelectorAll(".writing-block-collection").length === 2,
      );
      await populateRecordColumns([...document.querySelectorAll(".writing-block-collection .note-collection")].at(-1));
      const tabs = q(".writing-block-collection .note-collection-views");
      assert(tabs.querySelectorAll("[aria-pressed]").length === 1, "Only table should be created");
      tabs.querySelector('[aria-label="新建视图"]').click();
      await until(() => q('.collection-form .property-types [aria-pressed="true"]')?.textContent === "列表");
      q(".collection-form .property-save").click();
      await until(
        () =>
          q(".writing-block-collection .note-collection-blocks") &&
          q(".writing-block-collection .note-collection-table"),
      );
      const collections = () => [...document.querySelectorAll(".writing-block-collection")];
      const [list, table] = collections();
      assert(list.offsetWidth === q(".tiptap").offsetWidth && table.offsetWidth > list.offsetWidth,
        "Switching a collection to list should restore prose width");
      assert(document.querySelectorAll(".note-collection").length === 2, "Duplicate footer");
      table.dispatchEvent(new PointerEvent("pointermove",{bubbles:true,pointerType:"mouse",clientX:12,clientY:40}));
      await until(() => table.querySelector(".writing-block-gutter button[draggable]"));
      const grip = table.querySelector(".writing-block-gutter button[draggable]");
      const dataTransfer = new DataTransfer();
      list.scrollIntoView({ block: "center" });
      const box = list.getBoundingClientRect();
      const drag = (el, type) => el.dispatchEvent(new DragEvent(type, {
        bubbles: true, cancelable: true, dataTransfer, clientX: box.left + 20, clientY: box.top + 5,
      }));
      drag(grip, "dragstart");
      drag(list, "dragover");
      await until(() => list.querySelector(".writing-drop-line"));
      drag(list, "drop");
      drag(grip, "dragend");
      await until(() => collections()[0] === table && collections()[1] === list);
      assert(table.querySelector(".note-collection-table"), "Moving a collection lost its layout");
      await until(() => list.querySelector(".writing-block-gutter [aria-haspopup=menu]"));
      const menu = list.querySelector(".writing-block-gutter [aria-haspopup=menu]");
      menu.dispatchEvent(new PointerEvent("pointerover", { bubbles: true, pointerType: "mouse" }));
      await until(() => q(".writing-block-menu"));
      const remove = [...document.querySelectorAll(".writing-block-menu [role=menuitem]")]
        .find((item) => item.textContent === "移出文稿");
      remove.click();
      await until(() => collections().length === 1);
      q(".writing-title").dispatchEvent(new KeyboardEvent("keydown", {
        bubbles: true, cancelable: true, key: "z", metaKey: true,
      }));
      await until(() => collections().length === 2 && collections()[1].querySelector(".note-collection-blocks"));
      collections()[1].querySelector('[aria-label="移除集合块"]').click();
      await until(() => collections().length === 1);
      q('.writing-block-collection [aria-label="整页查看"]').click();
      await until(() => q("[data-index-page] .note-collection-table"));
      q('[aria-label="显示正文"]').click();
      await until(() => q(".writing-block-collection"));
      q('[aria-label="移除集合块"]').click();
      await until(
        () =>
          !q(".writing-block-collection") &&
          q(".tiptap")?.textContent === "Intro",
      );
      assert(!q(".note-collection"), "Removing the last block restored a footer");
      await viewAction("[data-view=collection]");
      await until(board);
      assert((await root()).collection.views.length === 4, "Saved index settings lost");
      assert((await saved()).notes.filter(n => n.parentId === "project").length === 6, "Children lost");
      q(".collection-column:nth-child(2) .note-collection-create").click();
      await until(
        () => q(".note-properties .property-multi")?.textContent === "Substack",
      );
      await until(async () =>
        (await saved()).notes.some(
          (n) =>
            n.parentId === "project" &&
            n.properties?.length === 1 &&
            n.properties[0].value[0] === "Substack",
        ),
      );
      return;
    }
    if (phase === "collection-drag") {
      q('[aria-label="视图设置"]').click();
      await until(() => q(".collection-form input"));
      const selects = document.querySelectorAll(
        ".collection-form label .select-trigger",
      );
      await chooseField(selects[1], "文稿标题");
      await chooseField(selects[2], "Status");
      await until(() => q(".collection-form .property-choice"));
      await chooseProperty(q(".collection-form .property-choice"), "Draft");
      await until(() => q(".collection-form .property-choice")?.textContent === "Draft");
      await chooseField(selects[2], "Owner");
      await until(() => q('[aria-label="包含"]'));
      input(q('[aria-label="包含"]'), "Leo");
      q(".collection-form input[type=checkbox]:checked").click();
      q(".collection-form .property-save").click();
      await until(
        () =>
          document.querySelectorAll(".collection-card").length === 2 &&
          document.querySelectorAll(".collection-criteria > button").length === 2,
      );
      q('[aria-label="新建视图"]').click();
      await until(() => q(".collection-form input"));
      input(q(".collection-form input"), "按平台");
      await chooseField(q(".collection-form .select-trigger"), "Platform");
      q(".collection-form .property-save").click();
      await until(() => q(".collection-criteria .select-value")?.textContent === "Platform");
      const dataTransfer = new DataTransfer();
      const drag = (el, type) =>
        el.dispatchEvent(
          new DragEvent(type, {
            bubbles: true,
            cancelable: true,
            dataTransfer,
          }),
        );
      const card = q(".collection-column .collection-card");
      const target = q(".collection-column:last-child");
      drag(card, "dragstart");
      await until(() => q("[data-dragging=true]"));
      drag(target, "dragover");
      await until(() => target.dataset.over === "true");
      drag(target, "drop");
      await until(
        async () =>
          (await saved()).notes
            .find((n) => n.id === "post0")
            .properties[2].value.join(",") === "Substack,公众号",
      );
      await until(async () => (await root()).collection.views.length === 4);
      return;
    }
    q('[aria-label="新建文稿"]').click();
    await until(async () => !!(await saved()));
    const next = await saved();
    const status = {
      id: "status",
      key: "Status",
      type: "select",
      value: "",
      options: ["Draft", "In Progress", "Done"],
    };
    const owner = { id: "owner", key: "Owner", type: "text", value: "" };
    const platform = {
      id: "platform",
      key: "Platform",
      type: "multi",
      value: [],
      options: ["Blog", "Substack", "公众号"],
    };
    next.notes.push({
      id: "project",
      title: "Blog Posts",
      blocks: ["project.body"],
      collection: {active:"list",views:["list","table","board"].map(layout=>({id:layout,layout}))},
      properties: [status, owner, platform],
    });
    next.blocks.push({ id: "project.body", type: "markdown", source: "Intro" });
    [
      "RAG 资料汇总",
      "Sandbox for AI",
      "从 0 开始构建一个向量数据库",
      "LLM",
      "上海咖啡馆小记",
      "AI 周刊 14",
    ].forEach((title, i) => {
      next.notes.push({
        id: "post" + i,
        title,
        parentId: "project",
        blocks: [],
        properties: [
          { ...status, value: i === 0 ? "" : status.options[i % 2] },
          { ...owner, value: i % 3 ? "Ana" : "Leo" },
          { ...platform, value: i % 3 ? ["Blog"] : ["Blog", "Substack"] },
        ],
      });
    });
    await replaceDocument(next, "project");
    const titleInset = () =>
      q(".writing-title").getBoundingClientRect().top -
      q(".writing-article").getBoundingClientRect().top;
    const inset = titleInset();
    const actions = q(".writing-heading-actions").getBoundingClientRect();
    assert(
      inset <= 44 &&
        actions.top >= q(".notes-scroll").getBoundingClientRect().top &&
        actions.bottom <= q(".writing-title").getBoundingClientRect().top,
      "Keep the note title compact without clipping the heading actions",
    );
    await viewAction("[data-view=collection]");
    await until(() => q("[data-index-page]"));
    await viewAction(".note-view-pin");
    assert(titleInset() === inset, "Switching to an index moved the title down or up");
    const listStatus = () => q(".collection-list-fields .property-select");
    const listPlatform = () => q(".collection-list-fields .property-multi");
    await until(() => listStatus()?.textContent === "+ Status");
    await chooseProperty(listStatus(), "In Progress");
    await until(() => listStatus().textContent === "In Progress");
    await chooseProperty(listPlatform(), "公众号", true);
    await until(() => listPlatform().textContent === "BlogSubstack公众号");
    await chooseProperty(null, "公众号", true);
    await until(() => listPlatform().textContent === "BlogSubstack");
    listPlatform().click();
    q(".note-collection-views button:nth-child(2)").click();
    await until(() => q("td .property-select"));
    assert(!q("td select") && q('.note-properties[data-expanded="false"]'), "Expected compact index properties and custom choices");
    // Convert an existing column, preserving non-ISO strings until replacement.
    const setFormat = async (kind, add = false) => {
      q(add ? ".collection-field-add" : "th:nth-child(3) button").click();
      await chooseKind(kind);
      await until(() => !q(".property-form .property-save").disabled);
      q(".property-form .property-save").click();
      await until(() => !q(".property-form"));
    };
    await setFormat("created");
    await until(() => q("td .property-time")?.textContent === "Leo");
    assert(!q('td input[aria-label="Owner"]'), "Computed time editable");
    await setFormat("date");
    await until(() => q("td [data-format=date]")?.textContent === "Leo");
    q("td [data-format=date]").click();
    await until(() => q(".column-date-line input"));
    input(q(".column-date-line input"), "2024-02-29");
    await until(() => q('.column-days [data-day="2024-02-29"][aria-pressed=true]'));
    q(".column-value .property-save").click();
    await until(() => q("td [data-format=date]")?.textContent === "2024-02-29");
    await setFormat("text");
    await until(() => q('td input[aria-label="Owner"]')?.value === "2024-02-29");
    input(q('td input[aria-label="Owner"]'),"Leo");
    await setFormat("edited",true);
    await until(() => q("td .property-time")?.textContent.includes(":"));
    await setPropertiesVisible(false);
    assert(!q(".note-properties") && q("td .property-select"), "Index visibility affected child fields");
    await chooseProperty(q("td .property-select"), "Draft");
    await until(
      async () =>
        (await saved()).notes.find((n) => n.id === "post0").properties[0]
          .value === "Draft",
    );
    const multi = () => q("td .property-multi");
    await chooseProperty(multi(), "Blog", true);
    await until(() => multi().textContent === "Substack");
    await chooseProperty(null, "Blog", true);
    await until(() => multi().textContent === "SubstackBlog");
    await chooseProperty(null, "Substack", true);
    await until(() => multi().textContent === "Blog");
    await chooseProperty(null, "Substack", true);
    await until(() => multi().textContent === "BlogSubstack");
    multi().click();
    await until(() => !q(".property-choices"));
    q(".note-collection-views button:nth-child(3)").click();
    await until(() => board()?.children.length === 3);
    assert(!q(".tiptap"), "Body still visible");
    await wait(250);
    return;
  }
  if (phase === "properties-compact") {
    const next = await saved();
    next.blocks.push({ id: "sample.text", type:"markdown", source:"## 山间来信\n\n清晨从车站出发，沿着河岸向北走。" });
    next.notes.push({ id:"sample",title:"写作手记",blocks:["sample.text"],properties:[
      {id:"topic",key:"题眼",type:"text",value:"山间来信"},
      {id:"genre",key:"文体",type:"select",value:"随笔",options:["随笔","游记"]},
      {id:"clues",key:"线索",type:"multi",value:["车票","明信片"],options:["车票","明信片"]},
    ]});
    await replaceDocument(next, "sample");
    const rows = [...document.querySelectorAll(".note-properties .property-row")];
    const box = el=>el.getBoundingClientRect();
    assert(rows.length===3 && rows.every(row=>box(row).height===36 &&
      box(row.lastElementChild).left - box(row.firstElementChild).right === 4 &&
      [...row.children].every(el => getComputedStyle(el).paddingInline === "5px")),
      "Keep space between the key and each value type");
    assert(rows.slice(1).every((row, i) => box(row).left - box(rows[i]).right === 18),
      "Separate property groups more than the controls within each group");
    await wait(180);
    return;
  }
  if (phase === "properties-spacing") {
    const strip = document.querySelector(".note-properties");
    const key = strip.querySelector(".property-name");
    const input = key.nextElementSibling;
    assert(key.matches(":hover") && input.matches(":focus-visible"), "Expected simultaneous hover and editing");
    const box = el => el.getBoundingClientRect();
    const rect = box(strip);
    assert(box(input).left - box(key).right === 4 && getComputedStyle(input).backgroundColor === "rgba(0, 0, 0, 0)",
      "Key hover and the value focus ring must stay separated");
    assert(box(key.querySelector("svg")).left === rect.left && rect.bottom - box(input).bottom === 15,
      "Keep the first icon aligned with the divider and the controls clear of it");
    return {x:Math.floor(rect.left - 20), y:Math.floor(rect.top - 54), width:Math.ceil(rect.width + 40), height:172};
  }
  if (phase === "properties-editor" || phase === "properties-kinds") {
    const q = (s) => document.querySelector(s);
    if (phase === "properties-editor") {
      q(".property-add").click();
      await until(() => q(".property-kind"));
      const rect = q(".property-editor").getBoundingClientRect();
      assert(rect.width < 300 && rect.height < 115, "Property form should start compact");
      const actions = [...document.querySelectorAll(".property-editor .property-actions button")];
      assert(actions.length === 2 && actions.every(button =>
        button.getAttribute("aria-label") && button.querySelector("svg") && !button.textContent.trim()
      ) && actions[1].disabled, "Expected named cancel and save icons");
      assert(document.activeElement === q(".property-form input"), "Focus the property name");
    } else {
      q(".property-kind").click();
      await until(() => q(".property-kind-menu [aria-selected=true]"));
      assert(q(".property-kind-menu [aria-selected=true]").dataset.value === "text", "Wrong type selected");
    }
    await wait(150);
    return;
  }
  if (phase === "properties-search") {
    const q = s => document.querySelector(s);
    const search = q(".property-kind-menu [role=combobox]");
    assert(search && document.activeElement === search, "Type search should receive focus");
    input(search, "unknown-type");
    await until(() => q(".property-kind-menu .select-empty"));
    search.dispatchEvent(new KeyboardEvent("keydown", {key:"Escape", bubbles:true, cancelable:true}));
    await until(() => !q(".property-kind-menu"));
    assert(q(".property-kind"), "Escape closed the whole editor");
    q(".property-kind").click();
    await until(() => q(".property-kind-menu input") === document.activeElement);
    const reopened = q(".property-kind-menu input");
    assert(!reopened.value, "Reopening must reset the query");
    input(reopened, "日期");
    await until(() => document.querySelectorAll(".property-kind-menu [role=option]").length === 2);
    reopened.dispatchEvent(new KeyboardEvent("keydown", {key:"ArrowDown", bubbles:true, cancelable:true}));
    await until(() => q(".property-kind-menu [data-active]")?.dataset.value === "datetime");
    reopened.dispatchEvent(new KeyboardEvent("keydown", {key:"Enter", bubbles:true, cancelable:true}));
    await until(() => !q(".property-kind-menu") && q(".property-title input")?.value === "日期和时间");
    assert(!q(".property-save").disabled, "Selected type must be ready to save");
    q(".property-cancel").click();
    await until(() => !q(".property-editor"));
    assert(document.querySelectorAll(".note-properties .property-row").length === 3, "Cancel committed a field");
    localStorage.setItem("nomi.app-language", "en");
    window.dispatchEvent(new StorageEvent("storage", {key:"nomi.app-language"}));
    await until(() => q('.property-add[aria-label="Add property"]'));
    return;
  }
  if (phase === "properties-filter") {
    const q = s => document.querySelector(s);
    const search = q(".property-kind-menu [role=combobox]");
    assert(search && !search.value, "Reopening should clear the query");
    input(search, "EDITED");
    await until(() => q(".property-kind-menu [data-active]")?.dataset.value === "edited");
    await wait(140);
    return;
  }
  if (phase === "properties-ready") {
    const q = s => document.querySelector(s);
    await until(() => q(".property-hint") && !q(".property-kind-menu"));
    const type = q(".property-kind .select-value");
    assert(type.textContent === "Last edited time" && type.scrollWidth <= type.clientWidth + 1,
      "Long type label clipped");
    assert(q(".property-title input").value === "Last edited time" && !q(".property-save").disabled,
      "Enter must choose the type without submitting the form");
    await wait(160);
    return;
  }
  if (phase === "properties-motion") {
    const track = document.querySelector(".property-track");
    const button = document.querySelector(".property-disclosure");
    const height = () => track.getBoundingClientRect().height;
    const expanded = height();
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    for (const open of [false, true, false, true]) {
      button.click();
      await until(() => button.getAttribute("aria-expanded") === String(open));
      const active = track.getAnimations();
      if (reduce) assert(!active.length && !button.querySelector("svg").getAnimations().length, "Unexpected motion");
      await wait(45);
      assert(getComputedStyle(track).opacity === "1", "Interrupted toggle dimmed property names");
    }
    await Promise.all(track.getAnimations().map(a => a.finished));
    assert(height() === expanded && track.scrollHeight <= track.clientHeight + 1, "Interrupted toggle clipped rows");
    return;
  }
  if (phase === "properties-expanded") {
    const track = document.querySelector(".property-track");
    const fonts = () => [...track.querySelectorAll(".property-name, input, .property-chip")]
      .map(el => getComputedStyle(el).fontSize).join(",");
    const compact = fonts();
    for (const [selector, size] of [[".property-name", "13px"], ["input", "14px"], [".property-chip", "13px"]]) {
      assert(getComputedStyle(track.querySelector(selector)).fontSize === size, "Wrong property size: " + selector);
    }
    document.querySelector(".property-disclosure").click();
    await until(()=>document.querySelector(".property-disclosure[aria-expanded=true]"));
    const animations = track.getAnimations();
    assert(!!animations.length === !matchMedia("(prefers-reduced-motion: reduce)").matches, "Respect motion preference");
    await Promise.all(animations.map(a => a.finished));
    assert(fonts() === compact, "Property font sizes changed on expansion");
    const rows=[...document.querySelectorAll(".property-row")];
    const x=el=>el.getBoundingClientRect().left;
    assert(rows.every(row=>x(row.lastElementChild)===x(rows[0].lastElementChild)) &&
      rows[0].getBoundingClientRect().height === 36 &&
      x(rows[0].lastElementChild) + parseFloat(getComputedStyle(rows[0].lastElementChild).paddingLeft)
        - x(rows[0].querySelector("svg")) === 128, "Expanded property spacing changed");
    await wait(120);
    return;
  }
  if (phase === "option-details" || phase === "property-key") {
    const q = s => document.querySelector(s);
    if(phase === "option-details") {
      const value = q(".property-select");
      assert(getComputedStyle(value).backgroundColor === "rgba(0, 0, 0, 0)", "Value should not have open-state fill");
      q(".option-more").click();
      await until(()=>q(".property-option-editor"));
      await wait(180);
      const box = q(".property-option-editor").getBoundingClientRect();
      assert(box.left >= 0 && box.right <= innerWidth && box.bottom<=innerHeight,"Option editor overflow");
      return;
    }
    q(".option-title button").click();
    await until(()=>!q(".property-option-editor"));
    q(".property-select").click();
    await until(()=>!q(".property-picker"));
    q("button.property-name").click();
    await until(() => q(".property-title input") && q(".property-delete") && q(".property-kind"));
    assert(!q(".property-editor .property-option-list") && q(".property-editor").offsetHeight <= 110,
      "Key should open a compact two-row editor directly");
    await wait(180);
    assert(getComputedStyle(q("button.property-name")).backgroundColor !== "rgba(0, 0, 0, 0)", "Key should retain its open background");
    return;
  }
  if (phase === "properties-strip") {
    const q = (s) => document.querySelector(s);
    await until(() => q(".notes-save")?.dataset.saveState === "saved");
    const next = await saved();
    const options = ["Draft", "In Progress", "Published", "Done", "Cancelled"];
    const platforms = ["Blog", "Substack", "公众号"];
    const text = (id, key, value = "") => ({ id, key, type: "text", value });
    next.notes.push({
      id: "strip", title: "如何传帮带？", blocks: [],
      properties: [
        { id: "state", key: "Status", type: "select", options, value: "In Progress" },
        text("date", "Post date"),
        { id: "platform", key: "Platform", type: "multi", options: platforms, value: platforms },
        { id: "type", key: "Content type", type: "multi", options: ["Post"], value: [] },
        { id: "priority", key: "Priority", type: "select", options: ["High"], value: "" },
        text("author", "Owner", "Leo"),
        text("en", "EN Title", "A long title ".repeat(18)),
      ],
    });
    await replaceDocument(next, "strip");
    document.documentElement.dataset.theme = "light";
    const track = q(".property-track"), toggle = q(".property-disclosure");
    const multi = q(".property-multi");
    await until(() => track.hasAttribute("data-more"));
    const checkPlaceholders = async () => {
      // Theme changes animate button labels but not placeholders.
      await Promise.all(q(".property-name").getAnimations().map(a => a.finished));
      const empty = track.querySelectorAll(".property-empty");
      const placeholder = getComputedStyle(q('.property-row input:placeholder-shown'), "::placeholder");
      const secondary = getComputedStyle(q(".property-name")).color;
      assert(placeholder.opacity === "1" && placeholder.color === secondary &&
        empty.length === 2 && [...empty].every(el => getComputedStyle(el).color === secondary),
        "Empty choices and placeholders should match the label contrast");
      for (const el of track.querySelectorAll(".property-name, input, .property-choice, .property-chip"))
        assert(getComputedStyle(el).opacity === "1", "Property controls and values should stay opaque");
    };
    await checkPlaceholders();
    const top = q(".property-row").getBoundingClientRect().top;
    assert([...track.querySelectorAll(".property-row")].every(item => item.getBoundingClientRect().top === top),
      "Compact properties wrapped");
    assert(multi.dataset.extra === "2" && !multi.lastChild.offsetWidth, "Expected compact multi-select");
    const add = q(".property-tools .property-add");
    const fixed = add.getBoundingClientRect().left;
    track.scrollLeft = track.scrollWidth;
    await until(() => !track.hasAttribute("data-more") && track.hasAttribute("data-before"));
    assert(add.getBoundingClientRect().left === fixed && track.getBoundingClientRect().right <= fixed,
      "Scrolling properties should keep both actions visible");
    toggle.click();
    await until(() => multi.lastChild.offsetWidth > 0);
    document.documentElement.dataset.theme = "dark";
    await checkPlaceholders();
    document.documentElement.dataset.theme = "light";
    assert(track.scrollWidth <= track.clientWidth + 1, "Expanded properties overflow");
    toggle.click();
    await until(() => track.hasAttribute("data-more"));
    multi.click();
    await until(()=>q(".property-picker .option-grip"));
    const dragOptions = async (from,to,first) => {
      const transfer = new DataTransfer();
      const rows = document.querySelectorAll(".property-picker .option-row");
      const handle = rows[from].querySelector(".option-grip");
      const event = type => new DragEvent(type,{bubbles:true,cancelable:true,dataTransfer:transfer});
      handle.dispatchEvent(event("dragstart"));
      await wait(60);
      rows[to].dispatchEvent(event("dragover"));
      await until(()=>rows[to].dataset.over==="true");
      rows[to].dispatchEvent(event("drop"));
      handle.dispatchEvent(event("dragend"));
      await until(()=>q(".property-picker .option-select").textContent===first);
    };
    await dragOptions(0,2,"Substack");
    assert(q(".property-picker .option-select .property-chip").dataset.tone==="1" &&
      q(".property-multi .property-chip").dataset.tone==="0","Reordering changed colors");
    await dragOptions(2,0,"Blog");
    input(q(".property-picker input"), "Newsletter");
    await until(()=>q(".option-create"));
    q(".option-create").click();
    await until(()=>multi.textContent.includes("Newsletter"));
    input(q(".property-picker input"), "News");
    await until(()=>q(".option-select").textContent==="Newsletter");
    q(".option-more").click();
    await until(()=>q(".option-remove"));
    q(".option-remove").click();
    await wait(60);
    q(".option-remove").click();
    await until(()=>!multi.textContent.includes("Newsletter")&&!q(".option-remove"));
    multi.click();
    await until(()=>!q(".property-picker"));
    q(".property-select").click();
    await until(() => q(".property-choices [aria-pressed=true]")?.textContent === "In Progress");
    assert([...document.querySelectorAll(".property-choices button .property-chip")].map(chip => chip.dataset.tone).join() === "0,1,4,2,3", "Status colors");
    await wait(180);
    return;
  }
  if (phase === "properties" || phase === "properties-reopen") {
    const q = (selector) => document.querySelector(selector);
    const owner = () => q('.note-properties input[aria-label="Owner"]');
    const status = () => q('.note-properties .property-select[aria-label="Status"]');
    if (phase === "properties-reopen") {
      await until(() => owner()?.value === "Ana" && status()?.textContent === "Done");
      const child = q(".writing-article").dataset.searchNote;
      q('[data-note-row="project"] .notes-list-select').click();
      await until(() => title()?.value === "Project");
      assert(!q(".note-properties"), "Parent visibility lost on reload");
      const revision = (await saved()).revision;
      await setPropertiesVisible(true, "project");
      assert((await saved()).revision === revision, "Property visibility changed the library");
      await until(() => owner()?.value === "Leo" && status()?.textContent === "In Progress");
      // Selecting the parent also collapses its expanded branch.
      q('[data-note-row="project"] .notes-row-toggle[aria-expanded=false]')?.click();
      const childRow = () => q('[data-note-row="' + child + '"] .notes-list-select');
      await until(childRow);
      childRow().click();
      await until(() => owner()?.value === "Ana" && status()?.textContent === "Done");
      assert(q(".property-row").scrollWidth <= q(".property-row").clientWidth, "Property overflow");
      q(".property-add").click();
      await until(() => q(".property-form input"));
      input(q(".property-form input"), "owner");
      await until(() => q(".property-form [role=alert]") && q(".property-save").disabled);
      input(q(".property-form input"), "Reviewer");
      await until(() => !q(".property-save").disabled);
      q(".property-save").click();
      await until(() => q('input[aria-label="Reviewer"]'));
      q("button.property-name").click();
      await until(() => q(".property-delete"));
      input(q(".property-title input"), "Reviewer draft");
      q(".property-delete").click();
      await until(() => q(".property-confirm-delete"));
      q(".property-delete-confirm button:last-child").click();
      await until(() => q(".property-title input")?.value === "Reviewer draft");
      q(".property-delete").click();
      await until(() => q(".property-confirm-delete"));
      q(".property-confirm-delete").click();
      await until(() => !q('input[aria-label="Reviewer"]'));
      document.documentElement.dataset.theme = "dark";
      q(".property-add").click();
      await until(() => q(".property-form input"));
      input(q(".property-form input"), "Priority");
      await chooseKind("select");
      await addOptions("High","Medium","Low");
      await wait(200);
      const rect = q(".property-popover").getBoundingClientRect();
      assert(q(".property-popover .property-save").getBoundingClientRect().bottom <= rect.bottom, "Save clipped by property picker");
      await wait(250);
      assert(rect.left >= 0 && rect.right <= innerWidth && rect.bottom <= innerHeight, "Popover overflow");
      return;
    }
    q('[aria-label="新建文稿"]').click();
    await until(async () => !!(await saved()));
    const next = await saved();
    next.notes.push({ id: "project", title: "Project", blocks: ["project.body"] });
    next.blocks.push({ id: "project.body", type: "markdown", source: "Owner: Leo\n\nProject notes" });
    await replaceDocument(next, "project");
    const add = async () => {
      q(".property-add").click();
      await until(() => q(".property-form input"));
    };
    await add();
    q(".property-import button").click();
    await until(() => owner()?.value === "Leo" && q(".tiptap")?.textContent === "Project notes");
    const undo = (shiftKey) => q(".writing-title").dispatchEvent(
      new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "z", metaKey: true, shiftKey }),
    );
    undo(false);
    await until(() => !owner() && q(".tiptap")?.textContent.includes("Owner: Leo"));
    undo(true);
    await until(() => owner()?.value === "Leo");
    await add();
    input(q(".property-form input"), "Status");
    await chooseKind("select");
    await addOptions("In Progress","Done");
    await until(() => !q(".property-save").disabled);
    q(".property-save").click();
    await until(status);
    const toggle = () => q(".property-disclosure");
    assert(toggle().getAttribute("aria-expanded") === "false" && !q(".note-properties select"), "Default properties");
    assert(owner().getBoundingClientRect().top === status().getBoundingClientRect().top, "Property row alignment");
    await chooseProperty(status(), "In Progress");
    await until(() => status()?.querySelector('[data-tone="1"]'));
    status().click();
    await until(()=>q(".property-picker .option-more"));
    q(".option-more").click();
    await until(()=>q(".option-title input"));
    input(q(".option-title input"),"Active");
    q('.option-colors [data-tone="6"]').click();
    await until(()=>q('.option-colors [data-tone="6"][aria-pressed=true]'));
    q(".option-title button").click();
    await until(()=>status().textContent==="Active"&&status().querySelector('[data-tone="6"]'));
    q(".option-more").click();
    await until(()=>q(".option-title input"));
    input(q(".option-title input"),"In Progress");
    q(".option-title button").click();
    await until(()=>status().textContent==="In Progress");
    q(".option-more").click();
    await until(()=>q(".property-option-editor form > button:nth-of-type(2)"));
    q(".property-option-editor form > button:nth-of-type(2)").click();
    await until(()=>q(".option-select").textContent==="Done"&&status().querySelector('[data-tone="6"]'));
    status().click();
    await until(()=>!q(".property-picker"));
    await chooseProperty(status(), "In Progress");
    await until(() => status()?.textContent === "未填写");
    await chooseProperty(status(), "In Progress");
    toggle().click();
    await until(() => toggle().getAttribute("aria-expanded") === "true");
    assert(owner().getBoundingClientRect().bottom <= status().getBoundingClientRect().top, "Expanded properties");
    toggle().click();
    await until(() => toggle().getAttribute("aria-expanded") === "false");
    toggle().click();
    await until(() => toggle().getAttribute("aria-expanded") === "true");
    await setPropertiesVisible(false);
    assert(!q(".note-properties") && !q(".property-add") && q(".notes-page-menu"), "Hiding properties affected heading actions");
    q('[data-note-row="project"] .notes-row-add').click();
    await until(() => title()?.value === "未命名文稿" && owner());
    assert(!owner().value && !status().querySelector(".property-chip") && toggle().getAttribute("aria-expanded") === "false", "Child inherited values or display state");
    input(owner(), "Ana");
    await until(() => owner()?.value === "Ana");
    await chooseProperty(status(), "Done");
    await until(async () => {
      const notes = (await saved()).notes;
      return notes.some(n => n.parentId === "project" && n.properties?.map(p => p.value).join() === "Ana,Done")
        && notes.find(n => n.id === "project").properties.map(p => p.value).join() === "Leo,In Progress";
    });
    return;
  }
  if (phase === "protected-tasks") {
    const source =
      "<aside>Imported</aside>\n\n\\(x^2\\)\n\n**Packing**\n\n*Items*\n\n---\n\n- [ ]  Socks\n- [ ]  Socks\n- [x]  Shoes";
    const noteId = "packing.note",
      blockId = "packing.list";
    document.querySelector('[aria-label="新建文稿"]').click();
    await until(async () => !!(await saved()));
    const next = await saved();
    next.notes.push({ id: noteId, title: "Packing", blocks: [blockId] });
    next.blocks.push({ id: blockId, type: "markdown", source });
    await replaceDocument(next, noteId);
    const list = document.querySelector(
      ".writing-protected ul.contains-task-list",
    );
    assert(list, "Protected task list missing");
    assertManuscriptRule(list.parentElement.querySelector("hr"));
    const packing = list.parentElement.querySelector("strong").closest("p");
    const blank = packing.nextElementSibling;
    const details = blank.nextElementSibling;
    assert(
      blank.textContent.trim() === "" && blank.getBoundingClientRect().height === 24 &&
        details.textContent === "Items" &&
        details.getBoundingClientRect().top - packing.getBoundingClientRect().top === 80,
      "Protected paragraphs must match editable paragraph spacing",
    );
    const item = getComputedStyle(list.querySelector("li + li"));
    assert(
      item.fontSize === "15px" && item.lineHeight === "24px" &&
        item.marginTop === "6px",
      "Protected tasks must follow the manuscript reading scale",
    );
    const boxes = () => list.querySelectorAll('input[type="checkbox"]');
    const midX = (el) => {
      const r = el.getBoundingClientRect();
      return r.left + r.width / 2;
    };
    assert(
      Math.abs(midX(list) - midX(list.parentElement)) < 1,
      "Checklist is off center",
    );
    const box = boxes()[1];
    const line = box.closest("li").getBoundingClientRect();
    const rect = box.getBoundingClientRect();
    assert(
      Math.abs(
        rect.top +
          rect.height / 2 -
          line.top -
          parseFloat(getComputedStyle(list).lineHeight) / 2,
      ) < 1,
      "Checkbox is off center on its line",
    );
    assert(!box.disabled, "Imported checkbox is disabled");
    box.click();
    const stored = async () =>
      (await saved()).blocks.find((b) => b.id === blockId)?.source;
    await until(
      async () =>
        (await stored()) === source.replace("Socks\n- [ ]", "Socks\n- [x]"),
    );
    assert(
      !boxes()[0].checked && boxes()[1].checked && boxes()[2].checked,
      "Wrong checkbox changed",
    );
    checkTaskMark(boxes()[1]);
    location.hash = "/canvas";
    await until(() => !document.querySelector(".writing-protected"));
    location.hash = "/notes?note=" + encodeURIComponent(noteId);
    const reopened = () =>
      document.querySelectorAll('.writing-protected input[type="checkbox"]')[1];
    await until(() => reopened()?.checked);
    reopened().click();
    await until(async () => (await stored()) === source);
    return;
  }
  const imageOrder = async () => {
    const d = await saved(),
      note = d.notes.find((n) => n.id === "image.check.note");
    return note.blocks
      .flatMap((id) => {
        const b = d.blocks.find((b) => b.id === id);
        return b.type === "markdown"
          ? b.source.split("\n")
          : [b.type];
      })
      .join("|");
  };
  if (phase === "image-move-prepare") {
    const original = await saved(),
      image = original.blocks.find((b) => b.type === "image");
    window.canvasFixture.imageOriginal = original;
    const next = structuredClone(original);
    next.blocks.push(
      { id: "image.check.before", type: "markdown", source: "A1\nA2\nA3" },
      { id: "image.check.after", type: "markdown", source: "B1\nB2\nB3" },
    );
    next.notes.push({
      id: "image.check.note",
      title: "图片移动回归",
      blocks: ["image.check.before", image.id, "image.check.after"],
    });
    await replaceDocument(next, "image.check.note");
    await until(
      () => document.querySelector(".asset-image-open img")?.complete,
    );
    const caption = document.querySelector('[aria-label="图片说明"]');
    caption.focus();
    input(caption, "");
    await wait(30);
    assert(document.activeElement === caption, "Clearing a caption interrupted editing");
    caption.blur();
    await until(() => !document.querySelector(".asset-caption"));
    await until(
      () => document.querySelector(".notes-save").dataset.saveState === "saved",
    );
    return;
  }
  if (phase === "image-move-up" || phase === "image-move-down") {
    const section = document.querySelector(".writing-block-image");
    const rect = section.getBoundingClientRect();
    section.dispatchEvent(
      new PointerEvent("pointermove", {
        bubbles: true,
        pointerType: "mouse",
        clientX: rect.left + 2,
        clientY: rect.top + 2,
      }),
    );
    await until(() => section.querySelector('[aria-haspopup="menu"]'));
    section.querySelector('[aria-haspopup="menu"]').dispatchEvent(
      new PointerEvent("pointerover", {
        bubbles: true,
        pointerType: "mouse",
      }),
    );
    await until(() => document.querySelector(".writing-block-menu"));
    menuItem(phase === "image-move-up" ? "上移" : "下移").click();
    await until(() => !document.querySelector(".writing-block-menu"));
    await until(
      () => document.querySelector(".notes-save").dataset.saveState === "saved",
    );
    const expected =
      phase === "image-move-up"
        ? "A1|A2|image|A3|B1|B2|B3"
        : "A1|A2|A3|B1|image|B2|B3";
    assert(
      (await imageOrder()) === expected,
      "Image crossed an entire Markdown record instead of one visible block: " +
        (await imageOrder()),
    );
    assert(
      document.activeElement === document.body,
      "Menu did not leave body focus for native undo regression",
    );
    return;
  }
  if (phase === "image-move-undone" || phase === "image-move-redone") {
    await until(
      () => document.querySelector(".notes-save").dataset.saveState === "saved",
    );
    assert(
      (await imageOrder()) ===
        (phase === "image-move-undone"
          ? "A1|A2|A3|image|B1|B2|B3"
          : "A1|A2|image|A3|B1|B2|B3"),
      "Native undo/redo did not restore the atomic image move: " +
        (await imageOrder()),
    );
    return;
  }
  if (phase === "image-lightbox-open") {
    const thumbnail = document.querySelector(".asset-image-open img");
    const button = document.querySelector(".asset-image-open");
    assert(
      thumbnail.getBoundingClientRect().width <= thumbnail.naturalWidth + 1,
      "Small inline image is enlarged beyond its original size",
    );
    assert(
      getComputedStyle(button).paddingTop === "0px" &&
        getComputedStyle(button).backgroundColor === "rgba(0, 0, 0, 0)",
      "Inline image inherits ordinary button padding or background",
    );
    // Closing the large preview restores the selected image. Start each
    // viewport check with the same unselected thumbnail.
    if (button.getAttribute("aria-pressed") === "true") {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      await until(() => button.getAttribute("aria-pressed") === "false");
    }
    window.canvasFixture.imagePreviewBefore = JSON.stringify(await saved());
    button.click();
    await until(() => document.querySelector(".writing-image-toolbar"));
    assertActionBar(document.querySelector(".writing-image-toolbar"));
    assert(!document.querySelector(".asset-image-lightbox"), "First click opened preview");
    button.click();
    await until(
      () => document.querySelector(".asset-image-lightbox img")?.complete,
    );
    const large = document.querySelector(".asset-image-lightbox img"),
      rect = large.getBoundingClientRect();
    assert(
      large.src === document.querySelector(".asset-image-open img").src &&
        large.naturalWidth > 0,
      "Lightbox does not use the verified original",
    );
    assert(
      rect.width <= innerWidth && rect.height <= innerHeight,
      "Large image escaped viewport",
    );
    return;
  }
  if (phase === "image-lightbox-closed") {
    await until(() => !document.querySelector(".asset-image-lightbox"));
    await until(() =>
      document.activeElement?.classList.contains("asset-image-open"),
    );
    assert(
      JSON.stringify(await saved()) === window.canvasFixture.imagePreviewBefore,
      "Preview changed document content",
    );
    return;
  }
  if (phase === "image-move-restore") {
    const original = window.canvasFixture.imageOriginal;
    original.revision = (await saved()).revision;
    await replaceDocument(
      original,
      original.notes.find((n) => n.title === "Transformer").id,
    );
    return {
      imageCaptionFocus: true,
      imageAdjacentMoves: true,
      imageMoveNativeUndoRedo: true,
      imageLightbox: true,
    };
  }
  const noteRow = (id) =>
    [...document.querySelectorAll("[data-note-row]")].find(
      (row) => row.dataset.noteRow === id,
    );
  if (phase === "trash-prepare") {
    document.querySelector('[aria-label="新建文稿"]').click();
    await until(() => title()?.value === "未命名文稿");
    input(title(), "恢复测试");
    const id = new URLSearchParams(location.hash.split("?")[1]).get("note");
    await until(async () =>
      (await saved())?.notes.some((n) => n.id === id && n.title === "恢复测试"),
    );
    const remove = async () => {
      noteRow(id)
        .querySelector(".notes-row-menu")
        .dispatchEvent(
          new PointerEvent("pointerdown", {
            bubbles: true,
            button: 0,
            pointerType: "mouse",
          }),
        );
      await until(() => menuItem("删除文稿"));
      menuItem("删除文稿").click();
      await until(() =>
        document.querySelector(".note-deleted-toast .toast-undo"),
      );
    };
    await remove();
    document.querySelector(".note-deleted-toast .toast-undo").click();
    await until(() => !document.querySelector(".note-deleted-toast"));
    await until(async () => (await saved()).notes.some((n) => n.id === id));
    await remove();
    return id;
  }
  if (phase === "trash-reopen") {
    assert(
      !document.querySelector(".note-deleted-toast"),
      "Expired toast reappeared after reopening",
    );
    assert(
      !document.querySelector(".notes-trash-link"),
      "Trash is still in the document sidebar",
    );
    location.hash = "/settings";
    await until(() =>
      document.querySelector('.settings-nav-link[href="#/settings/trash"]'),
    );
    document
      .querySelector('.settings-nav-link[href="#/settings/trash"]')
      .click();
    await until(() => document.querySelector(".settings-trash li button"));
    const search = document.querySelector(
      'input[aria-label="搜索已删除的文稿"]',
    );
    input(search, "没有匹配项");
    await until(
      () =>
        document.querySelector(".settings-trash [role=status]")?.textContent ===
        "没有匹配的文稿",
    );
    input(search, "恢复");
    await until(() => document.querySelector(".settings-trash li"));
    const restore = document.querySelector(
      'button[aria-label="恢复「恢复测试」"]',
    );
    assert(restore, "Trash did not persist the note after reload");
    restore.click();
    await until(async () =>
      (await saved()).notes.some((n) => n.title === "恢复测试"),
    );
    assert(
      (await repo.listTrash()).length === 0,
      "Restored note remained in Trash",
    );
    location.hash = "/notes";
    await until(() => title());
    return true;
  }
  if (phase === "trash-stack") {
    const ids = [];
    for (const name of ["先删除", "再删除"]) {
      document.querySelector('[aria-label="新建文稿"]').click();
      await until(() => title()?.value === "未命名文稿");
      input(title(), name);
      const id = new URLSearchParams(location.hash.split("?")[1]).get("note");
      await until(async () =>
        (await saved()).notes.some((n) => n.id === id && n.title === name),
      );
      ids.push(id);
    }
    // Hold a real writer transaction so neither deletion can finish before we check its UI.
    const db = await new Promise((resolve, reject) => {
      const open = indexedDB.open("nomi.canvas.v1");
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    let hold = true;
    const store = db
      .transaction("documents", "readwrite")
      .objectStore("documents");
    const keepOpen = () => {
      if (hold) store.get("test-write-gate").onsuccess = keepOpen;
    };
    keepOpen();
    const toasts = () => [...document.querySelectorAll(".note-deleted-toast")];
    try {
      input(title(), "再删除 · 最新草稿");
      for (const [i, id] of ids.entries()) {
        noteRow(id)
          .querySelector(".notes-row-menu")
          .dispatchEvent(
            new PointerEvent("pointerdown", {
              bubbles: true,
              button: 0,
              pointerType: "mouse",
            }),
          );
        await until(() => menuItem("删除文稿"));
        menuItem("删除文稿").click();
        await until(() => toasts().length === i + 1 && !noteRow(id));
      }
      const [first, second] = toasts();
      assert(
        first.textContent.includes("先删除") &&
          second.textContent.includes("再删除"),
        "Toasts lost their note identities",
      );
      assert(
        first.getBoundingClientRect().bottom <=
          second.getBoundingClientRect().top + 1,
        "Deletion toasts overlap",
      );
      assert(
        first.textContent.includes("已移入回收站") && !title()?.value.includes("最新草稿"),
        "Local deletion should take effect before disk writes finish",
      );
      first.querySelector(".toast-undo").click();
      await until(() => noteRow(ids[0]) && !noteRow(ids[1]));
    } finally {
      hold = false;
      db.close();
    }
    await until(async () => {
      const entries = await repo.listTrash();
      return (
        entries.length === 1 &&
        entries[0].id === ids[1] &&
        entries[0].title === "再删除 · 最新草稿" &&
        (await saved()).notes.some((n) => n.id === ids[0])
      );
    });
    await until(
      () => toasts().length === 1 && toasts()[0].textContent.includes("再删除"),
    );
    toasts()[0].querySelector(".toast-undo").click();
    await until(async () => !(await repo.listTrash()).length);
    await until(() => !toasts().length);
    return;
  }
  if (phase === "hierarchy-prepare") {
    document.querySelector('[aria-label="新建文稿"]').click();
    await until(() => title()?.value === "未命名文稿");
    input(title(), "层级回归");
    await wait(30);
    const rootId = new URLSearchParams(location.hash.split("?")[1]).get("note");
    noteRow(rootId).querySelector(".notes-row-add").click();
    await until(() => title()?.value === "未命名文稿");
    input(title(), "子页回归");
    await wait(30);
    const childId = new URLSearchParams(location.hash.split("?")[1]).get(
      "note",
    );
    noteRow(childId).querySelector(".notes-row-add").click();
    await until(() => title()?.value === "未命名文稿");
    input(title(), "叶页回归");
    await wait(30);
    const leafId = new URLSearchParams(location.hash.split("?")[1]).get("note");
    window.canvasFixture.hierarchyIds = { rootId, childId, leafId };
    await until(() => noteRow(leafId));
    assert(
      noteRow(rootId).getAttribute("aria-level") === "1" &&
        noteRow(childId).getAttribute("aria-level") === "2" &&
        noteRow(leafId).getAttribute("aria-level") === "3",
      "Nested documents lost tree depth",
    );
    assert(
      [...document.querySelectorAll(".notes-breadcrumb button:not([aria-current])")]
        .map((b) => b.textContent)
        .join("|") === "层级回归|子页回归",
      "Child breadcrumb missing",
    );
    document.querySelector(".notes-breadcrumb button:not([aria-current])").click();
    await until(() => title()?.value === "层级回归");
    assert(
      !document.querySelector(".note-collection"),
      "Parent page appended a collection",
    );
    noteRow(rootId).querySelector(".notes-row-toggle").click();
    await until(() => !noteRow(childId));
    noteRow(rootId).querySelector(".notes-row-toggle").click();
    await until(() => noteRow(childId));
    document.querySelector('button[aria-label="搜索文稿"]').click();
    await until(() =>
      document.activeElement?.matches(".workspace-search-input"),
    );
    input(document.activeElement, "叶页回归");
    await until(
      () =>
        document.querySelectorAll(".search-results [role=option]").length === 1,
    );
    const result = document.querySelector(".search-results [role=option]");
    assert(
      result.textContent.includes("子页回归"),
      "Missing parent in search result",
    );
    result.click();
    await until(
      () =>
        title()?.value === "叶页回归" &&
        !document.querySelector(".workspace-search-dialog"),
    );
    noteRow(childId)
      .querySelector(".notes-row-menu")
      .dispatchEvent(
        new PointerEvent("pointerdown", {
          bubbles: true,
          button: 0,
          pointerType: "mouse",
        }),
      );
    await until(() => menuItem("移动到…"));
    menuItem("移动到…").click();
    await until(() => document.querySelector(".notes-move-dialog"));
    assert(
      ![...document.querySelectorAll(".notes-move-targets button")].some(
        (b) =>
          b.textContent.includes("子页回归") ||
          b.textContent.includes("叶页回归"),
      ),
      "Move picker permits descendants",
    );
    [...document.querySelectorAll(".notes-move-targets button")]
      .find((b) => b.textContent === "观察与问题")
      .click();
    await until(() => !document.querySelector(".notes-move-dialog"));
    await until(
      () =>
        title()?.value === "子页回归" &&
        document.querySelector(".notes-save").dataset.saveState === "saved",
    );
    assert(
      (await saved()).notes.find((n) => n.id === childId).parentId ===
        "note.questions",
      "Move did not update semantic parent",
    );
    return;
  }
  if (phase === "hierarchy-move-undone" || phase === "hierarchy-move-redone") {
    const { rootId, childId, leafId } = window.canvasFixture.hierarchyIds;
    await until(
      async () =>
        (await saved()).notes.find((n) => n.id === childId)?.parentId ===
        (phase === "hierarchy-move-undone" ? rootId : "note.questions"),
    );
    assert(
      (await saved()).notes.find((n) => n.id === leafId).parentId === childId,
      "Moving parent detached its descendants",
    );
    return;
  }
  if (phase === "hierarchy-delete" || phase === "hierarchy-delete-open") {
    const { childId, leafId } = window.canvasFixture.hierarchyIds;
    const remove = async (fromContextMenu = false) => {
      const row = noteRow(childId);
      if (fromContextMenu) {
        const rect = row.getBoundingClientRect();
        row.dispatchEvent(new MouseEvent("contextmenu", {
          bubbles: true,
          button: 2,
          clientX: rect.left + 10,
          clientY: rect.top + 10,
        }));
      } else {
        row.querySelector(".notes-row-menu").dispatchEvent(new PointerEvent("pointerdown", {
          bubbles: true, button: 0, pointerType: "mouse",
        }));
      }
      await until(() => menuItem("删除文稿"));
      menuItem("删除文稿").click();
      await until(() => document.querySelector('[role="dialog"]'));
    };
    const assertClickable = (element, offsetX) => {
      const rect = element.getBoundingClientRect();
      const hit = document.elementFromPoint(
        rect.left + (offsetX ?? rect.width / 2), rect.top + rect.height / 2,
      );
      assert(element.contains(hit), `Blocked click on ${element.className}: hit ${hit?.tagName}.${hit?.className}, body pointer-events=${document.body.style.pointerEvents}`);
    };
    const revision = (await saved()).revision;
    if (!document.querySelector(".note-trash-dialog")) await remove();
    if (phase === "hierarchy-delete-open") return;
    await until(() => document.activeElement?.matches(".note-trash-cancel"));
    assert(
      document
        .querySelector('[role="dialog"]')
        .textContent.includes("1 篇子文稿"),
      "Parent deletion does not explain its scope",
    );
    [...document.querySelectorAll('[role="dialog"] button')]
      .find((b) => b.textContent === "取消")
      .click();
    await until(() => !document.querySelector('[role="dialog"]'));
    assert(
      (await saved()).revision === revision,
      "Cancel deletion modified the document",
    );
    assertClickable(noteRow(childId).querySelector(".notes-list-select"));
    await remove(true);
    [...document.querySelectorAll('[role="dialog"] button')]
      .find((b) => b.textContent === "移入回收站")
      .click();
    await until(
      async () =>
        !(await saved()).notes.some((n) => n.id === childId || n.id === leafId),
    );
    await until(() => !document.querySelector(".note-trash-dialog"));
    assertClickable(document.querySelector(".toast-undo"));
    assertClickable(document.querySelector(".notes-list-row[data-selected] .notes-list-select"));
    // The centered toast overlaps part of the title while entering. Hit
    // the start of its text to test that the dialog released pointer input.
    assertClickable(title(), 12);
    return;
  }
  if (phase === "post-delete-click-target") {
    const row = document.querySelector(".notes-list-row:not([data-selected]) .notes-list-select");
    row.scrollIntoView({ block: "nearest" });
    const rect = row.getBoundingClientRect();
    return {
      id: row.closest("[data-note-row]").dataset.noteRow,
      x: Math.round(rect.left + rect.width / 2),
      y: Math.round(rect.top + rect.height / 2),
    };
  }
  if (phase === "hierarchy-restore-trash") {
    await until(() => document.querySelector(".note-deleted-toast"));
    const toast = document.querySelector(".note-deleted-toast");
    const rect = toast.getBoundingClientRect();
    assert(
      Math.abs(rect.left + rect.width / 2 - innerWidth / 2) < 2,
      "Deletion toast is not centered",
    );
    toast.querySelector("button").click();
    await until(() => document.querySelector(".settings-trash li button"));
    const row = [...document.querySelectorAll(".settings-trash li")].find(
      (item) => item.textContent.includes("含 1 篇子文稿"),
    );
    assert(row, "Deleted note and its child are missing from Trash");
    row.querySelector("button").click();
    await until(() => !document.querySelector(".settings-trash li"));
    location.hash = "/notes";
    await until(() => title());
    return;
  }
  if (phase === "trash-settings-view") {
    await until(() => document.querySelector(".note-deleted-toast button"));
    document.querySelector(".note-deleted-toast button").click();
    await until(() =>
      document.querySelector(".settings-trash li .trash-purge"),
    );
    return;
  }
  if (phase === "trash-purge") {
    document.querySelector(".settings-trash li .trash-purge").click();
    await until(() => document.querySelector(".trash-cancel"));
    assert(
      document
        .querySelector('[role="dialog"]')
        .textContent.includes("1 篇子文稿"),
      "Missing subtree scope",
    );
    document.querySelector(".trash-cancel").click();
    assert((await repo.listTrash()).length === 1, "Cancel purged the note");
    document.querySelector(".settings-trash li .trash-purge").click();
    await until(() =>
      document.querySelector(".trash-confirm-actions .trash-purge"),
    );
    document.querySelector(".trash-confirm-actions .trash-purge").click();
    await until(
      () =>
        document.querySelector(".settings-trash [role=status]")?.textContent ===
        "回收站为空",
    );
    assert((await repo.listTrash()).length === 0, "Purge did not persist");
    return;
  }
  if (phase === "hierarchy-restored-width-target") {
    document.documentElement.dataset.theme = "light";
    const { childId, leafId } = window.canvasFixture.hierarchyIds;
    await until(
      async () =>
        (await saved()).notes.some((n) => n.id === childId) &&
        (await saved()).notes.some((n) => n.id === leafId),
    );
    const divider = document.querySelector(".notes-library-resizer"),
      rect = divider.getBoundingClientRect();
    window.canvasFixture.widthBefore = Number(
      divider.getAttribute("aria-valuenow"),
    );
    window.canvasFixture.widthEvents = [];
    for (const type of [
      "pointerdown",
      "pointermove",
      "pointerup",
      "lostpointercapture",
    ])
      divider.addEventListener(type, (event) =>
        window.canvasFixture.widthEvents.push([
          type,
          event.clientX,
          event.buttons,
        ]),
      );
    window.canvasFixture.widthRevision = (await saved()).revision;
    return {
      x: Math.round(rect.left + rect.width / 2),
      y: Math.round(rect.top + 100),
    };
  }
  if (phase === "hierarchy-divider-active") {
    const divider = document.querySelector(".notes-library-resizer");
    await until(() => divider.matches(":hover"));
    assert(
      getComputedStyle(divider, "::after").backgroundColor === "rgba(0, 0, 0, 0)" &&
        getComputedStyle(divider).cursor === "col-resize",
      "Pointer interaction must keep the sidebar seam neutral and resizable",
    );
    return;
  }
  if (phase === "hierarchy-width-in-progress") {
    await until(
      () =>
        Number(
          localStorage.getItem("nomi:notes:local-device:library-width"),
        ) ===
        window.canvasFixture.widthBefore + 90,
    );
    assert(
      (await saved()).revision === window.canvasFixture.widthRevision,
      "In-progress view resize changed document content",
    );
    return;
  }
  if (phase === "hierarchy-width-result") {
    const divider = document.querySelector(".notes-library-resizer");
    await until(
      () => !document.querySelector(".notes-workspace").dataset.resizing,
    );
    await until(
      () =>
        getComputedStyle(divider, "::after").backgroundColor ===
        "rgba(0, 0, 0, 0)",
    );
    assert(
      Number(divider.getAttribute("aria-valuenow")) ===
        window.canvasFixture.widthBefore + 90,
      "Native sidebar drag did not follow pointer: " +
        JSON.stringify({
          before: window.canvasFixture.widthBefore,
          after: divider.getAttribute("aria-valuenow"),
          resizing: document.querySelector(".notes-workspace").dataset.resizing,
          events: window.canvasFixture.widthEvents,
        }),
    );
    assert(
      Number(localStorage.getItem("nomi:notes:local-device:library-width")) ===
        window.canvasFixture.widthBefore + 90,
      "Sidebar width was not saved",
    );
    assert(
      (await saved()).revision === window.canvasFixture.widthRevision,
      "View resizing wrote content history",
    );
    return {
      nestedPages: true,
      hierarchicalSearch: true,
      parentMoveUndoRedo: true,
      subtreeDeleteUndo: true,
      nativeSidebarResize: true,
    };
  }
  if (phase === "tree-drag-prepare") {
    // The end-drop and autoscroll cases need the fixture at the bottom.
    const a = "drag.a",
      b = "drag.b",
      child = "drag.child",
      leaf = "drag.leaf",
      peer = "drag.peer";
    const next = await saved();
    next.notes.push(
      { id: a, title: "拖动源文稿", blocks: [] },
      { id: child, title: "拖动子文稿", parentId: a, blocks: [] },
      { id: leaf, title: "拖动叶文稿", parentId: child, blocks: [] },
      { id: peer, title: "拖动同级文稿 C", parentId: a, blocks: [] },
      { id: b, title: "拖动目标文稿", blocks: [] },
    );
    await replaceDocument(next, leaf);
    await until(() => noteRow(leaf));
    noteRow(b).querySelector(".notes-list-select").click();
    await until(() => title()?.value === "拖动目标文稿");
    window.canvasFixture.treeDragIds = { a, b, child, leaf, peer };
    title().blur();
    document.getElementById("main-content").focus();
    await until(
      () => document.querySelector(".notes-save").dataset.saveState === "saved",
    );
    window.canvasFixture.treeDragBlocks = JSON.stringify(
      (await saved()).blocks,
    );
    return;
  }
  if (phase.startsWith("tree-drag-points-")) {
    const kind = phase.slice("tree-drag-points-".length);
    const { a, b, child, leaf, peer } = window.canvasFixture.treeDragIds;
    const tree = document.querySelector(".notes-library nav");
    if (kind === "expand") {
      noteRow(a).querySelector(".notes-row-toggle").click();
      await until(() => noteRow(a).getAttribute("aria-expanded") === "false");
    }
    tree.scrollTop = tree.scrollHeight;
    await wait(40);
    const boundary = kind.startsWith("boundary-");
    const source = boundary
      ? kind === "boundary-external"
        ? b
        : peer
      : kind === "invalid" || kind === "expand"
        ? b
        : a;
    const sourceRect = noteRow(source)
      .querySelector(".notes-list-select")
      .getBoundingClientRect();
    const bounds = tree.getBoundingClientRect();
    assert(
      sourceRect.top >= bounds.top && sourceRect.bottom <= bounds.bottom,
      "Drag source is offscreen",
    );
    const target = noteRow(
      boundary
        ? kind === "boundary-before"
          ? child
          : a
        : kind === "invalid"
          ? leaf
          : kind === "expand"
            ? a
            : b,
    ).getBoundingClientRect();
    let x = Math.round(target.left + 70),
      y = Math.round(target.top + target.height / 2);
    if (kind === "boundary-before") y = Math.round(target.top + 3);
    else if (boundary) y = Math.round(target.bottom - 3);
    if (["reorder", "cancel", "release-outside"].includes(kind))
      y = Math.round(target.top + 3);
    if (kind === "after" || kind === "noop") y = Math.round(target.bottom - 3);
    if (kind === "root") {
      const last = [...tree.querySelectorAll("[data-note-row]")]
        .at(-1)
        .getBoundingClientRect();
      y = Math.round(Math.min(bounds.bottom - 10, last.bottom + 15));
    }
    if (kind === "outside") x = Math.round(bounds.right + 100);
    if (kind === "scroll") y = Math.round(bounds.top + 5);
    window.canvasFixture.treeDragRevision = (await saved()).revision;
    window.canvasFixture.treeDragScroll = tree.scrollTop;
    window.canvasFixture.treeDragTarget = { x, y };
    return {
      from: {
        x: Math.round(sourceRect.left + 65),
        y: Math.round(sourceRect.top + sourceRect.height / 2),
      },
      to: { x, y },
    };
  }
  if (phase === "tree-drag-top") {
    const tree = document.querySelector(".notes-library nav");
    await until(() => tree.scrollTop === 0 && !tree.querySelector("[data-note-drop]"));
    // Canvas and the group header have scrolled back into view. Aim at
    // the first document, not at the top edge of the scroll viewport.
    const point = window.canvasFixture.treeDragTarget;
    point.y = Math.round(tree.querySelector("[data-note-row]").getBoundingClientRect().top + 4);
    return point;
  }
  if (phase.startsWith("tree-drag-preview-")) {
    const kind = phase.slice("tree-drag-preview-".length);
    const { x, y } = window.canvasFixture.treeDragTarget;
    await until(() => {
      const rect = document.querySelector(".notes-tree-drag-preview")?.getBoundingClientRect();
      return rect && Math.abs(rect.left + rect.width / 2 - x) < 1 &&
        Math.abs(rect.top + rect.height / 2 - y) < 1;
    });
    assert(
      (await saved()).revision === window.canvasFixture.treeDragRevision,
      "Drag preview wrote content",
    );
    const marker = document.querySelector("[data-note-drop], [data-root-drop]");
    if (["invalid", "noop", "outside"].includes(kind))
      assert(!marker, "Invalid/no-op target offers a drop");
    else if (kind === "expand")
      await until(
        () =>
          noteRow(window.canvasFixture.treeDragIds.a).getAttribute(
            "aria-expanded",
          ) === "true",
      );
    else if (kind === "scroll") {
      const tree = document.querySelector(".notes-library nav");
      assert(window.canvasFixture.treeDragScroll > 20, "Expected a scrollable tree");
      const first = tree.querySelector("[data-note-row]");
      await until(() => tree.scrollTop === 0 && first.dataset.noteDrop === "before");
      const line = getComputedStyle(first, "::after");
      const top = first.getBoundingClientRect().top + parseFloat(line.top);
      assert(
        top === tree.querySelector("#notes-tree").getBoundingClientRect().top && parseFloat(line.height) === 2,
        "First insertion line is clipped at the top of the tree",
      );
    } else assert(marker, "No tree drop feedback");
    if (kind === "nest") {
      // Holding still away from the edges must not keep measuring the tree.
      const tree = document.querySelector(".notes-library nav");
      const measure = tree.getBoundingClientRect.bind(tree);
      let reads = 0;
      tree.getBoundingClientRect = () => {
        reads++;
        return measure();
      };
      try {
        for (let i = 0; i < 6; i++) await new Promise(requestAnimationFrame);
        assert(reads < 3, "Idle tree drag kept measuring the list");
      } finally {
        delete tree.getBoundingClientRect;
      }
    }
    if (kind.startsWith("boundary-")) {
      const { a, child } = window.canvasFixture.treeDragIds;
      assert(
        marker.dataset.noteRow === (kind === "boundary-before" ? child : a),
        "Child-gap marker jumped to the subtree end",
      );
      assert(
        marker.dataset.noteDrop ===
          (kind === "boundary-before" ? "before" : "after"),
        "Child-gap marker is on the wrong edge",
      );
      assert(
        parseFloat(getComputedStyle(marker, "::after").left) ===
          parseFloat(getComputedStyle(noteRow(child)).paddingLeft) + 2,
        "Child-gap marker lost child indentation",
      );
    }
    return;
  }
  if (phase.startsWith("tree-drag-result-")) {
    const kind = phase.slice("tree-drag-result-".length);
    const { a, b, child, leaf, peer } = window.canvasFixture.treeDragIds;
    await until(
      () =>
        !document.querySelector(
          ".notes-tree-drag-preview, [data-note-drop], [data-note-dragging], [data-root-drop], [data-tree-dragging]",
        ) && !document.body.classList.contains("notes-tree-dragging"),
    );
    await until(
      () => document.querySelector(".notes-save").dataset.saveState === "saved",
    );
    const doc = await saved(),
      source = doc.notes.find((n) => n.id === a);
    assert(
      JSON.stringify(doc.blocks) === window.canvasFixture.treeDragBlocks,
      "Tree drag rewrote content",
    );
    assert(
      doc.notes.find((n) => n.id === child).parentId === a &&
        doc.notes.find((n) => n.id === leaf).parentId === child,
      "Tree drag broke descendants",
    );
    if (kind.startsWith("boundary-")) {
      const dragged = kind === "boundary-external" ? b : peer;
      assert(
        doc.revision === window.canvasFixture.treeDragRevision + 1,
        "Child-gap drop did not commit once",
      );
      assert(
        doc.notes.find((n) => n.id === dragged).parentId === a,
        "Child-gap drop used root instead of parent",
      );
      const children = doc.notes
        .filter((n) => n.parentId === a)
        .map((n) => n.id);
      assert(
        children[0] === dragged && children[1] === child,
        "Child-gap drop appended after C instead of before B",
      );
      return { expandedParentDrop: true };
    }
    if (
      ["invalid", "noop", "outside", "release-outside", "cancel", "expand", "scroll"].includes(
        kind,
      )
    ) {
      assert(
        doc.revision === window.canvasFixture.treeDragRevision,
        "Cancelled/no-op drag wrote history",
      );
    } else {
      assert(
        doc.revision === window.canvasFixture.treeDragRevision + 1,
        "Drop did not commit exactly once",
      );
      assert(
        source.parentId === (kind === "nest" ? b : undefined),
        "Drop committed the wrong parent",
      );
      const roots = doc.notes.filter((n) => !n.parentId).map((n) => n.id);
      if (kind === "reorder")
        assert(
          roots.indexOf(a) + 1 === roots.indexOf(b),
          "Before drop ignored sibling order",
        );
      if (kind === "after")
        assert(
          roots.indexOf(b) + 1 === roots.indexOf(a),
          "After drop ignored sibling order",
        );
      if (kind === "root")
        assert(roots.at(-1) === a, "Root end drop did not promote");
    }
    return {
      nativeNoteTreeDrag: true,
      noteDragSubtree: true,
      noteDragOrder: true,
      noteDragCancel: true,
    };
  }
  if (phase === "tree-drag-boundary-undone") {
    const { a, b, child, peer } = window.canvasFixture.treeDragIds;
    await until(async () => {
      const doc = await saved();
      return (
        doc.notes
          .filter((n) => n.parentId === a)
          .map((n) => n.id)
          .join("|") === [child, peer].join("|") &&
        !doc.notes.find((n) => n.id === b).parentId
      );
    });
    return;
  }
  if (phase === "tree-drag-undone" || phase === "tree-drag-redone") {
    const { a, b } = window.canvasFixture.treeDragIds;
    await until(
      async () =>
        (await saved()).notes.find((n) => n.id === a)?.parentId ===
        (phase === "tree-drag-redone" ? b : undefined),
    );
    return;
  }
  const revealRow = () => noteRow(window.canvasFixture.titleRevealId);
  if (phase === "title-reveal-prepare") {
    document.querySelector('[aria-label="新建文稿"]').click();
    await until(() => title()?.value === "未命名文稿");
    input(
      title(),
      "长标题完整阅读体验：学习、笔记、知识与交互块都可以放在自己的文稿树里——到这里完整结束",
    );
    await wait(40);
    window.canvasFixture.titleRevealId = new URLSearchParams(
      location.hash.split("?")[1],
    ).get("note");
    title().blur();
    document.getElementById("main-content").focus();
    await until(
      () => document.querySelector(".notes-save").dataset.saveState === "saved",
    );
    window.canvasFixture.titleRevealRevision = (await saved()).revision;
    revealRow().scrollIntoView({ block: "nearest" });
    return;
  }
  if (phase === "title-reveal-idle") {
    const row = revealRow(),
      viewport = row.querySelector(".notes-title-viewport"),
      tools = row.querySelector(".notes-row-actions");
    await until(
      () =>
        !row.dataset.actionsVisible && getComputedStyle(tools).opacity === "0",
    );
    assert(
      getComputedStyle(tools).position === "absolute" &&
        getComputedStyle(tools).pointerEvents === "none",
      "Hidden row actions reserve layout or intercept the title",
    );
    assert(
      row.getBoundingClientRect().right -
        viewport.getBoundingClientRect().right <
        8,
      "Idle title still reserves trailing action space",
    );
    assert(
      !row.querySelector(".notes-title-text").getAnimations().length,
      "Idle row title is moving",
    );
    window.canvasFixture.titleIdleWidth = viewport.clientWidth;
    const rect = row.getBoundingClientRect();
    return {
      x: Math.round(rect.left + 55),
      y: Math.round(rect.top + rect.height / 2),
    };
  }
  if (phase === "title-reveal-hover") {
    const row = revealRow(),
      label = row.querySelector(".notes-title-text");
    await until(
      () => row.dataset.actionsVisible && label.getAnimations().length,
    );
    assert(
      row.querySelector(".notes-title-viewport").clientWidth ===
        window.canvasFixture.titleIdleWidth,
      "Hover causes title layout to jump",
    );
    await until(
      () =>
        getComputedStyle(row.querySelector(".notes-row-actions")).opacity ===
        "1",
    );
    const animation = label.getAnimations()[0],
      timing = animation.effect.getTiming();
    assert(
      timing.iterations === 1 && timing.fill === "forwards",
      "Title animation repeats or snaps back",
    );
    return;
  }
  if (phase === "title-reveal-end") {
    const row = revealRow(),
      label = row.querySelector(".notes-title-text"),
      frame = row.querySelector(".notes-title-viewport");
    label.getAnimations()[0].finish();
    await until(() => frame.dataset.scrolledEnd === "true");
    const tail = document.createRange();
    tail.selectNodeContents(label);
    tail.setStart(label.firstChild, label.textContent.length - 1);
    assert(
      tail.getBoundingClientRect().right <=
        row.querySelector(".notes-row-actions").getBoundingClientRect().left -
          2,
      "End of title is covered by action buttons",
    );
    const left = label.getBoundingClientRect().left;
    await wait(120);
    assert(
      Math.abs(label.getBoundingClientRect().left - left) < 0.1,
      "Title does not remain stopped at its tail",
    );
    assert(
      (await saved()).revision === window.canvasFixture.titleRevealRevision,
      "Reading a title changed document content",
    );
    return;
  }
  if (phase === "title-reveal-reduced") {
    const row = revealRow(),
      label = row.querySelector(".notes-title-text"),
      frame = row.querySelector(".notes-title-viewport");
    await until(
      () => !label.getAnimations().length && frame.title === label.textContent,
    );
    return;
  }
  if (phase === "title-reveal-reset") {
    const row = revealRow(),
      label = row.querySelector(".notes-title-text"),
      frame = row.querySelector(".notes-title-viewport");
    await until(
      () => !row.dataset.actionsVisible && !label.getAnimations().length,
    );
    assert(
      !frame.dataset.scrolledEnd &&
        Math.abs(
          label.getBoundingClientRect().left -
            frame.getBoundingClientRect().left,
        ) < 1,
      "Leaving the row did not restore the title start",
    );
    return {
      overlayRowActions: true,
      titleRevealOnce: true,
      titleTailUncovered: true,
      titleRevealReset: true,
    };
  }
  if (phase === "dogfood-title-prepare") {
    document.querySelector('button[aria-label="搜索文稿"]').click();
    await until(() =>
      document.activeElement?.matches(".workspace-search-input"),
    );
    input(document.activeElement, "no-matching-note-dogfood");
    await until(() => document.querySelector(".search-empty"));
    document.activeElement.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
    await until(() => !document.querySelector(".workspace-search-dialog"));
    document.querySelector('[aria-label="新建文稿"]').click();
    await until(() => title()?.value === "未命名文稿");
    input(title(), "实际写作回归");
    await wait(30);
    const editor = document.querySelector(".tiptap");
    assert(
      editor.getBoundingClientRect().height < 60,
      "A short text fragment reserves a large blank canvas",
    );
    title().focus();
    title().dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Enter",
        isComposing: true,
        bubbles: true,
        cancelable: true,
      }),
    );
    assert(
      document.activeElement === title(),
      "IME confirmation moved focus out of the title",
    );
    return;
  }
  if (phase === "dogfood-title-result") {
    await until(() => document.activeElement?.matches(".tiptap"));
    assert(
      !document.querySelector(".tiptap").textContent,
      "Title Enter inserted content into the body",
    );
    const editor = document.querySelector(".tiptap");
    const transfer = new DataTransfer();
    transfer.setData(
      "text/html",
      "<p>第一段原始文字</p><p>第二段保持不变</p><ul><li><p>阅读</p></li><li><p>验证</p><ul><li><p>原始记录</p></li></ul></li></ul>",
    );
    editor.dispatchEvent(
      new ClipboardEvent("paste", {
        bubbles: true,
        cancelable: true,
        clipboardData: transfer,
      }),
    );
    await until(() => editor.querySelectorAll("li").length === 3);
    for (const p of editor.querySelectorAll("li > p"))
      assert(
        getComputedStyle(p).marginBottom === "0px",
        "List paragraphs retain full prose spacing",
      );
    await wait(50);
    editor.focus();
    const node = editor.firstElementChild.firstChild;
    const range = document.createRange();
    range.setStart(node, 3);
    range.setEnd(node, 5);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    document.dispatchEvent(new Event("selectionchange"));
    await wait(30);
    assert(
      window.getSelection()?.toString() === "原始",
      "Replacement setup lost its selection",
    );
    return;
  }
  if (phase === "dogfood-replaced") {
    await until(
      () =>
        document.querySelector(".tiptap p").textContent === "第一段替换文字",
    );
    return;
  }
  if (phase === "dogfood-undo-selection") {
    await until(
      () =>
        document.querySelector(".tiptap p").textContent === "第一段原始文字",
    );
    await until(() => window.getSelection()?.toString() === "原始");
    assert(
      document.activeElement?.matches(".tiptap"),
      "Undo lost editor focus",
    );
    return;
  }
  if (phase === "dogfood-redo-selection") {
    await until(
      () =>
        document.querySelector(".tiptap p").textContent === "第一段替换文字",
    );
    const selection = window.getSelection();
    assert(
      selection.isCollapsed &&
        selection.anchorNode ===
          document.querySelector(".tiptap p").firstChild &&
        selection.anchorOffset === 5,
      "Redo caret moved to the end of the document",
    );
    return;
  }
  if (phase === "dogfood-continued") {
    await until(
      () => document.querySelector(".tiptap p").textContent === "第一段续文字",
    );
    assert(
      document.querySelectorAll(".tiptap p")[1].textContent ===
        "第二段保持不变",
      "Continued typing changed a different block",
    );
    return {
      titleEnterFocus: true,
      newNoteClearsSearch: true,
      compactWritingLayout: true,
      undoRedoCaret: true,
    };
  }
  if (phase === "quiet-input-prepare") {
    document.querySelector('[aria-label="新建文稿"]').click();
    await until(() => title()?.value === "未命名文稿");
    input(title(), "安静输入回归");
    await wait(30);
    const editor = document.querySelector(".tiptap");
    editor.focus();
    const rect = editor.firstElementChild.getBoundingClientRect();
    return { x: Math.round(rect.left + 60), y: Math.round(rect.top + 12) };
  }
  if (phase === "quiet-plus-target") {
    await until(() =>
      document.querySelector('.writing-block-gutter [aria-label="添加内容"]'),
    );
    const rect = document
      .querySelector('.writing-block-gutter [aria-label="添加内容"]')
      .getBoundingClientRect();
    const point = {
      x: Math.round(rect.left + rect.width / 2),
      y: Math.round(rect.top + rect.height / 2),
    };
    assert(
      document
        .elementFromPoint(point.x, point.y)
        ?.closest('[aria-label="添加内容"]'),
      "Quiet plus pointer target is covered or outside the viewport: " +
        JSON.stringify(point),
    );
    return point;
  }
  if (phase === "quiet-plus-hover") {
    await until(() => document.querySelector(".writing-block-menu"));
    const button = document.querySelector(
      '.writing-block-gutter [aria-label="添加内容"]',
    );
    const style = getComputedStyle(button);
    assert(
      style.borderTopWidth === "0px" &&
        style.outlineStyle === "none" &&
        style.boxShadow === "none" &&
        getComputedStyle(button.parentElement).boxShadow === "none",
      "Empty-line plus still draws a border",
    );
    return true;
  }
  if (phase === "quiet-input-hidden" || phase === "quiet-delete-hidden") {
    const empty = phase === "quiet-delete-hidden";
    await until(
      () =>
        document.querySelector(".tiptap").textContent === (empty ? "" : "静"),
    );
    await wait(200);
    assert(
      !document.querySelector(".writing-block-gutter,.writing-block-menu"),
      "Typing/deleting left block tools visible before pointer movement",
    );
    assert(
      document.activeElement.matches(".tiptap"),
      "Hiding tools stole the writing focus",
    );
    return true;
  }
  if (phase === "quiet-pointer-restored") {
    await until(() => {
      const button = document.querySelector(
        '.writing-block-gutter [aria-label="添加内容"]',
      );
      return button && getComputedStyle(button.parentElement).opacity === "1";
    });
    const button = document.querySelector(
      '.writing-block-gutter [aria-label="添加内容"]',
    );
    assert(
      button && getComputedStyle(button.parentElement).opacity === "1",
      "Pointer movement did not restore the empty-line plus",
    );
    const editor = document.querySelector(".tiptap");
    const transfer = new DataTransfer();
    transfer.setData("text/html", "<p>第一行</p><p>第二行</p>");
    editor.dispatchEvent(
      new ClipboardEvent("paste", {
        bubbles: true,
        cancelable: true,
        clipboardData: transfer,
      }),
    );
    await until(() => editor.children.length === 2);
    const range = document.createRange();
    range.selectNodeContents(editor.firstElementChild);
    range.collapse(true);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    const rect = editor.lastElementChild.getBoundingClientRect();
    return { x: Math.round(rect.left + 30), y: Math.round(rect.top + 10) };
  }
  if (phase === "quiet-row-restored") {
    const editor = document.querySelector(".tiptap"),
      gutter = editor
        .closest(".writing-rich-frame")
        .querySelector(".writing-block-gutter");
    assert(
      gutter &&
        getComputedStyle(gutter).opacity === "1" &&
        Math.abs(centerY(gutter) - centerY(editor.lastElementChild)) < 1,
      "Restored gutter followed the caret instead of the hovered row",
    );
    return { quietTypingTools: true, borderlessEmptyPlus: true };
  }
  if (phase === "selection-edge-prepare") {
    document.querySelector('[aria-label="新建文稿"]').click();
    await until(() => title()?.value === "未命名文稿");
    input(title(), "左侧框选回归");
    await wait(25);
    const editor = document.querySelector(".tiptap");
    editor.focus();
    const transfer = new DataTransfer();
    transfer.setData(
      "text/html",
      "<p>Gutter selection starts here.</p><p>Across the second line.</p>",
    );
    editor.dispatchEvent(
      new ClipboardEvent("paste", {
        bubbles: true,
        cancelable: true,
        clipboardData: transfer,
      }),
    );
    await until(() => editor.children.length === 2);
    await until(
      () => document.querySelector(".notes-save").dataset.saveState === "saved",
    );
    window.edgeRevision = (await saved()).revision;

    const first = editor.firstElementChild.getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(editor.lastElementChild);
    const last = range.getBoundingClientRect();
    return {
      x: Math.round(first.left - 1),
      y: Math.round(
        first.top +
          parseFloat(getComputedStyle(editor.firstElementChild).lineHeight) / 2,
      ),
      toX: Math.round(last.right + 1),
      toY: Math.round(last.top + last.height / 2),
    };
  }
  if (phase === "selection-edge-result") {
    const value = window.getSelection().toString();
    assert(
      value.includes("Gutter selection starts here.") &&
        value.includes("Across the second line."),
      "Gutter drag did not select across paragraphs: " + value,
    );
    assert(
      (await saved()).revision === window.edgeRevision,
      "Selecting text modified the document",
    );
    return { gutterTextSelection: true };
  }
  if (phase === "hover-menu-open") {
    await until(() => document.querySelector(".writing-block-menu"));
    return true;
  }
  if (phase === "hover-menu-closed") {
    await until(() => !document.querySelector(".writing-block-menu"));
    await wait(300);
    assert(
      !document.querySelector(".writing-block-menu"),
      "Click-closed menu reopened while pointer stayed on the trigger",
    );
    return { hoverMenuClickClose: true };
  }
  if (phase === "clipboard-table-target") {
    find("表格输出回归").click();
    await until(() => title()?.value === "表格输出回归");
    await openBlockMenu();
    const rect = document
      .querySelector('[aria-label="复制表格文本"]')
      .getBoundingClientRect();
    return {
      x: Math.round(rect.left + rect.width / 2),
      y: Math.round(rect.top + rect.height / 2),
    };
  }
  if (phase === "clipboard-write-result") {
    await until(
      () =>
        document.querySelector('[aria-label="复制表格文本"]').dataset.copied,
    );
    return '名字\t备注\r\nA,B\t"说""你好"""\r\n多行\t"第一段\n第二段"';
  }
  if (phase === "clipboard-code-target") {
    const rect = document
      .querySelector('[aria-label="复制代码"]')
      .getBoundingClientRect();
    return {
      x: Math.round(rect.left + rect.width / 2),
      y: Math.round(rect.top + rect.height / 2),
    };
  }
  if (phase === "clipboard-code-result") {
    await until(
      () => document.querySelector('[aria-label="复制代码"]').dataset.copied,
    );
    return document.querySelector("pre code").textContent;
  }
  if (phase === "code-preview") {
    find("代码高亮回归").click();
    await until(() => title()?.value === "代码高亮回归");
    const block = document.querySelector(".writing-code-block");
    block.scrollIntoView({ block: "center" });
    const rect = block.getBoundingClientRect();
    return {
      x: Math.round(rect.left + rect.width / 2),
      y: Math.round(rect.top + rect.height / 2),
    };
  }
  if (phase === "code-hover-result") {
    await until(
      () =>
        getComputedStyle(document.querySelector(".code-copy")).opacity === "1",
    );
    assert(
      getComputedStyle(document.querySelector(".hljs-keyword")).color !==
        getComputedStyle(document.querySelector("pre code")).color,
      "Code tokens are not visually highlighted",
    );
    return { syntaxHighlight: true, codeHoverCopy: true };
  }
  if (phase === "asset-preview") {
    find("Transformer").click();
    await until(() => title()?.value === "Transformer");
    const caption = document.querySelector('[aria-label="图片说明"]');
    assert(
      caption.value === "图 1 · 注意力示意",
      "Image caption lost after reopening",
    );
    document.querySelector(".canvas-image").scrollIntoView({ block: "start" });
    return true;
  }
  if (phase === "pdf-preview") {
    await until(() => document.querySelector('.asset-pdf[aria-busy="false"]'));
    await until(
      () =>
        Math.abs(
          parseFloat(document.querySelector(".asset-pdf canvas").style.width) -
            document.querySelector(".asset-pdf").clientWidth,
        ) < 2,
    );
    await wait(40);
    document.querySelector(".asset-pdf").scrollIntoView({ block: "start" });
    document.querySelector(".asset-pdf").scrollTop = 0;
    await until(() => document.querySelector('.asset-pdf [data-page="1"] canvas[data-rendered]'));
    await wait(60);
    const page = document.querySelector(".asset-pdf canvas");
    const pixels = page
      .getContext("2d")
      .getImageData(0, 0, page.width, page.height).data;
    assert(
      pixels.some((value, index) => index % 4 === 0 && value < 120),
      "Resized PDF preview became blank",
    );
    return true;
  }
  if (phase === "math-preview") {
    find("Transformer").click();
    await until(() => title()?.value === "Transformer");
    const formula = document.querySelector('.tiptap [data-type="block-math"]');
    formula.scrollIntoView({ block: "center" });
    formula.click();
    await until(
      () =>
        document.querySelector('[aria-label="LaTeX 公式"]') ===
        document.activeElement,
    );
    return document.activeElement.value;
  }
  if (phase === "math-native-history") {
    const field = document.querySelector('[aria-label="LaTeX 公式"]');
    const formula = document.querySelector('.tiptap [data-type="block-math"]');
    assert(
      field === document.activeElement,
      "Formula history lost input focus",
    );
    assert(
      formula?.hasAttribute("data-math-editing"),
      "Formula history lost target highlight",
    );
    return { source: field.value, latex: formula.getAttribute("data-latex") };
  }
  if (phase === "math-native-result") {
    const formula = document.querySelector('.tiptap [data-type="block-math"]');
    await until(() => formula.getAttribute("data-latex").endsWith("+1"));
    assert(
      document.querySelector('[aria-label="LaTeX 公式"]') ===
        document.activeElement,
      "Live formula preview stole input focus",
    );
    assert(
      formula.dataset.mathAlign === "right",
      "Live formula editing lost alignment",
    );
    const popup = document
      .querySelector(".writing-math-popover")
      .getBoundingClientRect();
    assert(
      popup.left >= 0 &&
        popup.right <= innerWidth &&
        popup.top >= 0 &&
        popup.bottom <= innerHeight,
      "Formula popup escaped the viewport",
    );
    assert(
      !document.querySelector(".writing-math-popover small"),
      "Formula editor has redundant help text",
    );
    formula.click();
    await until(
      () =>
        !document.querySelector(".writing-math-popover") &&
        document.querySelector('[aria-label="公式样式"]'),
    );
    const currentFormula = document.querySelector(
      '.tiptap [data-type="block-math"]',
    );
    assert(
      getComputedStyle(currentFormula).backgroundColor === "rgba(0, 0, 0, 0)",
      "Formula selection highlights entire row",
    );
    // Narrow columns cap a long formula at the viewport and scroll its contents.
    const highlight = currentFormula.querySelector(".block-math-inner");
    const display = highlight.querySelector(".katex-display");
    const fits = highlight.getBoundingClientRect().width < currentFormula.getBoundingClientRect().width;
    assert(
      fits || (display.scrollWidth > display.clientWidth && getComputedStyle(display).overflowX === "auto"),
      "Formula highlight is not content-sized",
    );
    currentFormula.click();
    await until(
      () =>
        document.querySelector('[aria-label="LaTeX 公式"]') ===
        document.activeElement,
    );
    return { nativeFormulaInput: true };
  }
  if (phase === "math-outside-target") {
    const rect = document
      .querySelector(".library-home")
      .getBoundingClientRect();
    return {
      x: Math.round(rect.left + rect.width / 2),
      y: Math.round(rect.top + rect.height / 2),
    };
  }
  if (phase === "math-outside-result") {
    await until(() => !document.querySelector(".writing-math-popover"));
    assert(
      document
        .querySelector('.tiptap [data-type="block-math"]')
        .getAttribute("data-latex")
        .endsWith("+1"),
      "Clicking outside lost live formula changes",
    );
    return { formulaOutsideFinish: true };
  }
  if (phase === "table-output-preview") {
    find("表格输出回归").click();
    await until(() => title()?.value === "表格输出回归");
    const editor = document.querySelector(".tiptap");
    assert(
      editor.querySelector("td:last-child").textContent === '说"你好"' &&
        !editor.querySelector("table").textContent.includes("<br>"),
      "Table line breaks failed to reopen as rich content",
    );
    await openBlockMenu(editor);
    return true;
  }
  if (phase === "menu-pointer-prepare") {
    find("属性菜单锚点回归").click();
    await until(() => title()?.value === "属性菜单锚点回归");
    document.querySelector(".notes-scroll").scrollTop = 0;
    const editor = document.querySelector(".tiptap");
    window.menuOriginalContent = editor.innerHTML;
    const heading = editor.querySelector("h1").getBoundingClientRect();
    const item = editor.querySelector("ol > li").getBoundingClientRect();
    return {
      caretX: Math.round(heading.left + 10),
      caretY: Math.round(heading.top + 10),
      hoverX: Math.round(item.left + 10),
      hoverY: Math.round(item.top + 5),
    };
  }
  if (phase === "menu-pointer-target") {
    assert(
      document.hasFocus() && document.activeElement.matches(".tiptap"),
      "Properties regression requires Chromium focus in the editor",
    );
    assert(
      window.getSelection().anchorNode.parentElement.closest("h1"),
      "Caret must remain in the heading while hovering another block",
    );
    const trigger = document.querySelector(
      '.writing-block-gutter [aria-haspopup="menu"]',
    );
    assert(
      trigger.getAttribute("aria-label") === "编号列表属性",
      "Native hover did not target the list",
    );
    const rect = trigger.getBoundingClientRect();
    assert(
      trigger.draggable && trigger.querySelectorAll("svg").length === 2 &&
        trigger.parentElement.querySelectorAll("button").length === 1,
      "Block type and grip must share a single draggable menu button",
    );
    window.menuAnchorTop = rect.top;
    return {
      x: Math.round(rect.left + rect.width / 2),
      y: Math.round(rect.top + rect.height / 2),
    };
  }
  if (phase === "menu-pointer-result") {
    await wait(100);
    assert(
      location.hash.startsWith("#/notes"),
      "Opening properties unexpectedly navigated to Canvas",
    );
    const menu = document.querySelector(".writing-block-menu");
    assert(menu, "Native trigger click immediately selected a menu action");
    assert(
      menu.querySelector(".writing-menu-label").textContent === "编号列表",
      "Native menu focus changed the block to the old caret",
    );
    const trigger = document.querySelector(
      '.writing-block-gutter [aria-haspopup="menu"]',
    );
    assert(
      Math.abs(trigger.getBoundingClientRect().top - window.menuAnchorTop) < 1,
      "Native properties click moved the anchor",
    );
    const rect = menu.getBoundingClientRect();
    assert(
      rect.top >= 0 && rect.bottom <= innerHeight &&
        rect.left >= 0 && rect.right <= innerWidth,
      "Block menu escaped the viewport",
    );
    const handle = trigger.getBoundingClientRect();
    assert(
      handle.left >= rect.width + 13
        ? rect.right <= handle.left && menu.dataset.side === "left"
        : rect.left >= handle.right && menu.dataset.side === "right",
      "Block menu should prefer the left and flip when space is limited",
    );
    menuItem("在下方插入").focus();
    menuItem("在下方插入").dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "ArrowRight",
        bubbles: true,
        cancelable: true,
      }),
    );
    await until(() => document.querySelectorAll('[role="menu"]').length === 2);
    document.querySelector('.writing-add-menu [role="menuitem"]').focus();
    await wait(30);
    assert(
      trigger.getAttribute("aria-label") === "编号列表属性" &&
        Math.abs(trigger.getBoundingClientRect().top - window.menuAnchorTop) <
          1,
      "Submenu focus moved the properties anchor",
    );
    assert(
      document.querySelector(".tiptap").innerHTML ===
        window.menuOriginalContent,
      "Opening properties modified article content",
    );
    document.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
    document.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
    await until(() => !document.querySelector('[role="menu"]'));
    return { stableBlockMenu: true };
  }
  if (phase === "tail-prepare") {
    document.querySelector('[aria-label="新建文稿"]').click();
    await until(() => title()?.value === "未命名文稿");
    input(title(), "正文留白点击回归");
    await wait(30);
    const editor = document.querySelector(".tiptap");
    editor.focus();
    const data = new DataTransfer();
    data.setData("text/html", "<p>第一行</p><p>最后一行</p>");
    editor.dispatchEvent(
      new ClipboardEvent("paste", {
        bubbles: true,
        cancelable: true,
        clipboardData: data,
      }),
    );
    await until(
      () => document.querySelector(".notes-save").dataset.saveState === "saved",
    );
    title().focus();
    const pane = document
      .querySelector(".notes-scroll")
      .getBoundingClientRect();
    const body = editor.getBoundingClientRect();
    const y = Math.round(pane.bottom - 40);
    assert(y > body.bottom + 20, "Tail fixture is not outside the editor");
    window.tailRevision = (await saved()).revision;
    const points = [
      Math.round(body.left + 50),
      Math.round(pane.right - 15),
    ].map((x) => ({ x, y }));
    assert(
      points.every(
        ({ x, y }) =>
          getComputedStyle(document.elementFromPoint(x, y)).cursor === "text",
      ),
      "Blank writing area does not show text cursor",
    );
    return points;
  }
  if (phase === "tail-clicked") {
    const editor = document.querySelector(".tiptap");
    await until(() => document.activeElement === editor);
    const selection = window.getSelection();
    assert(
      selection.isCollapsed &&
        selection.anchorNode.textContent === "最后一行" &&
        selection.anchorOffset === 4,
      "Blank area did not place caret at the document end",
    );
    assert(
      editor.children.length === 2 &&
        (await saved()).revision === window.tailRevision,
      "Clicking blank space added content",
    );
    return true;
  }
  if (phase === "tail-typed") {
    await until(
      () =>
        document.querySelector(".tiptap").lastElementChild.textContent ===
        "最后一行继续输入",
    );
    assert(
      document.querySelector(".tiptap").children.length === 2,
      "Blank area typing added an unwanted paragraph",
    );
    return { blankAreaTyping: true };
  }
  if (phase === "notion-native-prepare") {
    document.querySelector('[aria-label="新建文稿"]').click();
    await until(() => title()?.value === "未命名文稿");
    input(title(), "Notion 原生粘贴隔离验证");
    const editor = document.querySelector(".tiptap");
    editor.focus();
    editor.addEventListener(
      "paste",
      (event) => {
        const type = [...event.clipboardData.types].find((type) =>
          /^text\/_notion-blocks-v3-/.test(type),
        );
        const data = JSON.parse(event.clipboardData.getData(type));
        const blocks = data.blocks.map(
          (entry) => entry.blockSubtree.block[entry.blockId].value,
        );
        window.notionNativeExpected = {
          blocks: blocks.length,
          blanks: blocks.filter(
            (block) =>
              block.type === "text" &&
              !(block.properties?.title ?? []).map((run) => run[0]).join(""),
          ).length,
        };
      },
      { once: true },
    );
    return true;
  }
  if (phase === "notion-native-result") {
    await until(() => window.notionNativeExpected);
    const expected = window.notionNativeExpected;
    const nodes = [...document.querySelector(".tiptap").children];
    const blocks = nodes.reduce(
      (count, node) =>
        count + (node.matches("ul,ol") ? node.children.length : 1),
      0,
    );
    const blanks = nodes.filter(
      (node) => node.tagName === "P" && !node.textContent,
    ).length;
    assert(
      expected.blanks > 0 &&
        blanks === expected.blanks &&
        blocks === expected.blocks,
      "Native Notion clipboard blank count mismatch: " +
        JSON.stringify({ expected, blocks, blanks }),
    );
    await until(
      () => document.querySelector(".notes-save").dataset.saveState === "saved",
    );
    return { nativeNotionClipboard: { blocks, blanks } };
  }
  if (phase === "selection-preview") {
    find("上下文写作验证").click();
    await until(() => title()?.value === "上下文写作验证");
    await wait(50);
    const editor = document.querySelector(".tiptap");
    editor.focus();
    const text = editor.querySelector("strong").firstChild;
    const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
    const first = walker.nextNode();
    const range = document.createRange();
    range.setStart(first, 0);
    range.setEnd(first, first.textContent.length);
    window.getSelection().removeAllRanges();
    window.getSelection().addRange(range);
    document.dispatchEvent(new Event("selectionchange"));
    await until(() => document.querySelector(".writing-selection-toolbar"));
    const toolbar = document.querySelector(".writing-selection-toolbar");
    assertActionBar(toolbar);
    const ai = toolbar.querySelector('[data-action="add-to-chat"]');
    assert(!ai || (!ai.textContent && ai.querySelector("svg") && ai.ariaLabel), "AI action must be icon-only");
    const original = editor.textContent;
    const next = editor.children[1]?.style.textAlign;
    for (const [index, value] of [[1, "center"], [2, "right"], [0, ""]]) {
      const menu = document.querySelector('.writing-selection-toolbar button[aria-haspopup="true"]');
      assert(menu, "Missing paragraph alignment");
      menu.click();
      await until(() => document.querySelector(".writing-alignment-menu"));
      document.querySelectorAll(".writing-alignment-menu button")[index].click();
      await until(() => editor.firstElementChild.style.textAlign === value);
      assert(editor.children[1]?.style.textAlign === next && editor.textContent === original,
        "Alignment modified another row or its text");
      await until(() => document.querySelector(".writing-selection-toolbar"));
    }
    return true;
  }
  if (phase === "outline-preview") {
    find("目录与表格预览").click();
    await until(() => title()?.value === "目录与表格预览");
    document.querySelector(".notes-scroll").scrollTop = 0;
    await until(() => document.querySelector(".writing-outline"));
    document.querySelector(".writing-outline").dispatchEvent(
      new PointerEvent("pointerover", {
        bubbles: true,
        pointerType: "mouse",
      }),
    );
    await until(() => document.querySelector(".writing-outline-panel"));
    checkTasks();
    return true;
  }
  if (phase === "outline-mobile") {
    checkTasks();
    const outline = document
      .querySelector(".writing-outline")
      .getBoundingClientRect();
    const pane = document
      .querySelector(".notes-scroll")
      .getBoundingClientRect();
    assert(
      outline.left >= pane.left &&
        outline.right <=
          document.querySelector(".tiptap").getBoundingClientRect().left &&
        Math.abs(
          pane.left -
            document
              .querySelector(".notes-writing-area")
              .getBoundingClientRect().left,
        ) < 1,
      "Mobile overlay outline reserved space or crossed the content margin",
    );
    return true;
  }
  if (phase === "empty-preview") {
    document.querySelector('[aria-label="新建文稿"]').click();
    await until(() => title()?.value === "未命名文稿");
    input(title(), "空行插入预览");
    await wait(50);
    await openBlockMenu();
    await until(
      () => document.querySelector(".notes-save").dataset.saveState === "saved",
    );
    return true;
  }
  if (phase === "pointer-prepare") {
    document.querySelector('[aria-label="新建文稿"]').click();
    await until(() => title()?.value === "未命名文稿");
    input(title(), "鼠标拖动验证");
    await wait(30);
    const editor = document.querySelector(".tiptap");
    editor.focus();
    const transfer = new DataTransfer();
    transfer.setData(
      "text/html",
      "<p>鼠标拖动第一段</p><p>保留第二段</p><p>保留第三段</p>",
    );
    editor.dispatchEvent(
      new ClipboardEvent("paste", {
        bubbles: true,
        cancelable: true,
        clipboardData: transfer,
      }),
    );
    await wait(50);
    document.querySelector(".notes-scroll").scrollTop = 0;
    const first = editor.firstElementChild.getBoundingClientRect();
    editor.firstElementChild.dispatchEvent(
      new PointerEvent("pointermove", {
        bubbles: true,
        clientX: first.left + 10,
        clientY: first.top + 5,
      }),
    );
    await wait(50);
    const handle = editor
        .closest(".writing-rich-frame")
        .querySelector("[draggable]")
        .getBoundingClientRect(),
      last = editor.lastElementChild.getBoundingClientRect();
    document.querySelector(".writing-title").focus();
    const second = editor.children[1].getBoundingClientRect();
    return {
      x: Math.round(handle.left + handle.width / 2),
      y: Math.round(handle.top + handle.height / 2),
      gutterX: Math.round(first.left - 54),
      gutterY: Math.round((second.top + second.bottom) / 2),
      firstY: Math.round(first.top + 5),
      toX: Math.round(last.left - 90),
      bodyX: Math.round(last.left + 60),
      rightX: Math.round(last.right + 24),
      toY: Math.round(last.bottom - 2),
    };
  }
  if (phase === "gutter-hover") {
    const editor = document.querySelector(".tiptap");
    const frame = editor.closest(".writing-rich-frame");
    const gutter = frame.querySelector(".writing-block-gutter");
    await until(
      () =>
        getComputedStyle(gutter).opacity === "1" &&
        Math.abs(centerY(gutter) - centerY(editor.children[1])) < 1,
    );
    assert(
      !frame.contains(document.activeElement),
      "Hover verification depends on editor focus",
    );
    return true;
  }
  if (phase === "margin-drag") {
    await until(() => document.querySelector(".writing-drop-line"));
    assert(
      document.querySelectorAll(".writing-drop-line").length === 1 &&
        ![...document.querySelectorAll(".writing-native-dropcursor")].some(
          (node) => getComputedStyle(node).display !== "none",
        ),
      "Duplicate native drop cursor is visible during block drag",
    );
    const line = document
      .querySelector(".writing-drop-line")
      .getBoundingClientRect();
    const last = document
      .querySelector(".tiptap")
      .lastElementChild.getBoundingClientRect();
    assert(
      Math.abs(line.top - last.bottom) < 1,
      "Margin drag marker does not match drop target",
    );
    return true;
  }
  if (phase === "pointer-result") {
    await until(
      () =>
        [...document.querySelector(".tiptap").children]
          .map((e) => e.textContent)
          .join("|") === "保留第二段|保留第三段|鼠标拖动第一段",
    );
    await until(
      () => document.querySelector(".notes-save").dataset.saveState === "saved",
    );
    const editor = document.querySelector(".tiptap"),
      first = editor.firstElementChild,
      rect = first.getBoundingClientRect();
    first.dispatchEvent(
      new PointerEvent("pointermove", {
        bubbles: true,
        clientX: rect.left + 10,
        clientY: rect.top + 5,
      }),
    );
    await wait(30);
    editor
      .closest(".writing-rich-frame")
      .querySelector('[aria-haspopup="menu"]')
      .click();
    await until(() => document.querySelector('[role="menu"]'));
    return { nativeBlockDrag: true };
  }
  if (phase === "selection-navigation") {
    const snapshot = await saved();
    const originalId = new URLSearchParams(location.hash.split("?")[1]).get(
      "note",
    );
    const key = "nomi:notes:local-device:selected";
    const [first, second] = snapshot.notes;
    const selectedId = () =>
      document.querySelector("[data-note-row][data-selected]")?.dataset.noteRow;
    const open = async (id) => {
      location.hash = "/notes?note=" + encodeURIComponent(id);
      await until(
        () => selectedId() === id && localStorage.getItem(key) === id,
      );
    };
    const canvas = async () => {
      document.querySelector('.library-destinations a[href="#/canvas"]').click();
      await until(
        () => !title() && document.querySelector('[aria-label="编辑文档 DSL"]'),
      );
    };
    const notes = async (id) => {
      location.hash = "/notes";
      await until(
        () => selectedId() === id && localStorage.getItem(key) === id,
      );
    };
    await open(second.id);
    await canvas();
    assert(
      localStorage.getItem(key) === second.id,
      "Leaving Notes erased selection",
    );
    await notes(second.id);
    await canvas();
    await open(first.id);
    assert(
      selectedId() === first.id,
      "Explicit note link did not override remembered selection",
    );
    await open(second.id);
    window.history.back();
    await until(
      () => selectedId() === first.id && localStorage.getItem(key) === first.id,
    );
    window.history.forward();
    await until(
      () =>
        selectedId() === second.id && localStorage.getItem(key) === second.id,
    );
    await canvas();
    localStorage.setItem(key, "deleted-note");
    await notes(first.id);
    assert(
      (await saved()).revision === snapshot.revision,
      "Selection navigation changed document revision",
    );
    await open(originalId);
    return {
      rememberedNote: true,
      explicitNotePriority: true,
      noteHistory: true,
      missingNoteFallback: true,
    };
  }
  if (phase === "restored") {
    assert(
      title()?.value === "空行插入预览",
      "Last selected note lost after reload",
    );
    const savedWidth = Number(
      localStorage.getItem("nomi:notes:local-device:library-width"),
    );
    assert(
      Number(
        document
          .querySelector(".notes-library-resizer")
          .getAttribute("aria-valuenow"),
      ) === savedWidth,
      "Sidebar width lost after reload",
    );
    await until(() => find("单一空正文回归"));
    find("单一空正文回归").click();
    await until(() => title()?.value === "单一空正文回归");
    assert(
      document.querySelectorAll(".tiptap").length === 1 &&
        document.querySelector(".tiptap").textContent === "一个连续的正文",
      "Single empty body lost after reload",
    );
    await until(() => find("列表项拖动回归"));
    find("列表项拖动回归").click();
    await until(() => title()?.value === "列表项拖动回归");
    assert(
      [...document.querySelectorAll(".tiptap li")]
        .map((node) => node.textContent)
        .join("|") === "A|C|X|Y|B",
      "List item moves lost after reload",
    );
    await until(() => find("Notion 空块回归"));
    find("Notion 空块回归").click();
    await until(() => title()?.value === "Notion 空块回归");
    const notionNodes = [...document.querySelector(".tiptap").children];
    assert(
      notionNodes.length === 9 &&
        notionNodes.filter((node) => node.tagName === "P" && !node.textContent)
          .length === 6 &&
        document.querySelector(".tiptap strong") &&
        document.querySelector(".tiptap a"),
      "Notion blank blocks or rich styles lost after reload",
    );
    await until(() => find("粘贴空行回归"));
    find("粘贴空行回归").click();
    await until(() => title()?.value === "粘贴空行回归");
    const paragraphs = [...document.querySelector(".tiptap").children];
    assert(
      paragraphs.length === 7 &&
        paragraphs[1].textContent === "" &&
        paragraphs[2].textContent === "",
      "Blank paragraphs lost after full reload",
    );
    find("Transformer").click();
    await until(() => title()?.value === "Transformer");
    assert(
      document.querySelector(".tiptap").textContent.includes("作者的表达"),
      "Rich content lost",
    );
    assert(document.querySelector(".katex"), "Formula lost");
    assert(
      document.querySelector(
        '.tiptap [data-type="block-math"][data-math-align="right"]',
      ),
      "Formula alignment lost after full reload",
    );
    assert(document.querySelector(".learning-slider input"), "Experiment lost");
    assert(
      document.querySelector('[aria-label="图片说明"]').value ===
        "图 1 · 注意力示意",
      "Caption lost after full reload",
    );
    return { restored: true };
  }
  const before = await saved();
  for (const target of [
    title(),
    document.querySelector(".notes-list-select"),
    document.querySelector(".notes-row-menu"),
  ]) {
    target.focus();
    await wait(20);
    const style = getComputedStyle(target);
    assert(
      style.outlineStyle === "none" && style.boxShadow === "none",
      "Writing focus still draws a frame: " + target.className,
    );
  }
  document.activeElement.blur();
  await wait(120);
  assert(
    (await saved()).revision === before.revision,
    "Opening rich editor rewrote original",
  );
  // Clipboard producer divs, plain text line breaks, block menus and transactional dragging.
  {
    const create = async (name) => {
      document.querySelector('[aria-label="新建文稿"]').click();
      await until(() => title()?.value === "未命名文稿");
      input(title(), name);
      await wait(20);
      const editor = document.querySelector(".tiptap");
      editor.focus();
      const rect = editor.firstElementChild.getBoundingClientRect();
      for (const offset of [22, 23])
        editor.dispatchEvent(
          new PointerEvent("pointermove", {
            bubbles: true,
            clientX: rect.left + offset,
            clientY: rect.top + 4,
          }),
        );
      await wait(20);
      return editor;
    };
    const paste = (editor, html, text = "", notion) => {
      const transfer = new DataTransfer();
      if (html) transfer.setData("text/html", html);
      transfer.setData("text/plain", text);
      if (notion)
        transfer.setData(
          "text/_notion-blocks-v3-production",
          JSON.stringify(notion),
        );
      editor.dispatchEvent(
        new ClipboardEvent("paste", {
          bubbles: true,
          cancelable: true,
          clipboardData: transfer,
        }),
      );
    };
    const openProperties = async (editor, index = 0) => {
      const node = editor.children[index],
        rect = node.getBoundingClientRect();
      node.dispatchEvent(
        new PointerEvent("pointermove", {
          bubbles: true,
          clientX: rect.left + 20,
          clientY: rect.top + 4,
        }),
      );
      await wait(20);
      const button = editor
        .closest(".writing-rich-frame")
        .querySelector('[aria-haspopup="menu"]');
      button.click();
      await until(() => document.querySelector('[role="menu"]'));
    };
    checkpoint("single-empty-editor");
    await create("单一空正文回归");
    await until(
      () => document.querySelector(".notes-save").dataset.saveState === "saved",
    );
    const emptyId = new URLSearchParams(location.hash.split("?")[1]).get(
      "note",
    );
    location.hash = "/canvas";
    await until(() => document.querySelector('[aria-label="编辑文档 DSL"]'));
    document.querySelector('[aria-label="编辑文档 DSL"]').click();
    await until(() => document.querySelector('[aria-label="文档 DSL 源码"]'));
    const dsl = document.querySelector('[aria-label="文档 DSL 源码"]');
    const documentValue = JSON.parse(dsl.value);
    const emptyNote = documentValue.notes.find((note) => note.id === emptyId);
    const peer = {
      ...documentValue.blocks.find((block) => block.id === emptyNote.blocks[0]),
      id: "test.empty.peer",
      source: "",
    };
    documentValue.blocks.push(peer);
    emptyNote.blocks.push(peer.id);
    input(dsl, JSON.stringify(documentValue));
    find("校验并应用").click();
    await until(() => !document.querySelector('[aria-label="文档 DSL 源码"]'));
    location.hash = "/notes?note=" + emptyId;
    await until(() => title()?.value === "单一空正文回归");
    assert(
      document.querySelectorAll(".tiptap").length === 1,
      "Adjacent empty blocks created two editors",
    );
    assert(
      (await saved()).notes.find((note) => note.id === emptyId).blocks
        .length === 2,
      "Opening an empty note rewrote its blocks",
    );
    document.querySelector(".tiptap").focus();
    document.execCommand("insertText", false, "一个连续的正文");
    await until(async () =>
      (await saved()).blocks.some(
        (block) =>
          block.type === "markdown" && block.source.includes("一个连续的正文"),
      ),
    );
    await until(
      () => document.querySelector(".notes-save").dataset.saveState === "saved",
    );
    assert(
      (await saved()).notes.find((note) => note.id === emptyId).blocks
        .length === 1,
      "Typing left a second empty body",
    );
    checkpoint("block-menu-anchor");
    const menuEditor = await create("属性菜单锚点回归");
    paste(
      menuEditor,
      "<h1>光标留在标题</h1><p>正文段落</p><ol><li>阅读<ol><li>嵌套项目</li></ol></li><li>推导</li></ol><p>最后一段</p>",
    );
    await wait(40);
    checkpoint("outline-table");
    const outlineEditor = await create("目录与表格预览");
    const outlineGeometry = () =>
      [title(), outlineEditor].map((el) => {
        const rect = el.getBoundingClientRect();
        return { left: rect.left, width: rect.width };
      });
    const withoutOutline = outlineGeometry();
    const assertStableOutline = (phase) => {
      const current = outlineGeometry();
      assert(
        current.every(
          (rect, i) =>
            Math.abs(rect.left - withoutOutline[i].left) < 1 &&
            Math.abs(rect.width - withoutOutline[i].width) < 1,
        ),
        `Outline moved/resized content (${phase})`,
      );
    };
    paste(
      outlineEditor,
      "",
      "## 注意力机制\n\n- [ ] 写下一个问题\n- [ ] 添加参考资料\n- [x] 试着修改这篇笔记\n\n| 组件 | 输入 | 作用 |\n| --- | --- | --- |\n| Query | 当前词的表示 | 寻找相关信息 |\n| Key | 上下文的表示 | 计算匹配程度 |\n| Value | 上下文的内容 | 汇集注意力结果 |\n\n" +
        "理解一个词，需要观察它与上下文的关系。".repeat(70) +
        "\n\n### 从相似度到权重\n\n" +
        "点积衡量相关性，Softmax 将分数转成权重。".repeat(60) +
        "\n\n## 多头注意力\n\n" +
        "不同的头关注不同的关系。".repeat(80),
    );
    await until(
      () =>
        document.querySelectorAll(".writing-outline-rail span").length === 3,
    );
    const cell = getComputedStyle(outlineEditor.querySelector("td"));
    assert(
      cell.paddingLeft === "12px" && cell.paddingTop === "9px" &&
        cell.fontSize === "14px" && cell.lineHeight === "21px",
      "Pasted table does not match manuscript cell spacing",
    );
    const outline = document.querySelector(".writing-outline");
    assertStableOutline("first heading appeared");
    checkTasks();
    const checkbox = outlineEditor.querySelector('input[type="checkbox"]');
    checkbox.click();
    await until(
      () =>
        checkbox.checked && checkbox.closest("li").dataset.checked === "true",
    );
    checkTaskMark(checkbox);
    assert(
      outline.getBoundingClientRect().right <=
        outlineEditor.getBoundingClientRect().left,
      "Collapsed outline is not inside the left content margin",
    );
    outline.dispatchEvent(
      new PointerEvent("pointerover", { bubbles: true, pointerType: "mouse" }),
    );
    await until(
      () => outline.querySelectorAll('[role="navigation"] button').length === 3,
    );
    assertStableOutline("hover expanded");
    const sectionLinks = outline.querySelectorAll('[role="navigation"] button');
    assert(
      sectionLinks[1].dataset.level === "3",
      "Outline heading hierarchy lost",
    );
    const heading = outlineEditor.querySelector("h3");
    outlineEditor.focus();
    const headingRange = document.createRange();
    headingRange.selectNodeContents(heading);
    window.getSelection().removeAllRanges();
    window.getSelection().addRange(headingRange);
    document.execCommand("insertText", false, "从分数到权重");
    await until(
      () =>
        outline.querySelectorAll('[role="navigation"] button')[1]
          .textContent === "从分数到权重",
    );
    outline.querySelector(".writing-outline-rail").click();
    await until(
      () => outline.querySelectorAll('[role="navigation"] button').length === 3,
    );
    outline.querySelectorAll('[role="navigation"] button')[2].click();
    await until(
      () =>
        outline
          .querySelectorAll('[role="navigation"] button')[2]
          ?.getAttribute("aria-current") === "location",
    );
    const pinOutline = document.querySelector('[aria-label="固定目录"]');
    if (pinOutline) {
      pinOutline.click();
      await until(() => outline.dataset.pinned);
      const pane = document.querySelector(".notes-scroll");
      const end = pane.getBoundingClientRect().left + pane.clientWidth;
      const start = outline.getBoundingClientRect().right;
      assert(
        outlineGeometry().every(({ left, width }, i) =>
          Math.abs(width - withoutOutline[i].width) < 1 &&
          Math.abs(left - start - (end - left - width)) < 1,
        ),
        "Title and editor must be centered beside the pinned outline",
      );
      assert(
        outline.getBoundingClientRect().right <=
          outlineEditor.getBoundingClientRect().left - 50,
        "Pinned outline overlaps the writing gutter",
      );
      assert(
        getComputedStyle(outline.querySelector("button[aria-current]"))
          .backgroundColor === "rgba(0, 0, 0, 0)",
        "Active outline chapter has a background block",
      );
      document.querySelector('[aria-label="取消固定目录"]')?.click();
    }
    outline.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
    await until(() => !document.querySelector(".writing-outline-panel"));
    assertStableOutline("unpin and collapse");
    document.querySelector(".notes-scroll").scrollTop = 0;
    checkpoint("list-items");
    const listEditor = await create("列表项拖动回归");
    await until(() => !document.querySelector(".writing-outline"));
    assert(
      Math.abs(title().getBoundingClientRect().left - withoutOutline[0].left) <
        1,
      "Hiding outline shifted the document title",
    );
    paste(
      listEditor,
      "<ul><li>A</li><li>B</li><li>C</li></ul><p>separator</p><ol><li>X</li><li>Y</li></ol><p>tail</p>",
    );
    await wait(50);
    const li = (text) =>
      [...listEditor.querySelectorAll("li")].find(
        (node) => node.textContent === text,
      );
    const dragListItem = async (text, target) => {
      const node = li(text),
        rect = node.getBoundingClientRect();
      node.dispatchEvent(
        new PointerEvent("pointermove", {
          bubbles: true,
          clientX: rect.left + 8,
          clientY: rect.top + 3,
        }),
      );
      await wait(30);
      const handle = listEditor
        .closest(".writing-rich-frame")
        .querySelector("[draggable]");
      assert(
        Math.abs(centerY(handle) - centerY(node.querySelector("p"))) < 1,
        "List item does not have its own drag handle",
      );
      const dataTransfer = new DataTransfer();
      handle.dispatchEvent(
        new DragEvent("dragstart", {
          bubbles: true,
          cancelable: true,
          dataTransfer,
        }),
      );
      const pane = document.querySelector(".notes-scroll"),
        bounds = target.getBoundingClientRect();
      const coords = { clientX: bounds.left - 70, clientY: bounds.top + 2 };
      for (const type of ["dragover", "drop"])
        pane.dispatchEvent(
          new DragEvent(type, {
            bubbles: true,
            cancelable: true,
            dataTransfer,
            ...coords,
          }),
        );
      handle.dispatchEvent(
        new DragEvent("dragend", { bubbles: true, dataTransfer }),
      );
      await wait(80);
    };
    await dragListItem("B", li("Y"));
    assert(
      [...listEditor.querySelectorAll("ul li")]
        .map((node) => node.textContent)
        .join("") === "AC" &&
        [...listEditor.querySelectorAll("ol li")]
          .map((node) => node.textContent)
          .join("") === "XBY",
      "Cross-list item move changed other items",
    );
    document.querySelector(".writing-article").dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "z",
        metaKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
    await wait(60);
    assert(
      [...listEditor.querySelectorAll("ul li")]
        .map((node) => node.textContent)
        .join("") === "ABC",
      "List item undo failed",
    );
    await dragListItem(
      "B",
      [...listEditor.children].find(
        (node) => node.tagName === "P" && node.textContent === "tail",
      ),
    );
    assert(
      [...listEditor.querySelectorAll("li")]
        .map((node) => node.textContent)
        .join("|") === "A|C|X|Y|B" &&
        listEditor.querySelectorAll("ul").length === 2,
      "Item dragged outside list lost style or neighbors",
    );
    checkpoint("contextual-start");
    const blank = await create("空行菜单回归");
    assert(
      blank
        .closest(".writing-rich-frame")
        .querySelector('[aria-label="添加内容"]'),
      "Empty paragraph has no plus",
    );
    assert(
      !blank.closest(".writing-rich-frame").querySelector("[draggable]"),
      "Empty paragraph still shows drag handle",
    );
    await openBlockMenu(blank);
    document.querySelector('[aria-label="插入标题 2"]').click();
    await wait(50);
    assert(
      blank.children.length === 1 && blank.firstElementChild.tagName === "H2",
      "Empty paragraph insertion leaves an extra paragraph: " + blank.innerHTML,
    );
    document.execCommand("insertText", false, "空行直接变成标题");
    await wait(30);
    assert(
      !blank
        .closest(".writing-rich-frame")
        .querySelector('[aria-label="添加内容"]'),
      "Plus remains on populated heading",
    );
    const codeEditor = await create("代码高亮回归");
    const codeSource = 'const message = "Nomi";\nconsole.log(message);';
    paste(
      codeEditor,
      '<pre><code class="language-javascript">const message = "Nomi";\nconsole.log(message);</code></pre>',
    );
    await until(() => codeEditor.querySelector(".hljs-keyword"));
    assert(
      codeEditor.querySelector("pre code").textContent === codeSource,
      "Highlighting changed source text",
    );
    const codeClipboard = Object.getOwnPropertyDescriptor(
      navigator,
      "clipboard",
    );
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async (value) => {
          window.copiedCode = value;
        },
      },
    });
    try {
      codeEditor.querySelector('[aria-label="复制代码"]').click();
      await until(
        () =>
          codeEditor.querySelector('[aria-label="复制代码"]').dataset.copied,
      );
      assert(
        window.copiedCode === codeSource,
        "Code copy included formatting or toolbar text",
      );
    } finally {
      if (codeClipboard)
        Object.defineProperty(navigator, "clipboard", codeClipboard);
      else delete navigator.clipboard;
    }
    const dividerEditor = await create("分割线回归");
    paste(dividerEditor, "<p>上方文字</p><hr><p>下方文字</p>");
    await until(() => dividerEditor.querySelector("hr"));
    assertManuscriptRule(dividerEditor.querySelector("hr"));
    const table = await create("表格菜单回归");
    await insertFromMenu("表格", table);
    await until(() => table.querySelector("table"));
    assert(
      table.firstElementChild.querySelector("table") ||
        table.firstElementChild.tagName === "TABLE",
      "Table insertion left a duplicate empty paragraph",
    );
    await openBlockMenu(table);
    menuItem("加一行").click();
    await wait(50);
    assert(
      table.querySelectorAll("tr").length === 4,
      "Table row tools are missing after removing toolbar",
    );
    const outputEditor = await create("表格输出回归");
    paste(
      outputEditor,
      '<table><tr><th>名字</th><th>备注</th></tr><tr><td>A,B</td><td>说"你好"</td></tr><tr><td>多行</td><td><p>第一段</p><p>第二段</p></td></tr></table>',
    );
    await until(() => outputEditor.querySelector("table"));
    await openBlockMenu(outputEditor);
    const clipboardDescriptor = Object.getOwnPropertyDescriptor(
      navigator,
      "clipboard",
    );
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async (text) => {
          window.copiedTableText = text;
        },
      },
    });
    try {
      document.querySelector('[aria-label="复制表格文本"]').click();
      await until(() => window.copiedTableText);
      assert(
        window.copiedTableText ===
          '名字\t备注\r\nA,B\t"说""你好"""\r\n多行\t"第一段\n第二段"',
        "Copied table lost cell text or line breaks",
      );
      await until(
        () =>
          document.querySelector('[aria-label="复制表格文本"]').dataset.copied,
      );
    } finally {
      if (clipboardDescriptor)
        Object.defineProperty(navigator, "clipboard", clipboardDescriptor);
      else delete navigator.clipboard;
    }
    document.querySelector('[aria-label="下载 CSV"]').click();
    await until(() => !document.querySelector('[role="menu"]'));
    const inlineEditor = await create("行内公式回归");
    document.execCommand("insertText", false, "前 x^2 后");
    await wait(30);
    const inlineRange = document.createRange();
    inlineRange.setStart(inlineEditor.querySelector("p").firstChild, 2);
    inlineRange.setEnd(inlineEditor.querySelector("p").firstChild, 5);
    window.getSelection().removeAllRanges();
    window.getSelection().addRange(inlineRange);
    document.dispatchEvent(new Event("selectionchange"));
    await until(() => document.querySelector('[aria-label="行内公式"]'));
    document.querySelector('[aria-label="行内公式"]').click();
    await until(() => document.querySelector('[aria-label="LaTeX 公式"]'));
    input(document.querySelector('[aria-label="LaTeX 公式"]'), "x^3");
    await until(() => inlineEditor.querySelector('[data-type="inline-math"]'));
    assert(
      inlineEditor
        .querySelector('[data-type="inline-math"]')
        .getAttribute("data-latex") === "x^3" &&
        inlineEditor.querySelector("p").textContent.startsWith("前 ") &&
        inlineEditor.querySelector("p").textContent.endsWith(" 后"),
      "Inline formula did not replace only the selected text",
    );
    assert(
      inlineEditor.querySelector(
        '[data-type="inline-math"][data-math-editing]',
      ),
      "Inline preview lost its editing highlight after replacement",
    );
    document
      .querySelector('[aria-label="LaTeX 公式"]')
      .dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      );
    await until(() => !document.querySelector(".writing-math-popover"));
    const styled = await create("上下文写作验证");
    document.execCommand("insertText", false, "局部样式，保持选区。");
    await wait(30);
    const text = styled.querySelector("p").firstChild;
    const range = document.createRange();
    range.setStart(text, 0);
    range.setEnd(text, 4);
    window.getSelection().removeAllRanges();
    window.getSelection().addRange(range);
    document.dispatchEvent(new Event("selectionchange"));
    await until(() => document.querySelector('[aria-label="选中文字样式"]'));
    const bubble = () => document.querySelector('[aria-label="选中文字样式"]');
    const bubbleStart = bubble().getBoundingClientRect();
    const stableBubble = () => {
      const box = bubble().getBoundingClientRect();
      assert(
        Math.abs(box.left - bubbleStart.left) < 0.5 &&
          Math.abs(box.top - bubbleStart.top) < 0.5,
        "Formatting moved selection popup: " +
          JSON.stringify({
            before: { x: bubbleStart.left, y: bubbleStart.top },
            after: { x: box.left, y: box.top },
          }),
      );
    };
    const mark = (name) => {
      const button = bubble().querySelector(`[aria-label="${name}"]`);
      button.dispatchEvent(
        new PointerEvent("pointerdown", { bubbles: true, cancelable: true }),
      );
      button.click();
    };
    mark("粗体");
    await wait(50);
    assert(
      styled.querySelector("strong")?.textContent === "局部样式",
      "Selection bold touched wrong text",
    );
    assert(
      window.getSelection().toString() === "局部样式",
      "Format click lost selection",
    );
    stableBubble();
    mark("斜体");
    await wait(50);
    assert(
      styled.querySelector("em")?.textContent === "局部样式",
      "Selection italic missing",
    );
    stableBubble();
    mark("斜体");
    await wait(50);
    stableBubble();
    mark("斜体");
    await wait(50);
    stableBubble();
    const scrollPane = document.querySelector(".notes-scroll");
    const viewportArticle = document.querySelector(".writing-article");
    viewportArticle.style.minHeight = "1600px";
    const beforeScroll = bubble().getBoundingClientRect();
    scrollPane.scrollTop = 16;
    await wait(80);
    assert(
      Math.abs(bubble().getBoundingClientRect().top - beforeScroll.top + 16) <
        1,
      "Pinned selection popup did not follow scroll",
    );
    scrollPane.scrollTop = 0;
    viewportArticle.style.minHeight = "";
    await wait(80);
    mark("链接");
    await until(() => document.querySelector('[aria-label="链接地址"]'));
    input(
      document.querySelector('[aria-label="链接地址"]'),
      "https://example.com/article",
    );
    document.querySelector('[aria-label="保存链接"]').click();
    await wait(80);
    assert(
      styled.querySelector("a")?.textContent === "局部样式" &&
        styled.querySelector("a")?.getAttribute("href") ===
          "https://example.com/article",
      "Link dialog lost selection",
    );
    styled.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
    await wait(30);
    assert(!bubble(), "Escape did not dismiss selection popup");
    await openBlockMenu(styled);
    document.querySelector('[role="menuitem"][aria-label="删除线"]').click();
    await wait(50);
    assert(
      [...styled.querySelectorAll("s")]
        .map((node) => node.textContent)
        .join("") === "局部样式，保持选区。",
      "Block-level basic formatting does not target hovered block",
    );
    checkpoint("contextual-roundtrip");
    await insertFromMenu("表格", styled);
    assert(
      document.querySelector(".tiptap table"),
      "Source mode insertion lost table",
    );
    assert(
      document.querySelector(".tiptap strong") &&
        document.querySelector(".tiptap em") &&
        document.querySelector(".tiptap a") &&
        document.querySelector(".tiptap s"),
      "Contextual styles lost in Markdown round trip",
    );
    checkpoint("clipboard-start");
    const notionEditor = await create("Notion 空块回归");
    const notion = {
      blocks: [
        ["text", ""],
        ["text", "A"],
        ["text", ""],
        ["text", ""],
        ["bulleted_list", "B"],
        ["bulleted_list", "C"],
        ["text", ""],
        ["text", "D"],
        ["text", ""],
        ["text", ""],
      ].map(([type, text], index) => ({
        blockId: String(index),
        blockSubtree: {
          __version__: 3,
          block: {
            [index]: {
              value: {
                type,
                alive: true,
                ...(text ? { properties: { title: [[text]] } } : {}),
              },
            },
          },
        },
      })),
    };
    paste(
      notionEditor,
      '<p><strong>A</strong></p><ul><li>B</li><li>C</li></ul><p><a href="https://example.com">D</a></p>',
      "A\n\n- B\n- C\n\nD",
      notion,
    );
    await wait(80);
    const notionShape = () =>
      [...document.querySelector(".tiptap").children].map((node) => [
        node.tagName,
        node.textContent,
      ]);
    const expectedNotion = [
      ["P", ""],
      ["P", "A"],
      ["P", ""],
      ["P", ""],
      ["UL", "BC"],
      ["P", ""],
      ["P", "D"],
      ["P", ""],
      ["P", ""],
    ];
    assert(
      JSON.stringify(notionShape()) === JSON.stringify(expectedNotion),
      "Notion blank restoration mismatch: " + JSON.stringify(notionShape()),
    );
    assert(
      notionEditor.querySelector("strong") && notionEditor.querySelector("a"),
      "Notion restoration lost rich styles",
    );
    assert(
      JSON.stringify(notionShape()) === JSON.stringify(expectedNotion),
      "Notion blanks lost in Markdown roundtrip",
    );
    const editor = await create("粘贴空行回归");
    paste(
      editor,
      '<div data-block-id="a">段落 A</div><div data-block-id="blank"><br></div><div data-block-id="blank2"></div><div><strong>段落 B</strong></div><h2>标题</h2><p><br></p><p>段落 C</p>',
      "段落 A\n\n\n段落 B\n标题\n\n段落 C",
    );
    await wait(80);
    const blocks = () =>
      [...document.querySelector(".tiptap").children].map((e) => [
        e.tagName,
        e.textContent,
      ]);
    const original = blocks();
    assert(
      original.length === 7 &&
        original[1][1] === "" &&
        original[2][1] === "" &&
        original[5][1] === "",
      "HTML clipboard lost blank paragraphs: " + JSON.stringify(original),
    );
    assert(editor.querySelector("strong"), "Paste lost bold text");
    assert(
      JSON.stringify(blocks()) === JSON.stringify(original),
      "Markdown round trip lost blank paragraphs",
    );
    // Leave/reopen to cover persisted Markdown rather than only the editor DOM.
    const plain = await create("纯文本空行回归");
    paste(plain, "", "第一段\r\n\r\n\r\n第二段\n");
    await wait(50);
    assert(
      plain.children.length === 5,
      "Plain clipboard collapsed consecutive lines",
    );
    assert(
      document.querySelector(".tiptap").children.length === 5,
      "Plain blank lines lost after Markdown mode",
    );
    find("粘贴空行回归").click();
    await wait(70);
    assert(
      JSON.stringify(blocks()) === JSON.stringify(original),
      "Saved HTML empty paragraphs lost on reopen",
    );
    const formulaPaste = await create("公式粘贴回归");
    paste(
      formulaPaste,
      '<p>公式之前</p><div data-type="block-math" data-latex="x^2"></div><p>公式之后</p>',
    );
    await wait(60);
    assert(
      formulaPaste.querySelector(".katex"),
      "Clipboard normalization destroyed an existing math node",
    );
    checkpoint("drag-start");
    const dragEditor = await create("块操作回归");
    paste(dragEditor, "<p>第一段</p><p>第二段</p><p>第三段</p>");
    await wait(50);
    await openProperties(dragEditor, 1);
    document.querySelector('[aria-label="转换为标题 2"]').click();
    await wait(50);
    assert(
      dragEditor.children[1].tagName === "H2" &&
        dragEditor.children[1].textContent === "第二段",
      "Type conversion changed the wrong paragraph",
    );
    const move = async (sourceEditor, index, targetSection, y) => {
      const child = sourceEditor.children[index],
        rect = child.getBoundingClientRect();
      child.dispatchEvent(
        new PointerEvent("pointermove", {
          bubbles: true,
          clientX: rect.left + 15,
          clientY: rect.top + 4,
        }),
      );
      await wait(20);
      const handle = sourceEditor
        .closest(".writing-rich-frame")
        .querySelector("[draggable]");
      const transfer = new DataTransfer();
      handle.dispatchEvent(
        new DragEvent("dragstart", {
          bubbles: true,
          cancelable: true,
          dataTransfer: transfer,
        }),
      );
      targetSection.dispatchEvent(
        new DragEvent("dragover", {
          bubbles: true,
          cancelable: true,
          dataTransfer: transfer,
          clientY: y,
          clientX: rect.left + 20,
        }),
      );
      await wait(20);
      assert(
        document.querySelector(".writing-drop-line"),
        "Drag has no insertion indicator",
      );
      targetSection.dispatchEvent(
        new DragEvent("drop", {
          bubbles: true,
          cancelable: true,
          dataTransfer: transfer,
          clientY: y,
          clientX: rect.left + 20,
        }),
      );
      handle.dispatchEvent(
        new DragEvent("dragend", { bubbles: true, dataTransfer: transfer }),
      );
      await wait(60);
    };
    await move(
      dragEditor,
      0,
      dragEditor.closest(".writing-block"),
      dragEditor.lastElementChild.getBoundingClientRect().bottom + 2,
    );
    assert(
      [...dragEditor.children].map((e) => e.textContent).join("|") ===
        "第二段|第三段|第一段",
      "Paragraph drag failed",
    );
    document.querySelector(".writing-article").dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "z",
        metaKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
    await wait(50);
    assert(
      [...dragEditor.children].map((e) => e.textContent).join("|") ===
        "第一段|第二段|第三段",
      "Drag undo lost content",
    );
    checkpoint("experiment-start");
    await insertFromMenu("交互块");
    await wait(30);
    find("添加 Softmax 温度实验").click();
    await until(() => document.querySelector(".learning-slider"));
    const experiment = document.querySelector(".writing-block-interactive");
    const transfer = new DataTransfer();
    experiment.querySelector("[draggable]").dispatchEvent(
      new DragEvent("dragstart", {
        bubbles: true,
        cancelable: true,
        dataTransfer: transfer,
      }),
    );
    const second = dragEditor.children[1].getBoundingClientRect();
    dragEditor.closest(".writing-block").dispatchEvent(
      new DragEvent("drop", {
        bubbles: true,
        cancelable: true,
        dataTransfer: transfer,
        clientX: second.left + 10,
        clientY: second.top + 1,
      }),
    );
    await wait(70);
    const rows = [...document.querySelectorAll("[data-writing-block]")];
    assert(
      rows[0].textContent.includes("第一段") &&
        rows[1].classList.contains("writing-block-interactive") &&
        rows[2].textContent.includes("第二段") &&
        rows[2].textContent.includes("第三段"),
      "Embed drag did not split text at the target paragraph",
    );
    const first = document.querySelector(".tiptap");
    await move(
      first,
      0,
      experiment,
      experiment.getBoundingClientRect().bottom - 1,
    );
    assert(
      [...document.querySelectorAll("[data-writing-block]")].findIndex((e) =>
        e.classList.contains("writing-block-interactive"),
      ) <
        [...document.querySelectorAll("[data-writing-block]")].findIndex((e) =>
          e.textContent.includes("第一段"),
        ),
      "Paragraph cannot cross embed",
    );
    const article = document.querySelector(".writing-article");
    article.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "z",
        metaKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
    await wait(60);
    const undoRows = [...document.querySelectorAll("[data-writing-block]")];
    assert(
      undoRows[0].textContent.includes("第一段") &&
        undoRows[1].classList.contains("writing-block-interactive") &&
        undoRows[2].textContent.includes("第二段"),
      "Keyboard undo did not restore cross-block move atomically",
    );
    assert(
      !document.querySelector('[aria-label="在此块后添加"]'),
      "Independent plus button remains",
    );
  }
  document.querySelector('[aria-label="新建文稿"]').click();
  await until(() => title()?.value === "未命名文稿");
  input(title(), "Transformer");
  await wait(30);
  checkpoint("original-start");
  const rich = document.querySelector(".tiptap");
  rich.focus();
  await until(
    () => document.querySelector(".notes-save").dataset.saveState === "saved",
  );
  const writes = window.canvasFixture.documentWrites;
  const status = document.querySelector(".notes-save").textContent;
  for (const character of "作者的表达，由我自己书写。") {
    document.execCommand("insertText", false, character);
    await wait(35);
    assert(
      document.querySelector(".notes-save").textContent === status,
      "Save label flashes during input",
    );
  }
  assert(
    window.canvasFixture.documentWrites === writes,
    "Each keystroke still writes to IndexedDB",
  );
  await until(
    () => document.querySelector(".notes-save").dataset.saveState === "saved",
  );
  assert(
    window.canvasFixture.documentWrites === writes + 1,
    "Typing was not coalesced into one save",
  );
  assert(
    JSON.stringify(await saved()).includes("作者的表达"),
    "Latest text not saved",
  );
  assert(
    !document.querySelector(".writing-format-host, .writing-insert"),
    "Permanent article toolbars remain",
  );
  checkpoint("formula-start");
  await insertFromMenu("公式");
  await until(() => document.querySelector('[aria-label="LaTeX 公式"]'));
  input(
    document.querySelector('[aria-label="LaTeX 公式"]'),
    "Attention(Q,K,V)=\\mathrm{softmax}(QK^T/\\sqrt{d_k})V",
  );
  await until(() => document.querySelector(".katex"));
  assert(
    document.querySelector(".writing-math-popover") &&
      !document.querySelector('[aria-modal="true"]'),
    "Formula editing still opens a modal or requires a save step",
  );
  document
    .querySelector('[aria-label="LaTeX 公式"]')
    .dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
  await until(() => !document.querySelector(".writing-math-popover"));
  const formula = document.querySelector('.tiptap [data-type="block-math"]');
  formula.click();
  await until(() => document.querySelector('[aria-label="LaTeX 公式"]'));
  await new Promise((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(resolve)),
  );
  const sourceField = document.querySelector('[aria-label="LaTeX 公式"]');
  assert(
    document.activeElement === sourceField,
    "Formula opening stole textarea focus",
  );
  const editingFormula = document.querySelector("[data-math-editing]");
  assert(
    editingFormula &&
      getComputedStyle(editingFormula.querySelector(".block-math-inner"))
        .backgroundColor !== "rgba(0, 0, 0, 0)",
    "Formula source editor has no visible target highlight",
  );
  input(
    document.querySelector('[aria-label="LaTeX 公式"]'),
    formula.getAttribute("data-latex") + "+0",
  );
  await until(() =>
    document
      .querySelector('.tiptap [data-type="block-math"]')
      .getAttribute("data-latex")
      .endsWith("+0"),
  );
  document
    .querySelector('[aria-label="LaTeX 公式"]')
    .dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
  await until(() => !document.querySelector(".writing-math-popover"));
  for (const [alignment, label] of [
    ["left", "左对齐"],
    ["center", "居中对齐"],
    ["right", "右对齐"],
  ]) {
    const formulaNode = document.querySelector(
      '.tiptap [data-type="block-math"]',
    );
    const formulaEditor = formulaNode.closest(".tiptap");
    await openBlockMenu(
      formulaEditor,
      [...formulaEditor.children].indexOf(formulaNode),
    );
    document.querySelector(`[aria-label="${label}"]`).click();
    await until(
      () =>
        document.querySelector('.tiptap [data-type="block-math"]').dataset
          .mathAlign === alignment,
    );
    const rendered = document.querySelector('.tiptap [data-type="block-math"]');
    const inner = rendered.querySelector(".katex-display > .katex");
    assert(
      getComputedStyle(inner).textAlign === alignment,
      "KaTeX inner layout ignored alignment",
    );
    const bases = rendered.querySelectorAll(".katex-html > .base");
    const first = bases[0].getBoundingClientRect(),
      last = bases[bases.length - 1].getBoundingClientRect();
    // The formula highlight wraps the glyphs with padding on both edges.
    const box = rendered.getBoundingClientRect();
    const frame = getComputedStyle(rendered.querySelector(".block-math-inner"));
    const left = box.left + parseFloat(frame.paddingLeft);
    const right = box.right - parseFloat(frame.paddingRight);
    const difference =
      alignment === "left"
        ? first.left - left
        : alignment === "right"
          ? right - last.right
          : (first.left + last.right - left - right) / 2;
    assert(
      Math.abs(difference) < 2,
      `Formula did not visually align ${alignment}: ${difference}`,
    );
  }
  await insertFromMenu("交互块");
  await wait(30);
  find("添加 Softmax 温度实验").click();
  await until(() => document.querySelector(".learning-slider input"));
  const slider = document.querySelector(".learning-slider input");
  const panel = slider.closest(".interactive-panel");
  const size = selector => getComputedStyle(panel.querySelector(selector)).fontSize;
  assert(size("h2") === "16px" && size("output") === "16px" &&
    size(".learning-slider label") === "13px" && size(".learning-reset") === "13px" &&
    panel.querySelector(".learning-values").offsetHeight >= 30,
    "The temperature block should use manuscript controls and keep its data disclosure");
  const old = document.querySelector('[data-probability="0"]').textContent;
  input(slider, "1.4");
  slider.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
  await wait(40);
  assert(
    document.querySelector('[data-probability="0"]').textContent !== old,
    "Experiment did not recompute",
  );
  // Insert text after experiment, then check Markdown mode and editable table/task syntax.
  assert(!find("文字"), "Text still requires an insert button");
  await until(() => document.querySelectorAll(".tiptap").length === 2);
  const last = [...document.querySelectorAll(".tiptap")].at(-1);
  last.focus();
  document.execCommand("insertText", false, "实");
  await wait(20);
  assert(
    document.activeElement === last && last.isConnected,
    "First typing remounted the continuation editor",
  );
  document.execCommand("insertText", false, "验之后继续写作。");
  await wait(60);
  const firstSnapshot = await saved();
  const firstSource = firstSnapshot.blocks.find(
    (block) =>
      block.id ===
      firstSnapshot.notes.find((note) => note.title === "Transformer")
        .blocks[0],
  ).source;
  assert(
    firstSource.includes("$$") && firstSource.includes("作者的表达"),
    "Stored formula serialization failed",
  );
  last.focus();
  const textRange = document.createRange();
  textRange.selectNodeContents(last);
  window.getSelection().removeAllRanges();
  window.getSelection().addRange(textRange);
  const markdownPaste = new DataTransfer();
  markdownPaste.setData(
    "text/plain",
    "## 后续笔记\n\n- [x] 作者的表达\n\n| Q | K |\n| --- | --- |\n| 1 | 2 |",
  );
  last.dispatchEvent(
    new ClipboardEvent("paste", {
      bubbles: true,
      cancelable: true,
      clipboardData: markdownPaste,
    }),
  );
  await until(() => document.querySelector(".tiptap table"));
  assert(
    document.querySelector('.tiptap input[type="checkbox"]'),
    "Pasted task list did not render",
  );
  checkpoint("attachments-start");
  // Attach originals through the actual input, and preserve unsupported Markdown imports.
  const attach = async (file) => {
    const transfer = new DataTransfer();
    transfer.items.add(file);
    const el = [...document.querySelectorAll('input[type="file"]')].find(
      (e) => !e.accept,
    );
    el.files = transfer.files;
    el.dispatchEvent(new Event("change", { bubbles: true }));
    await wait(100);
  };
  await attach(
    new File(["attachment-original"], "original.txt", { type: "text/plain" }),
  );
  await until(
    () =>
      document.querySelector(".asset-text-preview pre")?.textContent ===
      "attachment-original",
  );
  await attach(
    new File([await window.canvasFixture.image()], "diagram.png", {
      type: "image/png",
    }),
  );
  await until(() => document.querySelector(".canvas-image img")?.complete);
  assert(!document.querySelector(".asset-caption"), "Empty caption present before adding");
  document.querySelector(".asset-image-open img").dispatchEvent(
    new MouseEvent("contextmenu", {bubbles:true, cancelable:true, button:2}),
  );
  await until(() => document.querySelector(".asset-image-menu"));
  [...document.querySelectorAll(".asset-image-menu [role=menuitem]")]
    .find((item) => item.textContent.trim() === "添加图片说明").click();
  await until(() => document.activeElement?.matches(".asset-caption"));
  const caption = document.querySelector('[aria-label="图片说明"]');
  input(caption, "图 1 · 注意力示意");
  await until(
    () => document.querySelector(".notes-save").dataset.saveState === "saved",
  );
  const captioned = (await saved()).blocks.find(
    (block) => block.type === "image",
  );
  assert(captioned.caption === "图 1 · 注意力示意", "Caption was not saved");
  for (const node of [caption.closest("figcaption"), caption]) {
    const style = getComputedStyle(node);
    assert(
      style.textAlign === "center" && style.fontStyle === "normal" &&
        style.fontSize === "13px" && style.lineHeight === "20px" &&
        style.color === "rgb(128, 128, 128)",
      "Image captions should use the same upright style when reading and editing",
    );
  }
  assert(
    getComputedStyle(document.querySelector(".writing-block-image"))
      .borderTopWidth === "0px",
    "Image still has a frame",
  );
  await attach(
    new File([window.canvasFixture.pdf()], "preview.pdf", {
      type: "application/pdf",
    }),
  );
  await until(() =>
    document.querySelector('.asset-pdf[aria-busy="false"] canvas'),
  );
  const pdfCanvas = document.querySelector(".asset-pdf canvas");
  assert(
    pdfCanvas.width > 100 && pdfCanvas.height > 100,
    "PDF canvas has no rendered dimensions",
  );
  const pixels = pdfCanvas
    .getContext("2d")
    .getImageData(0, 0, pdfCanvas.width, pdfCanvas.height).data;
  assert(
    pixels.some((value, index) => index % 4 === 0 && value < 120),
    "PDF preview is blank",
  );
  const pdf = document.querySelector(".asset-pdf");
  assert(!pdf.querySelector("input, button, footer") && pdf.scrollHeight > pdf.clientHeight,
    "PDF should use continuous scrolling without search or pagination");
  pdf.scrollTop = pdf.children[1].offsetTop - pdf.children[0].offsetTop;
  await until(() => pdf.querySelector('[data-page="2"] canvas[data-rendered]'));
  const secondPage = pdf.querySelector('[data-page="2"] canvas');
  assert(secondPage.getBoundingClientRect().top < pdf.getBoundingClientRect().bottom &&
    secondPage.getContext("2d").getImageData(0, 0, secondPage.width, secondPage.height).data
      .some((value, i) => i % 4 === 0 && value < 120), "Cannot scroll to rendered second PDF page");
  pdf.scrollTop = pdf.scrollHeight;
  await until(() => pdf.querySelector('[data-page="6"] canvas[data-rendered]') &&
    !pdf.querySelector('[data-page="1"] canvas'));
  pdf.scrollTop = 0;
  await until(() => pdf.querySelector('[data-page="1"] canvas[data-rendered]') &&
    !pdf.querySelector('[data-page="6"] canvas'));
  await attach(
    new File(["broken pdf"], "broken.pdf", { type: "application/pdf" }),
  );
  await until(() =>
    document.querySelector(".asset-file-card[data-preview-fallback]"),
  );
  assert(
    document
      .querySelector(".asset-file-card[data-preview-fallback]")
      .getAttribute("download") === "broken.pdf",
    "Failed PDF preview lost its original download",
  );
  // Preserve pending edits on failure and provide explicit recovery.
  window.canvasFixture.failWrites = true;
  input(title(), "Transformer temporary");
  await until(() => document.querySelector('.notes-notice[role="alert"]'));
  const failed = [];
  window.dispatchEvent(
    new CustomEvent("nomi-flush-documents", {
      detail: { waitUntil: (p) => failed.push(p) },
    }),
  );
  assert(
    (await Promise.all(failed)).some((ok) => !ok),
    "Close flush allowed exiting after a failed save",
  );
  assert(
    (await saved()).notes.some((n) => n.title === "Transformer"),
    "Failed write overwrote disk",
  );
  window.canvasFixture.failWrites = false;
  input(title(), "Transformer");
  find("重试保存")?.click();
  await until(
    () =>
      !document.querySelector('.notes-notice[role="alert"]') &&
      document.querySelector(".notes-save").dataset.saveState === "saved",
  );
  // Right-click a non-selected note; Escape cancels, Delete targets it, Undo restores it.
  const other = find("列表项拖动回归").closest("[data-note-row]");
  const rightClick = () =>
    other.dispatchEvent(
      new MouseEvent("contextmenu", {
        bubbles: true,
        clientX: 180,
        clientY: 260,
        button: 2,
      }),
    );
  rightClick();
  await until(() => document.querySelector('[role="menuitem"]'));
  document.dispatchEvent(
    new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
  );
  await until(() => !document.querySelector('[role="menu"]'));
  assert(find("列表项拖动回归"), "Escape deleted note");
  rightClick();
  await until(() => document.querySelector('[role="menuitem"]'));
  menuItem("删除文稿").click();
  await until(() => !find("列表项拖动回归"));
  assert(title().value === "Transformer", "Right-click changed active note");
  await until(() => document.querySelector(".note-deleted-toast .toast-undo"));
  assert(
    !document.querySelector(".notes-notice")?.textContent.includes("撤销"),
    "Deletion pushed the editor down",
  );
  document.querySelector(".note-deleted-toast .toast-undo").click();
  await until(() => title()?.value === "列表项拖动回归");
  assert(
    [...document.querySelectorAll(".tiptap li")]
      .map((node) => node.textContent)
      .join("|") === "A|C|X|Y|B",
    "Undo lost deleted content",
  );
  find("Transformer").click();
  await until(() => title()?.value === "Transformer");
  checkpoint("flush-start");
  // A close request must flush the final pending edit before allowing the host to quit.
  input(title(), "Transformer pending");
  const flushed = [];
  window.dispatchEvent(
    new CustomEvent("nomi-flush-documents", {
      detail: { waitUntil: (p) => flushed.push(p) },
    }),
  );
  assert(
    (await Promise.all(flushed)).every(Boolean),
    "Host flush rejected a valid write",
  );
  assert(
    (await saved()).notes.some((n) => n.title === "Transformer pending"),
    "Close flush lost pending title",
  );
  input(title(), "Transformer");
  title().focus();
  title().blur();
  await until(
    () => document.querySelector(".notes-save").dataset.saveState === "saved",
  );
  checkpoint("original-export");
  const doc = await saved(),
    note = doc.notes.find((n) => n.title === "Transformer");
  window.notesTestId = note.id;
  assert(
    !doc.board.placements.some((p) => p.content === note.id),
    "New note was put on canvas automatically",
  );
  await openBlockMenu();
  menuItem("放到画布").click();
  await until(() => document.querySelector(".canvas-viewport"));
  await until(() =>
    document.querySelector('.nomi-math-block[data-math-align="right"]'),
  );
  assert(
    getComputedStyle(
      document.querySelector(
        '.nomi-math-block[data-math-align="right"] .katex-display > .katex',
      ),
    ).textAlign === "right",
    "Formula alignment lost in Canvas Markdown preview",
  );
  await until(async () =>
    (await saved()).board.placements.some((p) => p.content === note.id),
  );
  location.hash = "/notes?note=" + note.id;
  await until(() => title()?.value === "Transformer");
  assert(
    document.querySelector(".tiptap").textContent.includes("作者的表达"),
    "Canvas switch lost note",
  );
  assert(
    !document.querySelector(
      '[aria-label="编辑模式"], [aria-label="撤销文稿更改"], [aria-label="重做文稿更改"], .notes-import, .writing-source, input[accept*=".md"]',
    ) && !find("导出"),
    "Retired writing controls are still present",
  );
  // The archive contract stays verified independently of the removed product UI.
  await window.canvasFixture.archiveNote(note.id);
  await wait(300);
  assert(
    document.documentElement.scrollWidth === innerWidth,
    "Desktop overflows",
  );
  assert(window.canvasFixture.requests === 0, "Unexpected network request");
  return {
    contextualFormatting: true,
    stableFormattingPopup: true,
    gutterHover: true,
    marginDragFeedback: true,
    listItemDragging: true,
    emptyLineInsertion: true,
    selectionPreserved: true,
    noPermanentToolbars: true,
    clipboardBlankLines: true,
    notionBlankBlocks: true,
    paragraphDrag: true,
    crossEmbedDrag: true,
    blockTypeMenu: true,
    richInput: true,
    formula: true,
    markdownPaste: true,
    tables: true,
    tasks: true,
    interactive: true,
    quotaRecovery: true,
    sharedCanvas: true,
    zipExport: true,
    initialSourcePreserved: true,
    attachments: true,
    coalescedWrites: true,
    stableSaveLabel: true,
    rightClickDeleteUndo: true,
    continuousTyping: true,
    closeFlush: true,
    focusedWriting: true,
    quietFocus: true,
    outline: true,
    inlineTasks: true,
    leftOutline: true,
    hoverBlockMenus: true,
    liveFormulaPopup: true,
    formulaAlignment: true,
    tableOutput: true,
    imageCaptions: true,
    pdfPreview: true,
    pdfPagination: true,
    attachmentFallback: true,
  };
}
const imageChecks = `win.setSize(1360,1050);await win.webContents.executeJavaScript("document.documentElement.dataset.theme='light'");
await win.webContents.executeJavaScript(check('image-move-prepare'));
const imageKey=async(redo=false)=>{win.webContents.sendInputEvent({type:'keyDown',keyCode:'Z',modifiers:redo?['meta','shift']:['meta']});win.webContents.sendInputEvent({type:'keyUp',keyCode:'Z',modifiers:redo?['meta','shift']:['meta']});await new Promise(r=>setTimeout(r,60));};
await win.webContents.executeJavaScript(check('image-move-up'));await imageKey();await win.webContents.executeJavaScript(check('image-move-undone'));await imageKey(true);await win.webContents.executeJavaScript(check('image-move-redone'));await imageKey();await win.webContents.executeJavaScript(check('image-move-undone'));
await win.webContents.executeJavaScript(check('image-move-down'));await imageKey();await win.webContents.executeJavaScript(check('image-move-undone'));
await win.webContents.executeJavaScript(check('image-lightbox-open'));writeFileSync(join(${JSON.stringify(output)},'notes-image-lightbox.png'),(await win.webContents.capturePage()).toPNG());
win.webContents.sendInputEvent({type:'keyDown',keyCode:'Escape'});win.webContents.sendInputEvent({type:'keyUp',keyCode:'Escape'});await win.webContents.executeJavaScript(check('image-lightbox-closed'));
win.setSize(390,980);await win.webContents.executeJavaScript(check('image-lightbox-open'));writeFileSync(join(${JSON.stringify(output)},'notes-image-lightbox-mobile.png'),(await win.webContents.capturePage()).toPNG());await win.webContents.executeJavaScript("document.querySelector('.asset-image-lightbox [data-close]').click()");await win.webContents.executeJavaScript(check('image-lightbox-closed'));win.setSize(1360,1050);Object.assign(report,await win.webContents.executeJavaScript(check('image-move-restore')));

`;
// Exercise the handles with native mouse input so pointer capture and menu timing are covered.
async function checkTableGripDrag(win, output) {
  win.setContentSize(960, 640);
  const assert = require("node:assert/strict");
  const js = (fn, arg) =>
    win.webContents.executeJavaScript(`(${fn})(${JSON.stringify(arg)})`);
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const until = async (fn, message = "Table drag fixture timed out") => {
    for (let i = 0; i < 100; i++) {
      const value = await fn();
      if (value) return value;
      await wait(30);
    }
    throw Error(message);
  };
  await js(() => {
    location.hash = "/notes";
  });
  await until(() =>
    js(() => !!document.querySelector('[aria-label="新建文稿"]')),
  );
  await js(() => document.querySelector('[aria-label="新建文稿"]').click());
  await until(() => js(() => !!document.querySelector(".tiptap")?.editor));
  await js(() =>
    document
      .querySelector(".tiptap")
      .editor.commands.setContent(
        "<table><tr><th>A</th><th>B</th><th>C</th></tr><tr><td>1</td><td>2</td><td>3</td></tr><tr><td>4</td><td>5</td><td>6</td></tr></table>",
        { contentType: "html" },
      ),
  );
  const grid = () =>
    js(() =>
      Array.from(document.querySelector(".tiptap table").rows, (row) =>
        Array.from(row.cells, (c) => c.textContent).join(""),
      ),
    );
  const mouse = async (type, point, down = false) => {
    await win.webContents.debugger.sendCommand("Input.dispatchMouseEvent", {
      type: {
        mouseMove: "mouseMoved",
        mouseDown: "mousePressed",
        mouseUp: "mouseReleased",
      }[type],
      ...point,
      button: type === "mouseMove" && !down ? "none" : "left",
      buttons: type === "mouseDown" || down ? 1 : 0,
      clickCount: type === "mouseMove" ? 0 : 1,
    });
    await wait(50);
  };
  const cellPoint = (r, c, ratio) =>
    js(
      ([r, c, ratio]) => {
        const b = document
          .querySelector(".tiptap table")
          .rows[r].cells[c].getBoundingClientRect();
        return {
          x: Math.round(b.left + b.width * ratio),
          y: Math.round(b.top + b.height * ratio),
        };
      },
      [r, c, ratio],
    );
  const gripPoint = async (row, r, c) => {
    // Scroll or resize can dismiss the controls after the initial pointer
    // move. Re-enter the cell once using its current bounds, before pressing.
    let polls = 0;
    return until(
      async () => {
        if (polls === 0 || polls === 5) {
          const point = await cellPoint(r, c, 0.5);
          if (polls === 5) point.x++;
          await mouse("mouseMove", point);
        }
        polls++;
        return js(
          ([row, r, c]) => {
            const grip = document.querySelector(
              row ? '[aria-label="行操作"]' : '[aria-label="列操作"]',
            );
            if (!grip) return;
            const b = grip.getBoundingClientRect();
            const cell =
              document.querySelector(".tiptap table").rows[r].cells[c];
            const rect = cell.getBoundingClientRect();
            const x = Math.round(b.left + b.width / 2);
            const y = Math.round(b.top + b.height / 2);
            if (
              row
                ? y < rect.top || y >= rect.bottom
                : x < rect.left || x >= rect.right
            )
              return;
            return { x, y };
          },
          [row, r, c],
        );
      },
      `Missing ${row ? "row" : "column"} grip at cell [${r}, ${c}]`,
    );
  };
  const previewState = () =>
    js(() => {
      const layer = document.querySelector(".writing-table-drag-preview");
      const rect = layer.getBoundingClientRect();
      return {
        cells: [...layer.children].map((cell) => cell.textContent),
        x: rect.x,
        y: rect.y,
        opacity: Number(getComputedStyle(layer).opacity),
        visible: rect.width > 0,
      };
    });
  const reorder = async (row, start, end, ratio) => {
    const source = await gripPoint(row, ...start);
    await mouse("mouseMove", source);
    await mouse("mouseDown", source);
    const pressed = await previewState();
    assert.deepEqual(pressed.cells, row ? ["5", "6", "4"] : ["A", "1", "4"]);
    assert(pressed.visible && pressed.opacity > 0 && pressed.opacity < 1);
    const dest = await cellPoint(...end, ratio);
    await mouse("mouseMove", dest, true);
    await until(
      () => js(() => !!document.querySelector(".writing-table-drop-guide")),
      `Missing ${row ? "row" : "column"} insertion guide after dragging from ${JSON.stringify(source)} to ${JSON.stringify(dest)}`,
    );
    const moving = await previewState();
    assert.equal(moving.x - pressed.x, dest.x - source.x);
    assert.equal(moving.y - pressed.y, dest.y - source.y);
    assert(
      await js(
        ([row, r, c, after]) => {
          const table = document.querySelector(".tiptap table");
          const bounds = table.getBoundingClientRect();
          const edge = table.rows[r].cells[c].getBoundingClientRect();
          const line = document
            .querySelector(".writing-table-drop-guide")
            .getBoundingClientRect();
          return row
            ? Math.abs(
                line.y + line.height / 2 - (after ? edge.bottom : edge.top),
              ) < 1 && line.width === bounds.width
            : Math.abs(
                line.x + line.width / 2 - (after ? edge.right : edge.left),
              ) < 1 && line.height === bounds.height;
        },
        [row, ...end, ratio >= 0.5],
      ),
      "Guide must span the table at the insertion boundary",
    );
    await mouse("mouseUp", dest);
    assert(
      !(await js(
        () =>
          !!document.querySelector(
            ".writing-table-drag-preview:not(:empty),.writing-table-drop-guide",
          ),
      )),
    );
    assert(
      !(await js(() => !!document.querySelector("[data-table-menu]"))),
      "drag opened menu",
    );
  };
  const capture = async (name) => {
    const image = await win.webContents.capturePage();
    writeFileSync(join(output, name + ".png"), image.toPNG());
  };
  const grips = () =>
    js(() =>
      [...document.querySelectorAll(".writing-table-grip svg")].map(
        (icon) => getComputedStyle(icon).opacity,
      ),
    );
  const checkTableGutter = async () => {
    const aligned = await js(() => {
      const block = document.querySelector("[data-table-block]");
      const table = document.querySelector(".tableWrapper").getBoundingClientRect();
      const rail = document.querySelector('[data-table-rail="row"]').getBoundingClientRect();
      const rect = block.getBoundingClientRect();
      const grip = block.querySelector("[draggable]");
      const box = grip.getBoundingClientRect();
      const y = box.top + box.height / 2;
      return Math.abs(y - table.top - 24) <= 1 && rect.left >= 0 &&
        rect.right <= rail.left &&
        grip.contains(document.elementFromPoint(box.left + box.width / 2, y));
    });
    assert(aligned, "Table block grip must be inside the first row and clear of the row rail");
  };
  const rowGrip = await gripPoint(true, 1, 1);
  await checkTableGutter();
  assert.deepEqual(await grips(), ["0", "0"]);
  await capture("table-rails");
  await mouse("mouseMove", rowGrip);
  assert.deepEqual(await grips(), ["1", "0"]);
  const columnGrip = await gripPoint(false, 1, 1);
  await mouse("mouseMove", columnGrip);
  assert.deepEqual(await grips(), ["0", "1"]);
  // The first move hits the rail. React then relocates its single grip, and
  // Chromium may not update :hover on the moved element until the next input.
  const followRail = async (axis, point) => {
    await mouse("mouseMove", point);
    await until(
      () =>
        js(
          ({ axis, x, y }) =>
            document
              .elementFromPoint(x, y)
              ?.closest(".writing-table-grip")
              ?.closest("[data-table-rail]")?.dataset.tableRail === axis,
          { axis, ...point },
        ),
      `Grip did not follow the ${axis} rail to ${JSON.stringify(point)}`,
    );
    const next = { ...point };
    if (axis === "column") next.x++;
    else next.y++;
    await mouse("mouseMove", next);
    await until(
      () =>
        js(
          (axis) =>
            !!document.querySelector(
              '[data-table-rail="' + axis + '"] .writing-table-grip:hover',
            ),
          axis,
        ),
      `Moved ${axis} grip did not receive hover`,
    );
  };
  const lastColumn = await cellPoint(1, 2, 0.5);
  await followRail("column", { ...columnGrip, x: lastColumn.x });
  await capture("table-column");
  const firstRow = await cellPoint(0, 0, 0.5);
  await followRail("row", { ...rowGrip, y: firstRow.y });
  const headerStyles = () =>
    js(() => {
      const rows = document.querySelector(".tiptap table").rows;
      const normal = getComputedStyle(rows[1].cells[1]).backgroundColor;
      return [rows[0].cells[1], rows[1].cells[0], rows[0].cells[0]].map(
        (cell) => getComputedStyle(cell).backgroundColor !== normal,
      );
    });
  assert.deepEqual(await headerStyles(), [true, false, true]);
  await mouse("mouseMove", await cellPoint(0, 0, 0.5));
  const blockButton = await js(() => {
    const box = document
      .querySelector("[data-table-block] button")
      .getBoundingClientRect();
    return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
  });
  await mouse("mouseMove", blockButton);
  await until(
    () => js(() => !!document.querySelector(".writing-table-header-item")),
    "Table block menu did not open on hover",
  );
  const toggle = async (index) => {
    const point = await js((i) => {
      const box = document
        .querySelectorAll(".writing-table-header-item .writing-menu-switch")
        [i].getBoundingClientRect();
      return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
    }, index);
    await mouse("mouseMove", point);
    await mouse("mouseDown", point);
    await mouse("mouseUp", point);
  };
  await toggle(1);
  assert.deepEqual(await headerStyles(), [true, true, true]);
  assert(
    await js(
      () =>
        document.querySelector(".writing-block-menu").getBoundingClientRect()
          .right <=
        document.querySelector(".tiptap table").getBoundingClientRect().left,
    ),
  );
  await capture("table-headers");
  await toggle(0);
  assert.deepEqual(await headerStyles(), [false, true, true]);
  await toggle(1);
  assert.deepEqual(await headerStyles(), [false, false, false]);
  await mouse("mouseMove", await cellPoint(2, 2, 0.5));
  await until(() =>
    js(() => !document.querySelector(".writing-table-header-item")),
  );
  await js(() => document.querySelector(".tiptap").editor.commands.undo());
  assert.deepEqual(await headerStyles(), [false, true, true]);
  const setColumn = async (column, kind) => {
    await js(c => document.querySelector(".tiptap table").rows[1].cells[c].dispatchEvent(
      new MouseEvent("contextmenu",{bubbles:true,cancelable:true,clientX:420,clientY:250})), column);
    await until(() => js(() => !!document.querySelector("[data-column-kind]")), "Column type menu missing");
    await js(() => document.querySelector("[data-column-kind]").click());
    await until(() => js(() => !!document.querySelector("[data-table-menu] [data-kind]")), "Column choices missing");
    await wait(100);
    await capture("table-kind-menu");
    await js(k => document.querySelector('[data-table-menu] [data-kind="'+k+'"]').click(),kind);
    await until(() => js(() => !document.querySelector("[data-table-menu]")), "Column menu stayed open");
  };
  await setColumn(0, "date");
  const tableSource = () => js(() => document.querySelector(".tiptap").editor.getMarkdown());
  assert.match(await tableSource(), /nomi-table-types: date,text,text/);
  await reorder(false, [0, 0], [1, 2], 0.8);
  assert.match(await tableSource(), /nomi-table-types: text,text,date/);
  assert.deepEqual(await grid(), ["BCA", "231", "564"]);
  await reorder(true, [2, 0], [0, 1], 0.2);
  const expected = ["564", "BCA", "231"];
  assert.deepEqual(await grid(), expected);
  assert(
    await js(
      () =>
        document.querySelector(".tiptap table").rows[0].cells[0].tagName ===
        "TH",
    ),
  );
  const flushed = await js(async () => {
    const writes = [];
    window.dispatchEvent(
      new CustomEvent("nomi-flush-documents", {
        detail: { waitUntil: (p) => writes.push(p) },
      }),
    );
    return writes.length > 0 && (await Promise.all(writes)).every(Boolean);
  });
  assert(flushed);
  win.webContents.reload();
  await until(() => js(() => !!document.querySelector(".tiptap table")));
  assert.deepEqual(await grid(), expected);
  assert.deepEqual(await headerStyles(), [false, true, true]);
  assert.match(await tableSource(), /nomi-table-types: text,text,date/);
  await mouse("mouseMove", await cellPoint(2,2,0.5));
  await until(() => js(() => !!document.querySelector(".writing-cell-picker")), "Missing date control");
  await js(() => document.querySelector(".writing-cell-picker").click());
  await until(() => js(() => !!document.querySelector(".column-date-line input")), "Missing date input");
  await js(() => {
    const input = document.querySelector(".column-date-line input");
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, "2024-02-28");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await until(() => js(() => !!document.querySelector('[data-day="2024-02-29"]')));
  await js(() => document.querySelector('[data-day="2024-02-29"]').click());
  await until(() => js(() => document.querySelector(".column-date-line input").value === "2024-02-29"));
  await js(() => document.querySelector(".column-value .property-save").click());
  await until(async () => (await grid())[2]==="232024-02-29", "Date edit changed the wrong cell");
  await js(() => document.querySelector(".tiptap").editor.commands.undo());
  assert.deepEqual(await grid(), expected);
  const grip = await gripPoint(true, 1, 1);
  await mouse("mouseMove", grip);
  await mouse("mouseDown", grip);
  await mouse("mouseUp", grip);
  assert(
    await js(() => !!document.querySelector("[data-table-menu]")),
    "click must open row menu",
  );
  await toggle(0);
  assert.deepEqual(await headerStyles(), [true, true, true]);
  await win.webContents.debugger.sendCommand("Input.dispatchKeyEvent", {
    type: "keyDown",
    key: "Escape",
    code: "Escape",
  });
  await until(() => js(() => !document.querySelector("[data-table-menu]")));
  win.setContentSize(390, 680);
  await js(() => {
    document.documentElement.dataset.theme = "dark";
  });
  await wait(200);
  await mouse("mouseMove", await gripPoint(true, 1, 0));
  assert.deepEqual(await grips(), ["1", "0"]);
  assert.deepEqual(await headerStyles(), [true, true, true]);
  await checkTableGutter();
  await capture("table-narrow");
  win.setContentSize(1150, 800);
  await js(() => {
    document.documentElement.dataset.theme = "light";
    document.querySelector(".tiptap").editor.commands.setContent(
      "<!-- nomi-table-types: text,datetime,time -->\n| 内容 | 收录时间 | 时间 |\n| --- | --- | --- |\n| 随笔 | 2025-04-28T09:08 | 13:02:01 |",
      { contentType: "markdown" },
    );
  });
  const openPicker = async (c) => {
    await mouse("mouseMove", await cellPoint(1, c, 0.5));
    await until(() => js(() => !!document.querySelector(".writing-cell-picker")));
    await js(() => document.querySelector(".writing-cell-picker").click());
    await until(() => js(() => !!document.querySelector(".column-value")));
    await wait(140);
    assert(await js(() => {
      const panel = document.querySelector(".column-value");
      const box = panel.getBoundingClientRect();
      return box.left >= 0 && box.right <= innerWidth && box.top >= 0 && box.bottom <= innerHeight &&
        panel.clientHeight === panel.scrollHeight && panel.clientWidth === panel.scrollWidth;
    }), "Picker should fit in the window without clipping the calendar or actions");
  };
  const closePicker = async (save) => {
    await js(save => document.querySelector(save ? ".column-value .property-save" : ".column-value .property-actions button:nth-last-child(2)").click(),save);
    await until(() => js(() => !document.querySelector(".column-value")));
  };
  await wait(150);
  await openPicker(1);
  await capture("table-datetime");
  assert(await js(() => document.querySelector('[data-day="2025-04-28"]')?.getAttribute("aria-pressed")==="true"));
  await js(() => document.querySelector(".column-clear").click());
  await closePicker(false);
  assert.equal((await grid())[1],"随笔2025-04-28T09:0813:02:01");
  await openPicker(1);
  await js(() => {
    const day = document.querySelector('[data-day="2025-04-28"]');
    day.focus();
    day.dispatchEvent(new KeyboardEvent("keydown",{key:"ArrowRight",bubbles:true,cancelable:true}));
  });
  await until(() => js(() => document.activeElement.dataset.day==="2025-04-29"));
  await js(() => document.activeElement.click());
  await js(() => document.querySelector(".column-time-line .select-trigger").click());
  await until(() => js(() => !!document.querySelector(".column-time-options")));
  await wait(120);
  await capture("table-time-dropdown");
  const hour = await js(() => {
    const option = [...document.querySelectorAll(".column-time-options .select-option")].find(el=>el.textContent==="10");
    const box = option.getBoundingClientRect();
    return { x: Math.round(box.left+box.width/2), y: Math.round(box.top+box.height/2) };
  });
  await mouse("mouseMove", hour);
  await mouse("mouseDown", hour);
  await mouse("mouseUp", hour);
  await until(() => js(() => document.querySelector(".column-time-line .select-value")?.textContent==="10"));
  await closePicker(true);
  await until(async () => (await grid())[1]==="随笔2025-04-29T10:0813:02:01");
  const switchLanguage = async (language) => js((language) => {
    localStorage.setItem("nomi.app-language", language);
    window.dispatchEvent(new StorageEvent("storage", {key:"nomi.app-language"}));
  }, language);
  await switchLanguage("en");
  await wait(120);
  await openPicker(1);
  await capture("table-datetime-en");
  await js(() => document.querySelector(".column-clear").click());
  await win.webContents.debugger.sendCommand("Input.dispatchKeyEvent", {type:"keyDown",key:"Escape",code:"Escape"});
  await until(() => js(() => !document.querySelector(".column-value")), "Escape should close the picker");
  assert.equal((await grid())[1],"随笔2025-04-29T10:0813:02:01");
  await js(() => { document.documentElement.dataset.theme = "dark"; });
  win.setContentSize(390,680);
  await wait(180);
  await openPicker(1);
  await capture("table-datetime-dark");
  await js(() => document.querySelector(".column-clear").click());
  await closePicker(true);
  await until(async () => (await grid())[1]==="随笔13:02:01");
  await openPicker(2);
  assert.equal(await js(() => document.querySelectorAll(".column-time-line .select-trigger").length),3);
  await capture("table-time-seconds");
  await closePicker(false);
  await switchLanguage("zh-Hans");
  win.setContentSize(1500, 720);
  await js(() => {
    document.documentElement.dataset.theme = "light";
    document.querySelector(".tiptap").editor.commands.setContent(
      "表格上方的正文保持原有行宽。\n\n<!-- nomi-table-widths: [470,211,110,153] -->\n" +
      "| 摘录 | 来源 | 日期 | 创建时间 |\n| --- | --- | --- | --- |\n" +
      "| 这是横向延伸到正文两侧的表格。 | 随笔 | 2026-01-01 | 2026-01-01 12:30 |\n\n下方的段落和上方对齐。",
      { contentType: "markdown" },
    );
  });
  const tableFits = () => js(() => {
    const viewport = document.querySelector(".tableWrapper");
    const box = viewport.getBoundingClientRect();
    const before = viewport.previousElementSibling.getBoundingClientRect();
    const after = viewport.nextElementSibling.getBoundingClientRect();
    return box.width > before.width && Math.abs(box.width - 946) <= 1 &&
      Math.abs(before.left - box.left - (box.right - before.right)) <= 1 &&
      before.width === after.width && before.left === after.left &&
      viewport.scrollWidth === viewport.clientWidth && getComputedStyle(viewport).maskImage === "none";
  });
  await until(tableFits, "Wide table did not expand symmetrically around the prose");
  await gripPoint(true, 1, 0);
  await checkTableGutter();
  await capture("table-wide");
  // Simulate a side panel opening without a window resize.
  await js(() => { document.querySelector(".notes-scroll").style.maxWidth = "900px"; });
  await until(() => js(() => {
    const viewport = document.querySelector(".tableWrapper");
    const box = viewport.getBoundingClientRect();
    const rail = document.querySelector('[data-table-rail="row"]')?.getBoundingClientRect();
    return box.width > viewport.previousElementSibling.clientWidth &&
      box.width < 900 && viewport.hasAttribute("data-fade-right") &&
      rail && Math.abs(rail.right - box.left) <= 1;
  }), "Table rails did not follow the available pane width");
  await checkTableGutter();
  await js(() => { document.querySelector(".notes-scroll").style.maxWidth = ""; });
  await until(tableFits);
  win.setContentSize(930, 680);
  const edges = (left, right) => until(() => js(([l, r]) => {
    const viewport = document.querySelector(".tableWrapper");
    const pane = viewport.closest(".notes-scroll");
    return pane.scrollWidth === pane.clientWidth &&
      viewport.scrollWidth > viewport.clientWidth &&
      viewport.hasAttribute("data-fade-left") === l &&
      viewport.hasAttribute("data-fade-right") === r &&
      getComputedStyle(viewport).maskImage.includes("linear-gradient");
  }, [left, right]), "Incorrect scroll hints at " + [left, right]);
  await edges(false, true);
  await until(() => js(() => {
    const rail = document.querySelector('[data-table-rail="row"]');
    const box = document.querySelector(".tableWrapper").getBoundingClientRect();
    return !rail || Math.abs(rail.getBoundingClientRect().right - box.left) <= 1;
  }), "Resized table rail covered the first cell");
  await capture("table-scroll-start");
  const scrollTo = (fraction) => js((x) => {
    const viewport = document.querySelector(".tableWrapper");
    viewport.scrollLeft = x * (viewport.scrollWidth - viewport.clientWidth);
  }, fraction);
  await scrollTo(0.5);
  await edges(true, true);
  await capture("table-scroll-middle");
  await scrollTo(1);
  await edges(true, false);
  win.setContentSize(1500, 720);
  await until(tableFits, "Table scroll hints survived widening the window");
  await js(() => {
    document.querySelector(".tiptap").editor.commands.setContent(
      "<!-- nomi-table-widths: [620,320] -->\n| 摘录 | 来源 |\n| --- | --- |\n" +
        Array.from({ length: 32 }, (_, i) => "| 第 " + (i + 1) + " 条记录 | 随笔 |").join("\n"),
      { contentType: "markdown" },
    );
  });
  // The controls live in a body portal. Probe the same x on either side
  // of the title bar boundary after hovering a partially scrolled table.
  for (const row of [8, 0]) {
    await js((index) => {
      const table = document.querySelector(".tiptap table");
      const pane = table.closest(".notes-scroll");
      pane.scrollTop += table.rows[index].getBoundingClientRect().top -
        pane.getBoundingClientRect().top;
    }, row);
    const grip = await gripPoint(true, row + 1, 0);
    await capture(row ? "table-scrolled-row" : "table-scrolled-header");
    assert(await js(({ x, y, row }) => {
      const table = document.querySelector(".tiptap table");
      const top = table.closest(".notes-scroll").getBoundingClientRect().top;
      const at = (px, py) => document.elementFromPoint(px, py);
      const probeX = row ? x : table.getBoundingClientRect().left + 60;
      return top > 8 && Math.abs(table.rows[row].getBoundingClientRect().top - top) <= 1 &&
        !at(probeX, top - 7).closest(".writing-table-controls") &&
        at(x, top + 4).closest('[data-table-rail="row"]') &&
        !!at(x, y).closest(".writing-table-grip");
    }, { ...grip, row }), "Table controls must stop at the document pane for row " + row);
  }
  await js(() => { document.querySelector(".notes-scroll").scrollTop = 0; });
  win.setContentSize(390, 680);
  await wait(200);
  await js(() => document.querySelector(".tiptap").editor.commands.setContent(
    "<h1>Title</h1><p>First line<br>Second line<br>Last line</p><pre><code>one\ntwo\nthree</code></pre>",
    { contentType: "html" },
  ));
  for (const selector of ["h1", "p", ".writing-code-block"]) {
    const point = await js((selector) => {
      const element = document.querySelector(".tiptap " + selector);
      element.scrollIntoView({block: "center"});
      const rect = element.getBoundingClientRect();
      const line = parseFloat(getComputedStyle(element).lineHeight);
      return { x: rect.left + 32, y: rect.bottom - 6,
        center: rect.top + (selector === ".writing-code-block" ? 24 : line / 2) };
    }, selector);
    await mouse("mouseMove", { x: point.x, y: point.y });
    await until(() => js((center) => {
      const rect = document.querySelector(".writing-block-gutter")?.getBoundingClientRect();
      return rect && Math.abs(rect.top + rect.height / 2 - center) < 1;
    }, point.center), "Gutter misaligned for " + selector);
  }
}
const main = `const {app,BrowserWindow,clipboard}=require('electron');const {execFileSync}=require('node:child_process');const {join,dirname}=require('node:path');const {writeFileSync,readFileSync,mkdirSync}=require('node:fs');const {unzipSync}=require(${JSON.stringify(require.resolve("fflate", { paths: [join(root, "packages/ui")] }))});app.setPath('userData',join(${JSON.stringify(output)},'profile'));
app.whenReady().then(async()=>{const win=new BrowserWindow({show:false,width:1360,height:1050,webPreferences:{sandbox:true,contextIsolation:true,backgroundThrottling:false}});win.webContents.on('console-message',event=>{if(event.message.startsWith('notes-check:')||event.level===3)console.log(event.message.slice(0,800));});const {allowsClipboardWrite}=require(join(${JSON.stringify(output)},'permissions.cjs'));const expectedUrl=require('node:url').pathToFileURL(join(${JSON.stringify(output)},'index.html')).href;win.webContents.session.setPermissionRequestHandler((contents,permission,callback,details)=>callback(allowsClipboardWrite(permission,{...details,mainFrameUrl:contents.mainFrame.url,expectedUrl})));win.webContents.session.setPermissionCheckHandler((contents,permission,_origin,details)=>!!contents&&allowsClipboardWrite(permission,{...details,mainFrameUrl:contents.mainFrame.url,expectedUrl}));let downloaded,csvDownloaded;win.webContents.session.on('will-download',(_e,item)=>{const csv=item.getFilename()==='table.csv';item.setSavePath(join(${JSON.stringify(output)},csv?'table.csv':'article.zip'));item.once('done',()=>{if(csv)csvDownloaded=true;else downloaded=true;});});
try {await win.loadFile(join(${JSON.stringify(output)},'index.html'));const check=phase=>'('+${JSON.stringify(checks.toString())}+')('+JSON.stringify(phase)+')';if(process.env.NOMI_CHECK_IMAGES==='1'){
  await (${checkNoteImages.toString()})(win,${JSON.stringify(output)});
  app.exit(0);return;
}
// One Chromium session keeps page focus across reloads, keyboard input and drags.
win.webContents.debugger.attach("1.3");
await win.webContents.debugger.sendCommand("Emulation.setFocusEmulationEnabled", {enabled:true});
if(process.env.NOMI_CHECK_TABLE_PREVIEW==='1'){
  const frame = await win.webContents.executeJavaScript(check('table-attachments'));
  writeFileSync(join(${JSON.stringify(reports)},'table-attachments.png'),(await win.webContents.capturePage(frame)).toPNG());
  await win.webContents.executeJavaScript(\`document.querySelector('[download="阅读清单.CSV"]').closest(".attachment").querySelector('[data-mode="Card"]').click()\`);
  await win.loadFile(join(${JSON.stringify(output)},'index.html'), {hash:'/notes'});
  await win.webContents.executeJavaScript(check('restored-table-attachments'));
  console.log('CSV and TSV attachment previews passed');app.exit(0);return;
}
if(process.env.NOMI_CHECK_LINKS==='1'){
  const run = phase => win.webContents.executeJavaScript(check(phase));
  const wait = ms => new Promise(resolve=>setTimeout(resolve,ms));
  const shot = async name => writeFileSync(join(${JSON.stringify(output)}, name+'.png'), (await win.webContents.capturePage()).toPNG());
  win.setSize(840,620);
  const link = await run("link-start");
  await wait(80);
  await shot("idle");
  win.webContents.sendInputEvent({type:"mouseMove", ...link});
  const pencil = await run("link-hover");
  await wait(220);
  await shot("underline");
  win.webContents.sendInputEvent({type:"mouseMove", ...pencil});
  await wait(350);
  await shot("hover");
  for(const type of ["mouseDown","mouseUp"]) win.webContents.sendInputEvent({type,button:"left",clickCount:1,...pencil});
  await wait(200);
  await run("link-edit");
  await shot("edit");
  win.setSize(390,670);
  await win.webContents.executeJavaScript("document.documentElement.dataset.theme='dark'");
  await wait(200);
  await run("link-edit");
  await shot("narrow");
  await run("link-save");
  console.log("Link editing: PASS");
  app.exit(0);return;
}
if(process.env.NOMI_CHECK_MATH_FOCUS==='1'){
  const {initial, x, y}=await win.webContents.executeJavaScript(check("math-focus"));
  for(const type of ["mouseMove","mouseDown","mouseUp"]) win.webContents.sendInputEvent({type,button:"left",clickCount:1,x,y});
  const {lingering,reopened}=await win.webContents.executeJavaScript(check("math-sidebar"));
  console.log("Unwanted math highlights", {initial,lingering,reopened});
  if(initial||lingering||reopened)throw Error("Inactive formula highlighted");
  app.exit(0);return;
}
if(process.env.NOMI_CHECK_COLLECTION==='1'){
  await win.webContents.executeJavaScript(check('collection'));
  writeFileSync(join(${JSON.stringify(output)},'collection.png'),(await win.webContents.capturePage()).toPNG());
  await win.webContents.executeJavaScript(check('collection-drag'));
  win.setSize(680,820);
  await win.loadURL(expectedUrl+'#/notes?note=project');
  await win.webContents.executeJavaScript(check('collection-reopen'));
  writeFileSync(join(${JSON.stringify(output)},'collection-narrow.png'),(await win.webContents.capturePage()).toPNG());
  win.setSize(1360,1050);
  await new Promise(r=>setTimeout(r,200));
  const point=await win.webContents.executeJavaScript(check('collection-inline'));
  win.webContents.sendInputEvent({type:'mouseMove',...point});
  await new Promise(r=>setTimeout(r,240));
  writeFileSync(join(${JSON.stringify(output)},'collection-hover.png'),(await win.webContents.capturePage()).toPNG());
  await win.webContents.executeJavaScript(check('collection-move'));
  console.log('Collections passed');app.exit(0);return;
}
if(process.env.NOMI_CHECK_NOTE_PROPERTIES==='1'){
  await win.webContents.executeJavaScript(check('properties'));
  writeFileSync(join(${JSON.stringify(output)},'properties.png'),(await win.webContents.capturePage()).toPNG());
  win.setSize(420,740);
  await win.loadURL(expectedUrl+'#/notes');
  await win.webContents.executeJavaScript(check('properties-reopen'));
  writeFileSync(join(${JSON.stringify(output)},'properties-narrow.png'),(await win.webContents.capturePage()).toPNG());
  win.setSize(1120,820);
  await win.loadURL(expectedUrl+'#/notes');
  await win.webContents.executeJavaScript(check('properties-strip'));
  writeFileSync(join(${JSON.stringify(output)},'property-choices.png'),(await win.webContents.capturePage()).toPNG());
  for(const phase of ["option-details","property-key"]){
    await win.webContents.executeJavaScript(check(phase));
    writeFileSync(join(${JSON.stringify(output)},phase+'.png'),(await win.webContents.capturePage()).toPNG());
  }
  await win.loadURL(expectedUrl+'#/notes');
  const motion = value => win.webContents.debugger.sendCommand("Emulation.setEmulatedMedia", {
    features:[{name:"prefers-reduced-motion",value}]
  });
  await motion("no-preference");
  for (const state of ["compact","expanded"]) {
    await win.webContents.executeJavaScript(check('properties-'+state));
    writeFileSync(join(${JSON.stringify(output)},'properties-'+state+'.png'),(await win.webContents.capturePage()).toPNG());
    if (state === "compact") {
      const point = await win.webContents.executeJavaScript(\`(() => {
        const key = document.querySelector(".note-properties .property-name");
        const box = key.getBoundingClientRect();
        key.nextElementSibling.focus({preventScroll:true});
        return {x:Math.round(box.left + 12), y:Math.round(box.top + 12)};
      })()\`);
      await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent',{type:'mouseMoved',...point});
      await new Promise(r=>setTimeout(r,180));
      const bounds = await win.webContents.executeJavaScript(check("properties-spacing"));
      writeFileSync(join(${JSON.stringify(output)},'properties-spacing.png'),(await win.webContents.capturePage(bounds)).toPNG());
      await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent',{type:'mouseMoved',x:1,y:1});
      await win.webContents.executeJavaScript("document.activeElement.blur()");
      await new Promise(r=>setTimeout(r,180));
    }
  }
  // The first label and icon stay in place while the surrounding rows reflow.
  const labelRect = await win.webContents.executeJavaScript(\`(() => {
    const name = document.querySelector(".property-name");
    const icon = name.querySelector("svg").getBoundingClientRect();
    const text = name.querySelector("span").getBoundingClientRect();
    return {x:Math.floor(icon.left),y:Math.floor(text.top),width:Math.ceil(text.right-icon.left),height:Math.ceil(text.height)};
  })()\`);
  const labelPixels = async () => (await win.webContents.capturePage(labelRect)).toBitmap();
  const before = await labelPixels();
  for (const direction of ["collapse","expand"]) {
    await win.webContents.executeJavaScript(\`(async () => {
      document.querySelector(".property-disclosure").click();
      await Promise.resolve();
      document.querySelector(".property-track").getAnimations()[0].pause();
    })()\`);
    for (const ms of [0,30,60,90,120,150,179]) {
      await win.webContents.executeJavaScript("document.querySelector('.property-track').getAnimations()[0].currentTime="+ms);
      if (!before.equals(await labelPixels())) throw Error("Property label flicker on "+direction+" at "+ms+"ms");
    }
    await win.webContents.executeJavaScript("document.querySelector('.property-track').getAnimations()[0].finish()");
  }
  await win.webContents.executeJavaScript(check("properties-motion"));
  await motion("reduce");
  await win.webContents.executeJavaScript(check("properties-motion"));
  await win.webContents.executeJavaScript("document.documentElement.dataset.theme='dark'");
  await new Promise(r=>setTimeout(r,180));
  writeFileSync(join(${JSON.stringify(output)},'properties-dark.png'),(await win.webContents.capturePage()).toPNG());
  await win.webContents.executeJavaScript("document.documentElement.dataset.theme='light'");
  for (const state of ["editor","kinds"]) {
    await win.webContents.executeJavaScript(check('properties-'+state));
    writeFileSync(join(${JSON.stringify(output)},'properties-'+state+'.png'),(await win.webContents.capturePage()).toPNG());
  }
  await win.webContents.executeJavaScript(check('properties-search'));
  for (const state of ["editor","kinds","filter","ready"]) {
    if (state==="ready") {
      await win.webContents.debugger.sendCommand("Input.dispatchKeyEvent", {type:"keyDown",key:"Enter",code:"Enter",windowsVirtualKeyCode:13});
      await win.webContents.debugger.sendCommand("Input.dispatchKeyEvent", {type:"keyUp",key:"Enter",code:"Enter",windowsVirtualKeyCode:13});
    }
    await win.webContents.executeJavaScript(check('properties-'+state));
    const bounds = await win.webContents.executeJavaScript(\`(() => {
      const panel = document.querySelector(".property-editor").getBoundingClientRect();
      const menu = document.querySelector(".property-kind-menu")?.getBoundingClientRect();
      return {x:Math.floor(panel.left)-24,y:Math.floor(panel.top)-16,
        width:Math.ceil(panel.width)+48,height:Math.ceil((menu?.bottom ?? panel.bottom)-panel.top)+40};
    })()\`);
    writeFileSync(join(${JSON.stringify(output)},'properties-'+state+'-en.png'),(await win.webContents.capturePage(bounds)).toPNG());
  }
  console.log('Note properties passed');app.exit(0);return;
}
if(process.env.NOMI_CHECK_PROTECTED_TASKS==='1'){await win.webContents.executeJavaScript(check('protected-tasks'));console.log('Protected checklist passed');app.exit(0);return;}
if(process.env.NOMI_CHECK_NOTE_SVG==='1'){
  const avif = readFileSync(${JSON.stringify(join(root,"scripts/fixtures/teal.avif"))});
  await win.webContents.executeJavaScript('window.canvasFixture.avif='+JSON.stringify([...avif]));
  await win.webContents.executeJavaScript(check('svg-attachments'));
  await new Promise(r=>{win.webContents.once('did-finish-load',r);win.reload();});
  await win.webContents.executeJavaScript(check('restored-avif'));
  console.log('SVG and AVIF previews, fallback, reload, legacy file and canvas passed');
  app.exit(0);return;
}
if(process.env.NOMI_CHECK_TABLE_DRAG==='1'){await (${checkTableGripDrag.toString()})(win,${JSON.stringify(output)});console.log('Table grip drag passed');app.exit(0);return;}if(process.env.NOMI_CHECK_NOTE_TRASH==='1'){
  win.webContents.session.enableNetworkEmulation({ offline: true });
  await win.webContents.executeJavaScript(check('trash-prepare'));
  await new Promise(r=>setTimeout(r,260));
  writeFileSync(join(${JSON.stringify(output)},'notes-trash-toast.png'),(await win.webContents.capturePage()).toPNG());
  await new Promise(r=>setTimeout(r,5900));
  if(await win.webContents.executeJavaScript("!!document.querySelector('.note-deleted-toast')"))throw Error('Deletion toast did not expire');
  await win.loadURL(expectedUrl+'#/notes');
  await win.webContents.executeJavaScript(check('trash-reopen'));
  for (const phase of ['trash-stack','hierarchy-prepare','hierarchy-delete-open']) await win.webContents.executeJavaScript(check(phase));
  await new Promise(r=>setTimeout(r,180));
  const crop = await win.webContents.executeJavaScript("(()=>{const r=document.querySelector('.note-trash-dialog').getBoundingClientRect();return {x:Math.floor(r.x)-20,y:Math.floor(r.y)-20,width:Math.ceil(r.width)+40,height:Math.ceil(r.height)+40}})()");
  writeFileSync(join(${JSON.stringify(output)},'notes-trash-confirm.png'),(await win.webContents.capturePage(crop)).toPNG());
  await win.webContents.executeJavaScript(check('hierarchy-delete'));
  const {id, x, y} = await win.webContents.executeJavaScript(check('post-delete-click-target'));
  for (const type of ['mouseDown','mouseUp']) win.webContents.sendInputEvent({type, x, y, button:'left', clickCount:1});
  await new Promise(r=>setTimeout(r,80));
  if (await win.webContents.executeJavaScript("document.querySelector('.notes-list-row[data-selected]')?.dataset.noteRow") !== id) throw Error('Mouse could not switch notes after deletion');
  for (const phase of ['hierarchy-restore-trash','hierarchy-restored-width-target','hierarchy-delete','trash-settings-view']) await win.webContents.executeJavaScript(check(phase));
  await new Promise(r=>setTimeout(r,180));
  writeFileSync(join(${JSON.stringify(output)},'notes-trash-settings.png'),(await win.webContents.capturePage()).toPNG());
  await win.webContents.executeJavaScript(check('trash-purge'));
  writeFileSync(join(${JSON.stringify(output)},'report.json'),JSON.stringify({trashUndo:true,trashAfterReopen:true,trashSubtree:true,settingsTrashPurge:true,trashStackBeforeSave:true}));
  app.exit(0);return;
}
const report=await win.webContents.executeJavaScript(check('initial'));Object.assign(report,await win.webContents.executeJavaScript(check('selection-navigation')));if(!await win.webContents.executeJavaScript("(async()=> (await navigator.permissions.query({name:'clipboard-write'})).state==='granted' && (await navigator.permissions.query({name:'clipboard-read'})).state==='denied')()"))throw Error('Clipboard permission boundary failed');report.clipboardWritePolicy=true;
const runImageChecks=async()=>{${imageChecks}};
if(process.env.NOMI_CHECK_NOTE_IMAGES==='1') {await runImageChecks();writeFileSync(join(${JSON.stringify(output)},'report.json'),JSON.stringify({...report,scope:'image-interactions'},null,2));console.log(JSON.stringify(report));app.exit(0);return;}

if(process.env.NOMI_CHECK_NOTION_CLIPBOARD==='1'){await win.webContents.executeJavaScript(check('notion-native-prepare'));win.webContents.paste();Object.assign(report,await win.webContents.executeJavaScript(check('notion-native-result')));}
const hierarchyKey=async(redo=false)=>{for(const type of ['keyDown','keyUp'])win.webContents.sendInputEvent({type,keyCode:'Z',modifiers:redo?['meta','shift']:['meta']});await new Promise(r=>setTimeout(r,60));};
await win.webContents.executeJavaScript(check('hierarchy-prepare'));await hierarchyKey();await win.webContents.executeJavaScript(check('hierarchy-move-undone'));await hierarchyKey(true);await win.webContents.executeJavaScript(check('hierarchy-move-redone'));await win.webContents.executeJavaScript(check('hierarchy-delete'));await hierarchyKey();const sidebarPoint=await win.webContents.executeJavaScript(check('hierarchy-restored-width-target'));await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent',{type:'mouseMoved',...sidebarPoint});await win.webContents.executeJavaScript(check('hierarchy-divider-active'));await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',buttons:1,clickCount:1,...sidebarPoint});for(let i=1;i<=6;i++){await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent',{type:'mouseMoved',button:'left',buttons:1,x:sidebarPoint.x+15*i,y:sidebarPoint.y});await new Promise(r=>setTimeout(r,20));}await win.webContents.executeJavaScript(check('hierarchy-divider-active'));await win.webContents.executeJavaScript(check('hierarchy-width-in-progress'));await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',buttons:0,clickCount:1,x:sidebarPoint.x+90,y:sidebarPoint.y});await win.webContents.executeJavaScript(check('hierarchy-divider-active'));await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent',{type:'mouseMoved',x:sidebarPoint.x+120,y:sidebarPoint.y});Object.assign(report,await win.webContents.executeJavaScript(check('hierarchy-width-result')));writeFileSync(join(${JSON.stringify(output)},'notes-hierarchy.png'),(await win.webContents.capturePage()).toPNG());
await win.webContents.executeJavaScript(check('tree-drag-prepare'));
const treeDrag = async (kind, cancel = false) => {
  const points = await win.webContents.executeJavaScript(check('tree-drag-points-' + kind));

  const pointer = (type, point, down) => win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type, ...point, button: down ? 'left' : 'none', buttons: down ? 1 : 0, clickCount: type === 'mousePressed' || type === 'mouseReleased' ? 1 : 0 });
  await pointer('mouseMoved', points.from, false);
  await pointer('mousePressed', points.from, true);
  for (let i = 1; i <= 10; i++) {
    await pointer('mouseMoved', {x: Math.round(points.from.x + (points.to.x - points.from.x) * i / 10), y: Math.round(points.from.y + (points.to.y - points.from.y) * i / 10)}, true);
    await new Promise(r => setTimeout(r, 15));
  }
  if (kind === 'scroll') {
    points.to = await win.webContents.executeJavaScript(check('tree-drag-top'));
    await pointer('mouseMoved', points.to, true);
  }
  await win.webContents.executeJavaScript(check('tree-drag-preview-' + kind));
  if (kind === 'boundary-after') writeFileSync(join(${JSON.stringify(output)},'notes-tree-child-gap.png'),(await win.webContents.capturePage()).toPNG());
  if (kind === 'nest') writeFileSync(join(${JSON.stringify(output)},'notes-tree-drag.png'),(await win.webContents.capturePage()).toPNG());
  if (cancel) { win.webContents.sendInputEvent({type:'keyDown',keyCode:'Escape'}); win.webContents.sendInputEvent({type:'keyUp',keyCode:'Escape'}); }
  // Release outside without a final move event. The last preview still shows a valid drop.
  const release = kind === 'release-outside' ? { x: 800, y: points.to.y } : points.to;
  await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent',{type:'mouseReleased',...release,button:'left',buttons:0,clickCount:1});

  Object.assign(report, await win.webContents.executeJavaScript(check('tree-drag-result-' + kind)));
};
for(const kind of ['boundary-after','boundary-before','boundary-external']) { await treeDrag(kind); await hierarchyKey(); await win.webContents.executeJavaScript(check('tree-drag-boundary-undone')); }
await treeDrag('nest'); await hierarchyKey(); await win.webContents.executeJavaScript(check('tree-drag-undone')); await hierarchyKey(true); await win.webContents.executeJavaScript(check('tree-drag-redone'));
await treeDrag('invalid'); await treeDrag('cancel', true); await treeDrag('outside'); await treeDrag('release-outside'); await treeDrag('root'); await treeDrag('reorder'); await treeDrag('after'); await treeDrag('noop'); await treeDrag('expand', true); await treeDrag('scroll', true);
await win.webContents.executeJavaScript(check('title-reveal-prepare'));win.webContents.sendInputEvent({type:'mouseMove',x:1100,y:80});const titlePoint=await win.webContents.executeJavaScript(check('title-reveal-idle'));writeFileSync(join(${JSON.stringify(output)},'notes-title-idle.png'),(await win.webContents.capturePage()).toPNG());win.webContents.sendInputEvent({type:'mouseMove',...titlePoint});await win.webContents.executeJavaScript(check('title-reveal-hover'));writeFileSync(join(${JSON.stringify(output)},'notes-title-hover.png'),(await win.webContents.capturePage()).toPNG());await win.webContents.executeJavaScript(check('title-reveal-end'));writeFileSync(join(${JSON.stringify(output)},'notes-title-end.png'),(await win.webContents.capturePage()).toPNG());await win.webContents.debugger.sendCommand('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});await win.webContents.executeJavaScript(check('title-reveal-reduced'));await win.webContents.debugger.sendCommand('Emulation.setEmulatedMedia',{features:[]});win.webContents.sendInputEvent({type:'mouseMove',x:1100,y:80});Object.assign(report,await win.webContents.executeJavaScript(check('title-reveal-reset')));
await win.webContents.executeJavaScript(check('dogfood-title-prepare'));for(const type of ['keyDown','keyUp'])win.webContents.sendInputEvent({type,keyCode:'Enter'});await win.webContents.executeJavaScript(check('dogfood-title-result'));win.webContents.insertText('替换');await win.webContents.executeJavaScript(check('dogfood-replaced'));
const writingHistoryKey=async(redo=false)=>{for(const type of ['keyDown','keyUp'])win.webContents.sendInputEvent({type,keyCode:'Z',modifiers:redo?['meta','shift']:['meta']});await new Promise(r=>setTimeout(r,50));};await writingHistoryKey();await win.webContents.executeJavaScript(check('dogfood-undo-selection'));await writingHistoryKey(true);await win.webContents.executeJavaScript(check('dogfood-redo-selection'));await writingHistoryKey();await win.webContents.executeJavaScript(check('dogfood-undo-selection'));win.webContents.insertText('续');Object.assign(report,await win.webContents.executeJavaScript(check('dogfood-continued')));
const tailPoints=await win.webContents.executeJavaScript(check('tail-prepare'));for(const point of tailPoints){win.webContents.sendInputEvent({type:'mouseMove',...point});win.webContents.sendInputEvent({type:'mouseDown',button:'left',clickCount:1,...point});win.webContents.sendInputEvent({type:'mouseUp',button:'left',clickCount:1,...point});await win.webContents.executeJavaScript(check('tail-clicked'));}win.webContents.insertText('继续输入');Object.assign(report,await win.webContents.executeJavaScript(check('tail-typed')));
const quietPoint=await win.webContents.executeJavaScript(check('quiet-input-prepare'));win.webContents.sendInputEvent({type:'mouseMove',...quietPoint});const plusPoint=await win.webContents.executeJavaScript(check('quiet-plus-target'));await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent',{type:'mouseMoved',...plusPoint});await win.webContents.executeJavaScript(check('quiet-plus-hover'));for(const type of ['mouseMove','mouseDown','mouseUp'])win.webContents.sendInputEvent({type,button:'left',clickCount:1,...quietPoint});await new Promise(r=>setTimeout(r,80));await win.webContents.insertText('静');await win.webContents.executeJavaScript(check('quiet-input-hidden'));win.webContents.sendInputEvent({type:'keyDown',keyCode:'Backspace'});win.webContents.sendInputEvent({type:'keyUp',keyCode:'Backspace'});await win.webContents.executeJavaScript(check('quiet-delete-hidden'));win.webContents.sendInputEvent({type:'mouseMove',x:quietPoint.x-10,y:quietPoint.y});await new Promise(r=>setTimeout(r,150));const secondRow=await win.webContents.executeJavaScript(check('quiet-pointer-restored'));win.webContents.insertText('静');await new Promise(r=>setTimeout(r,80));if(await win.webContents.executeJavaScript("!!document.querySelector('.writing-block-gutter')"))throw Error('Typing in an existing paragraph left the gutter visible');win.webContents.sendInputEvent({type:'mouseMove',...secondRow});await new Promise(r=>setTimeout(r,150));Object.assign(report,await win.webContents.executeJavaScript(check('quiet-row-restored')));writeFileSync(join(${JSON.stringify(output)},'notes-quiet-gutter.png'),(await win.webContents.capturePage()).toPNG());
const edge=await win.webContents.executeJavaScript(check('selection-edge-prepare'));for(const offset of [0,3]){await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent',{type:'mouseMoved',x:edge.x+offset,y:edge.y});await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',buttons:1,clickCount:1,x:edge.x+offset,y:edge.y});for(let i=1;i<=8;i++){await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent',{type:'mouseMoved',button:'left',buttons:1,x:Math.round(edge.x+offset+(edge.toX-edge.x-offset)*i/8),y:Math.round(edge.y+(edge.toY-edge.y)*i/8)});await new Promise(r=>setTimeout(r,15));}await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',buttons:0,clickCount:1,x:edge.toX,y:edge.toY});Object.assign(report,await win.webContents.executeJavaScript(check('selection-edge-result')));win.webContents.sendInputEvent({type:'keyDown',keyCode:'Right'});win.webContents.sendInputEvent({type:'keyUp',keyCode:'Right'});await new Promise(r=>setTimeout(r,180));}
const menuPoints=await win.webContents.executeJavaScript(check('menu-pointer-prepare'));
win.webContents.sendInputEvent({type:'mouseMove',x:menuPoints.caretX,y:menuPoints.caretY});win.webContents.sendInputEvent({type:'mouseDown',button:'left',clickCount:1,x:menuPoints.caretX,y:menuPoints.caretY});win.webContents.sendInputEvent({type:'mouseUp',button:'left',clickCount:1,x:menuPoints.caretX,y:menuPoints.caretY});await new Promise(r=>setTimeout(r,60));win.webContents.sendInputEvent({type:'mouseMove',x:menuPoints.hoverX,y:menuPoints.hoverY});await new Promise(r=>setTimeout(r,60));
const menuTarget=await win.webContents.executeJavaScript(check('menu-pointer-target'));win.webContents.sendInputEvent({type:'mouseMove',...menuTarget});win.webContents.sendInputEvent({type:'mouseDown',button:'left',clickCount:1,...menuTarget});await new Promise(r=>setTimeout(r,80));win.webContents.sendInputEvent({type:'mouseUp',button:'left',clickCount:1,...menuTarget});Object.assign(report,await win.webContents.executeJavaScript(check('menu-pointer-result')));
const hoverMenu=async()=>{await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent',{type:'mouseMoved',x:menuPoints.hoverX,y:menuPoints.hoverY});await new Promise(r=>setTimeout(r,60));const target=await win.webContents.executeJavaScript("(()=>{const rect=document.querySelector('.writing-block-gutter [aria-haspopup=menu] svg:last-child').getBoundingClientRect();return {x:Math.round(rect.left+rect.width/2),y:Math.round(rect.top+rect.height/2)}})()");await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent',{type:'mouseMoved',...target});await win.webContents.executeJavaScript(check('hover-menu-open'));return target;};const hoverTarget=await hoverMenu();for(const type of ['mouseDown','mouseUp'])win.webContents.sendInputEvent({type,button:'left',clickCount:1,...hoverTarget});Object.assign(report,await win.webContents.executeJavaScript(check('hover-menu-closed')));await hoverMenu();await win.webContents.executeJavaScript("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))");
const pointer=await win.webContents.executeJavaScript(check('pointer-prepare'));
await win.webContents.debugger.sendCommand('Input.setInterceptDrags',{enabled:true});
let intercepted;win.webContents.debugger.on('message',(_event,method,params)=>{if(method==='Input.dragIntercepted')intercepted=params.data;});
win.webContents.sendInputEvent({type:'mouseMove',x:pointer.gutterX,y:pointer.gutterY});await new Promise(r=>setTimeout(r,160));await win.webContents.executeJavaScript(check('gutter-hover'));win.webContents.sendInputEvent({type:'mouseMove',x:pointer.gutterX,y:pointer.firstY});await new Promise(r=>setTimeout(r,40));
win.webContents.sendInputEvent({type:'mouseMove',x:pointer.x,y:pointer.y});
win.webContents.sendInputEvent({type:'mouseDown',button:'left',clickCount:1,x:pointer.x,y:pointer.y});
for(let i=1;i<=6;i++){win.webContents.sendInputEvent({type:'mouseMove',x:pointer.x+8*i,y:pointer.y+4*i});await new Promise(r=>setTimeout(r,25));}
for(let i=0;i<40&&!intercepted;i++)await new Promise(r=>setTimeout(r,25));
if(!intercepted)throw Error('Native pointer did not start a block drag');
for(const type of ['dragEnter','dragOver'])await win.webContents.debugger.sendCommand('Input.dispatchDragEvent',{type,x:pointer.toX,y:pointer.toY,data:intercepted});
await win.webContents.debugger.sendCommand('Input.dispatchDragEvent',{type:'dragOver',x:pointer.bodyX,y:pointer.toY,data:intercepted});await new Promise(r=>setTimeout(r,80));await win.webContents.executeJavaScript(check('margin-drag'));await win.webContents.debugger.sendCommand('Input.dispatchDragEvent',{type:'dragOver',x:pointer.rightX,y:pointer.toY,data:intercepted});await new Promise(r=>setTimeout(r,80));await win.webContents.executeJavaScript(check('margin-drag'));await win.webContents.debugger.sendCommand('Input.dispatchDragEvent',{type:'dragOver',x:pointer.toX,y:pointer.toY,data:intercepted});await new Promise(r=>setTimeout(r,80));writeFileSync(join(${JSON.stringify(output)},'notes-drag.png'),(await win.webContents.capturePage()).toPNG());
await win.webContents.debugger.sendCommand('Input.dispatchDragEvent',{type:'drop',x:pointer.toX,y:pointer.toY,data:intercepted});
win.webContents.sendInputEvent({type:'mouseUp',button:'left',clickCount:1,x:pointer.toX,y:pointer.toY});await win.webContents.debugger.sendCommand('Input.setInterceptDrags',{enabled:false});
Object.assign(report,await win.webContents.executeJavaScript(check('pointer-result')));
await new Promise(r=>setTimeout(r,80));writeFileSync(join(${JSON.stringify(output)},'notes-block-menu.png'),(await win.webContents.capturePage()).toPNG());await win.webContents.executeJavaScript("document.documentElement.dataset.theme='dark'");await new Promise(r=>setTimeout(r,80));writeFileSync(join(${JSON.stringify(output)},'notes-block-menu-dark.png'),(await win.webContents.capturePage()).toPNG());win.setSize(390,980);await new Promise(r=>setTimeout(r,150));writeFileSync(join(${JSON.stringify(output)},'notes-block-menu-mobile.png'),(await win.webContents.capturePage()).toPNG());win.setSize(1360,1050);await win.webContents.executeJavaScript("document.documentElement.dataset.theme='light'");
await win.webContents.executeJavaScript("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))");
const codePoint=await win.webContents.executeJavaScript(check('code-preview'));win.webContents.sendInputEvent({type:'mouseMove',...codePoint});Object.assign(report,await win.webContents.executeJavaScript(check('code-hover-result')));writeFileSync(join(${JSON.stringify(output)},'notes-code.png'),(await win.webContents.capturePage()).toPNG());await win.webContents.executeJavaScript("document.documentElement.dataset.theme='dark'");writeFileSync(join(${JSON.stringify(output)},'notes-code-dark.png'),(await win.webContents.capturePage()).toPNG());await win.webContents.executeJavaScript("document.documentElement.dataset.theme='light'");if(process.env.NOMI_CHECK_DESKTOP_CLIPBOARD==='1'){const swift=${JSON.stringify(join(root, "scripts/pasteboard-snapshot.swift"))};const backup=join(${JSON.stringify(output)},'pasteboard.json');const expectedValues=[];execFileSync('/usr/bin/swift',[swift,'save',backup]);try{const codeExpected=await win.webContents.executeJavaScript("document.querySelector('pre code').textContent");expectedValues.push(codeExpected);const point=await win.webContents.executeJavaScript(check('clipboard-code-target'));for(const type of ['mouseMove','mouseDown','mouseUp'])win.webContents.sendInputEvent({type,button:'left',clickCount:1,...point});await win.webContents.executeJavaScript(check('clipboard-code-result'));if((await clipboard.readText())!==codeExpected)throw Error('Native code clipboard mismatch');const tablePoint=await win.webContents.executeJavaScript(check('clipboard-table-target'));const tableExpected=${JSON.stringify('名字\t备注\r\nA,B\t"说""你好"""\r\n多行\t"第一段\n第二段"')};expectedValues.push(tableExpected);for(const type of ['mouseMove','mouseDown','mouseUp'])win.webContents.sendInputEvent({type,button:'left',clickCount:1,...tablePoint});await win.webContents.executeJavaScript(check('clipboard-write-result'));if((await clipboard.readText())!==tableExpected)throw Error('Native table clipboard mismatch');report.nativeClipboardWrite=true;}finally{const current=(await clipboard.readText());execFileSync('/usr/bin/swift',[swift,'restore',backup,expectedValues.includes(current)?current:'']);}}
await win.webContents.executeJavaScript(check('asset-preview'));await new Promise(r=>setTimeout(r,100));writeFileSync(join(${JSON.stringify(output)},'notes-image-caption.png'),(await win.webContents.capturePage()).toPNG());await win.webContents.executeJavaScript(check('pdf-preview'));await new Promise(r=>setTimeout(r,80));writeFileSync(join(${JSON.stringify(output)},'notes-pdf.png'),(await win.webContents.capturePage()).toPNG());win.setSize(390,980);await new Promise(r=>setTimeout(r,180));await win.webContents.executeJavaScript(check('pdf-preview'));writeFileSync(join(${JSON.stringify(output)},'notes-pdf-mobile.png'),(await win.webContents.capturePage()).toPNG());win.setSize(1360,1050);await win.webContents.executeJavaScript(check('selection-preview'));await new Promise(r=>setTimeout(r,100));writeFileSync(join(${JSON.stringify(output)},'notes-selection.png'),(await win.webContents.capturePage()).toPNG());await win.webContents.executeJavaScript("document.documentElement.dataset.theme='dark'");win.setSize(390,980);await new Promise(r=>setTimeout(r,180));writeFileSync(join(${JSON.stringify(output)},'notes-selection-mobile.png'),(await win.webContents.capturePage()).toPNG());win.setSize(1360,1050);await win.webContents.executeJavaScript("document.documentElement.dataset.theme='light'");const latexPreview=await win.webContents.executeJavaScript(check('math-preview'));await win.webContents.insertText(latexPreview+'+1');
win.webContents.undo();
const mathUndo=await win.webContents.executeJavaScript(check('math-native-history'));
if(mathUndo.source!==latexPreview||!mathUndo.latex.endsWith(latexPreview))throw new Error('Formula native undo did not restore source and preview');
win.webContents.redo();
const mathRedo=await win.webContents.executeJavaScript(check('math-native-history'));
if(mathRedo.source!==latexPreview+'+1'||!mathRedo.latex.endsWith(latexPreview+'+1'))throw new Error('Formula native redo did not restore source and preview');
report.formulaNativeHistory=true;
Object.assign(report,await win.webContents.executeJavaScript(check('math-native-result')));await new Promise(r=>setTimeout(r,80));writeFileSync(join(${JSON.stringify(output)},'notes-formula-popup.png'),(await win.webContents.capturePage()).toPNG());await win.webContents.executeJavaScript("document.documentElement.dataset.theme='dark'");win.setSize(390,980);await new Promise(r=>setTimeout(r,180));await win.webContents.executeJavaScript(check('math-native-result'));writeFileSync(join(${JSON.stringify(output)},'notes-formula-popup-mobile.png'),(await win.webContents.capturePage()).toPNG());const formulaOutside=await win.webContents.executeJavaScript(check('math-outside-target'));for(const type of ['mouseMove','mouseDown','mouseUp'])win.webContents.sendInputEvent({type,button:'left',clickCount:1,...formulaOutside});Object.assign(report,await win.webContents.executeJavaScript(check('math-outside-result')));win.setSize(1360,1050);await win.webContents.executeJavaScript("document.documentElement.dataset.theme='light'");await win.webContents.executeJavaScript(check('table-output-preview'));await new Promise(r=>setTimeout(r,100));writeFileSync(join(${JSON.stringify(output)},'notes-table-output.png'),(await win.webContents.capturePage()).toPNG());await win.webContents.executeJavaScript("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))");await win.webContents.executeJavaScript(check('outline-preview'));await new Promise(r=>setTimeout(r,100));writeFileSync(join(${JSON.stringify(output)},'notes-outline-table.png'),(await win.webContents.capturePage()).toPNG());await win.webContents.executeJavaScript(${JSON.stringify("document.querySelector('[aria-label=\"固定目录\"]')?.click()")});await new Promise(r=>setTimeout(r,100));writeFileSync(join(${JSON.stringify(output)},'notes-outline-pinned.png'),(await win.webContents.capturePage()).toPNG());await win.webContents.executeJavaScript(${JSON.stringify("document.querySelector('[aria-label=\"取消固定目录\"]')?.click()")});await win.webContents.executeJavaScript("document.documentElement.dataset.theme='dark'");await new Promise(r=>setTimeout(r,100));writeFileSync(join(${JSON.stringify(output)},'notes-outline-table-dark.png'),(await win.webContents.capturePage()).toPNG());win.setSize(390,980);await new Promise(r=>setTimeout(r,180));if(!await win.webContents.executeJavaScript("document.documentElement.scrollWidth===innerWidth"))throw Error('Outline/table mobile overflow');await win.webContents.executeJavaScript(check('outline-mobile'));writeFileSync(join(${JSON.stringify(output)},'notes-outline-table-mobile.png'),(await win.webContents.capturePage()).toPNG());win.setSize(1360,1050);await win.webContents.executeJavaScript("document.documentElement.dataset.theme='light'");await win.webContents.executeJavaScript(check('empty-preview'));await new Promise(r=>setTimeout(r,80));writeFileSync(join(${JSON.stringify(output)},'notes-empty-menu.png'),(await win.webContents.capturePage()).toPNG());await new Promise(r=>{win.webContents.once('did-finish-load',r);win.reload();});Object.assign(report,await win.webContents.executeJavaScript(check('restored')));await new Promise(r=>setTimeout(r,200));writeFileSync(join(${JSON.stringify(output)},'notes-desktop.png'),(await win.webContents.capturePage()).toPNG());await win.webContents.executeJavaScript("(()=>{const row=document.querySelector('[data-note-row][data-selected]');const r=row.getBoundingClientRect();row.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,button:2,clientX:r.right-12,clientY:r.bottom-6}));})()");await new Promise(r=>setTimeout(r,100));writeFileSync(join(${JSON.stringify(output)},'notes-context.png'),(await win.webContents.capturePage()).toPNG());await win.webContents.executeJavaScript("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))");await win.webContents.executeJavaScript("document.documentElement.dataset.theme='dark'");await new Promise(r=>setTimeout(r,100));writeFileSync(join(${JSON.stringify(output)},'notes-dark.png'),(await win.webContents.capturePage()).toPNG());win.setSize(390,980);await new Promise(r=>setTimeout(r,200));if(!await win.webContents.executeJavaScript("document.documentElement.scrollWidth===innerWidth && document.querySelector('.notes-workspace').getBoundingClientRect().right<=innerWidth+1"))throw Error('Mobile overflow');writeFileSync(join(${JSON.stringify(output)},'notes-mobile.png'),(await win.webContents.capturePage()).toPNG());
await runImageChecks();
if(!csvDownloaded||readFileSync(join(${JSON.stringify(output)},'table.csv'),'utf8')!==${JSON.stringify('﻿名字,备注\r\n"A,B","说""你好"""\r\n多行,"第一段\n第二段"')} )throw Error('CSV download lost content');if(!downloaded)throw Error('No export download');const files=unzipSync(readFileSync(join(${JSON.stringify(output)},'article.zip')));const md=Buffer.from(files['_posts/2026-10-25-transformer.md']||Object.entries(files).find(([p])=>p.startsWith('_posts/'))?.[1]||[]).toString();if(!md.includes('作者的表达')||!md.includes('<iframe'))throw Error('Export missing article or embed');if(!Object.entries(files).some(([path,bytes])=>path.endsWith('.txt')&&Buffer.from(bytes).toString()==='attachment-original')||!Object.keys(files).some(path=>path.endsWith('.png')))throw Error('Attachment originals missing');const snapshot=JSON.parse(Buffer.from(files['transformer.nomi.json']).toString());if(snapshot.notes.length!==1||snapshot.board.placements.length)throw Error('Export leaks unrelated notes or canvas');
for(const [path,bytes] of Object.entries(files)){const dest=join(${JSON.stringify(output)},'export',path);mkdirSync(dirname(dest),{recursive:true});writeFileSync(dest,bytes);}win.setSize(1000,1000);await win.loadFile(join(${JSON.stringify(output)},'export/assets/nomi/transformer/index.html'));await new Promise(r=>setTimeout(r,400));const offline=await win.webContents.executeJavaScript(${JSON.stringify(`(async()=>{const range=document.querySelector('.learning-slider input');if(!range||getComputedStyle(document.querySelector('.nomi-math-block[data-math-align="right"] .katex-display > .katex')).textAlign!=='right'||!document.querySelector('.katex')||!document.body.textContent.includes('作者的表达'))return false;const before=document.querySelector('[data-probability="0"]').textContent;Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(range,'2');range.dispatchEvent(new Event('input',{bubbles:true}));await new Promise(r=>setTimeout(r,40));return document.querySelector('[data-probability="0"]').textContent!==before;})()`)});if(!offline)throw Error('Offline reader failed');writeFileSync(join(${JSON.stringify(output)},'notes-export.png'),(await win.webContents.capturePage()).toPNG());writeFileSync(join(${JSON.stringify(output)},'report.json'),JSON.stringify({...report,offlineRuntime:true,mobile:true},null,2));console.log(JSON.stringify(report));app.exit(0);}catch(e){try{writeFileSync(join(${JSON.stringify(output)},'failure.png'),(await win.webContents.capturePage()).toPNG());}catch{}console.error(e);app.exit(1);}});`;
await writeFile(join(output, "main.cjs"), main);
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
const background = require.resolve("./fixtures/background-electron.cjs");
const child = spawn(require("electron"), [background, join(output, "main.cjs")], {
  cwd: root,
  env,
  stdio: "inherit",
});
const timer = setTimeout(() => {
  console.error("Notes smoke timed out after 120 seconds");
  child.kill("SIGKILL");
}, 120_000);
const code = await new Promise((r) => child.once("exit", (c) => r(c ?? 1)));
clearTimeout(timer);
await rm(join(output, "profile"), { recursive: true, force: true });
if (code === 0 && process.env.NOMI_CHECK_LINKS !== "1" && process.env.NOMI_CHECK_IMAGES !== "1" && process.env.NOMI_CHECK_MATH_FOCUS !== "1" && process.env.NOMI_CHECK_COLLECTION !== "1" && process.env.NOMI_CHECK_NOTE_PROPERTIES !== "1" && process.env.NOMI_CHECK_TABLE_DRAG !== "1" && process.env.NOMI_CHECK_TABLE_PREVIEW !== "1" && process.env.NOMI_CHECK_NOTE_SVG !== "1" && process.env.NOMI_CHECK_PROTECTED_TASKS !== "1") {
  for (const name of process.env.NOMI_CHECK_NOTE_TRASH === "1"
    ? ["report.json", "notes-trash-toast.png", "notes-trash-confirm.png", "notes-trash-settings.png"]
    : process.env.NOMI_CHECK_NOTE_IMAGES === "1"
      ? [
          "report.json",
          "notes-image-lightbox.png",
          "notes-image-lightbox-mobile.png",
        ]
      : [
          "report.json",
          "notes-desktop.png",
          "notes-quiet-gutter.png",
          "notes-hierarchy.png",
          "notes-tree-drag.png",
          "notes-tree-child-gap.png",
          "notes-title-idle.png",
          "notes-title-hover.png",
          "notes-title-end.png",
          "notes-dark.png",
          "notes-context.png",
          "notes-block-menu.png",
          "notes-selection.png",
          "notes-code.png",
          "notes-code-dark.png",
          "notes-image-caption.png",
          "notes-image-lightbox.png",
          "notes-image-lightbox-mobile.png",
          "notes-pdf.png",
          "notes-pdf-mobile.png",
          "notes-selection-mobile.png",
          "notes-formula-popup.png",
          "notes-formula-popup-mobile.png",
          "notes-table-output.png",
          "notes-empty-menu.png",
          "notes-outline-table.png",
          "notes-outline-pinned.png",
          "notes-outline-table-dark.png",
          "notes-outline-table-mobile.png",
          "notes-block-menu-dark.png",
          "notes-block-menu-mobile.png",
          "notes-drag.png",
          "notes-mobile.png",
          "notes-export.png",
        ])
    await copyFile(join(output, name), join(reports, name));
  await rm(output, { recursive: true, force: true });
} else console.error("Evidence:", output);
process.exitCode = code;
