import XCTest

final class AttachmentMenuTests: XCTestCase {
    @MainActor func testAttachmentSourcesAndCancel() {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(en)"]
        app.launchEnvironment["NOMI_UI_LIBRARY"] = UUID().uuidString
        app.launch()
        app.buttons["emptyManuscript"].tap()
        let editor = app.textViews["manuscriptText"]
        XCTAssertTrue(editor.waitForExistence(timeout: 8))
        editor.typeText("Field guide\nBefore")
        let menu = app.buttons["attachmentMenu"]
        XCTAssertTrue(menu.isHittable)
        menu.tap()
        XCTAssertTrue(app.buttons["Choose Photo or Video"].waitForExistence(timeout: 5))
        XCTAssertTrue(app.buttons["Attach File"].isHittable)
        XCTAssertTrue(app.buttons["Record Audio"].isHittable)
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.1, dy: 0.12)).tap()
        XCTAssertTrue(menu.waitForExistence(timeout: 4))
        XCTAssertEqual(editor.value as? String, "Field guide\nBefore")
    }
}
