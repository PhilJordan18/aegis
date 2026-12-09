import SwiftUI

struct RestoringView: View {
    var body: some View {
        ZStack {
            AmbientBackground()
            VStack(spacing: 16) {
                BrandLockup()
                ProgressView()
                Text("Reprise de la session…")
                .fixedSize(horizontal: false, vertical: true)
                    .font(.headline)
                    .foregroundStyle(Color.brandText)
            }
            .accessibilityElement(children: .combine)
            .accessibilityIdentifier("session.restoring")
        }
    }
}

/// The stored token is kept but was not checked: the session is not
/// presented as verified and no business action is offered.
struct OfflineResumeView: View {
    let session: SessionModel
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        EntryScreen(compact: typeSize.isAccessibilitySize) {
            Group {
                if isUnreachable {
                    Text("Connexion au service impossible")
                } else {
                    Text("Le service ne répond pas correctement")
                }
            }
                .fixedSize(horizontal: false, vertical: true)
                .font(.title2.weight(.semibold))
                .foregroundStyle(Color.brandText)
                .accessibilityAddTraits(.isHeader)
            Group {
                if isUnreachable {
                    Text("Votre session est conservée, mais elle n’a pas pu être vérifiée. Aucune action n’est possible hors ligne.")
                } else {
                    Text("Votre session est conservée, mais elle n’a pas pu être vérifiée : le service a répondu par une erreur. Aucune action n’est possible pour le moment.")
                }
            }
                .font(.subheadline)
                .foregroundStyle(Glass.secondaryText)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityIdentifier("resume.message")
                .padding(.top, 8)
            Button {
                Task { await session.retryResume() }
            } label: {
                Text("Réessayer")
            }
            .buttonStyle(GlassButtonStyle(kind: .solid, busy: session.isResuming))
            .allowsHitTesting(!session.isResuming)
            .accessibilityIdentifier("resume.retry")
            .padding(.top, 24)
            Button("Se déconnecter") { session.signOut() }
                .buttonStyle(GlassButtonStyle(kind: .ghost))
                .accessibilityIdentifier("resume.signOut")
                .padding(.top, 12)
        }
        .onAppear {
            AccessibilityNotification.Announcement(isUnreachable
                ? String(localized: "Connexion au service impossible")
                : String(localized: "Le service ne répond pas correctement")).post()
        }
    }

    /// The network is named only when the service could not be reached (#247).
    private var isUnreachable: Bool { session.resumeFailure == .unreachable }
}

/// U6: an administrator account belongs to Aegis Manager. Its token was not
/// kept and no data was loaded.
struct WrongRoleView: View {
    let session: SessionModel
    let email: String
    let isAdministrator: Bool
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        EntryScreen(compact: typeSize.isAccessibilitySize) {
            Text("Accès réservé aux techniciens")
                .fixedSize(horizontal: false, vertical: true)
                .font(.title2.weight(.semibold))
                .foregroundStyle(Color.brandText)
                .accessibilityAddTraits(.isHeader)
                .accessibilityIdentifier("wrongRole.title")
            NoticeBanner(
                message: isAdministrator
                    ? String(localized: "Ce compte administrateur s’utilise dans Aegis Manager sur le Web. Aucune donnée n’a été chargée.")
                    : String(localized: "Ce compte n’a pas accès à l’application Aegis. Aucune donnée n’a été chargée."),
                isError: true)
                .padding(.top, 14)
            VStack(alignment: .leading, spacing: 2) {
                Text("Compte utilisé")
                .fixedSize(horizontal: false, vertical: true)
                    .font(.footnote.weight(.medium))
                    .foregroundStyle(Glass.secondaryText)
                Text(verbatim: email)
                .fixedSize(horizontal: false, vertical: true)
                    .foregroundStyle(Color.brandText)
            }
            .accessibilityElement(children: .combine)
            .padding(.top, 18)
            Button("Se connecter avec un autre compte") { session.useAnotherAccount() }
                .buttonStyle(GlassButtonStyle(kind: .solid))
                .accessibilityIdentifier("wrongRole.another")
                .padding(.top, 24)
        }
    }
}

/// Server profile, service diagnostic, and local session sign-out.
struct AccountView: View {
    let session: SessionModel
    let profile: UserProfile
    let health: HealthViewModel
    var identity = AppIdentity.read()

    @State private var confirmsSignOut = false
    private let language = LanguagePreference.shared

