import { LanguageProvider } from "../../packages/ui/src/i18n/language";
import "./chinese-locale";
import React, { useRef } from "react";
import { createRoot } from "react-dom/client";
import { WritingOutline } from "../../packages/ui/src/writing/WritingOutline";
import "../../packages/ui/src/styles.css";
import "../../packages/ui/src/writing/writing.css";
function Fixture({ noteId }: { noteId: string }) {
  const scroll = useRef<HTMLDivElement>(null);
  return (
    <main
      className="notes-workspace"
      style={{ display: "flex", height: "100vh" }}
    >
      <div className="notes-main" style={{ width: "100%" }}>
        <div className="notes-writing-area">
          <div className="notes-scroll" ref={scroll}>
            <article
              key={noteId}
              data-note={noteId}
              className="writing-article"
            >
              <h1 className="writing-title">Reading and learning</h1>
              <div className="tiptap">
                {[
                  "从一个问题开始",
                  "Build a service to better support multiple, complex products",
                  "从相似度到权重",
                  "总结与下一步",
                ].map((text, i) => (
                  <section key={text}>
                    {i === 2 ? <h3>{text}</h3> : <h2>{text}</h2>}
                    <p style={{ minHeight: 320 }}>
                      固定目录后，正文在剩余区域居中。取消固定后，正文回到整个阅读区中央。
                    </p>
                  </section>
                ))}
              </div>
            </article>
          </div>
          <WritingOutline
            scroll={scroll}
            profile="fixture"
            documentId="library"
            noteId={noteId}
          />
        </div>
      </div>
    </main>
  );
}
const root = createRoot(document.getElementById("root")!);
function renderNote() {
  root.render(
    <LanguageProvider>
      <Fixture noteId={location.hash.slice(1) || "first"} />
    </LanguageProvider>,
  );
}
window.addEventListener("hashchange", renderNote);
renderNote();
