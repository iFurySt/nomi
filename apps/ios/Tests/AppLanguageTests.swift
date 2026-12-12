import XCTest
@testable import NomiMobile

final class AppLanguageTests: XCTestCase {
    func testEnglishNoteTerminologyMatchesDesktop() throws {
        let url = try XCTUnwrap(Bundle.main.url(forResource: "en", withExtension: "lproj"))
        let english = try XCTUnwrap(Bundle(url: url))
        for (key, label) in [
            "文稿": "Note", "子文稿": "Subnotes",
            "新建文稿": "New note", "新建子文稿": "New subnote",
            "收起子文稿": "Collapse subnotes",
            "打开文稿并展开子文稿": "Open note and expand subnotes",
            "文稿同步": "Note sync", "正在读取文稿": "Loading notes"
        ] {
            XCTAssertEqual(english.localizedString(forKey: key, value: nil, table: nil), label, key)
        }
    }

    func testChineseScriptsAndRegionsUseSimplifiedChinese() {
        for tag in ["zh", "zh-Hans", "zh-CN", "zh-SG", "zh-Hant", "zh-TW", "zh-HK", "zh-MO"] {
            XCTAssertEqual(AppLanguage(preferredLanguage: tag), .simplifiedChinese, tag)
        }
    }

    func testOtherLanguagesAndMissingPreferenceUseEnglish() {
        for tag in ["en-GB", "ja-JP", "fr-CN", "ar", nil] {
            XCTAssertEqual(AppLanguage(preferredLanguage: tag), .english, tag ?? "nil")
        }
    }
}
