import SwiftUI
import WebKit
import XCTest
@testable import NomiMobile

private final class ListDraftMessages: NSObject, WKScriptMessageHandler {
    var drafts = [String: String]()

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let data = message.body as? [String: Any], data["type"] as? String == "body",
              let key = data["key"] as? String, let source = data["value"] as? String else { return }
        drafts[key] = source
    }
}

extension ManuscriptRenderingTests {
    // Send actual marked-text replacements to WebKit. Synthetic composition
    // events alone never exercise its deletion of the previous marked range.
    @MainActor func testReaderListComposition() async throws {
        let messages = ListDraftMessages()
        let web = try await loadOfflineReader(nativeTools: true, messages: messages)
        defer { web.removeFromSuperview() }
        func responder(_ view: UIView) -> (any UITextInput)? {
            if view.isFirstResponder, let input = view as? any UITextInput { return input }
            for child in view.subviews {
                if let input = responder(child) { return input }
            }
            return nil
        }
        for (pose, width, height, left, right) in duoViewports + splits {
            web.frame.size = CGSize(width: width, height: height)
            web.layoutIfNeeded()
            for ordered in [false, true] {
                let marker = ordered ? "3. " : "- "
                let head = "前言\n\n" + (ordered ? "1. " : "- ") + "**要点**和前文\n" +
                    (ordered ? "2. " : "- ") + String(repeating: "Model 示例文本。", count: 9)
                let following = "**后文**内容\n\n尾段"
                let tail = (ordered ? "\n4. " : "\n- ") + following
                let prefix = head + "\n" + marker
                messages.drafts.removeAll()
                let context = "\(pose) \(marker)"
                _ = try await web.callAsyncJavaScript(#"""
                    const page = document.querySelector("#page");
                    page.style.setProperty("--left",left+"px");
                    page.style.setProperty("--right",right+"px");
                    showManuscript("标题", [{key:"",source:head+tail,editable:true},
                        {key:"end",source:"末块",editable:true}], false);
                    await document.fonts.ready;
                    focusManuscriptAt("",head.length);
                    window.previousHeight = document.querySelectorAll("li")[1].getBoundingClientRect().height;
                    await new Promise(requestAnimationFrame);
                    """#, arguments: ["head": head, "tail": "\n" + marker + following, "left": left, "right": right], in: nil, contentWorld: .page)
                for _ in 0..<50 {
                    if responder(web) != nil { break }
                    try await Task.sleep(for: .milliseconds(20))
                }
                let input = try XCTUnwrap(responder(web), context)
                func check(_ text: String, marked: Bool = false) async throws {
                    let result = try await web.callAsyncJavaScript(#"""
                        const rows = [...document.querySelectorAll("article li")];
                        const field = document.querySelector(".source-field");
                        const state = manuscriptSelection();
                        const box = row => row.getBoundingClientRect();
                        const selected = getSelection();
                        const height = rows[2] && box(rows[2]).height;
                        if (rows.length !== 4 || !rows[2].contains(field) ||
                            document.querySelectorAll(".source-field").length !== 1 ||
                            document.activeElement !== document.querySelector("#page") ||
                            !field.contains(selected.focusNode) || !field.contains(selected.anchorNode) ||
                            state?.source !== prefix + text + tail || state.key !== "" ||
                            (!marked && (state.location !== prefix.length + text.length || state.length)) ||
                            Math.abs(box(rows[1]).height - previousHeight) > 1 || !rows[1].querySelector(".han") ||
                            rows[2].innerText.trim() !== text || !rows[3].innerText.includes("后文") ||
                            Math.abs(height - parseFloat(getComputedStyle(rows[2]).lineHeight)) > 1 ||
                            !document.querySelector("article:last-child").innerText.includes("末块"))
                          return JSON.stringify({text, height, state, row:rows[2]?.outerHTML});
                        const y = box(rows[3]).top - box(rows[0]).top;
                        if (!text) window.referenceY = y;
                        if (Math.abs(y - window.referenceY) > 1) return "following row moved " + (y-window.referenceY);
                        return "";
                        """#, arguments: ["prefix": prefix, "text": text, "tail": tail, "marked": marked], in: nil, contentWorld: .page)
                    XCTAssertEqual(result as? String, "", context)
                }
                input.insertText("\n")
                try await check("")
                for (before, pinyin, word) in [("", "zhengliu", "蒸馏"), ("蒸馏", "moxing", "模型")] {
                    for candidate in [String(pinyin.prefix(2)), pinyin, word] {
                        input.setMarkedText(candidate, selectedRange: NSRange(location: candidate.utf16.count, length: 0))
                        try await check(before + candidate, marked: true)
                    }
                    input.unmarkText()
                    try await check(before + word)
                }
                // Re-tapping the rendered item must never reopen the Markdown marker.
                let taps = try await web.callAsyncJavaScript(#"""
                    for (const gutter of [true, false]) {
                      // Keyboard presentation can resize the viewport between the
                      // two taps. Resolve a fresh on-screen point for each one.
                      const row = document.querySelectorAll("li")[2];
                      row.scrollIntoView({block:"center", behavior:"instant"});
                      await new Promise(requestAnimationFrame);
                      const rect = row.getBoundingClientRect();
                      const x = gutter ? rect.left - 6 : Math.min(rect.right - 12, rect.left + 150);
                      const y = rect.top + rect.height/2;
                      const hit = document.elementFromPoint(x,y);
                      if (!hit || !(row.contains(hit) || hit === row.parentElement))
                        return JSON.stringify({x,y,rect,innerWidth,innerHeight,hit:hit?.nodeName});
                      hit.dispatchEvent(new MouseEvent("click",{clientX:x,clientY:y,bubbles:true}));
                    }
                    return "";
                    """#, arguments: [:], in: nil, contentWorld: .page)
                XCTAssertEqual(taps as? String, "", context)
                try await check("蒸馏模型")
                for remaining in ["蒸馏模", "蒸馏", "蒸", ""] {
                    input.deleteBackward()
                    try await check(remaining)
                }
                input.setMarkedText("zheng", selectedRange: NSRange(location: 5, length: 0))
                try await check("zheng", marked: true)
                input.insertText("蒸馏模")
                try await check("蒸馏模")
                input.insertText("块")
                try await check("蒸馏模块")
                XCTAssertEqual(messages.drafts, ["": prefix + "蒸馏模块" + tail], context)
                let result = try await web.callAsyncJavaScript(#"""
                    endManuscriptEditing();
                    const rows = [...document.querySelectorAll("li")];
                    if (rows.length !== 4 || rows[2].innerText !== "蒸馏模块" ||
                        Math.abs(rows[3].getBoundingClientRect().top - rows[0].getBoundingClientRect().top - referenceY)>1)
                      return "commit";
                    focusManuscriptAt("",prefix.length+4);
                    const state = manuscriptSelection();
                    endManuscriptEditing();
                    return state?.source === prefix+"蒸馏模块"+tail ? "" : "reopen";
                    """#, arguments: ["prefix": prefix, "tail": tail], in: nil, contentWorld: .page)
                XCTAssertEqual(result as? String, "", context)

                // No round trip between Return and the first queued keystrokes.
                _ = try await web.callAsyncJavaScript("focusManuscriptAt('', offset)",
                    arguments: ["offset": prefix.utf16.count + 4], in: nil, contentWorld: .page)
                input.insertText("\n")
                input.setMarkedText("x", selectedRange: NSRange(location: 1, length: 0))
                input.setMarkedText("xin", selectedRange: NSRange(location: 3, length: 0))
                input.insertText("新")
                input.insertText("项")
                let saved = try await web.evaluateJavaScript("manuscriptSelection()?.source")
                let ending = ordered ? "\n4. 新项\n5. " : "\n- 新项\n- "
                let expected = prefix + "蒸馏模块" + ending + following
                XCTAssertEqual(saved as? String, expected, context)
                XCTAssertEqual(messages.drafts, ["": expected], context)
                _ = try await web.evaluateJavaScript("endManuscriptEditing()")
            }
        }
    }

    @MainActor func testNativeListComposition() async throws {
        let scene = try await activeScene()
        let window = UIWindow(windowScene: scene)
        let previous = scene.keyWindow
        defer { window.isHidden = true; previous?.makeKey() }
        for (pose, width, height, left, right) in duoViewports + splits {
            for ordered in [false, true] {
                let head = "前言\n\n" + (ordered ? "1. " : "- ") + "**要点**和前文\n" +
                    (ordered ? "2. " : "- ") + String(repeating: "Model 示例文本。", count: 12)
                let newItem = head + (ordered ? "\n3. " : "\n- ")
                let tail = " **后文**内容\n\n尾段"
                let suffix = (ordered ? "\n4." : "\n-") + tail
                var note = Manuscript()
                note.title = "标题"
                note.body = head + (ordered ? "\n3." : "\n-") + tail
                let binding = Binding(get: { note }, set: { note = $0 })
                let input = try openEditor(binding, in: window, useProductionLayout: true)
                input.frame.size = CGSize(width: width, height: height)
                input.textContainerInset = UIEdgeInsets(top: 8, left: left, bottom: 24, right: right)
                let bodyStart = note.title.utf16.count + 1
                input.selectedRange = NSRange(location: bodyStart + head.utf16.count, length: 0)
                input.insertText("\n")
                func nextY() throws -> CGFloat {
                    input.layoutIfNeeded()
                    let offset = (input.textStorage.string as NSString).range(of: "后文").location
                    let p = try XCTUnwrap(input.position(from: input.beginningOfDocument, offset: offset))
                    return input.caretRect(for: p).midY
                }
                let y = try nextY()
                func check(_ word: String) throws {
                    XCTAssertEqual(note.body, newItem + word + suffix, pose)
                    let caret = bodyStart + newItem.utf16.count + word.utf16.count
                    XCTAssertEqual(input.selectedRange, NSRange(location: caret, length: 0), pose)
                    XCTAssertEqual(try nextY(), y, accuracy: 1, "\(pose) \(ordered) \(word)")
                }
                try check("")
                for word in ["zh", "zheng liu", "蒸馏"] {
                    input.setMarkedText(word, selectedRange: NSRange(location: word.utf16.count, length: 0))
                    try check(word)
                }
                input.unmarkText()
                try check("蒸馏")
                input.insertText("模型")
                try check("蒸馏模型")
                input.deleteBackward()
                try check("蒸馏模")
                input.resignFirstResponder()
            }
        }
    }
}

extension ManuscriptRenderingTests {
    @MainActor func testReaderListWordSelection() async throws {
        let web = try await loadOfflineReader(nativeTools: true)
        defer { web.removeFromSuperview() }
        for (pose, width, height, left, right) in duoViewports + splits {
            web.frame.size = CGSize(width: width, height: height)
            web.layoutIfNeeded()
            let result = try await web.callAsyncJavaScript(#"""
                const page = document.querySelector("#page");
                page.style.setProperty("--left", left+"px");
                page.style.setProperty("--right", right+"px");
                for (const ordered of [false, true]) for (const mark of ["", "**"]) {
                  const head = (ordered ? "1. " : "- ") + "自动折行的中文样稿".repeat(5) +
                    "思考\n" + (ordered ? "2. " : "- ") + mark;
                  const tail = mark + " Model 示例\n" + (ordered ? "3. " : "- ") + "后文";
                  const source = head + "Decision" + tail;
                  showManuscript("标题", [{key:"body",source,editable:true}], false);
                  await document.fonts.ready;
                  focusManuscriptAt("body", head.length+4);
                  const field = document.querySelector(".source-field");
                  // An extra noneditable caret stop shifts the iOS double tap
                  // even when WebKit can expand a DOM range programmatically.
                  if (field.previousElementSibling?.contentEditable === "false") return "unexpected word boundary";
                  const selection = getSelection();
                  const range = selection.getRangeAt(0).cloneRange();
                  range.expand("word");
                  selection.removeAllRanges();
                  selection.addRange(range);
                  document.dispatchEvent(new Event("selectionchange"));
                  const state = manuscriptSelection();
                  if (selection.toString() !== "Decision" || state?.location !== head.length ||
                      state.length !== 8 || state.source !== source)
                    return JSON.stringify({ordered, state, text:selection.toString(), html:field.parentElement.outerHTML});
                  document.execCommand("insertText", false, "Result");
                  if (manuscriptSelection()?.source !== head + "Result" + tail)
                    return JSON.stringify({ordered, replaced:manuscriptSelection()});
                  endManuscriptEditing();
                  const rows = document.querySelectorAll("li");
                  if (rows.length !== 3 || !rows[0].innerText.endsWith("思考") ||
                      rows[1].innerText !== "Result Model 示例" || rows[2].innerText !== "后文")
                    return "commit";
                }
                return "";
                """#, arguments: ["left": left, "right": right], in: nil, contentWorld: .page)
            XCTAssertEqual(result as? String, "", pose)
        }
    }
}

extension ManuscriptRenderingTests {
    @MainActor func testReaderBoldPreviousListItem() async throws {
        let messages = ListDraftMessages()
        let web = try await loadOfflineReader(nativeTools: true, messages: messages)
        defer { web.removeFromSuperview() }
        let commands = ManuscriptPreview.Commands()
        commands.web = web
        for (pose, width, height, left, right) in duoViewports + splits {
            web.frame.size = CGSize(width: width, height: height)
            web.layoutIfNeeded()
            for ordered in [false, true] {
                let first = (ordered ? "1. " : "- ") + "开始🌱\n" + (ordered ? "2. " : "- ")
                let middle = "：同一项里还有后训练和 Model。" + String(repeating: "测试折行。", count: 6) + "\n" + (ordered ? "3. " : "- ")
                let end = "：保留下文\n\n结尾"
                let source = first + "后训练" + middle + "开源模型" + end
                let once = first + "后训练" + middle + "**开源模型**" + end
                let twice = first + "**后训练**" + middle + "**开源模型**" + end
                let context = "\(pose) ordered=\(ordered)"
                _ = try await web.callAsyncJavaScript(#"""
                    const page = document.querySelector("#page");
                    page.style.setProperty("--left", left+"px");
                    page.style.setProperty("--right", right+"px");
                    showManuscript("标题", [{key:"body",source,editable:true}],false);
                    await document.fonts.ready;
                    const start = source.indexOf("开源模型");
                    focusManuscriptRange("body",start,start+4);
                    """#, arguments: ["source":source, "left":left, "right":right], in: nil, contentWorld: .page)
                func bold(_ expected: String, word: String) async throws {
                    messages.drafts.removeAll()
                    commands.format(.bold)
                    for _ in 0..<80 {
                        if messages.drafts["body"] != nil { break }
                        try await Task.sleep(for: .milliseconds(10))
                    }
                    XCTAssertEqual(messages.drafts["body"], expected, context)
                    let selected = try await web.evaluateJavaScript("getSelection().toString()")
                    XCTAssertEqual(selected as? String, word, context)
                }
                try await bold(once, word: "开源模型")
                // One handle can be at the start of the item rather than inside
                // its first glyph. A direct selection can also skip the caret.
                _ = try await web.callAsyncJavaScript(#"""
                    const item = document.querySelectorAll("li")[1];
                    if (!ordered) {
                      const node = item.querySelector(".han").firstChild;
                      getSelection().collapse(node, 1);
                      document.dispatchEvent(new Event("selectionchange"));
                    }
                    const run = item.querySelector(ordered ? "span[data-start]" : ".source-field");
                    const text = run.querySelector(".han")?.firstChild ?? run.firstChild;
                    getSelection().setBaseAndExtent(text,3,ordered ? text : item,0);
                    document.dispatchEvent(new Event("selectionchange"));
                    """#, arguments: ["ordered":ordered], in: nil, contentWorld: .page)
                try await bold(twice, word: "后训练")
                guard messages.drafts["body"] == twice else { return }
                try await bold(once, word: "后训练")
                try await bold(twice, word: "后训练")
                let rendered = try await web.evaluateJavaScript(#"""
                    endManuscriptEditing();
                    Array.from(document.querySelectorAll("li strong"), s => s.textContent)
                    """#)
                XCTAssertEqual(rendered as? [String], ["后训练", "开源模型"], context)
            }
        }
    }

    @MainActor func testListFormatRequiresLiveSelection() async throws {
        let web = try await loadOfflineReader(nativeTools: true)
        defer { web.removeFromSuperview() }
        let result = try await web.callAsyncJavaScript(#"""
            const source = "- 开头\n- 内容和重复内容\n- 结尾";
            showManuscript("标题", [{key:"body",source,editable:true}],false);
            focusManuscriptAt("body", 4);
            document.execCommand("insertText",false,"新增");
            const edited = source.replace("开头","开头新增");
            const selection = getSelection();
            const field = document.querySelector(".source-field");
            const rows = document.querySelectorAll("li");
            const text = row => row.querySelector(".han").firstChild;
            const select = (a,b) => selection.setBaseAndExtent(text(rows[1]),a,text(rows[1]),b);
            select(0,2);
            const request = manuscriptBodySelection("bold");
            if (request?.location !== edited.indexOf("内容") || request.source !== edited ||
                request.length !== 2) return "pending edit";
            select(5,7);
            applyManuscriptFormat(edited,edited.replace("内容","**内容**"),request.location+2,
                                  request.location+4,"body",request);
            if (manuscriptSelection().source !== edited || selection.toString() !== "内容") return "stale";
            selection.setBaseAndExtent(text(rows[1]),0,text(rows[2]),1);
            if (manuscriptBodySelection("bold")) return "cross-item";
            selection.removeAllRanges();
            if (manuscriptBodySelection("bold")) return "missing";
            selection.collapse(field.firstChild,1);
            for (const name of ["bold","italic","underline","strike"])
              if (manuscriptBodySelection(name)) return "collapsed " + name;
            setManuscriptFormatPanel(true);
            const caret = manuscriptBodySelection("bold");
            if (!caret || caret.length !== 0 || caret.location !== 3) return "intentional caret";
            return "";
            """#, arguments: [:], in: nil, contentWorld: .page)
        XCTAssertEqual(result as? String, "")
    }
}
