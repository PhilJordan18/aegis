import SwiftUI

/// The guided checkout or return, V3 identity (artboards « Retrait guidé »,
/// « Retrait confirmé », « Retrait interrompu »; the return reuses them): the
/// cell in very large type on a blue lead card, the time left, the six
/// phases. Every change follows the operation the service sent: the lead
/// turns green only on `CONFIRMED`, soft red on a failure, and a phase is
/// checked only once the service reports it. « Fermer » hides the tracking
/// without cancelling; no button ends or confirms an operation.
struct GuidedOperationScreen: View {
    let model: GuidedOperation
    let close: () -> Void
    let restart: () -> Void

    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var shakes = 0

    var body: some View {
        let step = model.step
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                topRow(step)
                interruption
                lead(step)
                    .modifier(Shake(amount: reduceMotion ? 0 : 8, shakes: CGFloat(shakes)))
                countdown(step)
                PhaseList(step: step, operation: model.operation, interrupted: isInterrupted)
                foot(step)
            }
            .padding(.horizontal, 16)
            .padding(.top, 4)
            .padding(.bottom, 28)
            .frame(maxWidth: 640)
            .frame(maxWidth: .infinity)
            // Under Reduce Motion a step changes at once: any animation here
            // would also slide the rows and cards to their new frames (#271).
            // The cell code and the phase marks keep their own fades.
            .animation(reduceMotion ? nil : .smooth(duration: 0.45), value: step)
        }
        .background { AmbientBackground() }
        .overlay(alignment: .top) { StatusBarScrim() }
        .sheet(isPresented: Binding(get: { model.isScanPresented }, set: { model.isScanPresented = $0 })) {
            ScanSheet(model: model)
        }
        // Text-level accent: #8CAEFF on the dark background, not the fill accent.
        .tint(Color.brandAccent)
        // One haptic at the end of an operation, and nowhere else. Reduce
        // Motion removes the shake, never the haptic or the written reason.
        .sensoryFeedback(trigger: step.ending) { old, new in
            guard old == nil, let new else { return nil }
            switch new {
            case .confirmed: return .success
            case .expired, .failed, .anomaly: return .error
            case .unrecognized: return nil
            }
        }
        .onChange(of: step.ending) { old, new in
            guard old == nil, new == .expired || new == .failed || new == .anomaly else { return }
            withAnimation(.linear(duration: 0.4)) { shakes += 1 }
        }
        .onChange(of: model.operation) { _, _ in model.operationChanged() }
        .onChange(of: step.title) { _, _ in
            // Each change of step is announced once, title then instruction.
            let spoken = [step.title, step.instruction].compactMap(\.self).joined(separator: " ")
            AccessibilityNotification.Announcement(spoken).post()
        }
        .onChange(of: model.follower.interruption) { _, interruption in
            // §15.4: a 404 means the activity must be read again, never recreated.
            if interruption == .notFound { close() }
        }
        .onChange(of: scenePhase) { _, phase in
            if phase == .active { model.resumeForeground() } else if phase == .background { model.suspend() }
        }
    }

    private var readFailure: CatalogFailure? {
        if case let .readFailing(failure) = model.follower.interruption { failure } else { nil }
    }

    private var isInterrupted: Bool { readFailure != nil }

    private var isCheckout: Bool { model.kind == .checkout }

    // MARK: Top row

    /// The state of the operation as a chip, and « Fermer » at the trailing
    /// edge while it runs. Once it ended, the lead card's own button leaves,
    /// as on the outcome artboards.
    private func topRow(_ step: OperationStep) -> some View {
        // At the largest sizes the chip takes its own line rather than
        // breaking its words beside « Fermer ».
        SplitRow(stackedSpacing: 4) {
            stateChip(step)
        } trailing: {
            closeButton(step)
        }
        .frame(minHeight: 44)
    }

    @ViewBuilder
    private func closeButton(_ step: OperationStep) -> some View {
        if step.ending == nil {
            Button("Fermer", action: close)
                .font(.body)
                .foregroundStyle(Color.brandAccent)
                .frame(minWidth: 44, minHeight: 44)
                .accessibilityHint(Text("Masque le suivi sans annuler l’opération."))
                .accessibilityIdentifier("operation.close")
        }
    }

    @ViewBuilder
    private func stateChip(_ step: OperationStep) -> some View {
        Group {
            switch step.ending {
            case nil:
                GlassChip(text: isCheckout ? String(localized: "Retrait en cours") : String(localized: "Retour en cours"),
                          mark: .ring, foreground: .statusProgressText, fill: .statusProgressFill,
                          markColour: .statusProgressText)
            case .confirmed:
                GlassChip(text: step.title, mark: .dot, foreground: .statusReadyText, fill: .statusReadyFill,
                          markColour: .readyIcon)
            case .expired, .failed, .anomaly:
                GlassChip(text: isCheckout ? String(localized: "Retrait interrompu") : String(localized: "Retour interrompu"),
                          mark: .square, foreground: .statusBlockedText, fill: .statusBlockedFill,
                          markColour: .blockedIcon)
            case .unrecognized:
                GlassChip(text: step.title, mark: .bar, foreground: .statusNeutralText, fill: .statusNeutralFill,
                          markColour: .neutralIcon)
            }
        }
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isHeader)
        .accessibilityIdentifier("operation.state")
    }

    /// The network is named only when the service could not be reached; an
    /// answer in error is the service's, not the user's connection (#247).
    @ViewBuilder
    private var interruption: some View {
        if let readFailure {
            Group {
                if readFailure == .unreachable {
                    OperationNotice(title: String(localized: "Suivi interrompu : connexion perdue"),
                                    detail: String(localized: "Ce n’est ni une annulation ni une confirmation. L’état sera relu dès le retour du réseau."),
                                    symbol: "wifi.slash")
                } else {
                    OperationNotice(title: String(localized: "Suivi interrompu : erreur du service"),
                                    detail: String(localized: "Ce n’est ni une annulation ni une confirmation. Le service a répondu par une erreur ; l’état sera relu automatiquement."),
                                    symbol: "exclamationmark.triangle")
                }
            }
            .accessibilityIdentifier("operation.interrupted")
        }
    }

    // MARK: Lead card

    private func tone(_ step: OperationStep) -> LeadTone {
        switch step.ending {
        case .confirmed: .success
        case .expired, .failed, .anomaly: .failure
        case nil, .unrecognized: .operation
        }
    }

    private func lead(_ step: OperationStep) -> some View {
        LeadCard(tone: tone(step)) {
            SplitRow(alignment: .bottom, stackedSpacing: 10) {
                emblem(step)
            } trailing: {
                leadChip(step)
            }
            VStack(alignment: .leading, spacing: 6) {
                Text(heading(step))
                    .font(.system(.title, weight: .bold))
                    .tracking(-0.5)
                    .fixedSize(horizontal: false, vertical: true)
                    .contentTransition(.opacity)
                    .accessibilityAddTraits(.isHeader)
                    .accessibilityIdentifier("operation.title")
                if let instruction = step.instruction {
                    Text(instruction)
                        .font(.callout)
                        .leadSecondary()
                        .fixedSize(horizontal: false, vertical: true)
                        .contentTransition(.opacity)
                        .accessibilityIdentifier("operation.instruction")
                }
            }
            actions(step)
        }
    }

    /// The step's own title; a confirmation reads « C’est confirmé » under
    /// the « Retrait confirmé » chip, as on the artboard.
    private func heading(_ step: OperationStep) -> String {
        step.ending == .confirmed ? String(localized: "C’est confirmé") : step.title
    }

    @ViewBuilder
    private func emblem(_ step: OperationStep) -> some View {
        switch step.ending {
        case .confirmed:
            OutcomeMark(success: true)
        case .expired, .failed, .anomaly:
            OutcomeMark(success: false)
        case nil, .unrecognized:
            CellCode(code: model.context.compartment)
        }
    }

    @ViewBuilder
    private func leadChip(_ step: OperationStep) -> some View {
        if step.ending == nil || step.ending == .unrecognized {
            LeadChip(text: model.context.assetCode.unbroken)
                .accessibilityLabel(Text(verbatim: model.context.assetCode))
        } else {
            LeadChip(text: String(localized: "Cellule \(model.context.compartment)"))
                .accessibilityIdentifier("operation.cell")
        }
    }

    @ViewBuilder
    private func actions(_ step: OperationStep) -> some View {
        switch step.ending {
        case nil:
            if step.canScan || step.awaitsDisplay {
                LeadButton(action: { model.isScanPresented = true }) { Text("Scanner le code") }
                    .disabled(!step.canScan)
                    .accessibilityIdentifier("operation.scan")
            }
        case .expired:
            // Short visible label, condensed at accessibility sizes like the
            // title; VoiceOver reads the full action.
            LeadButton(action: restart) {
                Text("Recommencer")
                    .fontWidth(typeSize.isAccessibilitySize ? .condensed : .standard)
            }
            .accessibilityLabel(isCheckout ? Text("Recommencer le retrait") : Text("Recommencer le retour"))
            .accessibilityHint(isCheckout ? Text("Relance la préparation du retrait.")
                                          : Text("Relance la préparation du retour."))
            .accessibilityIdentifier("operation.restart")
        case .confirmed, .failed, .anomaly, .unrecognized:
            LeadButton(action: close) { Text("Voir mon activité") }
                .accessibilityIdentifier("operation.done")
        }
    }

    // MARK: Countdown and foot

    @ViewBuilder
    private func countdown(_ step: OperationStep) -> some View {
        if let deadline = step.deadline {
            OperationCountdown(deadline: deadline, start: model.operation?.authorizedAt ?? model.operation?.createdAt,
                               interrupted: isInterrupted)
        } else if step.ending == .expired, let expired = model.operation?.expiresAt {
            ExpiredCountdown(expiredAt: model.operation?.terminalAt ?? expired)
        } else if step.canScan || step.awaitsDisplay, let expires = model.operation?.localProofExpiresAt {
            ProofCountdown(expiresAt: expires)
                .padding(.horizontal, 18)
                .padding(.vertical, 16)
                .frame(maxWidth: .infinity, alignment: .leading)
                .glassPanel()
        }
    }

    private func foot(_ step: OperationStep) -> some View {
        VStack(spacing: 6) {
            if step.isFailure {
                FootNote(text: Text("L’état réel est celui que le casier rapporte."))
            } else if isCheckout {
                FootNote(text: Text("Le retrait est confirmé par le casier, pas par l’application."))
            } else {
                FootNote(text: Text("Le retour est confirmé par le casier, pas par l’application."))
            }
            if step.ending == nil {
                FootNote(text: Text("Fermer masque ce suivi sans annuler l’opération. Reprenez-le depuis Mon activité."))
                    .accessibilityIdentifier("operation.closeNote")
            }
        }
        .padding(.top, 8)
    }
}

