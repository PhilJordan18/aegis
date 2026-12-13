import SwiftUI

/// « Mon activité » (handoff `mobile-parcours` §6): one state card per active
/// reservation or loan. Prepare checkout follows `CHECKOUT`, Cancel follows
/// `CANCEL` and Return equipment follows `RETURN` of the last fresh read.
/// « Reprendre » is local: it reads the current operation again.
struct ActivityScreen: View {
    let model: ActivityViewModel
    let browseEquipment: () -> Void
    /// Builds the history of a visit to « Historique »; nil hides the link.
    var makeHistory: (@MainActor () -> HistoryViewModel)?
    /// The reservation the cancel alert asks about; nil when no alert is up.
    @State private var cancelTarget: ReservationView?
    private static let minimumRefresh = Duration.milliseconds(800)

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 12) {
                    ScreenTitle(text: "Mon activité")
                    if let feedback = model.feedback { FeedbackNote(feedback: feedback) }
                    reservationNotice
                    content
                    loanNotice
                    if makeHistory != nil { historyLink }
                    readNote
                }
                .padding(.horizontal, 16)
                .padding(.top, 8)
                .padding(.bottom, 16)
                .frame(maxWidth: 640)
                .frame(maxWidth: .infinity)
            }
            .background { AmbientBackground() }
            .overlay(alignment: .top) { StatusBarScrim() }
            .toolbar(.hidden, for: .navigationBar)
            .refreshable { await refresh() }
            .task { await model.loadIfNeeded() }
            .navigationDestination(for: HistoryRoute.self) { _ in
                if let makeHistory { HistoryScreen(make: makeHistory) }
            }
            // A native alert, centred whatever the card's place on screen: the
            // card's confirmation dialog appeared near the tab bar on iPhone.
            .alert(cancelTarget.map { String(localized: "Annuler la réservation de \($0.asset.model.name) ?") } ?? "",
                   isPresented: Binding(get: { cancelTarget != nil }, set: { if !$0 { cancelTarget = nil } }),
                   presenting: cancelTarget) { target in
                Button("Annuler la réservation", role: .destructive) { Task { await model.cancel(target.id) } }
                    .accessibilityIdentifier("activity.cancel.confirm")
                Button("Garder la réservation", role: .cancel) {}
                    .accessibilityIdentifier("activity.cancel.keep")
            }
            .fullScreenCover(item: Binding(get: { model.guided }, set: { _ in })) { guided in
                GuidedOperationScreen(model: guided,
                                      close: { Task { await model.hideOperation() } },
                                      restart: { Task { await model.restartOperation() } })
            }
            .task(id: model.announcement) {
                guard let announcement = model.announcement else { return }
                // Posted once the tab is on screen, so VoiceOver does not drop it.
                try? await Task.sleep(for: .milliseconds(600))
                AccessibilityNotification.Announcement(announcement).post()
                model.announcement = nil
            }
        }
    }

    private func refresh() async {
        let started = ContinuousClock.now
        await Task { await model.refresh() }.value
        try? await Task.sleep(until: started + Self.minimumRefresh, clock: .continuous)
    }

    /// Past records, read only: no fourth tab (#233).
    private var historyLink: some View {
        NavigationLink(value: HistoryRoute()) {
            HStack(spacing: 12) {
                Text("Historique")
                    .font(.body.weight(.semibold))
                    .foregroundStyle(Color.brandText)
                Spacer(minLength: 0)
                IconWell(symbol: "arrow.up.right", style: .badge)
            }
            .padding(.leading, 18)
            .padding(.trailing, 14)
            .padding(.vertical, 12)
            .frame(maxWidth: .infinity, minHeight: 60, alignment: .leading)
            .glassPanel()
            .contentShape(RoundedRectangle(cornerRadius: 26, style: .continuous))
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("activity.history")
    }

    /// When the state shown was read, in the locker's time (artboard
    /// « État lu à … »): the oldest of the two reads, so the line never claims
    /// a fresher state than either card. The line is also the refresh
    /// control, 44 pt high, as pull to refresh is.
    @ViewBuilder
    private var readNote: some View {
        let times = [model.reservation.receivedAt, model.loan.receivedAt].compactMap(\.self)
        if let oldest = times.min() {
            Button { Task { await model.refresh() } } label: {
                FootNote(text: Text("État lu à \(AegisTime.laboratoryTime(oldest)), heure du casier."))
                    .frame(maxWidth: .infinity, minHeight: 44)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityHint(Text("Actualiser l’activité"))
            .accessibilityIdentifier("activity.readAt")
        }
    }

    @ViewBuilder
    private var reservationNotice: some View {
        if let failure = model.reservation.failure {
            FailureNotice(failure: failure, receivedAt: model.reservation.isStale ? model.reservation.receivedAt : nil,
                          isRetrying: model.isLoading, retry: { Task { await model.refresh() } },
                          title: Self.title(failure), identifier: "activity")
        }
    }

    /// The loan section's failure, below the confirmation and the reservation
    /// or its known absence, which a loan read never outranks (#38). When
    /// both reads failed, the notice above already covers the loan.
    @ViewBuilder
    private var loanNotice: some View {
        if model.reservation.failure == nil, let failure = model.loan.failure {
            FailureNotice(failure: failure, receivedAt: model.loan.isStale ? model.loan.receivedAt : nil,
                          isRetrying: model.isLoading, retry: { Task { await model.refresh() } },
                          title: String(localized: "Le prêt en cours n’a pas pu être vérifié."),
                          identifier: "activity.loan")
        }
    }

    @ViewBuilder
    private var content: some View {
        if !model.hasRead {
            SkeletonCard()
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(Text("Chargement de votre activité"))
                .accessibilityIdentifier("activity.loading")
        }
        if let loan = model.loan.value, loan.overdue {
            LoanCard(model: model, loan: loan, stale: model.loan.isStale)
        }
        if let reservation = model.reservation.value {
            reservationCard(reservation)
        }
        if let loan = model.loan.value, !loan.overdue {
            LoanCard(model: model, loan: loan, stale: model.loan.isStale)
        }
        if model.isEmpty {
            NoReservationCard(message: String(localized: "Aucune réservation ni prêt en cours."), browse: browseEquipment)
        } else if model.reservation.isKnown, model.reservation.value == nil, model.reservation.failure == nil {
            NoReservationCard(message: String(localized: "Vous n’avez pas de réservation active."),
                              browse: browseEquipment)
        }
    }

    private func reservationCard(_ reservation: ReservationView) -> some View {
        let stale = model.reservation.isStale
        let inProgress = model.isInProgress(reservation.currentOperationId)
        return LeadCard(tone: .operation) {
            HStack(alignment: .center, spacing: 10) {
                if inProgress {
                    LeadChip(text: String(localized: "Retrait en cours"), mark: .ring)
                        .accessibilityIdentifier("activity.operation.status")
                } else {
                    LeadChip(text: stale ? String(localized: "Dernier état : \(AssetStatus.reservedForYou.label)")
                                         : AssetStatus.reservedForYou.label)
                        .accessibilityElement(children: .ignore)
                        .accessibilityLabel(StatusChip.spoken(.reservedForYou, stale: stale))
                        .accessibilityIdentifier("asset.status")
                }
                Spacer(minLength: 0)
            }
            AssetHeading(asset: reservation.asset)
            Text("À retirer avant \(AegisTime.laboratoryTime(reservation.reservedUntil))")
                .font(.body.weight(.semibold))
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityIdentifier("activity.reservation.until")
            CellLine(placement: reservation.asset.placement, purpose: .checkout)
            if inProgress {
                Label("Suivi masqué. L’opération n’est pas annulée.", systemImage: "eye.slash")
                    .font(.subheadline)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier("activity.operation.hidden")
            }
            checkoutSection(reservation, stale: stale)
            if model.isCancelling {
                HStack(spacing: 8) {
                    ProgressView().tint(.white)
                    Text("Annulation…").leadSecondary()
                }
                .frame(maxWidth: .infinity, minHeight: 44)
                .accessibilityElement(children: .combine)
                .accessibilityIdentifier("activity.cancelling")
            } else if model.canCancel {
                Button { cancelTarget = reservation } label: {
                    Text("Annuler la réservation")
                        .underline()
                        .frame(maxWidth: .infinity, minHeight: 44)
                        .contentShape(Rectangle())
                }
                .font(.body.weight(.semibold))
                .buttonStyle(.plain)
                .accessibilityIdentifier("activity.cancel")
            }
        }
        // A container, so the identifier does not replace its children's.
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("activity.reservation")
    }

    /// §6: the notice that explains the button, then the button. Prepare
    /// follows `CHECKOUT`; « Reprendre » appears whenever an operation may be
    /// under way, since it only reads.
    @ViewBuilder
    private func checkoutSection(_ reservation: ReservationView, stale: Bool) -> some View {
        let listed = !stale && reservation.actions.contains(.checkout)
        let resumable = model.isResumable(reservation.currentOperationId)
        let explanation = String(localized: "Vous pouvez faire une nouvelle tentative. Aucune porte ne s’ouvre sans le code du casier.")
        if listed, let finished = model.finishedAttempt {
            let step = OperationStep(finished, kind: .checkout, compartment: GuidedOperation.Context(reservation.asset).compartment,
                                     assetName: reservation.asset.model.name)
            OperationNotice(title: step.title, detail: explanation, symbol: "arrow.counterclockwise")
                .accessibilityIdentifier("activity.checkout.notice")
        } else if listed, let attempt = model.offlineAttemptAt {
            OperationNotice(title: String(localized: "Essai de \(AegisTime.laboratoryTime(attempt)) : le casier était hors ligne."),
                            detail: explanation, symbol: "wifi.exclamationmark")
                .accessibilityIdentifier("activity.checkout.notice")
        } else if !stale, !listed, !resumable, reservation.status == .known(.active) {
            OperationNotice(title: String(localized: "Retrait indisponible pour le moment. Actualisez pour vérifier à nouveau."),
                            symbol: "lock.fill")
                .accessibilityIdentifier("activity.checkout.notice")
        }
        if resumable, let id = reservation.currentOperationId {
            LeadButton(action: { model.resumeOperation(id) }) { Text("Reprendre") }
                .accessibilityLabel(Text("Reprendre le retrait"))
                .accessibilityIdentifier("activity.resume")
        } else if listed {
            LeadButton(busy: model.preparing == .checkout, action: { Task { await model.prepareCheckout() } }) {
                if model.finishedAttempt != nil || model.offlineAttemptAt != nil {
                    Text("Nouvelle tentative de retrait")
                } else {
                    Text("Préparer le retrait")
                }
            }
            .disabled(!model.canPrepareCheckout && model.preparing != .checkout)
            .accessibilityIdentifier("activity.checkout")
        } else {
            LeadButton(action: {}) { Label("Préparer le retrait", systemImage: "lock.fill") }
                .disabled(true)
                .accessibilityIdentifier("activity.checkout")
        }
    }

    static func title(_ failure: CatalogFailure) -> String {
        switch failure {
        case .unreachable: String(localized: "Connexion au service impossible. Vérifiez le réseau.")
        case .service: String(localized: "Le service n’a pas pu charger votre activité.")
        case .forbidden: String(localized: "Votre compte n’a pas accès à cette activité.")
        }
    }
}

/// The reservation section when there is none (artboard « Réservation ·
/// Aucune »): a glass card leading back to the equipment.
private struct NoReservationCard: View {
    let message: String
    let browse: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                IconWell(symbol: "calendar")
                Spacer()
                GlassChip(text: String(localized: "Aucune"), mark: .bar, foreground: .statusNeutralText,
                          fill: .statusNeutralFill, markColour: .neutralIcon)
            }
            Text("Réservation")
                .font(.title3.weight(.semibold))
                .foregroundStyle(Color.brandText)
                .accessibilityAddTraits(.isHeader)
            Text(message)
                .font(.subheadline)
                .foregroundStyle(Glass.secondaryText)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityIdentifier("activity.empty")
            GlassButton(kind: .ghost, action: browse) { Text("Parcourir les équipements") }
                .padding(.top, 4)
                .accessibilityIdentifier("activity.browse")
        }
        .padding(.horizontal, 18)
        .padding(.top, 16)
        .padding(.bottom, 18)
        .frame(maxWidth: .infinity, alignment: .leading)
        .glassPanel()
        .accessibilityElement(children: .contain)
    }
}

