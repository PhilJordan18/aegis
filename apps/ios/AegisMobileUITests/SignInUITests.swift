import XCTest

/// Sign-in flows of the real app in French and English. API answers come from
/// the Debug `AEGIS_UI_SCENARIO` hook (no backend); `SignInLiveUITests` covers
/// the real API and Keychain.
final class SignInUITests: XCTestCase {
    override func setUp() {
        continueAfterFailure = false
    }

    struct Language {
        let code: String
        let locale: String
        let texts: [String: String]

        subscript(_ key: String) -> String { texts[key]! }

        static let french = Language(code: "fr", locale: "fr_CA", texts: [
            "submit": "Se connecter", "busy": "Connexion en cours", "role": "Technicien", "account": "Compte",
            "rejected": "Adresse courriel ou mot de passe incorrect.",
            "rateLimited": "Trop de tentatives. Réessayez dans 55 secondes.",
            "rateLimitedLater": "Trop de tentatives. Réessayez plus tard.",
            "signedOut": "Vous êtes déconnecté.", "confirm": "Se déconnecter",
            "cancel": "Annuler", "signOutMessage": "La déconnexion n’annule pas les réservations ou les prêts en cours.",
            "wrongRole": "Accès réservé aux techniciens", "another": "Se connecter avec un autre compte",
            "offline": "Connexion au service impossible",
            "resumeServiceError": "Le service ne répond pas correctement",
            "expired": "Votre session a expiré. Vos réservations et prêts sont conservés.",
            "invalid": "Votre session n’est plus valide. Reconnectez-vous.",
            "unreachable": "Connexion au service impossible. Vérifiez le réseau.",
            "serviceError": "Le service n’a pas pu traiter la connexion. Identifiant de suivi : 5f4bc22e-66a4-48ef-8bf3-6e7184d71c30",
            "emailMissing": "Saisissez votre adresse courriel.", "passwordMissing": "Saisissez votre mot de passe.",
            "emailInvalid": "Saisissez une adresse courriel valide.",
        ])
        static let english = Language(code: "en", locale: "en_CA", texts: [
            "submit": "Sign in", "busy": "Signing in", "role": "Technician", "account": "Account",
            "rejected": "Incorrect email address or password.",
            "rateLimited": "Too many attempts. Try again in 55 seconds.",
            "rateLimitedLater": "Too many attempts. Try again later.",
            "signedOut": "You're signed out.", "confirm": "Sign out",
            "cancel": "Cancel", "signOutMessage": "Signing out does not cancel any current reservations or loans.",
            "wrongRole": "Technicians only", "another": "Sign in with another account",
            "offline": "Can't reach the service",
            "resumeServiceError": "The service isn't responding correctly",
            "expired": "Your session has expired. Your reservations and loans are kept.",
            "invalid": "Your session is no longer valid. Sign in again.",
            "unreachable": "Can't reach the service. Check your network.",
            "serviceError": "The service couldn't process the sign-in. Trace ID: 5f4bc22e-66a4-48ef-8bf3-6e7184d71c30",
            "emailMissing": "Enter your email address.", "passwordMissing": "Enter your password.",
            "emailInvalid": "Enter a valid email address.",
        ])
    }

    // MARK: Nominal

    @MainActor
    func testSignInAndSignOutInFrench() throws {
        try assertSignInAndSignOut(.french)
    }

    @MainActor
    func testSignInAndSignOutInEnglish() throws {
        XCUIDevice.shared.appearance = .dark
        defer { XCUIDevice.shared.appearance = .light }
        try assertSignInAndSignOut(.english)
    }

    @MainActor
    func testDarkAppearancePassesTheAccessibilityAudit() throws {
        XCUIDevice.shared.appearance = .dark
        defer { XCUIDevice.shared.appearance = .light }
        let app = launch(.english, scenario: "login-success")
        XCTAssertTrue(app.textFields["signin.email"].waitForExistence(timeout: 30))
        try audit(app)
        attach(app, "en-signin-dark")
    }

    // MARK: Refusals

    @MainActor
    func testRejectedCredentialsKeepTheAddressInBothLanguages() {
        for language in [Language.french, .english] {
            let app = launch(language, scenario: "login-rejected")
            submit(app, email: "technician@aegis.demo", password: "wrong")
            XCTAssertTrue(app.staticTexts[language["rejected"]].waitForExistence(timeout: 15))
            XCTAssertEqual(app.textFields["signin.email"].value as? String, "technician@aegis.demo")
            attach(app, "\(language.code)-rejected")
        }
    }

