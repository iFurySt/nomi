// Share exactly the same line and blank-line boundaries in both columns.
function readingFlow(sample, line, space, spaceBlanks = true) {
  const lines = sample.split("\n");
  return (
    lines
      .map((s, i) => (i && (spaceBlanks || (s && lines[i - 1])) ? space("enter") : "") + line(s))
      .join("") +
    space("paragraph") +
    line("另一块正文从这里开始。潮水退了，滩涂上只剩一串细小的脚印。")
  );
}

// Computed body paragraphs at https://ifuryst.substack.com/p/gpt-56.
// Only the workbench's 951px unfolded viewport uses the wide site on Duo.
function substackEntry(nomi, pose, sample, sameWidth, asParagraph) {
  const { ios, p, padding } = nomi;
  const wide = !ios || pose[1] === 951;
  const nativeWidth = wide ? 728 : pose[1] - 32;
  const column = sameWidth ? nomi.column : nativeWidth;
  const [size, line] = wide ? [19, 30.4] : [17, 27.2];
  const v = { size, line, enter: asParagraph ? 20 : 0, paragraph: 20 };
  const body = readingFlow(
    sample,
    (s) => `<p class="typeset" style="min-height:${line}px">${esc(s)}</p>`,
    (k) =>
      `<div class="sp" data-value="${v[k]}" style="height:${v[k]}px"></div>`,
    false,
  );
  return {
    p,
    ios,
    padding,
    column,
    w: column + 2 * padding,
    v,
    reference: true,
    html: `<div class="substackText" style="font-size:${size}px;line-height:${line}px;--lineheight:${line}px">${body}</div>`,
    sub: `网页原宽 ${nativeWidth} · ${wide ? "宽屏" : "窄屏"} · 段距 20`,
  };
}

