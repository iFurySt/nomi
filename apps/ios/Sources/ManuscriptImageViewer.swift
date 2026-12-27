import SwiftUI
import WebKit

private extension ManuscriptImage.Crop {
    var widthFraction: Double { 1 - left - right }
    var heightFraction: Double { 1 - top - bottom }

    // Percentages are relative to the visible frame at every zoom level.
    var pixelStyle: String {
        """
        position:absolute;left:\(-100 * left / widthFraction)%;top:\(-100 * top / heightFraction)%;
        width:\(100 / widthFraction)%;height:\(100 / heightFraction)%;
        """
    }
}

struct ImagePresentation: Identifiable {
    let id: String
    let image: ManuscriptImage
    let size: CGSize

    var visibleSize: CGSize {
        guard let crop = image.crop else { return size }
        return CGSize(width: size.width * crop.widthFraction, height: size.height * crop.heightFraction)
    }

    func rotatedSize(turns: Int) -> CGSize {
        let visible = visibleSize
        return turns.isMultiple(of: 2) ? visible : CGSize(width: visible.height, height: visible.width)
    }
}

struct ImageCaptionDraft: Identifiable {
    let id: String
    let image: ManuscriptImage
}

struct ImageCaptionEditor: View {
    @Environment(\.dismiss) private var dismiss
    @FocusState private var focused: Bool
    @State var text: String
    let save: (String) -> Void

    var body: some View {
        NavigationStack {
            TextEditor(text: $text)
                .focused($focused)
                .padding(.horizontal, 16)
                .accessibilityLabel("图片说明")
                .navigationTitle("图片说明")
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) { Button("取消") { dismiss() } }
                    ToolbarItem(placement: .confirmationAction) {
                        Button("完成") { save(text); dismiss() }.disabled(text.utf16.count > 2000)
                    }
                }
                .onAppear { focused = true }
        }
    }
}

// Use the same verified scheme and WebKit image decoder as the manuscript,
// including for animated images and SVG. Only the fixed image element is HTML.
private struct PreviewPixels: UIViewRepresentable {
    let image: ManuscriptImage
    let load: CanvasImageLoader?

    func makeUIView(context: Context) -> WKWebView {
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .nonPersistent()
        let scheme = CanvasImageScheme()
        scheme.load = load
        configuration.setURLSchemeHandler(scheme, forURLScheme: "nomi-image")
        let web = WKWebView(frame: .zero, configuration: configuration)
        web.isOpaque = false
        web.backgroundColor = .clear
        web.scrollView.backgroundColor = .clear
        web.scrollView.isScrollEnabled = false
        web.scrollView.contentInsetAdjustmentBehavior = .never
        let id = image.id.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? ""
        web.loadHTMLString("""
          <meta name="viewport" content="width=device-width,initial-scale=1">
          <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src nomi-image:; style-src 'unsafe-inline'">
          <style>
          html,body{margin:0;width:100%;height:100%;overflow:clip}
          img{display:block;\(image.crop?.pixelStyle ?? "width:100%;height:100%;object-fit:contain")}
          </style>
          <img src="nomi-image://asset/\(id)/\(image.digest)">
          """, baseURL: nil)
        return web
    }

    func updateUIView(_ web: WKWebView, context: Context) {}
}

struct ImageViewport {
    var scale: CGFloat = 1
    var offset: CGSize = .zero

    func adjusted(to proposed: CGFloat, at point: CGPoint, size: CGSize, viewport: CGSize) -> Self {
        let fit = min(viewport.width / size.width, viewport.height / size.height)
        let next = min(max(8, fit * 4), max(min(fit / 2, 0.1), proposed))
        let ratio = next / scale
        func clamp(_ delta: CGFloat, _ anchor: CGFloat, _ image: CGFloat, _ space: CGFloat) -> CGFloat {
            let limit = max(0, (image * next - space) / 2)
            return min(limit, max(-limit, anchor + (delta - anchor) * ratio))
        }
        return Self(scale: next, offset: CGSize(width: clamp(offset.width, point.x, size.width, viewport.width),
                                              height: clamp(offset.height, point.y, size.height, viewport.height)))
    }
}

struct ManuscriptImageViewer: View {
    let item: ImagePresentation
    let load: CanvasImageLoader?
    @Environment(\.dismiss) private var dismiss
    @State private var turns = 0
    @State private var camera: ImageViewport?
    @State private var details = false
    @GestureState private var pinch: MagnifyGesture.Value?
    @GestureState private var drag: CGSize = .zero

