import SwiftUI

struct PropertyActionStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
            .contentShape(Rectangle())
            .background(.primary.opacity(configuration.isPressed ? 0.06 : 0), in: RoundedRectangle(cornerRadius: 9))
    }
}

private let optionColors: [(LocalizedStringKey, Color)] = [
    ("灰色", .gray), ("紫色", .purple), ("蓝色", .blue), ("红色", .red), ("绿色", .green),
    ("棕色", .brown), ("橙色", .orange), ("黄色", .yellow), ("粉色", .pink), ("默认", .secondary)
]

private struct OptionLabel: View {
    let name: String
    let tone: Int
    let selected: Bool

    var body: some View {
        HStack(spacing: 6) {
            Text(verbatim: name)
                .font(.subheadline.weight(.medium))
                .multilineTextAlignment(.leading)
                .padding(.horizontal, 8).padding(.vertical, 4)
                .background(optionColors[tone].1.opacity(0.19), in: RoundedRectangle(cornerRadius: 7))
            Spacer(minLength: 0)
            if selected { Image(systemName: "checkmark").font(.subheadline).foregroundStyle(.tint) }
        }.frame(minHeight: 44).contentShape(Rectangle())
    }
}

/// Collection filters can choose a value but cannot change the field definition.
struct PropertyOptions: View {
    let field: ManuscriptProperty
    let values: [String]
    let choose: (String) -> Void

    var body: some View {
        let details = field.details
        ForEach(field.options.indices, id: \.self) { i in
            Button { choose(field.options[i]) } label: {
                OptionLabel(name: field.options[i], tone: details[i].tone, selected: values.contains(field.options[i]))
            }
            .buttonStyle(.plain)
            .accessibilityAddTraits(values.contains(field.options[i]) ? .isSelected : [])
        }
    }
}

struct PropertyChoiceList: View {
    @Binding var field: ManuscriptProperty
    let editable: Bool
    var definitionsOnly = false
    @State private var query = ""
    @State private var editing: String?
    @State private var dragScope = UUID().uuidString

    private var text: String { query.trimmingCharacters(in: .whitespacesAndNewlines) }
    private var canAdd: Bool {
        editable && !text.isEmpty && text.utf16.count <= 10_000 && !field.options.contains(text)
    }
    private func select(_ value: String) {
        if definitionsOnly { editing = value; return }
        if field.values.contains(value) { field.values.removeAll { $0 == value } }
        else if field.type == .multi { field.values.append(value) }
        else { field.values = [value] }
    }
    private func add() {
        guard canAdd else { return }
        let value = text
        field.addOption(value)
        if !definitionsOnly { select(value) }
        query = ""
    }

    var body: some View {
        let details = field.details
        let options = field.options + field.values.filter { !field.options.contains($0) }
        let visible = options.indices.filter { text.isEmpty || options[$0].localizedCaseInsensitiveContains(text) }
        VStack(spacing: 4) {
            HStack(spacing: 8) {
                Image(systemName: "magnifyingglass").foregroundStyle(.secondary)
                TextField(editable ? "搜索或新建选项" : "搜索选项", text: $query)
                    .accessibilityIdentifier("propertyOptions")
                    .submitLabel(.done)
                    .onSubmit {
                        if field.options.contains(text) { select(text); query = "" }
                        else { add() }
                    }
                if editable {
                    Button(action: add) {
                        Image(systemName: "plus").frame(width: 44, height: 44).contentShape(Rectangle())
                    }.accessibilityLabel("添加选项").accessibilityIdentifier("propertyOptionAdd").disabled(!canAdd)
                }
            }
            .padding(.leading, 12).frame(minHeight: 44)
            .background(.primary.opacity(0.05), in: RoundedRectangle(cornerRadius: 12))
            if canAdd {
                Button(action: add) { Label { Text(verbatim: text) } icon: { Image(systemName: "plus") } }
                    .buttonStyle(PropertyActionStyle())
            } else if visible.isEmpty {
                Text(options.isEmpty ? "请添加至少一个选项" : "没有结果").font(.footnote).foregroundStyle(.secondary).padding(6)
            }
            let rows = ForEach(visible, id: \.self) { index in
                let name = options[index]
                let tone = index < details.count ? details[index].tone : ManuscriptProperty.OptionMeta.tone(name, -1)
                let selected = field.values.contains(name)
                HStack(spacing: 0) {
                    if editable && text.isEmpty {
                        Image(systemName: "line.3.horizontal").foregroundStyle(.tertiary)
                            .frame(width: 44, height: 44).contentShape(Rectangle())
                            .draggable(dragScope + ":" + String(index)) { Text(verbatim: name).padding(8) }
                            .accessibilityHidden(true)
                    }
                    Button { select(name) } label: {
                        OptionLabel(name: name, tone: tone, selected: selected)
                    }.buttonStyle(.plain).accessibilityAddTraits(selected ? .isSelected : [])
                    if editable {
                        Button { editing = name } label: {
                            Image(systemName: "ellipsis").foregroundStyle(.secondary)
                                .frame(width: 44, height: 44).contentShape(Rectangle())
                        }.accessibilityLabel("编辑选项").accessibilityIdentifier("propertyOptionEdit.\(index)")
                    }
                }
                .dropDestination(for: String.self) { items, _ in
                    guard editable, text.isEmpty, let item = items.first, item.hasPrefix(dragScope + ":"),
                          let source = Int(item.dropFirst(dragScope.count + 1)) else { return false }
                    field.moveOption(from: source, to: index)
                    return true
                }
            }
            if visible.count <= 8 { VStack(spacing: 0) { rows } }
            else { LazyVStack(spacing: 0) { rows } }
        }
        .sheet(isPresented: Binding(get: { editing != nil }, set: { if !$0 { editing = nil } })) {
            if let editing, let index = field.options.firstIndex(of: editing) {
                PropertyOptionEditor(field: $field, index: index) { query = ""; self.editing = nil }
            }
        }
    }
}