private struct AssetHeading: View {
    let asset: AssetSummary

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(verbatim: asset.model.name.unbroken)
                .font(.title2.weight(.semibold))
                .tracking(-0.3)
                .accessibilityAddTraits(.isHeader)
                .accessibilityLabel(Text(verbatim: asset.model.name))
                .accessibilityIdentifier("activity.asset.name")
            Text(verbatim: AssetPresentation.identityLine(code: asset.assetCode, model: asset.model).unbroken)
                .font(.subheadline.monospaced())
                .leadSecondary()
                .accessibilityLabel(Text(verbatim: AssetPresentation.identityLine(code: asset.assetCode,
                                                                                  model: asset.model)))
        }
        .fixedSize(horizontal: false, vertical: true)
    }
}

/// « À retourner en cellule A1 · casier AEGIS-DEMO-01 »: the codes never
/// break inside. At the accessibility sizes the locker code, wider than the
/// card at AX5, takes a line of its own, sized down to fit it (#271). One
/// `Text` all the same: as separate views, the audit reported a contrast
/// issue under the tab bar without an element to measure.
private struct CellLine: View {
    enum Purpose { case checkout, `return` }

    let placement: PlacementSummary?
    let purpose: Purpose
    @Environment(\.dynamicTypeSize) private var typeSize
    @State private var width: CGFloat = 0

