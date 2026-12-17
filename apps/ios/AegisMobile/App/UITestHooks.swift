#if DEBUG
import Foundation

/// Debug-only launch hooks for UI tests and captures; compiled out of Release.
///
/// - `AEGIS_UI_SCENARIO`: scripted API answers and an in-memory session store,
///   so every sign-in state can be shown without a backend.
/// - `AEGIS_RESET_SESSION=1`: without a scenario, deletes the Keychain session
///   before launch.
/// - `AEGIS_START_SCREEN=health`: opens the diagnostic screen directly.
/// - `AEGIS_UI_FOCUS=email|password`: focuses a field (keyboard captures).
/// - `AEGIS_START_TAB=account|activity`: opens that tab once signed in.
///
/// Catalogue answers come from `UITestCatalogFixtures`: fictional data for UI
/// tests and captures only, never a fallback of the real app.
struct UITestHooks {
    let environment: [String: String]

    @MainActor
    func apply(transport: inout any HTTPTransport, store: inout any SessionStore,
               startScreen: inout AppDependencies.StartScreen, focus: inout SessionModel.Field?,
               tab: inout SignedInView.Tab) {
        if let name = environment["AEGIS_UI_SCENARIO"], let scenario = UITestScenario(rawValue: name) {
            transport = ScenarioTransport(scenario: scenario)
            store = InMemorySessionStore(scenario.storedSession)
        } else if environment["AEGIS_RESET_SESSION"] == "1" {
            try? store.delete()
        }
        if environment["AEGIS_START_SCREEN"] == "health" {
            startScreen = .health
        }
        switch environment["AEGIS_START_TAB"] {
        case "account": tab = .account
        case "activity": tab = .activity
        default: break
        }
        switch environment["AEGIS_UI_FOCUS"] {
        case "email": focus = .email
        case "password": focus = .password
        default: break
        }
    }
}

