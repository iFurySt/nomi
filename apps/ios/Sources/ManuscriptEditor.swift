import SwiftUI
import WebKit

// The scroll owner may be TextKit, WebKit, or the outer multi-block
// scroll view. Count actual travel, excluding elastic overscroll at both ends.
@Observable final class ReadingControls {
    private(set) var hidden = false
    @ObservationIgnored private var travel: CGFloat = 0
    @ObservationIgnored var scrolling = false

    func reveal() {
        travel = 0
        hidden = false
    }

    func moved(from old: CGFloat, to new: CGFloat, limit: CGFloat) {
        let y = min(limit, max(0, new))
        if y <= 2 { reveal(); return }
        let delta = y - min(limit, max(0, old))
        travel = hidden ? min(0, travel + delta) : max(0, travel + delta)
        if travel >= 48 { hidden = true; travel = 0 }
        if travel <= -16 { reveal() }
    }

    // Each surface owns its token. While unfolding, SwiftUI can create a new
    // surface before dismantling the previous one.
    func observe(_ scroll: UIScrollView) -> NSKeyValueObservation {
        scroll.observe(\.contentOffset, options: [.old]) { [weak self] view, change in
            guard let old = change.oldValue, view.window != nil, view.isDragging || view.isDecelerating else { return }
            let inset = view.adjustedContentInset
            self?.moved(from: old.y + inset.top, to: view.contentOffset.y + inset.top,
                        limit: view.contentSize.height + inset.top + inset.bottom - view.bounds.height)
        }
    }
}

extension EnvironmentValues {
    @Entry var readingControls: ReadingControls? = nil
}

enum ManuscriptCaret: Equatable {
    case title, end
    case position(block: String, offset: Int)
}

extension ManuscriptTypography {
    static func pageMargins(width: CGFloat, rail: EdgeInsets, fullWidth: Bool = false) -> EdgeInsets {
        let leading = rail.leading + (rail.leading > 0 ? railGutter : gutter)
        let trailing = rail.trailing + (rail.trailing > 0 ? railGutter : gutter)
        let extra = fullWidth ? 0 : max(0, (width - leading - trailing - columnWidth) / 2)
        return EdgeInsets(top: 0, leading: leading + extra, bottom: 0, trailing: trailing + extra)
    }
}

struct ManuscriptEditor: View {
    @Environment(\.horizontalSizeClass) private var horizontal
    @Environment(\.verticalSizeClass) private var vertical
    @Environment(\.readingControls) private var controls
    @ScaledMetric(relativeTo: .body) private var blockGap: CGFloat = 10
    @Binding var draft: Manuscript
    let textRail: EdgeInsets
    let nativeToolbar: Bool
    let editing: Bool
    let keyboardSession: ManuscriptKeyboardSession?
    let readOnly: Bool
    let caret: ManuscriptCaret?
    let children: [Manuscript]
    let beginEditing: (ManuscriptCaret) -> Void
    let finishEditing: () -> Void
    let toggleTask: (String, Int) -> Void
    let editingChanged: (_ input: UITextView, _ began: Bool) -> Void
    let richUndo: (Bool, UIView, @escaping () -> Void) -> Void
    let richLayout: Bool
    var loadCanvasImage: CanvasImageLoader? = nil
    @State private var expandedFile: ExpandedFile?
    @State private var sharedFile: ManuscriptAttachment?
    var attachmentScope = "local"
    var loadAttachment: AttachmentLoader = { _ in throw LibraryError.unsupported }
    @State private var attachment: ManuscriptAttachment?
    @State private var importSource: AttachmentSource?
    @State private var importSelection = ManuscriptFormatSelection()
    @State private var importResult: Result<ManuscriptImport, Error>?
    @State private var importError: String?
    @State private var importRevision = 0

    private func finishImport() {
        keyboardSession?.importingAttachment = false
        defer { importResult = nil }
        guard editing, !readOnly else { return }
        do {
            if let importResult {
                let focus = try draft.insert(importResult.get(), at: importSelection)
                commands.selection = focus
                richFocus = .init(key: focus.key, offset: focus.range.location)
                // WebKit owns live fields while editing. Rebuild once after splitting the current block.
                importRevision += 1
            } else if !previewBlocks.isEmpty {
                commands.beginEditing(at: .init(key: importSelection.key, offset: importSelection.range.location))
            } else {
                blockFields.object(forKey: importSelection.key as NSString)?.becomeFirstResponder()
            }
        } catch { importError = error.localizedDescription }
    }

    @State private var photoPreview: ImagePresentation?
    @State private var photoCaption: ImageCaptionDraft?
    var editImage: (String, Manuscript.ImageAction) -> Void = { _, _ in }
    var moveImage: (String, Int, String?, ManuscriptImage.ListItem?) -> Void = { _, _, _, _ in }
    var properties: [ManuscriptProperty] = []
    var editProperty: (String, Bool) -> Void = { _, _ in }
    var lockedChildren = Set<UUID>()
    var collectionLibrary: [Manuscript] = []
    var collectionAction: (CloudJSON) -> Void = { _ in }
    var codeSettings: (String, String) -> Void = { _, _ in }
    var openReference: (String) -> Void = { _ in }
    @State private var keyboardVisible = false
    @State private var toolbarTop: CGFloat?
    @State private var formatPanelHeight: CGFloat = 0
    @State private var tableHeaders: ManuscriptTableHeaders?
    @State private var richFocus: ManuscriptPreview.Focus?
    @State private var commands = ManuscriptPreview.Commands()
    @State private var previewHeight: CGFloat = 100
    @ScaledMetric(relativeTo: .body) private var rowPitch: CGFloat =
        ManuscriptTypography.Size.body.metrics.line + 17 * ManuscriptTypography.enterSpacing
    @State private var blockFields = NSMapTable<NSString, UITextView>.strongToWeakObjects()

