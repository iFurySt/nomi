import XCTest

final class PropertyTests: XCTestCase {
    @MainActor func testCreateEditAndReopenProperty() throws {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(zh-Hans)"]
        app.launchEnvironment["NOMI_UI_LIBRARY"] = UUID().uuidString
        app.launch()
        app.buttons["emptyManuscript"].tap()
        let editor = app.textViews["manuscriptText"]
        XCTAssertTrue(editor.waitForExistence(timeout: 8))
        editor.typeText("Project\nNotes for the team")
        app.buttons["finishEditing"].tap()
        app.buttons["更多操作"].tap()
        app.buttons["addProperty"].tap()
        let key = app.textFields["propertyName"]
        XCTAssertTrue(key.waitForExistence(timeout: 5))
        key.tap()
        key.typeText("Owner")
        let value = app.descendants(matching: .any)["propertyValue"].firstMatch
        value.tap()
        value.typeText("Alex")
        app.buttons["saveProperty"].tap()
        let row = app.webViews.buttons.matching(NSPredicate(format: "label CONTAINS 'Owner'")).firstMatch
        XCTAssertTrue(row.waitForExistence(timeout: 10))
        XCTAssertTrue(row.label.contains("Alex"))
        row.tap()
        XCTAssertTrue(value.waitForExistence(timeout: 5))
        value.tap()
        value.coordinate(withNormalizedOffset: CGVector(dx: 0.9, dy: 0.5)).tap()
        value.typeText(" Lee")
        app.buttons["saveProperty"].tap()
        XCTAssertTrue(app.webViews.buttons.matching(NSPredicate(format: "label CONTAINS 'Alex Lee'"))
            .firstMatch.waitForExistence(timeout: 8))
        app.terminate()
        app.launch()
        XCTAssertTrue(row.waitForExistence(timeout: 10))
        XCTAssertTrue(row.label.contains("Alex Lee"))
        XCTAssertTrue(app.webViews.staticTexts["Notes for the team"].exists)
        let shot = XCTAttachment(screenshot: app.screenshot())
        shot.lifetime = .keepAlways
        shot.name = "Duo property"
        add(shot)
    }
}
