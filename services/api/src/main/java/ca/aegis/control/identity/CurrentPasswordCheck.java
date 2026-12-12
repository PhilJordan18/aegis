package ca.aegis.control.identity;

import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import ca.aegis.control.shared.web.ApiError;

/**
 * The current password typed again before a sensitive action (ADR-021), checked as the own password change checks it
 * (document 09, section 10.7) and within the same per-account budget. The value is never stored or logged.
 */
@Component
public class CurrentPasswordCheck {

    public enum Outcome {
        VALID,
        INVALID,
        /** The budget is spent; {@code retryAfterSeconds} tells when the next attempt counts. */
        RATE_LIMITED
    }

    public record Verdict(Outcome outcome, long retryAfterSeconds) {
    }

    private final AccountRepository accounts;
    private final PasswordEncoder encoder;
    private final PasswordChangeAttempts attempts;

    CurrentPasswordCheck(AccountRepository accounts, PasswordEncoder encoder, PasswordChangeAttempts attempts) {
        this.accounts = accounts;
        this.encoder = encoder;
        this.attempts = attempts;
    }

    /**
     * Joins the caller's transaction, which has already locked the account row: it is read here without a lock.
     *
     * @throws OwnPasswordChange.Refused {@code AUTH_TOKEN_INVALID} when the account can no longer authenticate with the
     *         credential version of its token
     */
    @Transactional(propagation = Propagation.MANDATORY)
    public Verdict verify(CurrentAccount caller, String password) {
        try {
            attempts.acquire(caller.id());
        } catch (LoginRateLimitedException limited) {
            return new Verdict(Outcome.RATE_LIMITED,
                    Math.max(1, (limited.retryAfter().toMillis() + 999) / 1000));
        }
        Account current = accounts.findById(caller.id())
                .filter(Account::canAuthenticate)
                .filter(account -> account.credentialVersion() == caller.credentialVersion())
                .orElseThrow(() -> new OwnPasswordChange.Refused(ApiError.AUTH_TOKEN_INVALID));
        return new Verdict(encoder.matches(password, current.passwordHash()) ? Outcome.VALID : Outcome.INVALID, 0);
    }
}
