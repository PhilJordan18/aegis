import Foundation
import Testing
@testable import AegisMobile

/// What the guided operation shows for each state received (handoff
/// `mobile-parcours` §7.3, `sections.md` §1.4). Only `CONFIRMED` is a success,
/// and nothing but a server state moves the step.
struct OperationStepTests {
    private func step(_ operation: LockerOperationView?, kind: OperationStep.Kind = .checkout,
                      interrupted: Bool = false) -> OperationStep {
        OperationStep(operation, kind: kind, compartment: "A1", assetName: "Multimètre 1", interrupted: interrupted)
    }

    private static let deadline = "2026-09-16T14:33:00Z"

    @Test(arguments: [
        ("REQUESTED", "WAIT", 1), ("AWAITING_LOCAL_PROOF", "SCAN_HUB_QR", 2), ("AUTHORIZED", "WAIT", 3),
        ("COMMAND_SENT", "WAIT", 4), ("COMMAND_ACKNOWLEDGED", "WAIT", 4), ("DOOR_OPENED", "WAIT", 5),
        ("OBSERVATION_RECEIVED", "WAIT", 6),
    ])
    func eachStateInProgressHasItsPhaseAndIsNeverAnEnd(status: String, action: String, phase: Int) {
        let step = step(OperationFixtures.view(status: status, requiredAction: action))
        #expect(step.phase == phase)
        #expect(step.tone == .progress)
        #expect(step.ending == nil)
        #expect(step.title != String(localized: "Retrait confirmé"))
    }

    @Test func onlyConfirmedIsASuccess() {
        let confirmed = step(OperationFixtures.confirmed)
        #expect(confirmed.ending == .confirmed)
        #expect(confirmed.tone == .success)
        #expect(confirmed.phase == 7)
        #expect(confirmed.title == String(localized: "Retrait confirmé"))
        #expect(step(OperationFixtures.confirmed, kind: .return).title == String(localized: "Retour confirmé"))
    }

