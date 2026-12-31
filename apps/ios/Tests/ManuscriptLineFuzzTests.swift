import SwiftUI
import WebKit
import XCTest
@testable import NomiMobile

// Replay the same edits in TextKit and WebKit. Generate expectations from
// visible characters, never from the editor's own selection or Markdown parser.
private struct LineTrace {
    struct Step {
        let key: String
        let source: String
        let offset: Int
    }
    static func seeds(pose: Int) -> Range<Int> {
        let env = ProcessInfo.processInfo.environment
        let start = max(0, Int(env["NOMI_LINE_FUZZ_START"] ?? "") ?? 0)
        let count = max(1, Int(env["NOMI_LINE_FUZZ_PER_POSE"] ?? "") ?? 10)
        let first = start + pose * count
        return first..<(first + count)
    }

    var steps: [Step] = []

    init(seed: Int) {
        var state = (UInt64(seed) &+ 1) &* 0x9e3779b97f4a7c15
        func pick(_ count: Int) -> Int {
            state = state &* 6364136223846793005 &+ 1442695040888963407
            return Int(state >> 32) % count
        }
        let words = ["甲", "b", "🌱", "乙", "文", "X"]
        if seed % 2 != 0 {
            // A separator around a list never counts as an authored blank.
            // Generate the surrounding prose and extra blank rows separately.
            let mark = ["-", "*", "+", ".", ")"][pick(5)]
            let number = pick(12) + 1
            func marker(_ item: Int) -> String {
                (mark == "." || mark == ")" ? String(number + item) : "") + mark + " "
            }
            let suffix = pick(3) == 0 ? "" : String(repeating: "\n", count: pick(4)) + "后文"
            let tail = suffix.isEmpty ? "" : "\n\n" + suffix
            let enter = pick(2) == 0 ? "insertParagraph" : "insertLineBreak"
            var head = marker(0) + words[pick(words.count)]
            func emit(_ key: String, _ prefix: String, _ rest: String) {
                steps.append(Step(key: key, source: prefix + rest, offset: prefix.utf16.count))
            }
            if seed % 8 == 7 {
                // Exercise both an existing middle item and one created by
                // Return while there is still a sibling below the caret.
                let following = words[pick(words.count)] + tail
                let last = marker(2) + following
                let row = head + "\n" + marker(1)
                if pick(2) == 0 {
                    emit("open", head, "\n" + last)
                    emit(enter, row, "\n" + last)
                } else {
                    emit("open", pick(2) == 0 ? row : String(row.dropLast()), "\n" + last)
                }
                // Removing the middle marker closes the numbering gap.
                let remaining = marker(1) + following
                let outside = head + "\n\n", rest = "\n\n" + remaining
                emit(pick(2) == 0 ? enter : "deleteContentBackward", outside, "&nbsp;" + rest)
                if pick(2) == 0 { emit("open", outside, "&nbsp;" + rest) }
                if pick(2) == 0 {
                    emit("deleteContentBackward", head, "\n" + remaining)
                } else {
                    emit("新", outside + "新", rest)
                }
                return
            }
            emit("open", head, tail)
            let count = 1 + pick(4)
            for item in 1...count {
                let row = head + "\n" + marker(item)
                emit(enter, row, tail)
                if pick(2) == 0 { emit("open", row, tail) }
                let word = words[pick(words.count)]
                if item < count {
                    head = row + word
                    emit(word, head, tail)
                    continue
                }
                let prose = head + "\n\n"
                let following = suffix.isEmpty ? "" : "\n" + suffix
                if pick(2) == 0 {
                    emit(word, row + word, tail)
                    emit("open", row, word + tail)
                    emit("deleteContentBackward", prose, word + following)
                    emit("新", prose + "新", word + following)
                } else {
                    let blank = head + (suffix.isEmpty ? "\n" : "\n\n")
                    emit(pick(2) == 0 ? enter : "deleteContentBackward", blank, following)
                    if pick(2) == 0 { emit("open", blank, following) }
                    if pick(2) == 0 {
                        emit("deleteContentBackward", head, tail)
                    } else {
                        emit(word, prose + word, following)
                    }
                }
            }
            return
        }
        var text = Array(["甲\n乙", "a\n\nb", "甲乙", "甲\n", "\n乙", "a🌱\n乙", "\n\n", ""][pick(8)])
        var caret = pick(text.count + 1)
        func record(_ key: String) {
            steps.append(Step(key: key, source: String(text), offset: String(text.prefix(caret)).utf16.count))
        }
        record("open")
        for _ in 0..<12 {
            switch pick(10) {
            case 0...3:
                text.insert("\n", at: caret)
                caret += 1
                record(pick(2) == 0 ? "insertParagraph" : "insertLineBreak")
            case 4...5 where caret > 0:
                caret -= 1
                text.remove(at: caret)
                record("deleteContentBackward")
            case 6, 7:
                caret = pick(text.count + 1)
                record("open")
            default:
                let word = words[pick(words.count)]
                text.insert(Character(word), at: caret)
                caret += 1
                record(word)
            }
        }
    }
}