    var body: some View {
        Group {
            if let placement {
                text(placement)
                    .accessibilityLabel(Text(verbatim: line(placement.compartmentCode, placement.lockerCode)))
            } else {
                Text(verbatim: AssetPresentation.compartment(nil))
            }
        }
        .font(.callout)
        .leadSecondary()
        .fixedSize(horizontal: false, vertical: true)
        .frame(maxWidth: .infinity, alignment: .leading)
        .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { width = $0 }
        .accessibilityIdentifier("activity.cell")
    }

    private func text(_ placement: PlacementSummary) -> Text {
        let cell = placement.compartmentCode.unbroken, locker = placement.lockerCode.unbroken
        guard typeSize.isAccessibilitySize else { return Text(verbatim: line(cell, locker)) }
        return Text(verbatim: lead(cell) + "\n") + Text(verbatim: locker).font(.system(size: lockerSize(locker)))
    }

    /// The callout size, or less where the code is wider than the line.
    private func lockerSize(_ locker: String) -> CGFloat {
        let category = UIContentSizeCategory(typeSize)
        let callout = UIFont.preferredFont(forTextStyle: .callout,
                                           compatibleWith: UITraitCollection(preferredContentSizeCategory: category))
        let natural = (locker as NSString).size(withAttributes: [.font: callout]).width
        guard width > 0, natural > width else { return callout.pointSize }
        return (callout.pointSize * width / natural * 0.98).rounded(.down)
    }

