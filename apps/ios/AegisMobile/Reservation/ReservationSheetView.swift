import SwiftUI

/// What the asset sheet needs to offer a reservation and to point at
/// « Mon activité ». Built by `SignedInView`.
@MainActor
struct ReservationContext {
    let activity: ActivityViewModel
    let makeSheet: (TechnicianAsset) -> ReservationSheetViewModel
    /// The reservation was created: the sheet is closed, the activity opened.
    let reserved: (ReservationView) -> Void
    let showActivity: () -> Void
}

extension ReservationSheetViewModel: Identifiable {}

/// Reservation sheet (handoff `mobile-parcours` §5): equipment and cell →
/// « Réserver jusqu'à » → closing time → consequences of the time → locker
/// zone → the separate "no door opens" reminder → Confirm, pinned at the
/// bottom so it stays reachable at the largest text sizes.
struct ReservationSheetScreen: View {
    @Bindable var model: ReservationSheetViewModel
    let onCreated: (ReservationView) -> Void
    let onRefused: () -> Void
    let showActivity: () -> Void
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 12) {
                    equipment
                    timeCard
                    Label("La réservation n’ouvre aucune porte.", systemImage: "lock")
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(Color.brandText)
                        .fixedSize(horizontal: false, vertical: true)
                        .accessibilityIdentifier("reservation.noDoor")
                    if case let .failed(problem) = model.phase {
                        outcome(problem)
                    }
                }
                .padding(20)
                .frame(maxWidth: 640, alignment: .leading)
                .frame(maxWidth: .infinity)
            }
            .background { AmbientBackground() }
            .safeAreaInset(edge: .bottom) { confirmBar }
            .navigationTitle("Réserver")
            .navigationBarTitleDisplayMode(.inline)
            // An opaque bar: the accent link over the blue ambient glow fell
            // below 4.5:1.
            .toolbarBackground(Glass.canvas, for: .navigationBar)
            .toolbarBackground(.visible, for: .navigationBar)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Fermer") { dismiss() }
                        .foregroundStyle(Color.brandAccent)
                        .disabled(model.isSending)
                        .accessibilityIdentifier("reservation.close")
                }
            }
        }
        .interactiveDismissDisabled(model.isSending)
        .task { await model.loadHours() }
        .onChange(of: model.phase) { _, phase in
            switch phase {
            case let .created(reservation):
                onCreated(reservation)
            case let .failed(problem):
                AccessibilityNotification.Announcement(problem.message).post()
                if case .refused = problem { onRefused() }
            case .editing, .sending:
                break
            }
        }
    }

    private var equipment: some View {
        SheetCard {
            Text(verbatim: model.asset.model.name)
                .font(.title3.weight(.semibold))
                .foregroundStyle(Color.brandText)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityAddTraits(.isHeader)
            Text(verbatim: AssetPresentation.identityLine(for: model.asset))
                .font(.body.monospacedDigit())
                .foregroundStyle(Glass.secondaryText)
                .fixedSize(horizontal: false, vertical: true)
            Rectangle().fill(Glass.panelEdge).frame(height: 1).accessibilityHidden(true)
            FactRow(label: String(localized: "Cellule"), value: AssetPresentation.compartment(model.asset.placement),
                    isIdentifier: model.asset.placement != nil)
        }
    }

    private var timeCard: some View {
        SheetCard {
            Text("Réserver jusqu’à")
                .font(.headline)
                .foregroundStyle(Color.brandText)
                .accessibilityAddTraits(.isHeader)
            if model.hours == .loading {
                HStack(spacing: 8) {
                    ProgressView()
                    Text("Lecture des heures du casier…").foregroundStyle(Glass.secondaryText)
                }
                .accessibilityElement(children: .combine)
                .accessibilityIdentifier("reservation.hoursLoading")
            } else if !model.choices.isEmpty {
                Picker(selection: $model.reservedUntil) {
                    ForEach(model.choices, id: \.self) { choice in
                        Text(verbatim: AegisTime.laboratoryDayTime(choice, zone: model.zone)).tag(Optional(choice))
                    }
                } label: {
                    Text("Réserver jusqu’à")
                }
                .pickerStyle(.menu)
                .labelsHidden()
                .tint(Color.brandAccent)
                .fontWeight(.semibold)
                .disabled(model.isSending)
                .frame(minHeight: 44)
                // The `.pick` well of the board around the native menu.
                .fieldSurface()
                .accessibilityIdentifier("reservation.until")
            }
            if let hoursNote {
                Text(hoursNote)
                    .font(.subheadline)
                    .foregroundStyle(Color.brandText)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier("reservation.hours")
            }
            Text("Retirez l’équipement avant cette heure. Elle sera aussi l’heure de retour prévue.")
                .font(.subheadline)
                .foregroundStyle(Glass.secondaryText)
                .fixedSize(horizontal: false, vertical: true)
            Text("Heures du casier : \(AegisTime.zoneName(model.zone)).")
                .font(.footnote)
                .foregroundStyle(Glass.secondaryText)
                .fixedSize(horizontal: false, vertical: true)
        }
    }

    private var hoursNote: String? {
        switch model.hours {
        case .loading:
            return nil
        case let .open(closesAt?):
            return String(localized: "Fermeture du casier : \(AegisTime.laboratoryDayTime(closesAt, zone: model.zone)).")
        case .open(nil):
            return model.choices.isEmpty ? String(localized: "Aucune heure disponible aujourd’hui.") : nil
        case let .closed(nextOpensAt?):
            return String(localized: "Le casier est fermé. Réouverture à \(AegisTime.laboratoryDayTime(nextOpensAt, zone: model.zone)).")
        case .closed(nil):
            return String(localized: "Le casier est fermé. Aucun horaire d’ouverture.")
        case .unavailable:
            return model.choices.isEmpty
                ? String(localized: "Aucune heure disponible aujourd’hui.")
                : String(localized: "Heures d’ouverture indisponibles. Le service vérifiera l’heure choisie.")
        }
    }

    /// The V3 error banner, then its single action as a ghost pill.
    private func outcome(_ problem: ReservationProblem) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            Label {
                VStack(alignment: .leading, spacing: 4) {
                    Text(problem.message).font(.subheadline.weight(.semibold))
                    if let traceId = problem.traceId {
                        Text("Identifiant de suivi : \(traceId)").font(.footnote)
                    }
                }
                .fixedSize(horizontal: false, vertical: true)
            } icon: {
                Image(systemName: problem == .unreachable ? "wifi.slash" : "exclamationmark.circle.fill")
            }
            .foregroundStyle(Color.errorText)
            .bannerSurface()
            .accessibilityElement(children: .combine)
            .accessibilityIdentifier("reservation.problem")
            if problem.keepsKey {
                // The same intent: `confirm()` reuses its key.
                Button("Réessayer") { Task { await model.confirm() } }
                    .buttonStyle(GlassButtonStyle(kind: .ghost))
                    .accessibilityIdentifier("reservation.retry")
            } else if problem == .refused(.userHasReservation) {
                Button("Voir mon activité", action: showActivity)
                    .buttonStyle(GlassButtonStyle(kind: .ghost))
                    .accessibilityIdentifier("reservation.viewActivity")
            }
        }
    }

    private var confirmBar: some View {
        // Busy, the pill keeps its label and sheen and ignores taps.
        GlassButton(kind: .solid, busy: model.isSending) {
            Task { await model.confirm() }
        } label: {
            Text(model.isSending ? String(localized: "Réservation…") : String(localized: "Confirmer la réservation"))
        }
        .disabled(!model.canConfirm && !model.isSending)
        .accessibilityIdentifier("reservation.confirm")
        .padding(.horizontal, 20)
        .padding(.top, 10)
        .padding(.bottom, 8)
        .frame(maxWidth: 640)
        .frame(maxWidth: .infinity)
        // Opaque, so what scrolls under the bar is hidden by it.
        .background {
            Glass.canvas
                .overlay(alignment: .top) { Rectangle().fill(Glass.panelEdge).frame(height: 1) }
                .ignoresSafeArea()
                .accessibilityHidden(true)
        }
    }
}

/// A glass card of the sheet (`.pc`).
private struct SheetCard<Content: View>: View {
    @ViewBuilder let content: Content

    var body: some View {
        VStack(alignment: .leading, spacing: 10) { content }
            .padding(.horizontal, 18)
            .padding(.top, 16)
            .padding(.bottom, 18)
            .frame(maxWidth: .infinity, alignment: .leading)
            .glassPanel()
    }
}
