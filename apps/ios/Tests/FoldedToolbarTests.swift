import SwiftUI
import UIKit
import XCTest
@testable import NomiMobile

final class FoldedToolbarTests: XCTestCase {
    func testSplitWindowsReserveTheSameSpaceWithOrWithoutStatusIndicators() {
        for edge in [HorizontalEdge.leading, .trailing] {
            for safeWidth: CGFloat in [0, 84, 100] {
                var safe = EdgeInsets()
                if edge == .leading { safe.leading = safeWidth } else { safe.trailing = safeWidth }
                let rail = WorkspaceRail(edge: edge, safeArea: safe)
                let width = max(84, safeWidth)
                let insets = rail.insets(behindSidebar: 0)
                XCTAssertEqual(insets.leading, edge == .leading ? width : 0)
                XCTAssertEqual(insets.trailing, edge == .trailing ? width : 0)
                XCTAssertEqual(rail.drawerWidth(available: 469 - safeWidth), 469 - max(96, safeWidth))
            }
        }
    }

    func testOnlyVisiblePinnedSidebarConsumesLeadingRail() {
        let left = WorkspaceRail(edge: .leading, safeArea: EdgeInsets())
        XCTAssertEqual(left.insets(behindSidebar: 32).leading, 52)
        XCTAssertEqual(left.insets(behindSidebar: 277), EdgeInsets())
        let right = WorkspaceRail(edge: .trailing, safeArea: EdgeInsets())
        XCTAssertEqual(right.insets(behindSidebar: 277).trailing, 84)
        let top = WorkspaceRail(edge: nil, safeArea: EdgeInsets())
        XCTAssertEqual(top.insets(behindSidebar: 0), EdgeInsets())
    }

    @MainActor private func foregroundScene() async throws -> UIWindowScene {
        func activeScene() -> UIWindowScene? {
            UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first {
                $0.activationState == .foregroundActive && $0.keyWindow != nil
            }
        }
        let foreground = NSPredicate { _, _ in activeScene() != nil }
        await fulfillment(of: [XCTNSPredicateExpectation(predicate: foreground, object: nil)], timeout: 20)
        return try XCTUnwrap(activeScene())
    }

    @MainActor func testToolbarFollowsSceneRotation() async throws {
        let scene = try await foregroundScene()
        if scene.keyWindow?.bounds.size == CGSize(width: 678, height: 466) {
            scene.requestGeometryUpdate(.iOS(interfaceOrientations: .portrait))
            let portrait = NSPredicate { _, _ in scene.keyWindow?.bounds.size == CGSize(width: 466, height: 678) }
            await fulfillment(of: [XCTNSPredicateExpectation(predicate: portrait, object: nil)], timeout: 10)
        }
        guard #available(iOS 27.1, *),
              let window = scene.keyWindow, window.bounds.size == CGSize(width: 466, height: 678) else {
            throw XCTSkip("需要折叠的 Duo 外屏")
        }
        defer { scene.requestGeometryUpdate(.iOS(interfaceOrientations: .portrait)) }

        // Request a scene rotation directly: simulated device rotation can target the inactive inner display.
        for (orientation, mask) in [(UIInterfaceOrientation.landscapeLeft, UIInterfaceOrientationMask.landscapeLeft),
                                    (.landscapeRight, .landscapeRight), (.portrait, .portrait)] {
            scene.requestGeometryUpdate(.iOS(interfaceOrientations: mask))
            let positioned = NSPredicate { _, _ in
                guard scene.effectiveGeometry.interfaceOrientation == orientation,
                      window.rootViewController?.transitionCoordinator == nil else { return false }
                let left = orientation == .landscapeRight
                let railX = left ? CGFloat(48) : window.bounds.width - 48
                return self.hasToolbarControl(in: window, centeredAt: railX, window: window)
            }
            let settled = XCTNSPredicateExpectation(predicate: positioned, object: nil)
            settled.expectationDescription = "操作栏在方向 \(orientation.rawValue) 完成布局"
            await fulfillment(of: [settled], timeout: 10)
        }
    }

    @MainActor func testImagePreviewNavigationAction() async throws {
        let scene = try await foregroundScene()
        let window = try XCTUnwrap(scene.keyWindow)
        let size = window.bounds.size
        guard #available(iOS 27.1, *), [678, 951].contains(max(size.width, size.height)) else {
            throw XCTSkip("需要全屏 Duo 模拟器")
        }
        let root = try XCTUnwrap(window.rootViewController)
        let image = try XCTUnwrap(ManuscriptImage(id: "sample", asset: [
            "mime": "image/svg+xml", "sha256": String(repeating: "a", count: 64)
        ], caption: nil))
        let viewer = ManuscriptImageViewer(item: .init(id: "preview", image: image, size: CGSize(width: 600, height: 400)), load: { _, _ in
            let svg = #"<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400"><rect width="100%" height="100%" fill="teal"/></svg>"#
            return CanvasImage(data: Data(svg.utf8), mime: "image/svg+xml")
        })
        let host = UIHostingController(rootView: viewer)
        host.modalPresentationStyle = .fullScreen
        func controls(in view: UIView) -> [CGRect] {
            guard !view.isHidden, view.alpha > 0 else { return [] }
            let rect = view.convert(view.bounds, to: window)
            if view is UIControl, (32...50).contains(rect.width), (32...50).contains(rect.height),
               window.bounds.contains(rect) {
                return [rect]
            }
            return view.subviews.flatMap { controls(in: $0) }
        }
        let readyForPreview = NSPredicate { _, _ in !controls(in: root.view).isEmpty }
        await fulfillment(of: [XCTNSPredicateExpectation(predicate: readyForPreview, object: nil)], timeout: 10)
        // Compare the first toolbar button in the same scene, including camera and status insets.
        let directory = try XCTUnwrap(controls(in: root.view).min {
            $0.minY == $1.minY ? $0.minX < $1.minX : $0.minY < $1.minY
        })
        root.present(host, animated: false)
        defer { host.dismiss(animated: false) }
        let visible = NSPredicate { _, _ in !controls(in: host.view).isEmpty }
        await fulfillment(of: [XCTNSPredicateExpectation(predicate: visible, object: nil)], timeout: 10)
        let close = try XCTUnwrap(controls(in: host.view).first)
        let pose = "Duo \(size) / \(scene.effectiveGeometry.interfaceOrientation.rawValue)"
        XCTAssertEqual(close.midX, directory.midX, accuracy: 1, pose)
        XCTAssertEqual(close.midY, directory.midY, accuracy: 1, pose)
        XCTAssertEqual(close.size, directory.size, pose)
    }

    @MainActor private func hasToolbarControl(in view: UIView, centeredAt x: CGFloat, window: UIWindow) -> Bool {
        guard !view.isHidden, view.alpha > 0 else { return false }
        if view is UIControl, abs(view.convert(view.bounds, to: window).midX - x) < 2 {
            return true
        }
        return view.subviews.contains { hasToolbarControl(in: $0, centeredAt: x, window: window) }
    }
}