enum UITestScenario: String {
    case loginSuccess = "login-success"
    case loginRejected = "login-rejected"
    case loginRateLimited = "login-rate-limited"
    case loginRateLimitedNoDelay = "login-rate-limited-no-delay"
    case loginAdmin = "login-admin"
    case loginServerError = "login-server-error"
    case loginSlow = "login-slow"
    case resumeSlow = "resume-slow"
    case resumeOffline = "resume-offline"
    /// Unreachable on the first check, accepted on Try again.
    case resumeRecovers = "resume-recovers"
    case resumeExpired = "resume-expired"
    case resumeInvalid = "resume-invalid"
    /// The launch check is answered by a 503: the service, not the network.
    case resumeServiceError = "resume-service-error"
    case signedIn = "signed-in"
    /// Signed in on the catalogue fixtures; detail reads succeed.
    case catalog = "catalog"
    /// Signed in on an empty catalogue.
    case catalogEmpty = "catalog-empty"
    /// Signed in on 25 ready assets: two pages of 20.
    case catalogPages = "catalog-pages"
    /// The first list read succeeds, the second is offline, later ones succeed.
    case catalogOffline = "catalog-offline"
    /// List reads succeed; every asset read is offline.
    case catalogDetailOffline = "catalog-detail-offline"
    /// List reads succeed; every asset read answers 404 ASSET_NOT_FOUND.
    case catalogDetailGone = "catalog-detail-gone"
    /// Every signed-in scenario answers like `dev` today unless it says
    /// otherwise: no reservation, `GET /me/loan` and the locker status route
    /// missing (404 RESOURCE_NOT_FOUND), and every reservation refused 422
    /// ASSET_NOT_READY with UNKNOWN_PHYSICAL_STATE until PHY-02.
    /// Reservations are created, then cancelled.
    case reservation = "reservation"
    /// The production refusal, named for the tests.
    case reservationRefused = "reservation-refused"
    /// The first creation is lost on the network; a retry with the same key
    /// creates it, a new key is refused 409 ASSET_ALREADY_RESERVED.
    case reservationOffline = "reservation-offline"
    /// The locker status says closed until tomorrow.
    case reservationClosed = "reservation-closed"
    /// An active reservation listing CHECKOUT and CANCEL; no loan.
    case activityReserved = "activity-reserved"
    /// As above, but cancelling is refused 409 RESERVATION_NOT_CANCELLABLE
    /// and the reservation is then read without actions.
    case activityNotCancellable = "activity-not-cancellable"
    /// No reservation; an overdue loan.
    case activityLoan = "activity-loan"
    /// An active reservation; the first loan read fails 503, later ones
    /// answer 404 ACTIVE_LOAN_NOT_FOUND.
    case activityLoanUnavailable = "activity-loan-unavailable"
    /// An active reservation listing CHECKOUT and CANCEL. Preparing answers
    /// 202 with the code displayed; the fictional code of
    /// `UITestActivityFixtures` is authorized; each later read moves one state
    /// forward until CONFIRMED, then the reservation is fulfilled and a loan
    /// without actions opens.
    case checkout = "checkout"
    /// As `checkout`, but the first proof is refused 403 LOCAL_PROOF_INVALID.
    case checkoutRefused = "checkout-refused"
    /// Preparing answers 503 LOCKER_OFFLINE; the reservation still lists
    /// CHECKOUT and CANCEL.
    case checkoutOffline = "checkout-offline"
    /// After the authorization the operation reads EXPIRED; the reservation
    /// then lists CHECKOUT only, and a new preparation opens a new operation.
    case checkoutExpired = "checkout-expired"
    /// After the authorization every operation read is lost on the network.
    case checkoutNetworkLost = "checkout-network-lost"
    /// After the authorization every operation read is answered by a 503.
    case checkoutServiceError = "checkout-service-error"
    /// A relaunch during a checkout: the reservation points to an operation
    /// in COMMAND_SENT, which stays there.
    case checkoutResume = "checkout-resume"
    /// No reservation; an open loan listing RETURN. Returning answers 202 with
    /// the code displayed; the fictional code is authorized, the loan reads
    /// RETURN_PENDING, and each later read moves one state forward until
    /// CONFIRMED, after which no loan is open.
    case returnLoan = "return"
    /// Returning answers 409 LOAN_NOT_RETURNABLE; the loan is then read
    /// without actions.
    case returnRefused = "return-refused"
    /// A relaunch during a return: the loan is RETURN_PENDING and points to an
    /// operation in COMMAND_SENT, which stays there.
    case returnResume = "return-resume"
    /// Signed in. A password change whose current password is the fictional
    /// `UITestScenario.currentPassword` answers 204; any other is refused
    /// 400 PASSWORD_CURRENT_INVALID.
    case password = "password"
    /// Signed in. The password change is sent and its answer is lost.
    case passwordLost = "password-lost"
    /// No current activity; past reservations and loans in the history (§29).
    case history = "history"
    /// No current activity and an empty history.
    case historyEmpty = "history-empty"
    /// As `history`, but the first history read of each list is offline.
    case historyOffline = "history-offline"

    var isHistory: Bool { [.history, .historyEmpty, .historyOffline].contains(self) }

    /// Served by the fake server of the guided operations.
    var isCheckout: Bool {
        [.checkout, .checkoutRefused, .checkoutOffline, .checkoutExpired, .checkoutNetworkLost, .checkoutServiceError, .checkoutResume]
            .contains(self) || isReturn
    }

    var isReturn: Bool { [.returnLoan, .returnRefused, .returnResume].contains(self) }