    @MainActor
    func testRateLimitShowsTheServerDelayOnceAndLocksSubmission() {
        let app = launch(.french, scenario: "login-rate-limited")
        submit(app, email: "technician@aegis.demo", password: "x")

        XCTAssertTrue(app.staticTexts[Language.french["rateLimited"]].waitForExistence(timeout: 15))
        // The banner may be exposed as a group and its text: one distinct message.
        let delays = app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", "55"))
        XCTAssertEqual(Set(delays.allElementsBoundByIndex.map(\.label)), [Language.french["rateLimited"]])
        XCTAssertFalse(app.buttons["signin.submit"].isEnabled)
        attach(app, "fr-rate-limited")
    }

    @MainActor
    func testRateLimitWithoutAValidDelayDoesNotInventOne() {
        let app = launch(.english, scenario: "login-rate-limited-no-delay")
        submit(app, email: "technician@aegis.demo", password: "x")

        XCTAssertTrue(app.staticTexts[Language.english["rateLimitedLater"]].waitForExistence(timeout: 15))
        XCTAssertTrue(app.buttons["signin.submit"].isEnabled)
    }

    @MainActor
    func testAdministratorAccountIsRefused() {
        let app = launch(.french, scenario: "login-admin")
        submit(app, email: "admin@aegis.demo", password: "x")

        XCTAssertTrue(app.staticTexts[Language.french["wrongRole"]].waitForExistence(timeout: 15))
        XCTAssertTrue(app.staticTexts["admin@aegis.demo"].exists)
        attach(app, "fr-wrong-role")
        app.buttons["wrongRole.another"].tap()
        XCTAssertTrue(app.textFields["signin.email"].waitForExistence(timeout: 10))
    }

    @MainActor
    func testServerErrorShowsOnlyTheTraceId() {
        let app = launch(.english, scenario: "login-server-error")
        submit(app, email: "technician@aegis.demo", password: "x")

        XCTAssertTrue(app.staticTexts[Language.english["serviceError"]].waitForExistence(timeout: 15))
        let serverText = app.descendants(matching: .any).matching(
            NSPredicate(format: "label CONTAINS %@", "NOT SHOWN"))
        XCTAssertEqual(serverText.count, 0)
    }

    @MainActor
    func testUnreachableServiceKeepsBothValues() {
        // Real transport against a closed loopback port.
        let app = launch(.french, scenario: nil, environment: ["AEGIS_API_BASE_URL": "http://127.0.0.1:9/api/v1"])
        submit(app, email: "technician@aegis.demo", password: "kept")

        XCTAssertTrue(app.staticTexts[Language.french["unreachable"]].waitForExistence(timeout: 30))
        XCTAssertEqual(app.textFields["signin.email"].value as? String, "technician@aegis.demo")
    }

    @MainActor
    func testFieldErrorsAppearNextToTheirFields() {
        let app = launch(.english, scenario: "login-success")
        let submitButton = app.buttons["signin.submit"]
        XCTAssertTrue(submitButton.waitForExistence(timeout: 30))
        submitButton.tap()

        let fieldErrors = app.descendants(matching: .any).matching(identifier: "signin.fieldError")
        XCTAssertTrue(fieldErrors.firstMatch.waitForExistence(timeout: 5))
        XCTAssertEqual(Set(fieldErrors.allElementsBoundByIndex.map(\.label)),
                       [Language.english["emailMissing"], Language.english["passwordMissing"]])

        // Submit with the keyboard's Go key; the button may sit under the keyboard.
        let email = app.textFields["signin.email"]
        email.tap()
        email.typeText("technician.aegis.demo\n")
        app.secureTextFields["signin.password"].typeText("\n")
        XCTAssertTrue(app.descendants(matching: .any)
            .matching(NSPredicate(format: "label == %@", Language.english["emailInvalid"])).firstMatch
            .waitForExistence(timeout: 5))
        attach(app, "en-validation")
    }

    // MARK: Busy and resume

    /// Duplicate submissions are proven in `SessionModelTests`; this checks
    /// what the user and VoiceOver perceive while the request is pending.
    @MainActor
    func testBusyStateIsPerceptible() {
        let app = launch(.french, scenario: "login-slow")
        submit(app, email: "technician@aegis.demo", password: "x")

        let busy = app.buttons[Language.french["busy"]]
        XCTAssertTrue(busy.waitForExistence(timeout: 10))
        busy.tap()
        XCTAssertTrue(busy.exists)
        XCTAssertFalse(app.textFields["signin.email"].isEnabled)
        attach(app, "fr-busy")
    }

