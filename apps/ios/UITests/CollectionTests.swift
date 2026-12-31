import XCTest

final class CollectionTests: XCTestCase {
    @MainActor func testCreateBoardAndReturnToContent() throws {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(zh-Hans)"]
        app.launchEnvironment["NOMI_UI_LIBRARY"] = UUID().uuidString
        app.launch()
        app.buttons["emptyManuscript"].tap()
        let editor = app.textViews["manuscriptText"]
        XCTAssertTrue(editor.waitForExistence(timeout: 8))
        editor.typeText("Project\nOriginal text")
        app.buttons["finishEditing"].tap()
        app.buttons["更多操作"].tap()
        app.buttons["toggleIndex"].tap()
        let buttons = app.webViews.buttons
        XCTAssertTrue(app.webViews.switches["看板"].waitForExistence(timeout: 8))
        app.webViews.switches["看板"].tap()
        buttons["创建状态看板"].tap()
        let columns = buttons.matching(identifier: "新建子文稿")
        XCTAssertTrue(columns.firstMatch.waitForExistence(timeout: 8))
        app.webViews.switches["看板"].tap()
        app.buttons["block-settings"].tap()
        let name = app.textFields["collectionName"]
        XCTAssertTrue(name.waitForExistence(timeout: 5))
        name.tap()
        name.typeText("Workflow")
        app.buttons["saveCollection"].tap()
        XCTAssertTrue(app.webViews.switches["Workflow"].waitForExistence(timeout: 8))
        app.terminate()
        app.launch()
        XCTAssertTrue(app.webViews.switches["Workflow"].waitForExistence(timeout: 8))
        XCTAssertTrue(columns.firstMatch.exists)
        XCTAssertFalse(app.webViews.staticTexts["Original text"].exists)
        let shot = XCTAttachment(screenshot: app.screenshot())
        shot.lifetime = .keepAlways
        shot.name = "Duo collection"
        add(shot)
        app.webViews.switches["Workflow"].tap()
        app.buttons["block-expand"].tap()
        XCTAssertTrue(app.webViews.staticTexts["Original text"].waitForExistence(timeout: 8))
        XCTAssertFalse(buttons["视图设置"].exists)
        XCTAssertFalse(app.webViews.switches["Workflow"].exists)

        // A saved index must not produce a second collection below an inserted block.
        app.buttons["更多操作"].tap()
        app.buttons["插入文稿集合"].tap()
        app.buttons["正文末尾"].tap()
        XCTAssertTrue(app.webViews.switches["表格"].waitForExistence(timeout: 8))
        XCTAssertEqual(app.webViews.switches.matching(identifier: "表格").count, 1)
        XCTAssertFalse(app.webViews.switches["Workflow"].exists)
        XCTAssertTrue(app.webViews.staticTexts["Original text"].exists)
    }
}

extension CollectionTests {
    @MainActor func testOrdinaryRowAndColumn() throws {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(zh-Hans)"]
        app.launchEnvironment["NOMI_UI_LIBRARY"] = UUID().uuidString
        app.launch()
        app.buttons["emptyManuscript"].tap()
        let editor = app.textViews["manuscriptText"]
        XCTAssertTrue(editor.waitForExistence(timeout: 8))
        editor.typeText("Trip\nItinerary")
        app.buttons["finishEditing"].tap()
        app.buttons["更多操作"].tap()
        app.buttons["插入普通集合"].tap()
        app.buttons["正文末尾"].tap()
        let buttons = app.webViews.buttons
        let add = buttons["新建记录"]
        XCTAssertTrue(add.waitForExistence(timeout: 10))
        XCTAssertFalse(buttons["新建子文稿"].exists)
        buttons["添加属性"].tap()
        let name = app.textFields["recordColumn"]
        XCTAssertTrue(name.waitForExistence(timeout: 5))
        name.tap()
        name.typeText("Pier")
        app.buttons["saveRecord"].tap()
        XCTAssertTrue(buttons["Pier"].waitForExistence(timeout: 8))
        add.tap()
        let title = app.descendants(matching: .any)["recordTitle"].firstMatch
        XCTAssertTrue(title.waitForExistence(timeout: 5))
        title.tap()
        title.typeText("North")
        let save = app.buttons["saveRecord"]
        XCTAssertTrue(save.isHittable)
        save.tap()
        let row = buttons["North"]
        XCTAssertTrue(row.waitForExistence(timeout: 8))
        row.tap()
        XCTAssertTrue(title.waitForExistence(timeout: 5))
        title.tap()
        title.typeText(" Cancel")
        let shot = XCTAttachment(screenshot: app.screenshot())
        shot.name = "Records-editor"
        shot.lifetime = .keepAlways
        self.add(shot)
        app.buttons["cancelRecord"].tap()
        XCTAssertTrue(row.waitForExistence(timeout: 5))
        buttons["索引页"].tap()
        XCTAssertTrue(buttons["显示正文"].waitForExistence(timeout: 8))
        app.terminate()
        app.launch()
        XCTAssertTrue(row.waitForExistence(timeout: 10))
        XCTAssertFalse(app.webViews.staticTexts["Itinerary"].exists)
        row.tap()
        app.buttons["删除记录"].tap()
        app.buttons["删除"].tap()
        XCTAssertTrue(row.waitForNonExistence(timeout: 8))
        buttons["显示正文"].tap()
        XCTAssertTrue(app.webViews.staticTexts["Itinerary"].waitForExistence(timeout: 8))
    }
}
