import Foundation

extension ManuscriptFormat {
    static let directions: [Self] = [.alignLeft, .alignCenter, .alignRight]
    private static let alignmentPrefix = try! NSRegularExpression(pattern:
        #"^((?:> ?)*(?:#{1,6} )?)(?:\[\]\(#nomi-align/(center|right)\))?"#)
    private static let listPrefix = try! NSRegularExpression(pattern: #"^([ \t]*)(?:[-*+]|\d+[.)]) "#)

    private var marker: String {
        switch self {
        case .alignCenter: "[](#nomi-align/center)"
        case .alignRight: "[](#nomi-align/right)"
        default: ""
        }
    }

    static func lineStyle(_ line: String) -> Self {
        let range = NSRange(line.startIndex..., in: line)
        if listPrefix.firstMatch(in: line, range: range) != nil { return .bullets }
        guard let match = alignmentPrefix.firstMatch(in: line, range: range),
              let direction = Range(match.range(at: 2), in: line) else { return .alignLeft }
        return line[direction] == "center" ? .alignCenter : .alignRight
    }

    // Rebase both UTF-16 endpoints around the layout prefix. A selection
    // ending exactly at the next line's start does not touch that line.
    func changeLayout(in body: NSString, selection: NSRange) -> Change? {
        let range = body.lineRange(for: selection)
        let original = body.substring(with: range) as NSString
        var lower = selection.location - range.location
        var upper = NSMaxRange(selection) - range.location
        let result = NSMutableString(string: original as String)
        var end = original.length
        repeat {
            let row = original.lineRange(for: NSRange(location: max(0,end-1), length: 0))
            let line = original.substring(with: row)
            let bounds = NSRange(location: 0, length: row.length)
            if row.length > 0 && line.trimmingCharacters(in: .newlines).isEmpty && original.length > row.length {
                end = row.location
                continue
            }
            let edit: NSRange
            let replacement: String
            if self == .indent || self == .outdent {
                guard let list = Self.listPrefix.firstMatch(in: line, range: bounds) else { return nil }
                let count = list.range(at: 1).length
                edit = NSRange(location: row.location, length: self == .indent ? 0 : min(count,2))
                replacement = self == .indent ? "  " : ""
            } else {
                guard Self.lineStyle(line) != .bullets,
                      let match = Self.alignmentPrefix.firstMatch(in: line, range: bounds) else { return nil }
                let prefix = match.range(at: 1).length
                edit = NSRange(location: row.location + prefix, length: match.range.length-prefix)
                replacement = marker
            }
            func shifted(_ index: Int) -> Int {
                index < edit.location ? index : max(edit.location,index-edit.length)+replacement.utf16.count
            }
            result.replaceCharacters(in: edit, with: replacement)
            lower = shifted(lower)
            upper = shifted(upper)
            end = row.location
        } while end > 0
        return Change(range: range, text: result as String, selection: NSRange(location: lower, length: upper-lower))
    }
}