    /// The confirmation names the asset and the cell the server confirmed (#247).
    @Test func aConfirmationSummarisesWhatTheServiceConfirmed() {
        let asset = "Multimètre 1", cell = "A1"
        #expect(step(OperationFixtures.confirmed).instruction
                == String(localized: "Le service a confirmé le retrait de «\u{00A0}\(asset)\u{00A0}» de la cellule \(cell)."))
        #expect(step(OperationFixtures.confirmed, kind: .return).instruction
                == String(localized: "Le service a confirmé le dépôt de «\u{00A0}\(asset)\u{00A0}» dans la cellule \(cell)."))
        #expect(step(OperationFixtures.confirmed).instruction?.contains(asset) == true)
        #expect(step(OperationFixtures.confirmed).instruction?.contains(cell) == true)
    }

    @Test(arguments: [("EXPIRED", OperationStep.Ending.expired), ("FAILED", .failed), ("ANOMALY", .anomaly)])
    func otherEndsAreFailuresWithTheirOwnAction(status: String, ending: OperationStep.Ending) {
        let step = step(OperationFixtures.view(status: status, requiredAction: "NONE",
                                               terminalAt: "2026-09-16T14:33:00Z"))
        #expect(step.ending == ending)
        #expect(step.tone == .failure)
        #expect(step.deadline == nil)
        #expect(!step.canScan)
    }

    private static let authorizedAt = "2026-09-16T14:31:10Z"
    private static let commandSentAt = "2026-09-16T14:31:11Z"
    private static let acknowledgedAt = "2026-09-16T14:31:12Z"
    private static let doorOpenedAt = "2026-09-16T14:31:14Z"

    /// A stopped operation marks the phase its recorded evidence reached, never
    /// a later one: an authorization that expired before any command (doc 05
    /// §5.5) does not tick « Commande » or point at the door.
    @Test(arguments: [
        (nil, nil, nil, 2), (authorizedAt, nil, nil, 3), (authorizedAt, commandSentAt, nil, 4),
        (authorizedAt, commandSentAt, acknowledgedAt, 5),
    ] as [(String?, String?, String?, Int)])
    func anExpiryMarksThePhaseItsEvidenceReached(authorized: String?, sent: String?, acknowledged: String?,
                                                 phase: Int) {
        let step = step(OperationFixtures.view(status: "EXPIRED", requiredAction: "NONE", terminalAt: Self.deadline,
                                               authorizedAt: authorized, commandSentAt: sent,
                                               acknowledgedAt: acknowledged))
        #expect(step.phase == phase)
        #expect(step.title == String(localized: "Délai dépassé"))
    }

    /// The expired instruction names the return in English (its own key).
    @Test func anExpiredReturnHasItsOwnInstruction() {
        let expired = OperationFixtures.view(status: "EXPIRED", requiredAction: "NONE", terminalAt: Self.deadline)
        #expect(step(expired, kind: .return).instruction
                == String(localized: "operation.expired.return",
                          defaultValue: "Aucune porte n’a été ouverte. Recommencez la préparation."))
    }

    /// `FAILED` never involves the door (doc 05 §5.4), so it stops at
    /// « Commande » at the latest.
    @Test(arguments: [
        (nil, nil, nil, 2), (authorizedAt, nil, nil, 3), (authorizedAt, commandSentAt, nil, 4),
        (authorizedAt, commandSentAt, acknowledgedAt, 4),
    ] as [(String?, String?, String?, Int)])
    func aFailureMarksThePhaseItsEvidenceReached(authorized: String?, sent: String?, acknowledged: String?,
                                                 phase: Int) {
        let step = step(OperationFixtures.view(status: "FAILED", requiredAction: "NONE", terminalAt: Self.deadline,
                                               authorizedAt: authorized, commandSentAt: sent,
                                               acknowledgedAt: acknowledged))
        #expect(step.phase == phase)
    }

    /// Whether a new attempt exists is the server's answer (`availableActions`),
    /// for example none once the reservation was cancelled: `FAILED` promises none.
    @Test func aFailurePromisesNoNewAttempt() {
        let step = step(OperationFixtures.view(status: "FAILED", requiredAction: "NONE", terminalAt: Self.deadline,
                                               failureReason: "RESERVATION_CANCELLED"))
        #expect(step.title == String(localized: "Opération arrêtée sans ouverture"))
        #expect(step.instruction
                == String(localized: "Consultez votre activité pour savoir si une nouvelle tentative est possible."))
    }

    /// §8.5: a status this version does not know implies no progress, success
    /// or physical action, whether or not the server ended it.
    @Test(arguments: [nil, "2026-09-16T14:33:00Z"])
    func anUnknownStatusClaimsNothing(terminalAt: String?) {
        let step = step(OperationFixtures.view(status: "TELEPORTED", requiredAction: "WAIT", terminalAt: terminalAt))
        #expect(step.phase == 0)
        #expect(step.tone == .neutral)
        #expect(step.ending == (terminalAt == nil ? nil : .unrecognized))
        #expect(step.title == String(localized: "État indisponible"))
        #expect(step.instruction == nil)
        #expect(!step.canScan)
    }

    @Test func nothingReceivedYetIsAWait() {
        let step = step(nil)
        #expect(step.phase == 0)
        #expect(step.ending == nil)
        #expect(!step.canScan)
    }

    /// The scan is offered only once the locker confirmed the display.
    @Test func theCodeCanBeScannedOnlyOnceDisplayed() {
        let hidden = step(OperationFixtures.view(displayedAt: nil))
        let shown = step(OperationFixtures.awaiting)
        #expect(hidden.awaitsDisplay)
        #expect(!hidden.canScan)
        #expect(hidden.title == String(localized: "Le code s’affiche sur le casier"))
        #expect(shown.canScan)
        #expect(!shown.awaitsDisplay)
        #expect(shown.title == String(localized: "Scannez le code du casier"))
    }

    /// A lost connection names the last state received and offers no scan.
    @Test func anInterruptedStepSaysItIsTheLastStateReceived() {
        let door = step(OperationFixtures.view(status: "DOOR_OPENED", requiredAction: "WAIT"), interrupted: true)
        #expect(door.title == String(localized: "Dernier état reçu : \(String(localized: "porte ouverte"))"))
        #expect(door.ending == nil)
        #expect(!step(OperationFixtures.awaiting, interrupted: true).canScan)
    }

    /// The physical window is shown from the authorization, never on an end.
    @Test func theDeadlineComesFromTheServerWhileInProgress() {
        let authorized = step(OperationFixtures.view(status: "AUTHORIZED", requiredAction: "WAIT",
                                                     expiresAt: Self.deadline))
        #expect(authorized.deadline == ISO8601DateFormatter().date(from: Self.deadline))
    }

    @Test func checkoutAndReturnAskForOppositeGestures() {
        let acknowledged = OperationFixtures.view(status: "COMMAND_ACKNOWLEDGED", requiredAction: "WAIT")
        #expect(step(acknowledged).instruction != step(acknowledged, kind: .return).instruction)
        #expect(step(acknowledged).instruction?.contains("Multimètre 1") == true)
        #expect(OperationStep.phaseNames.count == OperationStep.phaseCount)
    }

    // MARK: Phase rows (#267)

    /// A phase row carries a state word or a time only when the service
    /// recorded that phase: a status alone never invents « lu », « accordée »,
    /// « transmise » or « ouverte », nor their time.
    @Test(arguments: [2, 3, 4, 5, 6])
    func noPhaseShowsAWordOrATimeTheServiceDidNotRecord(phase: Int) {
        let operation = OperationFixtures.view(status: "OBSERVATION_RECEIVED", requiredAction: "WAIT",
                                               authorizedAt: nil, commandSentAt: nil, acknowledgedAt: nil)
        #expect(operation.localProofValidatedAt == nil && operation.doorOpenedAt == nil)
        #expect(OperationStep.stateWord(phase: phase, in: operation) == nil)
        #expect(OperationStep.recordedAt(phase: phase, in: operation) == nil)
    }

    @Test func eachRecordedPhaseShowsItsWordAndTheServiceTime() {
        let operation = OperationFixtures.view(status: "COMMAND_ACKNOWLEDGED", requiredAction: "WAIT",
                                               authorizedAt: Self.authorizedAt, commandSentAt: Self.commandSentAt,
                                               acknowledgedAt: Self.acknowledgedAt)
        #expect(OperationStep.stateWord(phase: 1, in: operation) == String(localized: "envoyée"))
        #expect(OperationStep.recordedAt(phase: 1, in: operation) == operation.createdAt)
        #expect(OperationStep.stateWord(phase: 3, in: operation) == String(localized: "accordée"))
        #expect(OperationStep.recordedAt(phase: 3, in: operation) == operation.authorizedAt)
        #expect(OperationStep.stateWord(phase: 4, in: operation) == String(localized: "transmise"))
        // The acknowledgement, when there is one, is the command's time.
        #expect(OperationStep.recordedAt(phase: 4, in: operation) == operation.acknowledgedAt)
        #expect(OperationStep.stateWord(phase: 6, in: operation) == nil)
    }

    /// Rows before `phase` are drawn done: no state in progress reaches 7,
    /// where « Vérification » itself would be done.
    @Test(arguments: ["REQUESTED", "AWAITING_LOCAL_PROOF", "AUTHORIZED", "COMMAND_SENT",
                      "COMMAND_ACKNOWLEDGED", "DOOR_OPENED", "OBSERVATION_RECEIVED"])
    func theCurrentPhaseIsNeverDone(status: String) {
        let action = status == "AWAITING_LOCAL_PROOF" ? "SCAN_HUB_QR" : "WAIT"
        let step = step(OperationFixtures.view(status: status, requiredAction: action))
        #expect((1...6).contains(step.phase))
    }

    /// A row drawn done always has the service's own time: no terminal state
    /// marks « Porte » or an earlier phase done without its record (#267).
    @Test(arguments: [
        ("ANOMALY", nil, nil, nil, nil), ("ANOMALY", authorizedAt, commandSentAt, nil, nil),
        ("ANOMALY", authorizedAt, commandSentAt, acknowledgedAt, nil),
        ("ANOMALY", authorizedAt, commandSentAt, acknowledgedAt, doorOpenedAt),
        ("FAILED", authorizedAt, commandSentAt, acknowledgedAt, nil),
        ("EXPIRED", nil, nil, nil, nil), ("EXPIRED", authorizedAt, commandSentAt, nil, nil),
    ] as [(String, String?, String?, String?, String?)])
    func aTerminalStateMarksNoRowDoneWithoutItsRecord(status: String, authorized: String?, sent: String?,
                                                       acknowledged: String?, opened: String?) {
        let operation = OperationFixtures.view(status: status, requiredAction: "NONE", terminalAt: Self.deadline,
                                               authorizedAt: authorized, commandSentAt: sent,
                                               acknowledgedAt: acknowledged, doorOpenedAt: opened)
        let step = step(operation)
        // Phase 2 (the code read) is implied by the authorization.
        for phase in 1..<step.phase where phase != 2 {
            #expect(OperationStep.recordedAt(phase: phase, in: operation) != nil, "phase \(phase) of \(status)")
        }
    }

    @Test func anAnomalyBeforeTheDoorStopsOnTheDoorRow() {
        let operation = OperationFixtures.view(status: "ANOMALY", requiredAction: "NONE", terminalAt: Self.deadline,
                                               authorizedAt: Self.authorizedAt, commandSentAt: Self.commandSentAt,
                                               acknowledgedAt: Self.acknowledgedAt)
        #expect(step(operation).phase == 5)
        #expect(step(operation).ending == .anomaly)
    }
}