    private func focusBlock(_ id: String, atEnd: Bool) {
        guard let field = blockFields.object(forKey: id as NSString) else { return }
        field.becomeFirstResponder()
        field.selectedRange = NSRange(location: atEnd ? field.textStorage.length : 0, length: 0)
        field.scrollRangeToVisible(field.selectedRange)
    }

    // Keep desktop block IDs and read-only attachments intact. Only a Markdown
    // block directly after the title can share the title's native text storage.
    private var firstBody: Binding<String>? {
        if !draft.usesBlockEditor { return $draft.body }
        return draft.parts.first?.editable == true ? $draft.parts[0].text : nil
    }

    private var previewBlocks: [ManuscriptPreview.Block] {
        guard draft.hasVisibleCollection || richLayout || richFocus != nil || !properties.isEmpty, ManuscriptPreview.script != nil else { return [] }
        return draft.readerBlocks
    }

    private func change(_ key: String?, _ source: String, _ listImages: [String: Int] = [:]) {
        if let key { draft.replaceReaderText(source, key: key, listImages: listImages) }
        else { draft.title = source }
    }

    private func preview(_ blocks: [ManuscriptPreview.Block], scrolls: Bool, margins: EdgeInsets) -> some View {
        ManuscriptPreview(title: draft.title, blocks: blocks, scrolls: scrolls, margins: margins, readOnly: readOnly,
                          editing: editing, focus: richFocus, commands: commands,
                          edit: { if !editing { beginEditing(.end) } },
                          change: change, updateUndo: richUndo,
                          toggleTask: toggleTask, tableHeaders: $tableHeaders, height: $previewHeight, loadCanvasImage: loadCanvasImage,
                          loadAttachment: loadAttachment, attachmentScope: attachmentScope + "/" + draft.id.uuidString,
                          enlargeAttachment: { file in
                              if editing { finishEditing() }
                              expandedFile = file
                          }, shareAttachment: { sharedFile = $0 }, openAttachment: { file in
                              if editing { finishEditing() }
                              attachment = file
                          },
                          openReference: openReference, moveImage: moveImage, selectImage: finishEditing, imageAction: { key, action in
                              if case .caption = action {
                                  guard let image = draft.parts.first(where: { $0.id == key })?.embed?.photo else { return }
                                  if editing { finishEditing() }
                                  photoCaption = .init(id: key, image: image)
                              } else {
                                  editImage(key, action)
                              }
                          }, previewImage: { item in
                              if editing { finishEditing() }
                              photoPreview = item
                          }, properties: properties, editProperty: editProperty,
                          collectionSource: draft.collectionSource(children: children, locked: lockedChildren, library: collectionLibrary),
                          collectionAction: collectionAction, codeSettings: codeSettings)
            .id(importRevision)
            // SwiftUI can shrink the view before WebKit presents the shorter
            // page. Keep a row of paint space for the previous frame without
            // extending the scroll range or the reader's hit area.
            .frame(height: scrolls ? nil : previewHeight + ceil(rowPitch))
            .frame(height: scrolls ? nil : previewHeight, alignment: .top)
            .contentShape(Rectangle())
            .frame(maxHeight: scrolls ? .infinity : nil)
    }