/// The cell code, in very large rounded type. It arrives from blurred and
/// slightly scaled to sharp; with Reduce Motion it only fades in. A code is
/// a few characters: never wrapped, scaled down only if wider than the card.
private struct CellCode: View {
    let code: String

    @ScaledMetric(relativeTo: .largeTitle) private var size: CGFloat = 88
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var arrived = false

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            // The eyebrow of the code, as « Espace technicien » at sign-in;
            // VoiceOver reads the whole « Cellule A1 » below.
            Text(verbatim: String(localized: "Cellule").localizedUppercase)
                .font(.footnote.weight(.semibold))
                .tracking(1)
                // One word on one line: it shrinks rather than overflow the
                // card where it is wider (« COMPARTMENT » at AX5).
                .lineLimit(1)
                .minimumScaleFactor(0.7)
                .leadSecondary()
                .accessibilityHidden(true)
            Text(verbatim: code.unbroken)
                .font(.system(size: size, weight: .bold, design: .rounded))
                .tracking(-2)
                .lineLimit(1)
                .minimumScaleFactor(0.4)
                .blur(radius: arrived || reduceMotion ? 0 : 12)
                .scaleEffect(arrived || reduceMotion ? 1 : 0.9, anchor: .bottomLeading)
                .opacity(arrived ? 1 : 0)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text("Cellule \(code)"))
        .accessibilityIdentifier("operation.cell")
        .onAppear {
            withAnimation(reduceMotion ? .easeOut(duration: 0.25) : .spring(response: 0.6, dampingFraction: 0.85)) {
                arrived = true
            }
        }
    }
}

