/**
 * Whether a fill level is a warning: at or below `low` - a cistern before it is empty - or at or above `high` -
 * a septic tank before it runs over (#764). A tank may have both, and one without either never warns.
 *
 * @param value the level, `null` if it is not known
 * @param low the warning level from below, `null` for none
 * @param high the warning level from above, `null` for none
 */
export function isTankWarning(value: number | null, low: number | null, high: number | null): boolean {
    if (value === null) {
        return false;
    }
    return (low !== null && value <= low) || (high !== null && value >= high);
}