// Each sample is a pure rendering of one platform's values, in logical units.
function specimen(id, v, ios, sample, pose, bodyOnly = false, before = false) {
  const f = ios ? "var(--mobile)" : "var(--desktop)",
    ui = ios ? "var(--system)" : "var(--ui)";
  const font = `font:400 ${v.size}px/${v.line}px ${f};--lineheight:${v.line}px`;
  const block = (k, html, style = "") =>
    `<div class="pick" data-k="${k}" style="${style}">${html}</div>`;
  const space = (k, n = v[k]) =>
    `<div data-k="${k}" data-value="${n}" class="pick sp" style="height:${n}px"></div>`;
  const han = (s) =>
    esc(s).replace(
      /\p{Script=Han}+/gu,
      (run) =>
        `<span style="letter-spacing:${v.tracking}px;${ios ? "font-family:'PingFang SC',Spectral,sans-serif;vertical-align:top" : ""}">${run}</span>`,
    );
  const line = (s) =>
    block(
      "line",
      `<p class="typeset" style="min-height:${v.line}px">${han(s)}</p>`,
    );
  const headingWeight = (k) => {
    if (k === "title") return v.titleWeight;
    return k === "h1" || k === "h2" ? v.majorWeight : v.headWeight;
  };
  const heading = (k, text) =>
    block(
      k + "0",
      text,
      `font-size:${v[k + 0]}px;line-height:${v[k + 1]}px;font-weight:${headingWeight(k)};color:var(--text)`,
    );
  const title = (text) =>
    space("title2") + heading("title", text) + space("title3");
  const row = "display:flex;align-items:center;gap:8px";
  const box = "background:var(--paper);border:1px solid var(--line);";
  const caption = "color:var(--muted);";
  const chip = (label, c = "var(--accent)") =>
    `<span class="pick" data-k="prop2" style="display:inline-flex;align-items:center;gap:.32em;background:color-mix(in srgb,${c} 13%,transparent);color:color-mix(in srgb,${c} 28%,var(--text));font-size:${v.prop2}px;font-weight:${v.chipWeight};padding:${v.chipPadY}em ${v.chipPadX}em;border-radius:${v.chipR}px"><i style="width:${v.dot}em;height:${v.dot}em;border-radius:50%;background:${c}"></i>${label}</span>`;
  const square = (k, s, style = "") =>
    block(
      k,
      s,
      `display:grid;place-items:center;flex:none;width:${v[k]}px;height:${v[k]}px;${style}`,
    );
  const wrap = (html, style = "") => `<div style="${style}">${html}</div>`;
  const article = (html) => wrap(html, font);
  const chrome = (html) => wrap(html, `font:400 ${ios ? 17 : 13}px/1.45 ${ui}`);
  const strip = (html) =>
    wrap(html, `${row};flex-wrap:wrap;margin-bottom:12px`);
  switch (id) {
    case "line-start": {
      const caret =
        '<span style="display:inline-block;width:0;height:1.08em;vertical-align:-.2em;box-shadow:1px 0 0 1px var(--accent)"></span>';
      const label = (s) =>
        wrap(s, `font:500 13px/22px ${ui};color:var(--muted)`);
      const after = (gap, moved, blank) =>
        wrap(
          (blank ? line("走到海边。") + space(gap) : "") +
            wrap(
              (blank ? "" : han("走到海边。")) + (moved ? caret : ""),
              `min-height:${v.line}px`,
            ) +
            space(gap) +
            wrap((moved ? "" : caret) + han("海风吹来。")),
        );
      const columns = (...cells) =>
        wrap(
          cells.join(""),
          "display:grid;grid-template-columns:repeat(3,1fr);gap:16px",
        );
      const example = (name, gap, blank = false) =>
        wrap(
          label(name) +
            columns(
              after(gap, false, blank),
              after(gap, gap === "enter", blank),
              after(gap, true, blank),
            ),
          "border-top:1px solid var(--line);padding:12px 0 20px",
        );
      return article(
        columns(label("按键前"), label("修复前 · 按 ← 后"), label("当前 · 按 ← 后")) +
          example("相邻文字块", "paragraph") +
          example("上一块是手动空行", "paragraph", true) +
          example("同一块内回车 · 原本就能跨行", "enter"),
      );
    }
    case "drop-line": {
      const label = (s) =>
        wrap(s, `font:500 13px/22px ${ui};color:var(--muted)`);
      const example = (current, depth, text = "模型参数量提升") => {
        const ink =
          current || !depth ? "light-dark(#202020,#ececec)" : "#487bff";
        const edge = Math.max(0, depth - 1) * v.indent;
        const start = depth * v.indent;
        const item = wrap(
          wrap(depth === 2 ? "◦" : "2.", "text-align:center") +
            line(text),
          `display:grid;grid-template-columns:${v.indent}px 1fr;margin-left:${edge}px;` +
            (depth
              ? `border-radius:8px;background:color-mix(in srgb,${ink} ${current ? 6 : 9}%, transparent)`
              : ""),
        );
        const bar = (style) =>
          wrap("", `position:absolute;height:2px;background:${ink};${style}`);
        const prefix = depth
          ? bar(
              current
                ? `left:0;width:${Math.max(0, start - 2)}px;opacity:.4`
                : `top:-2px;left:${edge}px;right:0;opacity:.5`,
            )
          : current
            ? ""
            : bar("left:-3px;top:-2px;width:6px;height:6px;border-radius:50%");
        return wrap(
          item +
            wrap(
              prefix + bar(`left:${start}px;right:0`),
              "position:relative;height:2px",
            ),
        );
      };
      const pair = (a, b) =>
        wrap(a + b, "display:grid;grid-template-columns:1fr 1fr;gap:36px");
      return article(
        pair(label("网页拖图到多行项 · 调整前"), label("网页拖图到多行项 · macOS 当前")) +
          pair(...[0, 1].map((depth) => example(true, depth,
            "将图片拖到这段文字的下半部，保持鼠标在文字一侧，观察图片会落在哪个列表项下方。"))) +
          wrap(pair(label("从文件夹拖入 · 调整前"), label("从文件夹拖入 · 与文稿内一致")), "margin-top:24px") +
          pair(example(true, 0), example(true, 1)) +
          wrap(pair(label("文稿内拖动 · 调整前"), label("文稿内拖动 · 当前")), "margin-top:24px") +
          ["独立插入", "归入第 2 项", "归入二级列表项"]
            .map((title, depth) =>
              wrap(
                label(title) +
                  pair(example(false, depth), example(true, depth)),
                "margin-top:18px;border-top:1px solid var(--line);padding-top:12px;display:grid;gap:10px",
              ),
            )
            .join(""),
      );
    }
    case "reading":
      return article(
        (bodyOnly ? "" : title("海边的一天")) +
          readingFlow(sample, line, space),
      );
    case "heading":
      return article(
        title("岛屿来信 · Island Letters") +
          line("一份沿着海岸线整理的观察笔记。") +
          [
            "启程 · Departure",
            "沿海公路 · Coast",
            "旧码头 · Pier",
            "西岸的风 · Wind",
            "落潮时间 · Tide",
            "随身物品 · Notes",
          ]
            .map((h, i) => {
              const key = "h" + (i + 1);
              return (
                space(key + 2) +
                heading(key, "H" + (i + 1) + "　" + h) +
                space(key + 3) +
                line("沿着防波堤往前走，能看见回港的小船。")
              );
            })
            .join(""),
      );
    case "layout": {
      const rail = ios && pose[3] ? v.rail + v.railEdge + v.railGap : 0;
      const a = rail ? v.railGap + rail : v.pageInset;
      const l = pose[3] === "L" ? a : v.pageInset,
        r = pose[3] === "R" ? a : v.pageInset;
      const buttons = rail
        ? wrap(
            square("rail", "•••", box + "border-radius:50%"),
            `position:absolute;top:18px;${pose[3] === "L" ? "left" : "right"}:${v.railEdge}px;font:16px ${ui}`,
          )
        : "";
      const label = `width:min(100%,${v.column}px);margin:auto;outline:1px dashed var(--accent);background:color-mix(in srgb,var(--accent) 4%,transparent)`;
      return article(
        buttons +
          wrap(
            space("top") +
              wrap(
                space("titleTop") +
                  (ios
                    ? title("海边的一天")
                    : wrap(
                        square(
                          "titleIcon",
                          "◩",
                          "font-size:" +
                            v.title0 +
                            "px;width:" +
                            v.title1 +
                            "px;height:" +
                            v.title1 +
                            "px",
                        ) + heading("title", "海边的一天"),
                        row + ";gap:" + v.titleIcon + "px",
                      ) + space("title3")) +
                  line(
                    "从公路转入小巷，视野忽然开阔起来。海风穿过街口，吹动路边一整排写着手绘菜单的小木牌。",
                  ) +
                  space("bottom"),
                label,
              ),
            `padding:0 ${r}px 0 ${l}px;position:relative`,
          ),
      );
    }
    case "list-indent": {
      const item = (marker, text, nested = false) =>
        wrap(
          `<span style="text-align:center">${marker}</span>` + line(text),
          `display:grid;grid-template-columns:${v.indent}px 1fr;padding-left:${nested ? v.indent : 0}px`,
        );
      const stage = (title, ordered, gap) => {
        const nested = gap !== null;
        return wrap(
          wrap(title, `font:500 13px/24px ${ui};color:var(--muted);margin-bottom:8px`) +
            item(ordered ? "1." : "•", ordered ? "ABC" : "xzzx") +
            (nested ? space("nested", gap) : space("item")) +
            item(ordered ? (nested ? "1." : "2.") : (nested ? "◦" : "•"), ordered ? "123" : "", nested) +
            space("item") +
            item(ordered ? (nested ? "2." : "3.") : "•", ordered ? "——-" : "bb"),
        );
      };
      return article([false, true].map((ordered) =>
        wrap(
          stage("缩进前", ordered, null) +
            stage("原缩进", ordered, 0) +
            stage("现行缩进", ordered, v.nested),
          "display:grid;grid-template-columns:repeat(3,1fr);gap:8px;padding:14px 0;border-top:1px solid var(--line)",
        ),
      ).join(""));
    }
    case "list-exit": {
      const unit = ios ? "pt" : "px";
      const label = (s) =>
        wrap(s, `font:500 13px/20px ${ui};color:var(--muted)`);
      const item = (marker, text) =>
        wrap(
          `<span style="text-align:center">${marker}.</span>` + line(text),
          `display:grid;grid-template-columns:${v.indent}px 1fr`,
        );
      const caret = wrap(
        line(""),
        "background:linear-gradient(var(--accent),var(--accent)) left center/2px 1.2em no-repeat",
      );
      const shift = (n) =>
        n ? `${n > 0 ? "下" : "上"}移 ${Math.abs(n)} ${unit}` : "位置不变";
      const previousGap = ios ? 12 : 10;
      const reference = 3 * v.line + 2 * Math.max(v.enter, v.item, v.list, previousGap);
      const column = (title, middle, before, after, note, baseline) =>
        wrap(
          label(title) +
            wrap(
              item(3, "LT") +
                space(before[0], before[1]) +
                middle +
                (after ? space(after[0], after[1]) : "") +
                line("123") +
                wrap(
                  "",
                  `position:absolute;inset:${baseline}px 0 auto;border-top:1px dashed var(--accent)`,
                ),
              `position:relative;margin:8px 0;height:${reference}px`,
            ) +
            label(note),
        );
      const compareGap = (name, gap, unified = false) => {
        const itemGap = unified ? v.item : previousGap;
        const listGap = unified ? v.list : previousGap;
        const value = gap === "item" ? itemGap : gap ? v.enter : 0;
        const before = ["list", listGap];
        const baseline = 3 * v.line + itemGap + listGap;
        return wrap(
          label(`${name} · 空行下方 ${value} ${unit}`) +
            wrap(
              column("按键前", item(4, ""), ["item", itemGap], before, "原位", baseline) +
                column("退出序号", caret, before, gap && [gap, value], shift(value - itemGap), baseline) +
                column(
                  "输入首字",
                  line("字"),
                  before,
                  ["enter", v.enter],
                  shift(v.enter - value),
                  baseline,
                ),
              "display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-top:8px",
            ),
          "margin-top:16px;padding-top:12px;border-top:1px solid var(--line)",
        );
      };
      return article(
        line("test time要提升效果有三个主要办法：") +
          space("list") +
          item(1, "CoT") +
          space("item") +
          item(2, "Latent Space") +
          compareGap("现行 · 统一间距", "enter", true) +
          compareGap("调整前", null) +
          compareGap("提案 A · 沿用列表间距", "item") +
          compareGap("提案 B · 沿用正文段距", "enter"),
      );
    }
    case "list-numbering": {
      const label = (s) => wrap(s, `font:500 13px/22px ${ui};color:var(--muted)`);
      const item = (n, text) => wrap(
        `<span style="text-align:center">${n}.</span>` + line(text),
        `display:grid;grid-template-columns:${v.indent}px 1fr`,
      );
      const caret = wrap(line(""), "background:linear-gradient(var(--accent),var(--accent)) left center/2px 1.2em no-repeat");
      const column = (title, middle, n) => wrap(
        label(title) + item(1, "你好") + space("item") +
        (middle ? middle + space("item") : "") + item(n, "zzz"),
      );
      const stages = (title, n) => wrap(
        label(title) + wrap(
          column("空项", item(2, ""), 3) +
          column("退出编号", caret, n) + column("删除空行", "", n),
          "display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-top:8px",
        ),
        "border-top:1px solid var(--line);padding:12px 0 20px",
      );
      return article(stages("现行 · 接续编号", 2) + stages("调整前", ios ? 3 : 1));
    }
    case "lists": {
      const item = (label, marker = "•") =>
        wrap(
          `<span style="text-align:center">${marker}</span>` + line(label),
          `display:grid;grid-template-columns:${v.indent}px 1fr`,
        );
      const task = (name, on) =>
        wrap(
          square(
            "checkbox",
            on ? "✓" : "",
            `border:1px solid var(--muted);border-radius:3px;font:12px ${ui};${on ? "color:var(--paper);background:var(--text)" : ""}`,
          ) + line(name),
          row + `;gap:${v.checkGap}px`,
        );
      return article(
        line("沿海路线") +
          space("list") +
          item("先到车站，再搭上开往白塔的第一班巴士。", "1.") +
          space("item") +
          item("在海边散步。", "2.") +
          space("nested") +
          wrap(
            item("向东走到渔市，买一张明信片。", "◦") +
              space("item") +
              item("沿着木栈道回码头。", "◦"),
            `padding-left:${v.indent}px`,
          ) +
          space("item") +
          item("在码头等船。", "3.") +
          space("item") +
          item("", "4.") +
          space("list") +
          line("出发前再检查一遍。") +
          space("task-outer") +
          task("带上船票和证件", true) +
          space("task") +
          task("给相机换一张空白存储卡", false) +
          space("task-outer") +
          line("明天早上七点见。"),
      );
    }
    case "structure": {
      const gap = ios ? +(v.ruleGap * v.size).toFixed(2) : v.structure;
      const key = ios ? "ruleGap" : "structure";
      return article(
        line("我在笔记本的第一页写了一句话。") +
          space("structure") +
          block(
            "quotePad",
            "旅行不一定要走很远。有时候只要换一条回家的路，就会看到新的风景。",
            `border-left:${v.quoteEdge}px solid var(--line);padding-left:${v.quotePad}em;${caption}`,
          ) +
          space("structure") +
          line("潮水与时间的关系，可以写成一条曲线。") +
          space("structure") +
          block(
            "structure",
            "h(t) = A sin(ωt + φ)",
            `text-align:center;font-family:Georgia,serif;font-style:italic;padding:${v.formulaPad || 0}em`,
          ) +
          space("structure") +
          line("记录今天的第一次涨潮。") +
          space(key, gap) +
          wrap(
            block(
              "ruleLine",
              "",
              `height:${v.ruleLine}px;background:rgb(128 128 128 / ${v.ruleOpacity}%)`,
            ),
            `min-height:${v.ruleRow || 0}px;display:grid;align-items:center`,
          ) +
          space(key, gap) +
          line("下一页，海岛的夜晚。"),
      );
    }
    case "code": {
      const inline = `font:${v.inline}em ui-monospace,monospace;border-radius:${v.inlineR}px;background:var(--subtle);padding:${v.inlineY}em ${v.inlineX}em`;
      return article(
        `<p>点击 <strong>记录</strong>，在 <i>Journal</i> 的 <span style="color:var(--accent)">今日笔记</span> 中写下 <code class="pick" data-k="inline" style="${inline}">sunrise</code>。</p>` +
          space("structure") +
          wrap(
            block(
              "codeTitle",
              ios
                ? "<span>代码块</span><span>TypeScript</span>"
                : "⌄　TypeScript　　　　复制　 ···",
              `font:500 ${v.codeTitle}px/${ios ? 1.3 : 1.4} ${ui};${caption}` +
                (ios
                  ? "display:flex;align-items:center;justify-content:space-between;height:44px;padding-inline:16px;gap:10px"
                  : "padding:8px 10px"),
            ) +
              block(
                "codeSize",
                "const tide = 1.2;\nconst hour = 6;\n\tobserve(tide, hour);",
                `white-space:pre-wrap;tab-size:${v.tabs};font:${v.codeSize}px/${ios ? v.size * v.codeLH : v.codeSize * v.codeLH}px ui-monospace,Menlo,monospace;padding:${v.codeTop}px ${v.codePad}px ${v.codeBottom}px`,
              ),
            box + `border-radius:${v.codeR}px;background:var(--bg)`,
          ) +
          space("structure") +
          line("保存当天的观察结果。"),
      );
    }
    case "image-delete":
    case "image-external":
    case "image-detach": {
      const names = ["晨光", "远山", "雪村", "山谷", "日落", "夜色"];
      const sky = ["#ffce94", "#99b6d6", "#c6dbda", "#b1c1aa", "#ef9e83", "#7486a7"];
      const photo = (i, faded) =>
        wrap(
          `<svg viewBox="0 0 300 135" aria-hidden="true" style="display:block;width:100%;background:${sky[i]}">
            <circle cx="${65 + i * 31}" cy="39" r="17" fill="#fff6d8"/>
            <path d="M0 97L${190 - i * 20} 28L300 90V135H0Z" fill="#304659" opacity=".45"/>
            <path d="M0 79L114 112L300 58V135H0Z" fill="#263d50" opacity=".85"/>
          </svg>` +
            space("caption") +
            wrap(names[i], `text-align:center;color:#808080;font:${v.capSize}px/${v.capLine}px ${ui}`),
          faded ? "opacity:.38" : "",
        );
      const photos = (ids, dragging = false) =>
        wrap(
          ids.map((i) => photo(i, dragging && i === 0)).join(""),
          `display:grid;grid-template-columns:repeat(${ids.length},1fr);gap:${v.photoGap}px`,
        );
      const label = (s) => wrap(s, `color:var(--muted);font:500 13px/24px ${ui};margin-bottom:8px`);
      const moved = (full) =>
        wrap(
          label(full ? "当前 · 最后一张满宽" : "修复前 · 仍占半宽") +
            photos([0, 5]) + space("image-row") +
            photos([1, 2, 3]) + space("image-row") +
            wrap(photos([4]), full ? "" : `width:calc((100% - 12px)/2);margin:auto`),
        );
      const pair = (a, b) =>
        wrap(a + b, "display:grid;grid-template-columns:1fr 1fr;gap:32px;border-top:1px solid var(--line);margin-top:24px;padding-top:16px");
      if (id === "image-delete") {
        const deleted = (fill) =>
          wrap(
            label(fill ? "当前 · 按原比例铺满" : "修复前 · 保留原宽") +
              wrap(photos([0, 2, 3]), fill ? "" : `width:calc(75% - ${v.photoGap / 4}px);margin:auto`) +
              space("image-row") +
              wrap(photos([4]), fill ? "" : "width:calc(50% - 6px);margin:auto"),
          );
        return article(
          label("删除前") + photos([0, 1, 2, 3]) + space("image-row") + photos([4, 5]) +
            pair(deleted(false), deleted(true)),
        );
      }
      if (id === "image-external") {
        const paragraph = line("船驶出海湾，晨光落在远山上。");
        const example = (text, beside) => {
          const target = text ? paragraph : photo(1);
          const marker = beside
            ? `top:0;bottom:${text ? 0 : v.caption + v.capLine}px;width:2px;${text ? "left" : "right"}:-6px`
            : "left:0;right:0;height:2px;bottom:-4px";
          return wrap(
            label(beside ? "当前 · 竖线" : "修复前 · 横线") +
              wrap(target + wrap("", `position:absolute;background:currentColor;${marker}`), "position:relative") +
              space("image-row") + label("松手后") +
              (beside
                ? text
                  ? wrap(photo(0) + paragraph, "display:grid;grid-template-columns:1fr 1fr;gap:52px")
                  : photos([1, 0])
                : target + space("image-row") + photo(0)),
          );
        };
        return article(
          label("拖到图片右侧") + pair(example(false, false), example(false, true)) +
          label("拖到正文左侧") + pair(example(true, false), example(true, true)) +
          label("同时拖入「雪村」「山谷」到「远山」右侧") +
          pair(
            wrap(label("修复前 · 另起一行") + photos([1]) + space("image-row") + photos([2, 3])),
            wrap(label("当前 · 按文件顺序并排") + photos([1, 2, 3])),
          ),
        );
      }
      const result = (detach) =>
        wrap(
          label(detach ? "当前 · 独立成行" : "修复前 · 仍在原行") +
            line("沿途的风景。") +
            space("image-text") +
            (detach
              ? photos([0]) + space("image-row") + photos([1, 2, 3])
              : photos([0, 1, 2, 3])) +
            space("image-row") +
            photos([4, 5]),
        );
      return article(
        label("松手前 · 通栏横线") +
          line("沿途的风景。") +
          wrap("", `height:${v["image-text"]}px;background:linear-gradient(currentColor,currentColor) center/100% 2px no-repeat`) +
          photos([0, 1, 2, 3], true) +
          pair(result(false), result(true)) +
          label("再把「夜色」拖到「晨光」右侧竖线") +
          pair(moved(false), moved(true)),
      );
    }
    case "image-loading": {
      const photo = (name) => wrap(
        `<div class="photoSlot" data-name="${name}">` + (before && ios ? "" :
          !ios || !$("photoIcon").checked
            ? '<div class="skeleton photoSkeleton" role="img" aria-label="图片加载中" style="aspect-ratio:16/9"></div>'
            : `<div class="photoSkeleton iconDraft" role="img" aria-label="图片加载中" style="aspect-ratio:16/9">
             <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true">
               <rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8" cy="8" r="1.6"/>
               <path d="M21 14l-5-5L5 20"/>
             </svg>
           </div>`) + "</div>" +
        space("caption") +
        block("capSize", name, `text-align:center;color:#808080;font:${v.capSize}px/${v.capLine}px ${ios ? f : ui}`),
      );
      return article(
        line("整理旅行照片时，又想起了山里的冬天。") +
        space("image-text") +
        wrap(photo("窗外的雪山") + photo("山间小屋"),
          `display:grid;grid-template-columns:1fr 1fr;gap:${v.photoGap}px`) +
        space("image-row") +
        photo("日落远山") +
        space("image-text") +
        line("太阳落山后，村里的灯一盏盏亮了起来。"),
      );
    }
    case "media": {
      const sea = (n) =>
        `<svg viewBox="0 0 400 120" aria-label="海岛插图" style="display:block;width:100%;border-radius:${v.capRadius}px;background:${n ? "#f7d9bc" : "#cfdfec"}"><circle cx="${n ? 110 : 273}" cy="38" r="19" fill="#fff5dc"/><path d="M0 80 Q48 40 117 59 T224 64 Q310 48 400 78 V120H0Z" fill="${n ? "#bb8172" : "#8aa9a8"}"/><path d="M0 76 Q100 68 198 80 T400 71 V120H0Z" fill="${n ? "#986d70" : "#5b858e"}"/><path d="M0 90 Q100 85 180 98 T400 77 V120H0Z" fill="${n ? "#685766" : "#365f70"}"/><path d="M189 62h14l-3 4h-9z M196 45v15h-8z" fill="#fff8ef"/></svg>`;
      return article(
        line("清晨的第一班船从对岸驶来。") +
          space("image-text") +
          sea(0) +
          space("caption") +
          block(
            "capSize",
            "海湾 · 06:30",
            `text-align:center;font:${v.capSize}px/${v.capLine}px ${ios ? f : ui};color:#808080`,
          ) +
          space("image-row") +
          wrap(
            sea(1) + sea(0),
            `display:grid;grid-template-columns:1fr 1fr;gap:${v.photoGap}px`,
          ) +
          space("image-text") +
          line("傍晚，山影一直落到水面。"),
      );
    }
    case "compression-retry": {
      if (ios) return chrome(strip("Duo · 仅查看已压缩图片的记录，无批量压缩入口。"));
      const lineStyle = "display:grid;align-items:center;grid-template-columns:156px repeat(6,1fr);min-height:" + v.batchCell + "px;text-align:center";
      const cells = (values, selected) => wrap(values.map((value, i) => wrap(value,
        "padding:8px 0;border-radius:8px;" + (i === selected ? "background:#39aa6a24" : ""))).join(""), lineStyle);
      const batch = (retry) => block("batchWidth",
        cells(["原图", "JPG 高画质", "JPG 均衡", "WebP 高画质", "WebP 均衡", "PNG 智能", "PNG 无损"]) +
        cells(["海岸.jpg · 2.3 MB", "1.4 MB", "911 KB", "895 KB", "547 KB", "—", "—"], 3) +
        (retry ? wrap(wrap("灯塔.png", "") + wrap('处理失败 <span title="重试 灯塔.png" style="font-size:15px">↻</span>', "grid-column:2/8;color:var(--muted);text-align:left"), lineStyle) : "") +
        cells(["插图.png · 42 KB", "—", "—", "19 KB", "15 KB", "10 KB", "11 KB"]) +
        wrap("1 / 2　　2.34 MB → 937 KB　　✓ 应用", "border-top:1px solid var(--line);padding:12px 4px"),
        box + "padding:8px;border-radius:12px;font-size:12px;max-width:" + v.batchWidth + "px");
      return chrome(strip("macOS 与 Web · 调整前　只显示失败数量") + batch(false) + strip("读取或处理失败 1 张") +
        strip("当前 · 失败行留在原位，点击圆形箭头只处理灯塔.png") + batch(true) +
        strip("重试时保留其他选择，暂停应用。成功后默认保留原图。"));
    }
    case "compression":
    case "compression-manual": {
      const comparison = id === "compression-manual";
      if (ios) return chrome(
        strip("同步前 · 原件预览") + "海岸.heic　6.29 MB" +
        strip("同步后 · Mac 已选 JPEG 高画质") +
        "海岸.jpg　1.40 MB<br>HEIC 6.29 MB → JPEG 1.40 MB　−77.7%" +
        strip("七种姿态均沿用大图预览，无压缩入口"),
      );
      const single = (options, selected) => block("compressionGap",
        options.map(([name, size], i) => wrap(
          block("compressionLabel", name, "font-size:" + v.compressionLabel + "px") +
          block("compressionSize", size, "font-size:" + v.compressionSize + "px;color:#ccc"),
          "padding:7px;border-radius:8px;" + (i === selected ? "background:#ffffff20;box-shadow:inset 0 0 0 1px #fffc" : ""),
        )).join(""),
        row + ";background:#212123;color:white;padding:6px;border-radius:12px;flex-wrap:wrap;gap:" + v.compressionGap + "px");
      const batch = (manual) => block("batchWidth", [
        ["原图", "JPG 高画质", "JPG 均衡", "WebP 高画质", "WebP 均衡", "PNG 智能压缩", "PNG 无损"],
        ...(manual ? [["海岸 · HEIC<br>6.29 MB", "1.40 MB", "911.0 KB", "894.7 KB", "547.1 KB", "—", "—"]] : []),
        ["插图 · PNG<br>42.2 KB", "—", "—", "18.7 KB", "15.1 KB", "10.3 KB", "11.1 KB"],
      ].flatMap((cells, r) => cells.map((cell, c) => block("batchCell", cell,
        "display:grid;align-content:center;text-align:center;border-radius:7px;min-height:" + v.batchCell + "px;" +
        (r && !manual && c === 5 ? "background:#39aa6a24" : "")))).join(""),
        box + "display:grid;grid-template-columns:1.3fr repeat(6,1fr);padding:5px;border-radius:12px;font-size:12px;max-width:" + v.batchWidth + "px");
      const png = [["原图", "42.2 KB"], ["WebP 高画质", "18.7 KB"], ["WebP 均衡", "15.1 KB"], ["PNG 智能压缩", "10.3 KB"], ["PNG 无损", "11.1 KB"]];
      return chrome(
        (comparison
          ? strip("调整前 · 海岸 HEIC 无压缩入口，插图 PNG 自动选档") +
            strip("智能推荐 · PNG 智能压缩") + single(png, 3) +
            strip("批量压缩 · 智能推荐") + batch(false)
          : "") +
        strip("当前 · macOS 单图从原件压缩，手动选择后确认") +
        single([["原图", "6.29 MB"], ["JPEG 高画质", "1.40 MB"], ["JPEG 均衡", "911.0 KB"], ["WebP 高画质", "894.7 KB"], ["WebP 均衡", "547.1 KB"]], 0) +
        strip("macOS 与 Web · 插图 PNG") + single(png, 0) +
        strip("批量压缩 · 点击单元格或列头选档，Web 仅显示插图行") + batch(true) +
        strip("0 / 2　默认保留原图，选档后可应用。不可用的档位保留原图。"),
      );
    }
    case "table": {
      const rows = [
        ["站点", "班次", "备注"],
        ["南岸", "07:20", "轮渡"],
        ["北湾", "09:15", "步行至灯塔"],
      ];
      const table = rows
        .map((r, i) =>
          wrap(
            r
              .map((x, j) =>
                block(
                  "tableSize",
                  x +
                    (i === 2 && j === 2
                      ? space("cellP", v.cellP || 0) + "原路返回"
                      : ""),
                  `padding:${v.cellY}px ${v.cellX}px;min-height:${v.tableRow}px;${j ? "border-left:1px solid var(--line);" : ""}`,
                ),
              )
              .join(""),
            `display:grid;grid-template-columns:1fr 1fr 1.5fr;${i ? "border-top:1px solid var(--line)" : "background:var(--bg);font-weight:600"}`,
          ),
        )
        .join("");
      return chrome(
        article(line("周末的船班")) +
          space(ios ? "tableTop" : "structure") +
          wrap(
            table,
            box +
              `overflow:hidden;font-size:${v.tableSize}px;line-height:${v.tableLine}px;border-radius:${v.tableR}px`,
          ) +
          space(ios ? "tableAfter" : "structure") +
          block(
            "tabSize",
            "▤　行程表　　　　▥　看板",
            row +
              `;font-size:${v.tabSize}px;min-height:${v.tabHeight}px;${caption}`,
          ) +
          ["沿海步道", "旧城地图", "日落时间"]
            .map((x, i) =>
              wrap(
                block("record", x, `font-size:${v.record}px`) +
                  block(
                    "details",
                    ["出行", "收藏", "随笔"][i],
                    `font-size:${v.details}px;${caption}`,
                  ),
                row +
                  ";justify-content:space-between;border-top:1px solid var(--line);padding:8px 6px",
              ),
            )
            .join(""),
      );
    }
    case "props": {
      const field = (label, value, wide) =>
        wrap(
          block("prop0", label, `font-size:${v.prop0}px;${caption}`) +
            block(
              "prop1",
              value,
              `display:flex;flex-wrap:wrap;gap:${v.chipGap}px;font-size:${v.prop1}px`,
            ),
          wide
            ? `min-height:${v.row}px;display:grid;align-items:center;gap:${v.colGap}px;grid-template-columns:clamp(85px,24%,${v.offset - v.colGap}px) 1fr`
            : row + `;gap:${v.inlineGap + v.inset * 2}px`,
        );
      const bar = (s) =>
        wrap(
          s,
          `font:400 ${v.prop1}px/${v.prop3}px ${ui};border-bottom:1px solid var(--line);padding-bottom:10px`,
        );
      return article(
        title("短篇集 · 初稿") +
          bar(
            wrap(
              field("⊙ 文体", chip("随笔")) +
                field("☷ 线索", chip("船票", "#c67e41") + " +5") +
                square("propBtn", "⌄"),
              row + `;flex-wrap:wrap;gap:${v.groupGap + v.inset * 2}px`,
            ),
          ) +
          space("title3") +
          line("展开后的属性") +
          space("title3") +
          bar(
            field("≡ 题眼", "末班船", true) +
              field("⊙ 文体", chip("随笔"), true) +
              field(
                "☷ 线索",
                ["船票", "明信片", "汽笛", "鱼摊", "硬币", "雨水"]
                  .map((s, i) =>
                    chip(s, ["#c67e41", "#8870bf", "#418a6b"][i % 3]),
                  )
                  .join(""),
                true,
              ) +
              field("◷ 日期", "未填写", true),
          ),
      );
    }
    case "pop": {
      const panel =
        box +
        `margin:auto;box-shadow:0 6px 24px #1111;border-radius:${v.panelR ?? 22}px;max-width:100%;`;
      return chrome(
        wrap(
          wrap(
            block("panelName", "≡　题眼", `font-size:${v.panelName}px;flex:1`) +
              square(
                "panelBtn",
                '<svg style="width:16px;height:18px" viewBox="0 0 20 22" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M2 5h16 M7 5V2h6v3 M4 5l1 15h10l1-15 M8 9v7 M12 9v7"/></svg>',
                caption,
              ),
            row + `;min-height:${v.panelKey}px`,
          ) +
            space("panelGap", v.panelGap ?? 8) +
            wrap(
              "<span style='flex:1'>≡　文本　⌄</span>" +
                square("panelBtn", "×") +
                square(
                  "panelBtn",
                  square(
                    "panelTick",
                    "✓",
                    "border-radius:50%;background:var(--text);color:var(--paper)",
                  ),
                ),
              row,
            ),
          panel +
            `width:${v.panelW}px;padding:${ios ? 12 : v.panelPad}px ${v.panelPad}px`,
        ) +
          "<div style='height:20px'></div>" +
          wrap(
            wrap(
              "⌕　搜索或新建选项",
              caption +
                "padding:8px;background:var(--bg);border-radius:9px;margin-bottom:6px",
            ) +
              ["船票", "明信片", "汽笛", "鱼摊"]
                .map((s, i) =>
                  block(
                    "optionRow",
                    "⠿　" +
                      wrap(
                        s,
                        `background:var(--tint);color:var(--accent);padding:2px 8px;border-radius:6px;font-size:${v.optionText}px`,
                      ) +
                      `<span style="margin-left:auto">${i ? "" : "✓　"}···</span>`,
                    row + `;min-height:${v.optionRow}px`,
                  ),
                )
                .join(""),
            panel + `width:${v.optionW ?? v.panelW}px;padding:12px`,
          ),
      );
    }
    case "interactive": {
      const bars = [36, 55, 76, 60, 84, 70, 49, 38, 60, 72, 84, 68, 46, 36];
      return chrome(
        wrap(
          block(
            "lab0",
            "潮汐变化　 1.2 m",
            `font-size:${v.lab0}px;line-height:${v.labHeadLH};font-weight:600`,
          ) +
            space("labGap") +
            block(
              "lab1",
              "未来十四小时",
              `font-weight:600;font-size:${v.lab1}px`,
            ) +
            wrap(
              bars
                .map(
                  (n) =>
                    `<i style="flex:1;height:${n}%;background:var(--accent);opacity:${n === 84 ? 1 : 0.4};border-radius:3px 3px 0 0"></i>`,
                )
                .join(""),
              "height:110px;display:flex;gap:5px;align-items:end;border-bottom:1px solid var(--line)",
            ) +
            space("labGap") +
            block(
              "lab3",
              "06:00　　　　　12:00　　　　　18:00",
              `font-size:${v.lab3}px;${caption}`,
            ) +
            space("labGap") +
            block("lab2", "观测地点") +
            space("labGap") +
            wrap(
              ["南岸", "北湾", "东港"]
                .map((s, i) =>
                  block(
                    "control",
                    s,
                    `min-height:${v.control}px;display:grid;place-items:center;padding:2px 10px;border-radius:7px;background:${i ? "var(--bg)" : "var(--tint)"}`,
                  ),
                )
                .join(""),
              row + `;flex-wrap:wrap;gap:${v.labRow}px`,
            ),
          box +
            `border-radius:${v.labR}px;padding:${v.pad0}px ${v.pad1}px;font-size:${v.lab2}px;line-height:${v.labLH}`,
        ),
      );
    }
    case "file":
      return chrome(
        ["航行手册.pdf", "照片清单.csv"]
          .map((x, i) =>
            wrap(
              `<span style="font-size:22px">▤</span>` +
                wrap(
                  block(
                    "filename",
                    x,
                    `font:500 ${v.filename}px/${v.fileline}px ${ui}`,
                  ) +
                    space("fileGap") +
                    block(
                      "fileMeta",
                      i ? "CSV · 36 KB" : "PDF · 1.8 MB",
                      caption + `font-size:${v.fileMeta}px`,
                    ),
                ),
              box +
                row +
                `;margin-bottom:12px;border-radius:10px;gap:${v.fileIconGap}px;min-height:${v.fileMin}px;padding:${v.fileY}px ${v.fileX}px`,
            ),
          )
          .join("") +
          (ios
            ? block(
                "refSize",
                "▧　返回旅行计划　　　　　›",
                row + `;min-height:${v.refMin}px;font-size:${v.refSize}px`,
              )
            : ""),
      );
    case "sidebar": {
      const [, width, column] = pose;
      const inset = width <= 600 ? 46 : v.pageInset;
      const side = width === column ? "" : wrap(
        ["Nomi", "＋　新文稿", "◇　画布", "文稿", "海边的一天", "岛上的灯塔"].map((s, i) =>
          wrap(s, `padding:0 10px;line-height:30px;border-radius:10px;background:${i === 4 ? "var(--line)" : "transparent"};margin-top:${i === 3 ? 16 : 0}px`),
        ).join(""),
        `width:260px;padding:12px;background:var(--bg);font-size:${v.navSize}px`,
      );
      const body = article(title("海边的一天") + readingFlow(sample, line, space));
      return chrome(wrap(side + wrap(
        wrap("海边的一天", "line-height:40px;padding-inline:16px;color:var(--muted)") +
          wrap(body, `max-width:${v.column + 2 * inset}px;margin:auto;padding:12px ${inset}px`),
        `width:${column}px`,
      ), "display:flex;height:360px;overflow:hidden"));
    }
    case "nav": {
      const side = wrap(
        ["旅行计划", "海边的一天", "船班与路线", "摄影手记"]
          .map((s, i) =>
            block(
              "navSize",
              `<span style="font-size:${v.navIcon ?? 17}px">▧</span>${s}`,
              row +
                `;padding:0 8px;font-size:${v.navSize}px;line-height:${v.navLine ? v.navLine + "px" : "normal"};min-height:${v.navRow}px;border-radius:${v.navR ?? 9}px;background:${i === 1 ? "var(--line)" : "transparent"}`,
            ),
          )
          .join(""),
        `display:grid;gap:${v.navGap ?? 0}px;background:var(--bg);padding:10px;border-radius:10px;align-self:start`,
      );
      return chrome(
        wrap(
          side +
            wrap(
              (ios
                ? ""
                : block(
                    "crumb",
                    `旅行计划　/　<span style="font-weight:${v.crumbWeight}">海边的一天</span>`,
                    row +
                      `;font-size:${v.crumb}px;min-height:${v.crumbH}px;margin-bottom:12px`,
                  )) +
                article(
                  title("海边的一天") +
                    line(
                      "早上七点，我从车站出发。沿着码头走了十分钟，正好赶上开往北湾的第一班渡船。",
                    ),
                ),
            ),
          `display:grid;grid-template-columns:${ios ? "1fr" : "minmax(150px,34%) 1fr"};gap:24px`,
        ),
      );
    }
    case "actions": {
      const tools = (k) =>
        wrap(
          (ios ? ["B", "I", "U", "S", "≡", "…", "✓"] : k === "mini" ? ["⌄", "Aa", "…", "⧉"] : ["✧", "B", "I", "S", "‹›", "↗", "T×", "∑", "≡"])
            .map(
              (s, i) =>
                (i === (ios ? 6 : 7)
                  ? block(
                      "toolRule",
                      "",
                      `height:${v.toolRule}px;width:1px;background:var(--line)`,
                    )
                  : "") +
                square(
                  k,
                  s,
                  `font-size:${ios ? v.formatIcon : 15}px;font-weight:${i ? 400 : 700};background:${i ? "transparent" : "var(--subtle)"};border-radius:50%`,
                ),
            )
            .join(""),
          box +
            row +
            `;width:fit-content;max-width:100%;flex-wrap:nowrap;overflow-x:auto;padding:${v.toolPad ?? 0}px;gap:${v.toolGap ?? 2}px;border-radius:${k === "mini" ? 9 : v.toolR}px;box-shadow:0 4px 15px #1111`,
        );
      return chrome(
        strip("格式工具栏") +
          tools("tool") +
          "<div style='height:24px'></div>" +
          (ios
            ? strip("文稿边缘操作") +
              square("railBtn", "•••", box + "border-radius:50%")
            : strip("紧凑工具栏") + tools("mini")),
      );
    }
    case "interface": {
      const u = (k) => v["ui-" + k],
        spacer = space("ui-gap");
      const menuItem = (icon, label, selected = false) =>
        block(
          "ui-menu-row",
          square("ui-menu-icon", icon, `font-size:${u("menu-icon")}px`) +
            label +
            (selected ? '<span style="margin-left:auto">✓</span>' : ""),
          row +
            `;min-height:${u("menu-row")}px;padding:4px 9px;border-radius:${u("nav-radius")}px;` +
            (selected ? "background:var(--subtle);font-weight:500" : ""),
        );
      const viewMenu = (label, minimum) =>
        wrap(
          strip(label) +
            wrap(
              wrap(menuItem("▤", "Document", true), `min-height:${minimum}px`) +
                block(
                  "viewSeparator",
                  "",
                  `height:1px;background:var(--line);margin:${v.viewSeparator}px 4px`,
                ) +
                menuItem("＋", "Add view"),
              box + `padding:5px;border-radius:${u("menu-radius")}px`,
            ),
          "width:236px",
        );
      return chrome(
        wrap(
          wrap(
            viewMenu("调整前 · 最小高度 40", 40) +
              viewMenu("当前 · 跟随菜单行高", u("menu-row")),
            row + ";align-items:flex-start;flex-wrap:wrap;gap:20px",
          ) +
            space("ui-section-gap") +
            block(
              "ui-page-title",
              "通用设置",
              `font-size:${u("page-title")}px;font-weight:600`,
            ) +
            space("ui-title-gap") +
            block(
              "searchHeight",
              "⌕　搜索文稿",
              row +
                `;background:var(--bg);height:${v.searchHeight}px;padding:0 ${u("inset")}px;font-size:${u("heading")}px;border-radius:8px`,
            ) +
            space("ui-section-gap") +
            block(
              "ui-dialog-title",
              "阅读偏好",
              `font-size:${u("dialog-title")}px;font-weight:600`,
            ) +
            spacer +
            wrap(
              ["外观", "字体", "语言"]
                .map((s) =>
                  block(
                    "ui-nav-row",
                    s,
                    row +
                      `;border-radius:${u("nav-radius")}px;min-height:${u("nav-row")}px;background:var(--bg);padding:0 9px`,
                  ),
                )
                .join(""),
              `display:grid;gap:${u("nav-gap")}px`,
            ) +
            spacer +
            block(
              "ui-settings-row",
              "使用系统外观" +
                block(
                  "miniControl",
                  "自动 ⌄",
                  `height:${v.miniControl}px;background:var(--subtle);padding:2px 8px;border-radius:6px`,
                ),
              row +
                `;justify-content:space-between;min-height:${u("settings-row")}px`,
            ) +
            block(
              "ui-caption",
              "跟随设备当前的显示设置。",
              caption + `font-size:${u("caption")}px`,
            ) +
            space("ui-section-gap") +
            wrap(
              ["复制", "移动到…"]
                .map((s) =>
                  block(
                    "ui-menu-row",
                    square(
                      "ui-menu-icon",
                      "▣",
                      `font-size:${u("menu-icon")}px`,
                    ) + s,
                    row + `;min-height:${u("menu-row")}px`,
                  ),
                )
                .join(""),
              box + `padding:6px 12px;border-radius:${u("menu-radius")}px`,
            ) +
            space("ui-section-gap") +
            block(
              "ui-meta",
              "翻译　/　英文",
              caption + `font-size:${u("meta")}px`,
            ) +
            block(
              "translationLine",
              "The last ferry leaves at seven.",
              `line-height:${v.translationLine}px`,
            ) +
            spacer +
            block(
              "chatLine",
              "我的建议是提前十分钟到码头。<br>返程时请留意最后一班渡轮的时间。",
              `line-height:${v.chatLine};background:var(--bg);padding:${u("inset")}px;border-radius:8px`,
            ),
          box +
            `font-size:${u("text")}px;line-height:${u("line")}px;padding:${u("panel-inset")}px;border-radius:${u("pane-radius")}px`,
        ),
      );
    }
  }
}