    private func stage(_ viewport: CGSize) -> some View {
        let size = item.rotatedSize(turns: turns)
        let fit = min(viewport.width / size.width, viewport.height / size.height)
        let base = camera ?? ImageViewport(scale: fit)
        let anchor = CGPoint(x: ((pinch?.startAnchor.x ?? 0.5) - 0.5) * viewport.width,
                             y: ((pinch?.startAnchor.y ?? 0.5) - 0.5) * viewport.height)
        func zoom(_ factor: CGFloat) -> ImageViewport {
            base.adjusted(to: base.scale * factor, at: anchor, size: size, viewport: viewport)
        }
        func pan(_ translation: CGSize) -> ImageViewport {
            var moved = base
            moved.offset.width += translation.width
            moved.offset.height += translation.height
            return moved.adjusted(to: moved.scale, at: .zero, size: size, viewport: viewport)
        }
        // Re-render the image at the settled zoom for detail, scaling only during gestures.
        let renderScale = min(base.scale, max(fit, 4096 / max(size.width, size.height)))
        let visible = pinch.map { zoom($0.magnification) } ?? pan(drag)
        let scaled = CGSize(width: size.width * visible.scale, height: size.height * visible.scale)
        return VStack(spacing: 12) {
            ZStack {
                Color.clear
                PreviewPixels(image: item.image, load: load)
                    .frame(width: item.visibleSize.width * renderScale, height: item.visibleSize.height * renderScale)
                    .clipped()
                    .allowsHitTesting(false)
                    .rotationEffect(.degrees(Double(turns * 90)))
                    .scaleEffect(visible.scale / renderScale)
                    .offset(visible.offset)
            }
            .frame(width: viewport.width, height: viewport.height)
            .clipped()
            .contentShape(Rectangle())
            .gesture(MagnifyGesture(minimumScaleDelta: 0.001)
                .updating($pinch) { value, state, _ in state = value }
                .onEnded { camera = zoom($0.magnification) })
            .simultaneousGesture(DragGesture(minimumDistance: 5)
                .updating($drag) { value, state, _ in if pinch == nil { state = value.translation } }
                .onEnded { if pinch == nil && base.scale > fit { camera = pan($0.translation) } })
            .onTapGesture { point in
                if abs(point.x - viewport.width / 2 - visible.offset.width) > scaled.width / 2 ||
                   abs(point.y - viewport.height / 2 - visible.offset.height) > scaled.height / 2 { dismiss() }
            }
            .onChange(of: viewport) { _, _ in camera = nil }
            HStack(spacing: 0) {
                control("缩小", "minus.magnifyingglass") { camera = zoom(0.8) }
                Button { camera = nil } label: {
                    Text(verbatim: "\(max(1, Int((visible.scale * 100).rounded())))%")
                        .monospacedDigit().font(.subheadline).frame(minWidth: 54, minHeight: 44)
                }.accessibilityLabel("适应窗口")
                control("放大", "plus.magnifyingglass") { camera = zoom(1.25) }
                Button { camera = base.adjusted(to: 1, at: .zero, size: size, viewport: viewport) } label: {
                    Text(verbatim: "1:1").font(.caption.bold()).frame(width: 44, height: 44)
                }.accessibilityLabel("实际大小")
                Divider().frame(height: 18)
                control("旋转预览", "rotate.right") { turns = (turns + 1) % 4; camera = nil }
                if let record = item.image.compression {
                    Button { details.toggle() } label: {
                        let saved = Int((1 - Double(record.bytes) / Double(record.originalBytes)) * 100)
                        if saved > 0 {
                            Text(verbatim: "−\(saved)%").font(.caption.bold()).foregroundStyle(.mint)
                                .frame(minWidth: 44, minHeight: 44)
                        } else { Image(systemName: "info.circle").frame(width: 44, height: 44) }
                    }.accessibilityLabel("压缩记录")
                }
            }
            .padding(.horizontal, 5).buttonStyle(.plain).foregroundStyle(.white)
            .background(.black.opacity(0.84), in: RoundedRectangle(cornerRadius: 15))
        }
    }

    private func control(_ label: LocalizedStringKey, _ icon: String, action: @escaping () -> Void) -> some View {
        Button(action: action) { Image(systemName: icon).frame(width: 44, height: 44) }.accessibilityLabel(label)
    }

    var body: some View {
        NavigationStack {
            preview
                .navigationBarTitleDisplayMode(.inline)
                .toolbarBackground(.hidden, for: .navigationBar)
                .toolbar {
                    WorkspaceNavigationItem {
                        WorkspaceCloseButton(label: "关闭") { dismiss() }
                            .accessibilityIdentifier("closeImagePreview")
                    }
                }
        }
        .tint(.primary)
    }

    private var preview: some View {
        VStack(spacing: 4) {
            GeometryReader { geometry in
                if geometry.size.width > 0 && geometry.size.height > 56 {
                    stage(CGSize(width: geometry.size.width, height: geometry.size.height - 56))
                }
            }
            if details, let item = item.image.compression {
                let original = ByteCountFormatter.string(fromByteCount: Int64(item.originalBytes), countStyle: .file)
                let current = ByteCountFormatter.string(fromByteCount: Int64(item.bytes), countStyle: .file)
                Text(verbatim: "\(item.originalFormat) \(original) → \(item.format) \(current)").font(.footnote)
            } else if let caption = item.image.caption {
                Text(verbatim: caption).font(.footnote).lineLimit(2)
            }
        }
        .padding(.horizontal, 12).padding(.vertical, 6)
        .background(Color.clear.contentShape(Rectangle()).onTapGesture { dismiss() })
        .accessibilityIdentifier("imagePreview")
    }
}
