import { describe, expect, it } from 'vitest';

import { isTankWarning } from './tankWarning';

describe('isTankWarning', () => {
    it('warns at or below the level from below', () => {
        expect(isTankWarning(19, 20, null)).toBe(true);
        expect(isTankWarning(20, 20, null)).toBe(true);
        expect(isTankWarning(21, 20, null)).toBe(false);
    });

    // #764: a septic tank is worth knowing about before it runs over
    it('warns at or above the level from above', () => {
        expect(isTankWarning(79, null, 80)).toBe(false);
        expect(isTankWarning(80, null, 80)).toBe(true);
        expect(isTankWarning(95, null, 80)).toBe(true);
    });

    it('warns outside both levels and not between them', () => {
        expect(isTankWarning(5, 10, 90)).toBe(true);
        expect(isTankWarning(50, 10, 90)).toBe(false);
        expect(isTankWarning(95, 10, 90)).toBe(true);
    });

    it('never warns without a level or without a value', () => {
        expect(isTankWarning(0, null, null)).toBe(false);
        expect(isTankWarning(null, 20, 80)).toBe(false);
    });
});
