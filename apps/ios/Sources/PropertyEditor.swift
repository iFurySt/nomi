import SwiftUI

struct PropertySession: Identifiable {
    let id = UUID()
    let note: Manuscript
    let schema: ManuscriptProperties
    let field: ManuscriptProperty?
    let conversion: PropertyImport?
    var definition = false
    var editsDefinition: Bool { definition && field != nil && !inherited }
    var inherited: Bool { field.map { schema.inherited.contains($0.id) } ?? false }
}

/// Stage definition and value together. Cancel and interactive dismissal never mutate the note.
struct PropertyEditor: View {
    let session: PropertySession
    let compact: Bool
    let save: (Manuscript, Bool) throws -> Void
    @Environment(\.dismiss) private var dismiss
    @Environment(\.verticalSizeClass) private var verticalSizeClass
    @State private var field: ManuscriptProperty
    private enum Mode { case definition, value, create }
    private var mode: Mode { session.field == nil ? .create : session.editsDefinition ? .definition : .value }
    @State private var deleting = false
    @State private var problem: String?
    @State private var contentHeight: CGFloat
    @State private var expanded = false
    private static let rowHeight: CGFloat = 44
    private static let footerHeight = rowHeight + 10
    private static let headerHeight = 12 + rowHeight + 10 + 8 // top inset, name, spacing, bottom inset
    private static let menuLimit: CGFloat = 8
    @FocusState private var focus: Input?
    private enum Input { case name, value }

    init(session: PropertySession, compact: Bool, save: @escaping (Manuscript, Bool) throws -> Void) {
        self.session = session
        self.compact = compact
        self.save = save
        let initial = session.field ?? ManuscriptProperty()
        // Start at the wrapped size of the header and one line per choice. Geometry
        // corrects the estimate for wrapping, larger fonts and the options editor.
        let rows = session.editsDefinition ? 0 : initial.type == .text ? 1 : 1 + max(1, initial.options.count)
        _contentHeight = State(initialValue: Self.headerHeight + Self.rowHeight * CGFloat(rows))
        _field = State(initialValue: initial)
    }

    private var duplicate: Bool {
        session.schema.fields.contains { $0.id != field.id && $0.name == field.name }
    }
    private var missing: Bool {
        guard field.type != .text else { return false }
        return (field.type == .select && field.values.count > 1) ||
            (!session.inherited && !Set(field.options).isSuperset(of: field.values))
    }
    private var prepared: ManuscriptProperty {
        var value = field
        value.key = field.key.trimmingCharacters(in: .whitespacesAndNewlines)
        if field.type == .text { value.options = []; value.optionMeta = nil }
        if field.type == .text && field.values.count > 1 { value.values = [field.values.joined(separator: ", ")] }
        return value
    }
    private var valid: Bool {
        !duplicate && !missing && (try? ManuscriptProperty.validate([prepared.snapshot])) != nil
    }

    private func commit(remove: Bool = false, conversion: PropertyImport? = nil) {
        do {
            let note = session.note
            let draft = try conversion?.applying(to: note, schema: session.schema) ??
                session.schema.writing(remove ? [] : [prepared], to: note, removing: remove ? field.id : nil)
            try save(draft, conversion != nil)
            dismiss()
        } catch { problem = error.localizedDescription }
    }

    private var editingValue: Bool {
        mode == .value || mode == .create ||
            (mode == .definition && field.type != .text && session.field?.type == .text)
    }

    var body: some View {
        let rows = verticalSizeClass == .compact ? 5 : Self.menuLimit
        let limit = Self.headerHeight + rows * Self.rowHeight
        // A large detent lets the keyboard promote even a single name field to full height.
        let canExpand = editingValue && field.type != .text && contentHeight > limit
        Group {
            if compact {
                let fitted = PresentationDetent.height(min(contentHeight, limit) + Self.footerHeight)
                panel.presentationDetents(canExpand ? [fitted, .large] : [fitted], selection: Binding(
                    get: { canExpand && expanded ? .large : fitted },
                    set: { expanded = $0 == .large }
                ))
                .presentationContentInteraction(.scrolls)
            } else {
                panel.presentationSizing(.fitted)
            }
        }
        .presentationCompactAdaptation(.none)
        .presentationDragIndicator(canExpand ? .visible : .hidden)
        .presentationBackground(Color(uiColor: .systemBackground))
        .onChange(of: field.type) { old, type in
            if old == .text && type != .text {
                for name in field.values where !field.options.contains(name) { field.addOption(name) }
            }
        }
        .alert("文稿属性", isPresented: Binding(get: { problem != nil }, set: { if !$0 { problem = nil } })) {
            Button("关闭") { problem = nil }
        } message: { Text(problem ?? "") }
    }

    private var panel: some View {
        VStack(spacing: 0) {
            ScrollView {
                VStack(alignment: .leading, spacing: 10) {
                    heading
                    if editingValue { valueEditor }
                    if !session.inherited { validation.font(.footnote).foregroundStyle(.secondary) }
                    if let preview = session.conversion, field.key.isEmpty, field.type == .text, field.values.isEmpty {
                        importPreview(preview)
                    }
                }
                .font(.body)
                .padding(.horizontal, 20).padding(.top, 12).padding(.bottom, 8)
                .onGeometryChange(for: CGFloat.self) { $0.size.height.rounded(.up) } action: {
                    contentHeight = $0
                }
            }
            .frame(idealHeight: min(contentHeight, Self.headerHeight + Self.menuLimit * Self.rowHeight))
            .scrollBounceBehavior(.basedOnSize)
            .scrollIndicatorsFlash(onAppear: true)
            .scrollDismissesKeyboard(.interactively)
            actions
        }
        .frame(idealWidth: 420)
    }