    @MainActor
    func testOfflineResumeKeepsTheSessionUnverified() {
        for language in [Language.french, .english] {
            let app = launch(language, scenario: "resume-offline")
            XCTAssertTrue(app.staticTexts[language["offline"]].waitForExistence(timeout: 30))
            XCTAssertTrue(app.buttons["resume.retry"].exists)
            XCTAssertFalse(app.descendants(matching: .any)["account.name"].firstMatch.exists)

            app.buttons["resume.signOut"].tap()
            XCTAssertTrue(app.staticTexts[language["signedOut"]].waitForExistence(timeout: 10))
        }
    }

    /// An answer in error is the service's, not the network's (#247).
    @MainActor
    func testServiceErrorAtLaunchDoesNotBlameTheNetwork() {
        for language in [Language.french, .english] {
            let app = launch(language, scenario: "resume-service-error")
            XCTAssertTrue(app.staticTexts[language["resumeServiceError"]].waitForExistence(timeout: 30))
            XCTAssertFalse(app.staticTexts[language["offline"]].exists)
            XCTAssertTrue(app.buttons["resume.retry"].exists)
            XCTAssertFalse(app.descendants(matching: .any)["account.name"].firstMatch.exists)
            attach(app, "\(language.code)-resume-service-error")
        }
    }

    @MainActor
    func testTryAgainChecksTheSessionAgain() {
        let app = launch(.english, scenario: "resume-recovers")
        XCTAssertTrue(app.staticTexts[Language.english["offline"]].waitForExistence(timeout: 30))
        XCTAssertFalse(app.descendants(matching: .any)["account.name"].firstMatch.exists)

        app.buttons["resume.retry"].tap()
        openAccount(app, .english)
    }

    @MainActor
    func testExpiredStoredSessionPrefillsTheAddress() {
        let app = launch(.english, scenario: "resume-expired")
        XCTAssertTrue(app.staticTexts[Language.english["expired"]].waitForExistence(timeout: 30))
        XCTAssertEqual(app.textFields["signin.email"].value as? String, "technician@aegis.demo")
        attach(app, "en-expired")
    }

    @MainActor
    func testRefusedStoredTokenEndsTheSession() {
        let app = launch(.french, scenario: "resume-invalid")
        XCTAssertTrue(app.staticTexts[Language.french["invalid"]].waitForExistence(timeout: 30))
    }

    // MARK: Layout and accessibility

