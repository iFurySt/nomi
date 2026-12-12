import ImageIO
import SwiftUI

extension EnvironmentValues {
    @Entry var manuscriptIconLoader: CanvasImageLoader? = nil
}

struct ManuscriptRowLabel: View {
    let note: Manuscript
    var hasChildren = false

    var body: some View {
        Label { Text(note.title) } icon: {
            ManuscriptIconView(icon: note.icon, hasChildren: hasChildren)
        }
    }
}

struct ManuscriptIconView: View {
    let icon: ManuscriptIcon?
    var hasChildren = false
    @ScaledMetric(relativeTo: .body) private var side: CGFloat = 18
    @Environment(\.displayScale) private var scale
    @Environment(\.manuscriptIconLoader) private var load
    @State private var loaded: (icon: ManuscriptIcon, image: CGImage)?

    var body: some View {
        Group {
            if case let .emoji(value) = icon {
                // A color emoji's natural advance can exceed its point size.
                // Keep the row slot aligned without truncating the glyph.
                Text(verbatim: value).font(.system(size: side)).fixedSize()
            } else if let loaded, loaded.icon == icon {
                Image(decorative: loaded.image, scale: scale).resizable().scaledToFit()
            } else {
                Image(systemName: hasChildren ? "doc.on.doc" : "doc.text")
            }
        }
        .frame(width: side, height: side)
        .accessibilityHidden(true)
        .task(id: icon) {
            loaded = nil
            guard case let .image(id, digest) = icon, let icon, let load,
                  let file = try? await load(id, digest),
                  let thumbnail = await Self.thumbnail(file.data, pixels: Int(ceil(side * scale))),
                  !Task.isCancelled else { return }
            loaded = (icon, thumbnail)
        }
    }

    nonisolated private static func thumbnail(_ data: Data, pixels: Int) async -> CGImage? {
        guard let source = CGImageSourceCreateWithData(data as CFData, nil) else { return nil }
        return CGImageSourceCreateThumbnailAtIndex(source, 0, [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceThumbnailMaxPixelSize: pixels
        ] as CFDictionary)
    }
}