    var storedSession: StoredSession? {
        switch self {
        case .resumeSlow, .resumeOffline, .resumeRecovers, .resumeInvalid, .resumeServiceError, .signedIn,
             .catalog, .catalogEmpty, .catalogPages, .catalogOffline, .catalogDetailOffline, .catalogDetailGone,
             .reservation, .reservationRefused, .reservationOffline, .reservationClosed,
             .activityReserved, .activityNotCancellable, .activityLoan, .activityLoanUnavailable, .checkout,
             .checkoutRefused, .checkoutOffline, .checkoutExpired, .checkoutNetworkLost, .checkoutServiceError, .checkoutResume,
             .returnLoan, .returnRefused, .returnResume, .password, .passwordLost,
             .history, .historyEmpty, .historyOffline:
            StoredSession(accessToken: "scenario-token", expiresAt: .now + 3600, email: Self.technicianEmail)
        case .resumeExpired:
            StoredSession(accessToken: "scenario-token", expiresAt: .now - 60, email: Self.technicianEmail)
        default:
            nil
        }
    }

    static let technicianEmail = "technician@aegis.demo"
    /// FICTIONAL, for the password scenarios only; no account has it.
    static let currentPassword = "fictional-current-pass"
    static let technician = #"{"id":"75acc15f-fc23-45d9-857d-b543694e4fc2","displayName":"Technicien Démo","email":"technician@aegis.demo","role":"TECHNICIAN","maximumAccessLevel":"STANDARD"}"#
    static let admin = #"{"id":"0d6f7f6e-2d3c-4a59-9a0b-4b3c2f1e0a11","displayName":"Admin Démo","email":"admin@aegis.demo","role":"ADMIN","maximumAccessLevel":"RESTRICTED"}"#
}

/// Scripted answers by route; any other route is unreachable.
struct ScenarioTransport: HTTPTransport {
    let scenario: UITestScenario
    private let profileChecks = Counter()
    private let listReads = Counter()
    private let loanReads = Counter()
    private let reservationHistoryReads = Counter()
    private let loanHistoryReads = Counter()
    private let activity: ActivityState
    private let checkoutServer = CheckoutServer()

    init(scenario: UITestScenario) {
        self.scenario = scenario
        let seeded = [UITestScenario.activityReserved, .activityNotCancellable, .activityLoanUnavailable]
            .contains(scenario)
        activity = ActivityState(seeded ? UITestActivityFixtures.reservation(
            until: UITestActivityFixtures.instant(.now + 2 * 3600)) : nil)
    }

    /// The reservation the fake server holds, and the keys it received.
    private final class ActivityState: @unchecked Sendable {
        private let lock = NSLock()
        private var reservation: String?
        private var keys: [String?] = []

        init(_ reservation: String?) {
            self.reservation = reservation
        }

        var current: String? {
            get { lock.withLock { reservation } }
            set { lock.withLock { reservation = newValue } }
        }

        /// Records a creation key; returns the attempt number and whether
        /// the key repeats the first one.
        func attempt(_ key: String?) -> (number: Int, repeatsFirst: Bool) {
            lock.withLock {
                keys.append(key)
                return (keys.count, keys.count > 1 && key != nil && key == keys[0])
            }
        }
    }

    private final class Counter: @unchecked Sendable {
        private let lock = NSLock()
        private var value = 0
        func next() -> Int { lock.withLock { value += 1; return value } }
    }

    func data(for request: URLRequest) async throws -> (Data, URLResponse) {
        let path = request.url?.path() ?? ""
        if path.hasSuffix("/auth/login") { return try await login(request) }
        if path.hasSuffix("/auth/me") { return try await me(request) }
        if path.hasSuffix("/auth/password") { return try password(request) }
        if path.hasSuffix("/assets") { return try assets(request) }
        if path.contains("/assets/") { return try asset(request) }
        if path.hasSuffix("/me/reservations") || path.hasSuffix("/me/loans") { return try history(request, path: path) }
        if scenario.isCheckout { return try checkout(request, path: path) }
        guard [.reservation, .reservationRefused, .reservationOffline, .reservationClosed, .activityReserved,
               .activityNotCancellable, .activityLoan, .activityLoanUnavailable, .catalog, .catalogEmpty,
               .catalogPages, .catalogOffline, .catalogDetailOffline, .catalogDetailGone].contains(scenario)
                || scenario.isHistory else {
            throw URLError(.cannotConnectToHost)
        }
        guard request.value(forHTTPHeaderField: "Authorization") == "Bearer scenario-token" else {
            return problem(request, 401, "AUTH_TOKEN_INVALID")
        }
        if path.hasSuffix("/me/reservation") { return currentReservation(request) }
        if path.hasSuffix("/me/loan") { return currentLoan(request) }
        if path.hasSuffix("/cancel") { return cancel(request) }
        if path.hasSuffix("/reservations") { return try reserve(request) }
        if path.hasSuffix("/status"), path.contains("/lockers/") { return lockerStatus(request) }
        throw URLError(.cannotConnectToHost)
    }