extension ManuscriptRenderingTests {
    private var middleItems: [[String]] {
        // First item, empty marker, last item before and after exiting.
        [["1. 你好", "2.", "3. zzz", "2. zzz"], ["- zzz", "-", "- zzz", "- zzz"],
         ["9) 甲", "10)", "11) 乙", "10) 乙"], ["* 甲", "*", "* 乙", "* 乙"], ["+ 甲", "+", "+ 乙", "+ 乙"]]
    }

    @MainActor func testNativeExitMiddleListItem() async throws {
        let scene = try await activeScene()
        let window = UIWindow(windowScene: scene)
        let previous = scene.keyWindow
        defer { window.isHidden = true; previous?.makeKey() }
        try checkNativeMiddleItems(in: window)
    }

    @MainActor private func checkNativeMiddleItems(in window: UIWindow) throws {
        for rows in middleItems {
            for space in [" ", ""] {
                for enter in [false, true] {
                    let prefix = rows[0] + "\n" + rows[1] + space
                    var note = Manuscript()
                    note.title = "Title"
                    note.body = prefix + "\n" + rows[2]
                    let input = try openEditor(Binding(get: { note }, set: { note = $0 }), in: window)
                    let start = ("Title\n" + rows[0] + "\n\n").utf16.count
                    input.selectedRange = NSRange(location: ("Title\n" + prefix).utf16.count, length: 0)
                    if enter { input.insertText("\n") } else { input.deleteBackward() }
                    let blank = rows[0] + "\n\n&nbsp;\n\n" + rows[3]
                    XCTAssertEqual(note.body, blank, prefix)
                    guard note.body == blank else { return }
                    XCTAssertEqual(input.selectedRange, NSRange(location: start, length: 0))
                    input.layoutIfNeeded()
                    func caret(_ offset: Int) throws -> CGRect {
                        input.caretRect(for: try XCTUnwrap(input.position(from: input.beginningOfDocument, offset: offset)))
                    }
                    let row = try caret(start)
                    XCTAssertEqual(row.minX, input.textContainerInset.left, accuracy: 1)
                    let first = try caret("Title\n".utf16.count)
                    let last = try caret(start + 8)
                    XCTAssertEqual(row.midY - first.midY, 44, accuracy: 1)
                    XCTAssertEqual(last.midY - row.midY, 44, accuracy: 1)
                    if enter {
                        input.setMarkedText("zheng", selectedRange: NSRange(location: 5, length: 0))
                        input.setMarkedText("正文", selectedRange: NSRange(location: 2, length: 0))
                        input.unmarkText()
                    } else {
                        input.insertText("正文")
                    }
                    XCTAssertEqual(note.body, rows[0] + "\n\n正文\n\n" + rows[3])
                    XCTAssertTrue(input.isFirstResponder)
                    input.resignFirstResponder()
                }
            }
        }
    }

