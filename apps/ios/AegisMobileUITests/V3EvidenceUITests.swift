import XCTest

/// Rendered evidence of the V3 identity (#267): each redesigned screen in
/// dark and light, and at the largest text size, kept as attachments for the
/// visual review against the approved artboards. It asserts only what every
/// capture needs to show; the behaviour is covered by the other suites.
final class V3EvidenceUITests: XCTestCase {
    override func setUp() {
        continueAfterFailure = false
    }

    override func tearDown() async throws {
        await MainActor.run { XCUIDevice.shared.appearance = .light }
    }

    private static let code = "aegis://local-access?v=1&challengeId=9d65cbae-4610-4e40-a314-3b93af07be9c&operationId=2f38d3b6-c18f-4a74-aa9a-2d574286013f&lockerId=d46a74ae-39dc-460b-8af0-38fc791b376a&token="
        + String(Data((0..<32).map(UInt8.init)).base64EncodedString().dropLast())
    private static let largest = ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL"]

    @MainActor
    func testEquipmentAndActivityCaptures() throws {
        for appearance in [XCUIDevice.Appearance.dark, .light] {
            XCUIDevice.shared.appearance = appearance
            let theme = appearance == .dark ? "dark" : "light"

            var app = launch(scenario: "catalog")
            XCTAssertTrue(element(app, "catalog.search").waitForExistence(timeout: 15))
            XCTAssertTrue(app.descendants(matching: .any).matching(identifier: "catalog.filter.ready").firstMatch
                .waitForExistence(timeout: 10))
            settle(app)
            capture(app, "equipment-\(theme)")
            app.swipeUp()
            settle(app)
            capture(app, "equipment-scrolled-\(theme)")
            app.terminate()

            app = launch(scenario: "activity-reserved", tab: "activity")
            XCTAssertTrue(element(app, "activity.reservation").waitForExistence(timeout: 15))
            settle(app)
            capture(app, "activity-reserved-\(theme)")
            app.terminate()

            app = launch(scenario: "activity-loan", tab: "activity")
            XCTAssertTrue(element(app, "activity.loan").waitForExistence(timeout: 15))
            settle(app)
            capture(app, "activity-overdue-\(theme)")
            app.terminate()
        }
    }

    @MainActor
    func testGuidedOperationCaptures() throws {
        for appearance in [XCUIDevice.Appearance.dark, .light] {
            XCUIDevice.shared.appearance = appearance
            let theme = appearance == .dark ? "dark" : "light"

            var app = launch(scenario: "checkout", tab: "activity")
            prepare(app)
            submit(app)
            XCTAssertTrue(element(app, "operation.countdown").waitForExistence(timeout: 15))
            capture(app, "operation-progress-\(theme)")
            XCTAssertTrue(element(app, "operation.done").waitForExistence(timeout: 30))
            settle(app)
            capture(app, "operation-confirmed-\(theme)")
            app.terminate()

            app = launch(scenario: "checkout-expired", tab: "activity")
            prepare(app)
            submit(app)
            XCTAssertTrue(element(app, "operation.restart").waitForExistence(timeout: 20))
            settle(app)
            capture(app, "operation-expired-\(theme)")
            app.terminate()
        }
    }

    @MainActor
    func testLargestTextSizeCaptures() throws {
        XCUIDevice.shared.appearance = .light
        var app = launch(scenario: "catalog", arguments: Self.largest)
        XCTAssertTrue(element(app, "catalog.search").waitForExistence(timeout: 15))
        settle(app)
        capture(app, "ax5-equipment-light")
        app.terminate()

        app = launch(scenario: "activity-loan", tab: "activity", arguments: Self.largest)
        XCTAssertTrue(element(app, "activity.loan").waitForExistence(timeout: 15))
        settle(app)
        capture(app, "ax5-activity-overdue-light")
        app.terminate()

        XCUIDevice.shared.appearance = .dark
        app = launch(scenario: "checkout", tab: "activity", arguments: Self.largest)
        prepare(app)
        submit(app)
        XCTAssertTrue(element(app, "operation.done").waitForExistence(timeout: 30))
        settle(app)
        capture(app, "ax5-operation-confirmed-dark")
        app.terminate()
    }