/// The large mark that replaces the cell code at the end: a check drawn on
/// a confirmation, an exclamation point on a failure.
private struct OutcomeMark: View {
    let success: Bool

    @Environment(\.leadPalette) private var palette
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @ScaledMetric(relativeTo: .largeTitle) private var size: CGFloat = 96
    @State private var drawn = false

    var body: some View {
        let palette = palette ?? LeadPalette(tone: success ? .success : .failure, scheme: .dark)
        ZStack {
            Circle().fill(palette.markFill)
            Circle().strokeBorder(palette.markEdge, lineWidth: 1)
            Group {
                if success {
                    CheckShape().trim(from: 0, to: drawn ? 1 : 0)
                        .stroke(palette.markInk, style: StrokeStyle(lineWidth: 5, lineCap: .round, lineJoin: .round))
                } else {
                    ExclamationShape()
                        .stroke(palette.markInk, style: StrokeStyle(lineWidth: 5, lineCap: .round))
                }
            }
            .frame(width: size * 0.54, height: size * 0.54)
        }
        .frame(width: size, height: size)
        .accessibilityHidden(true)
        .onAppear {
            withAnimation(reduceMotion ? nil : .easeOut(duration: 0.45).delay(0.1)) { drawn = true }
        }
    }
}

/// The check of the artboard's success mark, in a 24-unit box.
struct CheckShape: Shape {
    func path(in rect: CGRect) -> Path {
        let unit = rect.width / 24
        var path = Path()
        path.move(to: CGPoint(x: rect.minX + 5 * unit, y: rect.minY + 12.5 * unit))
        path.addLine(to: CGPoint(x: rect.minX + 9.5 * unit, y: rect.minY + 17 * unit))
        path.addLine(to: CGPoint(x: rect.minX + 19 * unit, y: rect.minY + 7.5 * unit))
        return path
    }
}

