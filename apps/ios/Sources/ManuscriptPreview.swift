import SwiftUI
import WebKit
import UniformTypeIdentifiers

// The manuscript has its own formatting and completion actions above the keyboard.
private final class ManuscriptWebView: WKWebView {
    private let emptyAccessory = UIView(frame: .zero)
    override var inputAccessoryView: UIView? { emptyAccessory }
}

/// TextKit handles ordinary paragraphs and emphasis in place. Use the desktop
/// Markdown dialect for structural content that a single text run cannot lay out.
struct ManuscriptPreview: UIViewRepresentable {
    @Environment(\.searchTarget) private var searchTarget
    struct Block: Equatable {
        let key: String
        let source: String
        let editable: Bool
        var embed: ManuscriptEmbed? = nil

        var readerValue: [String: Any] {
            var value: [String: Any] = ["key": key, "source": source, "editable": editable]
            switch embed {
            case .interactive(let source): value["interactiveSource"] = source
            case .canvas(let source): value["canvasSource"] = source
            case .image(let image): value["image"] = image.readerValue
            case nil: break
            }
            return value
        }
    }
    let title: String
    let blocks: [Block]
    let scrolls: Bool
    let margins: EdgeInsets
    let readOnly: Bool
    let editing: Bool
    struct Focus { let key: String; let offset: Int }
    let focus: Focus?
    let commands: Commands
    let edit: () -> Void
    let change: (String?, String) -> Void
    let updateUndo: (Bool, UIView, @escaping () -> Void) -> Void
    let toggleTask: (String, Int) -> Void
    @Binding var inTable: Bool
    @Binding var height: CGFloat
    var loadCanvasImage: CanvasImageLoader? = nil
    var properties: [ManuscriptProperty] = []
    var editProperty: (String) -> Void = { _ in }
    var collectionSource = ""
    var collectionAction: (CloudJSON) -> Void = { _ in }
    var codeSettings: (String, String) -> Void = { _, _ in }

    static func needed(for note: Manuscript) -> Bool {
        if !note.usesBlockEditor { return needed(for: note.body) }
        return note.parts.contains { $0.embed != nil || ($0.editable && needed(for: $0.text)) }
    }

    static func needed(for text: String) -> Bool {
        text.range(of: #"(?m)(^\s{0,3}(?:[-*+]\s|\d+[.)]\s|\x60{3,}|~{3,}|#{4,6}\s|>\s?|[-*_]{3,}\s*$)|\||\$|\\[\[(]|https?://|www\.|\]\(|^ {0,3}(?:&(?:nbsp|#160|#[xX][aA]0);[ \t]*)+$|^ {4}\S|\n(?:=+|-+)\s*(?:\n|$))"#,
                   options: .regularExpression) != nil
    }

