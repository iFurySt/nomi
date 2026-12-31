import SwiftUI
import WebKit

@main
struct NomiMobileApp: App {
    @State private var library = Library()
    @State private var cloud = MobileCloud()

    @AppStorage(AppAppearance.key) private var appearance = AppAppearance.system

    var body: some Scene {
        WindowGroup {
            Workspace(library: library, cloud: cloud)
                .tint(.primary)
                .background(WindowAppearance(appearance: appearance))
                .task {
                    // Make the existing local grant available before the first system translation.
                    let connection = ChatGPTConnection.shared
                    await connection.perform { try connection.restore() }
                }
                .environment(\.manuscriptIconLoader, cloud.canvasImage)
                .environment(\.locale, AppLanguage.current.locale)
        }
    }
}

private extension EnvironmentValues {
    var manuscriptToolbarEdge: HorizontalEdge? {
        if #available(iOS 27.1, *) { return toolbarVerticalEdge }
        return nil
    }
}

/// The system can place a vertical toolbar on the outside of either split window.
/// Only the window with the status indicators gets a matching safe area.
struct WorkspaceRail {
    static let actionSize: CGFloat = 48
    static let actionInset: CGFloat = 24
    let edge: HorizontalEdge?
    let safeWidth: CGFloat

    init(edge: HorizontalEdge?, safeArea: EdgeInsets) {
        self.edge = edge
        safeWidth = switch edge {
        case .leading: safeArea.leading
        case .trailing: safeArea.trailing
        case nil: 0
        }
    }

    var width: CGFloat {
        guard edge != nil else { return 0 }
        return max(safeWidth, Self.actionInset + Self.actionSize + ManuscriptTypography.railGutter)
    }

    func drawerWidth(available: CGFloat) -> CGFloat {
        // Centre the controls on the exposed strip. GeometryReader excludes the system inset.
        let strip = max(safeWidth, Self.actionSize + 2 * Self.actionInset)
        return max(0, available + safeWidth - strip)
    }

    func insets(behindSidebar sidebarWidth: CGFloat) -> EdgeInsets {
        EdgeInsets(top: 0, leading: edge == .leading ? max(0, width - sidebarWidth) : 0,
                   bottom: 0, trailing: edge == .trailing ? width : 0)
    }
}

/// The system places the first action on the current window's rail, or in the top bar.
struct WorkspaceNavigationItem<Content: View>: ToolbarContent {
    @ViewBuilder let content: () -> Content

    var body: some ToolbarContent {
        if #available(iOS 27.1, *) {
            ToolbarItem(placement: .cancellationAction, content: content)
                .axisBehavior(.verticalPreferred)
        } else {
            ToolbarItem(placement: .cancellationAction, content: content)
        }
    }
}

struct WorkspaceCloseButton: View {
    let label: LocalizedStringKey
    let action: () -> Void

    var body: some View {
        Button(label, image: .sidebarClose, action: action)
    }
}

struct Workspace: View {
    @Environment(\.manuscriptToolbarEdge) private var toolbarEdge
    @Environment(\.horizontalSizeClass) private var horizontalSizeClass
    @Environment(\.verticalSizeClass) private var verticalSizeClass
    let library: Library
    let cloud: MobileCloud
    @State private var accountPanel = false
    @Environment(\.scenePhase) private var scene
    private var syncConnected: Bool { cloud.session?.spaceID != nil }
    private var needsSyncAttention: Bool { syncConnected && (!cloud.replica.pending.isEmpty || cloud.message != nil) }
    private var notes: [Manuscript] { cloud.notes + library.notes }
    @AppStorage("lastManuscript") private var lastID = ""
    @AppStorage("expandedManuscriptBranches") private var branchData = Data()
    @State private var pinned = true
    @State private var drawer = false
    @State private var sidebarScrollRow: UUID?
    @Observable final class EditSession {
        var draft: Manuscript
        let original: Manuscript
        let caret: ManuscriptCaret?
        weak var input: UITextView?
        var canUndo = false
        weak var richInput: UIView?
        var richUndo: (() -> Void)?
        fileprivate let keyboardSession = ManuscriptKeyboardSession()

        init(draft: Manuscript, original: Manuscript, caret: ManuscriptCaret? = nil) {
            self.draft = draft
            self.original = original
            self.caret = caret
        }
    }

    @State private var editing: EditSession?
    @State private var controls = ReadingControls()
    @Environment(\.accessibilityVoiceOverEnabled) private var voiceOver

    private var reading: Bool {
        toolbarEdge == nil && controls.hidden && editing == nil && !drawer && !voiceOver && current != nil
    }

    @State private var deleting: ManuscriptDeletion?
    @State private var finding: Manuscript?
    private let legacyFooterViews = UserDefaults.standard.dictionary(forKey: "subnoteLayouts") as? [String: String] ?? [:]
    @State private var recordSession: RecordSession?
    @State private var collectionSession: CollectionSession?
    @State private var propertySession: PropertySession?
    @State private var moving: Manuscript?
    @AppStorage("manuscriptEditLocks") private var editLockData = Data()
    @State private var searchPresented = false
    @State private var searchEngine = ManuscriptSearchEngine()
    @State private var searchTarget: SearchTarget?
    private var searchSpace: String {
        "nomi.search.v1." + (ProcessInfo.processInfo.environment["NOMI_UI_LIBRARY"] ?? cloud.session?.spaceID ?? "device")
    }
    @State private var dragDistance: CGFloat?
    @Environment(\.colorScheme) private var scheme
    @Environment(\.colorSchemeContrast) private var contrast
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    private var current: Manuscript? {
        notes.first { $0.id.uuidString == lastID } ?? notes.first
    }

    private var readingWorkspace: some View {
        GeometryReader { geo in layout(in: geo) }
        .environment(\.readingControls, controls)
        .onChange(of: toolbarEdge) { controls.reveal() }
        .onChange(of: current?.id) { controls.reveal() }
        .onChange(of: editing != nil) { controls.reveal() }
        .onChange(of: drawer) { controls.reveal() }
        .onChange(of: pinned) { controls.reveal() }
        .onChange(of: searchTarget?.id) { controls.reveal() }
    }

