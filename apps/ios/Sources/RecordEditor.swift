import SwiftUI

struct RecordSession: Identifiable {
    enum Target {
        case row(RecordDraft)
        case column(ManuscriptProperty?)
        case titleKey
    }
    let id = UUID()
    let note: Manuscript
    let key: String
    let records: CollectionRecords
    let target: Target
    var readOnly = false
}

/// Edit an entire row without making the Markdown projection a text input.
struct RecordEditor: View {
    let session: RecordSession
    let save: (Manuscript) throws -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var row: RecordDraft
    @State private var column: ManuscriptProperty
    @State private var problem: String?
    @State private var removing = false

    init(session: RecordSession, save: @escaping (Manuscript) throws -> Void) {
        self.session = session
        self.save = save
        var row = RecordDraft(id: nil, title: "", cells: [], readOnly: [])
        var column = ManuscriptProperty()
        switch session.target {
        case .row(let draft): row = draft
        case .column(let field): column = field ?? column
        case .titleKey: column.key = session.records.titleKey ?? ""
        }
        _row = State(initialValue: row)
        _column = State(initialValue: column)
    }

    private var valid: Bool {
        switch session.target {
        case .row:
            return row.title.utf16.count <= 200_000 && row.cells.allSatisfy { $0.values.allSatisfy { $0.utf16.count <= 10_000 } }
        case .titleKey: return column.key.utf16.count <= 200 && !column.key.contains(where: \.isNewline)
        case .column:
            return !session.records.fields.contains { $0.id != column.id && $0.name == column.name }
                && (try? ManuscriptProperty.validate([column])) != nil
        }
    }

    private func commit(remove: Bool = false) {
        guard !session.readOnly else { return }
        do {
            var note = session.note
            let records = session.records
            let next: CollectionRecords
            switch session.target {
            case .row: next = try records.applying(row, remove: remove)
            case .column: next = try records.changingColumn(column, remove: remove)
            case .titleKey:
                var data = records.json
                let title = column.key.trimmingCharacters(in: .whitespacesAndNewlines)
                data["titleKey"] = title.isEmpty ? nil : title
                next = try CollectionRecords(data)
            }
            if next != records {
                try note.setRecords(next, for: session.key)
                try save(note)
            }
            dismiss()
        } catch { problem = error.localizedDescription }
    }

    @ViewBuilder private var rowFields: some View {
        Text(session.readOnly ? "记录" : row.id == nil ? "新建记录" : "编辑记录").font(.headline)
        let label = session.records.titleKey ?? AppLanguage.text("名称")
        Text(verbatim: label).font(.subheadline).foregroundStyle(.secondary)
        if session.readOnly {
            Text(verbatim: row.title).textSelection(.enabled)
        } else {
            TextField(label, text: $row.title, axis: .vertical)
                .lineLimit(2...8).accessibilityIdentifier("recordTitle")
                .padding(12).background(.primary.opacity(0.05), in: RoundedRectangle(cornerRadius: 12))
        }
        ForEach($row.cells) { $field in
            if session.readOnly || row.readOnly.contains(field.id) {
                LabeledContent(field.key, value: field.values.joined(separator: ", "))
                    .frame(minHeight: 44)
            } else if field.type == .text {
                Text(verbatim: field.key).font(.subheadline).foregroundStyle(.secondary)
                TextField(field.key, text: Binding(get: { field.values.first ?? "" },
                    set: { field.values = $0.isEmpty ? [] : [$0] }), axis: .vertical)
                    .lineLimit(1...6).frame(minHeight: 44).padding(.horizontal, 12)
                    .background(.primary.opacity(0.05), in: RoundedRectangle(cornerRadius: 12))
            } else {
                DisclosureGroup {
                    PropertyChoiceList(field: $field, editable: false)
                } label: {
                    LabeledContent(field.key, value: field.values.joined(separator: ", ")).frame(minHeight: 44)
                }
            }
        }
    }

    @ViewBuilder private var fields: some View {
        switch session.target {
        case .row: rowFields
        case .titleKey:
            Text("首列名称").font(.headline)
            TextField("名称", text: $column.key).frame(minHeight: 44)
        case .column(let existing):
            TextField("属性名称", text: $column.key).font(.headline).frame(minHeight: 44)
                .accessibilityIdentifier("recordColumn")
            if existing == nil {
                Picker("类型", selection: $column.type) {
                    Text("文本").tag(ManuscriptProperty.Kind.text)
                    Text("单选").tag(ManuscriptProperty.Kind.select)
                    Text("多选").tag(ManuscriptProperty.Kind.multi)
                }.pickerStyle(.segmented)
                .onChange(of: column.type) { _, type in
                    if type == .text { column.options = []; column.optionMeta = nil }
                }
            }
            if column.type != .text {
                PropertyChoiceList(field: $column, editable: true, definitionsOnly: true)
            }
            if session.records.fields.contains(where: { $0.id != column.id && $0.name == column.name }) {
                Text("此属性已存在。").font(.footnote).foregroundStyle(.red)
            }
        }
    }

    @ViewBuilder private var actions: some View {
        if session.readOnly {
            Spacer()
            Button("完成") { dismiss() }.frame(minHeight: 44)
        } else {
            switch session.target {
            case .row where row.id != nil:
                Button("删除记录", role: .destructive) { removing = true }
                    .confirmationDialog("删除这条记录？", isPresented: $removing, titleVisibility: .visible) {
                        Button("删除", role: .destructive) { commit(remove: true) }
                    }
            case .column(.some):
                Button("删除列", role: .destructive) { removing = true }
                    .confirmationDialog("删除这列和普通记录中的对应值？", isPresented: $removing, titleVisibility: .visible) {
                        Button("删除", role: .destructive) { commit(remove: true) }
                    }
            default: EmptyView()
            }
            Spacer()
            EditorCompletionButtons(valid: valid, suffix: "Record") { commit() }
        }
    }

    var body: some View {
        VStack(spacing: 4) {
            ScrollView {
                VStack(alignment: .leading, spacing: 10) {
                    fields
                    if let problem { Text(problem).foregroundStyle(.red) }
                }.frame(maxWidth: .infinity, alignment: .leading).padding(20)
            }.scrollDismissesKeyboard(.interactively).scrollBounceBehavior(.basedOnSize)
            HStack { actions }.buttonStyle(.plain).padding(.horizontal, 16).padding(.bottom, 10)
        }
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
    }
}