    private func line(_ cell: String, _ locker: String) -> String {
        switch purpose {
        case .checkout: String(localized: "À retirer en cellule \(cell) · casier \(locker)")
        case .return: String(localized: "À retourner en cellule \(cell) · casier \(locker)")
        }
    }

    /// The same sentence without the locker code, which follows on its own line.
    private func lead(_ cell: String) -> String {
        switch purpose {
        case .checkout: String(localized: "À retirer en cellule \(cell) · casier")
        case .return: String(localized: "À retourner en cellule \(cell) · casier")
        }
    }
}

/// An open loan (handoff §6): amber lead when overdue, blue otherwise.
/// Return equipment follows `RETURN`; « Reprendre » appears whenever its
/// return may be under way, since it only reads. The overdue card stays
/// still: no pulse draws attention to it.
private struct LoanCard: View {
    let model: ActivityViewModel
    let loan: LoanView
    let stale: Bool

    var body: some View {
        let inProgress = model.isInProgress(loan.currentOperationId)
        LeadCard(tone: loan.overdue && !inProgress ? .overdue : .operation) {
            SplitRow {
                chip(inProgress: inProgress)
            } trailing: {
                due
            }
            AssetHeading(asset: loan.asset)
            if loan.overdue, loan.status != .known(.returnPending) {
                OverdueFigure(dueAt: loan.dueAt)
            }
            Group {
                if loan.status == .known(.returnPending) {
                    Text("Retour en attente de vérification.")
                } else if !loan.overdue {
                    Text("Retour prévu à \(AegisTime.laboratoryTime(loan.dueAt))")
                }
            }
            .font(.body.weight(.semibold))
            .fixedSize(horizontal: false, vertical: true)
            CellLine(placement: loan.asset.placement, purpose: .return)
            if inProgress {
                Label("Suivi masqué. L’opération n’est pas annulée.", systemImage: "eye.slash")
                    .font(.subheadline)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier("activity.loan.operation.hidden")
            }
            returnSection
        }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("activity.loan")
    }

