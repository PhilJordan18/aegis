package ca.aegis.control.reservation;

import java.util.Map;
import java.util.UUID;

import jakarta.servlet.http.HttpServletRequest;

import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

import tools.jackson.databind.JsonNode;

import ca.aegis.control.identity.CurrentAccount;
import ca.aegis.control.reservation.ManagerOpening.Opened;
import ca.aegis.control.reservation.ManagerOpening.Refused;
import ca.aegis.control.shared.idempotency.IdempotencyService;
import ca.aegis.control.shared.idempotency.IdempotentRequest;
import ca.aegis.control.shared.idempotency.IdempotentResource;
import ca.aegis.control.shared.idempotency.IdempotentResult;
import ca.aegis.control.shared.web.InvalidRequestException;
import ca.aegis.control.shared.web.Problems;
import ca.aegis.control.shared.web.SensitiveRequestValidator;

/** Document 09, section 16.3 (ADR-021), reserved to administrators by {@code ApiRoutes}. */
@RestController
class ManagerOpeningController {

    static final int REASON_MIN = 10;
    static final int REASON_MAX = 500;

    private final ManagerOpening openings;
    private final IdempotencyService idempotency;
    private final SensitiveRequestValidator validator;
    private final Problems problems;

    ManagerOpeningController(ManagerOpening openings, IdempotencyService idempotency,
            SensitiveRequestValidator validator, Problems problems) {
        this.openings = openings;
        this.idempotency = idempotency;
        this.validator = validator;
        this.problems = problems;
    }

    /**
     * Only the reason enters the request hash: an unsalted hash of the password would be an offline guessing oracle
     * kept for 24 hours. Only a 202 is kept with the key; a refusal commits its audit and releases the key.
     */
    @PostMapping(path = "/api/v1/admin/lockers/{lockerId}/compartments/{compartmentId}/manager-openings",
            consumes = MediaType.APPLICATION_JSON_VALUE)
    ResponseEntity<JsonNode> open(IdempotentRequest idempotentRequest, @AuthenticationPrincipal CurrentAccount manager,
            @PathVariable UUID lockerId, @PathVariable UUID compartmentId,
            @RequestBody ManagerOpeningRequest request, HttpServletRequest servlet) {
        validator.validate(request);
        int length = trimmedLength(request.reason());
        if (length < REASON_MIN || length > REASON_MAX) {
            throw InvalidRequestException.of("reason", "SIZE",
                    "Le motif doit contenir de 10 à 500 caractères, espaces extérieurs exclus.");
        }
        long[] retryAfter = {0};
        ResponseEntity<JsonNode> response = idempotency.execute(idempotentRequest,
                Map.of("reason", request.reason()), () -> switch (openings.open(manager, lockerId, compartmentId,
                        request.reason(), request.currentPassword())) {
                    case Opened opened -> IdempotentResult.accepted(IdempotentResource.ADMIN_LOCKER_OPERATION,
                            opened.operation().id(), opened.operation());
                    case Refused refused -> {
                        retryAfter[0] = refused.retryAfterSeconds();
                        yield IdempotentResult.rejected(problems.body(refused.error(),
                                refused.error().status().value(), servlet, null));
                    }
                });
        if (response.getStatusCode().value() != HttpStatus.TOO_MANY_REQUESTS.value() || retryAfter[0] <= 0) {
            return response;
        }
        return ResponseEntity.status(response.getStatusCode())
                .headers(headers -> {
                    headers.addAll(response.getHeaders());
                    headers.set(HttpHeaders.RETRY_AFTER, Long.toString(retryAfter[0]));
                })
                .body(response.getBody());
    }

    /** {@code char_length(btrim(reason))} of {@code ck_locker_operations_reason}: spaces only, in code points. */
    static int trimmedLength(String reason) {
        int start = 0;
        int end = reason.length();
        while (start < end && reason.charAt(start) == ' ') {
            start++;
        }
        while (end > start && reason.charAt(end - 1) == ' ') {
            end--;
        }
        return reason.codePointCount(start, end);
    }
}