    var body: some View {
        readingWorkspace
        .overlayPreferenceValue(ManuscriptPanelPreference.self) { $0 }
        .background {
            WorkspaceRotationObserver {
                controls.reveal()
                if editing?.keyboardSession.importingAttachment != true { finishEditing() }
            }
            .allowsHitTesting(false)
            .accessibilityHidden(true)
        }
        .task(id: "\(cloud.session?.spaceID ?? "")/\(scene == .active)") {
            guard cloud.session?.spaceID != nil, scene == .active else { return }
            while !Task.isCancelled {
                await cloud.sync()
                do { try await Task.sleep(for: .seconds(15)) } catch { return }
            }
        }
        .onReceive(NotificationCenter.default.publisher(for: UIApplication.userDidTakeScreenshotNotification)) { _ in
            editing?.keyboardSession.didCaptureScreen()
        }
        .onReceive(NotificationCenter.default.publisher(for: UIWindow.didBecomeKeyNotification)) { _ in
            editing?.keyboardSession.restoreCapturedInput()
        }
        .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardDidShowNotification)) { _ in
            editing?.keyboardSession.rememberResponder()
        }
        .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillHideNotification)) { _ in
            editing?.keyboardSession.willHide()
        }
        .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillShowNotification)) { _ in
            editing?.keyboardSession.dismissalStarted = false
        }
        .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardDidHideNotification)) { event in
            // Commit only a completed dismissal in this editor's window. A cancelled drag
            // or a focus change between text blocks keeps the editing session alive.
            func hasInputFocus(_ view: UIView) -> Bool {
                view.isFirstResponder || view.subviews.contains(where: hasInputFocus)
            }
            guard scene == .active, let session = editing, !session.keyboardSession.importingAttachment, session.keyboardSession.consumeDismissal(),
                  let input = session.richInput ?? session.input, let window = input.window,
                  window.isKeyWindow,
                  (event.object as? UIScreen).map({ $0 == window.windowScene?.screen }) ?? true,
                  !hasInputFocus(input) else { return }
            finishEditing()
        }
        .onChange(of: scene) { _, phase in
            if phase == .active { editing?.keyboardSession.restoreCapturedInput() }
            else { searchTarget = nil; cloud.pause() }
        }
        .onChange(of: cloud.session?.spaceID) { _, _ in
            searchTarget = nil
            searchEngine = ManuscriptSearchEngine()
            if editing?.original.remoteID != nil { editing = nil }
            if deleting?.root.remoteID != nil { deleting = nil }
            if recordSession?.note.remoteID != nil { recordSession = nil }
            if collectionSession?.note.remoteID != nil { collectionSession = nil }
            if propertySession?.note.remoteID != nil { propertySession = nil }
        }
        .onChange(of: current?.id) { _, id in
            if id != searchTarget?.match.id { searchTarget = nil }
            if let id {
                let key = searchSpace
                Task { await searchEngine.record(.visit, in: key, id: id) }
            }
        }
        .task(id: searchTarget?.id) {
            guard let target = searchTarget else { return }
            do { try await Task.sleep(for: .seconds(15)) } catch { return }
            if target.match.id == current?.id && target.space == searchSpace && scene == .active {
                await searchEngine.record(.read, in: target.space, id: target.match.id, query: target.query)
            }
            searchTarget = nil
        }
        .fullScreenCover(isPresented: $searchPresented) {
            ManuscriptSearch(notes: notes, loading: syncConnected && cloud.busy && !cloud.replica.initialized,
                             engine: searchEngine, space: searchSpace) { note, match, query, position in
                open(note)
                let key = searchSpace
                searchTarget = query.isEmpty ? nil : SearchTarget(match: match, query: query, space: key)
                if !query.isEmpty {
                    Task { await searchEngine.record(.choose, in: key, id: note.id, query: query, position: position) }
                }
                searchPresented = false
            }
        }
        .fullScreenCover(isPresented: $accountPanel) { CloudPanel(cloud: cloud, library: library) }
        .sheet(item: $recordSession) { session in
            RecordEditor(session: session) { draft in
                guard !session.readOnly, let latest = current, latest.id == session.note.id, !isLocked(latest),
                      latest.remoteID == session.note.remoteID, latest.revision == session.note.revision,
                      latest.cloudVersions == session.note.cloudVersions,
                      latest.records(for: session.key) == session.records else { throw LibraryError.conflict }
                _ = try save(draft, original: session.note)
            }.id(session.id)
        }
        .sheet(item: $collectionSession) { session in
            CollectionEditor(session: session) { draft in
                guard let latest = notes.first(where: { $0.id == draft.id }), !isLocked(latest),
                      latest.revision == session.note.revision, latest.cloudVersions == session.note.cloudVersions,
                      ManuscriptProperties(latest, in: notes) == session.schema else { throw LibraryError.conflict }
                _ = try save(draft, original: session.note)
            }
        }
        .sheet(item: $propertySession) { session in
            PropertyEditor(session: session, compact: horizontalSizeClass == .compact || verticalSizeClass == .compact) { draft, converting in
                guard let latest = notes.first(where: { $0.id == draft.id }), !isLocked(latest),
                      latest.revision == session.note.revision,
                      ManuscriptProperties(latest, in: notes) == session.schema,
                      !converting || (latest.cloudVersions == session.note.cloudVersions &&
                        (latest.remoteID == nil || cloud.replica.allowsPropertyImport(latest)))
                else { throw LibraryError.conflict }
                _ = try save(draft, original: session.note)
            }
            .id(session.id)
        }
        .sheet(item: $finding) { note in
            NavigationStack {
                ManuscriptFind(note: note)
                    .navigationTitle("文内查找")
                    .navigationBarTitleDisplayMode(.inline)
                    .toolbar {
                        ToolbarItem(placement: .confirmationAction) { Button("关闭") { finding = nil } }
                    }
            }
        }
        .sheet(item: $moving) { note in
            let destinations = note.destinationIDs(in: notes)
            NavigationStack {
                List {
                    if note.parentID != nil {
                        Button("根目录", systemImage: "folder") { move(note, to: nil) }
                    }
                    ForEach(outline.rows.filter { destinations.contains($0.id) }) { row in
                        Button { move(note, to: row.id) } label: {
                            ManuscriptRowLabel(note: row.note)
                                .padding(.leading, row.leadingIndent)
                        }
                    }
                }
                .overlay {
                    if note.parentID == nil && destinations.isEmpty {
                        ContentUnavailableView("没有可用的目标文稿", systemImage: "folder")
                    }
                }
                .navigationTitle("移动文稿")
                .toolbar { ToolbarItem(placement: .cancellationAction) { Button("取消") { moving = nil } } }
            }
        }
        .onChange(of: editLockData) {
            if let editing, isLocked(editing.original) { finishEditing() }
        }
        .alert("删除文稿？", isPresented: Binding(get: { deleting != nil }, set: { if !$0 { deleting = nil } }), presenting: deleting) { deletion in
            Button("取消", role: .cancel) { }
            Button("删除", role: .destructive) { delete(deletion) }
        } message: { deletion in
            deletionMessage(deletion)
        }
        .alert("操作未完成", isPresented: Binding(get: { library.problem != nil }, set: { if !$0 { library.problem = nil } })) {
            Button("好") { library.problem = nil }
        } message: { Text(library.problem ?? "") }
    }

    @ViewBuilder private func layout(in geo: GeometryProxy) -> some View {
        let regularPhone = horizontalSizeClass == .regular && UIDevice.current.userInterfaceIdiom == .phone
        let rail = toolbarEdge
        let wide = regularPhone ? rail != nil : geo.size.width >= 700 && geo.size.width > geo.size.height
        let layoutRail = WorkspaceRail(edge: rail, safeArea: geo.safeAreaInsets)
        let usesRail = rail != nil
        let sideWidth: CGFloat = if wide {
            min(290, geo.size.width * 0.32)
        } else if usesRail {
            layoutRail.drawerWidth(available: geo.size.width)
        } else {
            min(320, geo.size.width * 0.85)
        }
        if #available(iOS 27.1, *), usesRail || regularPhone {
            let portraitDrawer = !wide && !usesRail
            // The cover camera occupies the bottom action slot in this rotation.
            let cameraBelow = !wide && rail == .trailing && geo.size.width > geo.size.height
            NavigationStack {
                workspaceContent(wide: wide, layoutRail: layoutRail, nativeToolbar: true, sideWidth: sideWidth,
                                 cameraBelow: cameraBelow)
                    .navigationBarTitleDisplayMode(.inline)
                    .toolbarBackgroundVisibility(.hidden, for: .navigationBar)
                    .scrollEdgeEffectHidden(true, for: .vertical)
                    .toolbar {
                        if !reading && (!portraitDrawer || !drawer) {
                            WorkspaceNavigationItem {
                                directoryToggle(expanded: wide ? pinned : drawer) {
                                    if wide { pinned.toggle() } else { toggleDrawer() }
                                }
                            }
                        }
                        if usesRail && !wide && drawer {
                            ToolbarItem(placement: .topBarPinnedTrailing) {
                                composeButton(horizontalToolbar: true, inDrawer: true)
                            }
                            .axisBehavior(.verticalPreferred)
                        } else if let editing, wide || !drawer {
                            // UIKit adds the navigation and completion actions here when the rail runs out of room.
                            ToolbarOverflowMenu {
                                Button("撤销", systemImage: "arrow.uturn.backward") {
                                    if let undo = editing.richUndo { undo() } else { editing.input?.undoManager?.undo() }
                                }
                                    .disabled(!editing.canUndo)
                            }
                            ToolbarItem(placement: .topBarPinnedTrailing) {
                                Button("完成编辑", systemImage: "checkmark") { finishEditing() }
                                    .buttonStyle(.borderedProminent)
                                    .tint(.primary)
                                    .foregroundStyle(Color(uiColor: .systemBackground))
                                    .accessibilityHint("保存文稿并收起键盘")
                                    .accessibilityIdentifier("finishEditing")
                            }
                            .axisBehavior(.verticalPreferred)
                        } else if !reading && (wide || !drawer || portraitDrawer) {
                            ToolbarItemGroup(placement: .topBarTrailing) {
                                ShareLink(item: current?.shareText ?? "") {
                                    Label("分享文稿", systemImage: "square.and.arrow.up")
                                }
                                .disabled(current == nil)
                                .accessibilityIdentifier("shareManuscript")
                                .accessibilityHidden(portraitDrawer && drawer)
                                Menu("更多操作", systemImage: "ellipsis") {
                                    if let note = current { documentActions(note) }
                                    if needsSyncAttention {
                                        Button(cloud.message ?? AppLanguage.text("待同步"), systemImage: "icloud") { accountPanel = true }
                                    }
                                }
                                .disabled(current == nil && !needsSyncAttention)
                                .accessibilityHidden(portraitDrawer && drawer)
                            }
                            .axisBehavior(.verticalPreferred)
                        }
                    }
            }
            .accessibilityHidden(portraitDrawer && drawer)
            .allowsHitTesting(!(portraitDrawer && drawer))
            .overlay(alignment: .leading) {
                if portraitDrawer {
                    drawerLayer(sideWidth: sideWidth, rail: nil, nativeToolbar: true)
                        .ignoresSafeArea(.container, edges: .vertical)
                        .accessibilityElement(children: .contain)
                        .accessibilityHidden(!drawer)
                        .allowsHitTesting(drawer)
                        .animation(reduceMotion ? nil : .easeOut(duration: 0.18), value: drawer)
                }
            }
            .gesture(sidebarPan(width: sideWidth, wide: wide))
            .ignoresSafeArea(.container, edges: usesRail ? (rail == .leading ? .leading : .trailing) : [])
        } else {
            workspaceContent(wide: wide, layoutRail: layoutRail, nativeToolbar: false, sideWidth: sideWidth)
                .gesture(sidebarPan(width: sideWidth, wide: wide))
        }
    }

    private let bottomActionInset: CGFloat = 24

    private func workspaceContent(wide: Bool, layoutRail: WorkspaceRail, nativeToolbar: Bool, sideWidth: CGFloat,
                                  cameraBelow: Bool = false) -> some View {
        let rail = layoutRail.edge
        let usesRail = rail != nil
        let leading = rail == .leading
        let railEdges: Edge.Set = usesRail ? (leading ? .leading : .trailing) : []
        let visibleWidth = wide ? sidebarVisibleWidth(sideWidth, open: pinned) : 0
        let sidebarInset = leading ? min(visibleWidth, layoutRail.width) : 0
        let textRail = layoutRail.insets(behindSidebar: visibleWidth)
        return ZStack(alignment: .leading) {
            HStack(spacing: 0) {
                if wide {
                    sidebar(compact: false, rail: rail, nativeToolbar: nativeToolbar)
                        .frame(width: sideWidth)
                        .ignoresSafeArea(.container, edges: usesRail ? .top : [])
                        .ignoresSafeArea(.all, edges: .bottom)
                        .overlay(alignment: .trailing) {
                            Divider()
                                .background(sidebarSurface, ignoresSafeAreaEdges: [])
                                .ignoresSafeArea(.container, edges: .vertical)
                        }
                        .modifier(SlidingSidebar(offset: visibleWidth - sideWidth, width: sideWidth))
                        .frame(width: visibleWidth, alignment: .leading)
                        .allowsHitTesting(pinned)
                        .accessibilityHidden(!pinned)
                }
                detail(wide: wide, nativeToolbar: nativeToolbar, textRail: textRail).frame(maxWidth: .infinity)
                    .accessibilityHidden(!wide && drawer)
                    .allowsHitTesting(wide || !drawer)
            }
            .padding(.leading, sidebarInset)
            if !wide && (usesRail || !nativeToolbar) {
                drawerLayer(sideWidth: sideWidth, rail: rail, nativeToolbar: nativeToolbar)
            }
            Group {
                if usesRail && !wide && drawer {
                    accountAndSearch(vertical: true)
                } else if !reading && editing == nil && (nativeToolbar || wide || !drawer) {
                    composeButton(horizontalToolbar: nativeToolbar && !wide && !usesRail)
                }
            }
            .padding(leading ? .leading : .trailing, WorkspaceRail.actionInset)
            .padding(.bottom, bottomActionInset + (cameraBelow ? sidebarActionSize + 12 : 0))
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: leading ? .bottomLeading : .bottomTrailing)
            .ignoresSafeArea(wide ? .all : .container, edges: .bottom)
        }
        // Duo reserves a side rail for system controls. Only prose and controls reserve its width; the document scrolls behind it.
        .ignoresSafeArea(.container, edges: railEdges)
        .animation(reduceMotion ? nil : .easeOut(duration: 0.18), value: drawer)
        .animation(reduceMotion ? nil : .snappy(duration: 0.24), value: pinned)
        .animation(reduceMotion ? nil : .easeOut(duration: 0.16), value: reading)
        .background { if wide { Color.clear.contentShape(Rectangle()) } }
        .onChange(of: wide) { _, _ in drawer = false; dragDistance = nil }
    }

    private func drawerLayer(sideWidth: CGFloat, rail: HorizontalEdge?, nativeToolbar: Bool) -> some View {
        let usesRail = rail != nil
        let visibleWidth = sidebarVisibleWidth(sideWidth, open: drawer)
        let reveal = visibleWidth / max(1, sideWidth)
        let dimming = scheme == .light ? 54.0 / 255 : (nativeToolbar ? 0.5 : 0.24)
        return ZStack(alignment: .leading) {
            Color.black.opacity(dimming * reveal)
                .ignoresSafeArea()
                .contentShape(Rectangle())
                .onTapGesture { drawer = false }
                .allowsHitTesting(drawer).accessibilityHidden(true)
            sidebar(compact: true, rail: rail, nativeToolbar: nativeToolbar)
                .frame(width: sideWidth)
                .modifier(SlidingSidebar(offset: visibleWidth - sideWidth, width: sideWidth))
                .frame(width: sideWidth)
                .mask { Rectangle().ignoresSafeArea(.container, edges: .vertical) }
                .frame(maxWidth: .infinity, alignment: rail == .leading ? .trailing : .leading)
                .ignoresSafeArea(.container, edges: usesRail ? .vertical : .bottom)
                .allowsHitTesting(drawer)
                .accessibilityHidden(!drawer)
        }
    }

    private func sidebarVisibleWidth(_ width: CGFloat, open: Bool) -> CGFloat {
        min(width, max(0, (open ? width : 0) + (dragDistance ?? 0)))
    }

    private func toggleDrawer() {
        if drawer || finishEditing() { drawer.toggle() }
    }

    private func sidebarPan(width sideWidth: CGFloat, wide: Bool) -> SidebarPan {
        let isOpen = wide ? pinned : drawer
        return SidebarPan(isOpen: isOpen, columnWidth: wide ? sideWidth : nil) { distance in
            dragDistance = distance
        } onRelease: { distance, velocity, cancelled in
            let projected = distance + velocity * 0.16
            let progress = isOpen ? -projected : projected
            let settle = progress > sideWidth * 0.45
            withAnimation(reduceMotion ? nil : .snappy(duration: 0.24)) {
                if !cancelled && settle {
                    if wide {
                        pinned.toggle()
                    } else {
                        toggleDrawer()
                    }
                }
                dragDistance = nil
            }
        }
    }

    private func save(_ note: Manuscript, original: Manuscript) throws -> UUID {
        if original.remoteID != nil { return try cloud.save(note, original: original) }
        try library.save(note)
        return note.id
    }

    @discardableResult private func finishEditing() -> Bool {
        guard let editing else { return true }
        editing.input?.unmarkText()
        do {
            lastID = try save(editing.draft, original: editing.original).uuidString
            self.editing = nil
            return true
        } catch {
            library.problem = error.localizedDescription
            return false
        }
    }

    private func create(under parent: Manuscript? = nil, properties: [ManuscriptProperty] = []) {
        guard finishEditing() else { return }
        do {
            var blank = Manuscript()
            blank.parentID = parent?.id
            blank.properties = properties
            let createSynced = parent.map { $0.remoteID != nil } ?? syncConnected
            let id: UUID
            if createSynced {
                id = try cloud.save(blank, original: nil)
            } else {
                try library.save(blank)
                id = blank.id
            }
            guard let created = notes.first(where: { $0.id == id }) else { throw LibraryError.conflict }
            var draft = created
            draft.title = ""
            revealAncestors(of: created.id)
            lastID = id.uuidString
            drawer = false
            editing = EditSession(draft: draft, original: created, caret: .title)
        } catch { library.problem = error.localizedDescription }
    }

    private var outline: ManuscriptOutline { ManuscriptOutline(notes) }

    private var expandedBranches: Set<UUID> {
        (try? JSONDecoder().decode(Set<UUID>.self, from: branchData)) ?? []
    }

    private func setBranches(_ branches: Set<UUID>) {
        if let data = try? JSONEncoder().encode(branches) { branchData = data }
    }

    private func revealAncestors(of id: UUID) {
        let expanded = expandedBranches
        let updated = expanded.union(outline.ancestors(of: id))
        if expanded != updated { setBranches(updated) }
    }

    private func open(_ note: Manuscript) {
        guard finishEditing() else { return }
        revealAncestors(of: note.id)
        lastID = note.id.uuidString
        drawer = false
    }

    private var finishButton: some View {
        Button { finishEditing() } label: {
            Image(systemName: "checkmark")
                .font(.system(size: 22, weight: .semibold))
                .foregroundStyle(.white)
                .frame(width: 48, height: 48)
                .background(Color(red: 0.78, green: 0.62, blue: 0.18), in: Circle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel("完成编辑")
        .accessibilityHint("保存文稿并收起键盘")
        .accessibilityIdentifier("finishEditing")
    }

    private func composeButton(horizontalToolbar: Bool, inDrawer: Bool = false) -> some View {
        let button = Button { create() } label: {
            Image(.newManuscript)
                .frame(width: horizontalToolbar ? nil : 48, height: horizontalToolbar ? nil : 48)
                .contentShape(Circle())
        }
        return Group {
            if inDrawer {
                button.buttonStyle(.borderedProminent)
                    .tint(.primary)
                    .foregroundStyle(Color(uiColor: .systemBackground))
            } else if #available(iOS 26, *), horizontalToolbar {
                button.controlSize(.extraLarge).buttonBorderShape(.circle).buttonStyle(.glass)
            } else {
                button.buttonStyle(.plain)
                    .modifier(CircularGlass())
            }
        }
        .accessibilityLabel("新建文稿")
        .accessibilityHint("在根目录下创建")
        .accessibilityIdentifier("newRoot")
        .disabled(syncConnected && !cloud.replica.initialized)
    }

    private func iconButton(_ label: String, _ icon: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: icon).frame(width: 44, height: 44).contentShape(Rectangle())
        }.accessibilityLabel(label).buttonStyle(.plain)
    }

    @ViewBuilder private func directoryToggle(expanded: Bool, action: @escaping () -> Void) -> some View {
        if expanded {
            WorkspaceCloseButton(label: "收起目录", action: action)
                .accessibilityIdentifier("收起目录")
        } else {
            Button("打开目录", image: .directoryMenu, action: action)
                .accessibilityIdentifier("打开目录")
        }
    }

    private func directoryButton(expanded: Bool, action: @escaping () -> Void) -> some View {
        let button = directoryToggle(expanded: expanded, action: action)
            .labelStyle(.iconOnly)
            .font(.title3)
            .controlSize(.large)
            .buttonBorderShape(.circle)
        return Group {
            if #available(iOS 26, *) { button.buttonStyle(.glass) }
            else { button.buttonStyle(.bordered) }
        }
    }

    @ScaledMetric(relativeTo: .title2) private var brandScale: CGFloat = 1

    private func brand(height: CGFloat) -> some View {
        Image("SidebarWordmark")
            .resizable()
            .scaledToFit()
            .frame(height: height)
            .foregroundStyle(.primary)
            .accessibilityLabel("Nomi")
            .allowsHitTesting(false)
    }

    private let sidebarActionSize = WorkspaceRail.actionSize

    private var accountButton: some View {
        Button { if finishEditing() { accountPanel = true } } label: {
            Group {
                if let email = cloud.session?.email {
                    Text(String(email.prefix(1)).uppercased()).font(.headline)
                        .foregroundStyle(.white).frame(width: 32, height: 32)
                        .background(Color.indigo, in: Circle())
                } else { Image(systemName: "person.crop.circle").font(.title2) }
            }.frame(width: sidebarActionSize, height: sidebarActionSize)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(cloud.session == nil ? "登录 Nomi" : "个人设置")
        .accessibilityIdentifier("sidebarAccount")
    }

    private func accountAndSearch(vertical: Bool) -> some View {
        let layout = vertical ? AnyLayout(VStackLayout(spacing: 6)) : AnyLayout(HStackLayout(spacing: 6))
        return layout {
            if vertical { accountButton }
            Button {
                if finishEditing() { searchPresented = true }
            } label: {
                Image(.sidebarSearch)
                    .frame(width: sidebarActionSize, height: sidebarActionSize).contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel("搜索文稿")
            .accessibilityIdentifier("openSearch")
            if !vertical { accountButton }
        }
        .modifier(CapsuleGlass())
    }

    private var sidebarSurface: Color {
        Color(white: scheme == .dark ? 33 / 255 : 249 / 255)
    }

    private var sidebarSelection: Color {
        if contrast == .increased { return .primary.opacity(0.16) }
        return Color(white: scheme == .dark ? 48 / 255 : 243 / 255)
    }

    private func sidebar(compact: Bool, rail: HorizontalEdge?, nativeToolbar: Bool) -> some View {
        let usesRail = rail != nil
        let coverRail = compact && usesRail
        // Keep the highlight near the drawer edge while aligning icons with the wordmark.
        let gutter: CGFloat = 32
        let railGutter: CGFloat = 20
        let rowInset: CGFloat = 8
        let left = coverRail && rail == .leading ? railGutter : gutter
        let right = coverRail && rail == .trailing ? railGutter : gutter
        let brandHeight = 24 * brandScale
        let headerHeight = max(sidebarActionSize, brandHeight + 24)
        let headerTop: CGFloat = nativeToolbar ? 28 : (compact ? 4 : 24)
        let brandTop = headerTop + (headerHeight - brandHeight) / 2
        let transitionHeight = brandHeight + 14
        let fadeBottom = brandTop + transitionHeight
        return ZStack(alignment: .bottomTrailing) {
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 0) {
                    let tree = outline
                    let expanded = expandedBranches
                    let selected = current?.id
                    ForEach(tree.visibleRows(expanded: expanded)) { row in
                        let note = row.note
                        let hasChildren = tree.children[note.id] != nil
                        let willCollapse = selected == note.id && expanded.contains(note.id)
                        // A primary action keeps taps on the row. Long presses present the
                        // menu in place without lifting a second copy of the scroll content.
                        Menu {
                            Section {
                                Button("新建子文稿", systemImage: "plus") { create(under: note) }
                                Button("移动到…", systemImage: "arrow.turn.down.right") {
                                    moving = sidebarTarget(note)
                                }
                                Button("删除文稿", systemImage: "trash", role: .destructive) {
                                    confirmDeletion(note)
                                }
                            } header: {
                                Text(verbatim: note.title)
                            }
                        } label: {
                            ManuscriptRowLabel(note: note, hasChildren: hasChildren)
                                .lineLimit(1)
                                .visualEffect { label, geometry in
                                    // Start as the label enters the fade, independent of its padded tap target.
                                    let labelTop = geometry.frame(in: .named("sidebarViewport")).minY
                                    let progress = min(1, max(0, (fadeBottom - labelTop) / transitionHeight))
                                    return label.blur(radius: progress * (1 + 2 * progress))
                                }
                                .padding(.leading, left - rowInset + row.leadingIndent)
                                .padding(.trailing, right - rowInset)
                                .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                                .contentShape(Rectangle())
                        } primaryAction: {
                            if hasChildren {
                                guard finishEditing() else { return }
                                var next = expanded
                                if willCollapse { next.remove(note.id) } else { next.insert(note.id) }
                                setBranches(next)
                                lastID = note.id.uuidString
                            } else {
                                open(note)
                            }
                        }
                        .menuOrder(.fixed)
                        .menuIndicator(.hidden)
                        .buttonStyle(.plain)
                        .accessibilityIdentifier("noteRow")
                        .accessibilityAddTraits(selected == note.id ? .isSelected : [])
                        .accessibilityValue(row.depth == 0 ? "根文稿" : "第\(row.depth + 1)层")
                        .accessibilityHint(hasChildren ? (willCollapse ? "收起子文稿" : "打开文稿并展开子文稿") : "")
                        .background {
                            if selected == note.id {
                                RoundedRectangle(cornerRadius: 11, style: .continuous)
                                    .fill(sidebarSelection)
                                    .padding(.horizontal, 2)
                                    .padding(.vertical, 3)
                            }
                        }
                    }
                }
                .scrollTargetLayout()
                .padding(.horizontal, rowInset)
            }
            .coordinateSpace(name: "sidebarViewport")
            .contentMargins(.top, headerTop + headerHeight + 4, for: .scrollContent)
            .contentMargins(.bottom, bottomActionInset + (coverRail ? 0 : sidebarActionSize), for: .scrollContent)
            .scrollPosition(id: $sidebarScrollRow, anchor: .top)
            .accessibilityIdentifier("sidebarResults").scrollDismissesKeyboard(.interactively)
            .overlay(alignment: .top) {
                LinearGradient(stops: [
                    .init(color: sidebarSurface.opacity(0.7), location: 0),
                    .init(color: sidebarSurface.opacity(0.45), location: 0.4),
                    .init(color: sidebarSurface.opacity(0.05), location: 0.8),
                    .init(color: .clear, location: 1)
                ], startPoint: UnitPoint(x: 0.5, y: brandTop / fadeBottom), endPoint: .bottom)
                    .frame(height: fadeBottom)
                    .accessibilityHidden(true)
                    .allowsHitTesting(false)
            }
            .overlay(alignment: .top) {
                HStack(spacing: 8) {
                    brand(height: brandHeight)
                    Spacer()
                    if coverRail && needsSyncAttention {
                        iconButton(cloud.message ?? AppLanguage.text("待同步"), cloud.message == nil ? "icloud.and.arrow.up" : "exclamationmark.icloud") { accountPanel = true }
                    }
                    if !nativeToolbar || (compact && !usesRail) {
                        directoryButton(expanded: true) {
                            if compact { drawer = false } else { pinned = false }
                        }
                    }
                }.padding(.leading, left).padding(.trailing, coverRail ? railGutter : WorkspaceRail.actionInset).frame(height: headerHeight)
                    .padding(.top, headerTop)
            }
            if !coverRail {
                accountAndSearch(vertical: false)
                    .padding(.trailing, WorkspaceRail.actionInset)
                    .padding(.bottom, bottomActionInset)
            }
        }
        .frame(maxHeight: .infinity)
        .background(sidebarSurface.ignoresSafeArea())
    }

    private var editLocks: Set<String> {
        (try? JSONDecoder().decode(Set<String>.self, from: editLockData)) ?? []
    }

    private func lockKey(_ note: Manuscript) -> String {
        if note.remoteID != nil, let identity = cloud.session {
            return "\(identity.site.absoluteString)/\(identity.userID)/\(identity.spaceID ?? "")/\(note.id)"
        }
        return "local/\(note.id)"
    }

    private func isLocked(_ note: Manuscript) -> Bool { editLocks.contains(lockKey(note)) }

    private func toggleEditLock(_ note: Manuscript) {
        var locks = editLocks
        let key = lockKey(note)
        if locks.contains(key) { locks.remove(key) } else { locks.insert(key) }
        do { editLockData = try JSONEncoder().encode(locks) }
        catch { library.problem = error.localizedDescription }
    }

    private func sidebarTarget(_ note: Manuscript) -> Manuscript? {
        // The open draft may be the menu target. Saving can change its title and sync versions.
        guard finishEditing() else { return nil }
        return notes.first { $0.id == note.id && $0.remoteID == note.remoteID }
    }

    private func confirmDeletion(_ note: Manuscript) {
        guard let target = sidebarTarget(note) else { return }
        deleting = ManuscriptDeletion(target, in: target.remoteID == nil ? library.notes : cloud.notes)
    }

    private func deletionMessage(_ deletion: ManuscriptDeletion) -> Text {
        let note = deletion.root
        let count = deletion.descendantCount
        if count == 0 {
            return Text(note.remoteID == nil ? "“\(note.title)”将从此设备删除。" : "“\(note.title)”也会从其他已同步的设备删除。")
        }
        return note.remoteID == nil
            ? Text("将从此设备删除“\(note.title)”及其全部子文稿（\(count) 篇）。")
            : Text("将从所有已同步的设备删除“\(note.title)”及其全部子文稿（\(count) 篇）。")
    }

    private func delete(_ deletion: ManuscriptDeletion) {
        let root = deletion.root
        let selected = current?.id
        do {
            if root.remoteID == nil { try library.delete(deletion) }
            else { try cloud.remove(deletion) }
            setBranches(expandedBranches.filter { !deletion.contains($0) })
            if let selected, deletion.contains(selected) {
                lastID = (root.parentID ?? notes.first?.id)?.uuidString ?? ""
                if let current { revealAncestors(of: current.id) }
            }
        } catch {
            library.problem = AppLanguage.text("无法删除文稿。") + " " + error.localizedDescription
        }
    }

    private func move(_ note: Manuscript, to parentID: UUID?) {
        moving = nil
        do {
            if note.remoteID == nil { try library.move(note, to: parentID) }
            else { try cloud.move(note, to: parentID) }
            if let current { revealAncestors(of: current.id) }
        } catch { library.problem = error.localizedDescription }
    }

    private func editProperty(_ id: String, on note: Manuscript, definition: Bool = false) {
        guard !isLocked(note), finishEditing(),
              let latest = notes.first(where: { $0.id == note.id }) else { return }
        let schema = ManuscriptProperties(latest, in: notes)
        guard schema.supported else { library.problem = LibraryError.unsupported.localizedDescription; return }
        let field = schema.fields.first { $0.id == id }
        guard id.isEmpty || field != nil else { return }
        let preview = id.isEmpty && (latest.remoteID == nil || cloud.replica.allowsPropertyImport(latest))
            ? PropertyImport(latest, schema: schema) : nil
        propertySession = PropertySession(note: latest, schema: schema, field: field, conversion: preview, definition: definition)
    }

    private func collectionAction(_ message: CloudJSON, on note: Manuscript) {
        guard let action = message["action"] as? String, let key = message["block"] as? String,
              current?.id == note.id, finishEditing(), let parent = notes.first(where: { $0.id == note.id }),
              var settings = parent.settings(for: key) else { return }
        let records = parent.records(for: key)
        if action == "record" {
            guard let records, let id = message["row"] as? String, let row = records.row(id) else { return }
            if let linked = row["noteId"] as? String {
                if let target = notes.first(where: {
                    ($0.remoteID == nil) == (parent.remoteID == nil) && ($0.remoteID ?? $0.noteID) == linked
                }) { open(target) }
            } else if let item = try? records.draft(id: id) {
                recordSession = RecordSession(note: parent, key: key, records: records, target: .row(item),
                                              readOnly: isLocked(parent) || !parent.collectionsSupported)
            }
            return
        }
        let child = (message["child"] as? String).flatMap { id in
            notes.first { $0.id.uuidString == id && $0.parentID == parent.id }
        }
        if action == "open" {
            if records == nil, let child { open(child) }
            return
        }
        guard !isLocked(parent), parent.collectionsSupported else { return }
        let schema = ManuscriptProperties(parent, in: notes)
        let field = message["field"] as? String
        let column = message["column"] as? String
        let viewID = message["view"] as? String ?? settings.active
        var draft = parent
        do {
            guard let view = settings.views.first(where: { $0.id == viewID }) else { throw LibraryError.conflict }
            if let records {
                func present(_ target: RecordSession.Target) {
                    recordSession = RecordSession(note: parent, key: key, records: records, target: target)
                }
                switch action {
                case "titleKey": present(.titleKey); return
                case "property":
                    guard let field else { return }
                    let definition = records.fields.first { $0.id == field }
                    guard field.isEmpty || definition != nil else { return }
                    present(.column(definition))
                    return
                case "create":
                    let defaults = try records.schema.initialValues(for: view, group: field, column: column)
                    present(.row(try records.draft(id: nil, defaults: defaults)))
                    return
                case "move":
                    guard view.layout == "board", let id = message["row"] as? String, let column,
                          let from = message["from"] as? String, let group = records.fields.first(where: { $0.id == field })
                    else { throw LibraryError.conflict }
                    var item = try records.draft(id: id)
                    guard let i = item.cells.firstIndex(where: { $0.name == group.name }) else { throw LibraryError.conflict }
                    try item.cells[i].moveValue(from: from, to: column)
                    try draft.setRecords(records.applying(item), for: key)
                    _ = try save(draft, original: parent)
                    return
                case "delete":
                    collectionSession = CollectionSession(note: parent, key: key, schema: schema, settings: settings,
                                                          view: view, confirmRemoval: true)
                    return
                default: break
                }
            }
            switch action {
            case "delete":
                guard key != "children" else { return }
                try draft.removeCollection(key)
            case "activate":
                guard settings.active != view.id else { return }
                settings.active = view.id
                try draft.configure(settings, for: key)
            case "expand":
                draft.indexView = parent.expandedCollection == nil ? key : nil
                if draft.indexView == "children", parent.collection == nil,
                   let preferred = legacyFooterViews[lockKey(parent)], settings.views.contains(where: { $0.id == preferred }) {
                    settings.active = preferred
                    draft.collection = settings
                }
            case "insert":
                let count = parent.parts.isEmpty && parent.remoteID == nil ? 1 : parent.parts.count
                try draft.insertCollection(at: message["index"] as? Int ?? count, ordinary: message["ordinary"] as? Bool == true)
            case "settings", "add":
                let suggested = ["table", "list", "board"].first { layout in !settings.views.contains { $0.layout == layout } }
                collectionSession = CollectionSession(note: parent, key: key, schema: schema, settings: settings,
                    view: action == "add" ? .init(layout: suggested ?? "table") : view)
                return
            case "property":
                guard let field, message["child"] == nil || child != nil else { throw LibraryError.conflict }
                editProperty(field, on: child ?? parent, definition: child == nil)
                return
            case "status":
                guard (records?.groupableFields ?? schema.fields).isEmpty else { throw LibraryError.conflict }
                let status = ManuscriptProperty(key: AppLanguage.text("状态"), type: .select,
                    options: [AppLanguage.text("草稿"), AppLanguage.text("进行中"), AppLanguage.text("已完成")])
                if let records { try draft.setRecords(records.changingColumn(status), for: key) }
                else { draft = try schema.writing([status], to: parent) }
            case "create":
                create(under: parent, properties: try schema.initialValues(for: view, group: field, column: column))
                return
            case "move":
                guard let child, !isLocked(child), let column, let from = message["from"] as? String,
                      let group = schema.fields.first(where: { $0.id == field }) else { throw LibraryError.conflict }
                let moved = try ManuscriptProperties(child, in: notes).moving(child, by: group, from: from, to: column)
                _ = try save(moved, original: child)
                return
            default: return
            }
            _ = try save(draft, original: parent)
        } catch { library.problem = error.localizedDescription }
    }

    @ViewBuilder private func collectionActions(_ note: Manuscript) -> some View {
        if note.collectionsSupported && !isLocked(note) {
            Button(note.expandedCollection == nil ? "设为索引页" : "显示正文", systemImage: "rectangle.split.3x1") {
                let key = note.expandedCollection ?? note.parts.first { !$0.editable && $0.collection != nil }?.id ?? "children"
                collectionAction(["action": "expand", "block": key], on: note)
            }.accessibilityIdentifier("toggleIndex")
            if note.expandedCollection == nil {
                insertCollectionMenu(note, ordinary: true)
                insertCollectionMenu(note, ordinary: false)
            }
        }
    }

    private func insertCollectionMenu(_ note: Manuscript, ordinary: Bool) -> some View {
        func insert(_ index: Int? = nil) {
            var command: CloudJSON = ["action": "insert", "block": "children", "ordinary": ordinary]
            command["index"] = index
            collectionAction(command, on: note)
        }
        return Menu(ordinary ? "插入普通集合" : "插入文稿集合", systemImage: ordinary ? "tablecells" : "doc.on.doc") {
            Button("正文开头") { insert(0) }
            if note.parts.count > 1 {
                ForEach(1..<note.parts.count, id: \.self) { index in
                    Button("第 \(index) 块后") { insert(index) }
                }
            }
            Button("正文末尾") { insert() }
        }
    }

    @ViewBuilder private func documentActions(_ note: Manuscript) -> some View {
        Button(isLocked(note) ? "解除编辑锁定" : "锁定编辑", systemImage: isLocked(note) ? "lock.open" : "lock") {
            toggleEditLock(note)
        }
        Button("文内查找", systemImage: "magnifyingglass") { finding = note }
        Button("添加属性", systemImage: "text.badge.plus") { editProperty("", on: note) }
            .disabled(isLocked(note))
            .accessibilityIdentifier("addProperty")
        collectionActions(note)
        Button("移动文稿", systemImage: "folder") { moving = note }
        Button("删除文稿", systemImage: "trash", role: .destructive) { confirmDeletion(note) }
    }

    private func detail(wide: Bool, nativeToolbar: Bool, textRail: EdgeInsets) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            if !nativeToolbar {
                HStack(spacing: 2) {
                    if wide && !pinned {
                        directoryButton(expanded: false) { pinned = true }
                    } else if !wide && editing == nil {
                        directoryButton(expanded: false) { drawer = true }
                    }
                    Spacer()
                    if editing != nil {
                        finishButton
                    } else {
                        if needsSyncAttention {
                            iconButton(cloud.message ?? AppLanguage.text("待同步"), cloud.message == nil ? "icloud.and.arrow.up" : "exclamationmark.icloud") { accountPanel = true }
                        }
                        if let note = current {
                            iconButton(AppLanguage.text("编辑文稿"), "pencil") { editing = EditSession(draft: note, original: note, caret: .end) }
                                .disabled(isLocked(note))
                            Menu {
                                documentActions(note)
                            } label: {
                                Image(systemName: "ellipsis").frame(width: 44, height: 44).contentShape(Rectangle())
                            }.accessibilityLabel("更多操作")
                        }
                    }
                }.padding(.horizontal, wide ? 24 : 8).frame(height: 50)
                    .padding(.top, wide ? 24 : 0)
                    .opacity(reading ? 0 : 1)
                    .allowsHitTesting(!reading)
                    .accessibilityHidden(reading)
            }
            if let note = editing?.original ?? current {
                ManuscriptEditor(draft: Binding(get: { editing?.draft ?? note },
                                                set: { editing?.draft = $0 }), textRail: textRail,
                                 nativeToolbar: nativeToolbar,
                                 editing: editing != nil, keyboardSession: editing?.keyboardSession, readOnly: isLocked(note), caret: editing?.caret,
                                 children: outline.children[note.id] ?? [],
                                 beginEditing: { caret in
                                     guard editing == nil, !isLocked(note) else { return }
                                     editing = EditSession(draft: note, original: note, caret: caret)
                                 }, finishEditing: { _ = finishEditing() }, toggleTask: { key, offset in
                                     guard !isLocked(note) else { return }
                                     if let editing {
                                         _ = editing.draft.toggleTask(in: key, at: offset)
                                         return
                                     }
                                     var updated = note
                                     if updated.toggleTask(in: key, at: offset) {
                                         do { _ = try save(updated, original: note) }
                                         catch { library.problem = error.localizedDescription }
                                     }
                                 }, editingChanged: { field, began in
                    if began && editing == nil { editing = EditSession(draft: note, original: note) }
                    editing?.keyboardSession.observe(field)
                    editing?.input = field
                    editing?.canUndo = field.undoManager?.canUndo == true
                }, richUndo: { enabled, input, undo in
                    editing?.keyboardSession.observe(input)
                    editing?.richInput = input
                    editing?.richUndo = undo
                    editing?.canUndo = enabled
                }, richLayout: ManuscriptPreview.needed(for: note), loadCanvasImage: { id, digest in
                       let draft = editing?.draft ?? note
                       if let file = draft.assets[id], file.digest == digest {
                           let data = try draft.pendingFiles[id] ?? library.attachmentData(file, in: draft.id)
                           return CanvasImage(data: data, mime: ManuscriptImage.mime(for: file.metadata) ?? file.mime)
                       }
                       return try await cloud.canvasImage(id: id, digest: digest)
                   }, attachmentScope: note.remoteID == nil ? "local" : cloud.attachmentScope, loadAttachment: { file in
                       if let pending = editing?.draft.pendingFiles[file.id] { return pending }
                       if note.remoteID == nil { return try library.attachmentData(file, in: note.id) }
                       return try await cloud.attachmentData(file)
                   },
                   editImage: { key, action in
                       guard !isLocked(note) else { return }
                       if let editing {
                           _ = editing.draft.editImage(key, action: action)
                       } else if var updated = current, updated.id == note.id,
                                 updated.editImage(key, action: action) {
                           if case .insertParagraph = action {
                               editing = EditSession(draft: updated, original: note)
                           } else {
                               do { _ = try save(updated, original: note) }
                               catch { library.problem = error.localizedDescription }
                           }
                       }
                   },
                   moveImage: { key, index, beside, listItem in
                       guard !isLocked(note) else { return }
                       if let editing {
                           _ = editing.draft.moveImage(key, to: index, beside: beside, listItem: listItem)
                       } else if var updated = current, updated.id == note.id,
                                 updated.moveImage(key, to: index, beside: beside, listItem: listItem) {
                           do { _ = try save(updated, original: note) }
                           catch { library.problem = error.localizedDescription }
                       }
                   },
                   properties: ManuscriptProperties(note, in: notes).fields,
                   editProperty: { editProperty($0, on: note, definition: $1) },
                   lockedChildren: Set((outline.children[note.id] ?? []).filter(isLocked).map(\.id)),
                   collectionLibrary: note.hasVisibleCollection ? notes : [],
                   collectionAction: { collectionAction($0, on: note) },
                   codeSettings: { key, source in
                       guard !isLocked(note) else { return }
                       if let editing {
                           editing.draft.replaceReaderText(source, key: key)
                       } else if let current, current.id == note.id {
                           var updated = current
                           guard updated.replaceReaderText(source, key: key) else { return }
                           do { _ = try save(updated, original: current) }
                           catch { library.problem = error.localizedDescription }
                       }
                   }, openReference: { target in
                       guard current?.id == note.id,
                             let linked = cloud.notes.first(where: { $0.remoteID == target }) else { return }
                       open(linked)
                   })
                .environment(\.searchTarget, searchTarget?.match.id == note.id ? searchTarget : nil)
                .id(note.id)
            } else if syncConnected && !cloud.replica.initialized {
                VStack(spacing: 12) {
                    if cloud.busy { ProgressView("正在读取文稿") }
                    else { Button(cloud.message ?? AppLanguage.text("读取文稿")) { accountPanel = true } }
                }.padding(textRail).frame(maxWidth: .infinity, maxHeight: .infinity)
            } else {
                Button { create() } label: {
                    Image(systemName: "doc.text")
                        .font(.largeTitle)
                        .foregroundStyle(.secondary)
                        .padding(textRail)
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel("新建文稿")
                .accessibilityIdentifier("emptyManuscript")
            }
        }.frame(maxHeight: .infinity, alignment: .top)
        .background((scheme == .dark ? Color(white: 0.10) : Color(uiColor: .systemBackground)).ignoresSafeArea())
    }
}

