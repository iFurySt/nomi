import SwiftUI
import WebKit
import UniformTypeIdentifiers

// loadHTMLString has no file origin. Serve only the bundled reading faces
// without granting the page file access or embedding font bytes in every note.
final class ManuscriptFonts: NSObject, WKURLSchemeHandler {
    private static let files = Bundle.main.object(forInfoDictionaryKey: "UIAppFonts") as? [String] ?? []

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url, Self.files.contains(url.lastPathComponent),
              let file = Bundle.main.url(forResource: url.lastPathComponent, withExtension: nil),
              let data = try? Data(contentsOf: file, options: .mappedIfSafe),
              let response = HTTPURLResponse(url: url, statusCode: 200, httpVersion: nil,
                  headerFields: ["Content-Type": "font/ttf", "Access-Control-Allow-Origin": "*"]) else {
            task.didFailWithError(URLError(.fileDoesNotExist))
            return
        }
        task.didReceive(response)
        task.didReceive(data)
        task.didFinish()
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}
}

// Keep the system insertion indicator (including its blink, dictation and
// selection behavior). WebKit's line box includes the typeface's leading.
// Clip just the ink, leaving the hit area and keyboard geometry unchanged.
@MainActor final class ManuscriptCursor {
    private weak var cursor: UIView?
    private var observation: NSKeyValueObservation?
    private let mask = CALayer()
    private var positionObservation: NSKeyValueObservation?

    // WebKit can report a new line one frame before UIKit moves the
    // insertion indicator. Moving the document in that frame also lifts
    // the old cursor. Wait for its native position to reach the new row.
    func follow(_ midY: CGFloat, size: CGFloat, in web: WKWebView, commands: ManuscriptPreview.Commands) {
        positionObservation = nil
        let input = web.scrollView
        let target = midY * input.zoomScale
        let bottom = target + ManuscriptTypography.caretHeight(for: size) * input.zoomScale / 2
        let reveal: @MainActor () -> Void = { [weak commands, weak input] in
            if let input { commands?.followInputLine(in: input, bottom: bottom) }
        }
        if cursor?.window == nil { attach(in: web, pointSize: size) }
        guard let cursor, cursor.window != nil, cursor.bounds.height > 0,
              cursor.convert(cursor.bounds, to: input).midY < target - 4 else {
            reveal()
            return
        }
        positionObservation = cursor.layer.observe(\.position) { [weak self, weak input] _, _ in
            MainActor.assumeIsolated {
                guard let self, let input, let cursor = self.cursor,
                      cursor.convert(cursor.bounds, to: input).midY >= target - 4 else { return }
                self.positionObservation = nil
                reveal()
            }
        }
    }

    private var pointSize: CGFloat?

    func attach(in web: WKWebView, pointSize: CGFloat?) {
        self.pointSize = pointSize
        func display(in view: UIView) -> UITextSelectionDisplayInteraction? {
            for interaction in view.interactions {
                if let selection = interaction as? UITextSelectionDisplayInteraction { return selection }
            }
            for child in view.subviews {
                if let selection = display(in: child) { return selection }
            }
            return nil
        }
        guard let indicator = display(in: web)?.cursorView else { return }
        if indicator === cursor { update(); return }
        guard indicator.layer.mask == nil else { return }
        if cursor?.layer.mask === mask { cursor?.layer.mask = nil }
        cursor = indicator
        mask.backgroundColor = UIColor.black.cgColor
        observation = indicator.layer.observe(\.bounds, options: [.initial, .new]) { [weak self] _, _ in
            MainActor.assumeIsolated { self?.update() }
        }
    }

    private func update() {
        guard let cursor, cursor.layer.mask == nil || cursor.layer.mask === mask else { return }
        let bounds = cursor.bounds
        let size = pointSize ?? ManuscriptTypography.Size.body.font(cursor.traitCollection).pointSize
        let height = ManuscriptTypography.caretHeight(for: size)
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        mask.frame = bounds.insetBy(dx: 0, dy: max(0, (bounds.height - height) / 2))
        mask.cornerRadius = bounds.width / 2
        cursor.layer.mask = mask
        CATransaction.commit()
    }
}

// The manuscript has its own formatting and completion actions above the keyboard.
private final class ManuscriptWebView: WKWebView {
    private let emptyAccessory = UIView(frame: .zero)
    override var inputAccessoryView: UIView? { emptyAccessory }
}

// WebKit owns the visible ellipsis and its hit target. Give UIKit an anchor
// only while it presents the menu so nothing covers the toolbar after reflow.
private final class CodeMenuAnchor: UIButton {
    override func point(inside point: CGPoint, with event: UIEvent?) -> Bool { false }

    func present(in web: WKWebView, options: [String: Any]) {
        guard web.window != nil,
              let id = options["id"] as? Int,
              let wrap = options["wrap"] as? Bool, let numbers = options["lineNumbers"] as? Bool,
              let x = options["x"] as? CGFloat, let y = options["y"] as? CGFloat,
              let width = options["width"] as? CGFloat, let height = options["height"] as? CGFloat else { return }
        let scale = web.scrollView.zoomScale
        frame = CGRect(x: x * scale, y: y * scale, width: width * scale, height: height * scale)
        guard web.scrollView.bounds.intersects(frame) else { return }
        func toggle(_ key: String, _ title: String.LocalizationValue, _ icon: String, _ enabled: Bool) -> UIAction {
            UIAction(title: AppLanguage.text(title), image: UIImage(systemName: icon), state: enabled ? .on : .off) { [weak web] _ in
                web?.callAsyncJavaScript("window.applyManuscriptCodeOption(id, key)",
                    arguments: ["id": id, "key": key], in: nil, in: .page, completionHandler: nil)
            }
        }
        menu = UIMenu(children: [
            toggle("wrap", "自动换行", "arrow.turn.down.left", wrap),
            toggle("lineNumbers", "显示行号", "list.number", numbers)
        ])
        isAccessibilityElement = false
        showsMenuAsPrimaryAction = true
        web.scrollView.addSubview(self)
        performPrimaryAction()
    }