    private func login(_ request: URLRequest) async throws -> (Data, URLResponse) {
        let expiresAt = (Date.now + 3600).formatted(.iso8601)
        func success(_ user: String) -> String {
            #"{"accessToken":"scenario-token","tokenType":"Bearer","expiresIn":3600,"expiresAt":"\#(expiresAt)","user":\#(user)}"#
        }
        switch scenario {
        case .loginSuccess:
            return response(request, 200, success(UITestScenario.technician))
        case .loginAdmin:
            return response(request, 200, success(UITestScenario.admin))
        case .loginRejected:
            return problem(request, 401, "AUTH_INVALID_CREDENTIALS")
        case .loginRateLimited:
            return problem(request, 429, "RATE_LIMITED", headers: ["Retry-After": "55"])
        case .loginRateLimitedNoDelay:
            return problem(request, 429, "RATE_LIMITED")
        case .loginServerError:
            return problem(request, 503, "INTERNAL_ERROR")
        case .loginSlow:
            try await Task.sleep(for: .seconds(3600))
            throw URLError(.timedOut)
        default:
            throw URLError(.cannotConnectToHost)
        }
    }

    private func me(_ request: URLRequest) async throws -> (Data, URLResponse) {
        switch scenario {
        case .resumeSlow:
            try await Task.sleep(for: .seconds(3600))
            throw URLError(.timedOut)
        case .signedIn, .loginSuccess, .catalog, .catalogEmpty, .catalogPages, .catalogOffline, .catalogDetailOffline,
             .catalogDetailGone, .reservation, .reservationRefused, .reservationOffline, .reservationClosed,
             .activityReserved, .activityNotCancellable, .activityLoan, .activityLoanUnavailable, .checkout,
             .checkoutRefused, .checkoutOffline, .checkoutExpired, .checkoutNetworkLost, .checkoutServiceError, .checkoutResume,
             .returnLoan, .returnRefused, .returnResume, .password, .passwordLost,
             .history, .historyEmpty, .historyOffline:
            return response(request, 200, UITestScenario.technician)
        case .resumeRecovers where profileChecks.next() > 1:
            return response(request, 200, UITestScenario.technician)
        case .resumeInvalid:
            return problem(request, 401, "AUTH_TOKEN_INVALID")
        case .resumeServiceError:
            return problem(request, 503, "INTERNAL_ERROR")
        default:
            throw URLError(.notConnectedToInternet)
        }
    }

    private func assets(_ request: URLRequest) throws -> (Data, URLResponse) {
        guard request.value(forHTTPHeaderField: "Authorization") == "Bearer scenario-token" else {
            return problem(request, 401, "AUTH_TOKEN_INVALID")
        }
        // The filter counts read one-item pages; they are not list reads.
        let isCount = URLComponents(url: request.url!, resolvingAgainstBaseURL: false)?.queryItems?
            .contains { $0.name == "size" && $0.value == "1" } == true
        if scenario == .catalogOffline, !isCount, listReads.next() == 2 {
            throw URLError(.notConnectedToInternet)
        }
        let items = switch scenario {
        case .catalogEmpty: [UITestCatalogFixtures.Item]()
        case .catalogPages: UITestCatalogFixtures.paged
        default: UITestCatalogFixtures.items
        }
        return response(request, 200, UITestCatalogFixtures.page(for: request.url!, items: items))
    }

