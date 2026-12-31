import SwiftUI

/// All editor contexts use the same trailing control, including a hardware keyboard.
struct ManuscriptDock<Content: View>: View {
    let keyboard: Bool
    let close: () -> Void
    @ViewBuilder let content: () -> Content
    @State private var toolsWidth: CGFloat = 284

    var body: some View {
        HStack(spacing: 0) {
            ScrollView(.horizontal) {
                HStack(spacing: 2) { content() }
                    .fixedSize()
                    .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { toolsWidth = $0 }
            }
            .frame(maxWidth: toolsWidth)
            .scrollIndicators(.hidden)
            .scrollBounceBehavior(.basedOnSize, axes: .horizontal)
            Divider().frame(height: 28)
            Button(action: close) {
                Image(systemName: keyboard ? "keyboard.chevron.compact.down" : "checkmark")
                    .font(.system(size: 19, weight: .medium))
                    .frame(width: 52, height: 44).contentShape(Rectangle())
            }
            .accessibilityLabel(keyboard ? Text("收起键盘") : Text("完成"))
            .accessibilityIdentifier(keyboard ? "dismissManuscriptKeyboard" : "finishBlockSelection")
        }
        .frame(height: 44)
        .buttonStyle(.plain)
        .clipShape(Capsule())
        .modifier(CapsuleGlass())
        .accessibilityElement(children: .contain)
    }
}

struct BlockToolTarget: Decodable, Equatable {
    let id: Int
    let kind: String
    var align: String?
    var crop: Bool?
    var cropped: Bool?
    var caption: Bool?
    var wrap: Bool?
    var numbers: Bool?
    var folded: Bool?
    var available: Bool?
    var fileMode: String?
    var canPreview: Bool?
    var raw: Bool?
    var languages: [Language]?
    var language: String?
    struct Language: Decodable, Equatable { let value: String; let title: String }
}

struct BlockToolBar: View {
    let target: BlockToolTarget
    let keyboard: Bool
    let close: () -> Void
    let send: (String) -> Void

    private func icon(_ name: String, _ title: LocalizedStringKey, selected: Bool = false) -> some View {
        Image(systemName: name)
            .font(.system(size: 18))
            .foregroundStyle(selected ? Color(uiColor: .systemBackground) : .primary)
            .background { if selected { Circle().fill(.primary).frame(width: 38, height: 38) } }
            .frame(width: 44, height: 44).contentShape(Rectangle())
            .accessibilityLabel(Text(title))
    }

    private func tool(_ key: String, _ title: LocalizedStringKey, _ image: String, selected: Bool = false) -> some View {
        Button { send(key) } label: { icon(image, title, selected: selected) }
            .accessibilityIdentifier("block-" + key)
            .accessibilityAddTraits(selected ? .isSelected : [])
    }

    private var alignment: some View {
        Menu {
            Picker("对齐", selection: Binding(get: { target.align ?? "left" }, set: send)) {
                Label("左对齐", systemImage: "text.alignleft").tag("left")
                Label("居中对齐", systemImage: "text.aligncenter").tag("center")
                Label("右对齐", systemImage: "text.alignright").tag("right")
            }
        } label: { icon("text.align" + (target.align ?? "left"), "对齐") }
        .accessibilityIdentifier("block-align")
    }

    private var insert: some View { tool("insert","在下方插入段落","return") }
    private var more: some View {
        Menu {
            if target.cropped == true {
                Button { send("restore") } label: { Label("恢复完整图片", systemImage: "arrow.uturn.backward") }
            }
            if target.kind == "divider" {
                Button("上移") { send("up") }
                Button("下移") { send("down") }
            }
            Button(role: .destructive) { send("delete") } label: {
                switch target.kind {
                case "collection": Label("移除集合", systemImage: "trash")
                case "reference": Label("移除引用", systemImage: "trash")
                case "attachment": Label("移除附件", systemImage: "trash")
                case "divider": Label("删除分割线", systemImage: "trash")
                default: Label("删除图片", systemImage: "trash")
                }
            }
        } label: { icon("ellipsis","更多") }
    }

    @ViewBuilder private var tools: some View {
        switch target.kind {
        case "photo":
            if target.align != nil { alignment }
            if let crop = target.crop { tool("crop", "裁剪图片", "crop", selected: crop) }
            if target.caption == true { tool("caption","图片说明","captions.bubble") }
            insert
            tool("preview","预览","arrow.up.left.and.arrow.down.right")
            more
        case "formula":
            tool("edit","编辑公式","pencil")
            if target.align != nil { alignment }
            tool("copy","复制 LaTeX","doc.on.doc")
        case "code":
            tool("fold", target.folded == true ? "展开代码" : "折叠代码", target.folded == true ? "chevron.right" : "chevron.down")
            tool("name","代码块名称","textformat")
            Menu {
                Picker("代码语言", selection: Binding(get: { target.language ?? "" }, set: { send("language:" + $0) })) {
                    ForEach(target.languages ?? [], id: \.value) { item in
                        Text(verbatim: item.title).tag(item.value)
                    }
                }
            } label: { icon("chevron.left.forwardslash.chevron.right","代码语言") }
            tool("wrap","自动换行","arrow.turn.down.left",selected:target.wrap == true)
            tool("numbers","显示行号","list.number",selected:target.numbers == true)
            tool("copy","复制代码","doc.on.doc")
        case "collection":
            tool("add","新建视图","plus.square.on.square")
            tool("settings","视图设置","slider.horizontal.3")
            tool("expand","索引页","arrow.up.left.and.arrow.down.right")
            tool("create","新建","plus")
            if target.available == true { more }
        case "reference":
            if target.available == true { tool("open","打开","arrow.up.right") }
            more
        case "attachment":
            tool("open","打开原件","eye")
            tool("share", "共享文件", "square.and.arrow.up")
            if let mode = target.fileMode {
                if target.canPreview == true {
                    tool("preview", "预览", "rectangle.inset.filled", selected: mode == "preview")
                }
                tool("card", "卡片", "rectangle.grid.1x2", selected: mode == "card")
                tool("inline", "行内", "text.alignleft", selected: mode == "inline")
                if let raw = target.raw { tool("raw", "原文", "chevron.left.forwardslash.chevron.right", selected: raw) }
            }
            insert
            more
        case "divider":
            insert
            more
        default: EmptyView()
        }
    }

    var body: some View {
        ManuscriptDock(keyboard: keyboard, close: close) { tools }
            .accessibilityIdentifier("block-tools-" + target.kind)
    }
}
