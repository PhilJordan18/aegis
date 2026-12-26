import SwiftUI

/// Native sign-in of the approved handoff (docs/design/mobile-entree).
struct SignInView: View {
    @Bindable var session: SessionModel
    var initialFocus: SessionModel.Field?

    @FocusState private var focus: SessionModel.Field?
    /// VoiceOver focus follows the first invalid field; the keyboard focus alone
    /// does not move the VoiceOver cursor.
    @AccessibilityFocusState private var voiceOverFocus: SessionModel.Field?
    @State private var revealsPassword = false
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        EntryScreen(compact: focus != nil || typeSize.isAccessibilitySize) {
            heading

            if let notice = session.notice {
                NoticeBanner(message: SignInText.message(for: notice), isError: SignInText.isError(notice))
                    .padding(.top, 14)
            }

            // V3 (#267): the fields and the button share one glass card.
            VStack(alignment: .leading, spacing: 16) {
                fields
                SubmitButton(session: session, submit: submit)
            }
            .padding(.horizontal, 18)
            .padding(.vertical, 20)
            .glassPanel()
            .padding(.top, 20)

            FootNote(text: Text("Compte fourni par votre administrateur."))
                .padding(.top, 17)
        }
        .onAppear {
            if let initialFocus { focus = initialFocus }
            // Expiry, invalid session and sign-out set the notice before this
            // screen appears; onChange would not see it.
            if let notice = session.notice {
                AccessibilityNotification.Announcement(SignInText.message(for: notice)).post()
            }
        }
        .onChange(of: session.notice) { _, notice in
            guard let notice else { return }
            AccessibilityNotification.Announcement(SignInText.message(for: notice)).post()
        }
        .onChange(of: session.isSubmitting) { _, submitting in
            if submitting {
                AccessibilityNotification.Announcement(String(localized: "Connexion en cours")).post()
            }
        }
        .onChange(of: session.retryAvailableAt) { old, new in
            if old != nil, new == nil {
                AccessibilityNotification.Announcement(String(localized: "Vous pouvez réessayer.")).post()
            }
        }
    }

    @ViewBuilder
    private var heading: some View {
        // Uppercased as text, not with textCase, so layout and audits measure
        // what is drawn; VoiceOver reads the sentence-case original.
        Text(verbatim: String(localized: "Espace technicien").localizedUppercase)
            .fixedSize(horizontal: false, vertical: true)
            .font(.caption.weight(.semibold))
            .tracking(1.6)
            .accessibilityLabel(Text("Espace technicien"))
            .foregroundStyle(Glass.secondaryText)
            .padding(.bottom, 9)
        Text("Connexion")
            .fixedSize(horizontal: false, vertical: true)
            .font(.title.weight(.semibold))
            .foregroundStyle(Color.brandText)
            .accessibilityAddTraits(.isHeader)
            .padding(.bottom, 7)
        Text("Vos équipements. Votre activité.")
            .font(.subheadline)
            .foregroundStyle(Glass.secondaryText)
            .fixedSize(horizontal: false, vertical: true)
    }

    private var fields: some View {
        VStack(spacing: 16) {
            FieldRow(label: "Adresse courriel", error: session.emailError, focused: focus == .email) {
                TextField("Adresse courriel", text: edits(\.email, .email),
                          prompt: Text(verbatim: String(localized: "nom@entreprise.ca")).foregroundStyle(Glass.secondaryText))
                    .textContentType(.username)
                    .keyboardType(.emailAddress)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .submitLabel(.next)
                    .focused($focus, equals: .email)
                    .onSubmit { focus = .password }
                    .frame(minHeight: 30)
                    .accessibilityLabel(Text("Adresse courriel"))
                    .accessibilityFocused($voiceOverFocus, equals: .email)
                    .accessibilityIdentifier("signin.email")
            }
            FieldRow(label: "Mot de passe", error: session.passwordError, focused: focus == .password) {
                HStack(spacing: 4) {
                    Group {
                        // The persistent label names the field: no repeated placeholder.
                        if revealsPassword {
                            TextField("Mot de passe", text: edits(\.password, .password), prompt: Text(verbatim: ""))
                                .autocorrectionDisabled()
                                .textInputAutocapitalization(.never)
                        } else {
                            SecureField("Mot de passe", text: edits(\.password, .password), prompt: Text(verbatim: ""))
                        }
                    }
                    .textContentType(.password)
                    .submitLabel(.go)
                    .focused($focus, equals: .password)
                    .onSubmit(submit)
                    .frame(minHeight: 30)
                    // An empty prompt would otherwise leave the field unnamed.
                    .accessibilityLabel(Text("Mot de passe"))
                    .accessibilityFocused($voiceOverFocus, equals: .password)
                    .accessibilityIdentifier("signin.password")

                    Button {
                        revealsPassword.toggle()
                    } label: {
                        Image(systemName: revealsPassword ? "eye.slash" : "eye")
                            .frame(width: 44, height: 44)
                            .contentShape(Rectangle())
                    }
                    .foregroundStyle(Glass.secondaryText)
                    .accessibilityLabel(revealsPassword ? Text("Masquer le mot de passe") : Text("Afficher le mot de passe"))
                    .accessibilityIdentifier("signin.reveal")
                    .padding(.vertical, -10)
                }
            }
        }
        .disabled(session.isSubmitting)
    }

    /// User edits withdraw the field's error; programmatic changes (trimming,
    /// clearing after a refusal) do not.
    private func edits(_ keyPath: ReferenceWritableKeyPath<SessionModel, String>,
                       _ field: SessionModel.Field) -> Binding<String> {
        Binding(get: { session[keyPath: keyPath] },
                set: { newValue in
                    // Focus changes can write back the same value: not an edit.
                    guard newValue != session[keyPath: keyPath] else { return }
                    session[keyPath: keyPath] = newValue
                    session.edited(field)
                })
    }

    private func submit() {
        revealsPassword = false
        Task {
            await session.signIn()
            if session.emailError != nil {
                focus = .email
                voiceOverFocus = .email
            } else if session.passwordError != nil || session.notice == .rejected {
                focus = .password
                voiceOverFocus = .password
            }
        }
    }
}

private struct FieldRow<Input: View>: View {
    let label: LocalizedStringKey
    let error: FieldError?
    let focused: Bool
    @ViewBuilder let input: Input

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            FieldLabel(text: label)
            input
                .font(.body)
                .foregroundStyle(Color.brandText)
                .fieldSurface(focused: focused, invalid: error != nil)
            if let error {
                // Read right after its field by VoiceOver.
                Label(SignInText.message(for: error), systemImage: "exclamationmark.circle.fill")
                    .font(.footnote)
                    .foregroundStyle(Color.errorText)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier("signin.fieldError")
            }
        }
    }
}

private struct SubmitButton: View {
    let session: SessionModel
    let submit: () -> Void

    var body: some View {
        // V3 pill: the label stays readable and the sheen runs while busy.
        Button(action: submit) {
            Text(session.isSubmitting ? "Connexion…" : "Se connecter")
        }
        .buttonStyle(GlassButtonStyle(kind: .solid, busy: session.isSubmitting))
        .disabled(session.isRateLimited)
        // Busy stays legible: the model ignores repeated submissions instead of
        // dimming the control.
        .accessibilityLabel(session.isSubmitting ? Text("Connexion en cours") : Text("Se connecter"))
        .accessibilityIdentifier("signin.submit")
    }
}