// A system overlay can temporarily take the keyboard. Only a downward
// pan in a manuscript scroll view can complete interactive dismissal.
final class ManuscriptKeyboardSession: NSObject {
    private weak var input: UIView?
    private let pans = NSHashTable<UIPanGestureRecognizer>.weakObjects()
    private var lastDownwardPan: TimeInterval = -.infinity
    var importingAttachment = false
    var dismissalStarted = false

    private weak var responder: UIView?
    private var keyboardShown = false
    private var lastHide: TimeInterval = -.infinity
    private var captureDeadline: TimeInterval?
    private weak var capturedResponder: UIView?
    var formatPanelOpen = false {
        didSet { if formatPanelOpen { capturedResponder = nil } }
    }

    private func textResponder(in view: UIView) -> UIView? {
        if view.isFirstResponder, view is UITextInput { return view }
        for child in view.subviews {
            if let found = textResponder(in: child) { return found }
        }
        return nil
    }

    func rememberResponder() {
        if let window = input?.window, let current = textResponder(in: window) { responder = current }
    }

    // A screenshot overlay can post several contradictory keyboard notifications
    // without changing the key window. Use the editor's actual keyboard inset.
    func keyboardVisibilityChanged(_ visible: Bool) {
        guard keyboardShown != visible else { return }
        keyboardShown = visible
        if visible {
            lastHide = -.infinity
            capturedResponder = nil
            rememberResponder()
        } else {
            lastHide = ProcessInfo.processInfo.systemUptime
            restoreCapturedInput()
        }
    }

