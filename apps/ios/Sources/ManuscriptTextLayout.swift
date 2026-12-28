import Foundation

/// Decide once for the saved document. Typing and selection must not rebuild
/// the text view as an incomplete Markdown token becomes complete.
enum ManuscriptTextLayout {
    static let legacyReader: Bool = {
        #if DEBUG
        ProcessInfo.processInfo.arguments.contains("-NomiLegacyReader")
        #else
        false
        #endif
    }()

    static func needsReader(_ note: Manuscript) -> Bool {
        if note.hasVisibleCollection || !note.properties.isEmpty { return true }
        if note.usesBlockEditor {
            guard note.parts.count == 1, let part = note.parts.first,
                  part.editable, part.embed == nil else {
                // Keep separate IDs and attachment positions until the complete
                // document can round-trip through a single native selection.
                return note.parts.contains { $0.embed != nil || ($0.editable && needsReader($0.text, legacy: true)) }
            }
            return needsReader(part.text)
        }
        return needsReader(note.body)
    }

    // Native input already knows how to style H1-H6 and simple list markers.
    // Keep syntax that depends on a container or an inline renderer together.
    private static let rich = try! NSRegularExpression(pattern:
        #"(?m)(^\s{0,3}(?:`{3,}|~{3,}|>\s?|[-*_]{3,}\s*$)|\||\$|\\[\[(]|https?://|www\.|\]\(|^ {0,3}(?:&(?:#160|#[xX][aA]0);[ \t]*)+$|^ {4}\S|\n(?:=+|-{2,})\s*$)"#)
    // Only this subset changed owners. The legacy switch and split documents
    // use the same structural checks, plus the former list/heading triggers.
    private static let candidates = try! NSRegularExpression(pattern:
        #"(?m)(^\s{0,3}(?:[-*+]\s|\d+[.)]\s|#{4,6}\s)|^ {0,3}(?:&nbsp;[ \t]*)+$|\n-\s*$)"#)
    private static let item = try! NSRegularExpression(pattern: #"^([-+*]|([0-9]{1,9})\.)(?: |$)"#)
    private static let complex = try! NSRegularExpression(pattern:
        #"^(?:\s+\S|[0-9]+\)[ \t]|(?:[-+*]|[0-9]+\.)[ \t](?:[ \t]|\[[ xX]\](?:[ \t]|$)|#{1,6} |>|[-+*] |[0-9]+[.)] )|(?:[-*_] *){3,}$)"#)

    static func needsReader(_ text: String, legacy: Bool = legacyReader) -> Bool {
        let all = NSRange(text.startIndex..., in: text)
        if rich.firstMatch(in: text, range: all) != nil { return true }
        guard candidates.firstMatch(in: text, range: all) != nil else { return false }
        if legacy || text.contains("\r") { return true }
        var lastNumber: Int?
        var inList = false
        var hasItems = false
        for line in text.components(separatedBy: "\n") {
            if line.isEmpty {
                lastNumber = nil
                inList = false
                continue
            }
            let range = NSRange(line.startIndex..., in: line)
            if line.contains("\t") || complex.firstMatch(in: line, range: range) != nil { return true }
            if let match = item.firstMatch(in: line, range: range) {
                guard line.contains(" ") else { return true }
                if let digits = Range(match.range(at: 2), in: line), let number = Int(line[digits]) {
                    // The reader renumbers repeated "1." markers. Don't show
                    // their literal values or rewrite the author's numbering.
                    if let lastNumber, number != lastNumber + 1 { return true }
                    lastNumber = number
                } else { lastNumber = nil }
                inList = true
                hasItems = true
            } else {
                if inList { return true } // CommonMark lazy continuation
                if line.contains("&nbsp;") && line != "&nbsp;" { return true }
            }
        }
        // Non-list placeholders may encode a run of authored blank paragraphs.
        return !hasItems && text.contains("&nbsp;")
    }
}
