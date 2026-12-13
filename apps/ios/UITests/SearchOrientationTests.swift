import XCTest

final class SearchOrientationTests: XCTestCase {
    @MainActor func testSearchInCurrentPose() throws {
        let app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(zh-Hans)"]
        app.launchEnvironment["NOMI_UI_LIBRARY"] = UUID().uuidString
        app.launch()
        app.buttons["newRoot"].tap()
        let editor = app.textViews["manuscriptText"]
        XCTAssertTrue(editor.waitForExistence(timeout: 6))
        editor.typeText("Field guide\n数据库自动备份")
        app.buttons["finishEditing"].tap()
        if !app.buttons["openSearch"].isHittable { app.buttons["打开目录"].tap() }
        app.buttons["openSearch"].tap()
        let search = app.textFields["searchField"]
        XCTAssertTrue(search.waitForExistence(timeout: 6))
        search.typeText("数据库备份")
        let result = app.buttons["searchResult"].firstMatch
        XCTAssertTrue(result.waitForExistence(timeout: 6))
        search.typeText("\n")
        XCTAssertTrue(app.keyboards.firstMatch.waitForNonExistence(timeout: 5))
        // Device Hub controls the active Duo display. XCUIDevice.orientation
        // can rotate the hidden screen while the cover remains in portrait.
        let inspection = ProcessInfo.processInfo.environment["NOMI_SEARCH_INSPECT"] == "1"
        for pose in 0..<(inspection ? 7 : 1) {
            if pose > 0 {
                // Rotate or unfold, then tap Title on the new display.
                XCTAssertTrue(app.staticTexts["没有匹配的文稿"].waitForExistence(timeout: 90))
            } else {
                app.buttons["标题"].tap()
                XCTAssertTrue(app.staticTexts["没有匹配的文稿"].waitForExistence(timeout: 5))
            }
            app.buttons["正文"].tap()
            XCTAssertTrue(result.waitForExistence(timeout: 5))
            XCTAssertTrue(app.staticTexts["相关文稿"].exists)
            XCTAssertTrue(result.isHittable && search.isHittable)
            XCTAssertLessThan(result.frame.maxY, search.frame.minY)
            print("Search pose", pose, app.windows.firstMatch.frame, result.frame)
            let shot = XCTAttachment(screenshot: app.screenshot())
            shot.name = "Search pose " + String(pose)
            shot.lifetime = .keepAlways
            add(shot)
        }
        result.tap()
        XCTAssertTrue(app.textViews["manuscriptReader"].waitForExistence(timeout: 5))
    }
}
