import SwiftUI

struct MergeReview: View {
    let cloud: MobileCloud
    let review: MobileCloud.Review
    @Environment(\.dismiss) private var dismiss
    @State private var choices: [Key: Choice] = [:]
    @State private var history: [[Key: Choice]] = []
    @State private var preview: Preview?
    @State private var busy = false
    @State private var problem: String?

    private struct Key: Hashable { let block: String; let index: Int }
    private struct Choice {
        enum Side { case local, remote, edit }
        let side: Side
        let text: String?
    }
    private struct Preview: Identifiable {
        let id = UUID()
        let result: CloudMerge.Result
        let notes: [Manuscript]
        let affected: [Manuscript]
        let records: [String: CloudJSON]
    }

    private var remaining: Int { review.plans.reduce(0) { $0 + $1.pieces.count } - choices.count }
    private func affected(_ notes: [Manuscript]) -> [Manuscript] {
        let ids = Set(review.plans.map(\.id))
        return notes.filter { note in note.parts.contains { ids.contains($0.id) } }
    }

    private func select(_ key: Key, _ choice: Choice) {
        if choice.side != .edit || choices[key]?.side != .edit {
            if history.count == 50 { history.removeFirst() }
            history.append(choices)
        }
        choices[key] = choice
    }

    private func showPreview() {
        guard remaining == 0, !busy else { return }
        let answers = review.plans.map { plan in
            plan.pieces.indices.map { choices[Key(block: plan.id, index: $0)]?.text }
        }
        busy = true
        Task {
            defer { busy = false }
            do {
                let result = try await review.preview(answers)
                let notes = result.replica.manuscripts()
                let selected = affected(notes)
                guard !selected.isEmpty else { throw LibraryError.conflict }
                preview = Preview(result: result, notes: notes, affected: selected, records: result.replica.visible)
            } catch { problem = error.localizedDescription }
        }
    }

    private func confirm(_ item: Preview) {
        guard !busy else { return }
        busy = true
        Task {
            defer { busy = false }
            do {
                try await cloud.applyReview(review, result: item.result)
                dismiss()
            } catch {
                preview = nil
                problem = error.localizedDescription
            }
        }
    }