    private var heading: some View {
        HStack(spacing: 10) {
            Image(systemName: session.inherited ? "lock" : field.type.symbol).foregroundStyle(.secondary)
            if mode == .value {
                Text(verbatim: field.key)
                Spacer()
            } else {
                TextField("属性名称", text: $field.key)
                    .focused($focus, equals: .name)
                    .submitLabel(mode == .create && field.type == .text ? .next : .done)
                    .onSubmit { focus = mode == .create && field.type == .text ? .value : nil }
                    .accessibilityIdentifier("propertyName")
                if mode == .definition {
                    Button(role: .destructive) { deleting = true } label: {
                        Image(systemName: "trash").frame(width: 44, height: 44).contentShape(Rectangle())
                    }
                    .accessibilityLabel("删除属性").accessibilityIdentifier("propertyDelete")
                    .confirmationDialog("删除属性？", isPresented: $deleting, titleVisibility: .visible) {
                        Button("删除", role: .destructive) { commit(remove: true) }
                    }
                }
            }
        }
        .font(.headline)
        .frame(minHeight: 44)
    }

    @ViewBuilder private var valueEditor: some View {
        if field.type == .text {
            TextField("属性值", text: Binding(get: { field.values.joined(separator: ", ") },
                set: { field.values = $0.isEmpty ? [] : [$0] }), axis: .vertical)
                .lineLimit(1...6).focused($focus, equals: .value)
                .accessibilityIdentifier("propertyValue")
                .padding(.horizontal, 12).padding(.vertical, 10)
                .frame(minHeight: 44)
                .background(.primary.opacity(0.05), in: RoundedRectangle(cornerRadius: 14))
        } else {
            PropertyChoiceList(field: $field, editable: !session.inherited)
        }
        if session.inherited {
            Text("继承自上级文稿，仅在此文稿中填写值。").font(.footnote).foregroundStyle(.secondary)
        }
    }

    @ViewBuilder private var validation: some View {
        if duplicate { Text("此属性已存在。").foregroundStyle(.red) }
        else if missing { Text("请保留已选项，或先清空属性值。").foregroundStyle(.red) }
        else if !field.name.isEmpty && !valid && !(field.type != .text && field.options.isEmpty) {
            Text("请检查属性名称、选项和内容长度。")
        }
    }

    private func importPreview(_ preview: PropertyImport) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Divider()
            Text("来自文稿开头").font(.subheadline.bold())
            ForEach(preview.fields) { row in
                LabeledContent { Text(verbatim: row.values.joined(separator: ", ")) }
                label: { Text(verbatim: row.key) }
            }
            Button("移至属性") { commit(conversion: preview) }.accessibilityIdentifier("importProperties")
            Text("移至属性后，这些行会从正文移除。").font(.footnote).foregroundStyle(.secondary)
        }
    }

    private var actions: some View {
        HStack(spacing: 4) {
            if mode == .create || mode == .definition {
                Menu {
                    Picker("属性类型", selection: $field.type) {
                        ForEach(ManuscriptProperty.Kind.allCases, id: \.self) { kind in
                            Label(kind.title, systemImage: kind.symbol).tag(kind)
                        }
                    }
                } label: {
                    HStack(spacing: 7) {
                        Label(field.type.title, systemImage: field.type.symbol)
                        Image(systemName: "chevron.down").font(.caption)
                    }
                    .font(.subheadline).lineLimit(1)
                    .padding(.horizontal, 12).frame(minHeight: 34)
                    .background(.primary.opacity(0.055), in: Capsule()).frame(minHeight: 44)
                    .contentShape(Rectangle())
                }
                .accessibilityIdentifier("propertyType")
            }
            if editingValue && field.type != .text && !field.values.isEmpty {
                Button { field.values = [] } label: {
                    Image(systemName: "eraser").frame(width: 44, height: 44).contentShape(Rectangle())
                }.accessibilityLabel("清空属性值").foregroundStyle(.secondary)
            }
            Spacer(minLength: 0)
            EditorCompletionButtons(valid: valid, suffix: "Property") { commit() }
        }
        .buttonStyle(.plain)
        .padding(.horizontal, 14).padding(.bottom, 10)
    }
}

private extension ManuscriptProperty.Kind {
    var title: LocalizedStringKey {
        switch self {
        case .text: "文本"
        case .select: "单选"
        case .multi: "多选"
        }
    }

    var symbol: String {
        switch self {
        case .text: "text.alignleft"
        case .select: "chevron.down.circle"
        case .multi: "checklist"
        }
    }
}

struct EditorCompletionButtons: View {
    let valid: Bool
    let suffix: String
    let commit: () -> Void
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        Group {
            Divider().frame(height: 20)
            Button { dismiss() } label: {
                Image(systemName: "xmark").frame(width: 44, height: 44).contentShape(Rectangle())
            }
            .accessibilityLabel("取消").accessibilityIdentifier("cancel" + suffix)
            Button { commit() } label: {
                Image(systemName: "checkmark").fontWeight(.semibold)
                    .foregroundStyle(valid ? Color(uiColor: .systemBackground) : .secondary)
                    .frame(width: 36, height: 36)
                    .background(valid ? Color.primary : Color.primary.opacity(0.07), in: Circle())
                    .frame(width: 44, height: 44).contentShape(Rectangle())
            }.disabled(!valid).accessibilityLabel("保存").accessibilityIdentifier("save" + suffix)
        }
    }
}