    override func contextMenuInteraction(_ interaction: UIContextMenuInteraction, willEndFor configuration: UIContextMenuConfiguration,
                                         animator: UIContextMenuInteractionAnimating?) {
        super.contextMenuInteraction(interaction, willEndFor: configuration, animator: animator)
        if let animator { animator.addCompletion { [weak self] in self?.removeFromSuperview() } }
        else { removeFromSuperview() }
    }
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
        // The first body uses an empty editing key, even with a persistent ID.
        var blockID: String? = nil

        static func readerValues(_ blocks: [Block]) -> [[String: Any]] {
            var values = blocks.map(\.readerValue)
            for line in ManuscriptEmbed.imageLines(blocks.map(\.embed)) {
                for i in line { values[i]["imageCount"] = i == line.lowerBound ? line.count : 0 }
            }
            return values
        }

        var readerValue: [String: Any] {
            var value: [String: Any] = ["key": key, "blockID": blockID ?? key, "source": source, "editable": editable]
            switch embed {
            case .interactive(let source): value["interactiveSource"] = source
            case .canvas(let source): value["canvasSource"] = source
            case .image(let image): value["image"] = image.readerValue
            case .attachment(let file): value["attachment"] = file.readerValue
            case .reference(let target, let icon):
                var link = icon?.readerValue ?? [:]
                link["available"] = target != nil
                value["reference"] = link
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
    let change: (String?, String, [String: Int]) -> Void
    let updateUndo: (Bool, UIView, @escaping () -> Void) -> Void
    let toggleTask: (String, Int) -> Void
    @Binding var tableHeaders: ManuscriptTableHeaders?
    @Binding var height: CGFloat
    var loadCanvasImage: CanvasImageLoader? = nil
    var loadAttachment: AttachmentLoader?
    var attachmentScope = ""
    var enlargedFile = false
    var initialRaw = false
    var closeAttachment: () -> Void = {}
    var enlargeAttachment: (ExpandedFile) -> Void = { _ in }
    var shareAttachment: (ManuscriptAttachment) -> Void = { _ in }
    var openAttachment: (ManuscriptAttachment) -> Void = { _ in }
    var openReference: (String) -> Void = { _ in }
    var moveImage: (String, Int, String?, ManuscriptImage.ListItem?) -> Void = { _, _, _, _ in }
    var selectImage: () -> Void = {}
    var imageAction: (String, Manuscript.ImageAction) -> Void = { _, _ in }
    var previewImage: (ImagePresentation) -> Void = { _ in }
    var properties: [ManuscriptProperty] = []
    var editProperty: (String, Bool) -> Void = { _, _ in }
    var collectionSource = ""
    var collectionAction: (CloudJSON) -> Void = { _ in }
    var codeSettings: (String, String) -> Void = { _, _ in }

    static func needed(for note: Manuscript) -> Bool {
        ManuscriptTextLayout.needsReader(note)
    }

    static func needed(for text: String) -> Bool {
        ManuscriptTextLayout.needsReader(text)
    }

    private static let completedMath = try! NSRegularExpression(pattern:
        #"(?s)(?:\$\$.+?\$\$|(?<![\\$])\$[^\n$]+?\$|\\\(.+?\\\)|\\\[.+?\\\])"#)

    static func hasCompletedMath(in source: String, before offset: Int) -> Bool {
        let text = source as NSString
        guard offset > 0, offset <= text.length else { return false }
        let last = text.substring(with: NSRange(location: offset - 1, length: 1))
        guard last.rangeOfCharacter(from: .whitespacesAndNewlines) != nil,
              text.range(of: "$", options: .literal).location != NSNotFound ||
              text.range(of: "\\", options: .literal).location != NSNotFound else { return false }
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
        var link: ManuscriptLink?
        var equation: Equation?
        var selection = ManuscriptFormatSelection()
        var panelOpen = false
        var resizingImage = false
        var blockTools: BlockToolTarget?
        var keyboardHidden = false
        var pendingSelection: NSRange?

        func blockAction(_ action: String, on target: BlockToolTarget) {
            guard blockTools?.id == target.id else { return }
            web?.callAsyncJavaScript("window.performBlockTool(id, action)",
                arguments: ["id": target.id, "action": action], in: nil, in: .page, completionHandler: nil)
            if action == "done" { blockTools = nil }
        }

        @ObservationIgnored weak var web: WKWebView?

        // Only cross the WebKit bridge while an image toolbar is visible.
        @ObservationIgnored var imageViewport: CGRect? {
            didSet { positionImageTools() }
        }
        @ObservationIgnored weak var imageToolsWeb: WKWebView? {
            didSet { positionImageTools() }
        }

        private func positionImageTools() {
            guard let web = imageToolsWeb, let rect = imageViewport else { return }
            web.callAsyncJavaScript("window.positionImageTools?.(topEdge, bottomEdge)",
                                    arguments: ["topEdge": rect.minY, "bottomEdge": rect.maxY],
                                    in: nil, in: .page, completionHandler: nil)
        }

        func beginEditing(at target: Focus?) {
            guard let web else { return }
            if target != nil { web.becomeFirstResponder() }
            if let range = pendingSelection, let target {
                pendingSelection = nil
                web.callAsyncJavaScript("window.focusManuscriptRange(key, offset, end)",
                    arguments: ["key": target.key, "offset": range.location, "end": NSMaxRange(range)],
                    in: nil, in: .page, completionHandler: nil)
                return
            }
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

        func scrollOwner(of view: UIView) -> UIScrollView? {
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

        // Keep the outer SwiftUI viewport in place when a code block shrinks.
        var foldOffset: CGFloat = 0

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

        @ObservationIgnored var typingToolbarTop: CGFloat?

        // Once the keyboard has settled, reveal only the new insertion line.
        // An embedded reader is as tall as the document. Only its owner moves.
        func followInputLine(in input: UIScrollView, bottom: CGFloat) {
            guard let top = typingToolbarTop, !keyboardHidden, !panelOpen, !measuringKeyboard,
                  !hasPreparedToHide, let scroll = scrollOwner(of: input), let window = scroll.window,
                  !scroll.isDragging, !scroll.isTracking, !scroll.isDecelerating else { return }
            let y = input.convert(CGPoint(x: 0, y: bottom), to: window).y
            let lift = y + 12 - top
            guard lift > 0.5 else { return }
            scroll.setContentOffset(CGPoint(x: scroll.contentOffset.x, y: scroll.contentOffset.y + lift), animated: false)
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
                  start >= 0, length >= 0, start <= source.utf16.count, length <= source.utf16.count - start else { return }
            let range = NSRange(location: start, length: length)
            if format == .link {
                link = ManuscriptLink(key: key, source: source, selection: range)
                return
            }
            guard let change = format.change(in: source as NSString, selection: range) else { return }
            let next = (source as NSString).replacingCharacters(in: change.range, with: change.text)
            let from = change.range.location + change.selection.location
            _ = try? await web.callAsyncJavaScript("window.applyManuscriptFormat(base,source,from,to,key,requested)",
                arguments: ["key": key, "base": source, "source": next, "from": from, "to": from + change.selection.length,
                            "requested": ["location": start, "length": length]],
                in: nil, contentWorld: .page)
        }
    }

    func makeCoordinator() -> Coordinator { Coordinator(self) }
    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        context.coordinator.images.load = loadCanvasImage
        config.setURLSchemeHandler(ManuscriptFonts(), forURLScheme: "nomi-font")
        context.coordinator.images.installInReader(config)
        // Respect the manuscript viewport during both focus and two-finger gestures.
        config.ignoresViewportScaleLimits = false
        let scripts = config.userContentController
        config.allowsInlineMediaPlayback = true
        scripts.addScriptMessageHandler(context.coordinator, contentWorld: .page, name: "readAttachment")
        scripts.add(context.coordinator, name: "manuscript")
        scripts.addUserScript(WKUserScript(source: "window.nativeBlockTools = true",
                                          injectionTime: .atDocumentStart, forMainFrameOnly: true))
        if let script = Self.script {
            scripts.addUserScript(WKUserScript(source: script, injectionTime: .atDocumentEnd, forMainFrameOnly: true))
        }
        let web = ManuscriptWebView(frame: .zero, configuration: config)
        web.addInteraction(context.coordinator.tableMenu)
        context.coordinator.imagePan.commands = commands
        web.addGestureRecognizer(context.coordinator.imagePan)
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
        if scrolls {
            context.coordinator.readingObservation = context.environment.readingControls?.observe(web.scrollView)
        } else {
            // WebKit can scroll its disabled inner view to reveal the caret
            // before SwiftUI commits the new page height. Do not show that
            // transient origin underneath the outer document scroll.
            context.coordinator.readingObservation = web.scrollView.observe(\.contentOffset) { scroll, _ in
                guard !scroll.isScrollEnabled, abs(scroll.contentOffset.y) > 0.1 else { return }
                scroll.setContentOffset(CGPoint(x: scroll.contentOffset.x, y: 0), animated: false)
            }
        }
        web.accessibilityIdentifier = "markdownPreview"
        context.coordinator.loadPage(web)
        return web
    }

    static func dismantleUIView(_ web: WKWebView, coordinator: Coordinator) {
        coordinator.dismissCodeMenu()
        coordinator.cancelAttachmentReads()
        web.configuration.userContentController.removeScriptMessageHandler(forName: "readAttachment", contentWorld: .page)
        if coordinator.preview.commands.imageToolsWeb === web { coordinator.preview.commands.imageToolsWeb = nil }
        web.configuration.userContentController.removeScriptMessageHandler(forName: "manuscript")
    }

    func updateUIView(_ web: WKWebView, context: Context) {
        // The transparent page sits over SwiftUI's canvas, so WebKit cannot infer its contrast.
        web.scrollView.indicatorStyle = context.environment.colorScheme == .dark ? .white : .black
        context.coordinator.images.load = loadCanvasImage
        if context.coordinator.preview.attachmentScope != attachmentScope {
            context.coordinator.resetAttachments()
        }
        context.coordinator.preview = self
        context.coordinator.update(web, active: context.environment.scenePhase == .active)
    }

    final class Coordinator: NSObject, WKScriptMessageHandler, WKNavigationDelegate, UIEditMenuInteractionDelegate {
        var readingObservation: NSKeyValueObservation?
        let images = CanvasImageScheme()
        var attachmentJobs: [Int: Task<Void, Never>] = [:]
        var attachmentBytes = AttachmentBytes()

        func resetAttachments() {
            cancelAttachmentReads()
            title = nil
            preview.commands.blockTools = nil
        }

        func cancelAttachmentReads() {
            for job in attachmentJobs.values { job.cancel() }
            attachmentJobs.removeAll()
            attachmentBytes = AttachmentBytes()
        }

        private var sceneFiles: [String: [String: ManuscriptAttachment]] = [:]

        func currentFile(_ key: String, item: String? = nil) -> ManuscriptAttachment? {
            guard let embed = displayed.first(where: { $0.key == key })?.embed,
                  preview.blocks.first(where: { $0.key == key })?.embed == embed else { return nil }
            if case .canvas = embed, let item { return sceneFiles[key]?[item] }
            if case .attachment(let file) = embed, item == nil { return file }
            return nil
        }

        private func preference(_ key: String) -> String {
            "attachmentView." + CloudAPI.identifier(preview.attachmentScope + "/" + key).uuidString
        }

        private func readerBlocks() -> [CloudJSON] {
            var blocks = Block.readerValues(preview.blocks)
            sceneFiles.removeAll()
            for i in blocks.indices {
                if let source = blocks[i]["canvasSource"] as? String, preview.loadAttachment != nil {
                    let files = ManuscriptAttachment.placedFiles(in: source)
                    sceneFiles[preview.blocks[i].key] = files
                    blocks[i]["canvasFiles"] = files.mapValues(\.readerValue)
                }
                guard blocks[i]["attachment"] != nil else { continue }
                if preview.enlargedFile {
                    blocks[i]["enlarged"] = true
                    blocks[i]["initialRaw"] = preview.initialRaw
                }
                else if preview.loadAttachment != nil {
                    let token = preference(preview.blocks[i].key)
                    blocks[i]["fileScope"] = token
                    blocks[i]["fileMode"] = UserDefaults.standard.string(forKey: token) ?? "preview"
                }
            }
            return blocks
        }
        let imagePan = ManuscriptImagePan()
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
        private var blockChanged = false
        private let insertionCursor = ManuscriptCursor()
        private var insertedText: String?
        private var keyboardImage: String?
        private var wasEditing = false
        private var revealed: UUID?
        init(_ preview: ManuscriptPreview) { self.preview = preview }

        private weak var codeMenu: CodeMenuAnchor?
        func dismissCodeMenu() {
            codeMenu?.contextMenuInteraction?.dismissMenu()
            codeMenu?.removeFromSuperview()
            codeMenu = nil
        }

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
            dismissCodeMenu()
            cancelAttachmentReads()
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
            preview.commands.blockTools = nil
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
            // A focus or layout update can arrive before SwiftUI supplies the
            // shorter draft. Don't spend the keyboard restore on the old blocks.
            if keyboardImage != nil, preview.editing, !preview.readOnly, displayed == preview.blocks { return }
            // A toolbar state change can render before the draft gains the new paragraph.
            if let insertedText, !preview.readOnly, !preview.blocks.contains(where: { $0.key == insertedText }) { return }
            // During input WebKit owns the live DOM and sends draft changes to Swift.
            // Feeding a draft back on each keystroke would break selection and IME.
            if preview.editing && title != nil && !preview.readOnly && !blockChanged {
                if began {
                    preview.commands.beginEditing(at: preview.focus)
                }
                return
            }
            guard blockChanged || ended || title != preview.title || displayed != preview.blocks ||
                    locked != preview.readOnly || properties != preview.properties || collectionSource != preview.collectionSource else { return }
            blockChanged = false
            title = preview.title
            collectionSource = preview.collectionSource
            displayed = preview.blocks
            imagePan.isEnabled = !preview.readOnly && displayed.contains {
                if case .image = $0.embed { return true }
                return false
            }
            properties = preview.properties
            locked = preview.readOnly
            let currentNavigation = navigation
            let paragraph = insertedText
            insertedText = nil
            let resumeImage = keyboardImage
            keyboardImage = nil
            let offset = restoreOffset
            web.callAsyncJavaScript("""
                if (ended) window.endManuscriptEditing();
                window.showManuscript(title, blocks, readOnly, properties, collectionSource, keyboardImage);
                if (panelOpen) window.setManuscriptFormatPanel(true);
                if (restoreScroll) window.scrollTo(0, offset);
                """, arguments: ["ended": ended, "panelOpen": preview.commands.panelOpen && preview.editing, "restoreScroll": offset != nil, "offset": offset ?? 0,
                "title": preview.title, "readOnly": preview.readOnly, "keyboardImage": resumeImage ?? "",
                "collectionSource": collectionSource, "blocks": readerBlocks(), "properties": properties.map(\.json)
            ], in: nil, in: .page) { [weak self] result in
                guard let self, self.navigation === currentNavigation, case .success = result else { return }
                self.restoreOffset = nil
                if let paragraph, self.preview.editing, self.displayed.contains(where: { $0.key == paragraph }) {
                    self.preview.commands.beginEditing(at: .init(key: paragraph, offset: 0))
                    return
                }
                guard began, self.preview.editing else { return }
                self.preview.commands.beginEditing(at: self.preview.focus)
            }
        }
        func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
            guard let data = message.body as? [String: Any], let type = data["type"] as? String, let key = data["key"] as? String else { return }
            switch type {
            case "blockTools":
                guard message.frameInfo.isMainFrame, message.webView === preview.commands.web else { return }
                guard !preview.readOnly, let tools = data["value"] as? CloudJSON,
                      let bytes = try? JSONSerialization.data(withJSONObject: tools),
                      let target = try? JSONDecoder().decode(BlockToolTarget.self, from: bytes) else {
                    preview.commands.blockTools = nil
                    preview.commands.resizingImage = false
                    return
                }
                if target.kind == "photo", tools["keyboard"] as? Bool != true, preview.editing {
                    preview.selectImage()
                }
                preview.commands.blockTools = target
            case "removeEmbed":
                guard !preview.readOnly, message.frameInfo.isMainFrame, message.webView === preview.commands.web,
                      let embed = displayed.first(where: { $0.key == key })?.embed,
                      embed == preview.blocks.first(where: { $0.key == key })?.embed else { return }
                switch embed {
                case .attachment, .reference:
                    blockChanged = true
                    preview.imageAction(key, .removeEmbed)
                default: break
                }
            case "imageResizing":
                guard message.frameInfo.isMainFrame, message.webView === preview.commands.web else { return }
                preview.commands.resizingImage = !preview.readOnly && data["value"] as? Bool == true
            case "imageTools":
                guard message.frameInfo.isMainFrame, !preview.scrolls, message.webView === preview.commands.web else { return }
                let visible = data["value"] as? Bool == true
                preview.commands.imageToolsWeb = visible ? message.webView : nil
                if !visible { preview.commands.resizingImage = false }
                if visible, !preview.readOnly, preview.editing { preview.selectImage() }
            case "imageAction":
                guard message.frameInfo.isMainFrame,
                      let info = data["value"] as? CloudJSON, let action = info["action"] as? String,
                      let index = displayed.firstIndex(where: { $0.key == key }),
                      let embed = displayed[index].embed,
                      embed == preview.blocks.first(where: { $0.key == key })?.embed else { return }
                let image = embed.photo
                if action == "preview", var image, let width = info["width"] as? Double, let height = info["height"] as? Double,
                   width > 0, height > 0, width.isFinite, height.isFinite {
                    // A toolbar preview can precede the crop edit's round trip through SwiftUI.
                    if !preview.readOnly, image.allowsLayout {
                        if let crop = ManuscriptImage.Crop(info["crop"] as? CloudJSON) { image.crop = crop }
                        else if info["crop"] is NSNull { image.crop = nil }
                    }
                    preview.previewImage(.init(id: key, image: image, size: CGSize(width: width, height: height)))
                    return
                }
                guard !preview.readOnly, displayed.map(\.key) == preview.blocks.map(\.key) else { return }
                switch action {
                case "delete" where image != nil:
                    if preview.editing, info["keyboard"] as? Bool == true { keyboardImage = key }
                    blockChanged = true
                    preview.imageAction(key, .delete)
                case "crop" where image?.allowsLayout == true:
                    let crop = ManuscriptImage.Crop(info["crop"] as? CloudJSON)
                    guard crop != nil || info["crop"] is NSNull, image?.crop != crop else { return }
                    blockChanged = true
                    preview.imageAction(key, .crop(crop))
                case "resize" where image?.allowsLayout == true:
                    guard let width = info["width"] as? Double, (10...100).contains(width) else { return }
                    let neighbor = info["neighbor"] as? String
                    if let neighbor {
                        guard displayed.indices.contains(index + 1), displayed[index + 1].key == neighbor,
                              displayed[index + 1].embed == preview.blocks[index + 1].embed else { return }
                    }
                    blockChanged = true
                    preview.imageAction(key, .resize(width: width, neighbor: neighbor))
                case "left", "center", "right":
                    if preview.editing, info["keyboard"] as? Bool == true { keyboardImage = key }
                    blockChanged = true
                    preview.imageAction(key, .align(action))
                case "caption" where image?.allowsCaption == true:
                    preview.imageAction(key, .caption(image?.caption ?? ""))
                case "removeParagraph" where preview.editing:
                    guard let paragraph = info["paragraph"] as? String, displayed.indices.contains(index + 1),
                          displayed[index + 1].key == paragraph, displayed[index + 1].editable,
                          preview.blocks[index + 1].source.isBlankManuscriptRow else { return }
                    if image == nil, displayed.indices.contains(index + 2), displayed[index + 2].editable {
                        insertedText = displayed[index + 2].key
                    }
                    if preview.editing, info["keyboard"] as? Bool == true { keyboardImage = key }
                    blockChanged = true
                    preview.imageAction(key, .removeParagraph(paragraph))
                case "insert":
                    let id = "text." + UUID().uuidString.lowercased()
                    insertedText = id
                    blockChanged = true
                    preview.imageAction(key, .insertParagraph(id))
                default: break
                }
            case "moveImage":
                guard message.frameInfo.isMainFrame, !preview.readOnly,
                      let drop = data["value"] as? [String: Any],
                      let index = drop["index"] as? Int, displayed.indices.contains(index),
                      displayed.map(\.key) == preview.blocks.map(\.key),
                      case .image = displayed.first(where: { $0.key == key })?.embed else { return }
                blockChanged = true
                preview.moveImage(key, index, drop["beside"] as? String, ManuscriptImage.ListItem(drop["listItem"] as? CloudJSON))
            case "reference":
                guard message.frameInfo.isMainFrame,
                      case .reference(let target?, _) = displayed.first(where: { $0.key == key })?.embed,
                      case .reference(let current?, _) = preview.blocks.first(where: { $0.key == key })?.embed,
                      target == current else { return }
                preview.openReference(target)
            case "closeAttachment":
                guard preview.enlargedFile, message.frameInfo.isMainFrame, message.webView === preview.commands.web else { return }
                preview.closeAttachment()
            case "attachment", "enlargeAttachment", "attachmentMode", "shareAttachment":
                let options = data["value"] as? CloudJSON
                let item = options?["item"] as? String
                guard message.frameInfo.isMainFrame, message.webView === preview.commands.web,
                      let file = currentFile(key, item: item),
                      options == nil || options?["digest"] as? String == file.digest else { return }
                if type == "attachmentMode" {
                    guard item == nil, !preview.readOnly, let mode = data["value"] as? String,
                          ["preview", "card", "inline"].contains(mode) else { return }
                    UserDefaults.standard.set(mode == "preview" ? nil : mode, forKey: preference(key))
                } else if type == "enlargeAttachment", preview.loadAttachment != nil, !preview.enlargedFile {
                    preview.enlargeAttachment(.init(file: file, raw: options?["raw"] as? Bool == true))
                } else if type == "shareAttachment" {
                    preview.shareAttachment(file)
                } else { preview.openAttachment(file) }
            case "copyCode":
                if let text = data["value"] as? String { UIPasteboard.general.string = text }
            case "codeFold":
                guard !preview.scrolls, message.frameInfo.isMainFrame, let web = message.webView,
                      let height = data["value"] as? CGFloat, let scroll = preview.commands.scrollOwner(of: web) else { return }
                let offset = max(0, scroll.contentOffset.y + scroll.adjustedContentInset.top)
                if scroll.contentSize.height - height < offset + scroll.bounds.height {
                    preview.commands.foldOffset = offset
                }
            case "codeMenu":
                guard message.frameInfo.isMainFrame, let web = message.webView,
                      let options = data["value"] as? [String: Any] else { return }
                dismissCodeMenu()
                let anchor = CodeMenuAnchor()
                codeMenu = anchor
                anchor.present(in: web, options: options)
            case "codeSettings":
                if !preview.readOnly, let source = data["value"] as? String {
                    preview.codeSettings(key, source)
                }
            case "collection":
                if let action = data["value"] as? CloudJSON { preview.collectionAction(action) }
            case "property":
                if !preview.readOnly, let id = data["value"] as? String { preview.editProperty(id, data["key"] as? String == "definition") }
            case "inputLine":
                guard message.frameInfo.isMainFrame, let web = message.webView, web === preview.commands.web,
                      let line = data["value"] as? [CGFloat], line.count == 2, line.allSatisfy(\.isFinite) else { return }
                insertionCursor.follow(line[0], size: line[1], in: web, commands: preview.commands)
            case "height":
                if !preview.scrolls, let h = data["value"] as? Double, h.isFinite, h >= 0 { preview.height = ceil(h) }
            case "formatSelection":
                if let offsets = data["value"] as? [Int], offsets.count == 2 {
                    preview.commands.selection = .init(key: key, inTitle: data["inTitle"] as? Bool ?? false, range: NSRange(location: offsets[0], length: offsets[1]))
                }
            case "tableCell":
                preview.tableHeaders = (data["value"] as? String).flatMap(ManuscriptTableHeaders.init(rawValue:))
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
                if !preview.readOnly {
                    preview.commands.keyboardHidden = false
                    preview.edit()
                    if let web = message.webView {
                        let size = (data["value"] as? CloudJSON)?["pointSize"] as? CGFloat
                        insertionCursor.attach(in: web, pointSize: size)
                    }
                }
            case "title", "body":
                if !preview.readOnly, let source = data["value"] as? String {
                    preview.change(type == "title" ? nil : key, source, data["listImages"] as? [String: Int] ?? [:])
                }
            case "undo":
                if let enabled = data["value"] as? Bool, let web = message.webView {
                    preview.updateUndo(enabled, web) { [weak web] in web?.evaluateJavaScript("document.execCommand('undo')") }
                }
            case "task":
                if !preview.readOnly, let offset = data["value"] as? Int {
                    blockChanged = true
                    preview.toggleTask(key, offset)
                }
            case "link":
                guard message.frameInfo.isMainFrame, let value = data["value"] as? [String: Any],
                      let href = value["href"] as? String else { return }
                if preview.editing && !preview.readOnly {
                    guard let source = value["source"] as? String, let label = value["label"] as? String,
                          let from = value["from"] as? Int, let length = value["length"] as? Int else { return }
                    preview.commands.link = ManuscriptLink(key: key, source: source,
                        selection: NSRange(location: from, length: length), tappedLabel: label, href: href)
                } else if let url = ManuscriptLink.url(href) { UIApplication.shared.open(url) }
            default: break
            }
        }
    }

    private static func headingStyle(_ size: ManuscriptTypography.Size) -> String {
        "font-size:\(size.scale)rem;line-height:\(size.lineHeight);--before:\(size.before)rem;--after:\(size.after)rem"
    }

    static func page(scrolls: Bool, margins: EdgeInsets) -> String {
        """
    <!doctype html><html lang="\(AppLanguage.current.rawValue)"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,minimum-scale=1,maximum-scale=1,user-scalable=no,viewport-fit=cover">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src nomi-image: data:; media-src blob:; font-src nomi-font:; style-src 'unsafe-inline'">
    <style>
    @font-face{font-family:Spectral;src:url(nomi-font://reader/Spectral-Regular.ttf)}
    @font-face{font-family:Spectral;src:url(nomi-font://reader/Spectral-Bold.ttf);font-weight:700}
    @font-face{font-family:Spectral;src:url(nomi-font://reader/Spectral-Italic.ttf);font-style:italic}
    @font-face{font-family:Spectral;src:url(nomi-font://reader/Spectral-BoldItalic.ttf);font-style:italic;font-weight:700}
    :root{color-scheme:light dark;font:-apple-system-body;-webkit-text-size-adjust:100%;color:CanvasText}
    @media (prefers-color-scheme:light) and (not (prefers-contrast:more)){#page{color:#303030}}
    #page,.heading-field>:not(:first-child){font:400 \(ManuscriptTypography.Size.body.scale)rem/\(ManuscriptTypography.bodyLineHeight) Spectral,"PingFang SC",-apple-system,sans-serif}
    .table-scroll{font-family:-apple-system,sans-serif}
    /* Let PingFang center its own metrics within the shared line. Stay inline for wrapping. */
    .han{letter-spacing:\(ManuscriptTypography.hanTracking)em;font-family:"PingFang SC",Spectral,sans-serif;vertical-align:top}
    *{box-sizing:border-box}body{margin:0}
    #page{--left:\(margins.leading)px;--right:\(margins.trailing)px;padding-inline:var(--left) var(--right);
      display:flow-root;overflow-wrap:anywhere}
    #page{--top:\(margins.top)px;padding-top:calc(var(--top) + \(ManuscriptTypography.topInset)px)}
    body.standalone #page{--bottom:\(margins.bottom)px;padding-bottom:calc(var(--bottom) + \(ManuscriptTypography.bottomInset)px)}
    #page{--paragraph:\(ManuscriptTypography.paragraphGap)rem;\(ManuscriptTypography.readerSpacing)}
    #title{font-size:\(ManuscriptTypography.Size.title.scale)rem;line-height:\(ManuscriptTypography.Size.title.lineHeight);font-weight:var(--prose-title-weight);margin:0 0 \(ManuscriptTypography.Size.title.after)rem}
    h1,h2,h3,h4,h5,h6{font-weight:var(--prose-minor-weight);margin:var(--before) 0 var(--after)}
    h1,h2{font-weight:var(--prose-major-weight)}
    h1{\(headingStyle(.heading))}
    h2{\(headingStyle(.subheading))}
    h3{\(headingStyle(.minorHeading))}
    h4{\(headingStyle(.heading4))}
    h5{\(headingStyle(.heading5))}
    h6{\(headingStyle(.heading6))}
    article>:first-child{margin-top:0}
    aside{color:GrayText}article+article,aside+article,article+aside{margin-top:var(--paragraph)}
    /* After image removal, keep the same pitch across the remaining prose blocks. */
    article:has(>:is(p,[data-blank-line],.blank-field):last-child)+article:has(>:is(p,[data-blank-line]):first-child){margin-top:var(--paragraph-gap)}
    article:has(>:is(p,ul,ol,[data-blank-line],.blank-field):last-child)+article:has(>:is(ul,ol):first-child),
    article:has(>:is(ul,ol):last-child)+article:has(>:is(p,[data-blank-line]):first-child){margin-top:var(--boundary-gap,var(--list-gap))}
    article:has(>:is(ul,ol):first-child>li.task-list-item),
    article:has(>:is(ul,ol):last-child>li.task-list-item)+article{--boundary-gap:var(--task-outer-gap)}
    p,ul,ol,blockquote,pre,.code-section,.nomi-math-block{margin:0 0 var(--paragraph)}
    article>:is(p,ul,ol):has(+:is(ul,ol)),article>:is(ul,ol):has(+p){margin-bottom:var(--list-gap)}
    article>:is(ul,ol):has(>li.task-list-item),
    article>:is(p,ul,ol,[data-list-separator]):has(+:is(ul,ol)>li.task-list-item),
    article>:is(ul,ol):has(>li.task-list-item)+[data-list-separator]{--list-gap:var(--task-outer-gap)}
    /* An empty paragraph after exiting a list has the same gap as saved prose. */
    article>[data-list-separator],article>:is(ul,ol)+[data-paragraph-separator],
    li .paragraph-field>[data-paragraph-separator]{--space:var(--list-gap)}
    blockquote,.code-section{margin-block:var(--paragraph)}
    [data-blank-line]+:is(blockquote,.code-section){margin-top:0}
    article>:last-child{margin-bottom:0}
    /* A Markdown block boundary must not replace the heading's own margins. */
    article+article>:is(h1,h2,h3,h4,h5,h6):first-child{margin-top:var(--before)}
    article:has(+article)>:is(h1,h2,h3,h4,h5,h6):last-child{margin-bottom:var(--after)}
    article:has(>:is(h1,h2,h3,h4,h5,h6):last-child)+article{margin-top:0}
    article:has(>:is(h1,h2,h3,h4,h5,h6):last-child)+article>:first-child{margin-top:0}
    ul,ol{padding-inline-start:1.45em}
    li>p{margin:0}li>p+p{margin-top:var(--nested-gap)}
    li+li{margin-top:var(--item-gap)}li>ul,li>ol{margin:var(--nested-gap) 0 0}
    /* A loose list already supplies the gap through its Markdown separator. */
    li>[data-paragraph-separator]+:is(ul,ol){margin-top:0}
    li.task-list-item,li :is(ul,ol):has(>li.task-list-item){--nested-gap:0px}
    li+.task-list-item{margin-top:var(--task-gap)}
    li:has(>[data-paragraph-separator]:last-child)+li{margin-top:0}
    li>[data-paragraph-separator]{--space:var(--nested-gap)}
    li>[data-paragraph-separator]:last-child{--space:var(--item-gap)}
    .task-list-item>[data-paragraph-separator]:last-child{--space:var(--task-gap)}
    li::marker{color:currentColor}.task-list-item{list-style:none}
    ::highlight(nomi-search){background-color:rgb(255 198 55 / 45%)}
    ::highlight(format-selection){background-color:color-mix(in srgb, CanvasText 22%, transparent)}
    #page[contenteditable],article[data-body-input]{outline:none}
    article[data-body-input] li>span[data-start]:only-child:empty{display:block;min-height:1lh}
    article[data-body-input] :is([data-paragraph-separator],.prose-gap){visibility:hidden}
    #page[contenteditable]>:not(article[data-body-input],[data-title-input]),
    article[data-body-input]>:not(p,ol,ul,[data-blank-line],.source-field),
    article[data-body-input] :is(.task-list-item,.image-line,[data-formula],.nomi-math-block,table,pre,blockquote){-webkit-user-modify:read-only}
    [hidden]{display:none!important}.source-field{outline:none;white-space:pre-wrap;overflow-wrap:anywhere;min-width:1px}
    .source-field.empty-inline{display:inline-block!important;vertical-align:top}
    :is(h1,h2,h3,h4,h5,h6)>span[data-start]:empty{display:block;min-height:1lh}
    .heading-field[data-heading-hint]::before{content:attr(data-heading-hint);position:absolute;pointer-events:none;-webkit-user-select:none;font-family:system-ui;color:color-mix(in srgb,CanvasText 42%,transparent)}
    .heading-field>:first-child{font:inherit;margin:0}
    .heading-field>:not(:first-child){margin:0}
    .heading-fragment:not(.splitting)>:first-child{display:inline}
    .heading-field.after-mark>:first-child:not(:only-child):has(>br:only-child){display:none}
    .heading-field>:nth-child(2){margin-top:var(--after)}
    .paragraph-field.splitting{display:block!important}
    article>p .prose-gap{display:block;height:var(--enter-gap)}
    article>p>[data-ends-block]+br{display:none}
    li .paragraph-field:not(.empty-inline)>br:last-child,
    article>p>.paragraph-field:not(.empty-inline)>br:last-child,
    article>p>.paragraph-field>.han:last-child>br:last-child,
    article>p>.paragraph-field [data-joined]{display:none}
    [data-inline-head]>div:first-child{height:0;overflow:hidden}
    .paragraph-field [data-before-text]{margin-bottom:var(--enter-gap)}
    .paragraph-field [data-prose-row],
    /* After a structural break WebKit may clone the heading tag for
       subsequent editable rows instead of producing divs. */
    .source-field>[data-paragraph-separator]~*+*{padding-top:var(--enter-gap)}
    /* The focused field copies its hidden blank row's margin. Structural
       Markdown separators already carry their own block spacing. */
    article>:is(p,.blank-field,[data-blank-line]:not([data-paragraph-separator])) + [data-blank-line]:not([data-paragraph-separator]),
    article>:is(.blank-field,[data-blank-line]:not([data-paragraph-separator])) + :is(p,ul,ol){margin-top:var(--enter-gap)}
    [data-blank-line]{min-height:1lh}
    [data-paragraph-separator]{
      min-height:0;line-height:var(--space,var(--paragraph));height:var(--space,var(--paragraph))}
    h6+[data-paragraph-separator]{--space:\(ManuscriptTypography.Size.heading6.after)rem}
    h5+[data-paragraph-separator]{--space:\(ManuscriptTypography.Size.heading5.after)rem}
    h4+[data-paragraph-separator]{--space:\(ManuscriptTypography.Size.heading4.after)rem}
    h3+[data-paragraph-separator]{--space:\(ManuscriptTypography.Size.minorHeading.after)rem}
    h2+[data-paragraph-separator]{--space:\(ManuscriptTypography.Size.subheading.after)rem}
    h1+[data-paragraph-separator]{--space:\(ManuscriptTypography.Size.heading.after)rem}
    :is(h1,h2,h3,h4,h5,h6)+:is(h1,h2,h3,h4,h5,h6),
    :is(h1,h2,h3,h4,h5,h6)+[data-paragraph-separator]+:is(h1,h2,h3,h4,h5,h6){margin-top:0}
    .heading-field>[data-paragraph-separator]:nth-child(2){margin-top:0}
    :is(article,blockquote,li)>:has(+[data-paragraph-separator]){margin-bottom:0}
    :is([data-blank-line],.blank-field)+.nomi-math-block{margin-top:0}
    [data-paragraph-separator]+:is(h1,h2,h3,h4,h5,h6){margin-top:calc(var(--before) - var(--paragraph))}
    :where([data-blank-line]:not([data-paragraph-separator]),.blank-field)+:is(h1,h2,h3,h4,h5,h6){margin-top:0}
    :is(article,blockquote,li)>:is(p,ul,ol,blockquote,pre,.code-section):has(+[data-blank-line]){margin-bottom:0}
    article>:is(ul,ol):has(+[data-blank-line]:not([data-paragraph-separator])){margin-bottom:var(--list-gap)}
    blockquote>:last-child{margin-bottom:0}
    .editing-equation>:not(.equation-preview){display:none!important}
    .task-list-item,.task-list-item>p:first-child{position:relative;min-block-size:1lh}
    .task-list-item input[type=checkbox]{position:absolute;inset-inline-end:calc(100% + .4em);inset-block-start:.5lh;
      translate:0 -50%;margin:0;font:inherit;inline-size:max(16px,1em);block-size:max(16px,1em)}
    a{color:light-dark(#0969cc,#72b5ff);text-decoration:none;overflow-wrap:anywhere;-webkit-touch-callout:none}
    a:active{background:color-mix(in srgb,currentColor 10%,transparent)}
    code,pre{font-family:ui-monospace,monospace;background:rgba(128,128,128,.14);border-radius:4px}
    code{font-size:.91em;padding:.06em .22em}pre{padding:.75em;overflow:auto}pre code{background:transparent;padding:0}
    @media (prefers-color-scheme:dark) and (prefers-contrast:no-preference){
      code:not(pre code){background:#37373a;padding:.09em .30em;-webkit-box-decoration-break:clone;box-decoration-break:clone}
      code:not(pre code,a code){color:#f4f4f5}
    }
    blockquote{margin-inline:0;border-inline-start:2px solid rgba(128,128,128,.42);padding-inline-start:.75em;color:-apple-system-secondary-label}
    table{border-collapse:collapse;margin:0;max-width:none}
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