    private func document(in geometry: GeometryProxy, topOverlap: CGFloat = 0, bottomOverlap: CGFloat = 0) -> some View {
        let margins = ManuscriptTypography.pageMargins(width: geometry.size.width, rail: textRail,
                                                       fullWidth: draft.expandedCollection != nil)
        let scrollDocument = draft.usesBlockEditor || draft.hasVisibleCollection
        var scrollMargins = margins
        scrollMargins.top = topOverlap
        scrollMargins.bottom = scrollDocument ? 0 : bottomOverlap
        let firstID = draft.parts.first?.editable == true ? draft.parts.first?.id : nil
        let targetPart = caret == .end ? draft.parts.last(where: \.editable)?.id : nil
        let targetKey = if case let .position(block, _) = caret { block }
                        else { targetPart == firstID ? "" : targetPart ?? "" }
        let firstFocused = targetKey.isEmpty
        let otherBlocks = draft.parts.filter { $0.editable && $0.id != firstID }.map(\.id)
        let rendered = previewBlocks
        let first = ManuscriptText(searchBlock: firstBody == nil ? -1 : 0, title: $draft.title, bodyText: firstBody,
                                   editing: editing, readOnly: readOnly, caret: firstFocused ? caret : nil,
                                   formatCommands: commands, blockKey: "", editingChanged: editingChanged, scrolls: !scrollDocument, margins: scrollMargins,
                                   register: { blockFields.setObject($0, forKey: "") },
                                   crossBoundary: {
                                       if let next = otherBlocks.first { focusBlock(next, atEnd: false) }
                                   },
                                   renderRichContent: { richFocus = .init(key: "", offset: $0) })
        return Group {
            if scrollDocument {
                ScrollView {
                    // Native text fields supply their own line height across a former image boundary.
                    VStack(alignment: .leading, spacing: draft.parts.allSatisfy(\.editable) ? 0 : blockGap) {
                        if !rendered.isEmpty {
                            // The embedded reader is as tall as the manuscript. Express the
                            // unobscured window in its coordinates, including outer scrolling.
                            let frame = geometry.frame(in: .global)
                            let top = frame.minY + max(topOverlap, nativeToolbar ? 76 : 0)
                            let bottom = min(frame.maxY - bottomOverlap + commands.retainedBottom,
                                             editing && !commands.panelOpen ? toolbarTop ?? frame.maxY : frame.maxY)
                            preview(rendered, scrolls: false, margins: scrollMargins)
                                .onGeometryChange(for: CGRect.self) { reader in
                                    let bounds = reader.frame(in: .global)
                                    return CGRect(x: 0, y: top - bounds.minY, width: bounds.width,
                                                  height: max(0, bottom - top))
                                } action: { commands.imageViewport = $0 }
                        } else {
                            first
                            ForEach($draft.parts) { $part in
                                if part.id != firstID {
                                    if part.editable {
                                        ManuscriptText(searchBlock: draft.parts.firstIndex(where: { $0.id == part.id }) ?? -1,
                                                       title: nil, bodyText: $part.text,
                                                       editing: editing, readOnly: readOnly, caret: part.id == targetKey ? caret : nil,
                                                       formatCommands: commands, blockKey: part.id, editingChanged: editingChanged, scrolls: false, margins: margins,
                                                       register: { blockFields.setObject($0, forKey: part.id as NSString) },
                                                       crossBoundary: {
                                                           let previous = otherBlocks.prefix { $0 != part.id }.last
                                                           focusBlock(previous ?? "", atEnd: true)
                                                       }, renderRichContent: { richFocus = .init(key: part.id, offset: $0) })
                                    } else {
                                        Text(part.text).foregroundStyle(.secondary).padding(margins)
                                    }
                                }
                            }
                        }
                        Color.clear.frame(maxWidth: .infinity, minHeight: 72)
                            .contentShape(Rectangle()).onTapGesture {
                                guard draft.expandedCollection == nil else { return }
                                if !readOnly, let last = draft.parts.last, last.assetID != nil {
                                    let id = "text." + UUID().uuidString.lowercased()
                                    editImage(last.id, .insertParagraph(id))
                                    richFocus = .init(key: id, offset: 0)
                                    importRevision += 1
                                } else if editing && !rendered.isEmpty { commands.beginEditing(at: nil) }
                                else if editing { focusBlock(otherBlocks.last ?? "", atEnd: true) }
                                else if !readOnly { beginEditing(.end) }
                            }.accessibilityHidden(true)
                    }
                    .padding(.bottom, bottomOverlap)
                    .frame(maxWidth: .infinity, minHeight: geometry.size.height + commands.foldOffset, alignment: .top)
                }
                .transaction { transaction in
                    // A full-height editor is one SwiftUI scroll target. Keyboard
                    // geometry changes must leave the reading position intact.
                    transaction.scrollContentOffsetAdjustmentBehavior = .disabled
                }
                .contentMargins(.horizontal, 0, for: .scrollContent)
                .onScrollPhaseChange { _, phase in
                    controls?.scrolling = phase == .interacting || phase == .decelerating
                }
                .onScrollGeometryChange(for: CGFloat.self) { geometry in
                    let end = geometry.contentSize.height + geometry.contentInsets.top + geometry.contentInsets.bottom - geometry.containerSize.height
                    return max(0, min(end, geometry.contentOffset.y + geometry.contentInsets.top))
                } action: { old, new in
                    if new < commands.foldOffset { commands.foldOffset = new }
                    guard let controls, controls.scrolling else { return }
                    controls.moved(from: old, to: new, limit: .greatestFiniteMagnitude)
                }
                .scrollDisabled(commands.resizingImage)
                .scrollDismissesKeyboard(.interactively)
                .scrollBounceBehavior(.always, axes: .vertical)
            } else if !rendered.isEmpty { preview(rendered, scrolls: true, margins: scrollMargins) }
            else { first }
        }
    }

    private func hideKeyboard() {
        commands.keyboardHidden = true
        commands.prepareToHideKeyboard()
        if let web = commands.web {
            web.evaluateJavaScript("window.hideManuscriptKeyboard()")
        }
    }

    private var scrollUnderlayEdges: Edge.Set {
        nativeToolbar ? .vertical : .bottom
    }