    func didCaptureScreen() {
        let now = ProcessInfo.processInfo.systemUptime
        guard !formatPanelOpen, !dismissalStarted, keyboardShown || now - lastHide < 1 else { return }
        if keyboardShown { rememberResponder() }
        captureDeadline = now + 8
        capturedResponder = responder
        if !keyboardShown { restoreCapturedInput() }
    }

    func restoreCapturedInput() {
        guard !keyboardShown, let responder = capturedResponder, let window = responder.window,
              window.isKeyWindow, window.windowScene?.activationState == .foregroundActive else { return }
        capturedResponder = nil
        lastHide = -.infinity
        if let current = textResponder(in: window), current !== responder { return }
        if !responder.isFirstResponder { responder.becomeFirstResponder() }
        if let web = input as? WKWebView, responder.isDescendant(of: web) {
            web.evaluateJavaScript("window.restoreManuscriptInput()")
        }
    }

    func observe(_ view: UIView) {
        guard input !== view else { return }
        for pan in pans.allObjects { pan.removeTarget(self, action: #selector(track(_:))) }
        pans.removeAllObjects()
        input = view
        rememberResponder()
        var ancestor: UIView? = (view as? WKWebView)?.scrollView ?? view
        while let current = ancestor {
            if let scroll = current as? UIScrollView {
                pans.add(scroll.panGestureRecognizer)
                scroll.panGestureRecognizer.addTarget(self, action: #selector(track(_:)))
            }
            ancestor = current.superview
        }
    }

    @objc private func track(_ pan: UIPanGestureRecognizer) {
        guard let window = input?.window else { return }
        let motion = pan.translation(in: window)
        let edge = window.keyboardLayoutGuide.layoutFrame.minY
        if pan.state == .began {
            lastDownwardPan = -.infinity
            capturedResponder = nil
        }
        if motion.y > abs(motion.x), motion.y > 0, pan.location(in: window).y >= edge - 24 {
            lastDownwardPan = ProcessInfo.processInfo.systemUptime
        }
        if pan.state == .cancelled { lastDownwardPan = -.infinity }
    }

    func willHide() {
        rememberResponder()
        // Pair the start of an interruption with capture, even if the user
        // spends much longer in the system screenshot UI before returning.
        if let deadline = captureDeadline {
            if ProcessInfo.processInfo.systemUptime > deadline { capturedResponder = nil }
            captureDeadline = nil
        }
        dismissalStarted = ProcessInfo.processInfo.systemUptime - lastDownwardPan < 0.6
    }

    func consumeDismissal() -> Bool {
        defer { dismissalStarted = false; lastDownwardPan = -.infinity }
        return dismissalStarted || ProcessInfo.processInfo.systemUptime - lastDownwardPan < 0.6
    }
}

// Observe the scene transition outside the adaptive layout. The old text view
// may already be detached by the time UIKit reports that its keyboard hid.
private struct WorkspaceRotationObserver: UIViewControllerRepresentable {
    var onRotation: () -> Void

    func makeUIViewController(context: Context) -> Controller { Controller() }

    func updateUIViewController(_ controller: Controller, context: Context) {
        controller.onRotation = onRotation
    }

    final class Controller: UIViewController {
        var onRotation: (() -> Void)?

        override func viewWillTransition(to size: CGSize, with coordinator: UIViewControllerTransitionCoordinator) {
            super.viewWillTransition(to: size, with: coordinator)
            let transform = coordinator.targetTransform
            if abs(transform.b) > 0.5 || transform.a < -0.5 { onRotation?() }
        }
    }
}

/// Release offscreen controls once the slide finishes. Workspace owns the scroll position.
private struct SlidingSidebar: ViewModifier, Animatable {
    var offset: CGFloat
    let width: CGFloat

    var animatableData: CGFloat {
        get { offset }
        set { offset = newValue }
    }

    func body(content: Content) -> some View {
        if offset > -width { content.offset(x: min(0, offset)) }
    }
}

struct CircularGlass: ViewModifier {
    func body(content: Content) -> some View {
        if #available(iOS 26, *) {
            content.glassEffect(.regular.interactive(), in: Circle())
        } else {
            content.background(.regularMaterial, in: Circle())
        }
    }
}