    private func asset(_ request: URLRequest) throws -> (Data, URLResponse) {
        guard request.value(forHTTPHeaderField: "Authorization") == "Bearer scenario-token" else {
            return problem(request, 401, "AUTH_TOKEN_INVALID")
        }
        switch scenario {
        case .catalogDetailOffline:
            throw URLError(.notConnectedToInternet)
        case .catalogDetailGone:
            return problem(request, 404, "ASSET_NOT_FOUND")
        default:
            guard let body = UITestCatalogFixtures.item(id: request.url!.lastPathComponent) else {
                return problem(request, 404, "ASSET_NOT_FOUND")
            }
            return response(request, 200, body)
        }
    }

    private func currentReservation(_ request: URLRequest) -> (Data, URLResponse) {
        guard let reservation = activity.current else { return problem(request, 404, "ACTIVE_RESERVATION_NOT_FOUND") }
        return response(request, 200, reservation)
    }

    private func currentLoan(_ request: URLRequest) -> (Data, URLResponse) {
        switch scenario {
        case .activityLoan: response(request, 200, UITestActivityFixtures.overdueLoan())
        case .activityLoanUnavailable where loanReads.next() == 1: problem(request, 503, "INTERNAL_ERROR")
        case .activityLoanUnavailable: problem(request, 404, "ACTIVE_LOAN_NOT_FOUND")
        case .activityReserved, .activityNotCancellable, .history, .historyEmpty, .historyOffline:
            problem(request, 404, "ACTIVE_LOAN_NOT_FOUND")
        default: problem(request, 404, "RESOURCE_NOT_FOUND")
        }
    }

