import SwiftUI

struct ChatGPTAccountRow: View {
    let connection: ChatGPTConnection

    init(connection: ChatGPTConnection? = nil) {
        self.connection = connection ?? .shared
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
            }
        } message: {
            Text("在系统「设置 → App → 默认 App → 翻译」中选择 Nomi。翻译将使用你的 ChatGPT 额度。你可以在 ChatGPT 设置中管理用量。")
        }
        .disabled(connection.busy)
        .task {
            await connection.perform { try connection.restore() }
        }
        .onReceive(NotificationCenter.default.publisher(for: UIApplication.didBecomeActiveNotification)) { _ in
            if !connection.busy { try? connection.restore() }
        }
        .onDisappear { work?.cancel() }
    }
}