    var body: some View {
        NavigationStack {
            GeometryReader { geometry in
                ScrollView {
                    LazyVStack(alignment: .leading, spacing: 16) {
                        ForEach(review.plans) { plan in
                            let owners = review.notes.filter { note in note.parts.contains { $0.id == plan.id } }
                            Text(owners.map(\.title).joined(separator: " · ")).font(.title2.bold())
                            group(plan, wide: geometry.size.width > 790)
                        }
                        if let problem { Text(problem).font(.footnote).foregroundStyle(.secondary) }
                        card
                    }.padding()
                }
            }
            .navigationTitle(remaining == 0 ? AppLanguage.text("可预览") : AppLanguage.text("待处理 \(remaining)"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button { dismiss() } label: { Image(systemName: "xmark") }.accessibilityLabel("关闭")
                }
                ToolbarItem(placement: .primaryAction) {
                    Button { if let last = history.popLast() { choices = last } } label: {
                        Image(systemName: "arrow.uturn.backward")
                    }.disabled(history.isEmpty).accessibilityLabel("撤销")
                }
            }
        }
        .disabled(busy)
        .interactiveDismissDisabled(busy)
        .fullScreenCover(item: $preview) { item in
            NavigationStack {
                TabView {
                    ForEach(item.affected) { note in
                        MergeReader(note: note, notes: item.notes, cloud: cloud, records: item.records)
                    }
                }
                .tabViewStyle(.page(indexDisplayMode: item.affected.count > 1 ? .always : .never))
                .indexViewStyle(.page(backgroundDisplayMode: .always))
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) { Button("返回") { preview = nil } }
                    ToolbarItem(placement: .confirmationAction) {
                        if busy { ProgressView() } else { Button("合并") { confirm(item) } }
                    }
                }
            }.disabled(busy).interactiveDismissDisabled(busy)
        }
    }

    private var card: some View {
        Button(action: showPreview) {
            HStack(spacing: 12) {
                Image(systemName: "doc.text").font(.title)
                VStack(alignment: .leading, spacing: 4) {
                    Text(affected(review.notes).map(\.title).joined(separator: " · ")).font(.headline)
                    let first = review.plans.first?.id ?? ""
                    Text(choices[Key(block: first, index: 0)]?.text ?? review.plans.first?.pieces.first?.base ?? "")
                        .font(.subheadline).foregroundStyle(.secondary)
                }.lineLimit(1)
                Spacer()
                if busy { ProgressView() } else { Label("预览", systemImage: "eye").font(.subheadline).fixedSize() }
            }.padding().background(.quaternary.opacity(0.5), in: RoundedRectangle(cornerRadius: 16))
        }.buttonStyle(.plain).disabled(remaining != 0)
    }

    private func group(_ plan: CloudMerge.Plan, wide: Bool) -> some View {
        let local = Label("本机", systemImage: "iphone")
        let remote = Label("云端", systemImage: "cloud")
        return Group {
            HStack {
                HStack { local; Text("基于 v\(plan.baseVersion)").foregroundStyle(.secondary) }.frame(maxWidth: .infinity, alignment: .leading)
                if wide { Text("合并结果").frame(maxWidth: .infinity) }
                HStack { remote; Text(verbatim: "v\(plan.version)").foregroundStyle(.secondary) }.frame(maxWidth: .infinity, alignment: .leading)
            }.font(.subheadline.weight(.medium))
            ForEach(plan.pieces.indices, id: \.self) { index in
                let key = Key(block: plan.id, index: index)
                let piece = plan.pieces[index]
                VStack(spacing: 8) {
                    HStack(alignment: .top, spacing: 8) {
                        side(key, piece, local: true)
                        if wide { editor(key, piece) }
                        side(key, piece, local: false)
                    }
                    if !wide { editor(key, piece) }
                }
            }
        }
    }

    private func editor(_ key: Key, _ piece: CloudMerge.Plan.Piece) -> some View {
        let choice = choices[key]
        let prompt = choice == nil ? piece.base : choice?.text == nil ? AppLanguage.text("已删除") : AppLanguage.text("空行")
        return HStack(alignment: .top) {
            TextField("合并结果", text: Binding(get: { choices[key]?.text ?? "" }, set: {
                select(key, Choice(side: .edit, text: $0))
            }), prompt: Text(prompt), axis: .vertical).lineLimit(1...16)
            Image(systemName: "pencil").foregroundStyle(.secondary)
        }.padding(12).frame(maxWidth: .infinity, minHeight: 48)
            .background(tile(choice != nil, dashed: true))
    }

    private func side(_ key: Key, _ piece: CloudMerge.Plan.Piece, local: Bool) -> some View {
        let value = local ? piece.local : piece.remote
        let side: Choice.Side = local ? .local : .remote
        let active = choices[key]?.side == side
        let arrow = Image(systemName: active ? "checkmark" : local ? "chevron.right" : "chevron.left")
            .font(.caption.bold()).foregroundStyle(active ? Color.green : .secondary)
        return Button { select(key, Choice(side: side, text: value)) } label: {
            HStack(alignment: .top, spacing: 6) {
                if !local { arrow }
                if let value, !value.isEmpty {
                    Text(highlight(value, against: (local ? piece.remote : piece.local) ?? "", color: local ? .orange : .blue))
                        .frame(maxWidth: .infinity, alignment: .leading)
                } else {
                    Text(value == nil ? "已删除" : "空行").foregroundStyle(.secondary).frame(maxWidth: .infinity)
                }
                if local { arrow }
            }.padding(12).frame(maxWidth: .infinity, minHeight: 48).background(tile(active))
        }.buttonStyle(.plain).accessibilityAddTraits(active ? .isSelected : [])
    }

    private func tile(_ active: Bool, dashed: Bool = false) -> some View {
        let shape = RoundedRectangle(cornerRadius: 12)
        return shape.fill(active ? Color.green.opacity(0.08) : Color(uiColor: .secondarySystemBackground).opacity(0.4))
            .overlay(shape.strokeBorder(active ? Color.green.opacity(0.6) : Color.secondary.opacity(0.25),
                                        style: StrokeStyle(lineWidth: 1, dash: dashed && !active ? [4] : [])))
    }

    private func highlight(_ text: String, against other: String, color: Color) -> AttributedString {
        guard text.utf8.count + other.utf8.count <= 8000 else { return AttributedString(text) }
        let prefix = text.commonPrefix(with: other).count
        let tail = text.dropFirst(prefix)
        let suffix = zip(tail.reversed(), other.dropFirst(prefix).reversed()).prefix(while: { $0 == $1 }).count
        var middle = AttributedString(String(tail.dropLast(suffix)))
        middle.backgroundColor = color.opacity(0.2)
        return AttributedString(String(text.prefix(prefix))) + middle + AttributedString(String(tail.suffix(suffix)))
    }
}

struct MergeReader: View {
    let note: Manuscript
    let notes: [Manuscript]
    let cloud: MobileCloud
    var records: [String: CloudJSON] = [:]
    @State private var commands = ManuscriptPreview.Commands()

    var body: some View {
        GeometryReader { geometry in
            ManuscriptPreview(title: note.title, blocks: note.readerBlocks, scrolls: true,
                margins: ManuscriptTypography.pageMargins(width: geometry.size.width, rail: EdgeInsets()),
                readOnly: true, editing: false, focus: nil, commands: commands,
                edit: {}, change: { _, _, _ in }, updateUndo: { _, _, _ in }, toggleTask: { _, _ in },
                tableHeaders: .constant(nil), height: .constant(100),
                loadCanvasImage: { id, digest in try await cloud.canvasImage(id: id, digest: digest, preview: records) },
                properties: ManuscriptProperties(note, in: notes).fields.map(\.snapshot),
                collectionSource: note.collectionSource(children: notes.filter { $0.parentID == note.id }, locked: [], library: notes))
        }
    }
}