    var body: some View {
        GeometryReader { safeArea in
            GeometryReader { viewport in
                let safe = safeArea.frame(in: .global)
                let full = viewport.frame(in: .global)
                document(in: viewport, topOverlap: max(0, safe.minY - full.minY),
                         bottomOverlap: max(72, commands.panelOpen ? formatPanelHeight : 0, full.maxY - safe.maxY) + commands.retainedBottom)
            }
            .ignoresSafeArea(.container, edges: scrollUnderlayEdges)
        }
        .ignoresSafeArea([.keyboard, .container], edges: .bottom)
        .fullScreenCover(item: $photoPreview) { item in
            ManuscriptImageViewer(item: item, load: loadCanvasImage)
                .presentationBackground(.ultraThinMaterial)
        }
        .sheet(item: $commands.link) { link in
            ManuscriptLinkEditor(session: link, compact: horizontal == .compact || vertical == .compact) { replacement in
                guard editing, !readOnly else { return }
                let next = (link.source as NSString).replacingCharacters(in: link.range, with: replacement)
                let offset = link.range.location + replacement.utf16.count
                if !previewBlocks.isEmpty {
                    commands.web?.callAsyncJavaScript("return window.applyManuscriptLink(key, base, source, offset)",
                        arguments: ["key": link.key, "base": link.source, "source": next, "offset": offset],
                        in: nil, in: .page, completionHandler: nil)
                } else {
                    let body = link.key.isEmpty ? firstBody?.wrappedValue : draft.parts.first { $0.id == link.key }?.text
                    guard body == link.source else { return }
                    change(link.key, next)
                    richFocus = .init(key: link.key, offset: offset)
                }
            }
            .id(link.id)
        }
        .sheet(item: $photoCaption) { item in
            ImageCaptionEditor(text: item.image.caption ?? "") { value in
                guard !readOnly, draft.parts.first(where: { $0.id == item.id })?.embed?.photo == item.image else { return }
                editImage(item.id, .caption(value))
            }
            .presentationDetents([.medium, .large])
        }
        .sheet(item: $importSource, onDismiss: finishImport) { source in
            AttachmentSourceView(source: source) { result in
                guard importSource == source else { return }
                importResult = result
                importSource = nil
            }
        }
        .alert("无法插入附件", isPresented: Binding(get: { importError != nil }, set: { if !$0 { importError = nil } })) {
            Button("好", role: .cancel) {}
        } message: { Text(importError ?? "") }
        .fullScreenCover(item: $expandedFile) { file in
            ExpandedAttachment(item: file, load: loadAttachment)
        }
        .sheet(item: $sharedFile) { file in
            AttachmentPreview(attachment: file, load: loadAttachment, sharing: true)
        }
        .sheet(item: $attachment) { file in
            AttachmentPreview(attachment: file, load: loadAttachment)
        }
        .background {
            // Compare the keyboard-avoiding viewport with the same window's unobstructed layout.
            GeometryReader { available in
                Color.clear
                    .onGeometryChange(for: Bool.self) { full in
                        full.frame(in: .global).maxY > available.frame(in: .global).maxY + 1
                    } action: { visible in
                        keyboardVisible = visible
                        keyboardSession?.keyboardVisibilityChanged(visible)
                    }
                    .ignoresSafeArea(.keyboard, edges: .bottom)
            }
        }
        .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillShowNotification)) { _ in
            commands.rememberKeyboardPosition()
        }
        .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillHideNotification)) { _ in
            commands.prepareToHideKeyboard()
        }
        .onChange(of: editing && keyboardVisible ? toolbarTop : nil) { _, top in
            commands.typingToolbarTop = top
        }
        .onChange(of: toolbarTop) { _, top in
            if let top { commands.revealCoveredCaret(above: top, final: false) }
        }
        .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardDidShowNotification)) { event in
            if let rect = event.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? CGRect,
               rect.height > 0, editing {
                keyboardVisible = true
                commands.keyboardHidden = false
            }
            guard let toolbarTop else { commands.endFocusTransition(); return }
            commands.allowManualScroll(above: toolbarTop)
            commands.revealCoveredCaret(above: toolbarTop, final: true)
        }
        .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardDidHideNotification)) { _ in
            keyboardVisible = false
            commands.restoreReadingPosition()
            commands.endFocusTransition()
        }
        .onDisappear { commands.endFocusTransition() }
        .onChange(of: editing) { _, now in
            if !now {
                commands.prepareToHideKeyboard()
                richFocus = nil
                tableHeaders = nil
                commands.link = nil
                commands.panelOpen = false
                commands.selection = .init()
                commands.keyboardHidden = false
            }
        }
        .overlay(alignment: .bottom) {
            if editing, !readOnly, let equation = commands.equation {
                EquationInput(latex: Binding(
                    get: { commands.equation?.latex ?? equation.latex },
                    set: { latex in
                        guard commands.equation?.id == equation.id else { return }
                        change(equation.key, equation.before + latex + equation.after)
                        commands.updateEquation(equation, latex: latex)
                    }), mathML: equation.mathML, focusRequest: equation.focusRequest, finish: finishEditing)
                    .id(equation.id)
                    .onGeometryChange(for: CGFloat.self) { $0.frame(in: .global).minY } action: { toolbarTop = $0 }
                    .padding(.horizontal, 8)
                    .padding(textRail)
                    .padding(.bottom, 6)
            } else if !readOnly, let target = commands.blockTools, !commands.panelOpen, commands.link == nil {
                BlockToolBar(target: target, keyboard: editing && keyboardVisible && !commands.keyboardHidden,
                    close: {
                        if editing && keyboardVisible && !commands.keyboardHidden { hideKeyboard() }
                        else {
                            commands.blockAction("done", on: target)
                            if editing { finishEditing() }
                        }
                    }, send: { commands.blockAction($0, on: target) })
                    .onGeometryChange(for: CGFloat.self) { $0.frame(in: .global).minY } action: { toolbarTop = $0 }
                    .padding(.horizontal, 8).padding(textRail).padding(.bottom, 6)
            } else if editing && !readOnly && commands.link == nil && (firstBody != nil || draft.parts.contains(where: \.editable)) {
                let selection = commands.selection
                let body = selection.key.isEmpty ? firstBody?.wrappedValue : draft.parts.first { $0.id == selection.key }?.text
                let bar = ManuscriptFormatBar(tableHeaders: tableHeaders, selection: selection,
                                    styles: ManuscriptFormat.selectedStyles(in: body ?? "", range: selection.range),
                                    panelOpen: Binding(get: { commands.panelOpen }, set: { open in
                                        keyboardSession?.formatPanelOpen = open
                                        commands.panelOpen = open
                                        commands.web?.callAsyncJavaScript("window.setManuscriptFormatPanel(open)",
                                            arguments: ["open": open], in: nil, in: .page, completionHandler: nil)
                                    }), tableAction: commands.tableAction, attach: { source in
                                        keyboardSession?.importingAttachment = true
                                        importSelection = commands.selection
                                        importSource = source
                                    }, keyboard: keyboardVisible && !commands.keyboardHidden,
                                    dismissKeyboard: {
                                        if keyboardVisible && !commands.keyboardHidden { hideKeyboard() }
                                        else { finishEditing() }
                                    }) { format in
                    if !previewBlocks.isEmpty { commands.format(format) }
                    else if let field = blockFields.objectEnumerator()?.allObjects.compactMap({ $0 as? ManuscriptInput }).first(where: \.isFirstResponder) {
                        field.format?(format)
                    }
                }
                if commands.panelOpen {
                    Color.clear.preference(key: ManuscriptPanelPreference.self,
                                           value: ManuscriptPanelDock(bar: bar, height: $formatPanelHeight))
                        .allowsHitTesting(false)
                } else {
                    bar
                        .onGeometryChange(for: CGFloat.self) { $0.frame(in: .global).minY } action: { toolbarTop = $0 }
                        .padding(.horizontal, 8)
                        .padding(textRail)
                        .padding(.bottom, 6)
                }
            }
        }
        .ignoresSafeArea(.container, edges: editing || commands.blockTools != nil ? [] : .bottom)
    }
}

