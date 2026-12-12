import Foundation

/// What the guided operation shows for the last operation received (handoff
/// `mobile-parcours` §7.3, `sections.md` §1.4). It only names the state the
/// server sent: no countdown, animation or local clock ever moves it, and
/// only `CONFIRMED` is a success.
struct OperationStep: Equatable, Sendable {
    enum Kind: Equatable, Sendable { case checkout, `return` }

    /// The six phases of the list: Demande, Code du casier, Autorisation,
    /// Commande, Porte, Vérification.
    static let phaseCount = 6

    enum Tone: Equatable, Sendable { case progress, success, failure, neutral }

    /// What ends the guided operation, with its approved action.
    enum Ending: Equatable, Sendable {
        case confirmed
        /// `EXPIRED`: « Recommencer » prepares again if the server offers it.
        case expired
        case failed
        case anomaly
        /// A status this version does not know, stamped terminal by the server:
        /// neither a success nor a failure is claimed.
        case unrecognized
    }

    let title: String
    let instruction: String?
    /// 1 to 6 for the current phase, 7 when every phase is done, 0 when the
    /// status is not one this version knows.
    let phase: Int
    let tone: Tone
    let ending: Ending?
    /// The physical window (`expiresAt`), shown from `AUTHORIZED` on.
    let deadline: Date?
    /// The code is shown on the locker and can be scanned.
    let canScan: Bool
    /// The code is not displayed yet: the scan stays disabled.
    let awaitsDisplay: Bool

    var isFailure: Bool { tone == .failure }

    /// `interrupted`: the last reads failed, so the title says this is the
    /// last state received rather than asserting it (§7.3).
    init(_ operation: LockerOperationView?, kind: Kind, compartment: String, assetName: String,
         interrupted: Bool = false) {
        guard let operation else {
            self.init(title: String(localized: "Patientez."), instruction: nil, phase: 0, tone: .neutral)
            return
        }
        let deadline = operation.status.known.map { $0.isTerminal } == false ? operation.expiresAt : nil
        switch operation.status.known {
        case .requested:
            self.init(state: String(localized: "Demande envoyée"), received: String(localized: "demande envoyée"),
                      instruction: String(localized: "Patientez."), phase: 1, interrupted: interrupted)
        case .awaitingLocalProof where operation.localProofDisplayedAt == nil:
            self.init(state: String(localized: "Le code s’affiche sur le casier"),
                      received: String(localized: "le code s’affiche sur le casier"),
                      instruction: String(localized: "Approchez-vous de l’écran du casier."), phase: 2,
                      interrupted: interrupted, awaitsDisplay: true)
        case .awaitingLocalProof:
            self.init(state: String(localized: "Scannez le code du casier"),
                      received: String(localized: "code du casier affiché"),
                      instruction: String(localized: "Aucune porte n’est ouverte."), phase: 2,
                      interrupted: interrupted, canScan: operation.awaitsLocalProof && !interrupted)
        case .authorized:
            self.init(state: String(localized: "Accès autorisé"), received: String(localized: "accès autorisé"),
                      instruction: String(localized: "Déverrouillage de \(compartment) en préparation. N’ouvrez pas encore."),
                      phase: 3, interrupted: interrupted, deadline: deadline)
        case .commandSent:
            self.init(state: String(localized: "Commande transmise au casier"),
                      received: String(localized: "commande transmise au casier"),
                      instruction: String(localized: "Attendez le signal de la cellule \(compartment)."), phase: 4,
                      interrupted: interrupted, deadline: deadline)
        case .commandAcknowledged:
            let instruction = kind == .checkout
                ? String(localized: "Ouvrez la porte \(compartment) et retirez «\u{00A0}\(assetName)\u{00A0}». Si elle reste fermée, ne forcez pas et attendez le message suivant.")
                : String(localized: "Ouvrez la porte \(compartment) et déposez «\u{00A0}\(assetName)\u{00A0}». Si elle reste fermée, ne forcez pas et attendez le message suivant.")
            self.init(state: String(localized: "Déverrouillage lancé"), received: String(localized: "déverrouillage lancé"),
                      instruction: instruction, phase: 4, interrupted: interrupted, deadline: deadline)
        case .doorOpened:
            let instruction = kind == .checkout
                ? String(localized: "Retirez l’équipement, puis refermez la porte.")
                : String(localized: "Déposez l’équipement, puis refermez la porte.")
            self.init(state: String(localized: "Porte ouverte"), received: String(localized: "porte ouverte"),
                      instruction: instruction, phase: 5, interrupted: interrupted, deadline: deadline)
        case .observationReceived:
            self.init(state: String(localized: "Vérification en cours"),
                      received: String(localized: "vérification en cours"),
                      instruction: String(localized: "Gardez la porte fermée."), phase: 6, interrupted: interrupted,
                      deadline: deadline)
        case .confirmed:
            // Only on the server's CONFIRMED, with the asset and cell the
            // server gave for this reservation or loan, as in the door step (#247).
            let summary = kind == .checkout
                ? String(localized: "Le service a confirmé le retrait de «\u{00A0}\(assetName)\u{00A0}» de la cellule \(compartment).")
                : String(localized: "Le service a confirmé le dépôt de «\u{00A0}\(assetName)\u{00A0}» dans la cellule \(compartment).")
            self.init(title: kind == .checkout ? String(localized: "Retrait confirmé") : String(localized: "Retour confirmé"),
                      instruction: summary, phase: 7, tone: .success, ending: .confirmed)
        case .expired:
            // One French text for both kinds; English names the operation, so
            // the return needs its own key.
            let instruction = kind == .checkout
                ? String(localized: "Aucune porte n’a été ouverte. Recommencez la préparation.")
                : String(localized: "operation.expired.return",
                         defaultValue: "Aucune porte n’a été ouverte. Recommencez la préparation.")
            self.init(title: String(localized: "Délai dépassé"), instruction: instruction,
                      phase: Self.stoppedPhase(operation), tone: .failure, ending: .expired)
        case .failed:
            // `failureReason` stays generic (C8): no reason is shown.
            // The server decides whether a new attempt exists (`availableActions`),
            // so the screen promises none.
            self.init(title: String(localized: "Opération arrêtée sans ouverture"),
                      instruction: String(localized: "Consultez votre activité pour savoir si une nouvelle tentative est possible."),
                      phase: min(Self.stoppedPhase(operation), 4), tone: .failure, ending: .failed)
        case .anomaly:
            self.init(title: String(localized: "Intervention requise"),
                      instruction: String(localized: "Ne réessayez pas. Un administrateur doit vérifier la cellule \(compartment)."),
                      phase: Self.anomalyPhase(operation), tone: .failure, ending: .anomaly)
        case nil:
            // §8.5: an unknown status implies no success, authorization or
            // physical action; following goes on until `terminalAt`. Doc 09 §3
            // shows it as an unavailable state, not as a wait that suggests
            // progress, even more so once the server has ended it.
            self.init(title: String(localized: "État indisponible"), instruction: nil, phase: 0, tone: .neutral,
                      ending: operation.isTerminal ? .unrecognized : nil)
        }
    }