private struct ExclamationShape: Shape {
    func path(in rect: CGRect) -> Path {
        let unit = rect.width / 24
        var path = Path()
        path.move(to: CGPoint(x: rect.midX, y: rect.minY + 6 * unit))
        path.addLine(to: CGPoint(x: rect.midX, y: rect.minY + 14 * unit))
        path.move(to: CGPoint(x: rect.midX, y: rect.minY + 18 * unit))
        path.addLine(to: CGPoint(x: rect.midX, y: rect.minY + 18.5 * unit))
        return path
    }
}

/// A short horizontal shake, one per failure.
private struct Shake: GeometryEffect {
    var amount: CGFloat
    var shakes: CGFloat

    var animatableData: CGFloat {
        get { shakes }
        set { shakes = newValue }
    }

    func effectValue(size: CGSize) -> ProjectionTransform {
        ProjectionTransform(CGAffineTransform(translationX: amount * sin(shakes * .pi * 4), y: 0))
    }
}

/// Counts down to the received `expiresAt` on the device clock. It never
/// decides an outcome: at zero it waits for the service's own state. The
/// bar empties continuously and turns amber in the last ten seconds.
private struct OperationCountdown: View {
    let deadline: Date
    /// When the window opened, for the bar's length; nil draws it full.
    let start: Date?
    let interrupted: Bool

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    /// The seconds last drawn, for the single accessibility element below.
    @State private var spokenSeconds: Int?

