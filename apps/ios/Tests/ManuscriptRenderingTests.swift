import XCTest
import WebKit
import SwiftUI
@testable import NomiMobile

final class ManuscriptRenderingTests: XCTestCase {
    func testFormattingKeepsSelectedUnicodeAndCombinesMarks() throws {
        let source = "前言🌱 **重点**" as NSString
        let selected = source.range(of: "重点")
        let italic = try XCTUnwrap(ManuscriptFormat.italic.change(in: source, selection: selected))
        XCTAssertEqual(source.replacingCharacters(in: italic.range, with: italic.text), "前言🌱 ***重点***")
        let clear = try XCTUnwrap(ManuscriptFormat.clear.change(in: source, selection: selected))
        XCTAssertEqual(source.replacingCharacters(in: clear.range, with: clear.text), "前言🌱 重点")
        let link = try XCTUnwrap(ManuscriptLink(key: "", source: source as String, selection: selected))
        XCTAssertTrue(link.address.isEmpty)
        XCTAssertEqual(link.replacement(label: link.label, address: "https://example.org"), "[重点](https://example.org)")
        XCTAssertNil(ManuscriptLink.url("javascript:alert(1)"))
        XCTAssertNil(ManuscriptLink.url("https://user:pass@example.org"))
        XCTAssertNil(ManuscriptLink.url("https://"))
        XCTAssertNotNil(ManuscriptLink.url("mailto:test@example.org"))
        let quote = try XCTUnwrap(ManuscriptFormat.quote.change(in: "- 第一\n2. 第二", selection: NSRange(location: 0, length: 9)))
        XCTAssertEqual(quote.text, "> 第一\n> 第二")
    }

    @MainActor func testRepeatableInlineStyles() throws {
        let word = "排版🌱"
        var text = word
        var range = NSRange(location: 0, length: word.utf16.count)
        func toggle(_ style: ManuscriptFormat) throws {
            let change = try XCTUnwrap(style.change(in: text as NSString, selection: range))
            text = (text as NSString).replacingCharacters(in: change.range, with: change.text)
            range = NSRange(location: change.range.location + change.selection.location, length: change.selection.length)
            XCTAssertEqual((text as NSString).substring(with: range), word)
        }
        try toggle(.bold)
        try toggle(.underline)
        try toggle(.italic)
        XCTAssertEqual(ManuscriptFormat.selectedStyles(in: text, range: range), [.bold, .underline, .italic, .paragraph, .alignLeft])
        let storage = NSTextStorage(string: text)
        ManuscriptTypography.apply(to: storage, hasTitle: false, changed: nil, traits: UITraitCollection())
        XCTAssertEqual(storage.attribute(.underlineStyle, at: range.location, effectiveRange: nil) as? Int, 1)
        try toggle(.underline)
        XCTAssertEqual(text, "***" + word + "***")
        try toggle(.bold)
        try toggle(.italic)
        XCTAssertEqual(text, word)
    }

    @MainActor func testBoldEditsVisibleSelectionAcrossExistingMarks() throws {
        func toggle(_ source: String, _ range: NSRange, active: Bool, expected: String, selected: String) throws {
            XCTAssertEqual(ManuscriptFormat.selectedStyles(in: source, range: range).contains(.bold), active, source)
            let edit = try XCTUnwrap(ManuscriptFormat.bold.change(in: source as NSString, selection: range))
            let saved = (source as NSString).replacingCharacters(in: edit.range, with: edit.text)
            XCTAssertEqual(saved, expected)
            let selection = NSRange(location: edit.range.location + edit.selection.location, length: edit.selection.length)
            XCTAssertEqual((saved as NSString).substring(with: selection), selected)
            let options = AttributedString.MarkdownParsingOptions(interpretedSyntax: .inlineOnlyPreservingWhitespace)
            XCTAssertEqual(String(try AttributedString(markdown: saved, options: options).characters),
                           String(try AttributedString(markdown: source, options: options).characters))
        }
        try toggle("**标题1**", NSRange(location: 2, length: 2), active: true, expected: "标题**1**", selected: "标题")
        try toggle("**标题**1", NSRange(location: 6, length: 1), active: false, expected: "**标题1**", selected: "1")
        try toggle("**标题**1", NSRange(location: 0, length: 7), active: false, expected: "**标题1**", selected: "标题1")
        try toggle("标题**1**", NSRange(location: 0, length: 2), active: false, expected: "**标题1**", selected: "标题")
        try toggle("**甲乙丙**", NSRange(location: 3, length: 1), active: true, expected: "**甲**乙**丙**", selected: "乙")
        try toggle("**猫🌱甲**", NSRange(location: 3, length: 2), active: true, expected: "**猫**🌱**甲**", selected: "🌱")
        try toggle("**alpha beta**", NSRange(location: 8, length: 4), active: true, expected: "**alpha** beta", selected: "beta")
        XCTAssertNil(ManuscriptFormat.bold.change(in: "a!b", selection: NSRange(location: 1, length: 1)))
        try toggle("**** 是我写的，标题", NSRange(location: 10, length: 2), active: false, expected: "**** 是我写的，**标题**", selected: "标题")
        try toggle("  标题  ", NSRange(location: 0, length: 6), active: false, expected: "  **标题**  ", selected: "标题")
        try toggle("**标题1**", NSRange(location: 1, length: 6), active: true, expected: "标题1", selected: "标题1")
    }

    @MainActor func testNativeBoldSelectionThroughEditorAndReopen() throws {
        var draft = Manuscript()
        draft.title = "测试"
        draft.body = "标题1 [链接](https://example.org)"
        let scene = try XCTUnwrap(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
            .first(where: { $0.activationState == .foregroundActive }))
        let window = UIWindow(windowScene: scene)
        let oldWindow = scene.keyWindow
        defer { window.isHidden = true; oldWindow?.makeKey() }
        let binding = Binding(get: { draft }, set: { draft = $0 })
        let input = try openEditor(binding, in: window, children: [Manuscript()])
        func select(_ text: String) { input.selectedRange = (input.text as NSString).range(of: text) }
        func check(_ input: ManuscriptInput, _ expected: String) {
            XCTAssertEqual(draft.body, expected + " [链接](https://example.org)")
            let raw = input.text as NSString
            for index in 0..<raw.length where raw.character(at: index) == 42 {
                XCTAssertNotNil(input.textStorage.attribute(ManuscriptTypography.inlineSyntax, at: index, effectiveRange: nil))
            }
            let one = raw.range(of: "1").location
            let font = input.textStorage.attribute(.font, at: one, effectiveRange: nil) as? UIFont
            XCTAssertEqual(font?.fontDescriptor.symbolicTraits.contains(.traitBold), true)
        }
        select("标题1")
        input.format?(.bold)
        check(input, "**标题1**")
        select("标题")
        input.format?(.bold)
        check(input, "标题**1**")
        input.format?(.bold)
        check(input, "**标题1**")
        check(try openEditor(binding, in: window, children: [Manuscript()]), "**标题1**")
    }

    @MainActor func openEditor(_ draft: Binding<Manuscript>, in window: UIWindow, children: [Manuscript] = [], useProductionLayout: Bool = false) throws -> ManuscriptInput {
        let editor = ManuscriptEditor(draft: draft,
            textRail: EdgeInsets(), nativeToolbar: true, editing: true, keyboardSession: nil,
            readOnly: false, caret: nil, children: children, beginEditing: { _ in },
            finishEditing: {}, toggleTask: { _, _ in }, editingChanged: { _, _ in }, richUndo: { _, _, _ in }, richLayout: useProductionLayout && ManuscriptPreview.needed(for: draft.wrappedValue))
        let host = UIHostingController(rootView: editor)
        window.rootViewController = host
        window.makeKeyAndVisible()
        host.view.layoutIfNeeded()
        func field(_ view: UIView) -> ManuscriptInput? {
            if let input = view as? ManuscriptInput { return input }
            return view.subviews.lazy.compactMap(field).first
        }
        let input = try XCTUnwrap(field(host.view))
        XCTAssertTrue(input.becomeFirstResponder())
        return input
    }

    @MainActor func activeScene() async throws -> UIWindowScene {
        func foreground() -> UIWindowScene? {
            UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
                .first { $0.activationState == .foregroundActive }
        }
        // The test host can still be activating after a Duo screen transition.
        for _ in 0..<50 {
            if let scene = foreground() { return scene }
            try await Task.sleep(for: .milliseconds(100))
        }
        return try XCTUnwrap(foreground())
    }

    @MainActor func testBackspaceFirstBodyLineIntoTitleAndReturn() async throws {
        let scene = try await activeScene()
        let window = UIWindow(windowScene: scene)
        let previous = scene.keyWindow
        defer { window.isHidden = true; previous?.makeKey() }
        let title = "Format reset"
        for (line, visible, opening) in [("**Bold line**", "Bold line", 2), ("*猫🌱*", "猫🌱", 1),
                                         ("Plain * literal", "Plain * literal", 0), ("**Bold** and *italic*", "Bold and italic", 0),
                                         ("[参考](https://example.org)", "参考", 1)] {
            for (separator, remaining) in [("\n", "Next"), ("\n\n", "Next"), ("\n \t\n", "Next"),
                                             ("\n\n\n", "\nNext"), ("\n\n \t\n", " \t\nNext"), ("\r\n\r\n", "Next"), ("", "")] {
                var note = Manuscript()
                note.title = title
                note.body = line + separator + (separator.isEmpty ? "" : "Next")
                let binding = Binding(get: { note }, set: { note = $0 })
                let input = try openEditor(binding, in: window)
                input.selectedRange = NSRange(location: title.utf16.count + 1 + opening, length: 0)
                input.deleteBackward()
                XCTAssertEqual(note.title, title + visible)
                XCTAssertEqual(note.body, remaining)
                XCTAssertEqual(input.selectedRange, NSRange(location: title.utf16.count, length: 0))
                input.insertText("\n")
                XCTAssertEqual(note.title, title)
                XCTAssertEqual(input.selectedRange, NSRange(location: title.utf16.count + 1, length: 0))
                let afterSplit = note.body.replacingOccurrences(of: "\r\n", with: "\n")
                if remaining.isEmpty { XCTAssertEqual(afterSplit, visible) }
                else if remaining != "Next" { XCTAssertEqual(afterSplit, visible + "\n\n" + remaining) }
                else { XCTAssertTrue([visible + "\nNext", visible + "\n\nNext"].contains(afterSplit), afterSplit) }
                input.resignFirstResponder()
            }
        }
    }

    @MainActor func testTitleJoinUndoAndAuthoredBlankRows() async throws {
        let scene = try await activeScene()
        let window = UIWindow(windowScene: scene)
        let previous = scene.keyWindow
        defer { window.isHidden = true; previous?.makeKey() }
        var note = Manuscript()
        note.title = "🌱"
        let binding = Binding(get: { note }, set: { note = $0 })
        for (source, visible, offset) in [("### **小节**", "小节", 6), ("<u>重点</u>", "重点", 3),
                                          ("字面 `**`", "字面 **", 0), ("", "", 0)] {
            note.title = "🌱"
            let original = source + "\n\n\n正文"
            note.body = original
            let field = try openEditor(binding, in: window)
            field.selectedRange = NSRange(location: 3 + offset, length: 0)
            field.deleteBackward()
            XCTAssertEqual(note.title, "🌱" + visible)
            XCTAssertEqual(note.body, source.isEmpty ? "\n\n正文" : "\n正文")
            let undo = try XCTUnwrap(field.undoManager)
            XCTAssertTrue(undo.canUndo)
            undo.undo()
            XCTAssertEqual(note.title, "🌱")
            XCTAssertEqual(note.body, original)
            field.resignFirstResponder()
        }
    }

    @MainActor func testFirstMarkedPinyinOnReopenedEmptyLine() throws {
        var note = Manuscript()
        note.title = "Format reset"
        let scene = try XCTUnwrap(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
            .first(where: { $0.activationState == .foregroundActive }))
        let window = UIWindow(windowScene: scene)
        let oldWindow = scene.keyWindow
        defer { window.isHidden = true; oldWindow?.makeKey() }
        let binding = Binding(get: { note }, set: { note = $0 })
        for (suffix, pressReturn) in [("\nPlain after Enter", false), ("", false), ("\nPlain after Enter", true)] {
            let prefix = "**Bold line**\n\nPlain after Enter\n\nItalic line" + (pressReturn ? "\n" : "\n\n")
            note.body = (pressReturn ? String(prefix.dropLast()) : prefix) + suffix
            let field = try openEditor(binding, in: window)
            let offset = note.title.utf16.count + 1 + prefix.utf16.count
            field.resignFirstResponder()
            field.selectedRange = NSRange(location: pressReturn ? offset - 1 : offset, length: 0)
            XCTAssertTrue(field.becomeFirstResponder())
            if pressReturn { field.insertText("\n") }
            XCTAssertEqual(field.selectedRange.location, offset)
            let body = ManuscriptTypography.Size.body.font(field.traitCollection)
            func caret() throws -> CGRect {
                field.layoutIfNeeded()
                return field.caretRect(for: try XCTUnwrap(field.selectedTextRange?.end))
            }
            func followingRowY() throws -> CGFloat? {
                guard !suffix.isEmpty else { return nil }
                let position = try XCTUnwrap(field.position(from: field.endOfDocument, offset: -1))
                return field.caretRect(for: position).midY
            }
            let original = try caret()
            let following = try followingRowY()
            // A keyboard can compose with the text attributes immediately to the
            // left of its insertion point, including on the first update.
            let preceding = field.textStorage.attributes(at: offset - 1, effectiveRange: nil)
            XCTAssertNil(preceding[ManuscriptTypography.paragraphSeparator])
            field.typingAttributes = preceding
            for spelling in ["h", "ha", "hao"] {
                let selection = NSRange(location: spelling.utf16.count, length: 0)
                if suffix.isEmpty {
                    field.setAttributedMarkedText(NSAttributedString(string: spelling), selectedRange: selection)
                } else {
                    field.setMarkedText(spelling, selectedRange: selection)
                }
                let marked = try XCTUnwrap(field.markedTextRange)
                XCTAssertEqual(field.text(in: marked), spelling)
                XCTAssertEqual(field.offset(from: field.beginningOfDocument, to: marked.start), offset)
                let font = try XCTUnwrap(field.textStorage.attribute(.font, at: offset, effectiveRange: nil) as? UIFont)
                let rect = try caret()
                let paragraph = try XCTUnwrap(field.textStorage.attribute(.paragraphStyle, at: offset, effectiveRange: nil) as? NSParagraphStyle)
                // Marked text must keep the body pitch, never the preceding separator's height.
                XCTAssertEqual(paragraph.maximumLineHeight + body.leading,
                               body.pointSize * ManuscriptTypography.bodyLineHeight, accuracy: 0.01)
                XCTAssertNil(field.textStorage.attribute(ManuscriptTypography.paragraphSeparator, at: offset, effectiveRange: nil))
                XCTAssertEqual(font.pointSize, body.pointSize, accuracy: 0.1)
                XCTAssertEqual(rect.height, original.height, accuracy: 1)
                XCTAssertEqual(rect.midY, original.midY, accuracy: 1)
                if let following {
                    XCTAssertEqual(try XCTUnwrap(followingRowY()), following, accuracy: 1)
                }
            }
            let composing = try caret()
            field.insertText("好")
            XCTAssertNil(field.markedTextRange)
            XCTAssertEqual(note.body, prefix + "好" + suffix)
            XCTAssertEqual(try caret().midY, composing.midY, accuracy: 1)
            field.resignFirstResponder()
        }
    }

    func testCheckboxEditsOnlyItsMarkdownBlock() {
        var note = Manuscript()
        note.usesBlockEditor = true
        note.parts = [CloudPart(id: "a", editable: false, text: "附件"),
                      CloudPart(id: "b", editable: true, text: "前言🌱\n1. [ ] 下一步")]
        XCTAssertFalse(note.toggleTask(in: "", at: 0))
        XCTAssertTrue(note.toggleTask(in: "b", at: "前言🌱\n".utf16.count))
        XCTAssertEqual(note.parts.map(\.text), ["附件", "前言🌱\n1. [x] 下一步"])
    }

    @MainActor func testScreenCapturePreservesInputAndSelection() throws {
        let scene = try XCTUnwrap(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
            .first(where: { $0.activationState == .foregroundActive }))
        let previousKeyWindow = scene.keyWindow
        let window = UIWindow(windowScene: scene)
        let controller = UIViewController()
        window.rootViewController = controller
        let editor = UITextView()
        let otherInput = UITextField()
        controller.view.addSubview(editor)
        controller.view.addSubview(otherInput)
        window.makeKeyAndVisible()
        defer { window.isHidden = true; previousKeyWindow?.makeKey() }
        editor.text = "选中这里继续输入"
        let range = NSRange(location: 2, length: 2)
        let session = ManuscriptKeyboardSession()
        XCTAssertTrue(editor.becomeFirstResponder())
        editor.selectedRange = range
        session.observe(editor)
        for captureBeforeBlur in [true, false] {
            session.keyboardVisibilityChanged(true)
            if captureBeforeBlur { session.didCaptureScreen() }
            session.willHide()
            XCTAssertTrue(editor.resignFirstResponder())
            XCTAssertFalse(session.consumeDismissal())
            session.keyboardVisibilityChanged(false)
            if !captureBeforeBlur { session.didCaptureScreen() }
            // Screenshot Services can release the keyboard without changing the key window.
            XCTAssertTrue(editor.isFirstResponder)
            XCTAssertEqual(editor.selectedRange, range)
        }
        session.keyboardVisibilityChanged(true)
        session.didCaptureScreen()
        XCTAssertTrue(otherInput.becomeFirstResponder())
        session.keyboardVisibilityChanged(false)
        XCTAssertTrue(otherInput.isFirstResponder)

        XCTAssertTrue(editor.becomeFirstResponder())
        session.keyboardVisibilityChanged(true)
        session.didCaptureScreen()
        session.formatPanelOpen = true
        XCTAssertTrue(editor.resignFirstResponder())
        session.keyboardVisibilityChanged(false)
        session.didCaptureScreen()
        XCTAssertFalse(editor.isFirstResponder)
    }

