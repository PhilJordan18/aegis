package ca.aegis.control.reservation;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;

import ca.aegis.control.identity.MaxUtf8Bytes;
import ca.aegis.control.shared.web.PlainText;

/**
 * Body of document 09, section 16.3. The reason's length is checked on its trimmed value by the controller; the
 * password is never normalized nor included in a diagnostic string representation.
 */
record ManagerOpeningRequest(
        @NotBlank(message = "Le motif est requis.")
        @PlainText(multiline = true, message = "Le motif contient un caractère non autorisé.")
        String reason,
        @NotEmpty(message = "Le mot de passe actuel est requis.")
        @MaxUtf8Bytes(value = 72, message = "Le mot de passe actuel dépasse 72 octets.")
        String currentPassword) {

    @Override
    public String toString() {
        return "ManagerOpeningRequest[<redacted>]";
    }
}