    @MainActor func testNativeDeleteMiddleNumberAndJoin() async throws {
        let scene = try await activeScene()
        let window = UIWindow(windowScene: scene)
        let previous = scene.keyWindow
        defer { window.isHidden = true; previous?.makeKey() }
        for (pose, width, height, left, right) in duoViewports + splits {
            var note = Manuscript()
            note.title = "Title"
            note.body = "1. 你好\n2. 4\n3. zzz\n4. 末"
            let input = try openEditor(Binding(get: { note }, set: { note = $0 }), in: window, useProductionLayout: true)
            input.frame.size = CGSize(width: width, height: height)
            input.textContainerInset = UIEdgeInsets(top: 8, left: left, bottom: 24, right: right)
            input.selectedRange = NSRange(location: "Title\n1. 你好\n2. 4".utf16.count, length: 0)
            input.deleteBackward()
            XCTAssertEqual(note.body, "1. 你好\n2. \n3. zzz\n4. 末", pose)
            input.deleteBackward()
            XCTAssertEqual(note.body, "1. 你好\n\n&nbsp;\n\n2. zzz\n3. 末", pose)
            input.deleteBackward()
            XCTAssertEqual(note.body, "1. 你好\n2. zzz\n3. 末", pose)
            XCTAssertEqual(input.selectedRange.location, "Title\n1. 你好".utf16.count, pose)
            input.resignFirstResponder()
        }
    }

