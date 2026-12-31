import SwiftUI

struct CollectionSession: Identifiable {
    let id = UUID()
    let note: Manuscript
    let key: String
    let schema: ManuscriptProperties
    let settings: CollectionSettings
    let view: CollectionSettings.View
    var confirmRemoval = false
    var adding: Bool { !settings.views.contains(where: { $0.id == view.id }) }
}

struct CollectionEditor: View {
    let session: CollectionSession
    let save: (Manuscript) throws -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var name: String
    @State private var view: CollectionSettings.View
    @State private var removing = false
    @State private var problem: String?

    init(session: CollectionSession, save: @escaping (Manuscript) throws -> Void) {
        self.session = session
        self.save = save
        _name = State(initialValue: session.settings.name ?? "")
        _view = State(initialValue: session.view)
    }

    private var records: CollectionRecords? { session.note.records(for: session.key) }
    private var fields: [ManuscriptProperty] { records?.fields ?? session.schema.fields }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    if !session.adding {
                        TextField("集合名称", text: $name).accessibilityIdentifier("collectionTitle")
                    }
                    TextField("视图名称", text: Binding(get: { view.name ?? "" }, set: { view.name = $0 }))
                        .accessibilityIdentifier("collectionName")
                    Picker("布局", selection: $view.layout) {
                        Text("列表").tag("list")
                        Text("表格").tag("table")
                        Text("看板").tag("board")
                    }.pickerStyle(.segmented)
                    if view.layout == "board" {
                        Picker("分组", selection: $view.group) {
                            Text("自动").tag(String?.none)
                            ForEach(records?.groupableFields ?? fields) { field in Text(field.key).tag(field.id) }
                        }
                    }
                }
                Section {
                    Picker("排序", selection: Binding(get: { view.sort?.field }, set: { id in
                        view.sort = id.map { .init(field: $0, descending: view.sort?.descending ?? false) }
                    })) {
                        Text("默认顺序").tag(String?.none)
                        Text("标题").tag("$title")
                        fieldOptions
                    }
                    if view.sort != nil {
                        Toggle("降序", isOn: Binding(get: { view.sort?.descending == true }, set: { view.sort?.descending = $0 }))
                    }
                    if !fields.isEmpty {
                        Picker("筛选", selection: Binding(get: { view.filter?.field }, set: { id in
                            view.filter = id.map { .init(field: $0, value: "") }
                        })) {
                            Text("全部").tag(String?.none)
                            fieldOptions
                        }
                        if let field = fields.first(where: { $0.id == view.filter?.field }) {
                            let value = Binding(get: { view.filter?.value ?? "" }, set: { view.filter?.value = $0 })
                            if field.type == .text {
                                TextField("包含文字，留空匹配空值", text: value)
                            } else {
                                DisclosureGroup {
                                    PropertyOptions(field: field, values: value.wrappedValue.isEmpty ? [] : [value.wrappedValue]) {
                                        value.wrappedValue = $0
                                    }
                                    Button("空") { value.wrappedValue = "" }
                                        .accessibilityAddTraits(value.wrappedValue.isEmpty ? .isSelected : [])
                                } label: {
                                    LabeledContent("属性值", value: value.wrappedValue.isEmpty ? String(localized: "空") : value.wrappedValue)
                                }
                            }
                        }
                    }
                }
                if !fields.isEmpty {
                    Section("显示属性") {
                        ForEach(fields) { field in
                            Toggle(field.key, isOn: Binding(get: { view.hidden?.contains(field.id) != true }, set: { show in
                                var ids = (view.hidden ?? []).filter { $0 != field.id }
                                if !show { ids.append(field.id) }
                                view.hidden = ids.isEmpty ? nil : ids
                            }))
                        }
                    }
                }
                if !session.adding {
                    Section {
                        if session.settings.views.count > 1 {
                            Button("删除视图", role: .destructive) { commit(deleteView: true) }
                        }
                        if session.key != "children" {
                            Button("移除集合块", role: .destructive) { removing = true }
                                .confirmationDialog(records == nil ? "仅移除集合块，保留所有子文稿。" : "移除集合及其所有普通记录？已关联的文稿会保留。", isPresented: $removing, titleVisibility: .visible) {
                                    Button("移除集合块", role: .destructive) { commit(remove: true) }
                                }
                        }
                    }
                }
                if let problem { Text(problem).foregroundStyle(.red) }
            }
            .onAppear { if session.confirmRemoval { removing = true } }
            .navigationTitle(session.adding ? "新建视图" : "视图设置")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("取消") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("保存") { commit() }.accessibilityIdentifier("saveCollection")
                        .disabled(name.utf16.count > 100 || (view.name?.utf16.count ?? 0) > 100 || (view.filter?.value.utf16.count ?? 0) > 10_000)
                }
            }
        }
    }

    private var fieldOptions: some View {
        ForEach(fields) { field in Text(field.key).tag(field.id) }
    }

    private func commit(deleteView: Bool = false, remove: Bool = false) {
        var draft = session.note
        do {
            if remove {
                try draft.removeCollection(session.key)
            } else {
                var settings = session.settings
                if !session.adding && name != (settings.name ?? "") {
                    settings.name = name.isEmpty ? nil : name
                }
                var updated = view
                updated.name = view.name?.trimmingCharacters(in: .whitespacesAndNewlines)
                if updated.name == "" { updated.name = nil }
                if let i = settings.views.firstIndex(where: { $0.id == view.id }) {
                    if deleteView { settings.views.remove(at: i) }
                    else { settings.views[i] = updated }
                } else { settings.views.append(updated) }
                settings.active = deleteView ? settings.views[0].id : view.id
                try draft.configure(settings, for: session.key)
            }
            try save(draft)
            dismiss()
        } catch { problem = error.localizedDescription }
    }
}
