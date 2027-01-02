import UIKit

// Only the layout changes. TextKit, undo and search continue to use the
// original Markdown offsets (including the document title and separators).
@MainActor final class HeadingFolds {
    private struct Chapter {
        let start: Int
        let body: NSRange
    }

    private weak var input: ManuscriptInput?
    private var folded: [Int: NSRange] = [:]
    private var current: Chapter?
    private let button = UIButton(type: .custom)
    private let icon = UIImageView(image: UIImage(named: "CaretDown"))

    init(_ input: ManuscriptInput) {
        self.input = input
        button.accessibilityIdentifier = "headingFold"
        button.isHidden = true
        button.addSubview(icon)
        icon.center = CGPoint(x: 12, y: 22)
        button.addTarget(self, action: #selector(toggle), for: .touchUpInside)
        button.addTarget(self, action: #selector(press), for: [.touchDown, .touchDragEnter])
        button.addTarget(self, action: #selector(releasePress), for: [.touchCancel, .touchUpOutside, .touchDragExit])
        input.addSubview(button)
    }

    func contains(_ point: CGPoint) -> Bool { !button.isHidden && button.frame.contains(point) }

    @objc private func press() { icon.tintColor = .systemBlue }
    @objc private func releasePress() { icon.tintColor = .secondaryLabel }

    func hides(_ index: Int) -> Bool {
        folded.values.contains { NSLocationInRange(index, $0) }
    }

    private func chapter(at start: Int, in storage: NSTextStorage) -> Chapter? {
        let text = storage.string as NSString
        func level(at index: Int) -> Int? {
            var marker = NSRange()
            guard index < text.length, text.character(at: index) == 35,
                  storage.attribute(ManuscriptTypography.blockPrefix, at: index, effectiveRange: &marker) != nil,
                  marker.location == index else { return nil }
            return marker.length - 1
        }
        guard let depth = level(at: start) else { return nil }
        let from = NSMaxRange(text.lineRange(for: NSRange(location: start, length: 0)))
        var end = text.length
        storage.enumerateAttribute(ManuscriptTypography.blockPrefix, in: NSRange(location: from, length: end - from)) { value, range, stop in
            if value != nil, let next = level(at: range.location), next <= depth {
                end = range.location
                stop.pointee = true
            }
        }
        let body = NSRange(location: from, length: end - from)
        guard text.rangeOfCharacter(from: .whitespacesAndNewlines.inverted, range: body).location != NSNotFound else { return nil }
        return Chapter(start: start, body: body)
    }

    func show(at position: Int?) {
        guard let input, let position, position <= input.textStorage.length else {
            current = nil
            button.isHidden = true
            return
        }
        let text = input.textStorage.string as NSString
        let start = text.lineRange(for: NSRange(location: position, length: 0)).location
        guard !hides(start), let chapter = chapter(at: start, in: input.textStorage) else {
            show(at: nil)
            return
        }
        current = chapter
        updateIcon(animated: false)
        button.isHidden = false
        positionButton()
    }

    func positionButton() {
        guard let input, let current, let start = input.position(from: input.beginningOfDocument, offset: current.start) else { return }
        let y = input.caretRect(for: start).midY
        button.frame = CGRect(x: max(0, input.textContainerInset.left - 24), y: y - 22, width: 24, height: 44)
    }

    private func updateIcon(animated: Bool) {
        guard let current else { return }
        let closed = folded[current.start] != nil
        button.accessibilityLabel = closed ? AppLanguage.text("展开章节") : AppLanguage.text("收起章节")
        releasePress()
        let target = CGAffineTransform(rotationAngle: closed ? -.pi / 2 : 0)
        if animated && !UIAccessibility.isReduceMotionEnabled {
            UIView.animate(withDuration: 0.16, delay: 0, options: [.beginFromCurrentState, .allowUserInteraction, .curveEaseInOut]) {
                self.icon.transform = target
            }
        } else if icon.transform != target {
            icon.transform = target
        }
    }

    @objc private func toggle() {
        guard let current, input?.markedTextRange == nil else { return }
        if folded.removeValue(forKey: current.start) == nil { folded[current.start] = current.body }
        updateIcon(animated: true)
        refresh()
    }

    func reveal(_ range: NSRange) {
        guard !folded.isEmpty else { return }
        guard range.location != NSNotFound else { return }
        let previous = folded.count
        folded = folded.filter { _, body in
            !NSLocationInRange(range.location, body) && NSIntersectionRange(range, body).length == 0
        }
        if folded.count != previous {
            updateIcon(animated: false)
            refresh()
        }
    }

    // Remap unaffected chapters and open the edited one before laying out
    // inserted paragraphs. Never let an edit hide newly typed content.
    func edited(_ range: NSRange, delta: Int) {
        guard !folded.isEmpty else { return }
        var next: [Int: NSRange] = [:]
        let oldEnd = NSMaxRange(range) - delta
        for (start, body) in folded {
            if oldEnd < start {
                next[start + delta] = NSRange(location: body.location + delta, length: body.length)
            } else if range.location >= NSMaxRange(body) {
                next[start] = body
            }
        }
        folded = next
    }

    private func refresh() {
        guard let input, let layout = input.textLayoutManager else { return }
        layout.invalidateLayout(for: layout.documentRange)
        input.invalidateIntrinsicContentSize()
        input.setNeedsLayout()
    }
}
