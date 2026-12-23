import SwiftUI

struct TranslateAction {
    let perform: () -> Void
}

extension EnvironmentValues {
    @Entry var translateSelection: TranslateAction? = nil
}

struct TranslationSelection: Identifiable {
    let id = UUID()
    let text: String
    init?(_ value: String) {
        guard !value.isEmpty else { return nil }
        text = value
    }
}

struct ChatGPTAccountRow: View {
    let connection: ChatGPTConnection
    let forTranslation: Bool

    init(connection: ChatGPTConnection? = nil, forTranslation: Bool = false) {
        self.connection = connection ?? .shared
        self.forTranslation = forTranslation
    }

    @State private var work: Task<Void, Never>?

    @State private var confirmConnection = false
    @State private var confirmAutomatic = false

    private func enableAutomatic(_ enabled: Bool) {
        work = Task { await connection.perform { try await connection.setAutomaticSelection(enabled) } }
    }
    @State private var newAccount = false
    @State private var welcome = false
    @AppStorage("chatGPTPlanExplained") private var planExplained = false

    private func requestConnection(newAccount: Bool = false) {
        self.newAccount = newAccount
        confirmConnection = true
    }

    private func connect() {
        work = Task {
            await connection.perform {
                try await connection.connect(newAccount: newAccount)
                if !planExplained {
                    welcome = true
                } else if forTranslation {
                    try await connection.discover()
                }
            }
        }
    }

    private var label: some View {
        HStack {
            Label { Text(verbatim: "ChatGPT") } icon: {
                Image("OpenAIMark").resizable().scaledToFit().frame(width: 19, height: 19)
            }
            .layoutPriority(1)
            Spacer()
            if connection.busy {
                ProgressView()
            } else if connection.connected {
                Text(verbatim: connection.email ?? AppLanguage.text("已连接"))
                    .lineLimit(1).truncationMode(.middle).foregroundStyle(.secondary)
                Image(systemName: "chevron.up.chevron.down").font(.caption).foregroundStyle(.secondary)
            } else {
                Text("连接").foregroundStyle(Color.accentColor)
            }
        }
        .frame(maxWidth: .infinity)
        // Include the list's vertical padding without increasing the row height.
        .contentShape(Rectangle().inset(by: -12))
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            if connection.connected {
                Menu {
                    Link("管理用量", destination: URL(string: "https://chatgpt.com/settings/usage")!)
                    if #available(iOS 18.4, *) {
                        Toggle("直接翻译系统选区", isOn: Binding(
                            get: { connection.automaticSelection },
                            set: { if $0 { confirmAutomatic = true } else { enableAutomatic(false) } }
                        ))
                    }
                    Button("重新授权") { requestConnection() }
                    Button("断开连接", role: .destructive) {
                        work = Task { await connection.perform { try await connection.disconnect() } }
                    }
                } label: { label }
                .accessibilityIdentifier("manageChatGPT")
            } else {
                Button { requestConnection() } label: { label }
                    .accessibilityIdentifier("connectChatGPT")
                    .contextMenu {
                        if connection.hasRegistration {
                            Button("连接其他账号") { requestConnection(newAccount: true) }
                        }
                    }
            }
            if let failure = connection.failure {
                Text(failure.message).font(.footnote).foregroundStyle(.secondary)
            } else if connection.unconfirmedRevocation {
                Text("本机已断开，请在 ChatGPT 设置中确认撤销。").font(.footnote).foregroundStyle(.secondary)
            }
        }
        .buttonStyle(.plain)
        .alert("直接翻译系统选区", isPresented: $confirmAutomatic) {
            Button("始终允许") { enableAutomatic(true) }
            Button("取消", role: .cancel) {}
        } message: {
            Text("每次点系统「翻译」时，将所选文字发送给 OpenAI，使用你的 ChatGPT 额度。")
        }
        .alert("连接 ChatGPT", isPresented: $confirmConnection) {
            Button("使用 ChatGPT 继续") { connect() }
            Button("取消", role: .cancel) {}
        } message: {
            Text("翻译需使用你自己的 ChatGPT 方案。Nomi 不收费。连接时不会发送文稿。")
        }
        .alert("已连接 ChatGPT", isPresented: $welcome) {
            Button("知道了") {
                planExplained = true
                if forTranslation {
                    work = Task { await connection.perform { try await connection.prepare() } }
                }
            }
        } message: {
            Text("翻译将使用你的 ChatGPT 额度。你可以在 ChatGPT 设置中管理用量。")
        }
        .disabled(connection.busy)
        .task {
            if !forTranslation { await connection.perform { try connection.restore() } }
        }
        .onReceive(NotificationCenter.default.publisher(for: UIApplication.didBecomeActiveNotification)) { _ in
            if !connection.busy { try? connection.restore() }
        }
        .onDisappear { work?.cancel() }
    }
}