    var body: some View {
        TimelineView(reduceMotion ? .periodic(from: .now, by: 1) : .periodic(from: .now, by: 1.0 / 30)) { context in
            let remaining = max(0, deadline.timeIntervalSince(context.date))
            let seconds = Int(remaining.rounded(.up))
            let urgent = seconds <= 10
            VStack(alignment: .leading, spacing: 12) {
                SplitRow(alignment: .bottom, stackedSpacing: 8) {
                    figure(seconds)
                } trailing: {
                    chip(urgent: urgent)
                }
                TimeBar(fraction: fraction(remaining), urgent: urgent)
                if seconds == 0 {
                    Text("Échéance atteinte : en attente de confirmation du service.")
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(Color.brandText)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            .onChange(of: seconds, initial: true) { old, value in
                spokenSeconds = value
                // Automatic announcements only at 30 s and 10 s (§7.3).
                if old != value, value == 30 || value == 10 {
                    AccessibilityNotification.Announcement(Self.spoken(value)).post()
                }
            }
        }
        .padding(.horizontal, 18)
        .padding(.top, 16)
        .padding(.bottom, 18)
        .frame(maxWidth: .infinity, alignment: .leading)
        .glassPanel()
        // Outside the timeline: one element whose value changes, never a
        // second element exposing the ticking digits.
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text("Délai de l’opération"))
        .accessibilityValue(spokenValue)
        .accessibilityHint(Text(deadlineText))
        .accessibilityIdentifier("operation.countdown")
    }

    private func figure(_ seconds: Int) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            // The operation's time limit, not how long the door stays
            // unlocked: it runs on through the physical steps (#247).
            Text("Délai de l’opération")
                .font(.subheadline)
                .foregroundStyle(Glass.secondaryText)
            Text(verbatim: Self.clock(seconds))
                .font(.system(.largeTitle, design: .monospaced).weight(.semibold))
                .tracking(-1)
                .foregroundStyle(Color.brandText)
        }
    }

    private func chip(urgent: Bool) -> some View {
        GlassChip(text: deadlineText, mark: urgent ? .diamond : .bar,
                  foreground: urgent ? .statusUnknownText : .statusNeutralText,
                  fill: urgent ? .statusUnknownFill : .statusNeutralFill,
                  markColour: urgent ? .unknownIcon : .neutralIcon)
    }

    private func fraction(_ remaining: TimeInterval) -> Double {
        guard let start else { return 1 }
        let total = deadline.timeIntervalSince(start)
        return total > 0 ? min(1, remaining / total) : 0
    }

    private var spokenValue: Text {
        guard let seconds = spokenSeconds else { return Text(verbatim: "") }
        return seconds == 0 ? Text("Échéance atteinte : en attente de confirmation du service.")
            : Text(Self.spoken(seconds))
    }

    private var deadlineText: String {
        let time = AegisTime.laboratoryTime(deadline)
        return interrupted ? String(localized: "Échéance reçue : \(time)") : String(localized: "Échéance : \(time)")
    }

    static func clock(_ seconds: Int) -> String {
        String(format: "%d:%02d", seconds / 60, seconds % 60)
    }

    static func spoken(_ seconds: Int) -> String {
        Duration.seconds(seconds).formatted(.units(allowed: [.minutes, .seconds], width: .wide))
    }
}

/// The expired window of the artboard « Retrait interrompu »: 0:00, an empty
/// bar and the time the service ended it.
private struct ExpiredCountdown: View {
    let expiredAt: Date

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            SplitRow(alignment: .bottom, stackedSpacing: 8) {
                figure
            } trailing: {
                chip
            }
            TimeBar(fraction: 0, urgent: false)
        }
        .padding(.horizontal, 18)
        .padding(.top, 16)
        .padding(.bottom, 18)
        .frame(maxWidth: .infinity, alignment: .leading)
        .glassPanel()
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier("operation.countdown")
    }

    private var figure: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text("Délai de l’opération")
                .font(.subheadline)
                .foregroundStyle(Glass.secondaryText)
            Text(verbatim: "0:00")
                .font(.system(.largeTitle, design: .monospaced).weight(.semibold))
                .tracking(-1)
                .foregroundStyle(Color.brandText)
        }
    }

    private var chip: some View {
        GlassChip(text: String(localized: "Expiré à \(AegisTime.laboratoryTime(expiredAt))"), mark: .square,
                  foreground: .statusBlockedText, fill: .statusBlockedFill, markColour: .blockedIcon)
    }
}

private struct TimeBar: View {
    let fraction: Double
    let urgent: Bool