    private static let completedMath = try! NSRegularExpression(pattern:
        #"(?s)(?:\$\$.+?\$\$|(?<![\\$])\$[^\n$]+?\$|\\\(.+?\\\)|\\\[.+?\\\])"#)

    static func hasCompletedMath(in source: String, before offset: Int) -> Bool {
        let text = source as NSString
        guard offset > 0, offset <= text.length, source.contains("$") || source.contains("\\") else { return false }
        let last = text.substring(with: NSRange(location: offset - 1, length: 1))
        guard last.rangeOfCharacter(from: .whitespacesAndNewlines) != nil else { return false }
        return completedMath.firstMatch(in: source, range: NSRange(location: 0, length: offset - 1)) != nil
    }

    static let script = Bundle.main.url(forResource: "manuscript-reader", withExtension: "js").flatMap { try? String(contentsOf: $0, encoding: .utf8) }

    private static let readerStyles = Bundle.main.url(forResource: "manuscript-reader", withExtension: "css")
        .flatMap { try? String(contentsOf: $0, encoding: .utf8) } ?? ""

    struct Equation: Identifiable {
        let id: Int
        let key: String
        let before: String
        let after: String
        var latex: String
        var mathML: String
        var focusRequest = 0
    }

    @Observable final class Commands {
        var equation: Equation?
        var selection = ManuscriptFormatSelection()
        var panelOpen = false

        @ObservationIgnored weak var web: WKWebView?

        func beginEditing(at target: Focus?) {
            guard let web else { return }
            if target != nil { web.becomeFirstResponder() }
            let script = target == nil ? "window.focusManuscriptEnd()" : "window.focusManuscriptAt(key, offset)"
            let arguments: [String: Any] = target.map { ["key": $0.key, "offset": $0.offset] } ?? [:]
            web.callAsyncJavaScript(script, arguments: arguments, in: nil, in: .page, completionHandler: nil)
        }

        func tableAction(_ operation: String) {
            web?.callAsyncJavaScript("window.manuscriptTableAction(operation)", arguments: ["operation": operation],
                                     in: nil, in: .page, completionHandler: nil)
        }

        func updateEquation(_ equation: Equation, latex: String) {
            guard self.equation?.id == equation.id else { return }
            self.equation?.latex = latex
            web?.callAsyncJavaScript("return window.updateManuscriptEquation(id, latex)",
                                     arguments: ["id": equation.id, "latex": latex], in: nil, in: .page) { [weak self] result in
                guard self?.equation?.id == equation.id, case .success(let value) = result,
                      let mathML = value as? String else { return }
                self?.equation?.mathML = mathML
            }
        }

        // UIKit can scroll both the editing view and its container when it
        // installs the input view. Keep the original document origin through
        // the keyboard transition, releasing it immediately for a user pan.
        @ObservationIgnored private weak var inputScroll: UIScrollView?
        @ObservationIgnored private weak var readingScroll: UIScrollView?
        @ObservationIgnored private var readingOrigin: CGFloat = 0
        @ObservationIgnored private var offsets: [NSKeyValueObservation] = []
        @ObservationIgnored private var measuringKeyboard = false
        @ObservationIgnored private var measurement = 0

        private func scrollOwner(of view: UIView) -> UIScrollView? {
            var ancestor: UIView? = view
            while let current = ancestor {
                if let scroll = current as? UIScrollView, scroll.isScrollEnabled { return scroll }
                ancestor = current.superview
            }
            return nil
        }

        func rememberReadingPosition(in input: UIScrollView, webOffset: CGFloat? = nil) {
            hasPreparedToHide = false
            if let scroll = scrollOwner(of: input) { readingHeight = scroll.bounds.height }
            capturePosition(in: input, webOffset: webOffset)
        }

        private func capturePosition(in input: UIScrollView, webOffset: CGFloat? = nil) {
            endFocusTransition()
            inputScroll = input
            guard let scroll = scrollOwner(of: input), let window = scroll.window,
                  !scroll.isDragging, !scroll.isDecelerating else { return }
            readingScroll = scroll
            // WebKit can round scrollY to a CSS pixel. Prefer UIKit's exact
            // position unless focus has already moved the page since pointerdown.
            var offset = scroll.contentOffset.y
            if scroll === input, let webOffset, abs(offset - webOffset) > input.zoomScale * 0.5 {
                offset = webOffset
            }
            readingOrigin = scroll.convert(scroll.bounds, to: window).minY - offset
            scroll.panGestureRecognizer.addTarget(self, action: #selector(readingPan(_:)))
            for view in (input === scroll ? [scroll] : [scroll, input]) {
                offsets.append(view.observe(\.contentOffset) { [weak self] _, _ in self?.restoreReadingPosition() })
            }
        }

        // A user may scroll the final line above the keyboard. Keep enough
        // trailing space to make that offset legal when UIKit removes its inset.
        private(set) var retainedBottom: CGFloat = 0
        @ObservationIgnored private var readingHeight: CGFloat = 0
        @ObservationIgnored private var hasPreparedToHide = false

        func allowManualScroll(above toolbarTop: CGFloat) {
            guard let inputScroll, let scroll = scrollOwner(of: inputScroll), let window = scroll.window else { return }
            // WebKit may supply its own keyboard inset. An embedded editor's
            // outer scroll view often gets none. Supply only the missing room.
            let covered = max(0, scroll.convert(scroll.bounds, to: window).maxY - toolbarTop)
            let keyboardInset = max(0, scroll.adjustedContentInset.bottom - scroll.contentInset.bottom)
            retainedBottom = max(retainedBottom, ceil(covered - keyboardInset))
        }

        func prepareToHideKeyboard() {
            measuringKeyboard = false
            measurement += 1
            guard !hasPreparedToHide, let inputScroll, let scroll = scrollOwner(of: inputScroll) else { return }
            hasPreparedToHide = true
            if readingScroll == nil { capturePosition(in: inputScroll) }
            let height = max(readingHeight, scroll.bounds.height)
            let naturalEnd = scroll.contentSize.height + scroll.contentInset.bottom - retainedBottom
            let needed = max(0, ceil(scroll.contentOffset.y + height - naturalEnd))
            if needed != retainedBottom { retainedBottom = needed }
        }

        func rememberKeyboardPosition() {
            hasPreparedToHide = false
            if readingScroll == nil, let input = inputScroll ?? web?.scrollView { capturePosition(in: input) }
            measuringKeyboard = true
        }

        // Only move a covered caret. Do not scroll merely because the next
        // line is hidden. Never sacrifice the caret for a tall following block.
        static func keyboardLift(caret: CGRect, nextBottom: CGFloat, viewport: CGRect) -> CGFloat {
            guard caret.maxY > viewport.maxY, viewport.height > 0 else { return 0 }
            let context = min(max(nextBottom - caret.maxY, 0), 3 * caret.height)
            return min(max(0, caret.minY - viewport.minY - 4),
                       ceil(caret.maxY + context + 4 - viewport.maxY))
        }

        func revealCoveredCaret(above top: CGFloat, final: Bool) {
            guard measuringKeyboard, !panelOpen, let input = inputScroll, let scroll = readingScroll,
                  let window = scroll.window else {
                if final { endFocusTransition() }
                return
            }
            measurement += 1
            let request = measurement
            restoreReadingPosition()
            func reveal(_ lines: (caret: CGRect, nextBottom: CGFloat)?) {
                guard request == measurement, readingScroll === scroll else { return }
                defer { if final { endFocusTransition() } }
                guard let lines, !scroll.isDragging, !scroll.isDecelerating else { return }
                let frame = scroll.convert(scroll.bounds, to: window)
                let viewport = CGRect(x: frame.minX, y: frame.minY, width: frame.width, height: max(0, top - frame.minY))
                let caret = input.convert(lines.caret, to: window)
                let next = input.convert(CGPoint(x: 0, y: lines.nextBottom), to: window).y
                let lift = Self.keyboardLift(caret: caret, nextBottom: next, viewport: viewport)
                guard lift > 0 else { return }
                readingOrigin -= lift
                UIView.animate(withDuration: UIAccessibility.isReduceMotionEnabled ? 0 : 0.22,
                               delay: 0, options: [.beginFromCurrentState, .allowUserInteraction, .curveEaseOut]) {
                    self.restoreReadingPosition()
                }
            }
            if let field = input as? ManuscriptInput {
                reveal(field.keyboardLines())
            } else if let web, web.scrollView === input {
                web.evaluateJavaScript("window.manuscriptKeyboardLines()") { value, _ in
                    guard let rows = value as? [CGFloat], rows.count == 3 else { reveal(nil); return }
                    let scale = input.zoomScale
                    reveal((CGRect(x: 0, y: rows[0] * scale, width: 1, height: (rows[1] - rows[0]) * scale),
                            rows[2] * scale))
                }
            } else {
                reveal(nil)
            }
        }

        @objc private func readingPan(_ pan: UIPanGestureRecognizer) {
            if pan.state == .began { endFocusTransition() }
        }

        func restoreReadingPosition() {
            guard let scroll = readingScroll, let window = scroll.window else { return }
            if scroll.isDragging { endFocusTransition(); return }
            if let input = inputScroll, input !== scroll, !input.isScrollEnabled,
               input.contentSize.height <= input.bounds.height + 1, abs(input.contentOffset.y) > 0.1 {
                input.setContentOffset(CGPoint(x: input.contentOffset.x, y: 0), animated: false)
            }
            let y = scroll.convert(scroll.bounds, to: window).minY - readingOrigin
            if abs(scroll.contentOffset.y - y) > 0.1 {
                scroll.setContentOffset(CGPoint(x: scroll.contentOffset.x, y: y), animated: false)
            }
        }

        func endFocusTransition() {
            measuringKeyboard = false
            measurement += 1
            offsets.removeAll()
            readingScroll?.panGestureRecognizer.removeTarget(self, action: #selector(readingPan(_:)))
            readingScroll = nil
        }

        @ObservationIgnored private var pendingFormats: [ManuscriptFormat] = []

        @MainActor func format(_ format: ManuscriptFormat) {
            pendingFormats.append(format)
            guard pendingFormats.count == 1 else { return }
            Task { @MainActor in
                while let next = pendingFormats.first {
                    if let web { await apply(next, in: web) }
                    pendingFormats.removeFirst()
                }
            }
        }

        @MainActor private func apply(_ format: ManuscriptFormat, in web: WKWebView) async {
            guard let selection = try? await web.callAsyncJavaScript("return window.manuscriptBodySelection(format)",
                      arguments: ["format": format.rawValue], in: nil, contentWorld: .page) as? [String: Any],
                  let source = selection["source"] as? String, let key = selection["key"] as? String,
                  let start = selection["location"] as? Int, let length = selection["length"] as? Int,
                  start >= 0, length >= 0, start <= source.utf16.count, length <= source.utf16.count - start,
                  let change = format.change(in: source as NSString, selection: NSRange(location: start, length: length))
            else { return }
            let next = (source as NSString).replacingCharacters(in: change.range, with: change.text)
            let from = change.range.location + change.selection.location
            _ = try? await web.callAsyncJavaScript("window.applyManuscriptFormat(base,source,from,to,key)",
                arguments: ["key": key, "base": source, "source": next, "from": from, "to": from + change.selection.length],
                in: nil, contentWorld: .page)
        }
    }

    func makeCoordinator() -> Coordinator { Coordinator(self) }
    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        context.coordinator.images.load = loadCanvasImage
        config.setURLSchemeHandler(context.coordinator.images, forURLScheme: "nomi-image")
        // Respect the manuscript viewport during both focus and two-finger gestures.
        config.ignoresViewportScaleLimits = false
        let scripts = config.userContentController
        scripts.add(context.coordinator, name: "manuscript")
        if let script = Self.script {
            scripts.addUserScript(WKUserScript(source: script, injectionTime: .atDocumentEnd, forMainFrameOnly: true))
        }
        let web = ManuscriptWebView(frame: .zero, configuration: config)
        web.addInteraction(context.coordinator.tableMenu)
        commands.web = web
        web.scrollView.keyboardDismissMode = .interactive
        web.scrollView.bouncesZoom = false
        web.scrollView.pinchGestureRecognizer?.isEnabled = false
        web.navigationDelegate = context.coordinator
        web.isOpaque = false
        web.backgroundColor = .clear
        web.scrollView.backgroundColor = .clear
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.scrollView.isScrollEnabled = scrolls
        web.accessibilityIdentifier = "markdownPreview"
        context.coordinator.loadPage(web)
        return web
    }

    static func dismantleUIView(_ web: WKWebView, coordinator: Coordinator) {
        web.configuration.userContentController.removeScriptMessageHandler(forName: "manuscript")
    }

    func updateUIView(_ web: WKWebView, context: Context) {
        // The transparent page sits over SwiftUI's canvas, so WebKit cannot infer its contrast.
        web.scrollView.indicatorStyle = context.environment.colorScheme == .dark ? .white : .black
        context.coordinator.images.load = loadCanvasImage
        context.coordinator.preview = self
        context.coordinator.update(web, active: context.environment.scenePhase == .active)
    }

    final class Coordinator: NSObject, WKScriptMessageHandler, WKNavigationDelegate, UIEditMenuInteractionDelegate {
        let images = CanvasImageScheme()
        var preview: ManuscriptPreview
        private var margins: EdgeInsets?
        private var ready = false
        private var active = false
        private var needsReload = false
        private var navigation: WKNavigation?
        private var backgroundOffset: CGFloat?
        private var restoreOffset: CGFloat?
        private var title: String?
        private var displayed: [Block] = []
        private var properties: [ManuscriptProperty] = []
        private var collectionSource = ""
        private var locked = false
        private var taskChanged = false
        private var wasEditing = false
        private var revealed: UUID?
        init(_ preview: ManuscriptPreview) { self.preview = preview }

        private let tableLift = UIImpactFeedbackGenerator(style: .light)
        private let tableStep = UISelectionFeedbackGenerator()
        lazy var tableMenu = UIEditMenuInteraction(delegate: self)
        private var tableMenuTarget: (id: Int, axis: String, rect: CGRect)?

        func editMenuInteraction(_ interaction: UIEditMenuInteraction, menuFor configuration: UIEditMenuConfiguration,
                                 suggestedActions: [UIMenuElement]) -> UIMenu? {
            guard let target = tableMenuTarget, configuration.identifier as? NSNumber == NSNumber(value: target.id) else { return nil }
            let row = target.axis == "row"
            let operations: [(String, String.LocalizationValue)] = [("after", row ? "下方插入行" : "右侧插入列"),
                              ("before", row ? "上方插入行" : "左侧插入列"), ("delete", row ? "删除行" : "删除列")]
            return UIMenu(children: operations.map { operation, title in
                UIAction(title: AppLanguage.text(title), attributes: operation == "delete" ? .destructive : []) { [weak self] _ in
                    self?.preview.commands.web?.callAsyncJavaScript("window.applyManuscriptTableAction(id, axis, operation)",
                        arguments: ["id": target.id, "axis": target.axis, "operation": operation],
                        in: nil, in: .page, completionHandler: nil)
                }
            })
        }

        func editMenuInteraction(_ interaction: UIEditMenuInteraction, targetRectFor configuration: UIEditMenuConfiguration) -> CGRect {
            tableMenuTarget?.rect ?? .null
        }

        func loadPage(_ web: WKWebView) {
            ready = false
            needsReload = false
            title = nil
            margins = nil
            wasEditing = false
            navigation = web.loadHTMLString(ManuscriptPreview.page(scrolls: preview.scrolls, margins: preview.margins), baseURL: nil)
        }

        func update(_ web: WKWebView, active: Bool) {
            let resumed = active && !self.active
            if self.active && !active && ready { backgroundOffset = web.scrollView.contentOffset.y }
            self.active = active
            if active && needsReload {
                loadPage(web)
            } else if resumed && ready {
                // WebKit may resume with an empty page even when the native manuscript is unchanged.
                let checkedNavigation = navigation
                web.evaluateJavaScript("!!document.querySelector('#page > #title')") { [weak self, weak web] result, _ in
                    guard let self, let web, self.active, self.ready, self.navigation === checkedNavigation else { return }
                    if result as? Bool == true {
                        self.backgroundOffset = nil
                    } else {
                        self.recover(web)
                    }
                }
            }
            render(web)
        }

        private func recover(_ web: WKWebView) {
            preview.commands.equation = nil
            restoreOffset = backgroundOffset ?? restoreOffset ?? web.scrollView.contentOffset.y
            backgroundOffset = nil
            navigation = nil
            ready = false
            needsReload = true
            if active { loadPage(web) }
        }

        func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
            recover(webView)
        }

        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            guard let navigation, navigation === self.navigation else { return }
            ready = true
            render(webView)
        }
        private func revealMatch(_ web: WKWebView) {
            guard !preview.editing, let target = preview.searchTarget, target.match.block >= 0,
                  target.id != revealed else { return }
            revealed = target.id
            web.callAsyncJavaScript("""
                return window.revealSearchMatch(block, line, terms, scrolls);
                """, arguments: ["block": target.match.block, "line": target.match.line,
                                  "terms": target.match.terms, "scrolls": preview.scrolls],
                in: nil, in: .page) { [weak self, weak web] result in
                    guard let self, let web, !self.preview.scrolls, self.preview.searchTarget?.id == target.id,
                          case let .success(value) = result, let y = value as? Double else { return }
                    target.reveal(CGRect(x: 0, y: y, width: 1, height: 1), in: web, scrolls: false)
                }
        }

        func render(_ web: WKWebView) {
            guard ready else { return }
            defer { revealMatch(web) }
            if margins != preview.margins {
                margins = preview.margins
                web.callAsyncJavaScript("""
                    const page = document.getElementById("page");
                    page.style.setProperty("--left", left + "px");
                    page.style.setProperty("--right", right + "px");
                    page.style.setProperty("--top", above + "px");
                    page.style.setProperty("--bottom", below + "px");
                    document.documentElement.style.scrollPaddingBottom = below + "px";
                    """, arguments: ["left": preview.margins.leading, "right": preview.margins.trailing,
                                      "above": preview.margins.top, "below": preview.margins.bottom],
                    in: nil, in: .page) { [weak self] _ in self?.preview.commands.restoreReadingPosition() }
            }
            let began = preview.editing && !wasEditing
            let ended = !preview.editing && wasEditing
            wasEditing = preview.editing
            // During input WebKit owns the live DOM and sends draft changes to Swift.
            // Feeding a draft back on each keystroke would break selection and IME.
            if preview.editing && title != nil && !preview.readOnly && !taskChanged {
                if began {
                    preview.commands.beginEditing(at: preview.focus)
                }
                return
            }
            guard taskChanged || ended || title != preview.title || displayed != preview.blocks ||
                    locked != preview.readOnly || properties != preview.properties || collectionSource != preview.collectionSource else { return }
            taskChanged = false
            title = preview.title
            collectionSource = preview.collectionSource
            displayed = preview.blocks
            properties = preview.properties
            locked = preview.readOnly
            let currentNavigation = navigation
            let offset = restoreOffset
            web.callAsyncJavaScript("""
                if (ended) window.endManuscriptEditing();
                window.showManuscript(title, blocks, readOnly, properties, collectionSource);
                if (panelOpen) window.setManuscriptFormatPanel(true);
                if (restoreScroll) window.scrollTo(0, offset);
                """, arguments: ["ended": ended, "panelOpen": preview.commands.panelOpen && preview.editing, "restoreScroll": offset != nil, "offset": offset ?? 0,
                "title": preview.title, "readOnly": preview.readOnly,
                "collectionSource": collectionSource, "blocks": preview.blocks.map(\.readerValue), "properties": properties.map(\.json)
            ], in: nil, in: .page) { [weak self] result in
                guard let self, self.navigation === currentNavigation, case .success = result else { return }
                self.restoreOffset = nil
                guard began, self.preview.editing else { return }
                self.preview.commands.beginEditing(at: self.preview.focus)
            }
        }
        func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
            guard let data = message.body as? [String: Any], let type = data["type"] as? String, let key = data["key"] as? String else { return }
            switch type {
            case "copyCode":
                if let text = data["value"] as? String { UIPasteboard.general.string = text }
            case "codeSettings":
                if !preview.readOnly, let source = data["value"] as? String {
                    preview.codeSettings(key, source)
                }
            case "collection":
                if let action = data["value"] as? CloudJSON { preview.collectionAction(action) }
            case "property":
                if !preview.readOnly, let id = data["value"] as? String { preview.editProperty(id) }
            case "height":
                if !preview.scrolls, let h = data["value"] as? Double, h.isFinite, h >= 0 { preview.height = ceil(h) }
            case "formatSelection":
                if let offsets = data["value"] as? [Int], offsets.count == 2 {
                    preview.commands.selection = .init(key: key, range: NSRange(location: offsets[0], length: offsets[1]))
                }
            case "tableCell":
                preview.inTable = data["value"] as? Bool == true
            case "tableDragFeedback":
                guard !preview.readOnly, let phase = data["value"] as? String else { return }
                switch phase {
                case "lift": tableLift.impactOccurred(); tableStep.prepare()
                case "step": tableStep.selectionChanged(); tableStep.prepare()
                case "drop": tableLift.impactOccurred()
                default: break
                }
            case "tableMenu":
                guard !preview.readOnly, let web = message.webView, let value = data["value"] as? [String: Any],
                      let id = value["id"] as? Int, let axis = value["axis"] as? String,
                      let x = value["x"] as? CGFloat, let y = value["y"] as? CGFloat,
                      let w = value["width"] as? CGFloat, let h = value["height"] as? CGFloat else { return }
                let scale = web.scrollView.zoomScale
                let rect = CGRect(x: x * scale, y: y * scale, width: w * scale, height: h * scale)
                tableMenuTarget = (id, axis, rect)
                tableMenu.presentEditMenu(with: UIEditMenuConfiguration(identifier: NSNumber(value: id), sourcePoint: CGPoint(x: rect.midX, y: rect.midY)))
            case "tableTransfer":
                guard !preview.readOnly, let web = message.webView, let value = data["value"] as? [String: String],
                      let html = value["html"], let text = value["text"] else { return }
                if value["operation"] == "copy" {
                    var item: [String: Any] = [UTType.html.identifier: Data(html.utf8), UTType.utf8PlainText.identifier: text]
                    if let markdown = value["markdown"] { item[ManuscriptFormat.tablePasteboardType] = Data(markdown.utf8) }
                    UIPasteboard.general.items = [item]
                } else if value["operation"] == "share", let controller = web.window?.rootViewController {
                    let item = NSItemProvider()
                    item.registerDataRepresentation(forTypeIdentifier: UTType.html.identifier, visibility: .all) { completion in
                        completion(Data(html.utf8), nil)
                        return nil
                    }
                    item.registerObject(text as NSString, visibility: .all)
                    let share = UIActivityViewController(activityItemsConfiguration: UIActivityItemsConfiguration(itemProviders: [item]))
                    share.popoverPresentationController?.sourceView = web
                    share.popoverPresentationController?.sourceRect = CGRect(x: web.bounds.midX, y: web.bounds.midY, width: 1, height: 1)
                    var presenter = controller
                    while let next = presenter.presentedViewController { presenter = next }
                    presenter.present(share, animated: true)
                }
            case "equation":
                guard !preview.readOnly, let data = data["value"] as? [String: Any],
                      let id = data["id"] as? Int, let latex = data["latex"] as? String,
                      let before = data["before"] as? String, let after = data["after"] as? String else { return }
                preview.commands.equation = Equation(id: id, key: key, before: before, after: after, latex: latex, mathML: data["mathML"] as? String ?? "")
            case "focusEquation":
                if let id = data["value"] as? Int, id == preview.commands.equation?.id { preview.commands.equation?.focusRequest += 1 }
            case "closeEquation":
                if let id = data["value"] as? Int, id == preview.commands.equation?.id { preview.commands.equation = nil }
            case "readingPosition":
                if let web = message.webView, let y = data["value"] as? CGFloat, !preview.editing, !preview.readOnly {
                    preview.commands.rememberReadingPosition(in: web.scrollView, webOffset: y * web.scrollView.zoomScale)
                } else { preview.commands.endFocusTransition() }
            case "edit":
                if !preview.readOnly { preview.edit() }
            case "title", "body":
                if !preview.readOnly, let source = data["value"] as? String {
                    preview.change(type == "title" ? nil : key, source)
                }
            case "undo":
                if let enabled = data["value"] as? Bool, let web = message.webView {
                    preview.updateUndo(enabled, web) { [weak web] in web?.evaluateJavaScript("document.execCommand('undo')") }
                }
            case "task":
                if !preview.readOnly, let offset = data["value"] as? Int {
                    taskChanged = true
                    preview.toggleTask(key, offset)
                }
            case "link":
                if let href = data["value"] as? String, let url = URL(string: href),
                   ["http", "https", "mailto"].contains(url.scheme?.lowercased() ?? "") { UIApplication.shared.open(url) }
            default: break
            }
        }
    }

    static func page(scrolls: Bool, margins: EdgeInsets) -> String {
        """
    <!doctype html><html lang="\(AppLanguage.current.rawValue)"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,minimum-scale=1,maximum-scale=1,user-scalable=no,viewport-fit=cover">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src nomi-image:; style-src 'unsafe-inline'">
    <style>
    :root{color-scheme:light dark;font:-apple-system-body;-webkit-text-size-adjust:100%;color:CanvasText}
    *{box-sizing:border-box}body{margin:0}
    #page{--left:\(margins.leading)px;--right:\(margins.trailing)px;padding-inline:var(--left) var(--right);
      display:flow-root;overflow-wrap:anywhere;line-height:\(ManuscriptTypography.bodyLineHeight)}
    body.standalone #page{--top:\(margins.top)px;--bottom:\(margins.bottom)px;
      padding-block:calc(var(--top) + \(ManuscriptTypography.topInset)px) calc(var(--bottom) + \(ManuscriptTypography.bottomInset)px)}
    #title{font-size:\(ManuscriptTypography.Size.title.scale)rem;line-height:\(ManuscriptTypography.headingLineHeight);font-weight:700;margin:0 0 \(ManuscriptTypography.titleGap)rem}
    h1,h2,h3,h4,h5,h6{line-height:\(ManuscriptTypography.headingLineHeight);font-weight:600;margin:\(ManuscriptTypography.sectionGap)rem 0 \(ManuscriptTypography.paragraphGap)rem}
    h1{font-size:\(ManuscriptTypography.Size.heading.scale)rem}h2{font-size:\(ManuscriptTypography.Size.subheading.scale)rem}
    h3,h4,h5,h6{font-size:\(ManuscriptTypography.Size.minorHeading.scale)rem}
    article>:first-child{margin-top:0}
    aside{color:GrayText}article+article,aside+article,article+aside{margin-top:.75em}
    p,ul,ol,blockquote,pre,.code-section,.nomi-math-block{margin:0 0 \(ManuscriptTypography.paragraphGap)rem}
    article>:last-child{margin-bottom:0}
    ul,ol{padding-inline-start:1.45em}li>p{margin:.2em 0}li>ul,li>ol{margin:0}
    li::marker{color:-apple-system-secondary-label}.task-list-item{list-style:none}
    ::highlight(nomi-search){background-color:rgb(255 198 55 / 45%)}
    ::highlight(format-selection){background-color:color-mix(in srgb, CanvasText 22%, transparent)}
    [hidden]{display:none!important}.source-field{outline:none;white-space:pre-wrap;overflow-wrap:anywhere;min-width:1px}
    .source-field.empty-inline{display:inline-block!important;vertical-align:top}
    .heading-field>:first-child{font:inherit;margin:0}
    .heading-field>:not(:first-child){margin:0;font:-apple-system-body;line-height:\(ManuscriptTypography.bodyLineHeight)}
    .heading-fragment:not(.splitting)>:first-child{display:inline}
    .heading-field.after-mark>:first-child:not(:only-child):has(>br:only-child){display:none}
    .heading-field>:nth-child(2){margin-top:\(ManuscriptTypography.paragraphGap)rem}
    .boundary-break>[data-break-row]{margin-top:\(ManuscriptTypography.paragraphGap)rem}
    p:has(.uses-following-separator)+[data-paragraph-separator]{display:none}
    .paragraph-field.splitting{display:block!important}
    [data-blank-line]{min-height:1lh}
    [data-paragraph-separator]{
      min-height:0;line-height:\(ManuscriptTypography.paragraphGap)rem;height:\(ManuscriptTypography.paragraphGap)rem}
    .heading-field>[data-paragraph-separator]:nth-child(2){margin-top:0}
    :is(article,blockquote,li)>:has(+[data-paragraph-separator]){margin-bottom:0}
    :is([data-blank-line],.blank-field)+.nomi-math-block{margin-top:0}
    :is([data-blank-line],.blank-field)+:is(h1,h2,h3,h4,h5,h6){margin-top:\(ManuscriptTypography.sectionGap - ManuscriptTypography.paragraphGap)rem}
    :is(article,blockquote,li)>:is(p,ul,ol,blockquote,pre,.code-section):has(+[data-blank-line]){margin-bottom:0}
    blockquote>:last-child{margin-bottom:0}
    .editing-equation>:not(.equation-preview){display:none!important}
    .task-list-item,.task-list-item>p:first-child{position:relative;min-block-size:1lh}
    .task-list-item input[type=checkbox]{position:absolute;inset-inline-end:calc(100% + .4em);inset-block-start:.5lh;
      translate:0 -50%;margin:0;font:inherit;inline-size:max(16px,1em);block-size:max(16px,1em)}
    a{color:LinkText}
    code,pre{font-family:ui-monospace,monospace;background:rgba(128,128,128,.14);border-radius:4px}
    code{font-size:.91em;padding:.06em .22em}pre{padding:.75em;overflow:auto}pre code{background:transparent;padding:0}
    blockquote{margin-inline:0;border-inline-start:2px solid rgba(128,128,128,.42);padding-inline-start:.75em;color:-apple-system-secondary-label}
    .table-scroll{overflow-x:auto;margin:0 calc(-1 * var(--right)) .85em calc(-1 * var(--left));
      padding:18px max(2px,var(--right)) 2px max(18px,var(--left));scrollbar-width:none}
    table{border-collapse:collapse;margin:0;max-width:none}
    article :is(th,td),.table-drag-preview>div{box-sizing:border-box;position:relative;border:1px solid color-mix(in srgb,CanvasText 23%,transparent);
      padding:4px 8px;min-width:6em;height:1.9em;font-weight:normal;text-align:start;vertical-align:top}
    :is(th,td)[align=right]{text-align:right}:is(th,td)[align=center]{text-align:center}
    .cell-content,.table-scroll .source-field{display:block;min-height:1.25em;line-height:1.25;overflow-wrap:anywhere}
    td.table-selected,th.table-selected{background:color-mix(in srgb,CanvasText 13%,transparent)}
    .table-drop-guide{position:fixed;z-index:6;pointer-events:none;background:#5879ff}
    .table-drag-source>:is(.cell-content,.source-field){opacity:0}
    .table-drag-preview{position:fixed;z-index:5;display:flex;width:max-content;pointer-events:none;
      overflow:hidden;border-radius:4px;opacity:.7;background:color-mix(in srgb,CanvasText 8%,Canvas);
      box-shadow:0 0 0 1px color-mix(in srgb,CanvasText 24%,transparent),0 4px 14px rgb(0 0 0/.28)}
    .table-drag-preview.column{flex-direction:column}
    .table-drag-preview>div{flex:none;min-width:0}
    .table-drag-preview.row>div+div{border-left-color:transparent}
    .table-drag-preview.column>div+div{border-top-color:transparent}
    .table-handle{appearance:none;position:absolute;display:grid;place-items:center;background:transparent;
      border:0;padding:0;color:CanvasText;z-index:1;touch-action:none;cursor:pointer;-webkit-touch-callout:none;user-select:none;-webkit-user-select:none}
    .table-handle::before{content:"";border-radius:9px;background:color-mix(in srgb,CanvasText 15%,Canvas);
      box-shadow:inset 0 0 0 .5px color-mix(in srgb,CanvasText 18%,transparent)}
    .table-handle::after{content:"";position:absolute;width:12px;height:4px;
      background:radial-gradient(circle, currentColor 1px,transparent 1.5px) 0 0/4px 4px repeat-x}
    .table-handle.column{bottom:100%;left:0;width:100%;height:18px}
    .table-handle.row{right:100%;top:0;width:18px;height:100%}
    .table-handle.column::before{width:100%;height:13px}
    .table-handle.row::before{height:100%;width:13px}
    .table-handle.row::after{transform:rotate(90deg)}
    .table-handle.lifted::before{box-shadow:0 2px 5px color-mix(in srgb,CanvasText 30%,transparent);transform:scale(1.03)}
    .table-handle.selected::before{background:CanvasText}.table-handle.selected{color:Canvas}
    [data-start][role=button]{cursor:pointer}[data-start][role=button] math{pointer-events:none}
    math[display=block]{overflow-x:auto} .nomi-math-block{overflow:auto;padding-block:.15em;margin-block-start:\(ManuscriptTypography.paragraphGap)rem}
    /* Size the highlight from the MathML box without the surrounding text line's strut. */
    [data-formula],.nomi-math-block :is(.katex,.katex-error){display:inline-block;line-height:0;padding:.25em;border-radius:.25em}
    [data-formula] .katex-error,.nomi-math-block .katex-error{line-height:normal}
    [data-formula][data-active-equation],.nomi-math-block[data-active-equation] :is(.katex,.katex-error){
      background:color-mix(in srgb,CanvasText 16%,transparent)}
    .nomi-math-block{text-align:left}.nomi-math-block[data-math-align=center]{text-align:center}
    .nomi-math-block[data-math-align=right]{text-align:right}
    hr{border:0;border-top:1px solid rgba(128,128,128,.28);margin:1em 0}
    \(readerStyles)
    </style></head><body class="\(scrolls ? "standalone" : "embedded")"><main id="page"></main></body></html>
    """
    }
}
