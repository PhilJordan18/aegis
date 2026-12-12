package ca.aegis.control.audit;

/** The subject types written so far; the complete list is {@code ck_audit_events_subject_type}. */
public enum AuditSubjectType {
    USER,
    ASSET_MODEL,
    ASSET,
    ASSET_IDENTIFIER,
    OPERATING_SCHEDULE,
    RESERVATION,
    LOAN,
    LOCKER_OPERATION,
    /** ADR-021: a refused Manager opening, which created no operation. */
    COMPARTMENT,
    COMMAND_OUTBOX,
    ANOMALY,
    LOCAL_ACCESS_CHALLENGE,
    HUB_DISPLAY_OUTBOX,
    INBOUND_DEVICE_MESSAGE
}
