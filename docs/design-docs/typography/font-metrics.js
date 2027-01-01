// Fixed captures keep WebKit and Chromium rasterization independent of the
// browser running the workbench. Rows are grouped by variant, then script.
(() => {
  const samples = [
    ["纯中文", "国内主要的科技公司"],
    ["纯英文", "Spring light by the bay"],
    ["中英混排", "春日摄影 Spring 2026"],
  ];
  // Top and bottom blank pixel rows in each capture, before display rounding.
  const captures = {
    mac: {
      face: "DM Sans · 苹方",
      size: 15,
      line: 24,
      scale: 2,
      edges: {
        before: [
          [8, 12],
          [11, 8],
          [8, 8],
        ],
        caret: [
          [9, 11],
          [12, 7],
          [9, 7],
        ],
        line: [
          [10, 10],
          [13, 6],
          [10, 6],
        ],
        han: [
          [10, 10],
          [11, 8],
          [10, 8],
        ],
        selected: [
          [9, 11],
          [12, 7],
          [9, 7],
        ],
      },
      notes: {
        selected:
          "DM Sans 上升 / 下降度量从 85% / 23% 调到 88% / 20%。正文光标高度从 16.5 变为 16。",
        line: "将 DM Sans 的上升 / 下降度量从 85% / 23% 调到 90% / 18%。",
        han: "仅对汉字使用 90% / 18% 的度量，保留英文基线。",
        caret:
          "对照组使用同一份 DM Sans，去掉为缩短光标设置的 85% / 23% 覆盖。",
      },
    },
    ios: {
      face: "Spectral · 苹方",
      size: 18,
      line: 28,
      scale: 3,
      edges: {
        before: [
          [15, 20],
          [19, 12],
          [14, 12],
        ],
        line: [
          [18, 17],
          [22, 9],
          [17, 9],
        ],
        han: [
          [18, 17],
          [19, 12],
          [17, 12],
        ],
      },
      notes: {
        prose: "iOS 继续使用 Spectral 和苹方。下方显示当前 WebKit 样稿。",
        selected: "正文汉字按苹方自身度量对齐行框。保留英文基线、字号和行高。",
        line: "此版 WebKit 未响应字体度量覆盖。样稿将整行下移 1，模拟基线变化。",
        han: "汉字使用苹方自身的度量，顶端对齐行框。英文沿用 Spectral。",
        caret:
          "WebKit 单独裁短光标，原生输入框单独调整光标矩形。下方仅展示调整前的字形。",
      },
    },
  };
  const manuscript = {
    ...captures.mac,
    face: "Spectral · 苹方",
    edges: {
      before: captures.mac.edges.selected,
      prose: [
        [9, 11],
        [11, 7],
        [9, 7],
      ],
    },
    notes: {
      prose: "上行为 DM Sans，下行为 Spectral。两者均使用 88% / 20% 度量，光标高度为 16。",
    },
  };
  const summary = {
    prose: "两端文稿的西文与数字统一使用 Spectral。macOS 的字标、侧栏和其他操作界面保留 DM Sans。",
    selected:
      "macOS 将中文上下留白差从 2 缩小到 1。iOS 汉字更靠近行框中心，英文保持原位。",
    line: "整行校准让中文更居中，也会让英文下伸笔画更贴近下缘。对照混排里的 Spring 可以看到这个变化。",
    han: "只调汉字时，纯英文保持原位。混排中的汉字下移，留意它与英文大写字母的相对位置。",
    caret:
      "macOS 的光标设置影响了正文位置。去掉旧的度量覆盖，中文上下留白之差从 2 缩小到 1，光标从 16.5 增高到 19.5。iOS 的光标处理独立于字体度量。",
  };
  function card(platform, variant) {
    const current = variant === "prose";
    const macProse = current && platform === "mac";
    const folder = macProse ? "20270101-mac-spectral" : "20261228-font-metrics";
    const { face, size, line, scale, edges, notes } =
      macProse ? manuscript : captures[platform];
    const variants = Object.keys(edges);
    const key = platform === "ios" && (current || variant === "selected") ? "han" : variant;
    const row = (key, i) => {
      const [top, bottom] = edges[key][i];
      const index = variants.indexOf(key) * samples.length + i;
      const label =
        key === "before"
          ? "调整前"
          : current || (platform === "ios" && key === "han")
            ? "当前"
            : key === "selected"
              ? "原基线"
              : key === "caret"
                ? "无覆盖"
                : "试样";
      const value = (n) => +(n / scale).toFixed(1);
      return `<div class="inkRow">
        <span>${label}</span>
        <div class="inkStrip" style="aspect-ratio:228 / ${line};--top:${(top * 100) / (line * scale)}%;--bottom:${(bottom * 100) / (line * scale)}%">
          <img src="../../generated/verification/${folder}/${platform}.png" alt="${samples[i][1]}" style="top:-${100 * index}%" />
        </div>
        <span class="inkValue">上 ${value(top)}<br>下 ${value(bottom)}</span>
      </div>`;
    };
    return `<article class="inkCard">
      <h2>${names[platform]} <small>${face}　${size} / ${line}</small></h2>
      <p class="muted">${notes[variant]}</p>
      ${samples.map(([label], i) => `<section><h3>${label}</h3>${current && platform === "ios" ? "" : row("before", i)}${edges[key] ? row(key, i) : ""}</section>`).join("")}
    </article>`;
  }
  function show(variant) {
    press("metricVariant", variant);
    $("metricPair").innerHTML = platforms.map((p) => card(p, variant)).join("");
    $("metricSummary").textContent = summary[variant];
  }
  $("metricVariant").onclick = (e) => {
    if (e.target.dataset.v) show(e.target.dataset.v);
  };
  function update() {
    $("metricPair").classList.toggle("withEdges", $("inkGuide").checked);
    $("metricPair").style.setProperty("--zoom", $("inkScale").value);
  }
  $("inkGuide").onchange = $("inkScale").onchange = update;
  show("prose");
  update();
})();
