import React, { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  BookOpen,
  Columns2,
  Code2,
  RotateCcw,
  Menu,
  X,
  Copy,
  Check,
} from "lucide-react";
import { Document } from "../../packages/ui/src/dil/render.jsx";
import "./style.css";

const { programs, refs, media, bookTitle } = JSON.parse(
  document.querySelector("#payload").textContent,
);
if (bookTitle) document.title = "DIL · " + bookTitle;
const notes = {
  5: "日期与下拉选择使用浏览器原生控件。",
  8: "按 Chart 数据重新绘制，坐标刻度、配色与悬停提示为本地实现。",
  10: "只解析此处用到的有向流程与时序语法。",
  11: "图片使用这次会话的本地画面，未接入搜索。点击可放大。",
  12: "使用本次地图快照。支持本地缩放和选择四个地点，不加载在线地图。",
  13: "Python 可编辑与复制，不执行代码。修改仅在本页保留。",
  15: "按原始诊断忽略 card.align。计时使用本机时钟。",
  17: "复制需点击。外链与对话仅展示目标，实体未连接知识服务。",
};
const modes = [
  ["live", "渲染", BookOpen],
  ["compare", "对照", Columns2],
  ["source", "源码", Code2],
];
const hasProgress = programs.some(
  (p) => p.saved && Object.keys(p.saved).length,
);
function App() {
  const [resume, setResume] = useState(hasProgress);
  const menu = useRef();
  function restore(saved) {
    setResume(saved);
    reset((k) => k + 1);
    detail(saved ? "已恢复原会话进度" : "已恢复全部初值");
    if (menu.current) menu.current.open = false;
  }

  const [mode, change] = useState(
    refs.length && innerWidth > 980 ? "compare" : "live",
  );
  const [selected, select] = useState(Number(location.hash.slice(1)) || 1);
  const [drawer, toggle] = useState(false),
    [key, reset] = useState(0);
  const [notice, notify] = useState(""),
    [copied, mark] = useState(0);
  const toast = useRef(),
    content = useRef();
  function detail(s) {
    notify(s);
    clearTimeout(toast.current);
    toast.current = setTimeout(() => notify(""), 4500);
  }
  const host = {
    detail,
    openUrl: (s) => detail("链接预览 · " + s),
    issueNewTurn: (s) => detail("对话预览 · " + s),
    copy: async (s) => {
      try {
        await navigator.clipboard.writeText(String(s));
        detail("已复制");
        return true;
      } catch {
        detail("浏览器未允许复制，请手动选取内容");
      }
    },
  };
  function jump(id) {
    document.getElementById("s" + id)?.scrollIntoView({ block: "start" });
    select(id);
    toggle(false);
    history.replaceState(null, "", "#" + id);
  }
  function view(m) {
    const id = selected;
    const anchor =
      bookTitle &&
      [...document.querySelectorAll("#s" + id + " .pair")].find(
        (x) => x.getBoundingClientRect().bottom > 160,
      );
    change(m);
    requestAnimationFrame(() =>
      anchor ? anchor.scrollIntoView({ block: "start" }) : jump(id),
    );
  }
  useEffect(() => {
    const spy = () => {
      let n = 1;
      for (const row of document.querySelectorAll("[data-id]"))
        if (row.getBoundingClientRect().top < 160) n = Number(row.dataset.id);
      select(n);
    };
    const resize = () => {
      const el = content.current;
      const w = el.clientWidth;
      el.style.setProperty(
        "--zoom",
        w < 890 ? 1 : Math.min(1, (w - 48) / 1536),
      );
    };
    const observer = new ResizeObserver(resize);
    observer.observe(content.current);
    resize();
    const esc = (e) => {
      if (e.key === "Escape") {
        if (menu.current) menu.current.open = false;
        toggle(false);
        notify("");
      }
    };
    addEventListener("keydown", esc);
    addEventListener("scroll", spy);
    document.fonts.ready.then(() => {
      if (location.hash) jump(selected);
    });
    return () => {
      observer.disconnect();
      removeEventListener("scroll", spy);
      removeEventListener("keydown", esc);
    };
  }, []);
  return (
    <div className={"app " + mode + (drawer ? " drawer" : "")}>
      <header>
        <button
          className="menubtn"
          aria-label="切换目录"
          onClick={() => toggle(!drawer)}
        >
          {drawer ? <X /> : <Menu />}
        </button>
        <div className="brand">
          <span>DIL</span>
          <b>{bookTitle ?? "组件对照"}</b>
        </div>
        <div className="modes">
          {modes.map(([id, name, Icon]) =>
            id === "compare" && !refs.length ? null : (
              <button
                key={id}
                aria-pressed={mode === id}
                onClick={() => view(id)}
              >
                <Icon />
                {name}
              </button>
            ),
          )}
        </div>
        {hasProgress ? (
          <details
            className="reset restore"
            ref={menu}
            onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget))
                e.currentTarget.open = false;
            }}
          >
            <summary aria-label="选择重置方式">
              <RotateCcw />
              <span>重置</span>
            </summary>
            <div>
              <button onClick={() => restore(true)}>恢复原会话进度</button>
              <button onClick={() => restore(false)}>回到 DIL 初值</button>
            </div>
          </details>
        ) : (
          <button
            className="reset"
            title="恢复所有交互初值"
            onClick={() => restore(false)}
          >
            <RotateCcw />
            <span>重置</span>
          </button>
        )}
      </header>
      <nav>
        <div className="navtitle">
          {bookTitle ? "学习目录" : "示例目录"} <span>{programs.length}</span>
        </div>
        {programs.map((p, i) => (
          <button
            key={i}
            aria-current={selected === i + 1}
            onClick={() => jump(i + 1)}
          >
            <small>{String(i + 1).padStart(2, "0")}</small>
            {bookTitle ? p.title : p.title.split(" ")[0]}
          </button>
        ))}
        <p>
          独立原型 · 仅在本地运行
          <br />
          {refs.length > 0 && "原版为静态截图"}
        </p>
      </nav>
      {drawer && (
        <button
          className="shade"
          aria-label="关闭目录"
          onClick={() => toggle(false)}
        />
      )}
      <main ref={content}>
        <div className="columnHead">
          <div>
            <i />
            DIL 渲染
            <span>
              {bookTitle
                ? resume
                  ? "App 风格 · 从原进度开始"
                  : "App 风格 · 从初值开始"
                : "App 风格 · 可交互"}
            </span>
          </div>
          {mode !== "live" && (
            <div>
              {mode === "compare" ? "ChatGPT Web 原版" : "DIL 原文"}
              <span>
                {mode === "compare"
                  ? bookTitle
                    ? "截图 · 保留原学习进度"
                    : "截图 · 768 px"
                  : "按章节查看"}
              </span>
            </div>
          )}
        </div>
        {React.useMemo(
          () =>
            programs.map((program, i) =>
              program.examples ? (
                <article
                  key={i}
                  className="lesson"
                  id={"s" + (i + 1)}
                  data-id={i + 1}
                >
                  <div className="lessonTitle">
                    <small>{String(i + 1).padStart(2, "0")}</small>
                    <h1>{program.title}</h1>
                    <span>{program.examples.length} 个示例</span>
                  </div>
                  <Document
                    key={key}
                    initialState={resume ? program.saved : undefined}
                    program={program}
                    media={media}
                    host={host}
                    id={i + 1}
                    renderExample={(rendered, j) => {
                      const example = program.examples[j],
                        images = refs[i]?.[j],
                        index = i + 1 + "." + (j + 1);
                      return (
                        <div className="pair" key={j} data-example={index}>
                          <div className="left">
                            <section className="dil">{rendered}</section>
                          </div>
                          {mode === "compare" && (
                            <div className="right">
                              <div className="originalLabel">
                                ChatGPT Web · 原会话截图
                              </div>
                              {images?.length ? (
                                images.map((src, k) => (
                                  <img
                                    key={k}
                                    src={src}
                                    width="768"
                                    alt={
                                      program.title + " · " + index + " 原版"
                                    }
                                  />
                                ))
                              ) : (
                                <p className="difference">此项未取得原版画面</p>
                              )}
                            </div>
                          )}
                          {mode === "source" && (
                            <div className="sourcePanel">
                              <div>
                                原始 DIL · {index}
                                <button
                                  onClick={async () => {
                                    if (
                                      await host.copy(
                                        program.declarations +
                                          "\n" +
                                          example.source,
                                      )
                                    ) {
                                      mark(index);
                                      setTimeout(() => mark(0), 1500);
                                    }
                                  }}
                                >
                                  {copied === index ? <Check /> : <Copy />}
                                  含声明复制
                                </button>
                              </div>
                              <details>
                                <summary>本节共享声明</summary>
                                <pre>{program.declarations}</pre>
                              </details>
                              <pre tabIndex={0}>{example.source}</pre>
                            </div>
                          )}
                          {program.nodes[j].name === "Graph" && (
                            <div className="difference">
                              {example.note ??
                                "按原方程绘制，可缩放和查看函数值，暂不提供公式编辑。"}
                            </div>
                          )}
                        </div>
                      );
                    }}
                  />
                </article>
              ) : (
                <article
                  key={i}
                  id={"s" + (i + 1)}
                  className="pair"
                  data-id={i + 1}
                >
                  <div className="left">
                    <Document
                      key={key}
                      id={i + 1}
                      program={program}
                      host={host}
                      media={media}
                    />
                  </div>
                  {mode === "compare" && (
                    <div className="right">
                      <div className="originalLabel">
                        ChatGPT Web 原版 · 截图
                      </div>
                      {refs[i]?.map((src, j) => (
                        <img
                          key={j}
                          width="768"
                          src={src}
                          alt={program.title + " 原版 " + (j + 1)}
                        />
                      ))}
                    </div>
                  )}
                  {mode === "source" && (
                    <div className="sourcePanel">
                      <div>
                        <span>原始 DIL</span>
                        <button
                          onClick={async () => {
                            if (!(await host.copy(program.source))) return;
                            mark(i + 1);
                            setTimeout(() => mark(0), 1500);
                          }}
                        >
                          {copied === i + 1 ? <Check /> : <Copy />} 复制
                        </button>
                      </div>
                      <pre tabIndex={0}>{program.source}</pre>
                    </div>
                  )}
                  {refs.length === 18 && notes[i + 1] && (
                    <div className="difference">{notes[i + 1]}</div>
                  )}
                </article>
              ),
            ),
          [mode, key, resume, copied],
        )}
      </main>
      {notice && (
        <button className="toast" role="status" onClick={() => notify("")}>
          {notice}
          <X />
        </button>
      )}
    </div>
  );
}
createRoot(document.getElementById("app")).render(<App />);