    @MainActor func testReaderIndicatorFollowsWindowAppearanceWhileOpen() async throws {
        let commands = ManuscriptPreview.Commands()
        let preview = ManuscriptPreview(title: "Reader", blocks: [
            .init(key: "body", source: String(repeating: "- item\n", count: 100), editable: true)
        ], scrolls: true, margins: EdgeInsets(), readOnly: true, editing: false,
           focus: nil, commands: commands, edit: {}, change: { _, _, _ in }, updateUndo: { _, _, _ in },
           toggleTask: { _, _ in }, tableHeaders: .constant(nil), height: .constant(0))
        let scene = try XCTUnwrap(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
            .first(where: { $0.activationState == .foregroundActive }))
        let window = UIWindow(windowScene: scene)
        window.overrideUserInterfaceStyle = .dark
        window.rootViewController = UIHostingController(rootView: preview)
        window.isHidden = false
        defer { window.isHidden = true }

        let scrollable = XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in
            guard let web = commands.web else { return false }
            return !web.isLoading && web.scrollView.contentSize.height > web.bounds.height
        }, object: nil)
        await fulfillment(of: [scrollable], timeout: 20)
        let scroll = try XCTUnwrap(commands.web?.scrollView)
        let appearances: [(UIUserInterfaceStyle, UIScrollView.IndicatorStyle)] = [
            (.dark, .white), (.light, .black), (.dark, .white)
        ]
        for (appearance, indicator) in appearances {
            window.overrideUserInterfaceStyle = appearance
            let updated = XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in
                scroll.traitCollection.userInterfaceStyle == appearance && scroll.indicatorStyle == indicator
            }, object: nil)
            await fulfillment(of: [updated], timeout: 5)
        }
    }

    @MainActor func testResumeRestoresMissingMarkdownAndPreservesHealthyPage() async throws {
        let commands = ManuscriptPreview.Commands()
        func preview(_ item: String) -> ManuscriptPreview {
            ManuscriptPreview(title: "同一篇文稿", blocks: [
                .init(key: "body", source: "- [x] " + item + String(repeating: "\n- 后续段落", count: 100), editable: true)
            ], scrolls: true, margins: EdgeInsets(), readOnly: false, editing: false, focus: nil,
               commands: commands, edit: {}, change: { _, _, _ in }, updateUndo: { _, _, _ in },
               toggleTask: { _, _ in }, tableHeaders: .constant(nil), height: .constant(0))
        }
        let coordinator = preview("原有清单").makeCoordinator()
        let config = WKWebViewConfiguration()
        config.userContentController.add(coordinator, name: "manuscript")
        config.userContentController.addUserScript(WKUserScript(source: try XCTUnwrap(ManuscriptPreview.script),
            injectionTime: .atDocumentEnd, forMainFrameOnly: true))
        let web = WKWebView(frame: CGRect(x: 0, y: 0, width: 320, height: 400), configuration: config)
        web.scrollView.contentInsetAdjustmentBehavior = .never
        let scene = try XCTUnwrap(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first)
        let window = try XCTUnwrap(scene.windows.first(where: \.isKeyWindow) ?? scene.windows.first)
        window.addSubview(web)
        defer { web.removeFromSuperview() }
        web.navigationDelegate = coordinator
        commands.web = web
        func waitForPage(_ condition: String) async throws {
            let deadline = ContinuousClock.now + .seconds(12)
            while ContinuousClock.now < deadline {
                if (try? await web.evaluateJavaScript(condition)) as? Bool == true { return }
                try await Task.sleep(for: .milliseconds(50))
            }
            let state = try await web.evaluateJavaScript("[document.querySelector('li')?.textContent, window.scrollY]")
            XCTFail("Expected \(condition), got \(state) at native offset \(web.scrollView.contentOffset.y)")
        }

        coordinator.loadPage(web)
        coordinator.update(web, active: true)
        try await waitForPage("document.querySelector('li')?.textContent.includes('原有清单')")
        _ = try await web.evaluateJavaScript("window.originalTitle = document.querySelector('#title'); true")
        // The DOM can exist before WKWebView publishes its scrollable height to UIKit.
        let scrollable = XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in
            web.scrollView.contentSize.height >= web.bounds.height + 300
        }, object: nil)
        await fulfillment(of: [scrollable], timeout: 12)
        web.scrollView.setContentOffset(CGPoint(x: 0, y: 300), animated: false)
        try await waitForPage("window.scrollY === 300")
        coordinator.update(web, active: false)
        coordinator.update(web, active: true)
        // Drain the foreground DOM probe before checking that the live page survived.
        _ = try await web.evaluateJavaScript("true")
        try await waitForPage("window.originalTitle === document.querySelector('#title') && window.scrollY === 300")

        coordinator.update(web, active: false)
        coordinator.webViewWebContentProcessDidTerminate(web)
        coordinator.preview = preview("最新草稿")
        coordinator.update(web, active: true)
        try await waitForPage("document.querySelector('li')?.textContent.includes('最新草稿') && !!document.querySelector('input:checked') && window.scrollY === 300")

        coordinator.update(web, active: false)
        _ = try await web.evaluateJavaScript("document.querySelector('#page').replaceChildren()")
        coordinator.update(web, active: true)
        try await waitForPage("document.querySelector('#title')?.textContent === '同一篇文稿' && !!document.querySelector('input:checked')")
    }

    @MainActor func loadOfflineReader(nativeTools: Bool = false, messages: WKScriptMessageHandler = DiscardReaderMessages(), loadImage: CanvasImageLoader? = nil, embeddedTop: CGFloat? = nil) async throws -> WKWebView {
        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(ManuscriptFonts(), forURLScheme: "nomi-font")
        if let loadImage {
            let images = CanvasImageScheme()
            images.load = loadImage
            images.installInReader(config)
        }
        config.userContentController.add(messages, name: "manuscript")
        if nativeTools {
            config.userContentController.addUserScript(WKUserScript(source: "window.nativeBlockTools=true",
                injectionTime: .atDocumentStart, forMainFrameOnly: true))
        }
        let script = try XCTUnwrap(ManuscriptPreview.script)
        config.userContentController.addUserScript(WKUserScript(source: script, injectionTime: .atDocumentEnd, forMainFrameOnly: true))
        let web = WKWebView(frame: CGRect(x: 0, y: 0, width: 500, height: 800), configuration: config)
        web.scrollView.contentInsetAdjustmentBehavior = .never
        let scene = try XCTUnwrap(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
            .first(where: { $0.activationState == .foregroundActive }) ?? UIApplication.shared.connectedScenes.first as? UIWindowScene)
        let window = try XCTUnwrap(scene.windows.first(where: \.isKeyWindow) ?? scene.windows.first)
        window.addSubview(web)
        let loaded = expectation(description: "offline reader")
        let observer = web.observe(\.isLoading, options: [.new]) { _, change in
            if change.newValue == false { loaded.fulfill() }
        }
        defer { observer.invalidate() }
        let rail = WorkspaceRail(edge: .trailing, safeArea: EdgeInsets()).insets(behindSidebar: 0)
        var margins = ManuscriptTypography.pageMargins(width: web.bounds.width, rail: rail)
        margins.top = embeddedTop ?? 0
        web.loadHTMLString(ManuscriptPreview.page(scrolls: embeddedTop == nil, margins: margins), baseURL: nil)
        await fulfillment(of: [loaded], timeout: 45)
        return web
    }

    @MainActor func testNonbreakingSpaceParagraphsStayBlankUntilEdited() async throws {
        let source = "正文\n\n\n\n&nbsp;\n\n&nbsp;"
        XCTAssertTrue(ManuscriptPreview.needed(for: source))
        let web = try await loadOfflineReader()
        defer { web.removeFromSuperview() }
        let result = try await web.callAsyncJavaScript(#"""
            const show = text => window.showManuscript("Title", [{key:"body", source:text, editable:true}], false);
            show(source);
            const article = document.querySelector("article");
            const checks = [article.textContent.trim() === "正文"];
            window.focusManuscriptAt("body", source.indexOf("&nbsp;"));
            checks.push(document.activeElement.textContent === "", manuscriptSelection()?.source === source);
            window.endManuscriptEditing();
            window.focusManuscriptEnd();
            checks.push(document.activeElement.textContent === "", manuscriptSelection()?.source === source);
            document.execCommand("insertText", false, "续写");
            checks.push(manuscriptSelection()?.source === source.slice(0, -6) + "续写");
            document.execCommand("undo");
            checks.push(manuscriptSelection()?.source === source);
            window.endManuscriptEditing();
            show("\\&nbsp;\n\n`&nbsp;`\n\n```\n&nbsp;\n```");
            checks.push(document.querySelector("article").textContent.split("&nbsp;").length === 4);
            return checks;
            """#, arguments: ["source": source], in: nil, contentWorld: .page)
        XCTAssertEqual(result as? [Bool], Array(repeating: true, count: 8))
    }

    @MainActor func testTappingBetweenLinesKeepsEditingAtTheTouch() async throws {
        let web = try await loadOfflineReader()
        defer { web.removeFromSuperview() }
        let result = try await web.callAsyncJavaScript(#"""
            const body = Array.from({length:60}, (_, i) => "Row " + i + " with words").join("\n\n");
            window.showManuscript("Title", [{key:"body", source:body, editable:true}], false);
            const offset = body.indexOf("Row 30");
            window.focusManuscriptAt("body", offset);
            document.activeElement.scrollIntoView({block:"center"});
            const original = document.activeElement;
            const gap = original.closest("p").nextElementSibling;
            const title = document.querySelector("#title");
            let titleClicks = 0;
            title.addEventListener("click", () => titleClicks++);
            function select(node, from, to) {
              getSelection().setBaseAndExtent(node.firstChild, from, node.firstChild, to);
            }
            function lift(node, rect) {
              const event = new Event("touchend", {bubbles:true});
              Object.defineProperty(event, "changedTouches", {value:[{
                clientX:rect.left + 1, clientY:(rect.top + rect.bottom) / 2
              }]});
              node.dispatchEvent(event);
            }
            // At touchend WebKit can still report a selection from elsewhere.
            select(title, 0, 3);
            original.scrollIntoView({block:"center"});
            const before = scrollY;
            lift(gap, gap.getBoundingClientRect());
            const stayed = document.querySelector(".source-field") === original && titleClicks === 0;
            getSelection().removeAllRanges();
            const box = gap.getBoundingClientRect();
            gap.dispatchEvent(new MouseEvent("click", {bubbles:true, clientX:box.left+1, clientY:box.top+2}));
            const caret = window.manuscriptSelection();
            const local = caret?.key === "body" && caret.location === +gap.dataset.start && Math.abs(scrollY-before)<2;
            const next = document.querySelectorAll("article p")[31].querySelector("span");
            select(next, 0, 3);
            lift(next, getSelection().getRangeAt(0).getBoundingClientRect());
            const word = window.manuscriptSelection();
            return [before > 300, stayed, local, word?.location === body.indexOf("Row 31") && word.length === 3];
            """#, arguments: [:], in: nil, contentWorld: .page)
        XCTAssertEqual(result as? [Bool], [true, true, true, true])
    }

    typealias Viewport = (String, Int, Int, CGFloat, CGFloat)
    private static func viewport(_ name: String, _ width: Int, _ height: Int, _ edge: HorizontalEdge?) -> Viewport {
        let rail = WorkspaceRail(edge: edge, safeArea: EdgeInsets()).insets(behindSidebar: 0)
        let margins = ManuscriptTypography.pageMargins(width: CGFloat(width), rail: rail)
        return (name, width, height, margins.leading, margins.trailing)
    }
    let duoViewports = [
        viewport("cover", 466, 678, .trailing), viewport("cover-left", 678, 466, .leading),
        viewport("cover-right", 678, 466, .trailing), viewport("inner", 951, 669, .trailing),
        viewport("inner-inverted", 951, 669, .leading), viewport("inner-left", 669, 951, nil),
        viewport("inner-right", 669, 951, nil)
    ]
    let splits = [viewport("split-left", 425, 608, .leading), viewport("split-right", 425, 608, .trailing)]

    @MainActor func testNativeHeadingHintFollowsCaretAndInput() async throws {
        let scene = try await activeScene()
        let window = UIWindow(windowScene: scene)
        let previous = scene.keyWindow
        defer { window.isHidden = true; previous?.makeKey() }
        var note = Manuscript()
        note.title = "Title"
        note.body = "正文\n"
        let input = try openEditor(Binding(get: { note }, set: { note = $0 }), in: window)
        input.selectedRange = NSRange(location: input.textStorage.length, length: 0)
        input.format?(.heading6)
        let label = try XCTUnwrap(input.subviews.compactMap { $0 as? UILabel }.first { !$0.isHidden })
        XCTAssertEqual(label.text, "H6")
        XCTAssertEqual(note.body, "正文\n###### ")
        input.insertText("字")
        XCTAssertTrue(label.isHidden)
        XCTAssertEqual(note.body, "正文\n###### 字")
        input.deleteBackward()
        XCTAssertFalse(label.isHidden)
        input.resignFirstResponder()
        XCTAssertTrue(label.isHidden)
    }

    @MainActor func testHEICOriginalAcrossDuoViewports() async throws {
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        let picture = UIGraphicsImageRenderer(size: CGSize(width: 960, height: 480), format: format).image { context in
            UIColor.systemTeal.setFill()
            context.fill(CGRect(x: 0, y: 0, width: 960, height: 480))
        }
        let data = NSMutableData()
        let dest = try XCTUnwrap(CGImageDestinationCreateWithData(data, "public.heic" as CFString, 1, nil))
        CGImageDestinationAddImage(dest, try XCTUnwrap(picture.cgImage), nil)
        XCTAssertTrue(CGImageDestinationFinalize(dest))
        let imported = try ImportedFile(name: "photo.HEIC", data: data as Data)
        XCTAssertEqual(imported.file.mime, "image/heic")
        XCTAssertEqual(try ImportedFile(name: "temporary", data: data as Data).file.mime, "image/heic")
        let root = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        var draft = Manuscript()
        _ = try draft.insert(.file(imported), at: .init())
        try Library(directory: root).save(draft)
        let library = Library(directory: root)
        let saved = try XCTUnwrap(library.notes.first)
        let image = try XCTUnwrap(saved.parts.first?.embed?.photo)
        let original = try library.attachmentData(imported.file, in: saved.id)
        XCTAssertEqual(original, data as Data)
        let web = try await loadOfflineReader(loadImage: { id, digest in
            XCTAssertEqual(id, imported.file.id)
            XCTAssertEqual(digest, imported.file.digest)
            return CanvasImage(data: original, mime: imported.file.mime)
        })
        defer { web.removeFromSuperview() }
        for (pose, width, height, left, right) in duoViewports + splits {
            web.frame.size = CGSize(width: width, height: height)
            web.layoutIfNeeded()
            let result = try await web.callAsyncJavaScript(#"""
                for (let i=0; i<15 && document.documentElement.clientWidth !== width; i++) await new Promise(requestAnimationFrame);
                const page = document.querySelector("#page");
                page.style.setProperty("--left", left + "px");
                page.style.setProperty("--right", right + "px");
                showManuscript("HEIC", [{key:"photo", source:"", editable:false, image}], false);
                const img = document.querySelector(".image-line img");
                await img.decode();
                await new Promise(requestAnimationFrame);
                const r = img.getBoundingClientRect();
                return document.documentElement.clientWidth === width && img.naturalWidth === 960 &&
                  img.naturalHeight === 480 && r.width > 0 && r.left >= 0 && r.right <= width+1;
                """#, arguments: ["width": width, "left": left, "right": right, "image": image.readerValue],
                in: nil, contentWorld: .page)
            XCTAssertEqual(result as? Bool, true, pose)
        }
    }

    func testParagraphAlignmentKeepsUnicodeAndAdjacentLines() throws {
        let source = "原文\n## 标题🌱\n> 引用\n末行" as NSString
        let range = source.range(of: "标题🌱\n> 引用\n")
        let centered = try XCTUnwrap(ManuscriptFormat.alignCenter.change(in: source, selection: range))
        let next = source.replacingCharacters(in: centered.range, with: centered.text)
        XCTAssertEqual(next, "原文\n## [](#nomi-align/center)标题🌱\n> [](#nomi-align/center)引用\n末行")
        let selected = NSRange(location: centered.range.location + centered.selection.location, length: centered.selection.length)
        let left = try XCTUnwrap(ManuscriptFormat.alignLeft.change(in: next as NSString, selection: selected))
        XCTAssertEqual((next as NSString).replacingCharacters(in: left.range, with: left.text), source as String)
        XCTAssertTrue(ManuscriptPreview.needed(for: "[](#nomi-align/right)正文"))
        XCTAssertNil(ManuscriptFormat.alignRight.change(in: "- 项目", selection: .init(location: 2, length: 1)))
    }

    @MainActor func testNativeCodeSelectionAcrossDuoViewports() async throws {
        let sink = DockMessages()
        let web = try await loadOfflineReader(nativeTools: true, messages: sink)
        defer { web.removeFromSuperview() }
        for (pose, width, height, left, right) in duoViewports + splits {
            web.frame.size = CGSize(width: width, height: height)
            web.layoutIfNeeded()
            let result = try await web.callAsyncJavaScript(#"""
                for (let i=0; i<20 && innerWidth!==width; i++) await new Promise(requestAnimationFrame);
                const page = document.querySelector("#page");
                page.style.setProperty("--left", left+"px");
                page.style.setProperty("--right", right+"px");
                const name = "85 号票 · 三个词各占多少";
                const source = '~~~python nomi=' + JSON.stringify({caption:name}) + '\nfrom math import exp\n~~~';
                showManuscript("", [{key:"body",source,editable:true}], false);
                const block = page.querySelector(".code-section");
                block.style.removeProperty("width");
                const head = block.querySelector(".code-tools");
                const caption = head.querySelector(".code-caption");
                caption.value = name;
                head.lang = "zh";
                caption.removeAttribute("data-editing");
                const before = block.getBoundingClientRect();
                const edge = getComputedStyle(block).borderColor;
                head.click();
                const style = getComputedStyle(block);
                if (block.dataset.toolTarget !== "code" || style.outlineStyle !== "none" ||
                    style.borderWidth !== "1px" || style.borderRadius !== "8px" || style.borderColor === edge)
                    return "selection " + [style.outline, style.border, style.borderRadius];
                const after = block.getBoundingClientRect();
                if (before.height !== after.height || before.width !== after.width) return "selection resized";
                for (const size of ["auto","260px"]) {
                    block.style.width = size;
                    for (const text of [name, name.repeat(4), ""]) {
                        caption.value = text;
                        head.lang = text ? "zh" : "en";
                        caption.toggleAttribute("data-editing", !text);
                        const row = head.getBoundingClientRect();
                        const label = caption.getBoundingClientRect();
                        const language = head.querySelector(".code-language span").getBoundingClientRect();
                        if (row.height !== 44 || label.left-row.left !== 16 ||
                            Math.abs(row.right-language.right-16) > 0.5 || language.left-label.right < 9.5 ||
                            label.width <= 0 || head.scrollWidth > head.clientWidth)
                            return "header " + [size, head.lang, row.height, label.left-row.left, row.right-language.right];
                    }
                }
                performBlockTool(Number(block.dataset.toolID), "done");
                if (block.dataset.toolTarget || getComputedStyle(block).borderColor !== edge) return "deselection";
                return "ok";
                """#, arguments: ["width":width,"left":left,"right":right], in: nil, contentWorld: .page)
            XCTAssertEqual(result as? String, "ok", pose)
        }
    }

    @MainActor func testNativeBlockToolsAcrossDuoViewports() async throws {
        let sink = DockMessages()
        let web = try await loadOfflineReader(nativeTools: true, messages: sink)
        defer { web.removeFromSuperview() }
        for (pose, width, height, left, right) in duoViewports + splits {
            web.frame.size = CGSize(width: width, height: height)
            web.layoutIfNeeded()
            let result = try await web.callAsyncJavaScript(#"""
                for(let i=0;i<20 && innerWidth!==width;i++) await new Promise(requestAnimationFrame);
                const page=document.querySelector("#page");
                page.style.setProperty("--left",left+"px");
                page.style.setProperty("--right",right+"px");
                const text="首段\n[](#nomi-align/center)正文🌱\n末段\n\n## [](#nomi-align/right)标题";
                const show=source=>window.showManuscript("",[{key:"body",source,editable:true}],false);
                show(text);
                const ps=[...document.querySelectorAll("article p")];
                if(ps.length!==3 || ps[1].style.textAlign!=="center" || ps[1].innerText!=="正文🌱" ||
                   document.querySelector("article h2").style.textAlign!=="right" || page.innerText.includes("nomi-align"))
                   return "prose "+page.innerText;
                const pos=text.indexOf("正文");
                window.focusManuscriptRange("body",pos,pos+2);
                if(manuscriptSelection()?.location!==pos || manuscriptSelection()?.length!==2) return "selection";
                hideManuscriptKeyboard();
                if(manuscriptBodySelection("alignRight")?.length!==2) return "blur";
                endManuscriptEditing();
                show("~~~js\nlet a = 2\n~~~\n\n---");
                document.querySelector(".code-tools").click();
                if(!page.querySelector('[data-tool-target="code"]') ||
                    page.querySelector(".code-fold").getBoundingClientRect().width) return "code";
                return page.scrollWidth<=innerWidth+1 ? "ok" : "overflow";
                """#, arguments: ["width":width,"left":left,"right":right], in: nil, contentWorld: .page)
            XCTAssertEqual(result as? String, "ok", pose)
            let target = try XCTUnwrap(sink.last, pose)
            XCTAssertEqual(target.kind, "code", pose)
            let bar = UIHostingController(rootView: BlockToolBar(target: target, keyboard: true, close: {}, send: { _ in }))
            let available = CGFloat(width) - left - right - 16
            let size = bar.sizeThatFits(in: CGSize(width: available, height: 100))
            XCTAssertLessThanOrEqual(size.width, available + 1, pose)
            XCTAssertEqual(size.height, 44, accuracy: 1, pose)
            _ = try await web.evaluateJavaScript("performBlockTool(\(target.id),'numbers')")
            XCTAssertEqual(sink.last?.numbers, !(target.numbers ?? false), pose)
            let formula = try await web.callAsyncJavaScript(#"""
                const source = "$$\nx^2\n$$";
                showManuscript("",[{key:"body",source,editable:true}],false);
                const block = document.querySelector(".nomi-math-block");
                const rect = block.getBoundingClientRect();
                block.dispatchEvent(new MouseEvent("click",{bubbles:true,clientX:rect.x+5,clientY:rect.y+5}));
                performBlockTool(staleID,"numbers");
                performBlockTool(Number(block.dataset.toolID),"right");
                return document.querySelector(".nomi-math-block").dataset.mathAlign;
                """#, arguments: ["staleID":target.id], in: nil, contentWorld: .page)
            XCTAssertEqual(formula as? String, "right", pose)
            XCTAssertEqual(sink.last?.kind, "formula", pose)
        }
    }

    @MainActor func testHeadingLevelsAcrossDuoViewports() async throws {
        let web = try await loadOfflineReader()
        defer { web.removeFromSuperview() }
        let input = ManuscriptInput()
        try XCTUnwrap(web.window).addSubview(input)
        defer { input.removeFromSuperview() }
        for (pose, width, height, left, right) in duoViewports + splits {
            input.frame = CGRect(x: left, y: 0, width: CGFloat(width) - left - right, height: CGFloat(height))
            XCTAssertTrue(input.becomeFirstResponder(), pose)
            for (index, format) in ManuscriptFormat.headings.enumerated() {
                let level = index + 1
                let prefix = String(repeating: "#", count: level) + " "
                let change = try XCTUnwrap(format.change(in: "", selection: NSRange(location: 0, length: 0)))
                XCTAssertEqual(change.text, prefix)
                XCTAssertEqual(ManuscriptFormat.selectedStyles(in: change.text, range: change.selection), [format, .alignLeft])
                input.text = prefix + "\n正文\n```\n# \n```"
                ManuscriptTypography.apply(to: input.textStorage, hasTitle: false, changed: nil, traits: input.traitCollection)
                input.selectedRange = change.selection
                input.updateHeadingHint()
                let label = try XCTUnwrap(input.subviews.compactMap { $0 as? UILabel }.first { !$0.isHidden })
                XCTAssertEqual(label.text, "H\(level)", pose)
                XCTAssertTrue(input.bounds.contains(label.frame), pose)
                XCTAssertFalse(input.text.contains("H"), pose)
                for position in [prefix.count + 1, (input.text as NSString).range(of: "\n# \n").location + 3] {
                    input.selectedRange = NSRange(location: position, length: 0)
                    input.updateHeadingHint()
                    XCTAssertTrue(label.isHidden, pose)
                }
            }
            input.resignFirstResponder()
            web.frame.size = CGSize(width: width, height: height)
            web.layoutIfNeeded()
            let result = try await web.callAsyncJavaScript(#"""
                for (let i=0; i<15 && document.documentElement.clientWidth !== width; i++)
                    await new Promise(requestAnimationFrame);
                if (document.documentElement.clientWidth !== width) return "layout width " + document.documentElement.clientWidth;
                const page = document.querySelector("#page");
                page.style.setProperty("--left", left + "px");
                page.style.setProperty("--right", right + "px");
                const scale = parseFloat(getComputedStyle(document.documentElement).fontSize) / 17;
                const sizes = [32, 28, 24, 21, 19, 18, 17];
                const lines = [36, 32, 29, 26, 25, 24, 23];
                const checkStyle = (el, level) => {
                    const style = getComputedStyle(el);
                    if (Math.abs(parseFloat(style.fontSize) / scale - sizes[level]) > 0.1 ||
                        Math.abs(parseFloat(style.lineHeight) / scale - lines[level]) > 0.1 ||
                        Number(style.fontWeight) !== (level <= 2 ? 700 : 600))
                        throw Error("Heading " + level + " " + style.font);
                };
                const hint = () => getComputedStyle(document.activeElement, "::before").content;
                for (let level = 1; level <= 6; level++) {
                    const prefix = "#".repeat(level) + " ";
                    const source = prefix + "\n\n正文";
                    showManuscript("Title", [{key:"body", source, editable:true}], false);
                    const row = page.querySelector("article h" + level);
                    if (!row || !row.offsetHeight || row.textContent) return "empty row H" + level;
                    checkStyle(page.querySelector("#title"), 0);
                    checkStyle(row, level);
                    focusManuscriptAt("body", prefix.length);
                    const field = document.activeElement;
                    checkStyle(field, level);
                    const visible = hint() === JSON.stringify("H" + level) || hint() === "attr(data-heading-hint)";
                    if (!visible || field.dataset.headingHint !== "H" + level || manuscriptSelection()?.source !== source)
                        return "focus H" + level + " " + JSON.stringify([hint(),field.dataset.headingHint,manuscriptSelection()]);
                    const box = row.getBoundingClientRect();
                    if (box.left < left - 1 || box.right > width - right + 1)
                        return "width H" + level + " " + JSON.stringify([box.left, box.right, width, left, right]);
                    setManuscriptFormatPanel(true);
                    if (page.querySelector("[data-heading-hint]")) return "panel H" + level;
                    setManuscriptFormatPanel(false);
                    if (document.activeElement.dataset.headingHint !== "H" + level) return "resume H" + level;
                    document.execCommand("insertText", false, "字");
                    if (hint() !== "none" || manuscriptSelection()?.source !== prefix + "字\n\n正文")
                        return "typing H" + level + JSON.stringify(manuscriptSelection());
                    endManuscriptEditing();
                    if (page.querySelector("[data-heading-hint]")) return "blur H" + level;
                    focusManuscriptEnd();
                    if (hint() !== "none") return "body";
                    endManuscriptEditing();
                }
                return "ok";
                """#, arguments: ["left": left, "right": right, "width": width], in: nil, contentWorld: .page)
            XCTAssertEqual(result as? String, "ok", pose)
        }
    }

    @MainActor func testSplitMarkdownUsesTheSameHeadingAndProseGaps() async throws {
        let web = try await loadOfflineReader()
        defer { web.removeFromSuperview() }
        for (pose, width, height, left, right) in duoViewports + splits {
            web.frame.size = CGSize(width: width, height: height)
            web.layoutIfNeeded()
            let result = try await web.callAsyncJavaScript(#"""
                const page = document.querySelector("#page");
                page.style.setProperty("--left", left + "px");
                page.style.setProperty("--right", right + "px");
                const source = ["**Bold line**", "Plain after Enter", "# 标题", "## 小标题", "正文", "- 列表\n- 第二项", "下文"];
                const sections = source.map((source,i) => ({key:String(i), source, editable:true}));
                const gaps = [];
                for (const locked of [true, false]) {
                  showManuscript("Format reset", sections, locked);
                  await document.fonts.ready;
                  const scale = parseFloat(getComputedStyle(document.documentElement).fontSize) / 17;
                  const rows = [...document.querySelectorAll("article > :first-child")];
                  const box = node => node.getBoundingClientRect();
                  for (let i = 1; i < rows.length; i++)
                    gaps.push((box(rows[i]).top - box(rows[i-1]).bottom) / scale);
                  const [first, second] = document.querySelectorAll("article > ul > li");
                  gaps.push((box(second).top - box(first).bottom) / scale);
                }
                return gaps;
                """#, arguments: ["left":left, "right":right], in:nil, contentWorld:.page)
            let gaps = try XCTUnwrap(result as? [Double])
            let expected: [Double] = [16, 28, 10, 8, 16, 16, 16]
            XCTAssertEqual(gaps.count, expected.count * 2, pose)
            for (actual, target) in zip(gaps, expected + expected) {
                XCTAssertEqual(actual, target, accuracy: 0.5, "\(pose) \(gaps)")
            }
        }
    }

    func testTextKitRouting() {
        var note = Manuscript()
        for body in ["正文", "#### 小标题\n\n正文", "1. ABC\n2. As\n3. Okay\n4. \n\n行啊\n新杭",
                     "- ", "- 甲\n- 乙", "1. Beans\n2. Milk\n\n- ", "* one\n* two", "+ item"] {
            note.body = body
            XCTAssertFalse(ManuscriptPreview.needed(for: note), body)
        }
        for body in ["- [x] 已完成", "1. A\n   - B", "1. A\n1. B", "1. A\ncontinued",
                     "- A\n\n> Quote", "- [link](https://example.org)", "1. $x$", "- `code`\n\n~~~\nx\n~~~",
                     "## A\n\n---", "|A|B|\n|---|---|", "- item\n\n    code", "- item\n\nHeading\n==="] {
            note.body = body
            XCTAssertTrue(ManuscriptPreview.needed(for: note), body)
        }
    }

    @MainActor func testTextKitSavedListKeepsBlockAndSelection() async throws {
        let scene = try await activeScene()
        let window = UIWindow(windowScene: scene)
        let previous = scene.keyWindow
        defer { window.isHidden = true; previous?.makeKey() }
        var note = Manuscript()
        note.title = "清单🌱"
        note.usesBlockEditor = true
        let source = "#### 目录\n\n9. **Alpha**\n10. 甲🌱\n11. \n\n行啊\n新杭"
        note.parts = [CloudPart(id: "original", editable: true, text: source)]
        let binding = Binding(get: { note }, set: { note = $0 })
        let input = try openEditor(binding, in: window, useProductionLayout: true)
        XCTAssertNotNil(input.textLayoutManager)
        let text = input.textStorage.string as NSString
        let font = try XCTUnwrap(input.textStorage.attribute(.font, at: text.range(of: "Alpha").location,
                                                            effectiveRange: nil) as? UIFont)
        XCTAssertTrue(font.fontDescriptor.symbolicTraits.contains(.traitBold))
        func caret(_ token: String) throws -> CGRect {
            let index = text.range(of: token).location
            return input.caretRect(for: try XCTUnwrap(input.position(from: input.beginningOfDocument, offset: index)))
        }
        XCTAssertEqual(try caret("Alpha").minX, try caret("甲").minX, accuracy: 2)
        let marker = text.range(of: "11. ")
        for _ in 0..<3 {
            input.selectedRange = text.range(of: "行啊")
            input.selectedRange = NSRange(location: marker.location, length: 0)
            XCTAssertEqual(input.selectedRange.location, NSMaxRange(marker))
            XCTAssertEqual(note.parts[0].text, source)
        }
        input.setMarkedText("zheng", selectedRange: NSRange(location: 5, length: 0))
        input.setMarkedText("正", selectedRange: NSRange(location: 1, length: 0))
        input.unmarkText()
        let edited = source.replacingOccurrences(of: "11. ", with: "11. 正")
        XCTAssertEqual(note.parts, [CloudPart(id: "original", editable: true, text: edited)])
        XCTAssertEqual(note.body, "")
        let reopened = try openEditor(binding, in: window, useProductionLayout: true)
        XCTAssertEqual(reopened.text, "清单🌱\n" + edited)
        note.parts.append(CloudPart(id: "another", editable: true, text: "后文"))
        XCTAssertTrue(ManuscriptPreview.needed(for: note))
    }

    @MainActor func testTextKitMiddleReturnUndo() async throws {
        let scene = try await activeScene()
        let window = UIWindow(windowScene: scene)
        let previous = scene.keyWindow
        defer { window.isHidden = true; previous?.makeKey() }
        var note = Manuscript()
        note.title = "清单"
        let initial = "8. 甲🌱乙\n9. **Milk**\n10. 茶\n\n1. Next"
        note.body = initial
        let input = try openEditor(Binding(get: { note }, set: { note = $0 }), in: window, useProductionLayout: true)
        input.selectedRange = NSRange(location: "清单\n8. 甲🌱".utf16.count, length: 0)
        let undo = try XCTUnwrap(input.undoManager)
        undo.beginUndoGrouping()
        input.insertText("\n")
        undo.endUndoGrouping()
        let inserted = "8. 甲🌱\n9. 乙\n10. **Milk**\n11. 茶\n\n1. Next"
        XCTAssertEqual(note.body, inserted)
        XCTAssertEqual(input.selectedRange.location, "清单\n8. 甲🌱\n9. ".utf16.count)
        XCTAssertFalse(ManuscriptPreview.needed(for: note))
        undo.undo()
        XCTAssertEqual(note.body, initial)
        undo.redo()
        XCTAssertEqual(note.body, inserted)
    }

    @MainActor func testTextKitListGeometryAcrossDuoViewports() async throws {
        let scene = try await activeScene()
        let window = UIWindow(windowScene: scene)
        let previous = scene.keyWindow
        defer { window.isHidden = true; previous?.makeKey() }
        var note = Manuscript()
        note.title = "Title"
        let binding = Binding(get: { note }, set: { note = $0 })
        let web = try await loadOfflineReader()
        defer { web.removeFromSuperview() }
        for (pose, width, height, left, right) in duoViewports + splits {
            for marker in ["1. ", "- "] {
                let second = marker == "- " ? "- " : "2. "
                let source = "Above\n\n" + marker + "Beans\n" + second + "Milk\n\nCoffee"
                note.body = source
                let input = try openEditor(binding, in: window, useProductionLayout: true)
                let layout = try XCTUnwrap(input.textLayoutManager)
                let content = try XCTUnwrap(layout.textContentManager)
                let size = CGSize(width: width, height: height)
                web.frame.size = size
                web.layoutIfNeeded()
                let result = try await web.callAsyncJavaScript(#"""
                    const page = document.querySelector("#page");
                    page.style.setProperty("--left", left + "px");
                    page.style.setProperty("--right", right + "px");
                    showManuscript("Title", [{key:"body", source, editable:true}], true);
                    await document.fonts.ready;
                    const scale = parseFloat(getComputedStyle(document.documentElement).fontSize) / 17;
                    const rows = [...document.querySelectorAll("article > p, article > :is(ul,ol) > li")];
                    return rows.map(row => {
                      const rect = row.getBoundingClientRect();
                      return [(rect.left - rows[0].getBoundingClientRect().left) / scale,
                              (rect.top - rows[0].getBoundingClientRect().top) / scale];
                    });
                    """#, arguments: ["left": left, "right": right, "source": source], in: nil, contentWorld: .page)
                let positions = try XCTUnwrap(result as? [[CGFloat]])
                XCTAssertEqual(positions.count, 4, pose)
                input.frame.size = size
                input.textContainerInset = UIEdgeInsets(top: 8, left: left, bottom: 24, right: right)
                input.layoutIfNeeded()
                layout.ensureLayout(for: content.documentRange)
                let text = input.textStorage.string as NSString
                let rects = try ["Above", "Beans", "Milk", "Coffee"].map { word in
                    let offset = text.range(of: word).location
                    return input.caretRect(for: try XCTUnwrap(input.position(from: input.beginningOfDocument, offset: offset)))
                }
                for (caret, point) in zip(rects, positions) {
                    XCTAssertEqual(caret.minX - rects[0].minX, point[0], accuracy: 2, pose + marker)
                    XCTAssertEqual(caret.midY - rects[0].midY, point[1], accuracy: 2, pose + marker)
                    XCTAssertEqual(caret.height, rects[0].height, accuracy: 1, pose)
                }
                let start = text.range(of: marker).location
                let location = try XCTUnwrap(content.location(content.documentRange.location, offsetBy: start))
                let paragraph = try XCTUnwrap(layout.textLayoutFragment(for: location)?.textElement as? NSTextParagraph)
                XCTAssertTrue(paragraph.attributedString.string.hasPrefix(marker == "- " ? "• Beans" : "1. Beans"),
                              paragraph.attributedString.string)
                input.selectedRange = NSRange(location: start, length: 0)
                XCTAssertEqual(input.selectedRange.location, text.range(of: "Beans").location, pose)
                XCTAssertEqual(note.body, source, pose)
                input.insertText("鲜")
                XCTAssertEqual(note.body, source.replacingOccurrences(of: "Beans", with: "鲜Beans"), pose)
                XCTAssertTrue(input.isFirstResponder)
                XCTAssertTrue(input.textLayoutManager === layout)
            }
        }
    }

    @MainActor func testListMarkerIndent() {
        for (body, expected) in [("1. ", true), ("中文🌱\n- ", true), ("  12) ", true),
                                 ("* ", true), ("+ ", true), ("- [ ] ", false),
                                 ("3.14 ", false), ("正文 1. ", false), ("    - ", false),
                                 ("~~~\n1. ", false), ("$$\n- ", false)] {
            let storage = NSTextStorage(string: "Title\n" + body)
            ManuscriptTypography.apply(to: storage, hasTitle: true, changed: nil, traits: .current)
            let index = (storage.string as NSString).lineRange(for: NSRange(location: storage.length, length: 0)).location
            let marker = storage.attribute(ManuscriptTypography.nextListMarker, at: index, effectiveRange: nil)
            XCTAssertEqual(marker != nil, expected, body)
            let style = storage.attribute(.paragraphStyle, at: index, effectiveRange: nil) as? NSParagraphStyle
            XCTAssertEqual((style?.firstLineHeadIndent ?? 0) > 0, expected, body)
            if expected {
                XCTAssertGreaterThan(style!.headIndent, style!.firstLineHeadIndent)
                if body.contains("12)") { XCTAssertEqual(marker as? String, "  13) ") }
            }
        }
    }

    @MainActor func testNativeListBackspace() async throws {
        let scene = try await activeScene()
        let window = UIWindow(windowScene: scene)
        let previous = scene.keyWindow
        defer { window.isHidden = true; previous?.makeKey() }
        for marker in ["1. ", "  10) ", "- ", "* ", "+ "] {
            var note = Manuscript()
            note.title = "Title"
            note.body = marker
            let input = try openEditor(Binding(get: { note }, set: { note = $0 }), in: window)
            input.selectedRange = NSRange(location: input.textStorage.length, length: 0)
            input.deleteBackward()
            XCTAssertEqual(note.body, "")
            XCTAssertEqual(input.selectedRange.location, "Title\n".utf16.count)
            input.insertText(marker + "甲乙")
            input.deleteBackward()
            XCTAssertEqual(note.body, marker + "甲")
            input.insertText("\n")
            let markerY = input.caretRect(for: input.endOfDocument).midY
            input.deleteBackward()
            XCTAssertEqual(note.body, marker + "甲\n")
            XCTAssertEqual(input.selectedRange.location, ("Title\n" + marker + "甲\n").utf16.count)
            XCTAssertEqual(input.caretRect(for: input.endOfDocument).midY, markerY, accuracy: 2)
            input.deleteBackward()
            XCTAssertEqual(note.body, marker + "甲")
            input.insertText("\n")
            input.deleteBackward()
            input.insertText("正文")
            XCTAssertEqual(note.body, marker + "甲\n\n正文")
            XCTAssertTrue(input.isFirstResponder)
            input.resignFirstResponder()
        }
    }

    // Both editing surfaces must preserve the same visible rows, even
    // when the original Markdown separator changes role after Backspace.
    private let listToProse = [
        ["1. xxx\n2. yyy", "1. xxx\n\nyyy"],
        ["1. xxx\r\n2. yyy\r\n\r\n正文", "1. xxx\r\n\r\nyyy\r\n正文"],
        ["1. xxx\n2. **yyy**", "1. xxx\n\n**yyy**"],
        ["- xxx\n- yyy", "- xxx\n\nyyy"],
        ["1. xxx\n2. yyy\n3. zzz", "1. xxx\n\nyyy\n\n2. zzz"],
        ["8. xxx\n9. yyy\n10. zzz\n11. end", "8. xxx\n\nyyy\n\n9. zzz\n10. end"],
        ["1. yyy\n2. zzz", "yyy\n\n2. zzz"],
        ["1. xxx\n\n2. yyy", "1. xxx\n\nyyy"],
        ["1. xxx\n2. yyy\n\n正文", "1. xxx\n\nyyy\n正文"],
        ["- xxx\n- yyy\n\n\n正文", "- xxx\n\nyyy\n\n正文"],
        ["1. xxx\n2. yyy\n", "1. xxx\n\nyyy\n"],
        ["1. xxx\n2. yyy\n\n", "1. xxx\n\nyyy\n"],
        ["开头\n\n1. yyy\n\n正文", "开头\nyyy\n正文"],
        ["开头\n\n\n- yyy\n\n\n正文", "开头\n\nyyy\n\n正文"],
        ["1. xxx\n2. yyy\n\n## 标题", "1. xxx\n\nyyy\n\n## 标题"],
        ["1. xxx\n2. yyy\n\n3. zzz", "1. xxx\n\nyyy\n\n3. zzz"]
    ]

    @MainActor func testNativeListBackspaceBeforeText() async throws {
        let scene = try await activeScene()
        let window = UIWindow(windowScene: scene)
        let previous = scene.keyWindow
        defer { window.isHidden = true; previous?.makeKey() }
        for pair in listToProse {
            let (source, expected) = (pair[0], pair[1])
            var note = Manuscript()
            note.title = "Title"
            note.body = source
            let input = try openEditor(Binding(get: { note }, set: { note = $0 }), in: window)
            input.selectedRange = NSRange(location: (input.text as NSString).range(of: "yyy").location, length: 0)
            input.deleteBackward()
            XCTAssertEqual(note.body, expected, source)
            XCTAssertEqual(input.selectedRange.location, (("Title\n" + expected) as NSString).range(of: "yyy").location, source)
            XCTAssertTrue(input.isFirstResponder)
            if expected.contains("正文") {
                func rowDistance(_ view: ManuscriptInput) throws -> CGFloat {
                    func y(_ word: String) throws -> CGFloat {
                        let offset = (view.text as NSString).range(of: word).location
                        let position = try XCTUnwrap(view.position(from: view.beginningOfDocument, offset: offset))
                        return view.caretRect(for: position).midY
                    }
                    return try y("正文") - y("yyy")
                }
                let distance = try rowDistance(input)
                XCTAssertEqual(distance, expected.contains("yyy\n\n正文") ? 88 : 44, accuracy: 1, source)
                input.insertText("前")
                XCTAssertEqual(note.body, expected.replacingOccurrences(of: "yyy", with: "前yyy"))
                XCTAssertEqual(try rowDistance(input), distance, accuracy: 1, source)
                input.resignFirstResponder()
                let reopened = try openEditor(Binding(get: { note }, set: { note = $0 }), in: window)
                XCTAssertEqual(try rowDistance(reopened), distance, accuracy: 1, source)
                reopened.resignFirstResponder()
                continue
            }
            input.resignFirstResponder()
        }
    }

    @MainActor func testNativeListExitKeepsFollowingTextInPlace() async throws {
        let scene = try await activeScene()
        let window = UIWindow(windowScene: scene)
        let previous = scene.keyWindow
        defer { window.isHidden = true; previous?.makeKey() }
        for (pose, width, height, left, right) in duoViewports + splits {
            for head in ["1. CoT\n2. Latent Space\n3. LT", "- CoT\n- Latent Space\n- LT"] {
                var note = Manuscript()
                note.title = "Title"
                let binding = Binding(get: { note }, set: { note = $0 })
                for enter in [true, false] {
                    note.body = head + "\n\n123"
                    let input = try openEditor(binding, in: window, useProductionLayout: true)
                    input.frame.size = CGSize(width: width, height: height)
                    input.textContainerInset = UIEdgeInsets(top: 8, left: left, bottom: 24, right: right)
                    input.selectedRange = NSRange(location: ("Title\n" + head).utf16.count, length: 0)
                    func distance() throws -> CGFloat {
                        input.layoutIfNeeded()
                        func y(_ word: String) throws -> CGFloat {
                            let index = (input.text as NSString).range(of: word).location
                            let position = try XCTUnwrap(input.position(from: input.beginningOfDocument, offset: index))
                            return input.caretRect(for: position).midY
                        }
                        return try y("123") - y("LT")
                    }
                    input.insertText("\n")
                    let baseline = try distance()
                    XCTAssertEqual(baseline, 88, accuracy: 1, pose)
                    if enter { input.insertText("\n") } else { input.deleteBackward() }
                    XCTAssertEqual(note.body, head + "\n\n\n123", pose)
                    XCTAssertEqual(try distance(), baseline, accuracy: 1, pose)
                    input.insertText("字")
                    XCTAssertEqual(note.body, head + "\n\n字\n123", pose)
                    XCTAssertEqual(try distance(), baseline, accuracy: 1, pose)
                    input.deleteBackward()
                    XCTAssertEqual(note.body, head + "\n\n\n123", pose)
                    XCTAssertEqual(try distance(), baseline, accuracy: 1, pose)
                    input.resignFirstResponder()
                }
            }
        }
    }

    @MainActor func testNativeListBlankBeforeProse() async throws {
        let scene = try await activeScene()
        let window = UIWindow(windowScene: scene)
        let previous = scene.keyWindow
        defer { window.isHidden = true; previous?.makeKey() }
        for marker in ["1. ", "- "] {
            var note = Manuscript()
            note.title = "Title"
            let head = marker + "Okay"
            note.body = head + "\n\n\n行啊\n新杭"
            let input = try openEditor(Binding(get: { note }, set: { note = $0 }), in: window)
            let end = ("Title\n" + head).utf16.count
            input.selectedRange = NSRange(location: end + 2, length: 0)
            input.deleteBackward()
            XCTAssertEqual(note.body, head + "\n\n行啊\n新杭")
            XCTAssertEqual(input.selectedRange, NSRange(location: end, length: 0))
            XCTAssertTrue(input.isFirstResponder)
            input.resignFirstResponder()
        }
    }

    @MainActor func testNativeListReturn() async throws {
        let scene = try await activeScene()
        let window = UIWindow(windowScene: scene)
        let previous = scene.keyWindow
        defer { window.isHidden = true; previous?.makeKey() }
        for (marker, next) in [("9. ", "10. "), ("  2) ", "  3) "), ("- ", "- "), ("* ", "* "), ("+ ", "+ ")] {
            var note = Manuscript()
            note.title = "Title"
            note.body = marker + "甲🌱"
            let input = try openEditor(Binding(get: { note }, set: { note = $0 }), in: window)
            input.selectedRange = NSRange(location: input.textStorage.length, length: 0)
            input.insertText("\n")
            XCTAssertEqual(note.body, marker + "甲🌱\n" + next)
            input.insertText("乙")
            let last = input.caretRect(for: input.endOfDocument).midY
            let pitch = UIFont.preferredFont(forTextStyle: .body, compatibleWith: input.traitCollection).pointSize * 44 / 17
            input.insertText("\n")
            let emptyItem = input.caretRect(for: input.endOfDocument).midY
            XCTAssertEqual(emptyItem - last, pitch, accuracy: 1, marker)
            input.insertText("\n")
            XCTAssertEqual(input.caretRect(for: input.endOfDocument).midY, emptyItem, accuracy: 1, marker)
            XCTAssertEqual(note.body, marker + "甲🌱\n" + next + "乙\n")
            XCTAssertEqual(input.selectedRange.location, input.textStorage.length)
            input.insertText("正文")
            XCTAssertEqual(input.caretRect(for: input.endOfDocument).midY, emptyItem, accuracy: 1, marker)
            XCTAssertEqual(note.body, marker + "甲🌱\n" + next + "乙\n\n正文")
            XCTAssertTrue(input.isFirstResponder)
            input.resignFirstResponder()
        }
    }

    @MainActor func testListRunBoundaries() async throws {
        let web = try await loadOfflineReader()
        defer { web.removeFromSuperview() }
        let result = try await web.callAsyncJavaScript(#"""
            const errors = [];
            for (const [source, key, expected] of [
              ["1. A\n2. X\n3. C\n\nNext", "deleteContentBackward",
               [["1. A\n2. \n3. C\n\nNext",8],["1. A\n\n&nbsp;\n\n2. C\n\nNext",6],
                ["1. A\n2. C\n\nNext",4]]],
              ["1. A\n1. X\n1. C", "deleteContentBackward",
               [["1. A\n1. \n1. C",8],["1. A\n\n&nbsp;\n\n2. C",6],["1. A\n2. C",4]]],
              ["1. A\n\nX\nNext", "deleteContentBackward", [["1. A\n\n\nNext",6],["1. A\n\nNext",4]]],
              ["1. A\n\nX\nNext", "insertLineBreak", [["1. A\n\nX\n\nNext",8],["1. A\n\nX\n\n\nNext",9]]]
            ]) {
              showManuscript("Title", [{key:"body", source, editable:true}], false);
              focusManuscriptAt("body", source.indexOf("X")+1);
              for (const [text, offset] of expected) {
                const event = new InputEvent("beforeinput", {inputType:key,bubbles:true,cancelable:true});
                if (document.activeElement.dispatchEvent(event))
                  document.execCommand(key === "insertLineBreak" ? "insertParagraph" : "delete");
                await new Promise(requestAnimationFrame);
                const state = manuscriptSelection();
                if (state.source !== text || state.location !== offset || state.length ||
                    document.querySelectorAll(".source-field").length !== 1)
                  errors.push(JSON.stringify({source,key,text,offset,state}));
              }
            }
            return errors;
            """#, arguments: [:], in: nil, contentWorld: .page)
        XCTAssertEqual(result as? [String], [])
    }

    @MainActor func testTrackpadCaret() async throws {
        let web = try await loadOfflineReader()
        defer { web.removeFromSuperview() }
        for (pose, width, height, left, right) in duoViewports + splits {
            web.frame.size = CGSize(width: width, height: height)
            web.layoutIfNeeded()
            let result = try await web.callAsyncJavaScript(#"""
                const page = document.querySelector("#page");
                page.style.setProperty("--left", left + "px");
                page.style.setProperty("--right", right + "px");
                const errors = [];
                const show = (source, at = source.length) => {
                  showManuscript("Title", [{key:"body", source, editable:true}], false);
                  focusManuscriptAt("body", at);
                };
                const move = async dir => {
                  getSelection().modify("move", dir, "line");
                  await new Promise(requestAnimationFrame);
                  await new Promise(requestAnimationFrame);
                };
                for (const list of ["1. Beans\n2. Milk","- Beans\n- Milk"]) {
                  const source = "Above\n\n" + list + "\n\nCoffee";
                  show(source);
                  let input = document.activeElement;
                  const check = (word, expected = source) => {
                    const state = manuscriptSelection();
                    const start = expected.indexOf(word);
                    if (document.activeElement !== input || !manuscriptInputBounds() ||
                        state?.source !== expected || state.length || state.location < start ||
                        state.location > start + word.length)
                      errors.push(JSON.stringify({list,word,expected,state}));
                  };
                  for (const word of ["Milk","Beans","Above"]) {
                    await move("backward");
                    check(word);
                  }
                  for (const word of ["Beans","Milk","Coffee"]) {
                    await move("forward");
                    check(word);
                  }
                  await move("backward");
                  const at = manuscriptSelection().location;
                  document.execCommand("insertText",false,"新");
                  const updated = source.slice(0,at)+"新"+source.slice(at);
                  await move("forward");
                  check("Coffee", updated);
                  const edited = manuscriptSelection().location;
                  document.execCommand("insertText",false,"!");
                  const saved = updated.slice(0,edited)+"!"+updated.slice(edited);
                  if (manuscriptSelection().source !== saved) errors.push("write " + list);
                  endManuscriptEditing();
                  if (!document.querySelector("article li:last-child").textContent.includes("新") ||
                      !document.querySelector("article p:last-child").textContent.includes("!") ||
                      document.querySelector("article[contenteditable]")) errors.push("save " + list);
                  show(list+"\n\n\nAfter");
                  input = document.activeElement;
                  await move("backward");
                  if (manuscriptSelection().location !== list.length+2) errors.push("blank "+list);
                  await move("backward");
                  check("Milk",list+"\n\n\nAfter");
                }
                const sections = ["Above","1. Beans\n2. Milk","After"].map((source,i) =>
                    ({key:"b"+i, source, editable:true}));
                showManuscript("Title", sections, false);
                focusManuscriptAt("b2", 5);
                const host = document.activeElement;
                for (const [direction, key, word] of [
                  ["backward","b1","Milk"], ["backward","b1","Beans"], ["backward","b0","Above"],
                  ["forward","b1","Beans"], ["forward","b1","Milk"], ["forward","b2","After"]
                ]) {
                  await move(direction);
                  const state = manuscriptSelection();
                  const run = document.querySelector(".source-field");
                  if (host !== document.activeElement || state?.key !== key || run?.textContent !== word)
                    errors.push(JSON.stringify({direction,key,word,state}));
                  if (word === "Above") document.execCommand("insertText",false,"!");
                }
                endManuscriptEditing();
                if (page.isContentEditable || page.querySelector("[data-body-input]") ||
                    !page.querySelector("article").textContent.includes("!") ||
                    page.querySelector("article:last-child").textContent !== "After") errors.push("blocks");
                for (const source of ["1. A\n2. \n3. C", "- A\n-\n- C"]) {
                  show(source);
                  await move("backward");
                  const caret = manuscriptSelection();
                  if (caret.source !== source || caret.location !== source.lastIndexOf("\n"))
                    errors.push(JSON.stringify({source,caret}));
                  await move("backward");
                  if (document.querySelector(".source-field")?.textContent !== "A") errors.push("empty item");
                }
                return errors.slice(0,3);
                """#, arguments: ["left": left, "right": right], in: nil, contentWorld: .page)
            XCTAssertEqual(result as? [String], [], pose)
        }
    }

    @MainActor func testTextKitTrackpadAcrossTitle() async throws {
        let scene = try await activeScene()
        let window = UIWindow(windowScene: scene)
        let previous = scene.keyWindow
        defer { window.isHidden = true; previous?.makeKey() }
        var note = Manuscript()
        note.usesBlockEditor = true
        let body = "123\n456\n\n1. ABC\n2. \n3. XYZ"
        let binding = Binding(get: { note }, set: { note = $0 })
        for (pose, width, height, left, right) in duoViewports + splits {
            note.title = "Untitled note"
            note.parts = [CloudPart(id: "original", editable: true, text: body)]
            let input = try openEditor(binding, in: window, useProductionLayout: true)
            XCTAssertFalse(input.isScrollEnabled)
            XCTAssertGreaterThanOrEqual(input.textContainerInset.top, ManuscriptTypography.topInset, pose)
            input.frame.size = CGSize(width: width, height: height)
            input.textContainerInset.left = left
            input.textContainerInset.right = right
            input.layoutIfNeeded()
            input.selectedRange = NSRange(location: note.title.utf16.count + 2, length: 0)
            for _ in 0..<3 {
                for direction in [UITextLayoutDirection.up, .down] {
                    let start = try XCTUnwrap(input.selectedTextRange?.start)
                    let point = try XCTUnwrap(input.position(from: start, in: direction, offset: 1))
                    input.selectedTextRange = input.textRange(from: point, to: point)
                    let at = input.selectedRange.location
                    if direction == .up {
                        XCTAssertLessThanOrEqual(at, note.title.utf16.count, pose)
                        input.insertText("新")
                        XCTAssertEqual(note.parts.first?.text, body, pose)
                    } else {
                        XCTAssertTrue((1...4).contains(at - note.title.utf16.count), pose)
                        XCTAssertTrue(input.isFirstResponder, pose)
                    }
                }
            }
            let index = input.selectedRange.location - note.title.utf16.count - 1
            guard (0...3).contains(index) else { return XCTFail("Wrong body position in \(pose)") }
            input.insertText("Z")
            XCTAssertEqual(note.title.filter { $0 == "新" }.count, 3, pose)
            XCTAssertEqual(note.title.replacingOccurrences(of: "新", with: ""), "Untitled note", pose)
            XCTAssertEqual(note.parts.first?.text, (body as NSString).replacingCharacters(
                in: NSRange(location: index, length: 0), with: "Z"), pose)
            input.resignFirstResponder()
        }
    }

    @MainActor func testTrackpadAcrossTitle() async throws {
        let web = try await loadOfflineReader(embeddedTop: 76)
        defer { web.removeFromSuperview() }
        for (pose, width, height, left, right) in duoViewports + splits {
            web.frame.size = CGSize(width: width, height: height)
            web.layoutIfNeeded()
            let result = try await web.callAsyncJavaScript(#"""
                const page = document.querySelector("#page");
                page.style.setProperty("--left", left + "px");
                page.style.setProperty("--right", right + "px");
                const errors = [];
                const move = async dir => {
                  getSelection().modify("move", dir, "line");
                  await new Promise(requestAnimationFrame);
                  await new Promise(requestAnimationFrame);
                };
                for (const blocks of [["123\n456\n\n1. ABC\n2.\n3. XYZ"], ["123","- ABC"], ["1. ABC\n2. XYZ"]]) {
                  const title = "Untitled note";
                  showManuscript(title, blocks.map((source,i) => ({source,key:"b"+i,editable:true})), false);
                  const y = node => node.getBoundingClientRect().top + scrollY;
                  const titleTop = y(page.querySelector("#title"));
                  if (Math.abs(titleTop - topInset) > 1) errors.push("title inset "+titleTop);
                  const first = blocks[0].includes("123") ? "123" : "ABC";
                  focusManuscriptAt("b0", blocks[0].indexOf(first)+1);
                  const host = document.activeElement;
                  const field = () => page.querySelector(".source-field");
                  const check = word => {
                    if (!getSelection().isCollapsed || !manuscriptInputBounds() ||
                        document.activeElement !== host || field()?.textContent !== word)
                      errors.push(JSON.stringify({word,actual:field()?.textContent,selection:manuscriptSelection()}));
                  };
                  await move("backward");
                  check(title);
                  if (errors.length) return errors;
                  if (Math.abs(y(field()) - titleTop) > 1) errors.push("title shifted");
                  document.execCommand("insertText",false,"新");
                  const updated = field().textContent;
                  if (updated.replace("新","") !== title || !updated.includes("新")) errors.push(updated);
                  await move("forward");
                  check(first);
                  const pos = manuscriptSelection().location;
                  document.execCommand("insertText",false,"Z");
                  const expected = blocks[0].slice(0,pos)+"Z"+blocks[0].slice(pos);
                  await move("backward");
                  check(updated);
                  await move("forward");
                  if (manuscriptSelection()?.source !== expected) errors.push("body");
                  await move("backward");
                  check(updated);
                  getSelection().selectAllChildren(field());
                  endManuscriptEditing();
                  if (page.isContentEditable || page.querySelector("#title").textContent !== updated ||
                      page.querySelector("[data-body-input],[data-title-input],.source-field") || !getSelection().isCollapsed)
                    errors.push("finish");
                }
                showManuscript("A", [{key:"body", source:"1. ABC", editable:true}], false);
                page.querySelector("#title").click();
                const input = document.activeElement;
                const key = inputType => input.dispatchEvent(new InputEvent("beforeinput",
                  {inputType,bubbles:true,cancelable:true}));
                const titleField = page.querySelector(".source-field");
                getSelection().collapse(titleField.firstChild,1);
                if (key("deleteContentBackward") || titleField.textContent || !manuscriptInputBounds())
                  errors.push("delete title");
                if (key("deleteContentBackward")) errors.push("crossed start");
                document.execCommand("insertText",false,"Title");
                if (key("insertLineBreak") || manuscriptSelection()?.source !== "1. ABC" ||
                    page.querySelector("#title").textContent !== "Title") errors.push("return");
                endManuscriptEditing();
                return errors;
                """#, arguments: ["left": left, "right": right, "topInset": 76 + ManuscriptTypography.topInset],
                 in: nil, contentWorld: .page)
            let issues = try XCTUnwrap(result as? [String])
            XCTAssertEqual(issues, [], pose)
            if !issues.isEmpty { return }
        }
    }

    @MainActor func testListEditing() async throws {
        let web = try await loadOfflineReader()
        defer { web.removeFromSuperview() }
        for (pose, width, height, left, right) in duoViewports + splits {
            web.frame.size = CGSize(width: width, height: height)
            web.layoutIfNeeded()
            let result = try await web.callAsyncJavaScript(#"""
                const page = document.querySelector("#page");
                page.style.setProperty("--left", left + "px");
                page.style.setProperty("--right", right + "px");
                const errors = [];
                function start(source, at = source.length) {
                  showManuscript("Title", [{key:"body", source, editable:true}], false);
                  focusManuscriptAt("body", at);
                }
                function beforeInput(type = "insertParagraph", composing = false) {
                  return document.activeElement.dispatchEvent(new InputEvent("beforeinput", {
                    inputType:type, bubbles:true, cancelable:true, isComposing:composing
                  }));
                }
                function check(source, tag, offset = source.length) {
                  const state = manuscriptSelection();
                  const li = document.querySelector(".source-field").closest("li");
                  if (state?.source !== source || state?.location !== offset || state.length ||
                      (tag ? !li?.parentElement.matches(tag) ||
                          li.getBoundingClientRect().left <= document.querySelector("article").getBoundingClientRect().left
                        : !!li))
                    errors.push(JSON.stringify({source,state,tag,actual:li?.parentElement.tagName}));
                }
                const type = text => document.execCommand("insertText", false, text);
                for (const [first, next, tag] of [["1.", "2.", "ol"], ["9)", "10)", "ol"],
                    ["-", "-", "ul"], ["+", "+", "ul"], ["*", "*", "ul"]]) {
                  start(first);
                  type(" ");
                  check(first + " ", tag);
                  type("甲🌱");
                  const head = first + " 甲🌱\n";
                  if (!beforeInput("insertParagraph", true)) errors.push("composition");
                  beforeInput();
                  check(head + next + " ", tag);
                  const current = document.querySelector(".source-field").closest("li");
                  const markerY = current.getBoundingClientRect().top + scrollY;
                  const pitch = markerY - current.previousElementSibling.getBoundingClientRect().top - scrollY;
                  const bodyStyle = getComputedStyle(document.querySelector("#page"));
                  if (Math.abs(pitch - parseFloat(bodyStyle.lineHeight) * 44 / 28) > 1 ||
                      getComputedStyle(current).fontSize !== bodyStyle.fontSize) errors.push(JSON.stringify({pitch}));
                  beforeInput("insertLineBreak");
                  check(head, null);
                  const bodyY = document.querySelector(".source-field").getBoundingClientRect().top + scrollY;
                  if (Math.abs(bodyY - markerY) > 1) errors.push(JSON.stringify({markerY, bodyY}));
                  type("正文");
                  check(head + "\n正文", null);
                  const typedY = document.querySelector(".source-field").getBoundingClientRect().top + scrollY;
                  endManuscriptEditing();
                  const savedY = document.querySelector("article > p")?.getBoundingClientRect().top + scrollY;
                  if (Math.abs(typedY - markerY) > 1 || Math.abs(savedY - markerY) > 1)
                    errors.push(JSON.stringify({markerY, typedY, savedY}));
                  if (document.querySelector("article > p")?.textContent !== "正文") errors.push("merged into list");
                  start(first + " ");
                  if (!beforeInput("deleteContentBackward", true)) errors.push("marked delete");
                  beforeInput("deleteContentBackward");
                  check("", null);
                  start(first + " 甲🌱");
                  beforeInput();
                  document.activeElement.dispatchEvent(new KeyboardEvent("keydown", {key:"Backspace",cancelable:true}));
                  check(head, null);
                  type("正文");
                  check(head + "\n正文", null);
                }
                for (const key of ["insertParagraph", "deleteContentBackward"]) {
                  for (const head of ["1. CoT\n2. Latent Space\n3. LT", "- CoT\n- Latent Space\n- LT"]) {
                    const tail = "\n\n123";
                    start(head + tail, head.length);
                    beforeInput();
                    const reference = layout();
                    beforeInput(key);
                    check(head + "\n" + tail, null, head.length + 2);
                    compareLayout(reference, "blank " + key);
                    type("字");
                    const typed = head + "\n\n字\n123";
                    check(typed, null, head.length + 3);
                    compareLayout(reference, "first glyph " + key);
                    document.execCommand("delete");
                    check(head + "\n" + tail, null, head.length + 2);
                    compareLayout(reference, "cleared " + key);
                    type("字");
                    endManuscriptEditing();
                    showManuscript("Title", [{key:"body", source:typed, editable:true}], false);
                    compareLayout(reference, "reopened " + key);
                  }
                }
                for (const [tag, items, nl] of [["ol", ["1. ABC","2. As","3. Okay"], "\n"],
                    ["ul", ["- ABC","- As","- Okay"], "\r\n"]]) {
                  const head = ["123","456","",...items].join(nl);
                  const tail = ["行啊","新杭"].join(nl);
                  const original = head + nl.repeat(3) + tail;
                  const expected = head + nl.repeat(2) + tail;
                  const blocks = [{key:"body", source:original, editable:true},
                    {key:"photo", source:"", editable:false, image:{id:"sample",name:"sample.svg",sha256:"test"}}];
                  const marker = tag === "ol" ? "4. " : "- ";
                  const prefix = head + nl + marker;
                  const draft = prefix + nl.repeat(2) + tail;
                  showManuscript("Title", [{...blocks[0], source:draft}, blocks[1]], false);
                  function tapEmptyItem(dx) {
                    const row = document.querySelector("article li:last-child");
                    const rect = row.getBoundingClientRect();
                    const x = rect.left + dx, y = rect.top + rect.height/2;
                    const target = document.elementFromPoint(x,y);
                    target.dispatchEvent(new MouseEvent("click", {bubbles:true, clientX:x, clientY:y}));
                    if (document.querySelector(".source-field").textContent !== "")
                      errors.push("marker in field " + tag + ": " + document.querySelector(".source-field").textContent);
                  }
                  for (const dx of [-8, 30]) {
                    focusManuscriptAt("body", draft.indexOf("行啊") + 2);
                    tapEmptyItem(dx);
                    check(draft, tag, prefix.length);
                    beforeInput("deleteContentBackward");
                    check(original, null, head.length + 2 * nl.length);
                    beforeInput("deleteContentBackward");
                    check(expected, tag, head.length);
                    beforeInput();
                    check(draft, tag, prefix.length);
                    tapEmptyItem(dx);
                    check(draft, tag, prefix.length);
                    endManuscriptEditing();
                  }
                  tapEmptyItem(5);
                  type("第四项");
                  check(prefix + "第四项" + nl.repeat(2) + tail, tag, prefix.length + 3);
                  endManuscriptEditing();
                  if (document.querySelector("article li:last-child")?.textContent !== "第四项")
                    errors.push("marker saved as text " + tag);
                  const bare = prefix.trimEnd();
                  const trimmed = bare + nl.repeat(2) + tail;
                  start(trimmed, trimmed.indexOf("行啊") + 2);
                  tapEmptyItem(-8);
                  check(trimmed, tag, bare.length);
                  type("内容");
                  check(prefix + "内容" + nl.repeat(2) + tail, tag, prefix.length + 2);
                  start(trimmed, trimmed.indexOf("行啊") + 2);
                  tapEmptyItem(30);
                  beforeInput();
                  check(original, null, head.length + 2 * nl.length);
                  start(trimmed, bare.length);
                  type(" ");
                  check(draft, tag, prefix.length);
                  beforeInput("deleteContentBackward");
                  check(original, null, head.length + 2 * nl.length);
                  showManuscript("Title", blocks, false);
                  focusManuscriptAt("body", head.length + 2 * nl.length);
                  if (beforeInput("deleteContentBackward")) document.execCommand("delete");
                  check(expected, tag, head.length);
                  endManuscriptEditing();
                  const last = document.querySelector("article li:last-child");
                  const prose = document.querySelector("article > p:last-child");
                  if (last?.textContent.trim() !== "Okay" || !prose?.textContent.includes("行啊") ||
                      !prose.textContent.includes("新杭") || !document.querySelector(".image-line [data-photo]") ||
                      document.querySelector("li .image-line"))
                    errors.push("lost list boundary " + tag);
                }
                function layout() {
                  const article = document.querySelector("article");
                  const box = article.getBoundingClientRect();
                  const rows = [box.height];
                  const walker = document.createTreeWalker(article, NodeFilter.SHOW_TEXT);
                  while (walker.nextNode()) {
                    const text = walker.currentNode;
                    if (!(text.data.includes("正文") || text.data === "123") || text.parentElement.closest("[hidden]")) continue;
                    const range = document.createRange();
                    range.selectNodeContents(text);
                    rows.push(range.getBoundingClientRect().top - box.top);
                  }
                  return rows;
                }
                function compareLayout(reference, label) {
                  const actual = layout();
                  if (actual.length !== reference.length || actual.some((v,i) => Math.abs(v-reference[i]) > 1))
                    errors.push(JSON.stringify({label, reference, actual}));
                }
                for (const [source, expected] of cases) {
                  showManuscript("Title", [{key:"body", source:expected, editable:true}], false);
                  const reference = layout();
                  start(source, source.indexOf("yyy"));
                  const top = document.querySelector(".source-field").getBoundingClientRect().top + scrollY;
                  if (beforeInput("deleteContentBackward")) document.execCommand("delete");
                  const state = manuscriptSelection();
                  if (state.source !== expected || state.location !== expected.indexOf("yyy") || state.length)
                    errors.push(JSON.stringify({source, actual:state.source, caret:state.location}));
                  const article = document.querySelector("article");
                  const after = document.querySelector(".source-field").getBoundingClientRect();
                  if (Math.abs(after.left - article.getBoundingClientRect().left) > 1 ||
                      (!source.includes("开头") && Math.abs(after.top + scrollY - top) > 1) ||
                      document.querySelector(".source-field").closest("li")) errors.push("position " + source);
                  compareLayout(reference, "editing " + source);
                  type("前");
                  const updated = expected.replace("yyy","前yyy");
                  check(updated, null, expected.indexOf("yyy")+1);
                  const saved = manuscriptSelection().source;
                  endManuscriptEditing();
                  compareLayout(reference, "committed " + source);
                  showManuscript("Title", [{key:"body", source:saved, editable:true}], false);
                  compareLayout(reference, "reopened " + source);
                  if (!Array.from(document.querySelectorAll("article > p")).some(p => p.textContent.includes("前yyy")) ||
                      (source.includes("zzz") && !document.querySelector("article > p ~ ol > li")))
                    errors.push("paragraph after commit " + source);
                }
                for (const suffix of ["", "\n\n正文", "\n\n\n正文"]) {
                  start("1. xxx" + suffix, 6);
                  beforeInput();
                  type("yyy");
                  const run = document.querySelector(".source-field").firstChild;
                  getSelection().collapse(run, 0);
                  document.activeElement.dispatchEvent(new KeyboardEvent("keydown", {key:"Backspace",cancelable:true}));
                  check("1. xxx\n\nyyy" + suffix.slice(1), null, 8);
                }
                start("1. ab");
                if (beforeInput("deleteContentBackward")) document.execCommand("delete");
                check("1. a", "ol");
                start("1. abc", 4);
                beforeInput();
                check("1. a\n2. bc", "ol", 8);
                start("1. x\n1. y");
                document.activeElement.dispatchEvent(new KeyboardEvent("keydown", {key:"Enter",cancelable:true}));
                check("1. x\n1. y\n3. ", "ol");
                start("1. ");
                const original = document.activeElement;
                type("one"); beforeInput(); type("two"); beforeInput(); type("three");
                if (document.activeElement !== original) errors.push("keyboard focus changed");
                check("1. one\n2. two\n3. three", "ol");
                endManuscriptEditing();
                const saved = Array.from(document.querySelectorAll("article ol > li"), n => n.textContent);
                if (saved.join(",") !== "one,two,three") errors.push(JSON.stringify(saved));
                start("- ");
                beforeInput();
                type("text");
                check("text", null);
                start("- **重点**", 6);
                beforeInput();
                check("- **重点**\n- ", "ul");
                start("- a\n  - b");
                beforeInput();
                check("- a\n  - b\n  - ", "ul");
                start("正文\n- ");
                type("内容");
                beforeInput();
                check("正文\n\n- 内容\n- ", "ul");
                for (const text of ["普通正文", "价钱 1. 元", "- [ ] 待办", "~~~\n- code\n~~~"]) {
                  start(text, text.includes("code") ? text.indexOf("code")+4 : text.length);
                  if (!beforeInput()) errors.push(text);
                }
                return errors;
                """#, arguments: ["left": left, "right": right, "cases": listToProse], in: nil, contentWorld: .page)
            XCTAssertEqual(result as? [String], [], pose)
        }
    }

    @MainActor func testPropertyAndInteractiveLayoutAcrossDuoViewports() async throws {
        let web = try await loadOfflineReader()
        defer { web.removeFromSuperview() }
        var sections = try ["wave", "temperature", "steps"].map { name in
            let url = try XCTUnwrap(Bundle(for: Self.self).url(forResource: name, withExtension: "dil"))
            return ["key": name, "interactiveSource": try String(contentsOf: url, encoding: .utf8)]
        }
        sections.insert(["key": "future", "interactiveSource": "<FutureWidget/>"], at: 1)
        let fields = [
            ManuscriptProperty(id: "owner", key: "负责人", values: ["Alex"]),
            ManuscriptProperty(id: "tags", key: "标签", type: .multi, options: ["旅行", "口语"], values: ["旅行", "口语"])
        ]
        for (pose, width, height, left, right) in duoViewports + splits {
            web.frame.size = CGSize(width: width, height: height)
            web.layoutIfNeeded()
            let failures = try await web.callAsyncJavaScript(#"""
                for (let i=0; i<15 && document.documentElement.clientWidth !== width; i++) await new Promise(requestAnimationFrame);
                const page = document.querySelector("#page");
                page.style.setProperty("--left", left + "px");
                page.style.setProperty("--right", right + "px");
                showManuscript("学习笔记", sections, false, fields);
                await document.fonts.ready;
                await new Promise(requestAnimationFrame);
                const failures = [];
                const check = (ok, name) => { if (!ok) failures.push(name); };
                const q = s => page.querySelector(s);
                const box = el => el.getBoundingClientRect();
                const scale = parseFloat(getComputedStyle(document.documentElement).fontSize) / 17;
                for (const [selector, size] of [[".field-name",13],[".field-value",14],[".property-chip",13]]) {
                    check(Math.abs(parseFloat(getComputedStyle(q(selector)).fontSize) - size*scale) < 0.1, selector);
                }
                const compactRows = [...page.querySelectorAll(".field-row")];
                for (const row of compactRows) {
                    const label = box(row.querySelector(".field-name")), input = box(row.querySelector(".field-input"));
                    check(Math.abs(input.left - label.right - 8*scale) < 1, "compact key/value gap");
                }
                check(Math.abs(box(compactRows[1]).left - box(compactRows[0]).right - 18) < 1, "property group gap");
                const toggle = q(".property-disclosure");
                const track = q(".property-track");
                const toggleLayout = async () => {
                    toggle.click();
                    await new Promise(requestAnimationFrame);
                    await Promise.all(track.getAnimations().map(a => a.finished));
                };
                await toggleLayout();
                check(toggle.getAttribute("aria-expanded") === "true", "expanded");
                check(track.scrollWidth <= track.clientWidth+1, "property overflow " + track.scrollWidth + "/" + track.clientWidth);
                for (const row of page.querySelectorAll(".field-row")) {
                    const key = row.querySelector("button.field-name"), value = row.querySelector("button.field-input");
                    check(key && value && !key.disabled && !value.disabled, "key / value targets");
                    check(getComputedStyle(value).backgroundColor === "rgba(0, 0, 0, 0)", "value background");
                }
                const label = box(q(".field-name")), value = box(q(".field-value"));
                if (box(q(".note-fields")).width < 306*scale) check(value.top >= label.bottom, "stacked fields");
                else if (track.clientWidth >= 484*scale) check(Math.abs(value.x-label.x-128*scale)<1, "wide value column");
                await toggleLayout();
                check(toggle.getAttribute("aria-expanded") === "false", "collapsed");
                const fallback = page.querySelector(".manuscript-interactive [role=status]");
                check(fallback && /不兼容|incompatible/.test(fallback.textContent) && box(fallback).right <= innerWidth + 1, "isolated incompatible block");
                const [wave, temperature, lesson] = page.querySelectorAll(".dil");
                const [a,b] = [...wave.querySelectorAll(".slider")].map(box);
                check(b.top >= a.bottom && a.width > 100, "slider layout");
                check(temperature.textContent.includes("66.5%"), "probabilities");
                check(lesson.querySelectorAll("button").length===2, "lesson");
                for (const block of [wave, temperature, lesson]) {
                    check(block.scrollWidth <= block.clientWidth+1, "block overflow");
                    for (const control of block.querySelectorAll("button, input[type=range], summary")) {
                        if (control.offsetHeight) check(box(control).height >= 44, control.outerHTML.slice(0, 60));
                    }
                }
                const pageWidth = document.documentElement.scrollWidth;
                check(pageWidth <= innerWidth+1, "page overflow " + pageWidth + "/" + innerWidth);
                return failures;
                """#, arguments: ["width": width, "left": left, "right": right,
                                   "sections": sections, "fields": fields.map(\.json)], in: nil, contentWorld: .page)
            XCTAssertEqual(failures as? [String], [], pose)
        }
    }

    @MainActor func testProseEditingMatchesReopen() async throws {
        let web = try await loadOfflineReader()
        defer { web.removeFromSuperview() }
        for (pose, width, height, left, right) in duoViewports + splits {
            web.frame.size = CGSize(width: width, height: height)
            web.layoutIfNeeded()
            let result = try await web.callAsyncJavaScript(#"""
                const page = document.querySelector("#page"), issues = [];
                page.style.setProperty("--left", left + "px");
                page.style.setProperty("--right", right + "px");
                const show = source => showManuscript("题", [{key:"body", source, editable:true}], false);
                const caret = () => Math.round(manuscriptInputBounds()[1] + scrollY);
                function measure() {
                  const article = document.querySelector("article"), box = article.getBoundingClientRect();
                  const walker = document.createTreeWalker(article, NodeFilter.SHOW_TEXT);
                  const rows = new Set();
                  while (walker.nextNode()) {
                    const node = walker.currentNode;
                    if (!node.data.trim() || node.parentElement.closest("[hidden]")) continue;
                    const r = document.createRange();
                    r.selectNodeContents(node);
                    // PingFang and Spectral have different glyph-box heights on
                    // the same line. Compare the centers of the line fragments.
                    for (const b of r.getClientRects()) rows.add(Math.round(b.top + b.height/2 - box.top));
                  }
                  return [Math.round(box.height), ...rows];
                }
                function key(inputType) {
                  const event = new InputEvent("beforeinput", {inputType, bubbles:true, cancelable:true});
                  if (document.activeElement.dispatchEvent(event))
                    document.execCommand(inputType === "deleteContentBackward" ? "delete" : inputType);
                }
                show("甲\n乙");
                await document.fonts.ready;
                const samples = [
                  "|", "|甲", "|甲b", "|甲🌱乙", "甲|", "甲|乙", "甲|\n乙", "甲\n|乙", "甲\n乙|丙\n丁",
                  "甲\n|", "甲\n|\n乙", "甲|\n\n乙", "甲\n\n|乙", "甲\n\n|", "甲|\r\n乙",
                  "甲|a\n丙", "**甲**|乙", "甲|**乙**", "甲|乙**丙**", "甲\n|**乙**",
                  "中英文 ABC ".repeat(10)+"甲|\n乙", "- [ ] Task\n\nUpper|\nLower"
                ];
                for (const pattern of samples) {
                  for (const input of ["insertLineBreak", "insertParagraph"]) {
                    for (const [count, back, typed] of [[0,0,"续写"], [1,0,""], [1,0,"续"], [2,0,""],
                                                       [2,0,"续写"], [1,1,""], [2,1,"续写"]]) {
                      const pos = pattern.indexOf("|"), source = pattern.replace("|","");
                      show(source);
                      focusManuscriptAt("body", pos);
                      for (let i = 0; i < count; i++) key(input);
                      if (back) key("deleteContentBackward");
                      for (const ch of typed) document.execCommand("insertText",false,ch);
                      const sel = manuscriptSelection(), want = pattern.replace("|","\n".repeat(count-back)+typed);
                      const location = pos + count - back + typed.length;
                      const live = measure(), cy = caret();
                      document.querySelector("#title").click();
                      const moved = measure();
                      endManuscriptEditing();
                      const committed = measure();
                      show(want);
                      const saved = measure();
                      focusManuscriptAt("body", location);
                      const y = caret();
                      const same = a => a.length === saved.length && a.every((n,i) => Math.abs(n-saved[i]) <= 1);
                      if (sel?.source !== want || sel?.location !== location || Math.abs(cy-y) > 1 ||
                          ![live, moved, committed, measure()].every(same)) {
                        issues.push(JSON.stringify({pattern,input,count,back,typed,live,moved,committed,saved,cy,y,sel}));
                        if (issues.length >= 6) return issues;
                      }
                    }
                  }
                }
                return issues;
                """#, arguments: ["left": left, "right": right], in: nil, contentWorld: .page)
            XCTAssertEqual(result as? [String], [], pose)
        }
    }

    @MainActor func testProseReturnAcrossDuoViewports() async throws {
        let web = try await loadOfflineReader()
        defer { web.removeFromSuperview() }
        for (pose, width, height, left, right) in duoViewports + splits {
            web.frame.size = CGSize(width: width, height: height)
            web.layoutIfNeeded()
            let result = try await web.callAsyncJavaScript(#"""
                const page = document.querySelector("#page");
                page.style.setProperty("--left", left + "px");
                page.style.setProperty("--right", right + "px");
                const scale = parseFloat(getComputedStyle(document.documentElement).fontSize) / 17;
                const errors = [];
                for (const locked of [true, false]) {
                  for (const [source, target] of [["甲\n乙",44],["**甲**\n乙",44],["甲\r\n乙",44],
                      ["甲\n\n乙",88],["甲\n\n\n乙",132],["甲  \n乙",28],["- 甲\n- 乙",44]]) {
                    showManuscript("标题", [{key:"text",source,editable:true}], locked);
                    await document.fonts.ready;
                    const [a,b] = document.querySelectorAll("article span[data-start]");
                    const pitch = (b.getBoundingClientRect().top - a.getBoundingClientRect().top) / scale;
                    if (Math.abs(pitch-target)>1) errors.push({source,locked,pitch});
                  }
                }
                return JSON.stringify(errors);
                """#, arguments: ["left":left, "right":right], in:nil, contentWorld:.page)
            XCTAssertEqual(result as? String, "[]", pose)
        }
    }

    @MainActor func testNestedListSpacingAcrossDuoViewports() async throws {
        let web = try await loadOfflineReader()
        defer { web.removeFromSuperview() }
        for (pose, width, height, left, right) in duoViewports + splits {
            web.frame.size = CGSize(width: width, height: height)
            web.layoutIfNeeded()
            let result = try await web.callAsyncJavaScript(#"""
                const page = document.querySelector("#page");
                page.style.setProperty("--left", left + "px");
                page.style.setProperty("--right", right + "px");
                const errors = [];
                const show = source => showManuscript("Title", [{key:"body",source,editable:true}], false);
                show("ABC");
                await document.fonts.ready;
                for (const source of [
                  "1. ABC\n   1. 123\n2. ——-",
                  "- xzzx\n  - &nbsp;\n- bb",
                  "1. ABC\n   1. &nbsp;\n2. ——-",
                  "- xzzx\n  - 123\n- bb",
                  "- ABC\n  1. 123\n  2. 456\n- bb",
                  "1. ABC\n   - 123\n     - 456\n2. bb",
                  "1. ABC\n\n   1. 123\n2. bb"
                ]) {
                  show(source);
                  function check(stage) {
                    const rows = [...document.querySelectorAll("article li")];
                    const pitch = parseFloat(getComputedStyle(page).lineHeight) * 44 / 28;
                    const y = rows.map(row => row.getBoundingClientRect().top);
                    if (rows.length !== source.split("\n").filter(Boolean).length ||
                        !rows[1]?.parentElement.closest("li") ||
                        y.some((t,i) => Math.abs(t - y[0] - i*pitch) > 1))
                      errors.push({source,stage,y,pitch});
                  }
                  check("read");
                  const blank = source.includes("&nbsp;");
                  focusManuscriptAt("body", source.indexOf(blank ? "&nbsp;" : "123"));
                  check("edit");
                  if (blank) {
                    document.execCommand("insertText", false, "字");
                    check("typed");
                    const saved = manuscriptSelection()?.source;
                    if (saved !== source.replace("&nbsp;", "字")) errors.push({source,saved});
                  }
                  endManuscriptEditing();
                  check("blur");
                }
                return JSON.stringify(errors);
                """#, arguments: ["left":left,"right":right], in: nil, contentWorld: .page)
            XCTAssertEqual(result as? String, "[]", pose)
        }
    }

    @MainActor func testShortSentencesAndListSpacing() async throws {
        let web = try await loadOfflineReader()
        defer { web.removeFromSuperview() }
        // Include the final sentence below the list in the reference snapshot.
        web.frame.size.height = 940
        web.layoutIfNeeded()
        let url = try XCTUnwrap(Bundle(for: Self.self).url(forResource: "reading", withExtension: "md"))
        let source = try String(contentsOf: url, encoding: .utf8).trimmingCharacters(in: .newlines)
        let result = try await web.callAsyncJavaScript(#"""
            showManuscript("Daily conversation", [{key:"body", source, editable:true}], false);
            await document.fonts.ready;
            // Wait for the rendered sample to reach the compositor before taking its snapshot.
            await new Promise(requestAnimationFrame);
            await new Promise(requestAnimationFrame);
            const scale = parseFloat(getComputedStyle(document.documentElement).fontSize) / 17;
            const paragraphs = document.querySelectorAll("article > p");
            const list = document.querySelector("article > ul");
            const gap = (a,b) => b.getBoundingClientRect().top - a.getBoundingClientRect().bottom;
            const gaps = [parseFloat(getComputedStyle(paragraphs[0]).lineHeight)];
            for (let i = 1; i < paragraphs.length - 1; i++)
              gaps.push(gap(paragraphs[i-1], paragraphs[i]));
            gaps.push(gap(paragraphs[7], list), gap(...list.children), gap(list, paragraphs[8]));
            return gaps.map(value => value / scale);
            """#, arguments: ["source": source], in: nil, contentWorld: .page)
        let gaps = try XCTUnwrap(result as? [Double])
        // The source contains an editable blank line between each pair of sentences.
        let expected = [28.0] + Array(repeating: 60.0, count: 7) + [16, 16, 16]
        XCTAssertEqual(gaps.count, expected.count)
        for (gap, target) in zip(gaps, expected) {
            XCTAssertEqual(gap, target, accuracy: 0.5)
        }
        let image = try await web.takeSnapshot(configuration: nil)
        let snapshot = XCTAttachment(image: image)
        snapshot.name = "Duo reading"
        snapshot.lifetime = .keepAlways
        add(snapshot)
    }

    @MainActor func testTapsSplitLineGapsAtMidpoint() async throws {
        let web = try await loadOfflineReader()
        defer { web.removeFromSuperview() }
        for (pose, width, height, left, right) in duoViewports + splits {
            web.frame.size = CGSize(width: width, height: height)
            web.layoutIfNeeded()
            let errors = try await web.callAsyncJavaScript(#"""
                const page = document.querySelector("#page");
                page.style.setProperty("--left", left + "px");
                page.style.setProperty("--right", right + "px");
                const source = "第一行\n第二行\n\n下一段\n## 标题\n内容\n\n# 小节\n末段\n\n1. 列表甲\n2. 列表乙";
                const show = () => showManuscript("Title", [{key:"note", source, editable:true}], false);
                show();
                await document.fonts.ready;
                const tap = (x,y) => {
                  const target = document.elementFromPoint(x,y);
                  target.dispatchEvent(new MouseEvent("click", {bubbles:true, clientX:x, clientY:y}));
                };
                const failures = [];
                for (const [a,b] of [["Title","第一行"],["第一行","第二行"],["第二行",""],["","下一段"],
                                    ["下一段","标题"],["标题","内容"],["内容","小节"],["末段","列表甲"],["列表甲","列表乙"]]) {
                  for (const side of [-1,1]) {
                    show();
                    const node = text => !text ? page.querySelector("[data-blank-line]") :
                      [...page.querySelectorAll("#title, span[data-start]")].find(n => n.textContent === text);
                    const box = text => {
                      const row = node(text);
                      return (row.closest("li,h1,h2,[data-blank-line]") ?? row).getBoundingClientRect();
                    };
                    // Keep both rows on screen in landscape when checking the gap.
                    window.scrollTo(0, Math.max(0, box(b).bottom + scrollY - innerHeight + 24));
                    const upper = box(a), lower = box(b);
                    const x = left + 140, y = (upper.bottom + lower.top) / 2 + side * 2;
                    tap(x,y);
                    const want = side < 0 ? a : b;
                    const selection = manuscriptSelection();
                    const expected = want ? source.indexOf(want) + want.length : source.indexOf("\n\n")+1;
                    const title = page.querySelector("#title + .source-field");
                    if (want === "Title" ? title?.textContent !== "Title" ||
                        !document.activeElement.contains(title) || !title.contains(getSelection().focusNode) :
                        selection?.location !== expected || selection?.source !== source)
                      failures.push([a,b,side,selection?.location ?? "-",expected].join("/"));
                    endManuscriptEditing();
                  }
                }
                // Move within the active row and then to the next row after an edit.
                show();
                window.scrollTo(0, 0);
                focusManuscriptAt("note", source.indexOf("下一段"));
                document.execCommand("insertText", false, "新");
                const mid = () => (page.querySelector("h2").getBoundingClientRect().top +
                  page.querySelector("h2").previousElementSibling.getBoundingClientRect().bottom) / 2;
                tap(left + 140, mid()-2);
                if (manuscriptSelection()?.location !== source.indexOf("下一段")+4) failures.push("active");
                tap(left + 1, mid()+2);
                if (manuscriptSelection()?.location !== source.indexOf("标题")+1) failures.push("switch");
                endManuscriptEditing();
                // A long text run has several visual rows but just one source range.
                for (const side of [-1,1]) {
                  showManuscript("Title", [{key:"note",source:"自动折行".repeat(50),editable:true}], false);
                  const [a,b] = page.querySelector("p span").getClientRects();
                  tap(left + 30, (a.bottom + b.top)/2 + side * 2);
                  const line = manuscriptInputBounds();
                  const want = side < 0 ? a : b;
                  if (!line || Math.abs(line[0]+line[1]-want.top-want.bottom)>4) failures.push("wrap " + side);
                  endManuscriptEditing();
                }
                return failures;
                """#, arguments: ["left":left, "right":right], in:nil, contentWorld:.page)
            XCTAssertEqual(errors as? [String], [], pose)
        }
    }

    @MainActor func testListImageDrag() async throws {
        let messages = ImageRowMessages()
        let web = try await loadOfflineReader(messages: messages, loadImage: { _, _ in
            let svg = #"<svg xmlns="http://www.w3.org/2000/svg" width="120" height="60"><rect width="100%" height="100%" fill="green"/></svg>"#
            return CanvasImage(data: Data(svg.utf8), mime: "image/svg+xml")
        })
        defer { web.removeFromSuperview() }
        for (pose, width, height, left, right) in duoViewports + splits {
            web.frame.size = CGSize(width: width, height: height)
            web.layoutIfNeeded()
            messages.moves = []
            let result = try await web.callAsyncJavaScript(#"""
                for (let i=0; i<15 && document.documentElement.clientWidth !== width; i++) await new Promise(requestAnimationFrame);
                const page = document.querySelector("#page");
                page.style.setProperty("--left", left + "px");
                page.style.setProperty("--right", right + "px");
                const body = {key:"", blockID:"body", source:"1. Alpha\n2. Beta\n\n- Gamma\n  - Delta", editable:true};
                const image = {id:"sample", name:"sample.svg", sha256:"test", allowsLayout:true};
                async function render(item) {
                  const imageListItem = item && {block:"body",item};
                  showManuscript("Title",[body,{key:"photo",source:"",editable:false,image:{...image,imageListItem}}],false);
                  const img = document.querySelector(".image-line img");
                  await img.decode();
                  // decode() may resolve before React removes the loading layer.
                  for (let i=0; i<20 && page.querySelector(".photo-loading"); i++) await new Promise(requestAnimationFrame);
                  if (getComputedStyle(img).visibility !== "visible") return false;
                  // Let WebKit update hit testing after switching columns or list slots.
                  img.scrollIntoView({block:"center", behavior:"instant"});
                  await new Promise(requestAnimationFrame);
                  const r = img.closest(".photo-frame").getBoundingClientRect();
                  return imageDrag.start(r.left+r.width/2, r.top+r.height/2);
                }
                function preview(li, bottom) {
                  const box = li.getBoundingClientRect();
                  const edge = li.closest("article").getBoundingClientRect().left;
                  imageDrag.update(box.left+34, bottom-3, false);
                  const guide = document.querySelector(".image-drop-line");
                  const line = guide.getBoundingClientRect();
                  const lead = getComputedStyle(guide, "::before");
                  const tint = getComputedStyle(li, "::before");
                  return page.querySelectorAll("li.image-drop-item").length === 1 && li.matches(".image-drop-item") &&
                    Math.abs(parseFloat(tint.height)-(bottom-box.top)) < 1 &&
                    Math.abs(line.left-box.left) < 1 && Math.abs(line.right-box.right) < 1 &&
                    line.height === 2 && Math.abs(line.top+1-bottom) < 1 &&
                    lead.opacity === "0.4" && lead.backgroundColor === getComputedStyle(guide).backgroundColor &&
                    Math.abs(line.left+parseFloat(lead.left)-edge) < 1 &&
                    Math.abs(parseFloat(lead.left)+parseFloat(lead.width)+2) < 0.1;
                }
                if (!await render(null)) return "start";
                const item = page.querySelector("ol li");
                const first = item.getBoundingClientRect();
                if (!preview(item, first.bottom)) return "ordered preview";
                const line = document.querySelector(".image-drop-line");
                for (const [theme, ink] of [["light","rgb(34, 34, 34)"], ["dark","rgb(250, 250, 250)"]]) {
                  document.documentElement.style.colorScheme = theme;
                  if (getComputedStyle(line).backgroundColor !== ink) return theme + " guide";
                }
                document.documentElement.style.removeProperty("color-scheme");
                imageDrag.update(first.left-5, first.bottom-3, false);
                if (page.querySelector(".image-drop-item") || getComputedStyle(line,"::before").content !== "none" ||
                    line.getBoundingClientRect().height !== 3 || getComputedStyle(line).backgroundColor !== "rgb(99, 129, 239)") return "standalone";
                if (!preview(item, first.bottom)) return "reenter";
                imageDrag.update(first.left+34, first.bottom-3, true);
                if (line.isConnected || page.querySelector(".image-drop-item")) return "drop cleanup";
                if (!await render(1) || !page.querySelector("ol li:first-child .image-line") ||
                    page.querySelectorAll("ol > li").length !== 2 || page.querySelectorAll(".image-line").length !== 1) return "nested";
                if (Math.abs(page.querySelector(".image-line").getBoundingClientRect().left-first.left)>1) return "image alignment";
                const parent = page.querySelector("ul li"), child = parent.querySelector("ul li");
                const boundary = child.parentElement.getBoundingClientRect().top;
                if (!preview(child, child.getBoundingClientRect().bottom)) return "nested preview";
                if (!preview(parent, boundary)) return "parent preview";
                imageDrag.update(parent.getBoundingClientRect().left+34, boundary-3, true);
                if (!await render(3)) return "start from parent";
                const nested = page.querySelector("ul ul li").getBoundingClientRect();
                imageDrag.update(nested.left+34, nested.bottom-3, true);
                if (!await render(4) || !page.querySelector("ul ul li .image-line") ||
                    Math.abs(page.querySelector(".image-line").getBoundingClientRect().left-nested.left)>1) return "child alignment";
                if (!await render(99)) return "start from fallback";
                const last = page.querySelector("ul ul li");
                if (!preview(last, last.getBoundingClientRect().bottom)) return "cancel preview";
                imageDrag.clear();
                if (document.querySelector(".image-drop-line,.image-drop-item")) return "cancel cleanup";
                return page.querySelector("#page > .image-line") ? "ok" : "missing fallback";
                """#, arguments: ["width": width, "left": left, "right": right], in: nil, contentWorld: .page)
            XCTAssertEqual(result as? String, "ok", pose)
            XCTAssertEqual(messages.moves, ["photo:body:1", "photo:body:3", "photo:body:4"], pose)
        }
    }

    @MainActor func testCroppedPreviewAcrossDuoViewports() async throws {
        let scene = try await activeScene()
        let window = try XCTUnwrap(scene.keyWindow ?? scene.windows.first)
        let image = try XCTUnwrap(ManuscriptImage(id: "sample", asset: [
            "mime": "image/svg+xml", "sha256": String(repeating: "a", count: 64)
        ], caption: nil, imageCrop: ["left": 0.25, "right": 0.25, "top": 0.125, "bottom": 0.25]))
        let item = ImagePresentation(id: "photo", image: image, size: CGSize(width: 1200, height: 600))
        XCTAssertEqual(item.visibleSize, CGSize(width: 600, height: 375))
        XCTAssertEqual(item.rotatedSize(turns: 1), CGSize(width: 375, height: 600))
        let viewer = ManuscriptImageViewer(item: item, load: { _, _ in
            let svg = #"<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="600"><rect width="100%" height="100%" fill="teal"/></svg>"#
            return CanvasImage(data: Data(svg.utf8), mime: "image/svg+xml")
        })
        let host = UIHostingController(rootView: viewer)
        window.addSubview(host.view)
        defer { host.view.removeFromSuperview() }
        func findWeb(_ view: UIView) -> WKWebView? {
            if let web = view as? WKWebView { return web }
            return view.subviews.lazy.compactMap(findWeb).first
        }
        for (pose, width, height, _, _) in duoViewports + splits {
            host.view.frame = CGRect(x: 0, y: 0, width: width, height: height)
            host.view.layoutIfNeeded()
            var ready = false
            for _ in 0..<60 {
                try await Task.sleep(for: .milliseconds(50))
                guard let web = findWeb(host.view), web.bounds.height > 0, !web.isLoading,
                      let rendered = try? await web.evaluateJavaScript("""
                        (() => {
                          const img = document.images[0];
                          if (!img?.naturalWidth) return false;
                          const r = img.getBoundingClientRect();
                          const near = (a,b) => Math.abs(a-b) < 2;
                          return near(r.width, innerWidth*2) && near(r.height, innerHeight*1.6) &&
                            near(r.left, -innerWidth*.5) && near(r.top, -innerHeight*.2) &&
                            getComputedStyle(document.body).overflow === 'clip';
                        })()
                        """) as? Bool, rendered else { continue }
                XCTAssertEqual(web.bounds.width / web.bounds.height, 1.6, accuracy: 0.01, pose)
                ready = true
                break
            }
            XCTAssertTrue(ready, pose)
            let viewport = CGSize(width: width, height: height)
            let moved = ImageViewport(scale: 2, offset: CGSize(width: 5000, height: -5000))
                .adjusted(to: 2, at: .zero, size: item.visibleSize, viewport: viewport)
            XCTAssertEqual(moved.offset.width, max(0, 600 - viewport.width / 2), pose)
            XCTAssertEqual(moved.offset.height, -max(0, 375 - viewport.height / 2), pose)
        }
    }

    @MainActor func testImageCropAcrossDuoViewports() async throws {
        let messages = ImageRowMessages()
        let size = CGSize(width: 1200, height: 600)
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        let png = UIGraphicsImageRenderer(size: size, format: format).pngData { context in
            context.fill(CGRect(origin: .zero, size: size))
        }
        let web = try await loadOfflineReader(messages: messages, loadImage: { _, _ in
            CanvasImage(data: png, mime: "image/png")
        })
        defer { web.removeFromSuperview() }
        for (pose, width, height, left, right) in duoViewports + splits {
            messages.crops = []
            web.frame.size = CGSize(width: width, height: height)
            web.layoutIfNeeded()
            let result = try await web.callAsyncJavaScript(#"""
                const tick = () => new Promise(requestAnimationFrame);
                for (let i=0; i<15 && document.documentElement.clientWidth !== width; i++) await tick();
                document.body.className = "embedded";
                const page = document.querySelector("#page");
                page.style.setProperty("--left", left + "px");
                page.style.setProperty("--right", right + "px");
                showManuscript("Title", [{key:"sample", source:"", editable:false, image:{
                  id:"pic", name:"pic.png", sha256:"test", allowsCaption:true, allowsLayout:true,
                  imageCrop:{left:.125,right:.125,top:.25,bottom:.25}
                }}], false);
                const img = document.images[0], src = img.src;
                await img.decode();
                for (let i=0; i<20 && !img.parentElement.hasAttribute("data-cropped"); i++) await tick();
                const rect = el => el.getBoundingClientRect();
                const frame = img.parentElement;
                const full = rect(img).width;
                const near = (a,b) => Math.abs(a-b)<1;
                if (!full || !near(rect(frame).width, full*.75) || !near(rect(frame).height,full*.25) ||
                    !near(rect(frame).left-rect(img).left,full*.125) ||
                    !near(rect(frame).top-rect(img).top,full*.125)) return "desktop crop";
                const tool = name => page.querySelector('.photo-tools [data-action="'+name+'"]');
                if (!tool("crop")) img.click();
                await tick();
                if (!tool("restore") || !tool("crop")) return "tools";
                const count = page.querySelectorAll(".photo-tools button").length;
                tool("crop").click();
                await tick();
                window.positionImageTools(0, height);
                const tools = rect(page.querySelector(".photo-tools"));
                const handles = frame.querySelectorAll('[data-crop-handle]:not([data-crop-handle="move"])');
                if (handles.length !== 8 || [...handles].some(handle =>
                    rect(handle).top < tools.bottom && rect(handle).bottom > tools.top)) return "covered handle";
                const box = frame.querySelector(".image-crop-box");
                if (!box || !near(rect(box).width,full*.75) || !near(rect(frame).width,full) ||
                    tools.left < left-1 || tools.right > width-right+1 || frame.querySelector(".photo-resize") ||
                    page.querySelectorAll(".photo-tools button").length !== count ||
                    tool("crop").getAttribute("aria-pressed") !== "true") return "editor";
                const grip = () => frame.querySelector('[data-crop-handle="w"]');
                grip().setPointerCapture = () => {};
                const drag = (type,x) => grip().dispatchEvent(new PointerEvent(type,{
                  pointerId:1, isPrimary:true, pointerType:"touch", bubbles:true, cancelable:true, clientX:x, clientY:100
                }));
                drag("pointerdown",100);
                drag("pointermove",80);
                drag("pointerup",80);
                await tick();
                const key = key => grip().dispatchEvent(new KeyboardEvent("keydown",{key,bubbles:true,cancelable:true}));
                key("Enter");
                await tick();
                if (!near(rect(frame).width,full*.75+20) || frame.querySelector(".image-crop-box")) return "enter";
                tool("crop").click();
                await tick();
                key("ArrowRight");
                await tick();
                page.tabIndex = -1;
                page.focus();
                await tick();
                if (!near(rect(frame).width,full*.75+19) || tool("crop")) return "blur";
                img.click();
                await tick();
                tool("restore").click();
                await tick();
                return !tool("restore") && img.src===src && near(rect(frame).width,full) &&
                  near(rect(frame).height,full/2) ? "ok" : "restore";
                """#, arguments: ["width": width, "height": height, "left": left, "right": right], in: nil, contentWorld: .page)
            XCTAssertEqual(result as? String, "ok", pose)
            XCTAssertEqual(messages.crops.count, 3, pose)
            XCTAssertLessThan(try XCTUnwrap(ManuscriptImage.Crop(messages.crops.first?["crop"] as? CloudJSON)).left, 0.125, pose)
            XCTAssertTrue(messages.crops.last?["crop"] is NSNull, pose)
        }
    }

    @MainActor func testImageSelectionAndToolsUseVisibleColumn() async throws {
        let messages = ImageRowMessages()
        let web = try await loadOfflineReader(messages: messages, loadImage: { _, _ in
            let svg = #"<svg xmlns="http://www.w3.org/2000/svg" width="1400" height="1400"><rect width="100%" height="100%" fill="white"/></svg>"#
            return CanvasImage(data: Data(svg.utf8), mime: "image/svg+xml")
        })
        defer { web.removeFromSuperview() }
        for (pose, width, height, left, right) in duoViewports + splits {
            messages.widths = []
            web.frame.size = CGSize(width: width, height: height)
            web.layoutIfNeeded()
            let result = try await web.callAsyncJavaScript(#"""
                for (let i=0; i<15 && document.documentElement.clientWidth !== width; i++) await new Promise(requestAnimationFrame);
                document.body.className = "embedded";
                const page = document.querySelector("#page");
                page.style.setProperty("--left", left + "px");
                page.style.setProperty("--right", right + "px");
                const photo = {key:"sample", source:"", editable:false, image:{
                  id:"sample", name:"sample.svg", sha256:"test", allowsCaption:true, allowsLayout:true, caption:"Caption"
                }};
                showManuscript("Title", [
                  {key:"intro",source:"before\n".repeat(10),editable:true}, photo,
                  {key:"after",source:"after\n".repeat(10),editable:true}
                ], false);
                const img = document.images[0];
                await img.decode();
                for (let i=0; i<20 && page.querySelector(".photo-loading"); i++) await new Promise(requestAnimationFrame);
                if (getComputedStyle(img).visibility !== "visible") return [];
                const rect = el => el.getBoundingClientRect();
                const before = rect(img);
                img.dispatchEvent(new MouseEvent("click", {detail:1, bubbles:true, clientY:before.top+190, screenY:390}));
                await new Promise(requestAnimationFrame);
                const tools = page.querySelector(".photo-tools");
                const frame = img.parentElement, outline = getComputedStyle(frame, "::after");
                const checks = [rect(page).width === width];
                const place = (start, end) => {
                  window.positionImageTools(start, end);
                  const box = rect(tools);
                  checks.push(getComputedStyle(tools).visibility === "visible" && box.top >= start - 1 && box.bottom <= end + 1 &&
                              box.left >= left - 1 && box.right <= width - right + 1);
                  return box;
                };
                const above = place(before.top - 130, before.top - 130 + height - 150);
                checks.push(Math.abs(before.top - above.bottom - 8) < 1);
                checks.push(["top","left","width","height"].every(k => rect(frame)[k] === before[k] && rect(img)[k] === before[k]));
                checks.push(["Top","Right","Bottom","Left"].every(k => outline["border" + k + "Width"] === "2px"));
                const caption = rect(page.querySelector("figcaption"));
                checks.push(place(before.top, caption.bottom + 100).top > caption.bottom);
                const inside = place(before.top + 50, before.top + 250);
                checks.push(Math.abs(inside.top - before.top - 58) < 1);
                const handles = [...frame.querySelectorAll(".photo-resize")];
                checks.push(handles.length === 2 && handles.every(handle => rect(handle).height >= 44 &&
                  Math.abs(rect(handle).top+22 - (before.top+150)) < 1));
                for (const handle of handles) {
                  const key = handle.dataset.side === "left" ? "ArrowRight" : "ArrowLeft";
                  handle.dispatchEvent(new KeyboardEvent("keydown", {key,bubbles:true,cancelable:true}));
                }
                window.positionImageTools(before.bottom + 1, before.bottom + 300);
                checks.push(getComputedStyle(tools).visibility === "hidden");
                page.dispatchEvent(new PointerEvent("pointerdown", {bubbles:true}));
                page.dispatchEvent(new PointerEvent("pointercancel", {bubbles:true}));
                window.positionImageTools(before.top+50, before.top+250);
                await new Promise(requestAnimationFrame);
                checks.push(img.getAttribute("aria-pressed")==="true" && tools.isConnected &&
                  getComputedStyle(tools).visibility==="visible" && getComputedStyle(frame,"::after").borderTopWidth==="2px");
                page.dispatchEvent(new MouseEvent("click", {bubbles:true, clientX:left+1, clientY:before.top+10}));
                await new Promise(requestAnimationFrame);
                checks.push(!page.querySelector(".photo-tools") && !window.positionImageTools);
                return checks;
                """#, arguments: ["left": left, "right": right, "width": width, "height": height], in: nil, contentWorld: .page)
            XCTAssertEqual(result as? [Bool], Array(repeating: true, count: 13), pose)
            XCTAssertEqual(messages.widths, [99,99], pose)
        }
    }

    @MainActor func testResizeKeepsPreviewUntilSavedWidthsArrive() async throws {
        let messages = ImageRowMessages()
        let web = try await loadOfflineReader(messages: messages, loadImage: { _, _ in
            let svg = #"<svg xmlns="http://www.w3.org/2000/svg" width="1400" height="480"/>"#
            return CanvasImage(data: Data(svg.utf8), mime: "image/svg+xml")
        })
        defer { web.removeFromSuperview() }
        for (pose, width, height, left, right) in duoViewports + splits {
            web.frame.size = CGSize(width: width, height: height)
            web.layoutIfNeeded()
            messages.widths = []
            let result = try await web.callAsyncJavaScript(#"""
                const page = document.querySelector("#page");
                page.style.setProperty("--left", left + "px");
                page.style.setProperty("--right", right + "px");
                document.body.className = "embedded";
                const frame = () => new Promise(requestAnimationFrame);
                const failures = [];
                const show = widths => showManuscript("Title", widths.map((imageWidth, i) => ({
                  key:"photo"+i, source:"", editable:false, imageCount:i ? 0 : widths.length,
                  image:{id:"asset"+i, name:"photo.svg", sha256:"sample", allowsLayout:true, imageWidth}
                })), false);
                for (const initial of [[null], [50,50]]) {
                  show(initial);
                  const photos = [...document.images];
                  await Promise.all(photos.map(img => img.decode()));
                  for (let i=0; i<20 && page.querySelector(".photo-loading"); i++) await frame();
                  const img = photos[0];
                  img.click();
                  await frame();
                  window.positionImageTools(0, innerHeight);
                  const tools = page.querySelector(".photo-tools");
                  const handle = page.querySelector('.photo-resize[data-side="right"]');
                  // Synthetic pointers don't have an OS capture session.
                  handle.setPointerCapture = () => {};
                  const pointer = (type, x) => handle.dispatchEvent(new PointerEvent(type, {
                    pointerId:1, isPrimary:true, bubbles:true, cancelable:true, clientX:x
                  }));
                  const widths = () => photos.map(p => p.getBoundingClientRect().width);
                  const start = widths();
                  const check = (label, expected) => {
                    if (widths().some((w,i) => Math.abs(w-expected[i]) > 0.5))
                      failures.push(label+" "+widths()+" expected "+expected);
                    if (!img.isConnected || !handle.isConnected || getComputedStyle(tools).visibility !== "visible" ||
                        img.getAttribute("aria-pressed") !== "true") failures.push(label+" selection");
                  };
                  for (const end of ["pointercancel", "pointerup"]) {
                    pointer("pointerdown", 250);
                    pointer("pointermove", 220);
                    await frame();
                    const preview = widths();
                    if (preview[0] >= start[0]-20 || (photos.length===2 && preview[1]<=start[1]+20))
                      failures.push("preview "+preview);
                    pointer(end, 220);
                    const expected = end==="pointerup" ? preview : start;
                    for (let i=0;i<3;i++) { await frame(); check(end, expected); }
                    if (end==="pointercancel") continue;
                    const gap = parseFloat(getComputedStyle(img.closest(".image-line")).columnGap);
                    const saved = preview.map(w=>Math.round(100*(w+gap)/(page.querySelector(".image-line").clientWidth+gap)));
                    show(saved);
                    await frame();
                    check("saved", preview);
                    show(initial);
                    await frame();
                    check("undo", start);
                  }
                  img.dispatchEvent(new KeyboardEvent("keydown", {key:"Escape", bubbles:true}));
                  await frame();
                }
                return failures;
                """#, arguments: ["left":left, "right":right], in:nil, contentWorld:.page)
            XCTAssertEqual(result as? [String], [], pose)
            XCTAssertEqual(messages.widths.count, 2, pose)
        }
    }

    @MainActor func testSystemCaretUsesSameHeightOnBlankAndTextRows() async throws {
        let web = try await loadOfflineReader()
        defer { web.removeFromSuperview() }
        let cursor = ManuscriptCursor()
        let pointSize = ManuscriptTypography.Size.body.font(web.traitCollection).pointSize
        func indicator(_ view: UIView) -> UIView? {
            for interaction in view.interactions {
                if let display = interaction as? UITextSelectionDisplayInteraction { return display.cursorView }
            }
            for child in view.subviews {
                if let caret = indicator(child) { return caret }
            }
            return nil
        }
        web.becomeFirstResponder()
        for position in [2, 3, 8] {
            _ = try await web.callAsyncJavaScript(#"""
                showManuscript("题", [{key:"body",source:"上文\n\n下文 Hello",editable:true}],false);
                await document.fonts.ready;
                focusManuscriptAt("body", position);
                """#, arguments: ["position": position], in: nil, contentWorld: .page)
            for _ in 0..<30 where (indicator(web)?.bounds.height ?? 0) < pointSize {
                try await Task.sleep(for: .milliseconds(20))
            }
            cursor.attach(in: web, pointSize: pointSize)
            let bar = try XCTUnwrap(indicator(web))
            let mask = try XCTUnwrap(bar.layer.mask)
            XCTAssertEqual(mask.frame.height, ceil(pointSize * 1.2), accuracy: 0.5)
            XCTAssertEqual(mask.frame.midY, bar.bounds.midY, accuracy: 0.5)
        }
    }

    @MainActor func testReturnThenInsertImageReplacesOneVisibleRow() async throws {
        let web = try await loadOfflineReader()
        defer { web.removeFromSuperview() }
        let photo = try ImportedFile(name: "sample.png", data: Data([1]))
        let input = ManuscriptInput()
        let source = "上文\n下文"
        for (pose, width, height, left, right) in duoViewports {
            web.frame.size = CGSize(width: width, height: height)
            web.layoutIfNeeded()
            input.frame = web.frame
            input.text = source
            func layout() {
                ManuscriptTypography.apply(to: input.textStorage, hasTitle: false, changed: nil, traits: input.traitCollection)
                input.resolveParagraphCaret()
                input.layoutIfNeeded()
            }
            input.selectedRange = NSRange(location: 2, length: 0)
            layout()
            input.insertText("\n")
            layout()
            let caret = input.selectedRange
            XCTAssertEqual(input.text, "上文\n\n下文", pose)
            XCTAssertEqual(caret, NSRange(location: 3, length: 0), pose)
            let rects = try [0, 3, 4].map { offset in
                input.caretRect(for: try XCTUnwrap(input.position(from: input.beginningOfDocument, offset: offset)))
            }
            XCTAssertEqual(rects[1].midY - rects[0].midY, rects[2].midY - rects[1].midY, accuracy: 1, pose)
            XCTAssertEqual(rects[1].height, rects[0].height, accuracy: 1, pose)
            let rich = try await web.callAsyncJavaScript(#"""
                const page = document.querySelector("#page");
                page.style.setProperty("--left", left + "px");
                page.style.setProperty("--right", right + "px");
                showManuscript("标题", [{key:"", source, editable:true}], false);
                await document.fonts.ready;
                focusManuscriptAt("", 2);
                const y = () => manuscriptInputBounds()[1] + scrollY;
                const before = y();
                document.activeElement.dispatchEvent(new InputEvent("beforeinput", {inputType:"insertParagraph", bubbles:true}));
                document.execCommand("insertParagraph");
                const row = manuscriptSelection();
                const pitch = y() - before;
                endManuscriptEditing();
                focusManuscriptAt("", row.location);
                return {...row, pitch, reopened:y()-before};
                """#, arguments: ["source":source, "left":left, "right":right], in:nil, contentWorld:.page)
            let selection = try XCTUnwrap(rich as? CloudJSON)
            XCTAssertEqual(selection["source"] as? String, input.text, pose)
            XCTAssertEqual(selection["location"] as? Int, caret.location, pose)
            for key in ["pitch", "reopened"] {
                XCTAssertEqual(try XCTUnwrap(selection[key] as? CGFloat), (rects[1].midY - rects[0].midY).rounded(), accuracy: 1, pose)
            }
            var note = Manuscript()
            note.body = input.text
            _ = try note.insert(.file(photo), at: .init(range: caret))
            XCTAssertEqual(note.parts.map(\.text), ["上文", "sample.png", "下文"], pose)
            let blocks = note.parts.map { ManuscriptPreview.Block(key: $0.id, source: $0.text, editable: $0.editable, embed: $0.embed) }
            let gaps = try await web.callAsyncJavaScript(#"""
                const distances = [];
                const scale = parseFloat(getComputedStyle(document.documentElement).fontSize) / 17;
                for (const locked of [false, true]) {
                  showManuscript("标题", blocks, locked);
                  const box = n => n.getBoundingClientRect();
                  const image = document.querySelector(".image-line");
                  distances.push(box(image).top - box(image.previousElementSibling.lastElementChild).bottom,
                                 box(image.nextElementSibling.firstElementChild).top - box(image).bottom);
                }
                return distances.map(gap => Math.round(gap / scale));
                """#, arguments: ["blocks":ManuscriptPreview.Block.readerValues(blocks)], in:nil, contentWorld:.page)
            XCTAssertEqual(gaps as? [Int], [6,6,6,6], pose)
        }
    }

    @MainActor func testDeletedImageLeavesNormalProsePitch() async throws {
        let web = try await loadOfflineReader()
        defer { web.removeFromSuperview() }
        let photo = try ImportedFile(name: "sample.png", data: Data([1]))
        for (pose, width, height, left, right) in duoViewports + splits {
            web.frame.size = CGSize(width: width, height: height)
            web.layoutIfNeeded()
            for offset in [3, 4] {
                var note = Manuscript()
                note.body = "上文\n\n\n下文"
                _ = try note.insert(.file(photo), at: .init(range: NSRange(location: offset, length: 0)))
                XCTAssertTrue(note.editImage(note.parts[1].id, action: .delete))
                XCTAssertEqual(note.parts.map(\.text).joined(separator: "\n"), "上文\n\n下文")
                let blocks = note.parts.map { ManuscriptPreview.Block(key: $0.id, source: $0.text, editable: $0.editable) }
                let result = try await web.callAsyncJavaScript(#"""
                    const page = document.querySelector("#page");
                    page.style.setProperty("--left", left + "px");
                    page.style.setProperty("--right", right + "px");
                    const pitches = () => {
                      const [above, below] = document.querySelectorAll("article > p");
                      const blank = document.querySelector(".blank-field") || document.querySelector("[data-blank-line]");
                      const y = node => node.getBoundingClientRect().top;
                      return [y(blank) - y(above), y(below) - y(blank)];
                    };
                    showManuscript("标题", [{key:"ref", source:"上文\n\n下文", editable:true}], false);
                    await document.fonts.ready;
                    const values = pitches();
                    for (const locked of [true, false]) {
                      showManuscript("标题", blocks, locked);
                      values.push(...pitches());
                      if (!locked) {
                        focusManuscriptAt(blocks[index].key, index ? 0 : 3);
                        if (!document.querySelector(".blank-field")) throw Error("Blank did not open");
                        values.push(...pitches());
                        endManuscriptEditing();
                      }
                    }
                    return values;
                    """#, arguments: ["blocks":ManuscriptPreview.Block.readerValues(blocks), "index":4-offset,
                                      "left":left, "right":right], in:nil, contentWorld:.page)
                let values = try XCTUnwrap(result as? [Double])
                XCTAssertTrue(values[0] > 0 && values.allSatisfy { abs($0 - values[0]) < 1 }, "\(pose) \(offset) \(values)")
            }
        }
    }

    @MainActor func testBackspaceEmptyRowBelowImage() async throws {
        let messages = ImageRowMessages()
        let web = try await loadOfflineReader(messages: messages, loadImage: { _, _ in
            let svg = #"<svg xmlns="http://www.w3.org/2000/svg" width="300" height="100"/>"#
            return CanvasImage(data: Data(svg.utf8), mime: "image/svg+xml")
        })
        defer { web.removeFromSuperview() }
        for (pose, width, height, left, right) in duoViewports + splits {
            web.frame.size = CGSize(width: width, height: height)
            web.layoutIfNeeded()
            messages.deleted = []
            messages.actions = []
            messages.bodies = []
            let result = try await web.callAsyncJavaScript(#"""
                const page = document.querySelector("#page");
                page.style.setProperty("--left", left + "px");
                page.style.setProperty("--right", right + "px");
                const frame = () => new Promise(requestAnimationFrame);
                async function erase(source, hardware = false, offset = 0) {
                  showManuscript("Title", [
                    {key:"photo", source:"p.png", editable:false, image:{id:"p",name:"p.png",sha256:"hash"}},
                    {key:"next", source, editable:true}
                  ], false);
                  focusManuscriptAt("next", offset);
                  const event = hardware
                    ? new KeyboardEvent("keydown", {key:"Backspace", bubbles:true, cancelable:true})
                    : new InputEvent("beforeinput", {inputType:"deleteContentBackward", bubbles:true, cancelable:true});
                  document.activeElement.dispatchEvent(event);
                  await frame();
                  return event.defaultPrevented && document.activeElement.matches(".source-field.photo-anchor") &&
                      !!page.querySelector('img[aria-pressed=true]') && !page.querySelector('.photo-tools,.photo-resize');
                }
                const checks = [await erase("")];
                const key = (key, repeat) => document.activeElement.dispatchEvent(
                    new KeyboardEvent("keydown", {key, repeat, bubbles:true, cancelable:true}));
                key("Backspace", true);
                await frame();
                checks.push(!!page.querySelector('img[aria-pressed=true]'));
                key("Backspace", false);
                await frame();
                checks.push(!page.querySelector('img[aria-pressed=true]') && document.activeElement.matches('.source-field'));
                checks.push(await erase("&nbsp;", true));
                document.activeElement.dispatchEvent(new InputEvent("beforeinput", {
                  inputType:"deleteContentBackward", bubbles:true, cancelable:true
                }));
                await frame();
                checks.push(!await erase("abc", true, 1) && manuscriptSelection()?.source === "abc");
                checks.push(await erase("abc") && manuscriptSelection()?.source === "abc");
                key("Backspace", true);
                await frame();
                checks.push(!!page.querySelector("img[aria-pressed=true]"));
                key("Backspace", false);
                await frame();
                checks.push(!page.querySelector("img[aria-pressed=true]") && manuscriptSelection()?.source === "abc");
                checks.push(await erase("**正文**", true, 2) && !!page.querySelector("article strong"));
                key("Escape", false);
                await frame();
                checks.push(await erase("\n正文"));
                key("Delete", false);
                await frame();
                checks.push(await erase("\n\n正文"));
                key("Escape", false);
                await frame();
                checks.push(await erase("abc"));
                page.dispatchEvent(new PointerEvent("pointerdown", {bubbles:true}));
                page.dispatchEvent(new PointerEvent("pointercancel", {bubbles:true}));
                window.dispatchEvent(new Event("scroll"));
                await frame();
                checks.push(document.activeElement.matches(".source-field.photo-anchor") &&
                  !!page.querySelector('img[aria-pressed=true]') && !page.querySelector(".photo-tools"));
                page.querySelector("img").click();
                await frame();
                checks.push(!!page.querySelector(".photo-tools") && !page.querySelector(".source-field"));
                key("Escape", false);
                await frame();
                return checks;
                """#, arguments: ["left": left, "right": right], in: nil, contentWorld: .page)
            XCTAssertEqual(result as? [Bool], Array(repeating: true, count: 14), pose)
            XCTAssertEqual(messages.deleted, ["photo:next", "photo:next"], pose)
            XCTAssertEqual(messages.actions, ["delete", "delete", "delete", "delete"], pose)
            XCTAssertEqual(messages.bodies, ["正文", "\n正文"], pose)
        }
    }

    @MainActor func testBackspaceAcrossRenderedSourceBoundaries() async throws {
        let web = try await loadOfflineReader()
        defer { web.removeFromSuperview() }
        let result = try await web.callAsyncJavaScript(#"""
            const failures = [];
            function check(source, offset, expected, select = 0) {
              window.showManuscript("Title", [{key:"note", source, editable:true}], false);
              window.focusManuscriptAt("note", offset);
              const field = document.activeElement;
              if (select) getSelection().setBaseAndExtent(field.firstChild, 0, field.firstChild, select);
              const event = new InputEvent("beforeinput", {
                inputType:"deleteContentBackward", bubbles:true, cancelable:true
              });
              if (field.dispatchEvent(event)) document.execCommand("delete");
              if (window.manuscriptSelection().source !== expected) failures.push([source,"delete",window.manuscriptSelection().source, document.activeElement.innerHTML]);
              document.execCommand("undo");
              if (window.manuscriptSelection().source !== source) failures.push([source,"undo",window.manuscriptSelection().source]);
            }
            check("甲\n\n*Italic*", 4, "甲\n*Italic*");
            check("A *Italic*", 3, "A*Italic*");
            check("*Alpha* *Bravo*", 9, "*AlphaBravo*");
            check("**Alpha** **Bravo**", 12, "**AlphaBravo**");
            check("*Alpha* **Bravo**", 10, "*Alpha***Bravo**");
            check("甲\n\n\n\n- List", 4, "甲\n\n\n- List");
            check("甲乙丙", 2, "甲丙");
            check("甲乙丙", 3, "丙", 2);
            check("甲乙\n", 3, "甲乙");
            check("甲乙\r\n", 4, "甲乙");
            check("甲\n\n乙", 3, "甲\n乙");
            check("甲\n\n&nbsp;", 9, "甲\n");
            check("甲\n\n\n乙", 4, "甲\n\n乙");
            check("1. a\n\n\n乙", 6, "1. a\n\n乙");
            check("- a\n\n\n\n乙", 5, "- a\n\n\n乙");
            check("- a\n\n\n\n乙", 6, "- a\n\n\n乙");
            check("前**甲👨‍👩‍👧**", "前**甲👨‍👩‍👧**".length, "前**甲**");
            check("前[甲乙](https://example.org)", "前[甲乙](https://example.org)".length, "前[甲](https://example.org)");
            check("前**甲**", 4, "前");
            check("前[甲](https://example.org)", "前[甲](https://example.org)".length, "前");
            check("甲\n  乙", 4, "甲\n乙");
            check("---", 3, "");
            check("前`甲乙`", 5, "前`甲`");
            check("前$x^2$", 6, "前");
            check("甲\n- [ ] 乙", 8, "甲\n乙");
            return failures;
            """#, arguments: [:], in: nil, contentWorld: .page)
        XCTAssertEqual(result as? [[String]], [])
    }

    @MainActor func testUnlinkDoesNotRecreateAutolinks() async throws {
        let web = try await loadOfflineReader()
        defer { web.removeFromSuperview() }
        for (label, address) in [("https://example.org", "https://example.org"),
                                 ("https://www.example.org", "https://www.example.org"),
                                 ("www.example.org", "http://www.example.org"),
                                 ("test@example.org", "mailto:test@example.org")] {
            let draft = try XCTUnwrap(ManuscriptLink(key: "body", source: label, selection: NSRange(location: 0, length: label.utf16.count),
                                                     tappedLabel: label, href: address))
            let source = draft.replacement(label: label, address: nil)
            let result = try await web.callAsyncJavaScript("""
                showManuscript("Links", [{key:"body", source, editable:true}], false);
                return !document.querySelector("article a") && document.querySelector("article").innerText === label;
                """, arguments: ["source": source, "label": label], in: nil, contentWorld: .page)
            XCTAssertEqual(result as? Bool, true, label)
        }
    }

    @MainActor func testInlineLinkAcrossDuoViewports() async throws {
        let messages = LinkMessages()
        let web = try await loadOfflineReader(messages: messages)
        defer { web.removeFromSuperview() }
        for (pose, width, height, left, right) in duoViewports {
            web.frame.size = CGSize(width: width, height: height)
            web.overrideUserInterfaceStyle = pose.contains("right") ? .dark : .light
            web.layoutIfNeeded()
            messages.link = nil
            let result = try await web.callAsyncJavaScript(#"""
                const page = document.querySelector("#page");
                page.style.setProperty("--left", left + "px");
                page.style.setProperty("--right", right + "px");
                const source = "前言 [**手册**](https://example.org) 结尾";
                showManuscript("链接", [{key:"body",source,editable:true}], false);
                await document.fonts.ready;
                await new Promise(resolve => requestAnimationFrame(resolve));
                const reading = getComputedStyle(document.querySelector("article a")).textDecorationLine;
                window.focusManuscriptAt("body", 0);
                document.execCommand("insertText", false, "新🌱");
                const link = document.querySelector("article a"), box = link.getBoundingClientRect();
                link.querySelector("strong").click();
                return [box.left >= left, box.right <= innerWidth - right,
                  getComputedStyle(link).color !== getComputedStyle(link.parentElement).color,
                  reading === "none" && getComputedStyle(link).textDecorationLine === "none"];
                """#, arguments: ["left": left, "right": right], in: nil, contentWorld: .page)
            XCTAssertEqual(result as? [Bool], Array(repeating: true, count: 4), pose)
            let data = try XCTUnwrap(messages.link, pose)
            let source = try XCTUnwrap(data["source"] as? String)
            XCTAssertEqual(source, "新🌱前言 [**手册**](https://example.org) 结尾", pose)
            let range = NSRange(location: try XCTUnwrap(data["from"] as? Int), length: try XCTUnwrap(data["length"] as? Int))
            let draft = try XCTUnwrap(ManuscriptLink(key: "body", source: source, selection: range,
                tappedLabel: data["label"] as? String, href: data["href"] as? String))
            XCTAssertEqual(draft.label, "手册", pose)
            XCTAssertEqual(draft.replacement(label: draft.label, address: nil), "**手册**", pose)
            let replacement = draft.replacement(label: draft.label, address: "https://example.org/new")
            let next = (source as NSString).replacingCharacters(in: draft.range, with: replacement)
            XCTAssertEqual(next, "新🌱前言 [**手册**](https://example.org/new) 结尾", pose)
            let updated = try await web.callAsyncJavaScript("""
                const stale = window.applyManuscriptLink("body", "old", next, offset);
                const ok = window.applyManuscriptLink("body", source, next, offset);
                window.endManuscriptEditing();
                const link = document.querySelector("article a");
                return !stale && ok && link.href === "https://example.org/new" &&
                  link.querySelector("strong").textContent === "手册" &&
                  document.querySelector("article").innerText === "新🌱前言 手册 结尾";
                """, arguments: ["source": source, "next": next, "offset": draft.range.location + replacement.utf16.count],
                in: nil, contentWorld: .page)
            XCTAssertEqual(updated as? Bool, true, pose)
        }
    }

    @MainActor func testTapBelowLinkKeepsTrailingTextAndEditsBodyEnd() async throws {
        let web = try await loadOfflineReader()
        defer { web.removeFromSuperview() }
        let source = "这里是可点开的[格式参考手册](https://example.org)。可以把它换成自己的配方来源。"
        let result = try await web.callAsyncJavaScript("""
            const title = "实验";
            window.showManuscript(title, [{key:"body", source, editable:true}], false);
            const paragraph = document.querySelector("article p");
            const text = paragraph.innerText;
            const lastLine = el => {
              const range = document.createRange(), node = el.firstChild;
              range.setStart(node, node.length - 1);
              range.setEnd(node, node.length);
              const r = range.getBoundingClientRect();
              return [r.x, r.y];
            };
            const tail = paragraph.lastElementChild;
            const before = lastLine(tail);
            const box = paragraph.getBoundingClientRect();
            document.querySelector("#page").dispatchEvent(new MouseEvent("click", {
              bubbles:true, clientX:box.x + 10, clientY:box.bottom + 10
            }));
            const selection = window.manuscriptSelection();
            const after = lastLine(document.activeElement);
            const stable = paragraph.innerText === text && before.every((v, i) => Math.abs(v - after[i]) < 1);
            const bounds = window.manuscriptInputBounds();
            const caret = getSelection().getRangeAt(0).getBoundingClientRect();
            document.execCommand("insertText", false, "续写");
            window.endManuscriptEditing();
            return [stable, selection?.key === "body", selection?.location === source.length,
                    bounds?.[1] === caret.bottom, document.querySelector("article p").innerText === text + "续写",
                    document.querySelector("#title").innerText === title];
            """, arguments: ["source": source], in: nil, contentWorld: .page)
        XCTAssertEqual(result as? [Bool], Array(repeating: true, count: 6))
    }

    @MainActor func testReturnKeepsLinePositionsThroughCommit() async throws {
        let web = try await loadOfflineReader()
        defer { web.removeFromSuperview() }
        let result = try await web.callAsyncJavaScript(#"""
            const issues = [];
            function glyph(char) {
              const walker = document.createTreeWalker(document.querySelector("article"), NodeFilter.SHOW_TEXT);
              while (walker.nextNode()) {
                const node = walker.currentNode, i = node.data.indexOf(char);
                if (i < 0 || node.parentElement.closest("[hidden]")) continue;
                const range = document.createRange();
                range.setStart(node, i); range.setEnd(node, i+1);
                return range.getBoundingClientRect().top;
              }
              throw Error("Missing " + char);
            }
            const samples = [
              "开头", "开头\n", "开头\n\n", "开头结尾", "末段\n\n开头",
              "- 开头", "1. 开头", "- [x] 开头", "> 开头", "**开头**", "[开头](https://example.org)",
              "# 开头", "# 开头结尾", "# **前缀**开头", "# **开头**"
            ];
            for (const source of samples) {
              for (const count of [1, 2, 3]) {
                showManuscript("标题", [{key:"body", source, editable:true}], false);
                const pos = source.includes("结尾") ? source.indexOf("结尾") : source.length;
                focusManuscriptAt("body", pos);
                for (let i=0; i<count; i++) {
                  // execCommand omits the keyboard's beforeinput in WKWebView.
                  const event = new InputEvent("beforeinput", {
                    inputType:"insertParagraph", bubbles:true, cancelable:true
                  });
                  if (document.activeElement.dispatchEvent(event)) document.execCommand("insertParagraph");
                }
                const afterReturn = manuscriptSelection();

                document.execCommand("insertText", false, "续写");
                const draft = manuscriptSelection();
                const gap = glyph("续") - glyph("开");
                document.querySelector("#title").click();
                const title = document.querySelector("#title + .source-field");
                const tappedTitle = title?.getAttribute("role") === "textbox" && document.activeElement.contains(title) &&
                  title.contains(getSelection().focusNode);
                const afterTap = glyph("续") - glyph("开");
                endManuscriptEditing();
                const committed = glyph("续") - glyph("开");
                const next = count === 1 && source === "- 开头" ? "- " :
                             count === 1 && source === "1. 开头" ? "2. " : "";
                const insertion = pos + count + next.length;
                const split = source.slice(0, pos) + "\n".repeat(count) + next + source.slice(pos);
                const typed = split.slice(0, insertion) + "续写" + split.slice(insertion);
                const exited = count === 2 && (source === "- 开头" || source === "1. 开头");
                const beforeTyping = exited ? source + "\n" : split;
                const steady = gap > 10 && Math.abs(gap - committed) <= 1 && Math.abs(gap - afterTap) <= 1;
                if (!tappedTitle || !steady || afterReturn.source !== beforeTyping || afterReturn.location !== (exited ? beforeTyping.length : insertion) ||
                    draft.source !== typed || draft.location !== insertion + 2) {
                  issues.push(JSON.stringify({source, count, gap, afterTap, committed, draft, afterReturn}));
                }
              }
            }
            return issues;
            """#, arguments: [:], in: nil, contentWorld: .page)
        XCTAssertEqual(result as? [String], [])
    }

    @MainActor func testReturnAndDeleteBeforeFollowingRichParagraph() async throws {
        let web = try await loadOfflineReader()
        defer { web.removeFromSuperview() }
        let window = try XCTUnwrap(web.window)
        web.frame = window.bounds.inset(by: window.safeAreaInsets)
        let failures = try await web.callAsyncJavaScript(#"""
            const failed = [];
            const before = "温度 $x$\n\n- [ ] 问题\n\n在这里写下你的观察。";
            for (const gap of ["\n", "\n\n"]) {
              const source = before + gap + "abc";
              showManuscript("观察与问题", [{key:"body", source, editable:true}], false);
              focusManuscriptAt("body", before.length);
              const y = () => manuscriptInputBounds()[1] + scrollY;
              const top = y();
              const field = () => document.activeElement;
              const key = (type, command) => {
                const e = new InputEvent("beforeinput", {inputType:type,bubbles:true,cancelable:true});
                if (field().dispatchEvent(e)) document.execCommand(command);
              };
              key("insertLineBreak","insertLineBreak");
              const blank = y(), pos = manuscriptSelection();
              const height = () => document.querySelector("article").getBoundingClientRect().height;
              const afterReturn = height();
              document.execCommand("undo");
              const undone = manuscriptSelection();
              document.execCommand("redo");
              const redone = manuscriptSelection();
              if (undone.source !== source || undone.location !== before.length ||
                  redone.source !== pos.source || redone.location !== pos.location ||
                  Math.abs(height() - afterReturn) > 1)
                failed.push(["undoRedo",gap,undone,redone]);
              const next = [...document.querySelectorAll("article span[data-start]")].find(n=>n.textContent === "abc");
              if (!next || blank <= top+8 || blank > next.getBoundingClientRect().bottom + scrollY - 8)
                failed.push(["return",gap,top,blank,next?.getBoundingClientRect().bottom,pos.location]);
              key("deleteContentBackward","delete");
              const back = manuscriptSelection();
              if (Math.abs(y()-top)>2 || back.location !== before.length || back.source !== source)
                failed.push(["delete",gap,y(),back.location,back.source]);
              key("insertParagraph","insertParagraph");
              const saved = manuscriptSelection();
              const liveY = y();
              endManuscriptEditing();
              focusManuscriptAt("body", saved.location);
              if (!field().classList.contains("blank-field") || Math.abs(y()-liveY)>1)
                failed.push(["reopen",gap,saved.location,field().textContent,liveY,y()]);
              key("deleteContentBackward","delete");
              const joined = manuscriptSelection();
              if (joined.location !== before.length || y() >= liveY || joined.source !== source)
                failed.push(["deleteReopened",gap,joined.location,joined.source,y()]);

            }
            const source = before + "\nabc";
            showManuscript("观察与问题", [{key:"body", source, editable:true}], false);
            focusManuscriptAt("body", before.length+1);
            document.activeElement.dispatchEvent(new InputEvent("beforeinput",{inputType:"insertParagraph",bubbles:true}));
            document.execCommand("insertParagraph");
            const split = manuscriptSelection();
            if (split.source !== before + "\n\nabc" || split.location !== split.source.indexOf("abc"))
              failed.push(["lineStart",split]);
            return JSON.stringify(failed);
            """#, arguments: [:], in: nil, contentWorld: .page)
        XCTAssertEqual(failures as? String, "[]")
    }

    @MainActor func testEmptyInsertionLineAfterReturnKeepsItsPosition() async throws {
        let web = try await loadOfflineReader()
        defer { web.removeFromSuperview() }
        let result = try await web.callAsyncJavaScript("""
            const mismatches = [];
            for (const source of ["正文", "## 小标题", "> 引用", "- 清单", "**重点**"]) {
              showManuscript("题", [{key:"body", source, editable:true}], false);
              focusManuscriptEnd();
              document.execCommand("insertParagraph");
              const caret = () => window.manuscriptInputBounds()[1] + scrollY;
              const live = caret();
              endManuscriptEditing();
              focusManuscriptEnd();
              const reopened = caret();
              if (Math.abs(live - reopened) > 1) mismatches.push({source, live, reopened});
            }
            return JSON.stringify(mismatches);
            """, arguments: [:], in: nil, contentWorld: .page)
        XCTAssertEqual(result as? String, "[]")
    }

    @MainActor func testReturnCanBeUndoneAndRedone() async throws {
        let web = try await loadOfflineReader()
        defer { web.removeFromSuperview() }
        for source in ["正文", "# 小标题"] {
            let states = try await web.callAsyncJavaScript("""
                showManuscript("题", [{key:"body", source, editable:true}], false);
                focusManuscriptEnd();
                document.execCommand("insertParagraph");
                const result = [manuscriptSelection()?.source];
                document.execCommand("undo");
                result.push(manuscriptSelection()?.source);
                document.execCommand("redo");
                result.push(manuscriptSelection()?.source);
                return result;
                """, arguments: ["source": source], in: nil, contentWorld: .page)
            XCTAssertEqual(states as? [String], [source + "\n", source, source + "\n"])
        }
    }

    @MainActor func testBlankLinesHaveEditablePositionsAndSurviveReturn() async throws {
        let web = try await loadOfflineReader()
        defer { web.removeFromSuperview() }
        let body = "\n第一段\n\n\n第二段\n\n"
        let result = try await web.callAsyncJavaScript(#"""
            window.showManuscript("标题", [{key:"body", source:body, editable:true}], false);
            const positions = [...document.querySelectorAll("[data-blank-line]")].map(n => +n.dataset.start);
            window.focusManuscriptEnd();
            const field = document.activeElement;
            const height = field.getBoundingClientRect().height;
            const insertionLine = field.querySelector("br")?.getBoundingClientRect().height ?? 0;
            document.execCommand("insertParagraph");
            document.execCommand("insertParagraph");
            const afterReturns = window.manuscriptSelection();
            document.execCommand("insertText", false, "续写");
            const typed = window.manuscriptSelection();
            window.endManuscriptEditing();
            return {positions, after:afterReturns.source, offset:afterReturns.location, typed:typed.source,
                    lines:document.querySelectorAll("[data-blank-line]").length, height, insertionLine};
            """#, arguments: ["body": body], in: nil, contentWorld: .page)
        let data = try XCTUnwrap(result as? [String: Any])
        XCTAssertEqual(data["positions"] as? [Int], [0, 5, 6, 11, 12])
        XCTAssertEqual(data["after"] as? String, body + "\n\n")
        XCTAssertEqual(data["offset"] as? Int, body.utf16.count + 2)
        XCTAssertEqual(data["typed"] as? String, body + "\n\n续写")
        XCTAssertEqual(data["lines"] as? Int, 6)
        XCTAssertGreaterThan(data["height"] as? Double ?? 0, 10)
        XCTAssertGreaterThan(data["insertionLine"] as? Double ?? 0, 10)
    }

    @MainActor func testReturnAtStartOfRichParagraphKeepsTextAndCaretOffsets() async throws {
        let web = try await loadOfflineReader()
        defer { web.removeFromSuperview() }
        let result = try await web.callAsyncJavaScript(#"""
            const source = "公式 $x$\n\n正文";
            const start = source.indexOf("正文");
            showManuscript("题", [{key:"body", source, editable:true}], false);
            focusManuscriptAt("body", start);
            for (let i=0; i<2; i++) {
              document.activeElement.dispatchEvent(new InputEvent("beforeinput", {inputType:"insertParagraph", bubbles:true}));
              document.execCommand("insertParagraph");
            }
            document.execCommand("insertText", false, "新");
            const draft = manuscriptSelection();
            return draft.source === source.replace("正文", "\n\n新正文") && draft.location === start + 3;
            """#, arguments: [:], in: nil, contentWorld: .page)
        XCTAssertEqual(result as? Bool, true)
    }

    @MainActor func testNativeDarkInlineCodePreservesSourceAndSelection() throws {
        let input = ManuscriptInput()
        let source = "前言🌱变量`n`、`ptr`。\n\n~~~\nplain\n~~~"
        input.text = source
        let selection = (source as NSString).range(of: "ptr")
        input.selectedRange = selection
        for style in [UIUserInterfaceStyle.dark, .light] {
            let traits = UITraitCollection(userInterfaceStyle: style)
            ManuscriptTypography.apply(to: input.textStorage, hasTitle: false, changed: nil, traits: traits)
            XCTAssertEqual(input.text, source)
            XCTAssertEqual(input.selectedRange, selection)
            let attrs = input.textStorage.attributes(at: selection.location, effectiveRange: nil)
            XCTAssertEqual(attrs[.textHighlightStyle] != nil, style == .dark)
            if style == .dark {
                XCTAssertEqual(attrs[.foregroundColor] as? UIColor, ManuscriptTypography.codeInk)
                let font = try XCTUnwrap(attrs[.font] as? UIFont)
                XCTAssertEqual(font.pointSize, ManuscriptTypography.Size.body.font(traits).pointSize * 0.91, accuracy: 0.01)
            }
            for i in [selection.location - 1, NSMaxRange(selection)] {
                XCTAssertEqual(input.textStorage.attribute(.kern, at: i, effectiveRange: nil) != nil, style == .dark)
            }
            for word in ["变量", "plain"] {
                let i = (source as NSString).range(of: word).location
                XCTAssertNil(input.textStorage.attribute(.textHighlightStyle, at: i, effectiveRange: nil))
            }
        }
    }

    @MainActor func testReaderInlineCodeAppearanceAndEditing() async throws {
        let web = try await loadOfflineReader()
        defer { web.removeFromSuperview() }
        for style in [UIUserInterfaceStyle.dark, .light] {
            web.overrideUserInterfaceStyle = style
            let source = "变量 `n` 与 `" + String(repeating: "longName.", count: 18) + "value`。\n\n[`link`](https://example.org)\n\n~~~\nplain\n~~~"
            let result = try await web.callAsyncJavaScript(#"""
                for (let i = 0; i < 30 && matchMedia("(prefers-color-scheme: dark)").matches !== dark; i++)
                    await new Promise(requestAnimationFrame);
                const fill = "rgb(55, 55, 58)";
                for (const readOnly of [true, false]) {
                    showManuscript("示例", [{key:"body", source, editable:true}], readOnly);
                    const [short, long, link] = document.querySelectorAll("article p code");
                    const style = getComputedStyle(short);
                    if ((style.backgroundColor === fill) !== dark ||
                        getComputedStyle(document.querySelector("pre code")).backgroundColor === fill ||
                        getComputedStyle(link).color !== getComputedStyle(link.closest("a")).color) return false;
                    if (dark && (style.color !== "rgb(244, 244, 245)" || long.getClientRects().length < 2 ||
                        getComputedStyle(long).webkitBoxDecorationBreak !== "clone")) return false;
                }
                const offset = source.indexOf("n");
                focusManuscriptAt("body", offset);
                const selection = manuscriptSelection();
                return selection.source === source && selection.location === offset &&
                    (getComputedStyle(document.querySelector("article p code")).backgroundColor === fill) === dark;
                """#, arguments: ["source": source, "dark": style == .dark], in: nil, contentWorld: .page)
            XCTAssertEqual(result as? Bool, true, "Inline code style \(style.rawValue)")
        }
    }

    @MainActor func testHanBaselineAcrossDuoViewports() async throws {
        let web = try await loadOfflineReader()
        defer { web.removeFromSuperview() }
        let text = String(repeating: "春日摄影 Spring 2026 ", count: 8) + "国内主要的科技公司"
        for (pose, width, height, left, right) in duoViewports + splits {
            web.frame.size = CGSize(width: width, height: height)
            web.layoutIfNeeded()
            let result = try await web.callAsyncJavaScript(#"""
                const page = document.querySelector("#page");
                page.style.setProperty("--left", left + "px");
                page.style.setProperty("--right", right + "px");
                await document.fonts.load("18px Spectral", "Spring");
                const measure = () => {
                  const p = page.querySelector("article p");
                  const first = p.querySelector(".han:not([hidden]):not([hidden] *)");
                  const latin = first.nextSibling;
                  const rect = node => {
                    const r = document.createRange();
                    r.selectNodeContents(node);
                    return r.getBoundingClientRect().top - p.getBoundingClientRect().top;
                  };
                  const size = parseFloat(getComputedStyle(p).fontSize);
                  const layout = () => [rect(first), rect(latin), p.offsetHeight];
                  const after = layout();
                  first.style.fontFamily = "inherit";
                  first.style.verticalAlign = "baseline";
                  const before = layout();
                  first.style.removeProperty("font-family");
                  first.style.removeProperty("vertical-align");
                  return Math.abs(after[0] - before[0] - size / 18) < 0.5 &&
                    after[1] === before[1] && after[2] === before[2] && after[2] > size * 2;
                };
                for (const locked of [true, false]) {
                  showManuscript("Title", [{key:"body",source,editable:true}], locked);
                  await document.fonts.ready;
                  if (!measure()) return "reading";
                }
                focusManuscriptAt("body", 2);
                if (!measure()) return "editing";
                const selection = manuscriptSelection();
                if (selection.location !== 2 || selection.source !== source) return "selection";
                endManuscriptEditing();
                showManuscript("Title", [{key:"body",source:"国内",editable:true}], false);
                focusManuscriptAt("body", 2);
                const field = document.querySelector(".source-field");
                if (!getComputedStyle(field).fontFamily.includes("PingFang")) return "han";
                document.execCommand("insertText", false, " AI");
                const mixed = getComputedStyle(field).fontFamily.startsWith("Spectral");
                endManuscriptEditing();
                return mixed ? "ok" : "latin";
                """#, arguments: ["source": text, "left": left, "right": right], in: nil, contentWorld: .page)
            XCTAssertEqual(result as? String, "ok", pose)
        }
    }

    @MainActor func testHanTrackingPreservesMixedScriptSelection() async throws {
        let web = try await loadOfflineReader()
        defer { web.removeFromSuperview() }
        let result = try await web.callAsyncJavaScript(#"""
            const line = "这是JD测试";
            const source = line + "\n\n# 标题\n\n`代码`\n\n| 表头 |\n|---|\n| 单元 |";
            for (const readOnly of [true, false]) {
              showManuscript("文稿", [{key:"body", source, editable:true}], readOnly);
              const run = document.querySelector("article p span[data-start]");
              const han = run.querySelectorAll(".han");
              const scale = parseFloat(getComputedStyle(document.documentElement).fontSize) / 17;
              if (run.textContent !== line || han.length !== 2 || han[0].textContent !== "这是" ||
                  Math.abs(parseFloat(getComputedStyle(han[0]).letterSpacing) / scale - 0.5) > 0.01 ||
                  parseFloat(getComputedStyle(run).letterSpacing) > 0 ||
                  document.querySelector("h1 .han,code .han,table .han")) return false;
            }
            focusManuscriptAt("body", 5);
            const field = document.querySelector(".source-field");
            if (field.querySelectorAll(".han").length !== 2 || manuscriptSelection().location !== 5) return false;
            getSelection().setBaseAndExtent(field.firstChild.firstChild, 1, field.lastChild.firstChild, 1);
            const selection = manuscriptSelection();
            return selection.location === 1 && selection.length === 4 && getSelection().toString() === "是JD测";
            """#, arguments: [:], in: nil, contentWorld: .page)
        XCTAssertEqual(result as? Bool, true)
    }

    @MainActor func testReadingGapsScaleWithBodyInBothModes() async throws {
        let web = try await loadOfflineReader()
        defer { web.removeFromSuperview() }
        let result = try await web.callAsyncJavaScript(#"""
            const source = "Body\n\n## 小标题 JD\n\nNext\n\n1. One\n2. Two\n\n- [ ] 甲\n- [ ] 乙\n\nAfter\n\n> Quote\n\nEnd";
            const gaps = [];
            for (const readOnly of [true, false]) {
              showManuscript("Title", [{key:"body", source, editable:true}], readOnly);
              const [body, heading, next, list, tasks, after, quote, end] =
                document.querySelectorAll("article > :is(p,h2,ol,ul,blockquote)");
              const scale = parseFloat(getComputedStyle(document.documentElement).fontSize) / 17;
              for (const variant of ["", "bold", "italic", "bold italic"]) {
                const faces = await document.fonts.load(variant + " 18px Spectral", "Vibe Coding");
                if (faces.length !== 1 || faces[0].status !== "loaded") throw Error("Missing Spectral " + variant);
              }
              for (const node of [document.querySelector("#title"), heading]) {
                const style = getComputedStyle(node);
                if (!style.fontFamily.startsWith("Spectral") || Number(style.fontWeight) < 600)
                  throw Error("Wrong heading font " + style.font);
              }
              const gap = (a,b) => (b.getBoundingClientRect().top - a.getBoundingClientRect().bottom) / scale;
              gaps.push(gap(body,heading), gap(heading,next), gap(next,list), gap(...list.children),
                        gap(list,tasks), gap(...tasks.children), gap(tasks,after), gap(after,quote), gap(quote,end));
            }
            return gaps;
            """#, arguments: [:], in: nil, contentWorld: .page)
        let gaps = try XCTUnwrap(result as? [Double])
        let expected: [Double] = [24, 8, 16, 16, 18, 8, 18, 22, 22]
        XCTAssertEqual(gaps.count, expected.count * 2)
        for (gap, target) in zip(gaps, expected + expected) {
            XCTAssertEqual(gap, target, accuracy: 0.5, "\(gaps)")
        }
    }

    @MainActor func testQuestionsManuscriptUsesParagraphGapsAndPreservesExtraLines() async throws {
        let web = try await loadOfflineReader()
        defer { web.removeFromSuperview() }
        let gaps = try await web.callAsyncJavaScript(#"""
            const body = String.raw`### 调一调右边的温度

            温度 $\tau$ 会改变概率分布：

            $$p_i=\frac{e^{z_i/\tau}}{\sum_j e^{z_j/\tau}}$$

            - [ ] 低温时，哪个 token 的概率最高？
            - [ ] 温度变大后，分布如何变化？

            在这里写下你的观察。`;
            const distances = [];
            for (const readOnly of [true, false]) {
              for (const extra of [0, 1, 2]) {
                const source = "\n" + body.replaceAll("\n\n", "\n".repeat(2 + extra)) + "\n\n";
                showManuscript("观察与问题", [{key:"note", source, editable:true}], readOnly);
                const blocks = [...document.querySelectorAll("article > :is(h3,p,ul)")];
                const box = node => node.getBoundingClientRect();
                const line = parseFloat(getComputedStyle(blocks[1]).lineHeight);
                // Each extra editable line also carries a body gap on its
                // way to the next row. The first separator stays structural.
                const pitch = line + 16 * parseFloat(getComputedStyle(document.documentElement).fontSize) / 17;
                for (let i=1; i<blocks.length; i++)
                  distances.push(box(blocks[i]).top - box(blocks[i-1]).bottom - extra * pitch);
                if (!readOnly) {
                  const separator = document.querySelector("[data-paragraph-separator]");
                  separator.click();
                  const selection = manuscriptSelection();
                  if (selection?.source !== source || selection.location === +separator.dataset.start)
                    throw Error("Paragraph gap must resolve to adjacent text");
                  distances.push(box(blocks[1]).top - box(blocks[0]).bottom - extra * pitch);
                  endManuscriptEditing();
                }
              }
            }
            return distances;
            """#, arguments: [:], in: nil, contentWorld: .page)
        let values = try XCTUnwrap(gaps as? [Double])
        XCTAssertEqual(values.count, 27)
        let bodySize = UIFont.preferredFont(forTextStyle: .body, compatibleWith: web.traitCollection).pointSize
        let heading = Double(bodySize * ManuscriptTypography.Size.minorHeading.after)
        let body = Double(bodySize * ManuscriptTypography.paragraphGap)
        let sequence = [heading, body, body, Double(bodySize) * 18 / 17]
        let expected = Array(repeating: sequence, count: 3).flatMap { $0 }
            + Array(repeating: sequence + [heading], count: 3).flatMap { $0 }
        for (gap, target) in zip(values, expected) { XCTAssertEqual(gap, target, accuracy: 0.5) }
    }

    @MainActor func testBlankLineEditingRespectsMarkdownBoundaries() async throws {
        let web = try await loadOfflineReader()
        defer { web.removeFromSuperview() }
        let result = try await web.callAsyncJavaScript(#"""
            function show(source) {
              window.showManuscript("标题", [{key:"body", source, editable:true}], false);
            }
            const source = "前文\r\n\r\n\r\n```\r\na\r\n\r\nb\r\n```\r\n\r\n后文";
            show(source);
            const rows = [...document.querySelectorAll("[data-blank-line]")];
            const row = rows[1];
            const readTop = row.getBoundingClientRect().top;
            row.click();
            const local = window.manuscriptSelection().location === +row.dataset.start;
            const stable = Math.abs(document.activeElement.getBoundingClientRect().top - readTop) < 1;
            document.execCommand("insertText", false, "中间");
            const inserted = window.manuscriptSelection().source === source.replace("\r\n```", "中间\r\n```");
            const failures = [];
            for (const end of ["", "末字", "**加粗**", "\n"]) {
              show(end);
              window.focusManuscriptEnd();
              document.execCommand("insertParagraph");
              document.execCommand("insertParagraph");
              const actual = window.manuscriptSelection().source;
              if (actual !== end + "\n\n") failures.push(JSON.stringify({end, actual}));
              document.execCommand("insertText", false, "下一行");
              if (window.manuscriptSelection().source !== end + "\n\n下一行") failures.push("typed " + end);
              window.endManuscriptEditing();
            }
            return [rows.length === 3 && local && stable && inserted ? "positions OK" : "wrong positions", ...failures];
            """#, arguments: [:], in: nil, contentWorld: .page)
        XCTAssertEqual(result as? [String], ["positions OK"])
    }

    @MainActor func testCodeToolbarKeepsTouchTargetsAroundCompactHighlights() async throws {
        let web = try await loadOfflineReader()
        defer { web.removeFromSuperview() }
        let issues = try await web.callAsyncJavaScript(#"""
            showManuscript("Code", [{key:"body",source:"~~~go\nexample\n~~~",editable:true}], false);
            const block = document.querySelector(".code-section");
            const buttons = block.querySelectorAll(".code-tools > button");
            const issues = [];
            if (buttons.length !== 3) issues.push("missing tool");
            for (const width of [260, 345, 620]) {
                block.style.width = width + "px";
                const caption = block.querySelector(".code-caption").getBoundingClientRect();
                const fold = block.querySelector(".code-fold").getBoundingClientRect();
                if (Math.abs(caption.left - block.getBoundingClientRect().left - 35) > 1 ||
                    Math.abs(caption.left - fold.right) > 1) issues.push(width + " caption position");
                for (const button of buttons) {
                    const box = button.getBoundingClientRect();
                    const highlight = getComputedStyle(button, "::after");
                    const name = width + "/" + button.getAttribute("aria-label");
                    if (box.width < 44 || box.height < 44) issues.push(name + " tap area");
                    if (button.matches(".code-fold")) {
                        if (highlight.content !== "none" || button.querySelector("svg").getBoundingClientRect().width !== 10)
                            issues.push(name + " fold icon");
                        continue;
                    }
                    if (![highlight.left, highlight.right, highlight.top, highlight.bottom].every(x => x === "8px"))
                        issues.push(name + " highlight inset");
                }
            }
            return issues;
            """#, arguments: [:], in: nil, contentWorld: .page)
        XCTAssertEqual(issues as? [String], [])
    }

    @MainActor func testCodeFoldPreservesOuterScrollPosition() async throws {
        let scene = try await activeScene()
        let window = UIWindow(windowScene: scene)
        let previous = scene.keyWindow
        defer { window.isHidden = true; previous?.makeKey() }
        var note = Manuscript()
        note.usesBlockEditor = true
        note.parts = [.init(id: "a", editable: true, text: String(repeating: "Before\n\n", count: 35)),
                      .init(id: "b", editable: true, text: "~~~go\n" + String(repeating: "line\n", count: 65) + "~~~")]
        let editor = ManuscriptEditor(draft: .constant(note), textRail: EdgeInsets(), nativeToolbar: true,
            editing: false, keyboardSession: nil, readOnly: true, caret: nil, children: [],
            beginEditing: { _ in }, finishEditing: {}, toggleTask: { _, _ in }, editingChanged: { _, _ in },
            richUndo: { _, _, _ in }, richLayout: true)
        let host = UIHostingController(rootView: editor)
        window.rootViewController = host
        window.makeKeyAndVisible()
        host.view.layoutIfNeeded()
        func findWeb(_ view: UIView) -> WKWebView? {
            if let web = view as? WKWebView { return web }
            return view.subviews.lazy.compactMap(findWeb).first
        }
        let web = try XCTUnwrap(findWeb(host.view))
        let scroll = try XCTUnwrap(ManuscriptPreview.Commands().scrollOwner(of: web))
        XCTAssertFalse(web.scrollView.isScrollEnabled)
        func settle() async throws {
            try await Task.sleep(for: .milliseconds(350))
            host.view.layoutIfNeeded()
        }
        for _ in 0..<30 where web.bounds.height < 1500 { try await settle() }
        // The native toolbar hides the inline fold button. Anchor on the visible header.
        let y = try await web.evaluateJavaScript("document.querySelector('.code-tools').getBoundingClientRect().top")
        let top = try XCTUnwrap(y as? CGFloat)
        scroll.contentOffset.y = top - 120
        try await settle()
        let start = web.convert(CGPoint(x: 0, y: top), to: window).y
        let height = web.bounds.height
        for collapsed in [true, false] {
            _ = try await web.evaluateJavaScript("document.querySelector('.code-fold').click()")
            try await settle()
            XCTAssertEqual(web.bounds.height < height - 500, collapsed)
            XCTAssertEqual(web.convert(CGPoint(x: 0, y: top), to: window).y, start, accuracy: 1)
        }
    }

    @MainActor func testCodeFoldPositionAcrossDuoViewports() async throws {
        let web = try await loadOfflineReader()
        defer { web.removeFromSuperview() }
        for (pose, width, height, left, right) in duoViewports {
            web.frame.size = CGSize(width: width, height: height)
            web.layoutIfNeeded()
            let issues = try await web.callAsyncJavaScript(#"""
                const frame = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
                await frame();
                const issues = [];
                const page = document.querySelector("#page");
                page.style.setProperty("--left", left + "px");
                page.style.setProperty("--right", right + "px");
                const source = "Before\n\n".repeat(35) + "~~~py\n" + "long ".repeat(80) + "\nrow".repeat(55) + "\n~~~\n\nAfter";
                showManuscript("Code", [{key:"body",source,editable:true}], false);
                await document.fonts.ready;
                await frame();
                const $ = selector => document.querySelector(".code-section " + selector);
                const button = $(".code-fold");
                const top = () => button.getBoundingClientRect().top;
                const pre = $("pre");
                if (pre.scrollHeight > pre.clientHeight + 1 || pre.scrollWidth <= pre.clientWidth)
                    issues.push("long line");
                scrollBy(0, top() - 110);
                await frame();
                const start = top();
                if (Math.abs(start - 110) > 2) issues.push("scroll " + start);
                for (const collapsed of [true, false, true]) {
                    button.click();
                    await frame();
                    if ($("pre").hidden !== collapsed || Math.abs(top() - start) > 1)
                        issues.push("fold " + collapsed + " at " + top());
                    if (!$('[aria-haspopup="menu"]') || !$(".code-language") || !$(".code-tools > button:last-child"))
                        issues.push("missing controls");
                    if (!matchMedia("(prefers-reduced-motion: reduce)").matches &&
                        getComputedStyle($(".code-fold svg")).transitionProperty !== "transform") issues.push("rotation");
                }
                scrollTo(0, 0);
                await frame();
                if (page.style.minHeight) issues.push("retained space");
                return issues;
                """#, arguments: ["left": left, "right": right], in: nil, contentWorld: .page)
            XCTAssertEqual(issues as? [String], [], pose)
        }
    }

    @MainActor func testCodeLanguagePickerFitsCurrentLabel() async throws {
        let web = try await loadOfflineReader()
        defer { web.removeFromSuperview() }
        let issues = try await web.callAsyncJavaScript(#"""
            const issues = [];
            const box = node => node.getBoundingClientRect();
            for (const width of [260, 345, 620]) {
                for (const language of ["go", "js", "auto", "plaintext", "custom-long-language-name"]) {
                    const source = "~~~" + language + "\nexample\n~~~";
                    showManuscript("Code", [{key:"body",source,editable:true}], false);
                    const block = document.querySelector(".code-section");
                    block.style.width = width + "px";
                    const picker = block.querySelector("select");
                    const text = block.querySelector(".code-language span");
                    const arrow = block.querySelector(".code-language svg");
                    picker.focus();
                    const style = getComputedStyle(picker);
                    const problem = reason => issues.push(width + "/" + language + " " + reason);
                    if (text.textContent !== picker.selectedOptions[0].textContent) problem("wrong label");
                    if (style.outlineStyle !== "none" || style.boxShadow !== "none") problem("focus ring");
                    if (Math.abs(box(arrow).left - box(text).right - 4) > 0.5) problem("gap");
                    if (box(picker).height < 44 || box(picker).width < 44 ||
                        box(picker).left > box(text).left || box(picker).right < box(arrow).right)
                        problem("tap area");
                    if (box(arrow).right > box(block).right || block.scrollWidth > block.clientWidth + 1)
                        problem("overflow");
                    if (language === "go" && box(picker).width > 65) problem("short label");
                }
            }
            return issues;
            """#, arguments: [:], in: nil, contentWorld: .page)
        XCTAssertEqual(issues as? [String], [])
    }

    @MainActor func testCodeOptionsToggleLineNumbersWithoutChangingCode() async throws {
        let messages = CodeMessages()
        let web = try await loadOfflineReader(messages: messages)
        defer { web.removeFromSuperview() }
        let result = try await web.callAsyncJavaScript(#"""
            const issues = [];
            const show = (source, locked = false) =>
                showManuscript("Code", [{key:"body",source,editable:true}], locked);
            const $ = selector => document.querySelector(".code-section " + selector);
            const gutter = () => parseFloat(getComputedStyle($("pre code")).paddingLeft);
            const open = (index = 0) => {
                const button = document.querySelectorAll('.code-tools button[aria-haspopup="menu"]')[index];
                button.click();
                return Number(button.dataset.menuId);
            };
            const toggle = async () => {
                const id = open();
                applyManuscriptCodeOption(id, "lineNumbers");
                applyManuscriptCodeOption(id, "lineNumbers");
                await new Promise(requestAnimationFrame);
            };
            const old = '~~~go nomi={"wrap":true,"future":7}\nvar n = 1\n\nvar j = 2\n~~~';
            show(old);
            if (!gutter()) issues.push("default");
            await toggle();
            if (gutter() || !document.querySelector(".code-section[data-wrap]")) issues.push("hide");
            if (getComputedStyle($("[data-code-line]"), "::before").content !== "none") issues.push("counter");
            $(".code-tools > button:last-child").click();
            await toggle();
            if (!gutter()) issues.push("restore");
            show(old, true);
            await toggle();
            if (gutter()) issues.push("locked");
            show('~~~go nomi={"wrap":true}\nfirst\n~~~\n\n~~~js\nsecond\n~~~', true);
            const stale = open();
            const current = open(1);
            applyManuscriptCodeOption(stale, "wrap");
            applyManuscriptCodeOption(current, "lineNumbers");
            await new Promise(requestAnimationFrame);
            const [first, second] = document.querySelectorAll(".code-section");
            if (!first.hasAttribute("data-wrap") || first.dataset.lineNumbers !== "true" ||
                second.dataset.lineNumbers !== "false") issues.push("wrong block");
            const pending = open();
            show("~~~js\nreplacement\n~~~");
            applyManuscriptCodeOption(pending, "wrap");
            if (document.querySelector(".code-section[data-wrap]")) issues.push("stale menu");
            return issues;
            """#, arguments: [:], in: nil, contentWorld: .page)
        XCTAssertEqual(result as? [String], [])
        let code = "var n = 1\n\nvar j = 2"
        XCTAssertEqual(messages.copies, [code])
        XCTAssertEqual(messages.updates, [
            "~~~go nomi={\"wrap\":true,\"future\":7,\"lineNumbers\":false}\n" + code + "\n~~~",
            "~~~go nomi={\"wrap\":true,\"future\":7}\n" + code + "\n~~~"
        ])
    }

    @MainActor func testCodeToolbarPreservesSourceAndCopiesLiveLines() async throws {
        let messages = CodeMessages()
        let web = try await loadOfflineReader(messages: messages)
        defer { web.removeFromSuperview() }
        let result = try await web.callAsyncJavaScript(#"""
            const issues = [];
            const show = (source, locked = false) =>
                showManuscript("Code", [{key:"body",source,editable:true}], locked);
            const $ = selector => document.querySelector(".code-section " + selector);
            const choose = language => {
                $("select").value = language;
                $("select").dispatchEvent(new Event("change", {bubbles:true}));
            };
            const keyword = () => [...CSS.highlights.get("code-keyword") ?? []].map(r => r.toString());
            const text = 'const n = 42;\n\n// ' + 'example '.repeat(12);
            const source = '~~~~js extra nomi={"height":140,"future":7}\n' + text + '\n~~~~\n\nAfter';
            show(source);
            if ($("select").value !== "javascript" || !keyword().includes("const")) issues.push("highlight");
            const height = $("pre").offsetHeight;
            $('.code-tools button[aria-haspopup="menu"]').click();
            applyManuscriptCodeOption(Number($('.code-tools button[aria-haspopup="menu"]').dataset.menuId), "wrap");
            if ($("pre").offsetHeight <= height || $("pre").scrollWidth > $("pre").clientWidth+1) issues.push("wrap");
            choose("plaintext");
            if (keyword().length) issues.push("plain");
            choose("javascript");
            const caption = $("input");
            const en = document.documentElement.lang === "en";
            if (caption.value || caption.placeholder !== (en ? "Code block" : "代码块") ||
                !caption.getAttribute("aria-label")) issues.push("empty caption");
            const idle = getComputedStyle(caption).color;
            caption.focus();
            await new Promise(resolve => requestAnimationFrame(resolve));
            if (caption.placeholder !== (en ? "Please enter the code block name" : "请输入代码块名称") ||
                getComputedStyle(caption).color === idle) issues.push("caption hint");
            const style = getComputedStyle(caption);
            if (style.outlineStyle !== "none" || style.boxShadow !== "none" || style.caretColor !== style.color)
                issues.push("caption focus style");
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(caption,"示例");
            caption.dispatchEvent(new Event("input",{bubbles:true}));
            if (document.activeElement !== $("input") || $("input").value !== "示例" ||
                getComputedStyle(caption).color !== idle) issues.push("caption");
            caption.blur();
            const first = $("[data-code-line]");
            focusManuscriptAt("body", Number(first.dataset.start) + first.textContent.indexOf("42") + 2);
            document.execCommand("insertText",false,"0");
            $(".code-tools > button:last-child").click();
            $("button[aria-expanded]").click();
            if (!$("pre").hidden) issues.push("collapse");
            $(".code-tools > button:last-child").click();
            show("> ~~~py\r\n> print(1)\r\n> ~~~");
            $('.code-tools button[aria-haspopup="menu"]').click();
            applyManuscriptCodeOption(Number($('.code-tools button[aria-haspopup="menu"]').dataset.menuId), "wrap");
            show("    foo\n    bar");
            $("button[aria-expanded]").click();
            show("~~~unlisted\nraw\n~~~",true);
            if (!$("input").readOnly || $("input").placeholder !== (en ? "Code block" : "代码块") ||
                $("select").value !== "unlisted") issues.push("locked");
            $("button[aria-expanded]").click();
            $(".code-tools > button:last-child").click();
            await new Promise(requestAnimationFrame);
            if (!$("pre").hidden) issues.push("local fold");
            revealSearchMatch(0, "raw", ["raw"], false);
            if ($("pre").hidden) issues.push("search reveal");
            show("```auto\nfunction twice(x) { return x * 2; }\n```");
            if ($("select").value !== "" || !keyword().length) issues.push("auto");
            return issues;
            """#, arguments: [:], in: nil, contentWorld: .page)
        XCTAssertEqual(result as? [String], [])
        let code = "const n = 420;\n\n// " + String(repeating: "example ", count: 12)
        XCTAssertEqual(messages.copies, [code, code, "raw"])
        XCTAssertEqual(messages.updates.count, 7)
        XCTAssertEqual(messages.updates.dropFirst(4).first,
                       "~~~~javascript extra nomi={\"height\":140,\"future\":7,\"wrap\":true,\"caption\":\"示例\",\"collapsed\":true}\n" + code + "\n~~~~\n\nAfter")
        XCTAssertEqual(messages.updates.suffix(2), ["> ~~~py nomi={\"wrap\":true}\r\n> print(1)\r\n> ~~~",
                                                  "```auto nomi={\"collapsed\":true}\nfoo\nbar\n```"])
    }

    @MainActor func testTapCodeLinePreservesViewportAndSourcePosition() async throws {
        let web = try await loadOfflineReader()
        defer { web.removeFromSuperview() }
        web.frame = try XCTUnwrap(web.superview).bounds
        let result = try await web.callAsyncJavaScript(#"""
            const errors = [];
            const intro = "A paragraph before the sample.\n\n".repeat(36);
            const outro = "\n\nA paragraph after the sample.".repeat(30);
            const lines = Array.from({length: 26}, (_, i) => "line" + i + " = " + "x".repeat(96));
            const code = lines.join("\n");
            const needle = "line18";
            for (const [name, sample, selector] of [
                ["paragraph", "Ordinary " + needle, "p"],
                ["ordered", "1. First\n2. " + needle, "ol li"],
                ["bullet", "- First\n- " + needle, "ul li"],
                ["nested", "1. Parent\n   - " + needle, "ol ul li"],
                ["task", "- [ ] " + needle, ".task-list-item"],
                ["checked", "- [x] " + needle, ".task-list-item"],
                ["quote", "> " + needle, "blockquote"],
                ["heading", "## " + needle, "h2"],
                ["bold", "**" + needle + "**", "strong"],
                ["italic", "*" + needle + "*", "em"],
                ["underline", "<u>" + needle + "</u>", "u"],
                ["strike", "~~" + needle + "~~", "del"],
                ["mixed", "**Bold** then *" + needle + "* and plain", "em"],
                ["inline code", "`" + needle + "`", "code"],
                ["padded code", "`` " + needle + "`name ``", "code"],
                ["cell", "| Name | Cost |\n| --- | --- |\n| " + needle + " | Five |", "td"],
                ["fenced", "```js\n" + code + "\n```", "pre"],
                ["wrapped", '```js nomi={"wrap":true}\nconst message = "' + "x".repeat(110) + needle + '";\n```', "pre"],
                ["quoted", "> ~~~~plain\n> " + lines.join("\n> ") + "\n> ~~~~", "pre"],
                ["indented", "    " + lines.join("\n    "), "pre"]
            ]) {
                const source = intro + sample + outro;
                showManuscript("Test", [{key:"body", source, editable:true}], false);
                const block = [...document.querySelectorAll("article " + selector)].find(el => el.textContent.includes(needle));
                if (!block) { errors.push(name + " not rendered as " + selector); continue; }
                const walk = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
                let node;
                while ((node = walk.nextNode()) && !node.data.includes(needle)) {}
                const r = document.createRange();
                const offset = node.data.indexOf(needle) + 2;
                r.setStart(node, offset); r.setEnd(node, offset + 1);
                for (let i = 0; i < 6; i++) {
                    window.scrollBy(0, r.getBoundingClientRect().top - 75);
                    await new Promise(resolve => setTimeout(resolve, 60));
                    if (Math.abs(r.getBoundingClientRect().top-75) < 2) break;
                }
                const box = r.getBoundingClientRect(), oldY = scrollY, height = block.offsetHeight;
                const nextY = () => document.querySelector("article > p:last-child").getBoundingClientRect().top;
                const following = nextY();
                const x = box.left + 0.1, y = box.top + box.height / 2;
                const hit = document.elementFromPoint(x,y);
                if (!hit) { errors.push(name+" no hit "+[x,y,scrollY, innerWidth,innerHeight]); continue; }
                hit.dispatchEvent(new MouseEvent("click",{clientX:x,clientY:y,bubbles:true}));
                await new Promise(requestAnimationFrame);
                const caret = manuscriptInputBounds(), selection = manuscriptSelection();
                const rows = manuscriptKeyboardLines();
                if (!rows || rows[2] <= rows[1] || rows[2] - rows[1] > 70)
                    errors.push(name + " missing next visual line " + rows);
                if (Math.abs(nextY() - following) > 1) errors.push(name + " shifted following lines on focus by " + (nextY() - following));
                const expected = source.indexOf(needle) + 2;
                if (selection?.location !== expected || Math.abs(scrollY-oldY)>1 ||
                    !caret || Math.abs(caret[0]-box.top)>2 || Math.abs(block.offsetHeight-height)>1)
                    errors.push([name, selection?.location, expected, oldY, scrollY, box.top, caret, height, block.offsetHeight].join(" "));
                document.execCommand("insertText",false,"!");
                if (manuscriptSelection()?.source !== source.slice(0,expected)+"!"+source.slice(expected)) errors.push(name + " save");
                endManuscriptEditing();
                if (Math.abs(scrollY-oldY)>1 || Math.abs(nextY() - following)>1) errors.push(name + " shifted on blur");
            }
            // A horizontally scrolled block keeps its horizontal position
            // and maps a tap on an empty line to that line's source offset.
            const emptySource = "```js\r\n" + "x".repeat(220) + "\r\n\r\nlast\r\n```";
            showManuscript("Test", [{key:"body", source:emptySource, editable:true}], false);
            scrollTo(0,0);
            const pre = document.querySelector("pre");
            pre.scrollLeft = 150;
            const left = pre.scrollLeft, rows = pre.querySelectorAll("[data-code-line]");
            const edge = pre.getBoundingClientRect(), first = rows[0].getBoundingClientRect();
            const px = edge.x + 65, py = first.top + first.height / 2;
            const hitOffset = document.caretRangeFromPoint(px,py).startOffset;
            rows[0].dispatchEvent(new MouseEvent("click",{bubbles:true, clientX:px, clientY:py}));
            if (pre.scrollLeft !== left || manuscriptSelection()?.location !== emptySource.indexOf("x") + hitOffset)
                errors.push("horizontal scroll " + [left,pre.scrollLeft]);
            endManuscriptEditing();
            const blankRow = document.querySelectorAll("[data-code-line]")[1];
            const blank = blankRow.getBoundingClientRect();
            blankRow.closest("pre").dispatchEvent(new MouseEvent("click",{bubbles:true, clientX:edge.x+50, clientY:blank.top+blank.height/2}));
            document.execCommand("insertText",false,"Q");
            if (manuscriptSelection()?.source !== emptySource.replace("\r\n\r\n","\r\nQ\r\n"))
                errors.push("horizontal scroll and blank row " + [left,pre.scrollLeft,manuscriptSelection()?.location]);
            endManuscriptEditing();
            for (const [sample, expected] of [["```js\n```", "```js\nQ\n```"], ["> ~~~\n> ~~~", "> ~~~\n> Q\n> ~~~"]]) {
                showManuscript("Test", [{key:"body", source:sample, editable:true}], false);
                const blank = document.querySelector("[data-code-line]");
                focusManuscriptAt("body", Number(blank.dataset.start));
                document.execCommand("insertText",false,"Q");
                if (manuscriptSelection()?.source !== expected) errors.push("empty fence " + sample);
                endManuscriptEditing();
            }
            for (const [sample, expected] of [
                ["> ~~~\n> alpha\n> ~~~", "> ~~~\n> al\n> pha\n> ~~~"],
                ["    alpha", "    al\n    pha"],
                ["```\r\nalpha\r\n```", "```\r\nal\r\npha\r\n```"]
            ]) {
                showManuscript("Test", [{key:"body", source:sample, editable:true}], false);
                focusManuscriptAt("body", sample.indexOf("alpha")+2);
                document.execCommand("insertLineBreak");
                if (manuscriptSelection()?.source !== expected || manuscriptSelection()?.location !== expected.indexOf("pha"))
                    errors.push("return " + JSON.stringify(manuscriptSelection()));
                endManuscriptEditing();
            }
            return errors;
            """#, arguments: [:], in: nil, contentWorld: .page)
        XCTAssertEqual(result as? [String], [])
    }

    @MainActor func testKeyboardOnlyLiftsCoveredCaret() {
        let viewport = CGRect(x: 0, y: 50, width: 360, height: 270)
        func lift(_ bottom: CGFloat, next: CGFloat) -> CGFloat {
            ManuscriptPreview.Commands.keyboardLift(
                caret: CGRect(x: 10, y: bottom - 18, width: 2, height: 18),
                nextBottom: next, viewport: viewport)
        }
        XCTAssertEqual(lift(320, next: 352), 0)
        XCTAssertEqual(lift(321, next: 353), 37)
        XCTAssertEqual(lift(512, next: 512), 196)
        XCTAssertEqual(lift(512, next: 1024), 250)
    }

    @MainActor func testKeyboardPreservesReadingOffsetAcrossScrollOwners() async throws {
        let scene = try await activeScene()
        let window = UIWindow(windowScene: scene)
        let previous = scene.keyWindow
        defer { window.isHidden = true; previous?.makeKey() }
        let controller = UIViewController()
        window.rootViewController = controller
        window.makeKeyAndVisible()
        controller.view.layoutIfNeeded()
        let scroll = UIScrollView(frame: controller.view.bounds)
        scroll.contentInsetAdjustmentBehavior = .never
        controller.view.addSubview(scroll)
        scroll.contentSize = CGSize(width: scroll.bounds.width, height: 3000)
        let embedded = UITextView(frame: CGRect(origin: CGPoint(x: 0, y: 240), size: scroll.contentSize))
        embedded.isScrollEnabled = false
        scroll.addSubview(embedded)
        let commands = ManuscriptPreview.Commands()
        let dock = scroll.bounds.height * 0.54
        scroll.contentOffset.y = 420 + 1 / window.screen.scale
        let precise = scroll.contentOffset.y
        commands.rememberReadingPosition(in: scroll, webOffset: 420)
        scroll.contentOffset.y += 120
        commands.restoreReadingPosition()
        XCTAssertEqual(scroll.contentOffset.y, precise, accuracy: 0.01)
        commands.endFocusTransition()
        commands.rememberReadingPosition(in: scroll, webOffset: 380)
        commands.restoreReadingPosition()
        XCTAssertEqual(scroll.contentOffset.y, 380, accuracy: 0.01)
        commands.endFocusTransition()
        for editor in [scroll, embedded] {
            for row in [dock - 65, dock + 90] {
                embedded.contentOffset = .zero
                scroll.contentOffset.y = 420
                let caret = editor.convert(CGRect(x: 10, y: row, width: 2, height: 16), from: window)
                commands.rememberReadingPosition(in: editor)
                scroll.contentOffset.y += 130 // UIKit has already panned the focused view.
                if editor === embedded {
                    embedded.contentOffset.y = 177 // A full-height, non-scrolling editor can pan too.
                    XCTAssertEqual(embedded.contentOffset.y, 0, accuracy: 0.1)
                }
                commands.restoreReadingPosition()
                XCTAssertEqual(editor.convert(caret, to: window).minY, row, accuracy: 0.1)
                commands.endFocusTransition()
                scroll.contentOffset.y += 18
                let manual = scroll.contentOffset.y
                commands.rememberKeyboardPosition()
                scroll.contentOffset.y -= 100
                commands.restoreReadingPosition()
                XCTAssertEqual(scroll.contentOffset.y, manual, accuracy: 0.1)
                commands.endFocusTransition()
            }
        }
    }

    @MainActor func testKeyboardDismissalRetainsManuallyScrolledEnd() async throws {
        let scene = try await activeScene()
        let window = UIWindow(windowScene: scene)
        let controller = UIViewController()
        window.rootViewController = controller
        let previous = scene.keyWindow
        window.makeKeyAndVisible()
        defer { window.isHidden = true; previous?.makeKey() }
        let scroll = UIScrollView(frame: CGRect(x: 0, y: 0, width: 350, height: 640))
        controller.view.addSubview(scroll)
        scroll.contentSize = CGSize(width: 350, height: 1600)
        let commands = ManuscriptPreview.Commands()
        commands.rememberReadingPosition(in: scroll)
        commands.endFocusTransition()
        scroll.contentOffset.y = 1200
        commands.prepareToHideKeyboard()
        XCTAssertEqual(commands.retainedBottom, 240)
        scroll.contentSize.height += commands.retainedBottom
        commands.prepareToHideKeyboard()
        XCTAssertEqual(commands.retainedBottom, 240)
        commands.endFocusTransition()
        commands.rememberReadingPosition(in: scroll)
        commands.endFocusTransition()
        scroll.contentOffset.y = 300
        commands.prepareToHideKeyboard()
        XCTAssertEqual(commands.retainedBottom, 0)
        commands.endFocusTransition()
    }

    @MainActor func testKeyboardRevealsWrappedCaretAndNextLine() async throws {
        let web = try await loadOfflineReader()
        defer { web.removeFromSuperview() }
        web.frame.size = CGSize(width: 320, height: 260)
        _ = try await web.evaluateJavaScript("""
            const source = "前文。\\n\\n".repeat(40) + "可以把它换成自己的配方来源。".repeat(12);
            window.showManuscript("标题", [{key:"a", editable:true, source}], false);
            document.querySelector("#page").style.setProperty("--bottom","110px");
            window.focusManuscriptAt("a", source.length - 60);
            window.scrollBy(0, window.manuscriptInputBounds()[1] - 235);
            true
            """)
        // Wait for WebKit to publish the scrolled page size and offset to UIKit,
        // as it does before the editor's keyboardDidShow callback.
        for _ in 0..<40 {
            let offset = try await web.evaluateJavaScript("window.scrollY") as? CGFloat
            if let offset, offset > 0, abs(web.scrollView.contentOffset.y - offset) <= 1 { break }
            try await Task.sleep(for: .milliseconds(50))
        }
        let before = try await web.evaluateJavaScript("window.manuscriptInputBounds()[1]") as? CGFloat
        XCTAssertGreaterThan(try XCTUnwrap(before), 200)
        let commands = ManuscriptPreview.Commands()
        commands.rememberReadingPosition(in: web.scrollView)
        let offset = web.scrollView.contentOffset
        web.scrollView.contentOffset.y += 80
        commands.restoreReadingPosition()
        XCTAssertEqual(web.scrollView.contentOffset.y, offset.y, accuracy: 0.1)
        let after = try await web.evaluateJavaScript("window.manuscriptInputBounds()[1]") as? CGFloat
        XCTAssertEqual(try XCTUnwrap(after), try XCTUnwrap(before), accuracy: 1)
        commands.web = web
        commands.rememberKeyboardPosition()
        let top = web.convert(CGPoint(x: 0, y: 120), to: web.window).y
        commands.revealCoveredCaret(above: top, final: true)
        var rows: [CGFloat] = []
        for _ in 0..<40 {
            try await Task.sleep(for: .milliseconds(50))
            let bounds = try await web.evaluateJavaScript("window.manuscriptKeyboardLines().map(y => y - scrollY)")
            rows = try XCTUnwrap(bounds as? [CGFloat])
            if abs(rows[2] - 116) <= 1 { break }
        }
        XCTAssertEqual(rows[2], 116, accuracy: 1)
        XCTAssertGreaterThan(rows[2] - rows[1], 15)
        XCTAssertLessThan(rows[2] - rows[1], 30)
    }

    @MainActor func testTypingAfterFinalInlineMarkupStaysOnItsLine() async throws {
        let web = try await loadOfflineReader()
        defer { web.removeFromSuperview() }
        for suffix in ["[手册](https://example.org)", "**重点**", "`参数`"] {
            let source = "请查看" + suffix
            let result = try await web.callAsyncJavaScript("""
                window.showManuscript("标题", [{key:"a", source, editable:true}], false);
                const p = document.querySelector("article p");
                const height = p.offsetHeight;
                window.focusManuscriptEnd();
                const empty = document.activeElement.getBoundingClientRect();
                const caretLine = p.offsetHeight === height && empty.width >= 1 && empty.height > 10;
                document.execCommand("insertText", false, "。");
                const lastGlyph = p.querySelector("a,strong,code").getBoundingClientRect();
                const typed = document.activeElement.getBoundingClientRect();
                return [caretLine, document.activeElement.parentElement === p, p.offsetHeight === height,
                        typed.top < lastGlyph.bottom && typed.bottom > lastGlyph.top,
                        window.manuscriptSelection()?.source === source + "。"];
                """, arguments: ["source": source], in: nil, contentWorld: .page)
            XCTAssertEqual(result as? [Bool], Array(repeating: true, count: 5), suffix)
        }
    }

    @MainActor func testTableAppearanceAndEditingGeometry() async throws {
        let web = try await loadOfflineReader()
        defer { web.removeFromSuperview() }
        let failures = try await web.callAsyncJavaScript(#"""
            const issues = [];
            const source = "| 项目 | 数量 |\n| --- | ---: |\n| Tea | 2 |\n| Coffee | 3 |";
            const show = (text, locked = false) =>
              showManuscript("Table", [{key:"body",source:text,editable:true}],locked);
            const box = node => node.getBoundingClientRect();
            const table = () => document.querySelector("article table");
            const cell = (r,c) => table().rows[r].cells[c];
            for (const locked of [true,false]) {
              show(source,locked);
              const article = box(document.querySelector("article"));
              const grid = box(table());
              if (Math.abs(grid.left-article.left)>1 || Math.abs(grid.right-article.right)>1 ||
                  Math.abs(box(cell(0,0)).width-box(cell(0,1)).width)>1) issues.push("width");
              const style = getComputedStyle(cell(1,0));
              if (style.paddingTop !== "11px" || style.paddingLeft !== "15px" ||
                  box(cell(1,0)).height < 45 || getComputedStyle(cell(1,1)).textAlign !== "right")
                issues.push("spacing or alignment");
              if (getComputedStyle(table()).borderRadius !== "8px" ||
                  getComputedStyle(cell(0,0)).borderTopLeftRadius !== "7px" ||
                  getComputedStyle(cell(2,1)).borderBottomWidth !== "0px" ||
                  getComputedStyle(cell(2,1)).borderRightWidth !== "0px" ||
                  style.borderRightWidth !== "1px" || style.borderBottomWidth !== "1px")
                issues.push("seams");
            }
            const before = box(table());
            const y = box(cell(1,0).firstElementChild).top;
            focusManuscriptAt("body",source.indexOf("Tea"));
            if (Math.abs(box(table()).height-before.height)>1 ||
                Math.abs(box(document.activeElement).top-y)>1) issues.push("focus jump");
            for (const button of table().querySelectorAll(".table-handle")) {
              const rect = box(button);
              if (document.elementFromPoint(rect.left+rect.width/2,rect.top+rect.height/2) !== button)
                issues.push("clipped " + button.className);
            }
            show("<!-- nomi-table-widths: [120,140] -->\n" + source);
            if (Math.abs(box(cell(0,0)).width-120)>1 || Math.abs(box(cell(0,1)).width-140)>1)
              issues.push("fixed widths");
            show(source);
            document.documentElement.style.fontSize = "34px";
            if (box(cell(1,0)).height <= 46 || box(table()).width <= before.width || window.scrollX)
              issues.push("dynamic type");
            return issues;
            """#, arguments: [:], in: nil, contentWorld: .page)
        XCTAssertEqual(failures as? [String], [])
    }

    @MainActor func testTableHeadersRoundTripWithWidthsAndLiveSelection() async throws {
        let web = try await loadOfflineReader()
        defer { web.removeFromSuperview() }
        let failures = try await web.callAsyncJavaScript(#"""
            const issues = [];
            const show = (source, locked = false) => showManuscript("Table", [{key:"body",source,editable:true}], locked);
            const prefix = mode => mode === "row" ? "" : "<!-- nomi-table-headers: " + mode + " -->\n";
            const widths = "<!-- nomi-table-widths: [160,null] -->\n";
            const grid = "| 项目 | 值 |\n| :--- | ---: |\n| 甲\\|乙 | Text |";
            const before = "🌱 \\(a\\)\n\n";
            const source = mode => before + prefix(mode) + widths + grid + "\n\n" + grid;
            const table = () => document.querySelector("article table");
            const saved = () => manuscriptSelection()?.source ?? "";
            function check(mode) {
              const first = table();
              const strong = [...first.querySelectorAll("th,td")].map(cell => Number(getComputedStyle(cell).fontWeight) >= 600);
              const left = ["column","both"].includes(mode), top = ["row","both"].includes(mode);
              if (strong.join() !== [top || left, top, left, false].join()) issues.push(mode + " styles " + strong);
              if (document.querySelector("article").innerText.includes("nomi-table") ||
                  Math.abs(first.rows[0].cells[0].getBoundingClientRect().width - 160) > 1 ||
                  document.querySelectorAll("article table")[1]?.dataset.headers !== "row") issues.push(mode + " layout");
            }
            for (const mode of ["row","both","column","none"]) {
              show(source(mode), true);
              check(mode);
            }
            show(source("row"));
            focusManuscriptAt("body",source("row").indexOf("Text")+1);
            document.execCommand("insertText",false,"!");
            const field = document.activeElement;
            for (const [axis,mode] of [["Column","both"],["Row","column"],["Column","none"],["Row","row"]]) {
              manuscriptTableAction("header" + axis);
              check(mode);
              const expected = source(mode).replace("Text","T!ext");
              if (document.activeElement !== field || saved() !== expected || manuscriptSelection()?.location !== expected.indexOf("!ext")+1)
                issues.push(mode + " changed cell or selection " + saved());
            }
            manuscriptTableAction("headerColumn");
            document.execCommand("insertText",false,"?");
            document.querySelectorAll("article table")[1].rows[1].cells[1].click();
            const edited = source("both").replace("Text","T!?ext");
            if (saved() !== edited || manuscriptSelection()?.location !== edited.lastIndexOf("Text")+4)
              issues.push("next table offset " + saved());
            const crlf = source("both").replaceAll("\n","\r\n");
            show(crlf);
            focusManuscriptAt("body",crlf.indexOf("Text"));
            manuscriptTableAction("headerRow");
            if (saved() !== crlf.replace("both","column")) issues.push("CRLF");
            const grip = document.querySelector(".table-handle.column");
            grip.click();
            applyManuscriptTableAction(Number(grip.dataset.menuId),"column","before");
            if (!saved().includes("headers: column -->\r\n<!-- nomi-table-widths: [160,null,null]")) issues.push("insert");
            const transfer = new DataTransfer();
            transfer.setData("text/plain","Tea\tCoffee");
            document.activeElement.dispatchEvent(new ClipboardEvent("paste",{clipboardData:transfer,bubbles:true,cancelable:true}));
            if (!saved().includes("headers: column") || !saved().includes("Coffee")) issues.push("paste");
            manuscriptTableAction("convert");
            if (saved().includes("nomi-table")) issues.push("convert");
            for (const literal of [prefix("column")+"\n"+grid,prefix("bad")+grid,"~~~\n"+prefix("none")+grid+"\n~~~"]) {
              show(literal);
              if (!document.querySelector("article").innerText.includes("nomi-table")) issues.push("lost literal");
            }
            return issues;
            """#, arguments: [:], in: nil, contentWorld: .page)
        XCTAssertEqual(failures as? [String], [])
    }

    @MainActor func testDesktopTableWidthsAndSourceRanges() async throws {
        let web = try await loadOfflineReader()
        defer { web.removeFromSuperview() }
        let failures = try await web.callAsyncJavaScript(#"""
            const issues = [];
            const prefix = "<!-- nomi-table-widths: [316,null,null] -->";
            const grid = "| A | B | C |\n| --- | --- | --- |\n| $V$ | Text | 1 |";
            const show = (source, locked = false) => showManuscript("Table", [{key:"body",source,editable:true}], locked);
            const widths = () => [...document.querySelectorAll("th")].map(el => el.getBoundingClientRect().width);
            const article = () => document.querySelector("article").innerText;
            const source = "前文 🌱 \\(a\\)\n\n" + prefix + "\n" + grid + "\n\n后文";
            for (const locked of [true,false]) {
              show(source, locked);
              const [a,b,c] = widths();
              if (article().includes("nomi-table") || Math.abs(a-316)>1 || Math.abs(b-c)>1 || !b)
                issues.push("layout " + widths() + " " + article());
            }
            focusManuscriptAt("body",source.indexOf("Text")+4);
            document.execCommand("insertText",false,"!");
            const saved = () => manuscriptSelection()?.source ?? "";
            if (saved() !== source.replace("Text","Text!")) issues.push("cell offset " + saved());
            function column(action) {
              const handle = document.querySelector(".table-handle.column");
              handle.click();
              applyManuscriptTableAction(Number(handle.dataset.menuId),"column",action);
            }
            column("before");
            if (!saved().includes("[316,null,null,null]")) issues.push("insert " + saved());
            column("delete");
            if (!saved().includes(prefix)) issues.push("delete " + saved());
            manuscriptTableAction("convert");
            if (saved().includes("nomi-table") || !saved().includes("V\tText!")) issues.push("convert " + saved());
            show(source);
            focusManuscriptAt("body",source.indexOf("A"));
            manuscriptTableAction("delete");
            if (saved().includes("nomi-table") || !saved().endsWith("后文")) issues.push("whole delete " + saved());
            show(source);
            focusManuscriptAt("body",source.indexOf("A"));
            const grip = document.querySelector(".table-handle.column");
            const here = grip.getBoundingClientRect();
            const target = document.querySelectorAll("th")[1].getBoundingClientRect();
            for (const [type,x] of [["pointerdown",here.x+3],["pointermove",target.x+4],["pointerup",target.x+4]])
              grip.dispatchEvent(new PointerEvent(type,{pointerId:1,isPrimary:true,clientX:x,clientY:here.y+3,bubbles:true}));
            const moved = saved();
            if (!moved.includes("[null,316,null]") || !moved.includes("| B | A | C |")) issues.push("move " + moved);
            show(moved);
            if (Math.abs(widths()[1]-316)>1) issues.push("reopen " + widths());
            focusManuscriptAt("body",moved.indexOf("Text"));
            const transfer = new DataTransfer();
            transfer.setData("text/plain","a\tb\tc\td");
            document.activeElement.dispatchEvent(new ClipboardEvent("paste",{clipboardData:transfer,bubbles:true,cancelable:true}));
            if (!saved().includes("[null,316,null,null]")) issues.push("paste " + saved());
            show(prefix + "\r\n" + grid.replaceAll("\n","\r\n"));
            if (Math.abs(widths()[0]-316)>1) issues.push("CRLF");
            for (const literal of [prefix+"\n\n"+grid, prefix+"\ntext", "~~~\n"+prefix+"\n"+grid+"\n~~~",
                prefix.replace("316","999999")+"\n"+grid]) {
              show(literal);
              if (!article().includes("nomi-table")) issues.push("lost literal");
            }
            return issues;
            """#, arguments: [:], in: nil, contentWorld: .page)
        XCTAssertEqual(failures as? [String], [])
    }

    @MainActor func testTableNavigationSelectionReorderAndConversion() async throws {
        let web = try await loadOfflineReader()
        defer { web.removeFromSuperview() }
        let checks = try await web.callAsyncJavaScript(#"""
            const source = "前置\n\n| A | B |\n| :--- | ---: |\n| 甲\\|乙 | 丁 |\n\n后文";
            const show = () => {
              showManuscript("表格", [{key:"body", source, editable:true}], false);
              focusManuscriptAt("body", source.indexOf("A"));
            };
            const field = () => document.activeElement;
            const cell = () => field().closest("th,td");
            function key(key, shiftKey = false, isComposing = false) {
              return field().dispatchEvent(new KeyboardEvent("keydown", {key, shiftKey, isComposing, bubbles:true, cancelable:true}));
            }
            show();
            const ime = key("Enter", false, true) && cell().cellIndex === 0;
            key("Tab");
            const next = cell().cellIndex === 1;
            key("Tab", true);
            const back = cell().cellIndex === 0;
            key("Enter"); key("Enter");
            const wrapped = cell().parentElement.rowIndex === 1 && cell().cellIndex === 0;
            key("Enter"); key("Enter");
            const appended = cell().parentElement.rowIndex === 2 && cell().cellIndex === 0;
            key("Enter");
            const exited = !cell() && document.querySelector("table").rows.length === 2;
            show();
            const rowHandle = document.querySelector(".table-handle.row");
            rowHandle.click();
            const selected = document.querySelectorAll("th.table-selected").length === 2;
            const staleID = Number(rowHandle.dataset.menuId);
            const column = document.querySelector(".table-handle.column");
            column.click();
            applyManuscriptTableAction(staleID, "row", "delete");
            const stale = document.querySelector("table").rows.length === 2;
            manuscriptTableAction("headerColumn");
            const rect = column.getBoundingClientRect();
            const target = cell().nextElementSibling.getBoundingClientRect();
            for (const [type, x] of [["pointerdown",rect.x+3],["pointermove",target.x+4],["pointerup",target.x+4]]) {
              column.dispatchEvent(new PointerEvent(type,{pointerId:1,isPrimary:true,clientX:x,clientY:rect.y+4,bubbles:true}));
            }
            const moved = manuscriptSelection().source.includes("<!-- nomi-table-headers: both -->\n| B | A |\n| ---: | :--- |");
            manuscriptTableAction("convert");
            const converted = manuscriptSelection().source;
            show();
            manuscriptTableAction("delete");
            const deleted = manuscriptSelection().source;
            show();
            const transfer = new DataTransfer();
            transfer.setData("text/plain", "one\ttwo\nA|B\tC");
            field().dispatchEvent(new ClipboardEvent("paste", {clipboardData:transfer,bubbles:true,cancelable:true}));
            const pasted = manuscriptSelection().source.includes("| one | two |\n| :--- | ---: |\n| A\\|B | C |");
            key("Tab"); key("Tab");
            const literal = field().textContent === "A|B";
            document.execCommand("insertText",false,"!");
            const pipe = manuscriptSelection().source.includes("A\\|B!");
            return {ime,next,back,wrapped,appended,exited,selected,stale,moved,converted,deleted,pasted,literal,pipe};
        """#, arguments: [:], in: nil, contentWorld: .page)
        let state = try XCTUnwrap(checks as? [String: Any])
        for key in ["ime","next","back","wrapped","appended","exited","selected","stale","moved","pasted","literal","pipe"] {
            XCTAssertEqual(state[key] as? Bool, true, key)
        }
        XCTAssertEqual(state["converted"] as? String, "前置\n\nB\tA\n丁\t甲|乙\n\n后文")
        XCTAssertEqual(state["deleted"] as? String, "前置\n\n\n\n后文")
    }

    @MainActor func testPlainSpreadsheetPasteKeepsQuotedCellsTogetherWhenMoved() async throws {
        let messages = TableMessages()
        let web = try await loadOfflineReader(messages: messages)
        defer { web.removeFromSuperview() }
        let result = try await web.callAsyncJavaScript(#"""
            const source = "| Item | Notes |\n| --- | --- |\n| A | old |";
            showManuscript("Sheet", [{key:"body", source, editable:true}], false);
            focusManuscriptAt("body", source.indexOf("A"));
            const transfer = new DataTransfer();
            transfer.setData("text/plain", 'Tea\t"First line\r\ncontains ""quotes"" and |"\r\nCoffee\tGood\r\n');
            document.activeElement.dispatchEvent(new ClipboardEvent("paste", {clipboardData:transfer,bubbles:true,cancelable:true}));
            const column = document.querySelector(".table-handle.column");
            const target = document.querySelectorAll("th")[1].getBoundingClientRect();
            const here = column.getBoundingClientRect();
            for (const [type,x] of [["pointerdown", here.x+3],["pointermove", target.x+4],["pointerup",target.x+4]]) {
                column.dispatchEvent(new PointerEvent(type,{pointerId:1,isPrimary:true,clientX:x,clientY:here.y+3,bubbles:true}));
            }
            manuscriptTableAction("copy");
            const saved = manuscriptSelection().source;
            endManuscriptEditing();
            showManuscript("Sheet", [{key:"body",source:saved,editable:true}], false);
            return [...document.querySelectorAll("tr")].map(tr => [...tr.cells].map(td => td.innerText));
            """#, arguments: [:], in: nil, contentWorld: .page)
        XCTAssertEqual(result as? [[String]], [["Notes","Item"], ["First line\ncontains \"quotes\" and |","Tea"], ["Good","Coffee"]])
        XCTAssertEqual(messages.copiedText, "Notes\tItem\r\n\"First line\ncontains \"\"quotes\"\" and |\"\tTea\r\nGood\tCoffee")
    }

    @MainActor func testTableLongPressFeedbackPreviewCancelAndDrop() async throws {
        let messages = TableMessages()
        let web = try await loadOfflineReader(messages: messages)
        defer { web.removeFromSuperview() }
        web.frame = try XCTUnwrap(web.superview).bounds
        let issues = try await web.callAsyncJavaScript(#"""
            const initial = "| A | B |\n| --- | --- |\n| C | **D** |";
            const issues = [];
            const preview = () => document.querySelector(".table-drag-preview");
            const clean = () => !preview() && !document.querySelector(".table-drag-source,.table-drop-guide,.table-handle.lifted");
            for (const [axis,index] of [["row",1],["column",1],["row",0],["column",0]]) {
              const row = axis === "row";
              const swapped = row ? "| C | **D** |\n| --- | --- |\n| A | B |" : "| B | A |\n| --- | --- |\n| **D** | C |";
              const source = index ? initial : swapped;
              showManuscript("Table", [{key:"body", source, editable:true}], false);
              focusManuscriptAt("body", source.indexOf("D"));
              const handle = document.querySelector(".table-handle." + axis);
              const table = handle.closest("table");
              const cells = row ? [...table.rows[index].cells] : [...table.rows].map(tr => tr.cells[index]);
              const start = handle.getBoundingClientRect();
              const target = table.rows[1-index].cells[1-index].getBoundingClientRect();
              const x = start.x + start.width / 2, y = start.y + start.height / 2;
              const dx = target.x + target.width / 2 - x;
              const dy = target.y + target.height / 2 - y;
              function send(type, moved = false) {
                handle.dispatchEvent(new PointerEvent(type, {pointerId:1,isPrimary:true,bubbles:true,
                  clientX:x + (moved ? dx : 0), clientY:y + (moved ? dy : 0)}));
              }
              send("pointerdown");
              await new Promise(r => setTimeout(r, 420));
              const layer = preview();
              if (!layer) { issues.push(axis + " missing stationary preview"); continue; }
              const style = getComputedStyle(layer);
              if (document.querySelector(".table-drop-guide") || !layer.inert || style.pointerEvents !== "none" || !(style.opacity > 0 && style.opacity < 1)
                || style.boxShadow === "none" || layer.querySelector(".source-field,button,[contenteditable]"))
                issues.push(axis + " presentation");
              const before = layer.getBoundingClientRect();
              for (const [i,cell] of cells.entries()) {
                const original = cell.getBoundingClientRect();
                const child = layer.children[i];
                const copy = child?.getBoundingClientRect();
                const visible = cell.querySelector(".source-field") ?? cell.querySelector(".cell-content");
                if (!copy || child.innerText !== visible.innerText ||
                    Math.abs(copy.width-original.width)>1 || Math.abs(copy.height-original.height)>1 ||
                    Math.abs(copy.x-before.x-(original.x-cells[0].getBoundingClientRect().x))>1 ||
                    Math.abs(copy.y-before.y-(original.y-cells[0].getBoundingClientRect().y))>1)
                  issues.push(axis + " cell " + i);
              }
              send("pointermove", true);
              send("pointermove", true);
              const after = layer.getBoundingClientRect();
              if (Math.abs(after.x-before.x-dx)>1 || Math.abs(after.y-before.y-dy)>1 ||
                  manuscriptSelection().source !== source)
                issues.push(axis + " movement");
              const guide = document.querySelector(".table-drop-guide");
              const line = guide?.getBoundingClientRect();
              const bounds = table.getBoundingClientRect();
              if (!line || getComputedStyle(guide).pointerEvents !== "none" ||
                  Number(getComputedStyle(guide).zIndex) <= Number(style.zIndex) ||
                  (row ? Math.abs(line.y + line.height/2 - (index ? target.top : target.bottom))>1 || Math.abs(line.width-bounds.width)>1
                       : Math.abs(line.x + line.width/2 - (index ? target.left : target.right))>1 || Math.abs(line.height-bounds.height)>1))
                issues.push(axis + " insertion guide");
              send("pointercancel", true);
              if (!clean() || manuscriptSelection().source !== source) issues.push(axis + " cancellation");
              send("pointerdown");
              send("pointermove", true);
              send("pointermove");
              if (document.querySelector(".table-drop-guide") || !preview()) issues.push(axis + " return to origin");
              send("pointermove", true);
              send("pointerup", true);
              const expected = index ? swapped : initial;
              if (!clean() || manuscriptSelection().source !== expected) issues.push(axis + " drop");
              endManuscriptEditing();
            }
            return issues;
            """#, arguments: [:], in: nil, contentWorld: .page)
        XCTAssertEqual(issues as? [String], [])
        let phases = ["lift", "step", "lift", "step", "step", "step", "drop"]
        XCTAssertEqual(messages.phases, Array(repeating: phases, count: 4).flatMap { $0 })
    }

    @MainActor func testEquationSelectionEnclosesTypesetMath() async throws {
        let web = try await loadOfflineReader()
        defer { web.removeFromSuperview() }
        let failures = try await web.callAsyncJavaScript(#"""
            const latex = String.raw`p_i=\frac{e^{z_i/\tau}}{\sum_j e^{z_j/\tau}}`;
            const alignments = ["left", "center", "right"];
            const samples = ["$V$", "$$\nV\n$$", "| A |\n| --- |\n| $V$ |", "前文 $" + latex + "$ 后文", "$$" + latex + "$$",
              ...alignments.map(align => "$$\n% nomi-align: " + align + "\n" + latex + "\n$$")];
            const issues = [];
            for (const [i, source] of samples.entries()) {
              showManuscript("公式", [{key:"note", source, editable:true}], false);
              const host = document.querySelector("[data-formula],.nomi-math-block");
              const box = () => host.querySelector("math").getBoundingClientRect();
              const before = box();
              host.click();
              const after = box();
              if (Math.abs(before.x-after.x) > 0.5 || Math.abs(before.y-after.y) > 0.5) issues.push("selection moved formula " + i);
              function check(stage) {
                const math = [...host.querySelectorAll("math")].find(node => node.getBoundingClientRect().height);
                const ink = math.getBoundingClientRect();
                let paint = math;
                while (paint && getComputedStyle(paint).backgroundColor === "rgba(0, 0, 0, 0)") paint = paint.parentElement;
                const r = paint?.getBoundingClientRect();
                if (r) {
                  const pads = [ink.left-r.left,r.right-ink.right,ink.top-r.top,r.bottom-ink.bottom];
                  if (Math.min(...pads)<2 || Math.max(...pads)-Math.min(...pads)>1)
                    issues.push("uneven padding " + i + " " + stage + " " + pads);
                }
                if (r && host.matches(".nomi-math-block")) {
                  const row = host.getBoundingClientRect();
                  const expectedLeft = {left:row.left, center:(row.left+row.right-r.width)/2, right:row.right-r.width};
                  if (Math.abs(r.left - expectedLeft[host.dataset.mathAlign]) > 1 || r.width > row.width / 2)
                    issues.push("block alignment or width " + i + " " + stage);
                }
                if (!r || r.left > ink.left + 0.5 || r.right < ink.right - 0.5 ||
                    r.top > ink.top + 0.5 || r.bottom < ink.bottom - 0.5 || r.width > ink.width + 18) {
                  issues.push([i, stage, r?.height, ink.height, r?.width, ink.width].join(" "));
                }
              }
              check("selected");
              const updated = updateManuscriptEquation(i + 1, String.raw`\frac{1}{\frac{1}{x_j}}`);
              if (!updated) issues.push("missing live preview");
              check("updated");
              endManuscriptEditing();
            }
            return issues;
            """#, arguments: [:], in: nil, contentWorld: .page)
        XCTAssertEqual(failures as? [String], [])
    }

    @MainActor func testOfflineMarkdownProducesSemanticContent() async throws {
        let web = try await loadOfflineReader()
        defer { web.removeFromSuperview() }
        let markdown = """
        ## 主题 🌱
        - [x] **粗体**、*斜体*与~~旧文~~
        - [链接](https://example.com)

        | 表头 | B |
        | --- | --- |
        | 第一<br>第二 | $x^2$ |

        ```js
        const literal = '**raw**'
        ```
        """
        let value = try await web.callAsyncJavaScript("""
            window.showManuscript("测试", [{key:"", source:body, editable:true}, {key:"next",source:"子段",editable:true}], false);
            for (let i = 0; i < 40 && !document.querySelector('table'); i++) {
                await new Promise(resolve => setTimeout(resolve, 50));
            }
            return ['h2','input:checked','strong','em','del','a[href]','td br','math msup','pre code','article[data-section="1"]']
                .filter(selector => !document.querySelector(selector));
            """, arguments: ["body": markdown], in: nil, contentWorld: .page)
        XCTAssertEqual(value as? [String], [])
        let restored = try await web.callAsyncJavaScript("""
            window.focusManuscriptAt("next", 0);
            const field = document.activeElement;
            const text = document.querySelector(".source-field").firstChild;
            const selection = getSelection();
            selection.setBaseAndExtent(text, 2, text, 0);
            document.dispatchEvent(new Event("selectionchange"));
            field.blur();
            field.dispatchEvent(new CompositionEvent("compositionstart"));
            window.restoreManuscriptInput();
            const composing = document.activeElement !== field;
            field.dispatchEvent(new CompositionEvent("compositionend"));
            window.restoreManuscriptInput();
            return [composing, document.activeElement === field,
                    selection.anchorOffset === 2, selection.focusOffset === 0, selection.toString() === "子段"];
            """, arguments: [:], in: nil, contentWorld: .page)
        XCTAssertEqual(restored as? [Bool], Array(repeating: true, count: 5))
        let behavior = try await web.callAsyncJavaScript(#"""
            const source = "温度 $\\tau$ 改变分布。\n\n$$p_i=1$$\n\n- [ ] 记录结果";
            const blocks = [{key:"",source,editable:true}];
            window.showManuscript("观察",blocks,false);
            const heading = document.querySelector("#title");
            const box = document.querySelector("input");
            const first = document.querySelector("[data-formula]");
            const last = document.querySelector("li span[data-start]");
            const metrics = () => [heading, box, first].flatMap(e => {
              const r=e.getBoundingClientRect(); return [r.x,r.y,r.width,r.height];
            });
            const before = JSON.stringify(metrics());
            last.click();
            const field = document.querySelector(".source-field");
            const steady = before === JSON.stringify(metrics()) && field?.textContent === "记录结果";
            field.textContent = "记录新结果";
            field.dispatchEvent(new Event("input", {bubbles:true}));
            first.click();
            const correctLatex = first.hasAttribute("data-active-equation") && first.querySelector("math") && !first.hidden;
            window.updateManuscriptEquation(1, "T");
            const changed = window.manuscriptSelection().source;
            window.endManuscriptEditing();
            window.showManuscript("观察",[{...blocks[0],source:changed}],true);
            document.querySelector("[data-formula]").click();
            return [steady, correctLatex, changed === source.replace("\\tau","T").replace("记录结果","记录新结果"),
              document.querySelectorAll("math").length === 2, !document.querySelector(".source-field")];
            """#, arguments: [:], in: nil, contentWorld: .page)
        XCTAssertEqual(behavior as? [Bool], Array(repeating: true, count: 5))
        let softBreak = try await web.callAsyncJavaScript(#"""
            const source = "- 滤杯、滤纸和分享壶\n  手冲壶与电子秤\n  - 先将电子秤归零";
            window.showManuscript("手冲", [{key:"list", source, editable:true}], false);
            const runs = [...document.querySelectorAll("li span[data-start]")];
            const tap = runs.find(run => run.textContent === "手冲壶与电子秤");
            if (!tap) return [];
            const glyphTop = el => {
              const range = document.createRange();
              range.setStart(el.firstChild, 0);
              range.setEnd(el.firstChild, 1);
              return range.getBoundingClientRect().top + scrollY;
            };
            const before = glyphTop(tap);
            getSelection().setBaseAndExtent(tap.firstChild, 0, tap.firstChild, 3);
            tap.click();
            const field = document.querySelector(".source-field");
            const selected = window.manuscriptSelection();
            if (!field || !selected) return [];
            const shift = glyphTop(field) - before;
            document.execCommand("insertText", false, "细口壶");
            const edited = window.manuscriptSelection().source;
            return [shift, selected.location === source.indexOf("手冲壶"), selected.length === 3,
              edited === source.replace("手冲壶", "细口壶")];
            """#, arguments: [:], in: nil, contentWorld: .page)
        let softBreakMetrics = try XCTUnwrap(softBreak as? [NSNumber])
        XCTAssertEqual(softBreakMetrics.count, 4)
        XCTAssertEqual(try XCTUnwrap(softBreakMetrics.first).doubleValue, 0, accuracy: 0.5, "Selected list text moved vertically")
        XCTAssertTrue(softBreakMetrics.dropFirst().allSatisfy(\.boolValue))
        let panel = try await web.callAsyncJavaScript(#"""
            const source = "first word\n\n- second word";
            window.showManuscript("Format", [{key:"note", source, editable:true}], false);
            window.focusManuscriptAt("note", 0);
            let text = document.querySelector(".source-field").firstChild;
            getSelection().setBaseAndExtent(text, 0, text, 5);
            window.setManuscriptFormatPanel(true);
            const initial = window.manuscriptBodySelection("bold");
            const first = source.replace("first", "**first**");
            window.applyManuscriptFormat(source, first, 2, 7, "note");
            const kept = getSelection().toString() === "first" && !!document.querySelector("strong");
            const second = document.querySelector("li span[data-start]").firstChild;
            const letters = document.createRange();
            letters.setStart(second, 1);
            letters.setEnd(second, 3);
            const rect = letters.getBoundingClientRect();
            second.parentElement.dispatchEvent(new MouseEvent("click", { bubbles: true,
              clientX: rect.x + rect.width / 2, clientY: rect.y + rect.height / 2 }));
            const next = window.manuscriptBodySelection("underline");
            const updated = first.replace("second", "<u>second</u>");
            const start = updated.indexOf("second");
            window.applyManuscriptFormat(first, updated, start, start + 6, "note");
            const underlined = document.querySelector("u")?.textContent === "second";
            const held = getSelection().toString() === "second" && !document.querySelector(".source-field");
            window.setManuscriptFormatPanel(false);
            return [initial.location === 0 && initial.length === 5, kept, next.location === first.indexOf("second"),
                    underlined, held, document.activeElement.contains(document.querySelector(".source-field")) && getSelection().toString() === "second"];
            """#, arguments: [:], in: nil, contentWorld: .page)
        XCTAssertEqual(panel as? [Bool], Array(repeating: true, count: 6))
        let numbered = try await web.callAsyncJavaScript(#"""
            const initial = "已有正文\n\n";
            window.showManuscript("列表", [{key:"sample",source:initial,editable:true}], false);
            window.focusManuscriptEnd();
            const next = initial + "1. ";
            window.applyManuscriptFormat(initial, next, next.length, next.length);
            const field = document.querySelector("ol li .source-field");
            if (!field) return false;
            field.textContent = "直接输入";
            field.dispatchEvent(new Event("input", {bubbles:true}));
            return window.manuscriptSelection().source === next + "直接输入";
            """#, arguments: [:], in: nil, contentWorld: .page)
        XCTAssertEqual(numbered as? Bool, true)
        let table = try await web.callAsyncJavaScript(#"""
            const source = "前言🌱\n\n| A | B |\n| :--- | ---: |\n| a\\|b |  |\n\n结尾";
            window.showManuscript("表格", [{key:"sample",source,editable:true}], false);
            const at = source.indexOf("|  |") + 2;
            window.focusManuscriptAt("sample", at);
            const field = () => document.querySelector(".source-field");
            const cell = () => field()?.closest("th,td");
            const initial = cell()?.cellIndex === 1 && field().textContent === "";
            field().textContent = "水|粉";
            field().dispatchEvent(new Event("input"));
            function adjust(axis, index) {
              const handle = document.querySelector(".table-handle." + axis);
              handle.click();
              window.applyManuscriptTableAction(Number(handle.dataset.menuId), axis, ["before", "after", "delete"][index]);
            }
            adjust("column", 0);
            const col = cell().cellIndex === 1 && document.querySelector("table").rows[0].cells.length === 3;
            adjust("row", 1);
            const row = cell().parentNode.rowIndex === 2 && document.querySelector("table").rows.length === 3;
            adjust("row", 2);
            adjust("column", 2);
            const result = window.manuscriptSelection().source;
            window.endManuscriptEditing();
            return [initial, col, row, result === source.replace("|  |", "| 水\\|粉 |"),
              !document.querySelector(".table-handle"), document.querySelector("tbody td").textContent === "a|b"];
            """#, arguments: [:], in: nil, contentWorld: .page)
        XCTAssertEqual(table as? [Bool], Array(repeating: true, count: 6), String(describing: table))
        let display = try await web.callAsyncJavaScript(#"""
            const source = "前言🌱\n\n\\[\n\\frac{1}{2}\n\\]\n\n结尾";
            window.showManuscript("测试", [{key:"block",source,editable:true}], false);
            document.querySelector(".nomi-math-block").click();
            const raw = document.querySelector(".nomi-math-block annotation").textContent;
            const selected = document.querySelector(".nomi-math-block[aria-pressed=true]");
            const box = selected.getBoundingClientRect();
            const gapBefore = box.top - document.querySelector("article p:first-child").getBoundingClientRect().bottom;
            const gapAfter = document.querySelector("article p:last-child").getBoundingClientRect().top - box.bottom;
            const preview = window.updateManuscriptEquation(2, raw.replace("{2}", "{3}"));
            const incomplete = window.updateManuscriptEquation(2, String.fromCharCode(92) + "frac{");
            const held = selected.querySelector(".equation-preview mfrac")?.textContent.includes("3");
            window.updateManuscriptEquation(2, raw.replace("{2}", "{3}"));
            const selection = window.manuscriptSelection();
            document.querySelector("#title").click();
            return [raw.trim() === "\\frac{1}{2}", selection.key === "block",
              selection.source === source.replace("{2}", "{3}"),
              document.querySelector("math mfrac")?.textContent.includes("3"), preview.includes("<mfrac>"),
              !incomplete && held, gapBefore > 0 && Math.abs(gapBefore - gapAfter) < 1,
              !document.querySelector("[data-active-equation]")];
            """#, arguments: [:], in: nil, contentWorld: .page)
        XCTAssertEqual(display as? [Bool], Array(repeating: true, count: 8))
        let taskOffsets = try await web.callAsyncJavaScript(#"""
            const source = "- [x] 称出咖啡豆\n- [ ] Weigh the beans\n  - [ ] " + "分段记录 ".repeat(30)
                + "\n\n- [ ] **Check** the result";
            window.showManuscript("Checklist", [{key:"tasks", source, editable:true}], false);
            const offsets = [];
            for (const size of [15, 22]) {
                document.documentElement.style.fontSize = size + "px";
                for (const item of document.querySelectorAll(".task-list-item")) {
                    const box = item.querySelector("input").getBoundingClientRect();
                    const text = item.querySelector("span[data-start]").firstChild;
                    const range = document.createRange();
                    range.setStart(text, 0);
                    range.setEnd(text, 1);
                    const first = range.getBoundingClientRect();
                    offsets.push((box.top + box.bottom - first.top - first.bottom) / 2);
                }
            }
            document.documentElement.style.removeProperty("font-size");
            return offsets;
            """#, arguments: [:], in: nil, contentWorld: .page)
        let offsets = try XCTUnwrap(taskOffsets as? [Double])
        XCTAssertEqual(offsets.count, 8)
        for offset in offsets { XCTAssertEqual(offset, 0, accuracy: 1) }
        // The text column can be narrower than WebKit's scroll viewport.
        web.frame = CGRect(x: 0, y: 0, width: ManuscriptTypography.columnWidth + 24 + 96, height: 480)
        let layout = try await web.callAsyncJavaScript("""
            window.showManuscript("Title", [{key:"", source:("# Heading\\n\\nText\\n\\n").repeat(60), editable:true}], true);
            await new Promise(resolve => requestAnimationFrame(resolve));
            const p = document.querySelector("p"), h = document.querySelector("article h1:nth-of-type(2)");
            const size = node => parseFloat(getComputedStyle(node).fontSize);
            window.scrollTo(0, 180);
            return [p.clientWidth, document.documentElement.clientWidth, window.scrollY,
                    size(p), size(h), size(document.querySelector("#title")),
                    parseFloat(getComputedStyle(p).lineHeight), h.getBoundingClientRect().top - h.previousElementSibling.previousElementSibling.getBoundingClientRect().bottom];
            """, arguments: [:], in: nil, contentWorld: .page) as? [Double]
        let metrics = try XCTUnwrap(layout)
        XCTAssertEqual(metrics[0], Double(ManuscriptTypography.columnWidth), accuracy: 1)
        let insets = web.scrollView.adjustedContentInset
        XCTAssertEqual(metrics[1], web.bounds.width - insets.left - insets.right, accuracy: 1)
        XCTAssertGreaterThan(metrics[2], 0)
        XCTAssertEqual(metrics[3], Double(ManuscriptTypography.Size.body.font(web.traitCollection).pointSize), accuracy: 1)
        XCTAssertEqual(metrics[4] / metrics[3], ManuscriptTypography.Size.heading.scale / ManuscriptTypography.Size.body.scale, accuracy: 0.02)
        XCTAssertEqual(metrics[5] / metrics[3], ManuscriptTypography.Size.title.scale / ManuscriptTypography.Size.body.scale, accuracy: 0.02)
        XCTAssertEqual(metrics[6] / metrics[3], ManuscriptTypography.bodyLineHeight, accuracy: 0.01)
        XCTAssertEqual(metrics[7] / metrics[3], ManuscriptTypography.Size.heading.before / ManuscriptTypography.Size.body.scale, accuracy: 0.01)
        // A wide table shares the outer viewport, while prose and the first cell clear the rail.
        let overflow = try await web.callAsyncJavaScript("""
            const row = Array(14).fill("column").join("|");
            window.showManuscript("Title", [{key:"", source:"Prose\\n\\n|" + row + "|\\n|" +
                Array(14).fill("---").join("|") + "|\\n|" + row + "|", editable:true}], false);
            const strip = document.querySelector(".table-scroll");
            const right = node => node.getBoundingClientRect().right;
            strip.scrollLeft = 100;
            return [right(document.querySelector("p")), right(strip), strip.scrollLeft, window.scrollX];
            """, arguments: [:], in: nil, contentWorld: .page) as? [Double]
        let edges = try XCTUnwrap(overflow)
        XCTAssertEqual(edges[0], web.bounds.width - 96, accuracy: 1)
        XCTAssertEqual(edges[1], web.bounds.width, accuracy: 1)
        XCTAssertGreaterThan(edges[2], 0)
        XCTAssertEqual(edges[3], 0)

    }
}

private final class DockMessages: NSObject, WKScriptMessageHandler {
    var last: BlockToolTarget?
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let data = message.body as? [String: Any], data["type"] as? String == "blockTools" else { return }
        last = (data["value"] as? [String: Any]).flatMap { try? JSONSerialization.data(withJSONObject: $0) }
            .flatMap { try? JSONDecoder().decode(BlockToolTarget.self, from: $0) }
    }
}

private final class DiscardReaderMessages: NSObject, WKScriptMessageHandler {
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {}
}

private final class TableMessages: NSObject, WKScriptMessageHandler {
    var phases: [String] = []
    var copiedText: String?
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let data = message.body as? [String: Any] else { return }
        if data["type"] as? String == "tableDragFeedback", let phase = data["value"] as? String {
            phases.append(phase)
        } else if data["type"] as? String == "tableTransfer", let value = data["value"] as? [String: String] {
            copiedText = value["text"]
        }
    }
}

private final class CodeMessages: NSObject, WKScriptMessageHandler {
    var copies: [String] = []
    var updates: [String] = []
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let data = message.body as? [String: Any], let value = data["value"] as? String else { return }
        if data["type"] as? String == "copyCode" { copies.append(value) }
        if data["type"] as? String == "codeSettings", data["key"] as? String == "body" { updates.append(value) }
    }
}

private final class LinkMessages: NSObject, WKScriptMessageHandler {
    var link: [String: Any]?
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let data = message.body as? [String: Any], data["type"] as? String == "link" else { return }
        link = data["value"] as? [String: Any]
    }
}

private final class ImageRowMessages: NSObject, WKScriptMessageHandler {
    var crops: [CloudJSON] = []
    var moves: [String] = []
    var deleted: [String] = []
    var actions: [String] = []
    var widths: [Double] = []
    var bodies: [String] = []
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let data = message.body as? CloudJSON, let type = data["type"] as? String else { return }
        if type == "moveImage", let value = data["value"] as? CloudJSON, let key = data["key"] as? String,
           let anchor = ManuscriptImage.ListItem(value["listItem"] as? CloudJSON) {
            moves.append("\(key):\(anchor.block):\(anchor.item)")
        }
        if type == "body", let source = data["value"] as? String { bodies.append(source) }
        guard type == "imageAction", let key = data["key"] as? String, let value = data["value"] as? CloudJSON,
              let action = value["action"] as? String else { return }
        if action == "crop" { crops.append(value) }
        if action == "removeParagraph", let paragraph = value["paragraph"] as? String {
            deleted.append(key + ":" + paragraph)
        } else if action == "resize", let width = value["width"] as? Double {
            widths.append(width)
        } else { actions.append(action) }
    }
}

extension ManuscriptRenderingTests {
    @MainActor func testImageSkeletonAcrossDuoViewports() async throws {
        let web = try await loadOfflineReader(loadImage: { _, _ in
            try await Task.sleep(for: .seconds(45))
            throw URLError(.timedOut)
        })
        defer { web.removeFromSuperview() }
        for (pose, width, height, left, right) in duoViewports + splits {
            web.frame.size = CGSize(width: width, height: height)
            web.layoutIfNeeded()
            let result = try await web.callAsyncJavaScript(#"""
                const tick = () => new Promise(requestAnimationFrame);
                for (let i=0; i<20 && document.documentElement.clientWidth !== width; i++) await tick();
                const page = document.querySelector("#page");
                page.style.setProperty("--left", left+"px");
                page.style.setProperty("--right", right+"px");
                const make = (id, values, imageCount) => ({
                    key:id, source:"", editable:false, imageCount,
                    image:{id, name:id+".jpg", sha256:"test", caption:id, allowsLayout:true, ...values}
                });
                showManuscript("Travel", [
                    make("a",{imageWidth:50,width:900,height:600},2),
                    make("b",{imageWidth:50},0),
                    make("c",{width:1200,height:600,imageCrop:{left:.125,right:.125,top:.25,bottom:.25}},1)
                ], false);
                await new Promise(r=>setTimeout(r,150));
                const tiles = [...page.querySelectorAll('.photo-frame .skeleton')];
                if (tiles.length !== 3) return 'missing skeleton';
                const boxes = tiles.map(el=>el.getBoundingClientRect());
                for (let i=0;i<tiles.length;i++){
                    const r=boxes[i], css=getComputedStyle(tiles[i]);
                    const caption=tiles[i].closest('figure').querySelector('figcaption');
                    if (!r.width || Math.abs(r.width-r.height*[1.5,16/9,3][i])>1 ||
                        r.left<0 || r.right>width+1 || caption.getBoundingClientRect().top<r.bottom-1)
                        return 'layout '+i+' '+JSON.stringify(r);
                    const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
                    if (css.animationName !== (reduced ? 'none':'skeleton-shimmer') ||
                        (!reduced && css.animationDuration!=='1.8s') || css.borderRadius!=='8px')
                        return 'appearance '+css.animationName;
                }
                return boxes[1].left>boxes[0].right && boxes[0].top===boxes[1].top ? 'ok':'pair';
                """#, arguments: ["width":width, "left":left, "right":right], in:nil, contentWorld:.page)
            XCTAssertEqual(result as? String, "ok", pose)
        }
        _ = try await web.evaluateJavaScript("showManuscript('', [], false)")
    }

    @MainActor func testImageRetryAndRecovery() async throws {
        let png = UIGraphicsImageRenderer(size: .init(width: 64, height: 32)).pngData { _ in }
        var counts = [String:Int]()
        var active = 0, peak = 0, recoveryPeak = 0
        let web = try await loadOfflineReader(loadImage: { id, _ in
            counts[id, default:0] += 1
            active += 1
            peak = max(peak, active)
            defer { active -= 1 }
            let n = counts[id]!
            if n >= 4 { recoveryPeak = max(recoveryPeak, active) }
            try await Task.sleep(for: .milliseconds(60))
            if id == "bad" { throw LibraryError.unsupported }
            if id == "flaky" && n == 1 { throw URLError(.networkConnectionLost) }
            if ["a","b","c"].contains(id) && n <= 3 { throw URLError(.timedOut) }
            return CanvasImage(data:png,mime:"image/png")
        })
        defer { web.removeFromSuperview() }
        let result = try await web.callAsyncJavaScript(#"""
            const ids=["a","b","c","bad","flaky",...Array.from({length:40},(_,i)=>"ok"+i)];
            showManuscript("Travel",ids.map(id=>({
              key:id,source:"",editable:false,image:{id,name:id+".png",sha256:"test",caption:id}
            })),false);
            const wait = async check=>{
                for(let i=0;i<300;i++){
                    if(check())return true;
                    await new Promise(r=>setTimeout(r,50));
                }
                return false;
            };
            const buttons = ()=>document.querySelectorAll("figure>button");
            if (!await wait(()=>buttons().length===4 && !document.querySelector('.photo-frame .skeleton'))) return "initial";
            const retry = [...buttons()].find(b=>b.textContent.startsWith("b.png"));
            retry.click();
            if (!await wait(()=>buttons().length===1 && [...document.images].filter(i=>i.naturalWidth>0).length===44)) return "recovery";
            return buttons()[0].textContent.startsWith("bad.png") ? "ok":"permanent";
            """#, arguments:[:], in:nil, contentWorld:.page)
        XCTAssertEqual(result as? String, "ok")
        XCTAssertEqual(counts.filter { !$0.key.hasPrefix("ok") }, ["a":4,"b":4,"c":4,"bad":1,"flaky":2])
        XCTAssertEqual(counts.filter { $0.key.hasPrefix("ok") && $0.value == 1 }.count, 40)
        XCTAssertEqual(peak,3)
        XCTAssertEqual(recoveryPeak,1)
    }

    @MainActor func testCancelImageQueue() async throws {
        var calls = 0
        let web = try await loadOfflineReader(loadImage: { _, _ in
            calls += 1
            throw URLError(.timedOut)
        })
        defer { web.removeFromSuperview() }
        _ = try await web.evaluateJavaScript("""
            showManuscript("A", Array.from({length:12}, (_,i)=>({
                key:"photo"+i,source:"",editable:false,image:{id:"item"+i,name:"test.png",sha256:"test"}
            })),false);
            """)
        for _ in 0..<50 where calls < 3 { try await Task.sleep(for: .milliseconds(10)) }
        XCTAssertEqual(calls, 3)
        _ = try await web.evaluateJavaScript("showManuscript('B', [], false)")
        try await Task.sleep(for: .milliseconds(750))
        XCTAssertEqual(calls, 3)
    }
}
