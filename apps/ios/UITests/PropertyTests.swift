import XCTest

final class PropertyTests: XCTestCase {
    @MainActor func testCreateEditAndReopenProperty() throws {
        continueAfterFailure = false
        let app = XCUIApplication()
        func capture(_ name: String) {
            let shot = XCTAttachment(screenshot: app.screenshot())
            shot.lifetime = .keepAlways
            shot.name = name
            add(shot)
        }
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
        XCTAssertFalse(app.buttons["saveProperty"].isEnabled)
        XCTAssertTrue(app.buttons["propertyType"].isHittable)
        key.tap()
        key.typeText("Owner")
        let value = app.descendants(matching: .any)["propertyValue"].firstMatch
        value.tap()
        value.typeText("Alex")
        app.buttons["saveProperty"].tap()
        let row = app.webViews.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Owner '")).firstMatch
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
        let definition = app.webViews.buttons["编辑属性 Owner"]
        definition.tap()
        XCTAssertTrue(key.waitForExistence(timeout: 5))
        let trash = app.buttons["propertyDelete"]
        XCTAssertTrue(trash.isHittable)
        XCTAssertTrue(app.buttons["propertyType"].isHittable)
        capture("duo-key")
        key.tap()
        // The software keyboard can belong to a separate process. Measure the
        // two rows directly, regardless of which keyboard is attached.
        let save = app.buttons["saveProperty"]
        XCTAssertTrue(save.isHittable)
        capture("duo-key-focused")
        XCTAssertLessThan(save.frame.maxY - key.frame.minY, 170)
        if app.keyboards.firstMatch.exists {
            let keyboard = app.keyboards.firstMatch.frame
            if keyboard.width >= app.frame.width - 1 && keyboard.height > 100 {
                XCTAssertLessThanOrEqual(save.frame.maxY, keyboard.minY + 2)
            }
        }
        app.buttons["propertyType"].tap()
        app.buttons["多选"].tap()
        let choices = app.descendants(matching: .any)["propertyOptions"].firstMatch
        XCTAssertTrue(choices.waitForExistence(timeout: 5))
        XCTAssertTrue(app.buttons["cancelProperty"].isHittable)
        app.buttons["cancelProperty"].tap()
        XCTAssertTrue(choices.waitForNonExistence(timeout: 5))
        definition.tap()
        XCTAssertTrue(key.waitForExistence(timeout: 5))
        app.buttons["propertyType"].tap()
        app.buttons["多选"].tap()
        XCTAssertTrue(choices.waitForExistence(timeout: 4))
        choices.tap()
        choices.typeText("Note")
        app.buttons["propertyOptionAdd"].tap()
        app.buttons["saveProperty"].tap()
        XCTAssertTrue(app.webViews.buttons.matching(NSPredicate(format: "label CONTAINS 'Alex Lee' AND label CONTAINS 'Note'")).firstMatch.waitForExistence(timeout: 6))
        row.tap()
        let more = app.buttons["propertyOptionEdit.1"]
        XCTAssertTrue(more.waitForExistence(timeout: 5))
        capture("duo-options")
        more.tap()
        let option = app.textFields["propertyOptionName"]
        XCTAssertTrue(option.waitForExistence(timeout: 5))
        capture("duo-details")
        option.tap()
        option.typeText("s")
        app.buttons["粉色"].tap()
        app.buttons["propertyOptionDone"].tap()
        XCTAssertTrue(more.waitForExistence(timeout: 5))
        more.tap()
        app.buttons["上移"].tap()
        app.buttons["saveProperty"].tap()
        XCTAssertTrue(app.webViews.buttons.matching(NSPredicate(format: "label CONTAINS 'Notes'")).firstMatch.waitForExistence(timeout: 6))
        app.terminate()
        app.launch()
        XCTAssertTrue(row.waitForExistence(timeout: 10))
        XCTAssertTrue(row.label.contains("Alex Lee"))
        XCTAssertTrue(app.webViews.staticTexts["Notes for the team"].exists)
        XCTAssertTrue(row.label.contains("Notes"))
        capture("duo-property")
        definition.tap()
        XCTAssertTrue(trash.waitForExistence(timeout: 5))
        trash.tap()
        let confirm = app.buttons["删除"]
        XCTAssertTrue(confirm.waitForExistence(timeout: 5))
        confirm.tap()
        XCTAssertTrue(trash.waitForNonExistence(timeout: 5))
        XCTAssertTrue(row.waitForNonExistence(timeout: 6))
    }
}