    /// The locker code on one line at the largest text size, wherever a
    /// placement is shown: asset sheet, reservation sheet and the activity
    /// lead card (#271 review, criterion 5).
    @MainActor
    func testLargestTextSizeIdentifierCaptures() throws {
        XCUIDevice.shared.appearance = .light
        var app = launch(scenario: "catalog", arguments: Self.largest)
        let card = element(app, "asset.card.MM-001")
        XCTAssertTrue(card.waitForExistence(timeout: 30))
        card.tap()
        let reserve = app.buttons["asset.reserve"]
        XCTAssertTrue(reserve.waitForExistence(timeout: 15))
        reveal(app, locker(app))
        capture(app, "ax5-asset-sheet-cell-light")
        reveal(app, reserve)
        reserve.tap()
        XCTAssertTrue(app.buttons["reservation.confirm"].waitForExistence(timeout: 15))
        reveal(app, locker(app))
        capture(app, "ax5-reservation-cell-light")
        app.terminate()

        app = launch(scenario: "activity-loan", tab: "activity", arguments: Self.largest)
        XCTAssertTrue(element(app, "activity.loan").waitForExistence(timeout: 15))
        reveal(app, element(app, "activity.cell"))
        capture(app, "ax5-activity-cell-light")
        app.terminate()
    }

    /// The boards added on 2026-12-09: entry, account, sheets and service.
    @MainActor
    func testEntryAccountAndSheetCaptures() throws {
        for appearance in [XCUIDevice.Appearance.dark, .light] {
            XCUIDevice.shared.appearance = appearance
            let theme = appearance == .dark ? "dark" : "light"

            var app = launch(scenario: "login-rejected")
            let email = app.textFields["signin.email"]
            XCTAssertTrue(email.waitForExistence(timeout: 30))
            settle(app)
            capture(app, "signin-\(theme)")
            email.tap()
            email.typeText("technician@aegis.demo\n")
            let password = app.secureTextFields["signin.password"]
            XCTAssertTrue(password.waitForExistence(timeout: 5))
            password.typeText("wrong\n")
            XCTAssertTrue(element(app, "signin.notice").waitForExistence(timeout: 15))
            settle(app)
            capture(app, "signin-refused-\(theme)")
            app.terminate()

            app = launch(scenario: "catalog", tab: "account")
            XCTAssertTrue(element(app, "account.name").waitForExistence(timeout: 15))
            settle(app)
            capture(app, "account-\(theme)")
            app.buttons["account.language"].tap()
            XCTAssertTrue(element(app, "language.system").waitForExistence(timeout: 10))
            settle(app)
            capture(app, "language-\(theme)")
            app.navigationBars.buttons.firstMatch.tap()
            let passwordLink = app.buttons["account.password"]
            XCTAssertTrue(passwordLink.waitForExistence(timeout: 10))
            passwordLink.tap()
            XCTAssertTrue(element(app, "password.current").waitForExistence(timeout: 10))
            settle(app)
            capture(app, "password-\(theme)")
            app.terminate()

            app = XCUIApplication()
            app.launchArguments += ["-AppleLanguages", "(fr)", "-AppleLocale", "fr_CA"]
            app.launchEnvironment["AEGIS_START_SCREEN"] = "health"
            // Port 9 (discard) is closed on the host: the connection is refused.
            app.launchEnvironment["AEGIS_API_BASE_URL"] = "http://127.0.0.1:9/api/v1"
            app.launch()
            XCTAssertTrue(element(app, "health.error").waitForExistence(timeout: 30))
            settle(app)
            capture(app, "service-unreachable-\(theme)")
            app.terminate()

            app = launch(scenario: "reservation-refused")
            let card = element(app, "asset.card.MM-001")
            XCTAssertTrue(card.waitForExistence(timeout: 30))
            card.tap()
            let reserve = app.buttons["asset.reserve"]
            XCTAssertTrue(reserve.waitForExistence(timeout: 15))
            if !reserve.isHittable { app.swipeUp() }
            reserve.tap()
            let confirm = app.buttons["reservation.confirm"]
            XCTAssertTrue(confirm.waitForExistence(timeout: 15))
            settle(app)
            capture(app, "reservation-\(theme)")
            confirm.tap()
            XCTAssertTrue(element(app, "reservation.problem").waitForExistence(timeout: 15))
            settle(app)
            capture(app, "reservation-refused-\(theme)")
            app.terminate()

            app = launch(scenario: "checkout", tab: "activity")
            prepare(app)
            let field = element(app, "scan.debugCode")
            XCTAssertTrue(field.waitForExistence(timeout: 10))
            settle(app)
            capture(app, "scan-\(theme)")
            // A text that is not an Aegis code: refused on the phone, nothing sent.
            field.tap()
            field.typeText("not-a-code")
            app.buttons["scan.debugSubmit"].tap()
            XCTAssertTrue(element(app, "scan.notice").waitForExistence(timeout: 10))
            settle(app)
            capture(app, "scan-refused-\(theme)")
            app.terminate()
        }
    }

