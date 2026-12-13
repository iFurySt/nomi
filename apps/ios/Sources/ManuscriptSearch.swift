import SwiftUI

struct CapsuleGlass: ViewModifier {
    func body(content: Content) -> some View {
        if #available(iOS 26, *) {
            content.glassEffect(.regular, in: Capsule())
        } else {
            content.background(.regularMaterial, in: Capsule())
        }
    }
}

struct ManuscriptSearch: View {
    let notes: [Manuscript]
    let loading: Bool
    let engine: ManuscriptSearchEngine
    let space: String
    let select: (Manuscript, ManuscriptMatch, String, Int) -> Void

    private enum Scope: String, CaseIterable { case all = "全部", title = "标题", body = "正文" }
    @Environment(\.dismiss) private var dismiss
    @FocusState private var focused: Bool
    @State private var query = ""
    @State private var scope = Scope.all
    private struct Request: Equatable {
        let documents: [SearchDocument]
        let query: String
        let scope: Scope
        let space: String
    }
    @State private var results: [ManuscriptMatch] = []
    @State private var literalCount = 0
    @State private var completed: Request?
    private var term: String { query.trimmingCharacters(in: .whitespacesAndNewlines) }

    var body: some View {
        let matches = results
        let request = Request(documents: notes.map(SearchDocument.init), query: term, scope: scope, space: space)
        let byID = Dictionary(notes.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
        GeometryReader { geo in
            VStack(spacing: 0) {
                VStack(spacing: 0) {
                    if !term.isEmpty {
                        HStack(spacing: 4) {
                            ForEach(Scope.allCases, id: \.self) { item in
                                Button(LocalizedStringKey(item.rawValue)) { scope = item }
                                    .font(.subheadline.weight(.medium))
                                    .padding(.horizontal, 16).frame(minHeight: 44)
                                    .background(scope == item ? Color.primary.opacity(0.065) : .clear, in: Capsule())
                                    .foregroundStyle(scope == item ? .primary : .secondary)
                                    .accessibilityAddTraits(scope == item ? .isSelected : [])
                            }
                            Spacer()
                        }.buttonStyle(.plain).padding(.horizontal, 12).padding(.top, 12)
                    }
                    if completed != request {
                        Spacer()
                    } else if results.isEmpty && !loading {
                        placeholder(term.isEmpty ? "搜索文稿标题和正文" : "没有匹配的文稿")
                    } else {
                        ScrollView {
                            LazyVStack(alignment: .leading, spacing: 0) {
                                ForEach(Array(matches.enumerated()), id: \.element.id) { position, match in
                                    if let note = byID[match.id] {
                                        if let label = groupLabel(matches, at: position) {
                                            Text(label)
                                                .font(.subheadline.weight(.medium)).foregroundStyle(.secondary)
                                                .padding(.horizontal, 16).padding(.top, 12)
                                        }
                                        Button { select(note, match, term, position) } label: {
                                            HStack(spacing: 14) {
                                                ManuscriptIconView(icon: note.icon).frame(width: 36, height: 36)
                                                    .overlay { RoundedRectangle(cornerRadius: 9).stroke(.quaternary) }
                                                VStack(alignment: .leading, spacing: 3) {
                                                    HStack {
                                                        Text(highlighting(note.title, match.terms)).lineLimit(1).layoutPriority(1)
                                                        Spacer(minLength: 0)
                                                        if let parent = note.parentID.flatMap({ byID[$0] }) {
                                                            Text(verbatim: parent.title).font(.caption).foregroundStyle(.secondary).lineLimit(1)
                                                        }
                                                    }
                                                    if !match.snippet.isEmpty {
                                                        Text(highlighting(match.snippet, match.terms)).font(.subheadline)
                                                            .foregroundStyle(.secondary).lineLimit(2)
                                                    }
                                                }
                                            }.padding(.horizontal, 16).frame(minHeight: 66).contentShape(Rectangle())
                                        }.buttonStyle(.plain).accessibilityIdentifier("searchResult")
                                    }
                                }
                                if loading { ProgressView().frame(maxWidth: .infinity).padding() }
                            }
                        }.scrollDismissesKeyboard(.interactively)
                    }
                }.padding(.trailing, geo.safeAreaInsets.trailing)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                HStack(spacing: 12) {
                    HStack(spacing: 9) {
                        Image(systemName: "magnifyingglass")
                        TextField("搜索文稿", text: $query).focused($focused)
                            .textInputAutocapitalization(.never).autocorrectionDisabled()
                            .submitLabel(.search).onSubmit { focused = false }
                            .accessibilityIdentifier("searchField")
                        if !query.isEmpty {
                            Button { query = ""; focused = true } label: {
                                Image(systemName: "xmark.circle.fill").foregroundStyle(.secondary)
                            }.accessibilityLabel("清空搜索")
                        }
                    }.padding(.horizontal, 16).frame(height: 48).modifier(CapsuleGlass())
                    Button { dismiss() } label: {
                        Image(systemName: "xmark").font(.title3).frame(width: 48, height: 48)
                    }.modifier(CapsuleGlass()).accessibilityLabel("关闭搜索")
                }.buttonStyle(.plain).padding(.leading, 12).padding(.trailing, geo.safeAreaInsets.trailing >= 60 ? 24 : 12)
                    .padding(.vertical, 10)
            }.ignoresSafeArea(.container, edges: .trailing)
        }
        .background(Color(uiColor: .systemBackground))
        .onAppear { focused = true }
        .task(id: request) {
            let mode = scope == .title ? "title" : scope == .body ? "body" : "all"
            let hits = await engine.matches(request.documents, in: request.space, query: request.query, scope: mode)
            guard !Task.isCancelled else { return }
            results = hits
            literalCount = hits.count
            if !hits.isEmpty { completed = request }
            let related = await engine.related(request.documents, in: request.space, query: request.query,
                                               scope: mode, excluding: hits)
            guard !Task.isCancelled else { return }
            results.append(contentsOf: related)
            completed = request
        }
    }

    private func groupLabel(_ matches: [ManuscriptMatch], at position: Int) -> LocalizedStringKey? {
        if position == literalCount { return "相关文稿" }
        guard position < literalCount, scope == .all, !term.isEmpty,
              position == 0 || matches[position].body != matches[position - 1].body else { return nil }
        return matches[position].body ? "正文" : "文稿"
    }

    private func placeholder(_ label: LocalizedStringKey) -> some View {
        VStack(spacing: 20) {
            Image(systemName: "magnifyingglass").font(.title).foregroundStyle(.secondary)
            Text(label).font(.body)
        }.frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    private func highlighting(_ value: String, _ terms: [String]) -> AttributedString {
        var text = AttributedString(value)
        for term in terms where !term.isEmpty {
            var start = value.startIndex
            while let range = value.range(of: term, options: .caseInsensitive, range: start..<value.endIndex),
                  range.upperBound > start {
                if let match = Range(range, in: text) { text[match].inlinePresentationIntent = .stronglyEmphasized }
                start = range.upperBound
            }
        }
        return text
    }
}
