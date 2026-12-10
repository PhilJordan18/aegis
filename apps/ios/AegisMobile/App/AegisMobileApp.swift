import SwiftUI
import UIKit

@main
struct AegisMobileApp: App {
    @State private var dependencies = AppDependencies.make()

    var body: some Scene {
        WindowGroup {
            RootView(dependencies: dependencies)
        }
    }
}

/// Everything the signed-in technician reads or changes; `APIClient` conforms.
typealias TechnicianService = AssetCatalogService & ActivityService & ReservationService & LockerOperationService
    & HistoryService

/// Composition root: the real network and Keychain, replaced only by the
/// Debug-only UI-test hooks of `UITestHooks`.
@MainActor
struct AppDependencies {
    enum StartScreen { case session, health }

    let health: HealthViewModel
    /// Nil when the build has no usable API address.
    let session: SessionModel?
    let catalog: (any TechnicianService)?
    let startScreen: StartScreen
    let initialFocus: SessionModel.Field?
    let initialTab: SignedInView.Tab

    static func make() -> AppDependencies {
        let configuration = Result { () throws(APIConfiguration.Failure) in try APIConfiguration.resolve() }
        var transport: any HTTPTransport = URLSessionTransport()
        var store: any SessionStore = KeychainSessionStore()
        var startScreen = StartScreen.session
        var initialFocus: SessionModel.Field?
        var initialTab = SignedInView.Tab.equipment
        #if DEBUG
        let hooks = UITestHooks(environment: ProcessInfo.processInfo.environment)
        hooks.apply(transport: &transport, store: &store, startScreen: &startScreen, focus: &initialFocus,
                    tab: &initialTab)
        #endif

        let client = (try? configuration.get()).map { APIClient(configuration: $0, transport: transport) }
        let session = client.map { SessionModel(auth: $0, store: store) }
        return AppDependencies(health: HealthViewModel(configuration: configuration, transport: transport),
                               session: session, catalog: client, startScreen: startScreen,
                               initialFocus: initialFocus, initialTab: initialTab)
    }
}

struct RootView: View {
    let dependencies: AppDependencies

    var body: some View {
        if let session = dependencies.session, let catalog = dependencies.catalog,
           dependencies.startScreen == .session {
            SessionRootView(session: session, health: dependencies.health, catalog: catalog,
                            initialFocus: dependencies.initialFocus, initialTab: dependencies.initialTab)
        } else {
            NavigationStack { HealthView(model: dependencies.health) }
        }
    }
}

struct SessionRootView: View {
    let session: SessionModel
    let health: HealthViewModel
    let catalog: any TechnicianService
    let initialFocus: SessionModel.Field?
    let initialTab: SignedInView.Tab

    @Environment(\.scenePhase) private var scenePhase

    var body: some View {
        Group {
            switch session.phase {
            case .restoring:
                RestoringView()
            case .signIn:
                SignInView(session: session, initialFocus: initialFocus)
            case .resumeOffline:
                OfflineResumeView(session: session)
            case let .signedIn(profile):
                // A new identity per account: no list of a previous session survives.
                SignedInView(session: session, profile: profile, health: health, catalog: catalog,
                             initialTab: initialTab)
                    .id(profile.id)
            case let .wrongRole(email, isAdministrator):
                WrongRoleView(session: session, email: email, isAdministrator: isAdministrator)
            }
        }
        .task { await session.start() }
        .onChange(of: scenePhase) { _, phase in
            if phase == .active { session.checkExpiry() }
        }
    }
}

/// Signed-in technician: the three approved tabs (handoff §2).
struct SignedInView: View {
    enum Tab: Hashable { case equipment, activity, account }

    let session: SessionModel
    let profile: UserProfile
    let health: HealthViewModel
    let catalogService: any TechnicianService

    @State private var catalog: CatalogViewModel
    @State private var activity: ActivityViewModel
    @State private var tab: Tab

    init(session: SessionModel, profile: UserProfile, health: HealthViewModel,
         catalog: any TechnicianService, initialTab: Tab) {
        self.session = session
        self.profile = profile
        self.health = health
        catalogService = catalog
        _catalog = State(initialValue: CatalogViewModel(service: catalog, session: session))
        _activity = State(initialValue: ActivityViewModel(service: catalog, operations: catalog, session: session))
        _tab = State(initialValue: initialTab)
    }

    @State private var keyboardShown = false

    var body: some View {
        // The system bar is hidden for the floating glass bar of the V3
        // identity. As a bottom inset, the bar shifts the safe area of every
        // tab, so the last row of a list always scrolls clear of it.
        TabView(selection: $tab) {
            CatalogScreen(model: catalog, makeSheet: makeSheet, reservations: reservations)
                .toolbar(.hidden, for: .tabBar)
                .tag(Tab.equipment)
            ActivityScreen(model: activity, browseEquipment: { tab = .equipment },
                           makeHistory: { HistoryViewModel(service: catalogService, session: session) })
                .toolbar(.hidden, for: .tabBar)
                .tag(Tab.activity)
            AccountView(session: session, profile: profile, health: health)
                .toolbar(.hidden, for: .tabBar)
                .tag(Tab.account)
        }
        .safeAreaInset(edge: .bottom, spacing: 0) {
            // Under the keyboard, as the system bar: riding on it, the bar
            // would cover search results and the password form.
            if !keyboardShown {
                GlassTabBar(selection: $tab, items: [
                    .init(tab: .equipment, id: "equipment", title: "Équipements", symbol: "shippingbox"),
                    .init(tab: .activity, id: "activity", title: "Mon activité", symbol: "checklist"),
                    .init(tab: .account, id: "account", title: "Compte", symbol: "person.crop.circle"),
                ])
                .padding(.horizontal, 16)
                .padding(.bottom, 4)
                .frame(maxWidth: 560)
            }
        }
        .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillShowNotification)) { _ in
            keyboardShown = true
        }
        .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillHideNotification)) { _ in
            keyboardShown = false
        }
        // Read once at sign-in, so the asset sheet can name the technician's own reservation.
        .task { await activity.loadIfNeeded() }
    }

    private var reservations: ReservationContext {
        ReservationContext(
            activity: activity,
            makeSheet: { [catalogService, session] asset in
                ReservationSheetViewModel(asset: asset, service: catalogService, session: session)
            },
            reserved: { [activity, catalog] reservation in
                activity.accept(created: reservation)
                tab = .activity
                Task { await catalog.reload() }
            },
            showActivity: { tab = .activity })
    }

    private func makeSheet(_ id: UUID) -> AssetSheetViewModel {
        let initial = catalog.item(id).map {
            AssetSheetViewModel.Content(asset: $0.asset, receivedAt: $0.snapshot.receivedAt,
                                        refreshFailure: $0.snapshot.refreshFailure)
        }
        return AssetSheetViewModel(assetId: id, initial: initial, service: catalogService, session: session)
    }
}
