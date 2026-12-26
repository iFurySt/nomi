import SwiftUI

struct PropertySession: Identifiable {
    let id = UUID()
    let note: Manuscript
    let schema: ManuscriptProperties
    let field: ManuscriptProperty?
    let conversion: PropertyImport?
    var inherited: Bool { field.map { schema.inherited.contains($0.id) } ?? false }
}

/// Stage definition and value together. Cancel and interactive dismissal never mutate the note.
struct PropertyEditor: View {
    let session: PropertySession
    let save: (Manuscript, Bool) throws -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var field: ManuscriptProperty
    @State private var options: String
    @State private var deleting = false
    @State private var problem: String?

    init(session: PropertySession, save: @escaping (Manuscript, Bool) throws -> Void) {
        self.session = session
        self.save = save
        let initial = session.field ?? ManuscriptProperty()
        _field = State(initialValue: initial)
        _options = State(initialValue: initial.options.joined(separator: "\n"))
    }

    private var choices: [String] {
        if session.inherited { return field.options }
        var seen = Set<String>()
        return options.components(separatedBy: .newlines).compactMap {
            let option = $0.trimmingCharacters(in: .whitespaces)
            return !option.isEmpty && seen.insert(option).inserted ? option : nil
        }
    }
    private var duplicate: Bool {
        session.schema.fields.contains { $0.id != field.id && $0.name == field.name }
    }
    private var missing: Bool {
        guard field.type != .text else { return false }
        return (field.type == .select && field.values.count > 1) ||
            (!session.inherited && !Set(choices).isSuperset(of: field.values))
    }
    private var prepared: ManuscriptProperty {
        var value = field
        value.key = field.key.trimmingCharacters(in: .whitespacesAndNewlines)
        value.options = field.type == .text ? [] : choices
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

    var body: some View {
        NavigationStack {
            Form {
                if session.inherited {
                    Section {
                        Text(verbatim: field.key)
                    } footer: { Text("继承自上级文稿，仅在此文稿中填写值。") }
                } else {
                    Section {
                        TextField("属性名称", text: $field.key)
                            .accessibilityIdentifier("propertyName")
                        Picker("属性类型", selection: $field.type) {
                            Text("文本").tag(ManuscriptProperty.Kind.text)
                            Text("单选").tag(ManuscriptProperty.Kind.select)
                            Text("多选").tag(ManuscriptProperty.Kind.multi)
                        }.pickerStyle(.segmented)
                        .onChange(of: field.type) { old, type in
                            if old == .text && options.isEmpty { options = field.values.joined(separator: "\n") }
                        }
                        if field.type != .text {
                            TextField("每行一个选项", text: $options, axis: .vertical)
                                .lineLimit(3...7).accessibilityIdentifier("propertyOptions")
                        }
                    } footer: {
                        if duplicate { Text("此属性已存在。").foregroundStyle(.red) }
                        else if missing { Text("请保留已选项，或先清空属性值。").foregroundStyle(.red) }
                        else if !field.name.isEmpty && !valid { Text("请检查属性名称、选项和内容长度。") }
                    }
                }
                Section("属性值") {
                    if field.type == .text {
                        TextField("空", text: Binding(get: { field.values.joined(separator: ", ") },
                            set: { field.values = $0.isEmpty ? [] : [$0] }), axis: .vertical)
                            .lineLimit(1...6).accessibilityIdentifier("propertyValue")
                    } else {
                        let available = choices
                        PropertyOptions(options: available, values: field.values) { option in
                            if field.values.contains(option) { field.values.removeAll { $0 == option } }
                            else if field.type == .multi { field.values.append(option) }
                            else { field.values = [option] }
                        }
                        if !field.values.isEmpty {
                            Button("清空属性值") { field.values = [] }.foregroundStyle(.secondary)
                        }
                    }
                }
                if session.field != nil && !session.inherited {
                    Section {
                        Button("删除属性", role: .destructive) { deleting = true }
                            .confirmationDialog("删除属性？", isPresented: $deleting, titleVisibility: .visible) {
                                Button("删除", role: .destructive) { commit(remove: true) }
                            }
                    }
                }
                if let preview = session.conversion, field.key.isEmpty, field.type == .text, field.values.isEmpty {
                    Section {
                        ForEach(preview.fields) { row in
                            LabeledContent { Text(verbatim: row.values.joined(separator: ", ")) }
                            label: { Text(verbatim: row.key) }
                        }
                        Button("移至属性") { commit(conversion: preview) }.accessibilityIdentifier("importProperties")
                    } header: { Text("来自文稿开头") }
                    footer: { Text("移至属性后，这些行会从正文中移除。") }
                }
            }
            .navigationTitle(session.field == nil ? "添加属性" : "编辑属性")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("取消") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("保存") { commit() }.disabled(!valid).accessibilityIdentifier("saveProperty")
                }
            }
            .alert("文稿属性", isPresented: Binding(get: { problem != nil }, set: { if !$0 { problem = nil } })) {
                Button("关闭") { problem = nil }
            } message: { Text(problem ?? "") }
        }
    }
}

// Match the Reader's propertyTone without storing presentation data in a manuscript.
struct PropertyOptions: View {
    let options: [String]
    let values: [String]
    let choose: (String) -> Void

    private func color(_ option: String) -> Color {
        switch option.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() {
        case "draft", "草稿", "待办": return .gray
        case "in progress", "进行中": return .purple
        case "done", "完成", "已完成": return .blue
        case "cancelled", "canceled", "已取消": return .red
        case "published", "已发布", "发布": return .green
        default: return [Color.gray, .purple, .blue, .red, .green][(options.firstIndex(of: option) ?? 0) % 5]
        }
    }

    var body: some View {
        ForEach(options + values.filter { !options.contains($0) }, id: \.self) { option in
            let selected = values.contains(option)
            let tone = color(option)
            Button { choose(option) } label: {
                HStack {
                    HStack(spacing: 6) {
                        Circle().fill(tone).frame(width: 8, height: 8)
                        Text(verbatim: option).foregroundStyle(.primary).multilineTextAlignment(.leading)
                    }
                    .padding(.horizontal, 10).padding(.vertical, 4)
                    .background(tone.opacity(0.17), in: RoundedRectangle(cornerRadius: 15))
                    Spacer()
                    if selected { Image(systemName: "checkmark").foregroundStyle(.tint) }
                }.contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityAddTraits(selected ? .isSelected : [])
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