    private func reserve(_ request: URLRequest) throws -> (Data, URLResponse) {
        let body = request.httpBody.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: String] }
        let until = body?["reservedUntil"] ?? UITestActivityFixtures.instant(.now + 3600)
        switch scenario {
        case .reservation:
            break
        case .reservationOffline:
            let attempt = activity.attempt(request.value(forHTTPHeaderField: "Idempotency-Key"))
            if attempt.number == 1 { throw URLError(.networkConnectionLost) }
            guard attempt.repeatsFirst else { return problem(request, 409, "ASSET_ALREADY_RESERVED") }
        default:
            return problem(request, 422, "ASSET_NOT_READY", extra: #","reasons":["UNKNOWN_PHYSICAL_STATE"]"#)
        }
        let reservation = UITestActivityFixtures.reservation(until: until)
        activity.current = reservation
        return response(request, 201, reservation,
                        headers: ["Location": "/api/v1/reservations/\(UITestActivityFixtures.reservationId)"])
    }

    private func cancel(_ request: URLRequest) -> (Data, URLResponse) {
        guard let reservation = activity.current else { return problem(request, 404, "RESOURCE_NOT_FOUND") }
        if scenario == .activityNotCancellable {
            activity.current = reservation.replacingOccurrences(
                of: #""availableActions":["CHECKOUT","CANCEL"]"#, with: #""availableActions":[]"#)
            return problem(request, 409, "RESERVATION_NOT_CANCELLABLE")
        }
        activity.current = nil
        let cancelled = reservation
            .replacingOccurrences(of: #""status":"ACTIVE""#, with: #""status":"CANCELLED""#)
            .replacingOccurrences(of: #""availableActions":["CHECKOUT","CANCEL"]"#, with: #""availableActions":[]"#)
        return response(request, 200, cancelled)
    }

    private func lockerStatus(_ request: URLRequest) -> (Data, URLResponse) {
        guard scenario == .reservationClosed else { return problem(request, 404, "RESOURCE_NOT_FOUND") }
        return response(request, 200, UITestActivityFixtures.closedLocker(nextOpensAt: .now + 15 * 3600))
    }

    /// The fake server of the checkout scenarios: it holds one operation and
    /// moves it only on the requests a real server would act on.
    private final class CheckoutServer: @unchecked Sendable {
        enum Stage: Equatable {
            case reserved
            case awaitingProof(operationId: String)
            /// Index in `progression` of the last state read.
            case authorized(operationId: String, at: Date, step: Int)
            case expired(operationId: String, at: Date)
            case confirmed
            /// The return was refused; the loan no longer lists RETURN.
            case refused
        }

        static let progression = ["AUTHORIZED", "COMMAND_SENT", "COMMAND_ACKNOWLEDGED", "DOOR_OPENED",
                                  "OBSERVATION_RECEIVED", "CONFIRMED"]

        private let lock = NSLock()
        private var _stage: Stage?
        private var refusals = 0
        private var preparations = 0

        func stage(_ scenario: UITestScenario) -> Stage {
            lock.withLock {
                if let _stage { return _stage }
                let initial: Stage = scenario == .checkoutResume || scenario == .returnResume
                    ? .authorized(operationId: UITestActivityFixtures.operationId, at: .now - 10, step: 1)
                    : .reserved
                _stage = initial
                return initial
            }
        }

        func set(_ stage: Stage) { lock.withLock { _stage = stage } }

        func nextPreparation() -> Int { lock.withLock { preparations += 1; return preparations } }

        /// True the first time only.
        func refuseOnce() -> Bool { lock.withLock { refusals += 1; return refusals == 1 } }
    }

    private func checkout(_ request: URLRequest, path: String) throws -> (Data, URLResponse) {
        guard request.value(forHTTPHeaderField: "Authorization") == "Bearer scenario-token" else {
            return problem(request, 401, "AUTH_TOKEN_INVALID")
        }
        let until = UITestActivityFixtures.instant(.now + 2 * 3600)
        let server = checkoutServer
        let stage = server.stage(scenario)
        let fixtures = UITestActivityFixtures.self
        let type = scenario.isReturn ? "RETURN" : "CHECKOUT"

        if scenario.isReturn, path.hasSuffix("/me/reservation") {
            return problem(request, 404, "ACTIVE_RESERVATION_NOT_FOUND")
        }
        if scenario.isReturn, path.hasSuffix("/me/loan") {
            switch stage {
            case .reserved:
                return response(request, 200, fixtures.openLoan(actions: ["RETURN"]))
            case .refused:
                return response(request, 200, fixtures.openLoan(actions: []))
            case let .awaitingProof(id):
                return response(request, 200, fixtures.openLoan(actions: [], currentOperationId: id))
            case let .authorized(id, _, _), let .expired(id, _):
                return response(request, 200, fixtures.openLoan(status: "RETURN_PENDING", actions: [],
                                                                currentOperationId: id))
            case .confirmed:
                return problem(request, 404, "ACTIVE_LOAN_NOT_FOUND")
            }
        }
        if scenario.isReturn, path.hasSuffix("/return"), path.contains("/loans/") {
            guard request.value(forHTTPHeaderField: "Idempotency-Key") != nil else {
                return problem(request, 400, "IDEMPOTENCY_KEY_REQUIRED")
            }
            guard stage == .reserved else { return problem(request, 409, "LOCKER_OPERATION_IN_PROGRESS") }
            if scenario == .returnRefused {
                server.set(.refused)
                return problem(request, 409, "LOAN_NOT_RETURNABLE")
            }
            let id = fixtures.operationId
            server.set(.awaitingProof(operationId: id))
            return response(request, 202, fixtures.operation(id: id, type: type, status: "AWAITING_LOCAL_PROOF",
                                                             requiredAction: "SCAN_HUB_QR"),
                            headers: ["Location": "/api/v1/locker-operations/\(id)", "Retry-After": "1"])
        }

        if path.hasSuffix("/me/reservation") {
            switch stage {
            case .reserved:
                return response(request, 200, fixtures.reservation(until: until))
            case let .awaitingProof(id):
                return response(request, 200, fixtures.reservation(until: until, actions: ["CANCEL"],
                                                                   currentOperationId: id))
            case let .authorized(id, _, _):
                return response(request, 200, fixtures.reservation(until: until, actions: [], currentOperationId: id))
            case let .expired(id, _):
                return response(request, 200, fixtures.reservation(until: until, actions: ["CHECKOUT"],
                                                                   currentOperationId: id))
            case .confirmed, .refused:
                return problem(request, 404, "ACTIVE_RESERVATION_NOT_FOUND")
            }
        }
        if path.hasSuffix("/me/loan") {
            if stage == .confirmed { return response(request, 200, fixtures.checkedOutLoan()) }
            return problem(request, 404, "ACTIVE_LOAN_NOT_FOUND")
        }
        if path.hasSuffix("/checkout") {
            guard request.value(forHTTPHeaderField: "Idempotency-Key") != nil else {
                return problem(request, 400, "IDEMPOTENCY_KEY_REQUIRED")
            }
            if scenario == .checkoutOffline { return problem(request, 503, "LOCKER_OFFLINE") }
            switch stage {
            case .reserved, .expired:
                let id = server.nextPreparation() == 1 ? fixtures.operationId : fixtures.retryOperationId
                server.set(.awaitingProof(operationId: id))
                return response(request, 202, fixtures.operation(id: id, type: type, status: "AWAITING_LOCAL_PROOF",
                                                                 requiredAction: "SCAN_HUB_QR"),
                                headers: ["Location": "/api/v1/locker-operations/\(id)", "Retry-After": "1"])
            default:
                return problem(request, 409, "LOCKER_OPERATION_IN_PROGRESS")
            }
        }
        if path.hasSuffix("/authorize-local") {
            let body = request.httpBody.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: String] }
            guard case let .awaitingProof(id) = stage, path.contains(id) else {
                return problem(request, 409, "LOCAL_PROOF_ALREADY_USED")
            }
            guard body?["challengeId"] == fixtures.challengeId, body?["token"] == fixtures.token else {
                return problem(request, 403, "LOCAL_PROOF_INVALID")
            }
            if scenario == .checkoutRefused, server.refuseOnce() {
                return problem(request, 403, "LOCAL_PROOF_INVALID")
            }
            let now = Date.now
            server.set(.authorized(operationId: id, at: now, step: 0))
            return response(request, 202, fixtures.operation(id: id, type: type, status: "AUTHORIZED", requiredAction: "WAIT",
                                                             authorized: now))
        }
        if path.contains("/locker-operations/") {
            switch stage {
            case let .awaitingProof(id) where path.hasSuffix(id):
                return response(request, 200, fixtures.operation(id: id, type: type, status: "AWAITING_LOCAL_PROOF",
                                                                 requiredAction: "SCAN_HUB_QR"),
                                headers: ["Retry-After": "1"])
            case let .authorized(id, at, step) where path.hasSuffix(id):
                if scenario == .checkoutNetworkLost { throw URLError(.notConnectedToInternet) }
                if scenario == .checkoutServiceError { return problem(request, 503, "INTERNAL_ERROR") }
                if scenario == .checkoutExpired {
                    let end = Date.now
                    server.set(.expired(operationId: id, at: end))
                    return response(request, 200, fixtures.operation(id: id, type: type, status: "EXPIRED", requiredAction: "NONE",
                                                                     authorized: at, terminal: end))
                }
                if scenario == .checkoutResume || scenario == .returnResume {
                    return response(request, 200, fixtures.operation(id: id, type: type, status: "COMMAND_SENT",
                                                                     requiredAction: "WAIT", authorized: at),
                                    headers: ["Retry-After": "1"])
                }
                let next = min(step + 1, CheckoutServer.progression.count - 1)
                let status = CheckoutServer.progression[next]
                if status == "CONFIRMED" {
                    server.set(.confirmed)
                    return response(request, 200, fixtures.operation(id: id, type: type, status: status, requiredAction: "NONE",
                                                                     authorized: at, terminal: .now))
                }
                server.set(.authorized(operationId: id, at: at, step: next))
                return response(request, 200, fixtures.operation(id: id, type: type, status: status, requiredAction: "WAIT",
                                                                 authorized: at),
                                headers: ["Retry-After": "1"])
            case let .expired(id, at) where path.hasSuffix(id):
                return response(request, 200, fixtures.operation(id: id, type: type, status: "EXPIRED", requiredAction: "NONE",
                                                                 authorized: at - 120, terminal: at))
            default:
                return problem(request, 404, "RESOURCE_NOT_FOUND")
            }
        }
        if path.hasSuffix("/status"), path.contains("/lockers/") { return problem(request, 404, "RESOURCE_NOT_FOUND") }
        throw URLError(.cannotConnectToHost)
    }

    /// §10.7. The body is checked for exactly its two fields.
    private func password(_ request: URLRequest) throws -> (Data, URLResponse) {
        guard [.password, .passwordLost].contains(scenario) else { throw URLError(.cannotConnectToHost) }
        guard request.value(forHTTPHeaderField: "Authorization") == "Bearer scenario-token" else {
            return problem(request, 401, "AUTH_TOKEN_INVALID")
        }
        let body = request.httpBody.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: String] }
        guard let body, Set(body.keys) == ["currentPassword", "newPassword"],
              request.value(forHTTPHeaderField: "Idempotency-Key") == nil else {
            return problem(request, 400, "VALIDATION_ERROR")
        }
        if scenario == .passwordLost { throw URLError(.timedOut) }
        guard body["currentPassword"] == UITestScenario.currentPassword else {
            return problem(request, 400, "PASSWORD_CURRENT_INVALID")
        }
        return response(request, 204, "")
    }

    /// §29. Scenarios other than the history ones answer an empty history.
    /// The history scenarios have no current reservation or loan.
    private func history(_ request: URLRequest, path: String) throws -> (Data, URLResponse) {
        guard request.value(forHTTPHeaderField: "Authorization") == "Bearer scenario-token" else {
            return problem(request, 401, "AUTH_TOKEN_INVALID")
        }
        let loans = path.hasSuffix("/me/loans")
        if scenario == .historyOffline, (loans ? loanHistoryReads : reservationHistoryReads).next() == 1 {
            throw URLError(.notConnectedToInternet)
        }
        let records = switch scenario {
        case .history, .historyOffline:
            loans ? UITestActivityFixtures.loanHistory() : UITestActivityFixtures.reservationHistory()
        default:
            [String]()
        }
        return response(request, 200, UITestActivityFixtures.historyPage(records, for: request.url!))
    }

    private func problem(_ request: URLRequest, _ status: Int, _ code: String,
                         headers: [String: String] = [:], extra: String = "") -> (Data, URLResponse) {
        // Distinctive server text, which the app must never display.
        let body = #"{"type":"https://aegis.local/problems/scenario","title":"SERVER TITLE NOT SHOWN","status":\#(status),"code":"\#(code)","detail":"SERVER DETAIL NOT SHOWN","instance":"/","traceId":"5f4bc22e-66a4-48ef-8bf3-6e7184d71c30","timestamp":"2026-10-21T12:00:00Z"\#(extra)}"#
        return response(request, status, body, contentType: "application/problem+json", headers: headers)
    }

    private func response(_ request: URLRequest, _ status: Int, _ body: String,
                          contentType: String = "application/json",
                          headers: [String: String] = [:]) -> (Data, URLResponse) {
        var fields = headers
        fields["Content-Type"] = contentType
        let response = HTTPURLResponse(url: request.url!, statusCode: status, httpVersion: "HTTP/1.1",
                                       headerFields: fields)!
        return (Data(body.utf8), response)
    }
}
#endif