    /// The operation in progress and interrupted at the largest text size.
    @MainActor
    func testLargestTextSizeOperationStates() throws {
        XCUIDevice.shared.appearance = .dark
        var app = launch(scenario: "checkout", tab: "activity", arguments: Self.largest)
        prepare(app)
        submit(app)
        XCTAssertTrue(element(app, "operation.countdown").waitForExistence(timeout: 15))
        settle(app)
        capture(app, "ax5-operation-progress-dark")
        app.terminate()

        // English, the longest eyebrow (« COMPARTMENT »), then the phase
        // list with its server times (QA of #267).
        app = launch(scenario: "checkout", tab: "activity", arguments: Self.largest, language: "en")
        prepare(app)
        submit(app)
        // The phase list, not the countdown: the scenario may already be
        // confirmed, and both states show the eyebrow and the phases.
        let phases = element(app, "operation.phases")
        XCTAssertTrue(phases.waitForExistence(timeout: 15))
        settle(app)
        capture(app, "ax5-en-operation-progress-dark")
        for _ in 0..<6 where !(phases.exists && phases.isHittable) { app.swipeUp() }
        settle(app)
        capture(app, "ax5-en-operation-phases-dark")
        app.terminate()

        XCUIDevice.shared.appearance = .light
        app = launch(scenario: "checkout-expired", tab: "activity", arguments: Self.largest)
        prepare(app)
        submit(app)
        XCTAssertTrue(element(app, "operation.restart").waitForExistence(timeout: 20))
        settle(app)
        capture(app, "ax5-operation-expired-light")
        app.terminate()
    }

    @MainActor
    private func launch(scenario: String, tab: String? = nil, arguments: [String] = [],
                        language: String = "fr") -> XCUIApplication {
        let app = XCUIApplication()
        app.launchArguments += ["-AppleLanguages", "(\(language))", "-AppleLocale", language == "fr" ? "fr_CA" : "en_CA"]
            + arguments
        app.launchEnvironment["AEGIS_UI_SCENARIO"] = scenario
        if let tab { app.launchEnvironment["AEGIS_START_TAB"] = tab }
        app.launch()
        return app
    }

    @MainActor
    private func element(_ app: XCUIApplication, _ identifier: String) -> XCUIElement {
        app.descendants(matching: .any)[identifier].firstMatch
    }

    @MainActor
    private func prepare(_ app: XCUIApplication) {
        let button = app.buttons["activity.checkout"]
        XCTAssertTrue(button.waitForExistence(timeout: 15))
        let enabled = XCTNSPredicateExpectation(predicate: NSPredicate(format: "isEnabled == true"), object: button)
        XCTAssertEqual(XCTWaiter.wait(for: [enabled], timeout: 15), .completed)
        button.tap()
    }

    @MainActor
    private func submit(_ app: XCUIApplication) {
        let field = element(app, "scan.debugCode")
        XCTAssertTrue(field.waitForExistence(timeout: 10))
        field.tap()
        field.typeText(Self.code)
        app.buttons["scan.debugSubmit"].tap()
        XCTAssertTrue(field.waitForNonExistence(timeout: 10))
    }

    @MainActor
    private func locker(_ app: XCUIApplication) -> XCUIElement {
        app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS 'DEMO'")).firstMatch
    }

    /// Scrolls until the element is fully in the window, clear of the tab bar.
    @MainActor
    private func reveal(_ app: XCUIApplication, _ target: XCUIElement) {
        XCTAssertTrue(target.waitForExistence(timeout: 15))
        let window = app.windows.firstMatch.frame
        let bar = app.aegisTabBar
        for _ in 0..<8 {
            settle(app)
            let bottom = bar.exists && bar.isHittable ? bar.frame.minY : window.maxY
            let frame = target.frame
            if frame.minY >= window.minY && frame.maxY <= bottom { break }
            app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.65))
                .press(forDuration: 0.05, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.4)),
                       withVelocity: .slow, thenHoldForDuration: 0.3)
        }
        settle(app)
    }

    @MainActor
    private func settle(_ app: XCUIApplication) {
        _ = app.waitForStillScreen()
    }

    @MainActor
    private func capture(_ app: XCUIApplication, _ name: String) {
        let attachment = XCTAttachment(screenshot: app.screenshot())
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }
}
