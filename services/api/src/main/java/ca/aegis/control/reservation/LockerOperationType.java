package ca.aegis.control.reservation;

/** Types of document 09, section 8.5, as {@code ck_locker_operations_type} stores them. */
enum LockerOperationType {
    CHECKOUT,
    RETURN,
    /** ADR-021: a Manager's remote opening, without reservation, loan or local proof. */
    MANAGER_OPEN
}