    @MainActor
    func testKeyboardCompactsTheHeader() {
        let app = launch(.french, scenario: "login-success")
        XCTAssertTrue(app.descendants(matching: .any)["brand.signature"].waitForExistence(timeout: 30))

        app.textFields["signin.email"].tap()
        XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 10))
        XCTAssertFalse(app.descendants(matching: .any)["brand.signature"].exists)
        XCTAssertTrue(app.buttons["signin.submit"].isHittable)
        attach(app, "fr-keyboard")
    }

    @MainActor
    func testLargestTextKeepsTheFormReachable() throws {
        let app = launch(.french, scenario: "login-rejected",
                         arguments: ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL"])
        XCTAssertTrue(app.textFields["signin.email"].waitForExistence(timeout: 30))
        XCTAssertFalse(app.descendants(matching: .any)["brand.signature"].exists)

        let submitButton = app.buttons["signin.submit"]
        for _ in 0..<6 where !submitButton.isHittable {
            app.swipeUp()
        }
        XCTAssertTrue(submitButton.isHittable)
        attach(app, "fr-signin-ax")
    }

    // MARK: Helpers

    @MainActor
    private func assertSignInAndSignOut(_ language: Language) throws {
        let app = launch(language, scenario: "login-success")
        XCTAssertTrue(app.textFields["signin.email"].waitForExistence(timeout: 30))
        XCTAssertEqual(app.buttons["signin.submit"].label, language["submit"])
        try audit(app)
        attach(app, "\(language.code)-signin")

        submit(app, email: "technician@aegis.demo", password: "secret")
        // A technician lands on the catalogue; the account is one tab away.
        XCTAssertTrue(app.descendants(matching: .any)["asset.card.MM-001"].firstMatch.waitForExistence(timeout: 15))
        openAccount(app, language)
        XCTAssertTrue(app.descendants(matching: .any)["account.name"].firstMatch.label.contains("Technicien Démo"))
        let role = app.descendants(matching: .any)["account.role"].firstMatch
        XCTAssertTrue(role.label.contains(language["role"]) || (role.value as? String) == language["role"])
        // A scrolling screen whose last rows sit under the tab bar's fade.
        try auditAccountScreen(app)
        attach(app, "\(language.code)-account")

        app.buttons["account.signOut"].tap()
        let alert = app.alerts.firstMatch
        XCTAssertTrue(alert.waitForExistence(timeout: 5))
        XCTAssertTrue(alert.staticTexts[language["signOutMessage"]].exists)
        let cancel = alert.buttons[language["cancel"]]
        XCTAssertTrue(cancel.waitForExistence(timeout: 5))
        XCTAssertTrue(cancel.isHittable)
        XCTAssertEqual(cancel.label, language["cancel"])
        attach(app, "\(language.code)-signout-confirmation")
        cancel.tap()
        XCTAssertFalse(alert.exists)
        XCTAssertTrue(app.buttons["account.signOut"].isHittable)
        XCTAssertFalse(app.textFields["signin.email"].exists)
        app.buttons["account.signOut"].tap()
        let confirm = alert.buttons[language["confirm"]]
        XCTAssertTrue(confirm.waitForExistence(timeout: 5))
        XCTAssertEqual(confirm.label, language["confirm"])
        confirm.tap()
        XCTAssertTrue(app.staticTexts[language["signedOut"]].waitForExistence(timeout: 10))
    }

    @MainActor
    private func openAccount(_ app: XCUIApplication, _ language: Language) {
        let tab = app.aegisTab(language["account"])
        XCTAssertTrue(tab.waitForExistence(timeout: 30))
        tab.tap()
        XCTAssertTrue(app.descendants(matching: .any)["account.name"].firstMatch.waitForExistence(timeout: 10))
    }

    @MainActor
    private func launch(_ language: Language, scenario: String?, arguments: [String] = [],
                        environment: [String: String] = [:]) -> XCUIApplication {
        let app = XCUIApplication()
        app.launchArguments += ["-AppleLanguages", "(\(language.code))", "-AppleLocale", language.locale] + arguments
        app.launchEnvironment.merge(environment) { $1 }
        if let scenario {
            app.launchEnvironment["AEGIS_UI_SCENARIO"] = scenario
        } else {
            app.launchEnvironment["AEGIS_RESET_SESSION"] = "1"
        }
        app.launch()
        return app
    }

    /// Types with the keyboard and submits with its Go key, as a user would.
    @MainActor
    private func submit(_ app: XCUIApplication, email: String, password: String) {
        let emailField = app.textFields["signin.email"]
        XCTAssertTrue(emailField.waitForExistence(timeout: 30))
        emailField.tap()
        emailField.typeText(email + "\n")
        let passwordField = app.secureTextFields["signin.password"]
        XCTAssertTrue(passwordField.waitForExistence(timeout: 5))
        passwordField.typeText(password + "\n")
    }

    /// Xcode's accessibility audit: contrast, element description, hit region,
    /// clipped text, Dynamic Type and traits. One documented exception: the audit
    /// reports native single-line text fields as possibly clipped at larger
    /// sizes, while they grow with Dynamic Type (see the very-large-text test
    /// and capture). A contrast issue is measured by the shared rule
    /// (`measuredContrast`) and fails below its threshold. Every other issue
    /// fails the test.
    @MainActor
    private func audit(_ app: XCUIApplication) throws {
        let window = app.windows.firstMatch.frame
        var visible = window
        let tabBar = app.aegisTabBar
        if tabBar.exists, tabBar.isHittable {
            visible.size.height = max(0, tabBar.frame.minY - BarAwareAudit.fadeHeight - window.minY)
        }
        let findings = AuditRecord()
        try app.performMeasuredAccessibilityAudit(for: .all) { issue in
            let element = issue.element.map { "\($0.elementType) '\($0.label)' id=\($0.identifier) frame=\($0.frame)" }
                ?? "none"
            print("AUDIT ISSUE: \(issue.compactDescription) — \(element) — \(issue.detailedDescription)")
            var note = ""
            let fieldTypes: [XCUIElement.ElementType] = [.textField, .secureTextField]
            let target = issue.element
            let clippedField = issue.auditType == .textClipped
            let tolerated: Bool
            if clippedField, fieldTypes.contains(target?.elementType ?? .any) {
                tolerated = true
            } else if issue.auditType == .contrast {
                // Measured, never trusted nor waived: text on glass over the
                // ambient glow (#267) is judged by the shared rule.
                tolerated = self.measuredContrast(of: target, in: app, visible: visible, window: window,
                                                  findings: findings, note: &note)
            } else {
                tolerated = false
            }
            findings.record(issue, tolerated: tolerated, note: note)
            return true
        }
        findings.report(to: self, areas: ["visible=\(visible)"], acceptedName: "audit-measured-contrast")
    }

    @MainActor
    private func attach(_ app: XCUIApplication, _ name: String) {
        let attachment = XCTAttachment(screenshot: app.screenshot())
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }
}
