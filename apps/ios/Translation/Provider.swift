import ExtensionKit
import SwiftUI
import TranslationUIProvider

@main
final class NomiProvider: TranslationUIProviderExtension {
    required init() {}

    var body: some TranslationUIProviderExtensionScene {
        TranslationUIProviderSelectedTextScene { context in
            TranslationContent(context: context)
                .environment(\.locale, AppLanguage.current.locale)
        }
    }
}

// The host can deliver its selection after it has created the extension scene.
// Observe inputText inside the view and discard all prior state on selection change.
private struct TranslationContent: View {
    let context: any TranslationUIProviderContext

    var body: some View {
        if let input = context.inputText, !input.characters.isEmpty {
            let text = String(input.characters)
            SelectionTranslation(context: context, source: text).id(text)
        } else {
            ProgressView()
        }
    }
}

private struct SelectionTranslation: View {
    let context: any TranslationUIProviderContext
    let source: String
    @State private var connection = ChatGPTConnection.shared
    @State private var english = false
    @State private var output = ""
    @State private var copied = false
    @State private var expanded = false
    @State private var started = false
    @State private var allowedOnce = false
    @State private var work: Task<Void, Never>?

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                Text(verbatim: source)
                    .foregroundStyle(.secondary)
                    .lineLimit(expanded ? nil : 3)
                    .fixedSize(horizontal: false, vertical: true)
                    .onTapGesture {
                        expanded.toggle()
                        if expanded { context.expandSheet() }
                    }
                Divider()
                HStack(spacing: 8) {
                    Menu {
                        Button("简体中文") { choose(false) }
                        Button("英语") { choose(true) }
                    } label: {
                        HStack(spacing: 5) {
                            Text(english ? "英语" : "简体中文").lineLimit(1).minimumScaleFactor(0.8)
                            Image(systemName: "chevron.down").font(.caption2.bold())
                        }
                        .font(.subheadline.weight(.medium))
                        .frame(minHeight: 40)
                    }
                    .accessibilityLabel("翻译为")
                    .accessibilityValue(english ? "英语" : "简体中文")
                    .disabled(connection.busy)
                    Spacer(minLength: 0)
                    if !output.isEmpty {
                        Button {
                            UIPasteboard.general.string = output
                            copied = true
                        } label: {
                            Image(systemName: copied ? "checkmark" : "doc.on.doc")
                                .frame(width: 44, height: 44)
                        }
                        .accessibilityLabel(copied ? "已复制" : "复制译文")
                    }
                }
                .tint(.primary)
                if source.utf16.count > ChatGPTAPI.maxInput {
                    Text("原文过长，请缩短到 12,000 个字符以内。")
                } else if !started || connection.busy {
                    HStack { ProgressView(); Text("翻译中…").foregroundStyle(.secondary) }
                } else if !output.isEmpty {
                    Text(verbatim: output).font(.title3).textSelection(.enabled)
                        .fixedSize(horizontal: false, vertical: true)
                } else if let error = connection.failure {
                    Text(error.message).foregroundStyle(.secondary)
                    Button("重试") { run(allowedOnce ? .once : .automatic) }
                } else if !connection.connected {
                    Text("请先在 Nomi 的个人设置中连接 ChatGPT。")
                } else {
                    Text("仅在你点「翻译」时，才会将选区发送给 OpenAI，使用你的 ChatGPT 额度。")
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                        .fixedSize(horizontal: false, vertical: true)
                    ViewThatFits(in: .horizontal) {
                        HStack(spacing: 10) { permissions(inRow: true) }
                        VStack(spacing: 10) { permissions(inRow: false) }
                    }
                    .buttonStyle(.plain)
                    .padding(.top, 4)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding()
        }
        .onAppear {
            guard !started else { return }
            started = true
            english = source.unicodeScalars.contains { (0x4E00...0x9FFF).contains($0.value) }
            run(.automatic)
        }
        .onDisappear { work?.cancel() }
    }

    @ViewBuilder private func permissions(inRow: Bool) -> some View {
        Button { run(.always) } label: {
            permissionLabel("始终允许", inRow: inRow)
                .foregroundStyle(Color(uiColor: .systemBackground))
                .background(Color.primary, in: Capsule())
        }
        Button { run(.once) } label: {
            permissionLabel("仅限本次", inRow: inRow)
                .foregroundStyle(.primary)
                .background(.primary.opacity(0.08), in: Capsule())
        }
    }

    private func permissionLabel(_ title: LocalizedStringKey, inRow: Bool) -> some View {
        Text(title)
            .font(.subheadline.weight(.semibold))
            .fixedSize(horizontal: inRow, vertical: true)
            .padding(.horizontal, 16)
            .padding(.vertical, 10)
            .frame(maxWidth: .infinity, minHeight: 46)
            .contentShape(Capsule())
    }

    private func choose(_ value: Bool) {
        guard english != value else { return }
        english = value
        if !output.isEmpty { run(allowedOnce ? .once : .automatic) }
    }

    private func run(_ permission: ChatGPTConnection.SelectionPermission) {
        allowedOnce = permission == .once
        work = Task {
            copied = false
            output = ""
            await connection.perform {
                let result = try await connection.translateSelection(source, english: english, permission: permission)
                try Task.checkCancellation()
                if let result {
                    output = result
                    if result.count > 120 { context.expandSheet() }
                }
            }
        }
    }
}