struct TranslationPanel: View {
    @Environment(\.dismiss) private var dismiss
    @State private var connection: ChatGPTConnection
    @State private var source: String
    @State private var english = false
    @State private var output = ""
    @State private var copied = false
    @State private var work: Task<Void, Never>?
    @FocusState private var typing: Bool

    init(text: String, connection: ChatGPTConnection? = nil) {
        _source = State(initialValue: text)
        _connection = State(initialValue: connection ?? .shared)
    }

    private func run(_ action: @escaping @MainActor () async throws -> Void) {
        typing = false
        copied = false
        work = Task { await connection.perform(action) }
    }

    var body: some View {
        NavigationStack {
            ScrollViewReader { scroll in
                Form {
                    if connection.model == nil {
                        Section {
                            ChatGPTAccountRow(connection: connection, forTranslation: true)
                            if connection.connected && !connection.busy {
                                Button("重试连接") { run { try await connection.prepare() } }
                            }
                        }
                    } else if let failure = connection.failure {
                        Section {
                            Text(failure.message).id("translationError")
                            if failure == .limit { usage }
                        }
                    }
                    translation
                }
                .scrollDismissesKeyboard(.interactively)
                .disabled(connection.busy)
                .overlay {
                    if connection.connected && connection.busy {
                        ProgressView().padding(20).background(.regularMaterial, in: Circle())
                    }
                }
                .onChange(of: output) { _, result in
                    if !result.isEmpty { scroll.scrollTo("translationResult", anchor: .top) }
                }
                .onChange(of: connection.failure) { _, error in
                    if error != nil { scroll.scrollTo("translationError", anchor: .top) }
                }
            }
            .navigationTitle("翻译")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("关闭") { dismiss() } }
            }
        }
        .task { await connection.perform { try await connection.prepare() } }
        .onDisappear { work?.cancel() }
    }

    private var usage: some View {
        Link("管理用量", destination: URL(string: "https://chatgpt.com/settings/usage")!)
    }

    @ViewBuilder private var translation: some View {
        @Bindable var connection = connection
        if connection.model != nil {
            Section {
                Picker("模型", selection: $connection.modelID) {
                    ForEach(connection.models) { model in
                        Text(verbatim: model.display_name).tag(model.id)
                    }
                }
                if let levels = connection.model?.efforts, !levels.isEmpty {
                    Picker("推理强度", selection: $connection.effort) {
                        Text("模型默认").tag("")
                        ForEach(levels, id: \.self) { Text(verbatim: $0).tag($0) }
                    }
                }
                usage
            } header: { Text("使用你的 ChatGPT 方案") }
        }
        Section {
            Picker("翻译为", selection: $english) {
                Text("简体中文").tag(false)
                Text("英语").tag(true)
            }
            TextField("输入或粘贴原文", text: $source, axis: .vertical)
                .lineLimit(2...8).focused($typing).accessibilityIdentifier("translationSource")
            if source.utf16.count > ChatGPTAPI.maxInput {
                Text("原文过长，请缩短到 12,000 个字符以内。").foregroundStyle(.red)
            }
            if connection.model != nil {
                Button("发送到 OpenAI 并翻译") {
                    output = ""
                    run {
                        let result = try await connection.translate(source, english: english)
                        try Task.checkCancellation()
                        output = result
                        typing = false
                    }
                }
                .disabled(source.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || source.utf16.count > ChatGPTAPI.maxInput)
                .accessibilityIdentifier("sendTranslation")
            }
        } footer: {
            if connection.model != nil { Text("仅发送上方原文和翻译指令。译文不会自动写入文稿。") }
        }
        .onChange(of: source) { output = "" }
        .onChange(of: english) { output = "" }
        if !output.isEmpty {
            Section("译文") {
                Text(verbatim: output).textSelection(.enabled).id("translationResult")
                Button {
                    UIPasteboard.general.string = output
                    copied = true
                } label: {
                    Label(copied ? "已复制" : "复制译文", systemImage: copied ? "checkmark" : "doc.on.doc")
                }
            }
        }
    }
}