private struct EquationInput: View {
    @Binding var latex: String
    let mathML: String
    let focusRequest: Int
    let finish: () -> Void
    @FocusState private var focused: Bool
    @ScaledMetric(relativeTo: .body) private var previewHeight: CGFloat = 58

    var body: some View {
        VStack(spacing: 0) {
            EquationPreview(mathML: mathML, fallback: mathML.isEmpty ? latex : "")
                .frame(height: min(previewHeight, 96))
                .accessibilityIdentifier("equationPreview")
            Divider().padding(.horizontal, 12)
            HStack(spacing: 8) {
                TextField("LaTeX", text: $latex, axis: .vertical)
                    .accessibilityLabel(Text(verbatim: "LaTeX"))
                    .accessibilityIdentifier("equationSource")
                    .font(.system(.body, design: .monospaced))
                    .autocorrectionDisabled()
                    .textInputAutocapitalization(.never)
                    .lineLimit(1...3)
                    .focused($focused)
                Button(action: finish) {
                    Image(systemName: "checkmark")
                        .foregroundStyle(Color(uiColor: .systemBackground))
                        .frame(width: 32, height: 32)
                        .background(.primary, in: Circle())
                        .frame(width: 44, height: 44)
                }
                .buttonStyle(.plain)
                .accessibilityLabel(Text("完成编辑"))
                .accessibilityIdentifier("finishEquation")
            }
            .padding(.leading, 14)
            .padding(.trailing, 4)
        }
        .frame(maxWidth: 620)
        .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 20))
        .clipShape(RoundedRectangle(cornerRadius: 20))
        .task(id: focusRequest) { focused = true }
    }
}

// The reader supplies its last successfully typeset MathML to both views.
// Replacing only the preview contents keeps the native source field focused.
private struct EquationPreview: UIViewRepresentable {
    let mathML: String
    let fallback: String

    func makeCoordinator() -> Coordinator { Coordinator() }

    func makeUIView(context: Context) -> WKWebView {
        let web = WKWebView()
        web.isOpaque = false
        web.backgroundColor = .clear
        web.scrollView.backgroundColor = .clear
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.navigationDelegate = context.coordinator
        context.coordinator.load(web)
        return web
    }

    func updateUIView(_ web: WKWebView, context: Context) {
        let coordinator = context.coordinator
        guard coordinator.mathML != mathML || coordinator.fallback != fallback else { return }
        coordinator.mathML = mathML
        coordinator.fallback = fallback
        coordinator.render(web)
    }

    final class Coordinator: NSObject, WKNavigationDelegate {
        var mathML = ""
        var fallback = ""
        private var ready = false

        func load(_ web: WKWebView) {
            ready = false
            web.loadHTMLString("""
                <!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
                <meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'unsafe-inline'">
                <style>:root{color-scheme:light dark;font:-apple-system-body;color:CanvasText}
                body{margin:0}main{box-sizing:border-box;display:grid;place-items:center;width:max-content;
                min-width:100%;min-height:100vh;padding:4px 12px;font-size:1.15rem}</style><main></main>
                """, baseURL: nil)
        }

        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            ready = true
            render(webView)
        }

        func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { load(webView) }

        func render(_ web: WKWebView) {
            guard ready else { return }
            web.callAsyncJavaScript("""
                const preview = document.querySelector("main");
                if (markup) preview.innerHTML = markup;
                else preview.textContent = fallback;
                """, arguments: ["markup": mathML, "fallback": fallback], in: nil, in: .page, completionHandler: nil)
        }
    }
}

private struct ManuscriptText: UIViewRepresentable {
    @Environment(\.searchTarget) private var searchTarget
    var searchBlock = 0
    var title: Binding<String>?
    var bodyText: Binding<String>?
    let editing: Bool
    let readOnly: Bool
    let caret: ManuscriptCaret?
    let formatCommands: ManuscriptPreview.Commands
    let blockKey: String
    let editingChanged: (_ input: UITextView, _ began: Bool) -> Void
    let scrolls: Bool
    let margins: EdgeInsets
    let register: (UITextView) -> Void
    let crossBoundary: () -> Void

    let renderRichContent: (Int) -> Void

    func makeCoordinator() -> Coordinator { Coordinator(self) }