    @ViewBuilder
    private func chip(inProgress: Bool) -> some View {
        if inProgress {
            LeadChip(text: String(localized: "Retour en cours"), mark: .ring)
                .accessibilityIdentifier("activity.operation.status")
        } else if loan.overdue {
            LeadChip(text: stale ? String(localized: "Dernier état : Prêt en retard") : String(localized: "Prêt en retard"),
                     mark: .diamond)
                .accessibilityIdentifier("asset.status")
        } else {
            LeadChip(text: stale ? String(localized: "Dernier état : \(AssetStatus.borrowedByYou.label)")
                                 : AssetStatus.borrowedByYou.label)
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(StatusChip.spoken(.borrowedByYou, stale: stale))
                .accessibilityIdentifier("asset.status")
        }
    }

    /// « dû le 25 nov. 2026 à 17 h 15 HNE », from the server's `dueAt`.
    private var due: some View {
        Text("dû le \(AegisTime.laboratoryDateTime(loan.dueAt))")
            .font(.subheadline)
            .leadSecondary()
            .fixedSize(horizontal: false, vertical: true)
            .accessibilityIdentifier("activity.loan.due")
    }

    /// §6 « Prêt actif », « Retour indisponible » and « Retour en attente »:
    /// the notice that explains the button, then the button. A
    /// `RETURN_PENDING` loan offers a new return only when the server lists
    /// `RETURN` (Q2, doc 09 §8.10).
    @ViewBuilder
    private var returnSection: some View {
        let listed = !stale && loan.actions.contains(.return)
        let resumable = model.isResumable(loan.currentOperationId)
        let active = loan.status == .known(.active)
        if !stale, !listed, !resumable, active {
            OperationNotice(title: String(localized: "Retour indisponible pour le moment. Actualisez pour vérifier à nouveau."),
                            symbol: "lock.fill")
                .accessibilityIdentifier("activity.return.notice")
        }
        if resumable, let id = loan.currentOperationId {
            LeadButton(action: { model.resumeOperation(id) }) { Text("Reprendre") }
                .accessibilityLabel(Text("Reprendre le retour"))
                .accessibilityIdentifier("activity.loan.resume")
        } else if listed {
            LeadButton(busy: model.preparing == .return, action: { Task { await model.prepareReturn() } }) {
                Text("Retourner l’équipement")
            }
            .disabled(!model.canPrepareReturn && model.preparing != .return)
            .accessibilityIdentifier("activity.return")
        } else if active {
            LeadButton(action: {}) { Label("Retourner l’équipement", systemImage: "lock.fill") }
                .disabled(true)
                .accessibilityIdentifier("activity.return")
        }
    }
}

