import WebKit
import UIKit.UIGestureRecognizerSubclass

/// The outer SwiftUI scroll view owns immediate swipes. A pan after a short
/// hold moves the image. Staying still leaves WebKit's context menu intact.
@MainActor final class ManuscriptImagePan: UIGestureRecognizer, UIGestureRecognizerDelegate {
    weak var commands: ManuscriptPreview.Commands?
    private weak var scroll: UIScrollView?
    private var displayLink: CADisplayLink?
    private var started: TimeInterval = 0
    private var start = CGPoint.zero
    private var onImage = false
    private var lifted = false
    private static let liftDelay: TimeInterval = 0.32
    // Leave room for the first movement samples on a slow drag.
    private static let menuDelay: TimeInterval = 0.70
    private var web: WKWebView? { view as? WKWebView }

    init() {
        super.init(target: nil, action: nil)
        allowedTouchTypes = [NSNumber(value: UITouch.TouchType.direct.rawValue)]
        delegate = self
        isEnabled = false
        addTarget(self, action: #selector(drag))
    }

    override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent) {
        guard started == 0, touches.count == 1, let touch = touches.first, let web else {
            state = state == .possible ? .failed : .cancelled
            return
        }
        let stamp = touch.timestamp
        started = stamp
        start = touch.location(in: web)
        onImage = false
        web.callAsyncJavaScript("return !!document.elementFromPoint(x,y)?.closest('.manuscript-image img')?.naturalWidth",
            arguments: ["x": start.x, "y": start.y], in: nil, in: .page) { [weak self] result in
                guard let self, started == stamp, state == .possible else { return }
                let elapsed = ProcessInfo.processInfo.systemUptime - stamp
                guard elapsed < Self.menuDelay, case .success(let value) = result, value as? Bool == true else {
                    state = .failed
                    return
                }
                onImage = true
                perform(#selector(lift), with: nil, afterDelay: max(0, Self.liftDelay - elapsed), inModes: [.common])
                perform(#selector(allowMenu), with: nil, afterDelay: Self.menuDelay - elapsed, inModes: [.common])
            }
    }

    override func touchesMoved(_ touches: Set<UITouch>, with event: UIEvent) {
        guard state == .possible else {
            state = .changed
            return
        }
        guard let touch = touches.first else { return }
        let point = touch.location(in: view)
        // Claim a deliberate move before the scroll view reaches its pan threshold.
        guard hypot(point.x - start.x, point.y - start.y) >= 5 else { return }
        state = onImage && touch.timestamp - started >= Self.liftDelay ? .began : .failed
    }

    override func touchesEnded(_ touches: Set<UITouch>, with event: UIEvent) {
        state = state == .possible ? .failed : .ended
    }

    override func touchesCancelled(_ touches: Set<UITouch>, with event: UIEvent) {
        state = state == .possible ? .failed : .cancelled
    }

    override func canBePrevented(by other: UIGestureRecognizer) -> Bool {
        if onImage, let web, other.view?.isDescendant(of: web) == true { return false }
        return super.canBePrevented(by: other)
    }

    @objc private func lift() {
        guard state == .possible, let web else { return }
        lifted = true
        UIImpactFeedbackGenerator(style: .light).impactOccurred()
        web.callAsyncJavaScript("window.imageDrag.lift(x,y)", arguments: ["x": start.x, "y": start.y], in: nil, in: .page, completionHandler: nil)
    }

    @objc private func allowMenu() {
        releaseLift()
        if state == .possible { state = .failed }
    }

    private func releaseLift() {
        if lifted { web?.evaluateJavaScript("window.imageDrag.clear()") }
        lifted = false
    }

    func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer, shouldBeRequiredToFailBy other: UIGestureRecognizer) -> Bool {
        // WebKit also observes press duration with a non-cancelling gesture
        // on its content view. Let it and the native drag wait for our pan.
        if !other.cancelsTouchesInView, let web, other.view?.isDescendant(of: web) == true {
            return true
        }
        guard let scroll = other.view as? UIScrollView else { return false }
        return other === scroll.panGestureRecognizer && view?.isDescendant(of: scroll) == true
    }

    @objc private func drag() {
        guard let web else { return }
        switch state {
        case .began:
            NSObject.cancelPreviousPerformRequests(withTarget: self)
            commands?.endFocusTransition()
            scroll = commands?.scrollOwner(of: web)
            let link = CADisplayLink(target: self, selector: #selector(scrollAtEdge))
            link.add(to: .main, forMode: .common)
            displayLink = link
            if !lifted { UIImpactFeedbackGenerator(style: .light).impactOccurred() }
            lifted = false
            web.callAsyncJavaScript("window.imageDrag.start(x,y)", arguments: ["x": start.x, "y": start.y], in: nil, in: .page, completionHandler: nil)
            fallthrough
        case .changed, .ended:
            updatePreview()
        default:
            web.evaluateJavaScript("window.imageDrag.clear()")
        }
    }

    private func updatePreview() {
        guard let web else { return }
        let point = location(in: web)
        web.callAsyncJavaScript("window.imageDrag.update(x,y,drop)",
            arguments: ["x": point.x, "y": point.y, "drop": state == .ended],
            in: nil, in: .page, completionHandler: nil)
    }

    @objc private func scrollAtEdge(_ link: CADisplayLink) {
        guard let scroll, let web, let window = web.window else { return }
        let frame = scroll.convert(scroll.bounds, to: window).intersection(window.bounds.inset(by: window.safeAreaInsets))
        let y = location(in: window).y
        let distance = max(0, y - frame.maxY + 48) - max(0, frame.minY + 48 - y)
        guard distance != 0 else { return }
        let dy = min(48, max(-48, distance)) * 10 * (link.targetTimestamp - link.timestamp)
        let bottom = web.convert(web.bounds, to: scroll).maxY - scroll.bounds.height
        let offset = max(-scroll.adjustedContentInset.top, min(bottom, scroll.contentOffset.y + dy))
        guard abs(offset - scroll.contentOffset.y) > 0.1 else { return }
        scroll.contentOffset.y = offset
        updatePreview()
    }

    override func reset() {
        NSObject.cancelPreviousPerformRequests(withTarget: self)
        started = 0
        onImage = false
        releaseLift()
        displayLink?.invalidate()
        displayLink = nil
        scroll = nil
        super.reset()
    }
}