    var body: some View {
        NavigationStack {
            List {
                Section {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(verbatim: profile.displayName)
                            .font(.title3.weight(.semibold))
                            .accessibilityIdentifier("account.name")
                        Text(verbatim: profile.email)
                            .foregroundStyle(Glass.secondaryText)
                    }
                    .padding(.vertical, 4)
                    .accessibilityElement(children: .combine)
                    // Token colours: the system secondary grey and red measure
                    // below 4.5:1 on the panel.
                    LabeledContent("Rôle") { Text(Self.role(profile.role)).foregroundStyle(Glass.secondaryText) }
                        .accessibilityIdentifier("account.role")
                    LabeledContent("Niveau d’accès") {
                        Text(Self.accessLevel(profile.maximumAccessLevel)).foregroundStyle(Glass.secondaryText)
                    }
                }
                .glassRow()

                Self.heading("Réglages")

                // One group, as on the board: language, then the service.
                Section {
                    LanguageRow(language: language)
                    NavigationLink {
                        HealthView(model: health)
                    } label: {
                        // The token, not the accent tint: 3.40:1 on the dark panel.
                        Label {
                            Text("État du service")
                        } icon: {
                            Image(systemName: "server.rack").foregroundStyle(Color.brandAccent)
                        }
                    }
                }
                .glassRow()

                Self.heading("Sécurité")

                Section {
                    NavigationLink {
                        PasswordChangeView(session: session, email: profile.email)
                    } label: {
                        Label {
                            Text("Changer le mot de passe")
                        } icon: {
                            Image(systemName: "key").foregroundStyle(Color.brandAccent)
                        }
                    }
                    .accessibilityIdentifier("account.password")
                }
                .glassRow()

                Self.heading("À propos")

                Section {
                    LabeledContent("Version") {
                        Text(verbatim: "\(identity.version) (\(identity.build))").foregroundStyle(Glass.secondaryText)
                    }
                    .accessibilityIdentifier("account.version")
                    LabeledContent("Environnement") {
                        Text(identity.environmentName).foregroundStyle(Glass.secondaryText)
                    }
                    .accessibilityIdentifier("account.environment")
                }
                .glassRow()

                Section {
                    // The danger row of the V3 board: centred, semibold.
                    Button(role: .destructive) { confirmsSignOut = true } label: {
                        Text("Se déconnecter")
                            .fontWeight(.semibold)
                            .frame(maxWidth: .infinity)
                    }
                        .foregroundStyle(Color.errorText)
                        .accessibilityIdentifier("account.signOut")
                }
                .glassRow()
            }
            .glassListCanvas()
            .navigationTitle("Compte")
            .alert("Vous déconnecter ?", isPresented: $confirmsSignOut) {
                Button("Annuler", role: .cancel) {}
                Button("Se déconnecter", role: .destructive) { session.signOut() }
            } message: {
                Text("La déconnexion n’annule pas les réservations ou les prêts en cours.")
            }
        }
    }

    /// A heading row rather than a section header, whose font does not
    /// follow every Dynamic Type size.
    private static func heading(_ title: String.LocalizationValue) -> some View {
        Section {
            // The `.sec` heading of the board, uppercased as text so the
            // audits measure what is drawn; VoiceOver reads the original.
            let text = String(localized: title)
            Text(verbatim: text.localizedUppercase)
                .font(.footnote.weight(.semibold))
                .tracking(0.5)
                // The ink, not the secondary grey: on the canvas, over the
                // light ambient glow, the grey measured 4.21:1 at AX5.
                .foregroundStyle(Color.brandText)
                .accessibilityLabel(Text(verbatim: text))
                .accessibilityAddTraits(.isHeader)
                .listRowBackground(Color.clear)
                .listRowInsets(EdgeInsets(top: 0, leading: 20, bottom: 0, trailing: 20))
        }
        .listSectionSpacing(.custom(4))
    }

    static func role(_ role: UserProfile.Role) -> LocalizedStringKey {
        switch role {
        case .technician: "Technicien"
        case .admin: "Administrateur"
        case .other: "Rôle inconnu"
        }
    }

    static func accessLevel(_ level: UserProfile.AccessLevel) -> LocalizedStringKey {
        switch level {
        case .standard: "Standard"
        case .restricted: "Restreint"
        case .other: "Niveau inconnu"
        }
    }
}