    var body: some View {
        GeometryReader { proxy in
            ZStack(alignment: .leading) {
                Capsule().fill(Glass.iconWell)
                Capsule()
                    .fill(urgent ? Color.unknownIcon : Color.brandAccent)
                    .frame(width: proxy.size.width * fraction)
                    .animation(.easeInOut(duration: 0.3), value: urgent)
            }
        }
        .frame(height: 6)
        .accessibilityHidden(true)
    }
}

/// « Expire dans 0:47 », from `localProofExpiresAt`.
struct ProofCountdown: View {
    let expiresAt: Date

    var body: some View {
        TimelineView(.periodic(from: .now, by: 1)) { context in
            let seconds = max(0, Int(expiresAt.timeIntervalSince(context.date).rounded(.up)))
            Label {
                Text("Expire dans \(OperationCountdown.clock(seconds))")
            } icon: {
                Image(systemName: "timer")
            }
            .font(.title3.monospacedDigit().weight(.semibold))
            .foregroundStyle(Color.brandText)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(Text("Expire dans \(OperationCountdown.spoken(seconds))"))
            .accessibilityIdentifier("operation.proofCountdown")
        }
    }
}

/// The six phases (`.steps`): a phase is checked only once the service
/// reports it, with the locker time it recorded. On each newly confirmed
/// phase the check draws itself and the row lights up briefly. A stopped
/// operation ends the list at the phase where it stopped.
private struct PhaseList: View {
    let step: OperationStep
    let operation: LockerOperationView?
    let interrupted: Bool

    /// The phase shown when the screen opened: phases already done then are
    /// drawn at once, without replaying their confirmation.
    @State private var openedAt: Int?

    var body: some View {
        let names = OperationStep.phaseNames
        let last = step.isFailure ? min(max(step.phase, 1), names.count) : names.count
        VStack(spacing: 0) {
            ForEach(1...last, id: \.self) { phase in
                if phase > 1 {
                    Rectangle().fill(Glass.panelEdge).frame(height: 1).accessibilityHidden(true)
                }
                PhaseRow(name: names[phase - 1], word: word(phase), state: state(phase), time: time(phase),
                         animated: phase >= (openedAt ?? step.phase))
                    .accessibilityElement(children: .combine)
                    .accessibilityValue(value(phase))
            }
        }
        .padding(.horizontal, 18)
        .padding(.vertical, 6)
        .glassPanel()
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("operation.phases")
        .onAppear { if openedAt == nil { openedAt = step.phase } }
    }

    private func state(_ phase: Int) -> PhaseRow.State {
        if phase < step.phase { return .done }
        if phase == step.phase {
            if step.isFailure { return .failed }
            return interrupted ? .paused : .current
        }
        return .upcoming
    }

    /// The service's own timestamp of a phase, shown once the phase is done.
    private func time(_ phase: Int) -> String? {
        guard phase < step.phase, let operation else { return nil }
        return OperationStep.recordedAt(phase: phase, in: operation).map { AegisTime.laboratoryClock($0) }
    }

    private func word(_ phase: Int) -> String? {
        guard phase < step.phase, let operation else { return nil }
        return OperationStep.stateWord(phase: phase, in: operation)
    }

    private func value(_ phase: Int) -> Text {
        if phase < step.phase { return Text("terminé") }
        if phase == step.phase {
            if step.isFailure { return Text(step.title) }
            return interrupted ? Text("dernier état reçu, suivi interrompu") : Text("en cours")
        }
        return Text("à venir")
    }
}

private struct PhaseRow: View {
    enum State: Equatable { case done, current, paused, failed, upcoming }

    let name: String
    let word: String?
    let state: State
    let time: String?
    let animated: Bool

    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @SwiftUI.State private var drawn = false
    @SwiftUI.State private var glow = false

    private var label: some View {
        Text(word.map { "\(name) · \($0)" } ?? name)
            .font(state == .current || state == .failed ? .body.weight(.semibold) : .body)
            .foregroundStyle(textColour)
    }

    @ViewBuilder private var timeText: some View {
        if let time {
            Text(verbatim: time)
                .font(.footnote.monospacedDigit())
                .foregroundStyle(Glass.secondaryText)
        }
    }