/// « 7 j 23 h de retard »: how long ago the server's `dueAt` passed, on the
/// device clock, to the minute. The server alone says a loan is overdue.
private struct OverdueFigure: View {
    let dueAt: Date

    @ScaledMetric(relativeTo: .largeTitle) private var size: CGFloat = 52
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        TimelineView(.everyMinute) { context in
            let text = Self.duration(from: dueAt, to: context.date)
            // Kept whole on one line where it fits, the unit after it; at the
            // accessibility sizes the unit takes its own line.
            AnyLayout(typeSize.isAccessibilitySize
                      ? AnyLayout(VStackLayout(alignment: .leading, spacing: 2))
                      : AnyLayout(HStackLayout(alignment: .firstTextBaseline, spacing: 8))) {
                figure(text)
                unit
            }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(Text("En retard de \(Self.spoken(from: dueAt, to: context.date))"))
            .accessibilityIdentifier("activity.loan.overdue")
        }
    }

    private func figure(_ text: String) -> some View {
        Text(verbatim: text)
            .font(.system(size: size, weight: .semibold))
            .tracking(-2)
            .fixedSize(horizontal: false, vertical: true)
    }

    private var unit: some View {
        Text("de retard")
            .font(.callout)
            .leadSecondary()
    }

    static func duration(from due: Date, to now: Date) -> String {
        let minutes = max(0, Int(now.timeIntervalSince(due) / 60))
        let days = minutes / 1440, hours = (minutes % 1440) / 60
        if days > 0 { return "\(days)\u{00A0}j \(hours)\u{00A0}h" }
        if hours > 0 { return "\(hours)\u{00A0}h \(minutes % 60)\u{00A0}min" }
        return "\(minutes % 60)\u{00A0}min"
    }

    static func spoken(from due: Date, to now: Date) -> String {
        let seconds = max(0, Int(now.timeIntervalSince(due) / 60) * 60)
        return Duration.seconds(seconds).formatted(.units(allowed: [.days, .hours, .minutes], width: .wide,
                                                          maximumUnitCount: 2))
    }
}

private struct FeedbackNote: View {
    let feedback: ActivityViewModel.Feedback

    var body: some View {
        let (text, isError) = content
        Label {
            Text(text).fixedSize(horizontal: false, vertical: true)
        } icon: {
            Image(systemName: isError ? "exclamationmark.circle.fill" : "checkmark.circle.fill")
        }
        .font(.subheadline.weight(.semibold))
        .foregroundStyle(isError ? Color.errorText : Color.brandText)
        .padding(.horizontal, 13)
        .padding(.vertical, 11)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(isError ? Color.errorFill : Color.brandField,
                    in: RoundedRectangle(cornerRadius: 10, style: .continuous))
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier("activity.feedback")
    }

    private var content: (String, Bool) {
        switch feedback {
        case let .created(reservation): (ActivityViewModel.confirmation(reservation), false)
        case .cancelled: (String(localized: "Réservation annulée."), false)
        case let .cancelFailed(problem): (problem.message, true)
        case let .preparationFailed(problem, compartment): (problem.message(compartment: compartment), true)
        }
    }
}