    /// Where a stopped operation stopped, from the evidence the server recorded
    /// (§8.5): a phase counts as done only once its evidence exists, so an
    /// authorization that expired before any command marks « Autorisation ».
    /// An anomaly can come before the door (a cell offline after the command,
    /// doc 05): « Porte » is done only if the service recorded the opening.
    private static func anomalyPhase(_ operation: LockerOperationView) -> Int {
        operation.doorOpenedAt == nil ? stoppedPhase(operation) : 6
    }

    private static func stoppedPhase(_ operation: LockerOperationView) -> Int {
        if operation.authorizedAt == nil { return 2 }
        if operation.commandSentAt == nil { return 3 }
        if operation.acknowledgedAt == nil { return 4 }
        return 5
    }

    private init(state: String, received: String, instruction: String, phase: Int, interrupted: Bool,
                 deadline: Date? = nil, canScan: Bool = false, awaitsDisplay: Bool = false) {
        self.init(title: interrupted ? String(localized: "Dernier état reçu : \(received)") : state,
                  instruction: instruction, phase: phase, tone: .progress, deadline: deadline, canScan: canScan,
                  awaitsDisplay: awaitsDisplay)
    }

    private init(title: String, instruction: String?, phase: Int, tone: Tone, ending: Ending? = nil,
                 deadline: Date? = nil, canScan: Bool = false, awaitsDisplay: Bool = false) {
        self.title = title
        self.instruction = instruction
        self.phase = phase
        self.tone = tone
        self.ending = ending
        self.deadline = deadline
        self.canScan = canScan
        self.awaitsDisplay = awaitsDisplay
    }

    /// The time the service recorded for a phase, or nil when it recorded none.
    static func recordedAt(phase: Int, in operation: LockerOperationView) -> Date? {
        switch phase {
        case 1: operation.createdAt
        case 2: operation.localProofValidatedAt
        case 3: operation.authorizedAt
        case 4: operation.acknowledgedAt ?? operation.commandSentAt
        case 5: operation.doorOpenedAt
        case 6: operation.confirmedAt
        default: nil
        }
    }

    /// The state word after a done phase (« Demande · envoyée »), only when
    /// the service recorded that phase's own state; otherwise the name alone.
    /// « Vérification » has none: its end is the outcome above.
    static func stateWord(phase: Int, in operation: LockerOperationView) -> String? {
        switch phase {
        // Every operation the service returns carries its creation time.
        case 1: String(localized: "envoyée")
        case 2: operation.localProofValidatedAt == nil ? nil : String(localized: "lu")
        case 3: operation.authorizedAt == nil ? nil : String(localized: "accordée")
        case 4: operation.commandSentAt == nil ? nil : String(localized: "transmise")
        case 5: operation.doorOpenedAt == nil ? nil : String(localized: "ouverte")
        default: nil
        }
    }

    static var phaseNames: [String] {
        [String(localized: "Demande"), String(localized: "Code du casier"), String(localized: "Autorisation"),
         String(localized: "Commande"), String(localized: "Porte"), String(localized: "Vérification")]
    }
}