private struct PropertyOptionEditor: View {
    @Binding var field: ManuscriptProperty
    let index: Int
    let close: () -> Void
    @State private var name: String
    @State private var tone: Int
    @State private var deleting = false

    init(field: Binding<ManuscriptProperty>, index: Int, close: @escaping () -> Void) {
        _field = field
        self.index = index
        self.close = close
        _name = State(initialValue: field.wrappedValue.options[index])
        _tone = State(initialValue: field.wrappedValue.details[index].tone)
    }

    private func save(_ label: String, movingTo destination: Int) {
        field.updateOption(at: index, name: label, tone: tone)
        field.moveOption(from: index, to: destination)
        close()
    }

    var body: some View {
        let label = name.trimmingCharacters(in: .whitespacesAndNewlines)
        let duplicate = field.options.indices.contains { $0 != index && field.options[$0] == label }
        let invalid = duplicate || label.isEmpty || label.utf16.count > 10_000
        NavigationStack {
            Form {
                Section {
                    TextField("选项名称", text: $name).accessibilityIdentifier("propertyOptionName")
                    if duplicate { Text("此选项已存在").font(.footnote).foregroundStyle(.red) }
                    LazyVGrid(columns: [GridItem(.adaptive(minimum: 44), spacing: 4)], spacing: 4) {
                        ForEach([9,0,5,6,7,4,2,1,8,3], id: \.self) { i in
                            Button { tone = i } label: {
                                RoundedRectangle(cornerRadius: 9).fill(optionColors[i].1.opacity(0.25))
                                    .frame(height: 36)
                                    .overlay { if tone == i { Image(systemName: "checkmark") } }
                                    .frame(minWidth: 44, minHeight: 44).contentShape(Rectangle())
                            }.buttonStyle(.plain).accessibilityLabel(optionColors[i].0)
                                .accessibilityAddTraits(tone == i ? .isSelected : [])
                        }
                    }
                }
                Section {
                    Button("上移", systemImage: "arrow.up") { save(label, movingTo: index - 1) }
                        .disabled(invalid || index == 0)
                    Button("下移", systemImage: "arrow.down") { save(label, movingTo: index + 1) }
                        .disabled(invalid || index + 1 >= field.options.count)
                    Button("删除选项", systemImage: "trash", role: .destructive) { deleting = true }
                        .disabled(field.options.count == 1)
                        .confirmationDialog("删除选项？", isPresented: $deleting, titleVisibility: .visible) {
                            Button("删除", role: .destructive) { field.deleteOption(at: index); close() }
                        }
                }
            }
            .navigationTitle("编辑选项").navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("取消", action: close) }
                ToolbarItem(placement: .confirmationAction) {
                    Button("完成") { save(label, movingTo: index) }
                        .accessibilityIdentifier("propertyOptionDone")
                        .disabled(invalid)
                }
            }
        }
        .presentationDetents([.height(420)])
        .presentationCompactAdaptation(.none)
    }
}
