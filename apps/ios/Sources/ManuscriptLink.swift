import SwiftUI

/// Keep the exact Markdown and UTF-16 target until the user commits the sheet.
struct ManuscriptLink: Identifiable {
    let id = UUID()
    let key: String
    let source: String
    let range: NSRange
    let label: String
    let address: String
    private let originalLabel: String?
    var existing: Bool { originalLabel != nil }

    static func url(_ text: String) -> URL? {
        guard !text.contains(where: { $0.isWhitespace || "\\<>".contains($0) }),
              text.rangeOfCharacter(from: .controlCharacters) == nil,
              let url = URL(string: text), url.user == nil, url.password == nil else { return nil }
        let lower = text.lowercased()
        if lower.hasPrefix("mailto:") { return url.path.isEmpty ? nil : url }
        guard lower.hasPrefix("https://") || lower.hasPrefix("http://"), url.host?.isEmpty == false else { return nil }
        return url
    }

    init?(key: String, source: String, selection: NSRange, tappedLabel: String? = nil, href: String? = nil) {
        let text = source as NSString
        guard selection.location >= 0, selection.location <= text.length, selection.length >= 0,
              selection.length <= text.length - selection.location else { return nil }
        self.source = source
        self.key = key
        let selected = text.substring(with: selection)
        let match = ManuscriptFormat.inlineLink.matches(in: source, range: text.lineRange(for: selection)).first {
            tappedLabel != nil ? $0.range == selection :
                NSLocationInRange(selection.location, $0.range) && NSMaxRange(selection) <= NSMaxRange($0.range)
        }
        if let match {
            range = match.range
            let raw = text.substring(with: match.range(at: 1))
            originalLabel = raw
            label = tappedLabel ?? ManuscriptTypography.titleText(from: raw, traits: UITraitCollection.current)
            address = href ?? text.substring(with: match.range(at: 2))
        } else if let tappedLabel, let href {
            range = selection
            label = tappedLabel
            address = href
            // GFM bare URLs, reference links and destinations with optional titles.
            originalLabel = selected.hasPrefix("[") && selected.contains("](")
                ? String(selected.dropFirst().components(separatedBy: "](")[0]) : tappedLabel
        } else {
            guard !selected.contains(where: \.isNewline) else { return nil }
            range = selection
            label = selected
            address = Self.url(selected) == nil ? "" : selected
            originalLabel = nil
        }
    }

    func replacement(label newLabel: String, address target: String?) -> String {
        let raw = (source as NSString).substring(with: range)
        let title = newLabel.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? target ?? label : newLabel
        let content: String
        if title == label {
            content = originalLabel ?? raw
        } else {
            content = title.map { "\\[]*_~`|$".contains($0) ? "\\" + String($0) : String($0) }.joined()
        }
        guard let target else {
            // Escape both delimiters in https://www… so desktop and mobile
            // readers agree that the entire address is now ordinary prose.
            return content.replacingOccurrences(
                of: #"(?i)(?<=https?):(?=//)|(?<=www)\.(?=[\w-])|(?<=[\w.+-])@(?=[\w-]+\.[\w-])"#,
                with: #"\\$0"#, options: .regularExpression)
        }
        if existing && title == label && target == address { return raw }
        let destination = target.replacingOccurrences(of: "(", with: "%28").replacingOccurrences(of: ")", with: "%29")
            .replacingOccurrences(of: "|", with: "%7C")
        return "[\(content)](\(destination))"
    }
}

struct ManuscriptLinkEditor: View {
    let session: ManuscriptLink
    let compact: Bool
    let apply: (String) -> Void
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL
    @State private var label: String
    @State private var address: String
    @State private var copied = false
    @FocusState private var focus: Field?
    private enum Field { case label, address }
    @ScaledMetric private var row: CGFloat = 44

    init(session: ManuscriptLink, compact: Bool, apply: @escaping (String) -> Void) {
        self.session = session
        self.compact = compact
        self.apply = apply
        _label = State(initialValue: session.label)
        _address = State(initialValue: session.address)
    }

    private var target: String { address.trimmingCharacters(in: .whitespacesAndNewlines) }
    private var url: URL? { ManuscriptLink.url(target) }
    private var invalid: Bool { !target.isEmpty && url == nil }
    private func save() {
        guard url != nil else { return }
        apply(session.replacement(label: label, address: target))
        dismiss()
    }

    var body: some View {
        let height = max(44, row) * 2 + 88 + (invalid ? row : 0)
        VStack(spacing: 0) {
            ScrollView {
                VStack(alignment: .leading, spacing: 10) {
                    TextField("链接文字", text: $label)
                        .font(.headline).focused($focus, equals: .label)
                        .frame(minHeight: 44).accessibilityIdentifier("linkLabel")
                        .submitLabel(.next).onSubmit { focus = .address }
                    HStack(spacing: 8) {
                        Image(systemName: "link").foregroundStyle(.secondary)
                        TextField("链接地址", text: $address)
                            .keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
                            .focused($focus, equals: .address).accessibilityIdentifier("linkAddress")
                            .submitLabel(.done).onSubmit(save)
                            .onChange(of: address) { copied = false }
                        Button {
                            UIPasteboard.general.string = target
                            copied = true
                        } label: {
                            Image(systemName: copied ? "checkmark" : "doc.on.doc").frame(width: 44, height: 44)
                        }.buttonStyle(.plain).disabled(target.isEmpty)
                            .accessibilityLabel(copied ? Text("已复制") : Text("复制链接"))
                    }
                    .padding(.leading, 12).frame(minHeight: 44)
                    .background(.primary.opacity(0.055), in: RoundedRectangle(cornerRadius: 14))
                    if invalid { Text("请输入 http、https 或 mailto 地址").font(.footnote).foregroundStyle(.secondary) }
                }
                .padding(.horizontal, 20).padding(.top, 12).padding(.bottom, 10)
            }
            .frame(idealHeight: height - 54).scrollBounceBehavior(.basedOnSize)
            .scrollDismissesKeyboard(.interactively)
            HStack(spacing: 4) {
                Button { if let url { openURL(url) } } label: {
                    Label("打开", systemImage: "arrow.up.right")
                        .font(.subheadline).lineLimit(1).padding(.horizontal, 12).frame(minHeight: 34)
                        .background(.primary.opacity(0.055), in: Capsule()).frame(minHeight: 44)
                }.disabled(url == nil).accessibilityIdentifier("openLink")
                if session.existing {
                    Button {
                        apply(session.replacement(label: session.label, address: nil))
                        dismiss()
                    } label: {
                        Image(systemName: "eraser").frame(width: 44, height: 44)
                    }.accessibilityLabel("移除链接").accessibilityIdentifier("removeLink")
                }
                Spacer(minLength: 0)
                EditorCompletionButtons(valid: url != nil, suffix: "Link", commit: save)
            }
            .buttonStyle(.plain).padding(.horizontal, 14).padding(.bottom, 10)
        }
        .frame(idealWidth: 420)
        .presentationDetents(compact ? [.height(height), .large] : [.large])
        .presentationSizing(.fitted)
        .presentationCompactAdaptation(.none)
        .presentationDragIndicator(.visible)
        .presentationBackground(Color(uiColor: .systemBackground))
        .task { if !session.existing { focus = .address } }
    }
}