    func makeUIView(context: Context) -> UITextView {
        let view = ManuscriptInput(usingTextLayoutManager: true)
        context.coordinator.field = view
        view.textLayoutManager?.textContentManager?.delegate = context.coordinator
        view.textHighlightAttributes = [.backgroundColor: ManuscriptTypography.codeBackground]
        view.registerForTraitChanges([UITraitUserInterfaceStyle.self, UITraitAccessibilityContrast.self]) {
            [weak coordinator = context.coordinator] (input: ManuscriptInput, _) in
            if input.markedTextRange == nil { coordinator?.style(input) }
            else { coordinator?.restyleAfterComposition = true }
        }
        view.pinchGestureRecognizer?.isEnabled = false
        register(view)
        view.backgroundColor = .clear
        view.contentInsetAdjustmentBehavior = .never
        view.textContainerInset = .zero
        view.textContainer.lineFragmentPadding = 0
        view.isScrollEnabled = scrolls
        if scrolls {
            context.coordinator.readingObservation = context.environment.readingControls?.observe(view)
            view.alwaysBounceVertical = true
            view.keyboardDismissMode = .interactive
        }
        view.adjustsFontForContentSizeCategory = true
        view.textColor = ManuscriptTypography.ink
        view.linkTextAttributes = [.foregroundColor: UIColor.link, .underlineStyle: 0]
        view.font = ManuscriptTypography.Size.body.font(view.traitCollection)
        view.accessibilityLabel = title == nil ? AppLanguage.text("正文块") : AppLanguage.text("文稿")
        view.includesTitle = title != nil
        let tap = UITapGestureRecognizer(target: context.coordinator, action: #selector(Coordinator.resumeKeyboard))
        tap.cancelsTouchesInView = false
        context.coordinator.resumeTap = tap
        view.addGestureRecognizer(tap)
        view.delegate = context.coordinator
        NotificationCenter.default.addObserver(context.coordinator, selector: #selector(Coordinator.trackEdit(_:)),
                                                name: NSTextStorage.didProcessEditingNotification, object: view.textStorage)
        view.format = { [weak view, weak coordinator = context.coordinator] format in
            if let view { coordinator?.apply(format, to: view) }
        }
        view.pasteTable = { [weak view, weak coordinator = context.coordinator] markdown in
            guard let view, let coordinator, !coordinator.editor.readOnly, coordinator.editor.bodyText != nil else { return false }
            coordinator.apply(.table, to: view, pastedTable: markdown)
            return true
        }
        return view
    }

    func updateUIView(_ view: UITextView, context: Context) {
        // Leave room for the title's upper selection handle inside the text
        // view, including when a parent scroll view owns the document.
        let insets = UIEdgeInsets(top: title != nil ? ManuscriptTypography.topInset + margins.top : 0, left: margins.leading,
                                  bottom: scrolls ? ManuscriptTypography.bottomInset : 0, right: margins.trailing)
        if view.textContainerInset != insets { view.textContainerInset = insets }
        // Keep the caret reachable above floating controls while text scrolls behind them.
        let clearance = scrolls ? margins.bottom : 0
        if view.contentInset.bottom != clearance { view.contentInset.bottom = clearance }
        let coordinator = context.coordinator
        coordinator.editor = self
        // A competing single tap can consume UIKit's double tap before
        // UITextView selects the word. Only listen while resuming is possible.
        coordinator.resumeTap?.isEnabled = readOnly || (editing && formatCommands.keyboardHidden)
        if let field = view as? ManuscriptInput {
            let suppressKeyboard = editing && (formatCommands.panelOpen || formatCommands.keyboardHidden)
            if (field.inputView != nil) != suppressKeyboard {
                field.inputView = suppressKeyboard ? UIView(frame: .zero) : nil
                if field.isFirstResponder { field.reloadInputViews() }
            }
        }
        view.isEditable = !readOnly
        (view as? ManuscriptInput)?.backFromStart = title == nil ? crossBoundary : nil
        view.accessibilityIdentifier = title == nil ? "blockText" : (editing ? "manuscriptText" : "manuscriptReader")
        if coordinator.wasEditing && !editing && view.selectedRange.length > 0 {
            view.selectedRange = NSRange(location: NSMaxRange(view.selectedRange), length: 0)
        }
        if !editing && view.isFirstResponder { view.resignFirstResponder() }

        // A tapped manuscript keeps its text storage, layout and selection.
        // Reload only on first display or when the saved document actually changes.
        if !coordinator.loaded || !editing {
            let heading = title?.wrappedValue ?? ""
            let body = bodyText?.wrappedValue ?? ""
            let separator = title != nil && bodyText != nil && (!editing || !body.isEmpty || caret == .end)
            let source = heading + (separator ? "\n" : "") + body
            if !coordinator.loaded || view.text != source {
                view.text = source
                coordinator.style(view)
            }
            coordinator.loaded = true
        }
        if coordinator.contentSize != view.traitCollection.preferredContentSizeCategory {
            coordinator.contentSize = view.traitCollection.preferredContentSizeCategory
            coordinator.style(view)
        }
        if editing && !coordinator.wasEditing, !view.isFirstResponder, let caret {
            DispatchQueue.main.async {
                guard view.window != nil, coordinator.editor.editing else { return }
                view.becomeFirstResponder()
                let offset: Int
                switch caret {
                case .title: offset = 0
                case .end: offset = view.textStorage.length
                case let .position(_, position): offset = min(max(0, position), view.textStorage.length)
                }
                view.selectedRange = NSRange(location: offset, length: 0)
            }
        }
        if !editing, let target = searchTarget, searchBlock >= 0, target.match.block == searchBlock,
           coordinator.revealed != target.id {
            coordinator.revealed = target.id
            DispatchQueue.main.async { [weak view] in
                guard let view, !coordinator.editor.editing, coordinator.editor.searchTarget?.id == target.id else { return }
                target.highlight(in: view, includesTitle: title != nil, scrolls: scrolls)
            }
        }
        coordinator.wasEditing = editing
    }

    func sizeThatFits(_ proposal: ProposedViewSize, uiView: UITextView, context: Context) -> CGSize? {
        guard !scrolls, let width = proposal.width else { return nil }
        return uiView.sizeThatFits(CGSize(width: width, height: .greatestFiniteMagnitude))
    }

    final class Coordinator: NSObject, UITextViewDelegate, NSTextContentStorageDelegate {
        weak var field: ManuscriptInput?
        func textContentManager(_ manager: NSTextContentManager, shouldEnumerate element: NSTextElement,
                                options: NSTextContentManager.EnumerationOptions) -> Bool {
            guard let start = element.elementRange?.location, let field else { return true }
            return !field.headingFolds.hides(manager.offset(from: manager.documentRange.location, to: start))
        }

        func textContentStorage(_ textContentStorage: NSTextContentStorage, textParagraphWith range: NSRange) -> NSTextParagraph? {
            guard let storage = textContentStorage.textStorage else { return nil }
            return ManuscriptTypography.displayParagraph(in: storage, range: range)
        }

        var readingObservation: NSKeyValueObservation?
        var editor: ManuscriptText
        weak var resumeTap: UITapGestureRecognizer?
        var wasEditing = false
        var revealed: UUID?
        var loaded = false
        var contentSize: UIContentSizeCategory?
        // UIKit can deliver dictation, marked text and insertText without
        // shouldChangeTextIn. Track the actual UTF-16 edits until styling runs.
        private var edited: NSRange?
        @objc func trackEdit(_ notification: Notification) {
            guard let storage = notification.object as? NSTextStorage,
                  storage.editedMask.contains(.editedCharacters) else { return }
            let range = storage.editedRange
            field?.headingFolds.edited(range, delta: storage.changeInLength)
            guard let prior = edited else { edited = range; return }
            let lower = min(prior.location, range.location)
            let upper = max(NSMaxRange(range), NSMaxRange(prior) + storage.changeInLength)
            edited = NSRange(location: lower, length: upper - lower)
        }

        private var hadFences = false
        var restyleAfterComposition = false

        @objc func resumeKeyboard(_ tap: UITapGestureRecognizer) {
            guard let field else { return }
            let point = tap.location(in: field)
            if field.headingFolds.contains(point) { return }
            if editor.readOnly {
                let hit = field.closestPosition(to: point)
                field.headingFolds.show(at: hit.map { field.offset(from: field.beginningOfDocument, to: $0) })
                return
            }
            if editor.formatCommands.keyboardHidden { editor.formatCommands.keyboardHidden = false }
        }

        func apply(_ format: ManuscriptFormat, to view: UITextView, pastedTable: String? = nil) {
            guard !editor.readOnly, editor.bodyText != nil, view.isFirstResponder else { return }
            guard view.markedTextRange == nil else { return }
            let source = view.textStorage.string as NSString
            let separator = source.range(of: "\n")
            let needsSeparator = editor.title != nil && separator.location == NSNotFound
            let start = editor.title == nil ? 0 : (needsSeparator ? source.length : NSMaxRange(separator))
            let selection = view.selectedRange
            let from = max(start, selection.location)
            let bodyRange = NSRange(location: from - start, length: max(0, NSMaxRange(selection) - from))
            let body = source.substring(from: start) as NSString
            if format == .link {
                editor.formatCommands.link = ManuscriptLink(key: editor.blockKey, source: body as String, selection: bodyRange)
                return
            }
            guard let change = format.change(in: body, selection: bodyRange) else { return }
            if ManuscriptFormat.directions.contains(format) || format == .indent || format == .outdent {
                let next = body.replacingCharacters(in: change.range, with: change.text)
                guard next != body as String else { return }
                let offset = change.range.location + change.selection.location
                editor.bodyText?.wrappedValue = next
                editor.formatCommands.pendingSelection = NSRange(location: offset, length: change.selection.length)
                editor.renderRichContent(offset)
                return
            }
            let list = format == .bullets || format == .numbers
            if format == .table || format == .divider || (list && (ManuscriptTextLayout.legacyReader ||
                ManuscriptTextLayout.needsReader(body.replacingCharacters(in: change.range, with: change.text)))) {
                // The rich surface takes ownership immediately. A keyboard
                // replacement here can smart-substitute the GFM separator.
                if let pastedTable {
                    let before = bodyRange.location == 0 ? "" : "\n\n"
                    let after = NSMaxRange(bodyRange) == body.length ? "\n" : "\n\n"
                    editor.bodyText?.wrappedValue = body.replacingCharacters(in: bodyRange, with: before + pastedTable + after)
                    editor.renderRichContent(bodyRange.location + before.utf16.count + 2)
                } else {
                    editor.bodyText?.wrappedValue = body.replacingCharacters(in: change.range, with: change.text)
                    editor.renderRichContent(change.range.location + change.selection.location)
                }
                return
            }
            guard let lower = view.position(from: view.beginningOfDocument, offset: start + change.range.location),
                  let upper = view.position(from: lower, offset: change.range.length),
                  let range = view.textRange(from: lower, to: upper) else { return }
            let prefix = needsSeparator ? "\n" : ""
            view.replace(range, withText: prefix + change.text)
            view.selectedRange = NSRange(location: start + change.range.location + prefix.utf16.count + change.selection.location,
                                         length: change.selection.length)
            view.scrollRangeToVisible(view.selectedRange)
        }

        func textViewShouldBeginEditing(_ textView: UITextView) -> Bool {
            if !editor.editing && !editor.readOnly { editor.formatCommands.rememberReadingPosition(in: textView) }
            return !editor.readOnly
        }

        func textViewDidBeginEditing(_ textView: UITextView) {
            editor.editingChanged(textView, true)
            (textView as? ManuscriptInput)?.updateHeadingHint()
        }

        func textViewDidEndEditing(_ textView: UITextView) {
            (textView as? ManuscriptInput)?.updateHeadingHint()
        }

        init(_ editor: ManuscriptText) { self.editor = editor }

        func textViewDidChange(_ view: UITextView) {
            let text = view.text ?? ""
            if let title = editor.title {
                let lines = text.split(maxSplits: 1, omittingEmptySubsequences: false, whereSeparator: \.isNewline)
                title.wrappedValue = lines.first.map(String.init) ?? ""
                editor.bodyText?.wrappedValue = lines.count > 1 ? String(lines[1]) : ""
            } else { editor.bodyText?.wrappedValue = text }
            if view.markedTextRange == nil {
                style(view, changed: restyleAfterComposition ? nil : edited)
                restyleAfterComposition = false
            }
            editor.editingChanged(view, false)
            if editor.formatCommands.typingToolbarTop != nil,
               let field = view as? ManuscriptInput, field.isFirstResponder,
               let range = field.selectedTextRange, range.isEmpty {
                editor.formatCommands.followInputLine(in: field, bottom: field.caretRect(for: range.end).maxY)
            }
            // Do not interrupt composition when a formula or pasted Markdown
            // link hands off to the rich reader. Keep the same source offset.
            if view.markedTextRange == nil, let body = editor.bodyText?.wrappedValue,
               let cursor = view.selectedTextRange, cursor.isEmpty {
                let offset = view.selectedRange.location - (editor.title.map { $0.wrappedValue.utf16.count + 1 } ?? 0)
                if ManuscriptPreview.hasCompletedMath(in: body, before: offset) ||
                   ((body as NSString).range(of: "](", options: .literal).location != NSNotFound && ManuscriptFormat.inlineLink.firstMatch(in: body, range: NSRange(location: 0, length: body.utf16.count)) != nil) {
                    editor.renderRichContent(offset)
                }
            }
        }

        func textView(_ view: UITextView, shouldChangeTextIn range: NSRange, replacementText text: String) -> Bool {
            guard editor.bodyText == nil && text.contains(where: \.isNewline) else { return true }
            if text == "\n" { editor.crossBoundary() }
            return false
        }

        func style(_ view: UITextView, changed: NSRange? = nil) {
            edited = nil
            // A removed fence can change every paragraph after it.
            hadFences = ManuscriptTypography.apply(to: view.textStorage, hasTitle: editor.title != nil,
                                                   changed: hadFences ? nil : changed, traits: view.traitCollection)
            textViewDidChangeSelection(view)
        }

        func textViewDidChangeSelection(_ view: UITextView) {
            defer { (view as? ManuscriptInput)?.updateHeadingHint() }
            guard view.markedTextRange == nil else { return }
            (view as? ManuscriptInput)?.headingFolds.reveal(view.selectedRange)
            (view as? ManuscriptInput)?.resolveParagraphCaret()
            let source = view.textStorage.string as NSString
            let separator = source.range(of: "\n")
            let inTitle = editor.title != nil && view.selectedRange.location <= separator.location
            if view.isFirstResponder {
                let start = editor.title == nil ? 0 : (inTitle ? view.selectedRange.location : NSMaxRange(separator))
                let range = NSRange(location: view.selectedRange.location - start, length: inTitle ? 0 : view.selectedRange.length)
                let selection = ManuscriptFormatSelection(key: editor.blockKey, inTitle: inTitle, range: range)
                if editor.formatCommands.selection != selection { editor.formatCommands.selection = selection }
            }
            let attributes = ManuscriptTypography.attributes(size: inTitle ? .title : .body, traits: view.traitCollection)
            // TextKit uses the typing style for the final empty fragment,
            // even when the selection moves to an earlier paragraph.
            if !inTitle, source.length > 0,
               view.textStorage.attribute(ManuscriptTypography.proseBreak, at: source.length - 1, effectiveRange: nil) != nil,
               let paragraph = attributes[.paragraphStyle] as? NSMutableParagraphStyle {
                paragraph.paragraphSpacing = UIFont.preferredFont(forTextStyle: .body, compatibleWith: view.traitCollection).pointSize * ManuscriptTypography.enterSpacing
            }
            view.typingAttributes = attributes
        }
    }
}

extension Manuscript {
    // The first editable body at index zero uses the empty key in the reader.
    @discardableResult
    mutating func replaceReaderText(_ source: String, key: String, listImages: [String: Int] = [:]) -> Bool {
        if !usesBlockEditor {
            guard key.isEmpty else { return false }
            body = source
        } else {
            let index = key.isEmpty ? parts.indices.first : parts.firstIndex { $0.id == key }
            guard let index, parts[index].editable else { return false }
            parts[index].text = source
            // Update only existing anchors owned by the edited Markdown block.
            // The empty reader key is an alias, never a persisted block ID.
            if !listImages.isEmpty {
                let owner = parts[index].id
                for i in parts.indices {
                    guard let item = listImages[parts[i].id], item >= 0,
                          var image = parts[i].embed?.photo, image.listItem?.block == owner else { continue }
                    image.listItem = item == 0 ? nil : .init(["block": owner, "item": item])
                    parts[i].embed = .image(image)
                }
            }
        }
        return true
    }
}

extension Manuscript {
    var readerBlocks: [ManuscriptPreview.Block] {
        if !usesBlockEditor {
            return [.init(key: "", source: body, editable: true)]
        }
        return parts.enumerated().map { index, part in
            .init(key: index == 0 && part.editable ? "" : part.id, source: part.text, editable: part.editable, embed: part.embed, blockID: part.id)
        }
    }
}