    @MainActor func testReaderExitMiddleListItem() async throws {
        let web = try await loadOfflineReader()
        defer { web.removeFromSuperview() }
        for (pose, width, height, left, right) in duoViewports + splits {
            web.frame.size = CGSize(width: width, height: height)
            web.layoutIfNeeded()
            let result = try await web.callAsyncJavaScript(#"""
                const page = document.querySelector("#page");
                page.style.setProperty("--left", left+"px");
                page.style.setProperty("--right", right+"px");
                const show = source => showManuscript("Title", [{key:"body",source,editable:true}], false);
                show("甲"); await document.fonts.ready;
                const press = inputType => document.activeElement.dispatchEvent(
                  new InputEvent("beforeinput", {inputType,bubbles:true,cancelable:true}));
                const errors = [];
                for (const [first, marker, original, last] of rows) {
                  for (const space of [" ", ""]) {
                    for (const key of ["deleteContentBackward","insertParagraph","insertLineBreak"]) {
                      const nl = marker === "*" ? "\r\n" : "\n";
                      const head = first+nl+nl, tail = nl+nl+last;
                      const prefix = first+nl+marker+space;
                      show(prefix+nl+original);
                      focusManuscriptAt("body", prefix.length);
                      press(key);
                      const blank = head+"&nbsp;"+tail;
                      function check(label, source, offset) {
                        const sel = manuscriptSelection(), field = document.querySelector(".source-field");
                        const root = document.querySelector("article");
                        const lists = root.querySelectorAll(":scope > :is(ol,ul)");
                        const rect = node => node?.getBoundingClientRect();
                        const dy = node => Math.round(rect(node)?.top - rect(field.closest("p") ?? field).top);
                        if (sel?.source !== source || sel.location !== offset || sel.length ||
                            field.closest("li") || lists.length !== 2 ||
                            (lists[1].matches("ol") && lists[1].start !== parseInt(last)) ||
                            Math.abs(rect(field).left - rect(root).left) > 1 ||
                            dy(lists[0]) !== -44 || dy(lists[1]) !== 44)
                          errors.push(JSON.stringify({label,key,prefix,sel,source,dy:[dy(lists[0]),dy(lists[1])]}));
                      }
                      check("exit", blank, head.length);
                      if (errors.length) return errors;
                      const next = document.querySelector("article > :is(ol,ul):last-child li span[data-start]");
                      const rect = next.getBoundingClientRect();
                      next.dispatchEvent(new MouseEvent("click", {bubbles:true,clientX:rect.left+1,clientY:rect.top+rect.height/2}));
                      const moved = manuscriptSelection();
                      if (moved?.source !== blank || moved.location < blank.length-last.length ||
                          document.querySelector(".source-field").textContent !== last.split(" ")[1])
                        return [JSON.stringify({label:"move",prefix,moved})];
                      endManuscriptEditing();
                      focusManuscriptAt("body",head.length);
                      check("reopen", blank, head.length);
                      document.execCommand("insertText",false,"正文");
                      check("type", head+"正文"+tail, head.length+2);
                      endManuscriptEditing();
                      focusManuscriptAt("body",head.length);
                      check("saved prose", head+"正文"+tail, head.length);
                      endManuscriptEditing();
                    }
                  }
                }
                return errors.slice(0, 3);
                """#, arguments: ["left":left, "right":right, "rows": middleItems], in: nil, contentWorld: .page)
            XCTAssertEqual(result as? [String], [], pose)
        }
    }

    @MainActor func testReaderBlankAfterDeletingLastGlyph() async throws {
        let web = try await loadOfflineReader()
        defer { web.removeFromSuperview() }
        let result = try await web.callAsyncJavaScript(#"""
            showManuscript("Title", [{key:"body", source:"甲\n乙", editable:true}], false);
            focusManuscriptAt("body", 1);
            const states = [];
            for (const action of ["delete", "insertText", "delete", "insertParagraph", "undo", "redo"]) {
              document.execCommand(action, false, action === "insertText" ? "文" : "");
              const sel = manuscriptSelection();
              // WebKit groups the synchronous edits into one undo unit.
              states.push(action === "undo" ? sel.source : sel.source + "@" + sel.location);
            }
            return states;
            """#, arguments: [:], in: nil, contentWorld: .page)
        XCTAssertEqual(result as? [String], ["\n乙@0", "文\n乙@1", "\n乙@0", "\n\n乙@1", "甲\n乙", "\n\n乙@1"])
    }

    @MainActor func testNativeLineFuzz() async throws {
        let scene = try await activeScene()
        let window = UIWindow(windowScene: scene)
        let previous = scene.keyWindow
        defer { window.isHidden = true; previous?.makeKey() }
        let prefix = "Title\n".utf16.count
        var failures = 0
        for seed in (duoViewports + splits).indices.flatMap({ LineTrace.seeds(pose: $0) }) {
            let trace = LineTrace(seed: seed)
            var note = Manuscript()
            note.title = "Title"
            note.body = trace.steps[0].source
            let input = try openEditor(Binding(get: { note }, set: { note = $0 }), in: window)
            if note.body.isEmpty {
                input.selectedRange = NSRange(location: note.title.utf16.count, length: 0)
                input.insertText("\n")
            }
            for (index, step) in trace.steps.enumerated() {
                switch step.key {
                case "open": input.selectedRange = NSRange(location: prefix + step.offset, length: 0)
                case "insertParagraph", "insertLineBreak": input.insertText("\n")
                case "deleteContentBackward": input.deleteBackward()
                default: input.insertText(step.key)
                }
                if note.body != step.source || input.selectedRange != NSRange(location: prefix + step.offset, length: 0) {
                    XCTFail("seed \(seed) step \(index) \(step.key) expected \(step.source.debugDescription)@\(step.offset), got \(note.body.debugDescription)@\(input.selectedRange.location - prefix)")
                    failures += 1
                    break
                }
            }
            if seed.isMultiple(of: 2), !note.body.isEmpty {
                input.layoutIfNeeded()
                let lines = note.body.components(separatedBy: "\n")
                var offset = prefix
                var previousY: CGFloat?
                for line in lines {
                    let position = try XCTUnwrap(input.position(from: input.beginningOfDocument, offset: offset))
                    let y = input.caretRect(for: position).midY
                    if let previousY {
                        XCTAssertEqual(y - previousY, 44, accuracy: 1, "seed \(seed) \(note.body.debugDescription)@\(offset - prefix)")
                    }
                    offset += line.utf16.count + 1
                    previousY = y
                }
            }
            input.resignFirstResponder()
            window.isHidden = true
            if failures == 8 { break }
            if seed.isMultiple(of: 10) { await Task.yield() }
        }
    }

    @MainActor func testReaderLineFuzz() async throws {
        let web = try await loadOfflineReader()
        defer { web.removeFromSuperview() }
        for (index, viewport) in (duoViewports + splits).enumerated() {
            let (pose, width, height, left, right) = viewport
            web.frame.size = CGSize(width: width, height: height)
            web.layoutIfNeeded()
            let seeds = LineTrace.seeds(pose: index)
            let traces = seeds.map(LineTrace.init)
            print("LineFuzz", pose, seeds, traces.reduce(0) { $0 + $1.steps.count })
            let cases = traces.map { t in t.steps.map { s in [s.key, s.source, s.offset] as [Any] } }
            let result = try await web.callAsyncJavaScript(#"""
                const page = document.querySelector("#page");
                page.style.setProperty("--left", left + "px");
                page.style.setProperty("--right", right + "px");
                const show = source => showManuscript("Title", [{key:"body", source, editable:true}], false);
                const height = () => Math.round(document.querySelector("article").getBoundingClientRect().height);
                const errors = [];
                // Every short row fits on one line, including editable blanks.
                function plainHeight(source) {
                  const lines = source.split("\n");
                  return 28 + (lines.length - 1) * 44;
                }
                show("甲");
                await document.fonts.ready;
                for (const [n, trace] of cases.entries()) {
                  if (errors.length >= 4) break;
                  show(trace[0][1]);
                  for (const [step, [key, source, offset]] of trace.entries()) {
                    if (key === "open") {
                      focusManuscriptAt("body", offset);
                    } else if (key.length <= 2) {
                      document.execCommand("insertText", false, key);
                    } else {
                      const event = new InputEvent("beforeinput", {inputType:key, bubbles:true, cancelable:true});
                      if (document.activeElement.dispatchEvent(event))
                        document.execCommand(key === "deleteContentBackward" ? "delete" : key);
                    }
                    const sel = manuscriptSelection();
                    if (sel?.source !== source || sel.location !== offset || sel.length) {
                      errors.push(JSON.stringify({seed:base+n,step,key,source,offset,sel,html:document.activeElement.innerHTML.slice(0,300)}));
                      break;
                    }
                    if (step+1 === trace.length || trace[step+1][0] === "open") {
                      const live = height(), html = document.activeElement.outerHTML.slice(0,500);
                      const cy = Math.round(manuscriptInputBounds()[1]+scrollY);
                      endManuscriptEditing();
                      const saved = height();
                      focusManuscriptAt("body", offset);
                      const y = Math.round(manuscriptInputBounds()[1]+scrollY);
                      const reopened = manuscriptSelection();
                      const expected = (base+n)%2 || !source ? saved : plainHeight(source);
                      if (Math.abs(saved-expected) > 1 || Math.abs(live-saved) > 1 || Math.abs(cy-y) > 1 ||
                          reopened?.source !== source || reopened.location !== offset) {
                        errors.push(JSON.stringify({seed:base+n,step,key,source,offset,live,saved,expected,cy,y,html}));
                        break;
                      }
                      endManuscriptEditing();
                    }
                  }
                  endManuscriptEditing();
                }
                return errors;
                """#, arguments: ["left":left, "right":right, "base":seeds.lowerBound, "cases":cases], in: nil, contentWorld: .page)
            for error in try XCTUnwrap(result as? [String]) { XCTFail("\(pose) \(error)") }
        }
    }
}

extension ManuscriptRenderingTests {
    @MainActor func testNativeListTapFuzz() async throws {
        let scene = try await activeScene()
        let window = UIWindow(windowScene: scene)
        let previous = scene.keyWindow
        defer { window.isHidden = true; previous?.makeKey() }
        for (index, viewport) in (duoViewports + splits).enumerated() {
            let (pose, width, height, left, right) = viewport
            var seed = UInt64(index + 1)
            func random(_ n: Int) -> Int {
                seed = seed &* 6364136223846793005 &+ 1
                return Int(seed >> 32) % n
            }
            for i in 0..<8 {
                let markers = i.isMultiple(of: 2) ? ["1. ", "2. ", "3. "] : ["- ", "- ", "- "]
                var tokens = ["ABC", "3332", "——-"]
                let head = "123\n456\n\n"
                func line(_ k: Int) -> String { markers[k] + tokens[k] }
                func source() -> String { head + tokens.indices.map(line).joined(separator: "\n") + "\n\n\n3322" }
                var note = Manuscript()
                note.title = "Untitled note"
                let live = i % 4 >= 2
                note.body = live ? head + line(0) + "\n\n\n3322" : source()
                let binding = Binding(get: { note }, set: { note = $0 })
                let input = try openEditor(binding, in: window, useProductionLayout: true)
                func layoutViewport() {
                    let size = CGSize(width: width, height: height)
                    let margins = UIEdgeInsets(top: 8, left: left, bottom: 24, right: right)
                    if input.frame.size != size { input.frame.size = size }
                    if input.textContainerInset != margins { input.textContainerInset = margins }
                    input.layoutIfNeeded()
                }
                layoutViewport()
                func start(_ k: Int) -> Int {
                    (note.title + "\n" + head + (0..<k).map { line($0) + "\n" }.joined() + markers[k]).utf16.count
                }
                func rect(_ k: Int) throws -> CGRect {
                    let pos = try XCTUnwrap(input.position(from: input.beginningOfDocument, offset: start(k)))
                    return input.caretRect(for: pos)
                }
                if live {
                    input.selectedRange = NSRange(location: start(0) + tokens[0].utf16.count, length: 0)
                    for token in tokens.dropFirst() {
                        input.insertText("\n")
                        input.insertText(token)
                    }
                    XCTAssertEqual(note.body, source())
                } else {
                    input.selectedRange = NSRange(location: start(0), length: 0)
                }
                let baseline = try tokens.indices.map { try rect($0).midY }
                for j in 0..<24 {
                    let k = j == 0 || j == 2 ? 0 : j == 1 ? 2 : random(3)
                    let end = j < 3 || random(2) == 1
                    // A SwiftUI update can reset the frame to the host device.
                    layoutViewport()
                    let x = end ? CGFloat(width) - right - CGFloat(random(24) + 2) : left + CGFloat(random(12))
                    let hit = try XCTUnwrap(input.closestPosition(to: CGPoint(x: x, y: baseline[k] + CGFloat(random(13) - 6))))
                    input.selectedTextRange = input.textRange(from: hit, to: hit)
                    let expected = start(k) + (end ? tokens[k].utf16.count : 0)
                    if j < 3 {
                        await Task.yield()
                        // SwiftUI may have restored the host safe area during
                        // the yield. Compare rows in the same simulated viewport.
                        layoutViewport()
                    }
                    let context = "\(pose) case \(i) step \(j) row \(k) end \(end)"
                    guard input.selectedRange == NSRange(location: expected, length: 0) else {
                        return XCTFail("\(context) expected \(expected), got \(input.selectedRange) at \(x), \(baseline[k]) in \(source())")
                    }
                    if j == 1 || (j > 2 && random(4) == 0) {
                        let glyph = ["Z", "字", "🌱"][random(3)]
                        if glyph == "字" {
                            input.setMarkedText("zi", selectedRange: NSRange(location: 2, length: 0))
                            input.setMarkedText(glyph, selectedRange: NSRange(location: 1, length: 0))
                            input.unmarkText()
                        } else { input.insertText(glyph) }
                        tokens[k] = end ? tokens[k] + glyph : glyph + tokens[k]
                    }
                    guard note.body == source(), input.isFirstResponder else {
                        return XCTFail("\(context) expected \(source()), got \(note.body)")
                    }
                    for n in tokens.indices {
                        let y = try rect(n).midY
                        if abs(y-baseline[n]) > 1 { return XCTFail("\(context) row \(n) moved by \(y-baseline[n])") }
                    }
                }
                input.resignFirstResponder()
            }
        }
    }

    @MainActor func testReaderListTapFuzz() async throws {
        let web = try await loadOfflineReader()
        defer { web.removeFromSuperview() }
        for (pose, width, height, left, right) in duoViewports + splits {
            web.frame.size = CGSize(width: width, height: height)
            web.layoutIfNeeded()
            let result = try await web.callAsyncJavaScript(#"""
                const page = document.querySelector("#page");
                page.style.setProperty("--left", left+"px");
                page.style.setProperty("--right", right+"px");
                const errors = [];
                let seed = innerWidth*innerHeight + left;
                const random = n => (seed = (Math.imul(seed,1664525)+1013904223)>>>0)%n;
                const rows = () => [...document.querySelectorAll("article li")];
                const field = () => document.querySelector(".source-field");
                const tap = (index, end, selectionFirst) => {
                  const row = rows()[index];
                  row.scrollIntoView({block:"nearest"});
                  const box = row.getBoundingClientRect();
                  const x = end ? Math.min(box.left+165,box.right-6) - random(24) : box.left + 1;
                  const y = box.top + box.height/2;
                  const caret = document.caretRangeFromPoint(x,y);
                  // iOS places its caret before the delayed click on the row.
                  if (caret && row.contains(caret.startContainer)) {
                    getSelection().collapse(caret.startContainer,caret.startOffset);
                    if (selectionFirst) document.dispatchEvent(new Event("selectionchange"));
                  }
                  const element = document.elementFromPoint(x,y);
                  if (!element) { errors.push(JSON.stringify({box,x,y,scrollY,innerWidth,innerHeight})); return; }
                  element.dispatchEvent(new MouseEvent("click",{bubbles:true,clientX:x,clientY:y}));
                };
                for (let i=0; i<12; i++) {
                  const tokens = ["ABC", "3332", "——-"];
                  const prefix = i%2 ? ["- ","- ","- "] : ["1. ","2. ","3. "];
                  const head = "123\n456\n\n";
                  const source = () => head + tokens.map((s,k)=>prefix[k]+s).join("\n") + "\n\n\n3322";
                  const start = k => source().indexOf(tokens[k]);
                  const live = i%4 >= 2;
                  const initial = live ? head + prefix[0] + tokens[0] + "\n\n\n3322" : source();
                  showManuscript("Untitled note",[{key:"body",source:initial,editable:true}],false);
                  if (!i) await document.fonts.ready;
                  focusManuscriptAt("body", start(0) + (live ? tokens[0].length : 0));
                  if (live) {
                    for (const word of tokens.slice(1)) {
                      document.activeElement.dispatchEvent(new InputEvent("beforeinput",
                        {inputType:"insertParagraph",bubbles:true,cancelable:true}));
                      document.execCommand("insertText",false,word);
                    }
                  }
                  if (rows().length!==3 || manuscriptSelection()?.source!==source()) {
                    errors.push(JSON.stringify({i,initial,state:manuscriptSelection(),rows:rows().length}));
                    break;
                  }
                  const top = rows().map(row => row.getBoundingClientRect().top + scrollY);
                  for (let j=0; j<14; j++) {
                    const k = j === 0 || j === 2 ? 0 : j === 1 ? 2 : random(3);
                    const end = j < 3 || !!random(2);
                    tap(k,end, i>=4 && (j<3 || !!random(2)));
                    if (j===0 || j===2) await new Promise(requestAnimationFrame);
                    let expected = start(k)+(end?tokens[k].length:0);
                    if (j===1 || (j>2 && !random(4))) {
                      const glyph = ["Z","字","🌱"][random(3)];
                      document.execCommand("insertText",false,glyph);
                      tokens[k]=end?tokens[k]+glyph:glyph+tokens[k];
                      expected+=glyph.length;
                    }
                    const state=manuscriptSelection();
                    const positions = rows().map(row => row.getBoundingClientRect().top + scrollY);
                    if (state?.location!==expected || state?.source!==source() || state?.length ||
                        !rows()[k]?.contains(field()) || positions.length!==3 ||
                        positions.some((v,n)=>Math.abs(top[n]-v)>1)) {
                      errors.push(JSON.stringify({i,j,k,end,expected,state,source:source(),top,positions}));
                      break;
                    }
                  }
                  endManuscriptEditing();
                  if(errors.length>=2)break;
                }
                return errors;
                """#, arguments: ["left": left, "right": right], in: nil, contentWorld: .page)
            let errors = try XCTUnwrap(result as? [String])
            XCTAssertEqual(errors, [], pose)
            if !errors.isEmpty { return }
        }
    }
}
