import XCTest

final class ManuscriptLinkTests: XCTestCase {
    @MainActor func testInsertCancelEditAndUnlink() throws {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(zh-Hans)"]
        app.launchEnvironment["NOMI_UI_LIBRARY"] = UUID().uuidString
        app.launch()
        app.buttons["emptyManuscript"].tap()
        let native = app.textViews["manuscriptText"]
        XCTAssertTrue(native.waitForExistence(timeout: 8))
        native.typeText("Notes\nStart here ")
        app.buttons["paragraphStyles"].tap()
        app.descendants(matching: .any)["manuscriptFormatPanel"].buttons["format-link"].tap()
        let address = app.textFields["linkAddress"]
        let label = app.textFields["linkLabel"]
        let save = app.buttons["saveLink"]
        XCTAssertTrue(address.waitForExistence(timeout: 5))
        XCTAssertFalse(save.isEnabled)
        address.tap()
        address.typeText("https://example.org")
        label.tap()
        label.typeText("Docs")
        save.tap()
        let link = app.webViews.links.firstMatch
        XCTAssertTrue(link.waitForExistence(timeout: 10))
        XCTAssertTrue(app.buttons["finishEditing"].exists)
        link.tap()
        XCTAssertTrue(label.waitForExistence(timeout: 6))
        XCTAssertEqual(address.value as? String, "https://example.org")
        XCTAssertTrue(app.buttons["openLink"].isHittable)
        let shot = XCTAttachment(screenshot: app.screenshot())
        shot.name = "Edit link"
        shot.lifetime = .keepAlways
        add(shot)
        label.tap()
        label.typeText(" draft")
        app.buttons["cancelLink"].tap()
        XCTAssertTrue(label.waitForNonExistence(timeout: 5))
        let device = XCUIDevice.shared
        let original = device.orientation
        defer { if original != .unknown { device.orientation = original } }
        for orientation in [UIDeviceOrientation.landscapeLeft, .landscapeRight, .portrait] {
            device.orientation = orientation
            link.tap()
            XCTAssertTrue(label.waitForExistence(timeout: 5))
            XCTAssertEqual(label.value as? String, "Docs")
            XCTAssertTrue(address.isHittable && save.isHittable && app.buttons["openLink"].isHittable)
            if orientation != .portrait {
                app.buttons["cancelLink"].tap()
                XCTAssertTrue(label.waitForNonExistence(timeout: 5))
            }
        }
        label.tap()
        label.typeText("2")
        address.tap()
        address.coordinate(withNormalizedOffset: CGVector(dx: 0.98, dy: 0.5)).tap()
        address.typeText("/next")
        save.tap()
        XCTAssertTrue(label.waitForNonExistence(timeout: 5))
        app.buttons["finishEditing"].tap()
        app.terminate()
        app.launch()
        XCTAssertTrue(link.waitForExistence(timeout: 10))
        app.webViews.staticTexts.matching(NSPredicate(format: "label CONTAINS 'Start here'")).firstMatch.tap()
        XCTAssertTrue(app.buttons["finishEditing"].waitForExistence(timeout: 5))
        link.tap()
        XCTAssertTrue(label.waitForExistence(timeout: 5))
        XCTAssertEqual(label.value as? String, "Docs2")
        XCTAssertEqual(address.value as? String, "https://example.org/next")
        app.buttons["removeLink"].tap()
        XCTAssertTrue(link.waitForNonExistence(timeout: 6))
        app.buttons["finishEditing"].tap()
        XCTAssertTrue(app.textViews["manuscriptReader"].waitForExistence(timeout: 6))
        XCTAssertTrue((app.textViews["manuscriptReader"].value as? String)?.contains("Start here Docs2") == true)
    }
}