    var body: some View {
        HStack(spacing: 12) {
            marker
                .frame(width: 20)
            // The name gets its full width first and wraps if it must; at
            // accessibility sizes the time goes under it, never squeezed.
            let stacked = typeSize.isAccessibilitySize
            let layout = stacked
                ? AnyLayout(VStackLayout(alignment: .leading, spacing: 2))
                : AnyLayout(HStackLayout(spacing: 12))
            layout {
                label
                    .fixedSize(horizontal: false, vertical: true)
                    .layoutPriority(1)
                if !stacked { Spacer(minLength: 0) }
                timeText
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .frame(minHeight: 40)
        .padding(.vertical, 4)
        .background {
            RoundedRectangle(cornerRadius: 10, style: .continuous)
                .fill(Color.readyIcon.opacity(glow ? 0.16 : 0))
                .padding(.horizontal, -8)
                .accessibilityHidden(true)
        }
        .onAppear { if state == .done { reveal(animated: false) } }
        .onChange(of: state) { _, new in if new == .done { reveal(animated: animated) } }
    }

    private func reveal(animated: Bool) {
        guard animated else {
            drawn = true
            return
        }
        withAnimation(reduceMotion ? .easeOut(duration: 0.2) : .easeOut(duration: 0.35)) { drawn = true }
        withAnimation(.easeOut(duration: 0.25)) { glow = true }
        withAnimation(.easeIn(duration: 0.6).delay(0.5)) { glow = false }
    }

    private var textColour: Color {
        switch state {
        case .current: .brandText
        case .failed: .statusBlockedText
        default: Glass.secondaryText
        }
    }

    @ViewBuilder
    private var marker: some View {
        switch state {
        case .done:
            ZStack {
                Circle().fill(Color.readyIcon)
                CheckShape().trim(from: 0, to: drawn ? 1 : 0)
                    .stroke(Glass.onInk, style: StrokeStyle(lineWidth: 2, lineCap: .round, lineJoin: .round))
                    .padding(2)
            }
            .frame(width: 16, height: 16)
        case .current:
            Circle().strokeBorder(Color.brandAccent, lineWidth: 2)
                .frame(width: 12, height: 12)
                .background(Circle().fill(Glass.selected).padding(-4))
        case .paused:
            Circle().strokeBorder(Color.unknownIcon, lineWidth: 2).frame(width: 12, height: 12)
        case .failed:
            RoundedRectangle(cornerRadius: 3).fill(Color.blockedIcon).frame(width: 12, height: 12)
        case .upcoming:
            Circle().strokeBorder(Glass.control, lineWidth: 2).frame(width: 12, height: 12)
        }
    }
}

/// Amber notice of the guided operation. The symbol always shares a row with
/// the title: when the hidden symbol sits on a row of its own at
/// accessibility sizes, the iOS 18.5 audit raises a Dynamic Type issue that
/// names no element, although the symbol scales (#247). At those sizes the
/// detail moves below, across the full width, so only a word wider than the
/// card still breaks.
struct OperationNotice: View {
    let title: String
    var detail: String?
    let symbol: String

    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        Group {
            if typeSize.isAccessibilitySize {
                VStack(alignment: .leading, spacing: 4) {
                    HStack(alignment: .firstTextBaseline, spacing: 8) {
                        mark
                        titleText
                    }
                    detailText
                }
            } else {
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    mark
                    VStack(alignment: .leading, spacing: 4) {
                        titleText
                        detailText
                    }
                }
            }
        }
        .foregroundStyle(Color.statusUnknownText)
        .padding(12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Color.statusUnknownFill, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
        .accessibilityElement(children: .combine)
    }

    private var mark: some View {
        Image(systemName: symbol)
            .foregroundStyle(Color.unknownIcon)
            .accessibilityHidden(true)
    }

    private var titleText: some View {
        Text(title)
            .font(.subheadline.weight(.semibold))
            .fixedSize(horizontal: false, vertical: true)
    }

    @ViewBuilder
    private var detailText: some View {
        if let detail {
            Text(detail)
                .font(.subheadline)
                .fixedSize(horizontal: false, vertical: true)
        }
    }
}
