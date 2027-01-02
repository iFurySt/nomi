import SwiftUI

struct SearchTarget: Identifiable {
    let id = UUID()
    let match: ManuscriptMatch
    let query: String
    let space: String
}

extension EnvironmentValues {
    @Entry var searchTarget: SearchTarget?
}

extension SearchTarget {
    // A single text field scrolls itself. Multi-block documents and notes with
    // children use the outer SwiftUI scroll view instead.
    @MainActor func reveal(_ rect: CGRect, in view: UIView, scrolls: Bool) {
        var parent: UIView? = scrolls ? view : view.superview
        while let candidate = parent {
            if let scroll = candidate as? UIScrollView, scroll.isScrollEnabled {
                let y = view.convert(rect, to: scroll).midY
                let end = scroll.contentSize.height + scroll.adjustedContentInset.bottom - scroll.bounds.height
                scroll.contentOffset.y = max(-scroll.adjustedContentInset.top, min(end, y - scroll.bounds.height * 0.38))
                return
            }
            parent = candidate.superview
        }
    }

    @MainActor func highlight(in view: UITextView, includesTitle: Bool, scrolls: Bool) {
        let text = view.text as NSString
        let separator = text.range(of: "\n")
        let start = includesTitle && separator.location != NSNotFound ? NSMaxRange(separator) : 0
        let body = NSRange(location: start, length: text.length - start)
        let line = text.range(of: match.line, options: .caseInsensitive, range: body)
        let search = line.location == NSNotFound ? body : line
        let ranges = match.terms.map { text.range(of: $0, options: .caseInsensitive, range: search) }
        guard let hit = ranges.min(by: { $0.location < $1.location }), hit.location != NSNotFound,
              let from = view.position(from: view.beginningOfDocument, offset: hit.location),
              let to = view.position(from: from, offset: hit.length),
              let range = view.textRange(from: from, to: to) else { return }
        (view as? ManuscriptInput)?.headingFolds.reveal(hit)
        view.layoutIfNeeded()
        let rect = view.firstRect(for: range)
        guard !rect.isNull else { return }
        reveal(rect, in: view, scrolls: scrolls)
        let tint = UIView(frame: rect)
        tint.backgroundColor = UIColor.systemYellow.withAlphaComponent(0.36)
        tint.layer.cornerRadius = 3
        tint.isUserInteractionEnabled = false
        view.addSubview(tint)
        UIView.animate(withDuration: 0.3, delay: 1.9, options: []) {
            tint.alpha = 0
        } completion: { _ in tint.removeFromSuperview() }
    }
}
