import { beforeEach, describe, expect, it } from 'vitest';

import type { ViewSection } from '@iobroker/types-vis-2';

import {
    evaluateConditions,
    getSectionVisibilityRule,
    getSwitchTime,
    getVisibility,
    getWaitTime,
    getWidgetVisibilityRule,
    isInTimeOfDay,
    isVisibilityOidAttribute,
    leaveVisibility,
    parseTimeOfDay,
    type VisibilityRule,
} from './visVisibility';

const MINUTE = 60_000;
/** A moment at 12:00 of the local time */
const NOON = new Date(2027, 0, 15, 12, 0, 0).getTime();

const rule = (data: Record<string, unknown>): VisibilityRule => getWidgetVisibilityRule(data) as VisibilityRule;

/** The attributes of a state as the widgets keep them */
const state = (id: string, val: unknown, lc = 0, ts = lc): Record<string, unknown> => ({
    [`${id}.val`]: val,
    [`${id}.ts`]: ts,
    [`${id}.lc`]: lc,
});

let key = '';
let keys = 0;
beforeEach(() => {
    key = `view/w${++keys}`;
});

describe('getWidgetVisibilityRule', () => {
    it('leaves a widget with the one condition of vis-1 to the old logic', () => {
        expect(getWidgetVisibilityRule(undefined)).toBe(null);
        expect(getWidgetVisibilityRule({})).toBe(null);
        expect(
            getWidgetVisibilityRule({ 'visibility-oid': 'a.0.x', 'visibility-cond': '==', 'visibility-val': 1 }),
        ).toBe(null);
        // what the editor writes when the group is switched on
        expect(
            getWidgetVisibilityRule({
                'visibility-oid': null,
                'visibility-count': '0',
                'visibility-from': null,
                'visibility-hide-delay': null,
            }),
        ).toBe(null);
    });

    it('reads the further conditions up to the chosen number, and skips those without a state', () => {
        const result = rule({
            'visibility-oid': 'a.0.x',
            'visibility-cond': '>',
            'visibility-val': 5,
            'visibility-count': '2',
            'visibility-logic': 'or',
            'visibility-oid1': '',
            'visibility-oid2': 'a.0.y',
            'visibility-oid3': 'a.0.z',
        });
        expect(result.any).toBe(true);
        expect(result.conditions).toEqual([
            { oid: 'a.0.x', cond: '>', val: 5 },
            { oid: 'a.0.y', cond: '==', val: 1 },
        ]);
    });

    it('takes the delays in seconds, also as the text a binding gives', () => {
        expect(rule({ 'visibility-show-delay': 5, 'visibility-hide-delay': '600' })).toMatchObject({
            showDelay: 5000,
            hideDelay: 600_000,
        });
        expect(getWidgetVisibilityRule({ 'visibility-hide-delay': -5 })).toBe(null);
        expect(getWidgetVisibilityRule({ 'visibility-hide-delay': 'abc' })).toBe(null);
    });
});

describe('getSectionVisibilityRule', () => {
    it('reads the attributes of a section and compares for equality without a condition', () => {
        const section = {
            id: 's1',
            widgets: [],
            visibilityOid: 'a.0.x',
            visibilityVal: true,
            visibilityCount: 1,
            visibilityOid1: 'a.0.y',
            visibilityCond1: '<',
            visibilityVal1: 3,
        } as unknown as ViewSection;
        expect(getSectionVisibilityRule(section)?.conditions).toEqual([
            { oid: 'a.0.x', cond: '==', val: true },
            { oid: 'a.0.y', cond: '<', val: 3 },
        ]);
        expect(getSectionVisibilityRule({ id: 's1', widgets: [], visibilityOid: 'a.0.x' })).toBe(null);
    });
});

describe('isVisibilityOidAttribute', () => {
    it('knows the states of all conditions', () => {
        expect(isVisibilityOidAttribute('visibility-oid')).toBe(true);
        expect(isVisibilityOidAttribute('visibility-oid4')).toBe(true);
        expect(isVisibilityOidAttribute('visibility-val')).toBe(false);
        expect(isVisibilityOidAttribute('signals-oid-0')).toBe(false);
    });
});

describe('evaluateConditions', () => {
    const two = (logic: string): VisibilityRule =>
        rule({
            'visibility-oid': 'a.0.x',
            'visibility-cond': '>=',
            'visibility-val': 10,
            'visibility-count': 1,
            'visibility-logic': logic,
            'visibility-oid1': 'a.0.y',
            'visibility-val1': true,
        });

    it('joins the conditions by "and" and by "or"', () => {
        const states = { ...state('a.0.x', 12), ...state('a.0.y', false) };
        expect(evaluateConditions(two('and'), states, 0)).toBe(false);
        expect(evaluateConditions(two('or'), states, 0)).toBe(true);
        expect(evaluateConditions(two('and'), { ...states, 'a.0.y.val': true }, 0)).toBe(true);
        expect(evaluateConditions(two('or'), { ...state('a.0.x', 1), ...state('a.0.y', false) }, 0)).toBe(false);
    });

    it('can ask for a range with two conditions on one state', () => {
        const range = rule({
            'visibility-oid': 'a.0.x',
            'visibility-cond': '>=',
            'visibility-val': 10,
            'visibility-count': 1,
            'visibility-oid1': 'a.0.x',
            'visibility-cond1': '<',
            'visibility-val1': 20,
        });
        expect([9, 10, 19.9, 20].map(val => evaluateConditions(range, state('a.0.x', val), 0))).toEqual([
            false,
            true,
            true,
            false,
        ]);
    });

    it('says that it does not know while a value is missing that decides', () => {
        expect(evaluateConditions(two('and'), state('a.0.x', 12), 0)).toBe(null);
        expect(evaluateConditions(two('and'), state('a.0.x', 1), 0)).toBe(false);
        expect(evaluateConditions(two('or'), state('a.0.x', 12), 0)).toBe(true);
        expect(evaluateConditions(two('or'), state('a.0.x', 1), 0)).toBe(null);
    });
});

describe('time of the day', () => {
    it('reads a time', () => {
        expect(parseTimeOfDay('7:05')).toBe(425);
        expect(parseTimeOfDay(' 22:00 ')).toBe(1320);
        expect(parseTimeOfDay('06:30:15')).toBe(390);
        expect(parseTimeOfDay('24:00')).toBe(1440);
        ['', null, undefined, '24:01', '12:60', 'noon', 12].forEach(value => expect(parseTimeOfDay(value)).toBe(null));
    });

    const at = (from: unknown, to: unknown, hours: number, minutes = 0): boolean =>
        isInTimeOfDay(
            { ...rule({ 'visibility-hide-delay': 1 }), from: parseTimeOfDay(from), to: parseTimeOfDay(to) },
            new Date(2027, 0, 15, hours, minutes),
        );

    it('is shown from the start on and not at the end anymore', () => {
        expect(at('06:30', '22:00', 6, 29)).toBe(false);
        expect(at('06:30', '22:00', 6, 30)).toBe(true);
        expect(at('06:30', '22:00', 21, 59)).toBe(true);
        expect(at('06:30', '22:00', 22)).toBe(false);
    });

    it('goes over midnight, and works with one of both', () => {
        expect(at('22:00', '06:00', 23)).toBe(true);
        expect(at('22:00', '06:00', 5, 59)).toBe(true);
        expect(at('22:00', '06:00', 6)).toBe(false);
        expect(at('18:00', '', 17)).toBe(false);
        expect(at('18:00', '', 23, 59)).toBe(true);
        expect(at('', '18:00', 0)).toBe(true);
        expect(at('', '18:00', 18)).toBe(false);
    });

    it('needs no state, and looks again at the next minute', () => {
        const morning = rule({ 'visibility-from': '12:01' });
        expect(getVisibility(key, morning, {}, NOON + 20_000)).toEqual({ visible: false, next: NOON + MINUTE });
        expect(getVisibility(key, morning, {}, NOON + MINUTE)).toEqual({ visible: true, next: NOON + 2 * MINUTE });
    });
});

describe('age of a state', () => {
    it('shows the camera for a minute after the bell, also if its value stays the same', () => {
        const bell = rule({
            'visibility-oid': 'a.0.bell',
            'visibility-cond': 'updated within',
            'visibility-val': 60,
        });
        const states = state('a.0.bell', true, NOON - 86_400_000, NOON);
        expect(getVisibility(key, bell, states, NOON + 1000)).toEqual({ visible: true, next: NOON + MINUTE });
        expect(getVisibility(key, bell, states, NOON + MINUTE)).toEqual({ visible: false, next: null });
        // rung again
        expect(getVisibility(key, bell, { ...states, 'a.0.bell.ts': NOON + 90_000 }, NOON + 90_000).visible).toBe(true);
    });

    it('can ask for a new value instead of a new time', () => {
        const door = rule({ 'visibility-oid': 'a.0.x', 'visibility-cond': 'changed within', 'visibility-val': 60 });
        expect(getVisibility(key, door, state('a.0.x', true, NOON - 86_400_000, NOON), NOON).visible).toBe(false);
        expect(getVisibility(key, door, state('a.0.x', true, NOON - 1000), NOON).visible).toBe(true);
    });

    it('hides while the time is not known', () => {
        const door = rule({ 'visibility-oid': 'a.0.x', 'visibility-cond': 'changed within', 'visibility-val': 60 });
        expect(getVisibility(key, door, {}, NOON)).toEqual({ visible: false, next: null });
    });
});

describe('delay before it is hidden', () => {
    const washing = rule({
        'visibility-oid': 'a.0.runs',
        'visibility-cond': '==',
        'visibility-val': true,
        'visibility-hide-delay': 600,
    });

    it('stays ten minutes after the end and then goes', () => {
        expect(getVisibility(key, washing, state('a.0.runs', true, NOON - 1000), NOON).visible).toBe(true);
        const end = state('a.0.runs', false, NOON + MINUTE);
        expect(getVisibility(key, washing, end, NOON + MINUTE)).toEqual({ visible: true, next: NOON + 11 * MINUTE });
        expect(getVisibility(key, washing, end, NOON + 11 * MINUTE - 1).visible).toBe(true);
        expect(getVisibility(key, washing, end, NOON + 11 * MINUTE)).toEqual({ visible: false, next: null });
    });

    it('keeps the three minutes that are left when the page is opened seven minutes after the end', () => {
        const end = state('a.0.runs', false, NOON);
        expect(getVisibility(key, washing, end, NOON + 7 * MINUTE)).toEqual({
            visible: true,
            next: NOON + 10 * MINUTE,
        });
        expect(getVisibility(key, washing, end, NOON + 10 * MINUTE).visible).toBe(false);
    });

    it('stays when it starts again in between', () => {
        getVisibility(key, washing, state('a.0.runs', true, 1), NOON);
        getVisibility(key, washing, state('a.0.runs', false, NOON), NOON);
        expect(getVisibility(key, washing, state('a.0.runs', true, NOON + MINUTE), NOON + MINUTE)).toEqual({
            visible: true,
            next: null,
        });
        expect(getVisibility(key, washing, state('a.0.runs', true, NOON + MINUTE), NOON + 60 * MINUTE).visible).toBe(
            true,
        );
    });

    it('sees the end of a number while it is on the page', () => {
        const power = rule({
            'visibility-oid': 'a.0.power',
            'visibility-cond': '>',
            'visibility-val': 10,
            'visibility-hide-delay': 600,
        });
        getVisibility(key, power, state('a.0.power', 1900, NOON), NOON);
        expect(getVisibility(key, power, state('a.0.power', 3, NOON + 1000), NOON + 1000).visible).toBe(true);
        // the standby power moves on, which does not prolong it
        const standby = state('a.0.power', 2, NOON + 9 * MINUTE);
        expect(getVisibility(key, power, standby, NOON + 9 * MINUTE)).toEqual({
            visible: true,
            next: NOON + 1000 + 10 * MINUTE,
        });
        expect(getVisibility(key, power, standby, NOON + 11 * MINUTE).visible).toBe(false);
    });

    it('does not guess the end of a number that nobody saw', () => {
        const power = rule({
            'visibility-oid': 'a.0.power',
            'visibility-cond': '>',
            'visibility-val': 10,
            'visibility-hide-delay': 600,
        });
        // opened while it is off, whatever moved just now
        expect(getVisibility(key, power, state('a.0.power', 3, NOON), NOON).visible).toBe(false);
        // seen running, then another view was shown
        getVisibility(key, power, state('a.0.power', 1900, NOON), NOON);
        leaveVisibility(key);
        expect(getVisibility(key, power, state('a.0.power', 3, NOON + 60 * MINUTE), NOON + 60 * MINUTE).visible).toBe(
            false,
        );
    });

    it('goes on with the delay after another view was shown', () => {
        const power = rule({
            'visibility-oid': 'a.0.power',
            'visibility-cond': '>',
            'visibility-val': 10,
            'visibility-hide-delay': 600,
        });
        getVisibility(key, power, state('a.0.power', 1900, NOON), NOON);
        getVisibility(key, power, state('a.0.power', 3, NOON), NOON);
        leaveVisibility(key);
        // the values are not there yet
        expect(getVisibility(key, power, {}, NOON + MINUTE).visible).toBe(false);
        expect(getVisibility(key, power, state('a.0.power', 2, NOON + MINUTE), NOON + MINUTE)).toEqual({
            visible: true,
            next: NOON + 10 * MINUTE,
        });
    });

    it('sees a run that began and ended while another view was shown', () => {
        getVisibility(key, washing, state('a.0.runs', false, 1), NOON);
        leaveVisibility(key);
        const later = NOON + 60 * MINUTE;
        expect(getVisibility(key, washing, state('a.0.runs', false, later - MINUTE), later)).toEqual({
            visible: true,
            next: later + 9 * MINUTE,
        });
    });
});

describe('delay before it is shown', () => {
    const surplus = rule({
        'visibility-oid': 'a.0.power',
        'visibility-cond': '>',
        'visibility-val': 500,
        'visibility-show-delay': 30,
        'visibility-hide-delay': 60,
    });

    it('does not flicker around a limit', () => {
        const look = (val: number, seconds: number): boolean =>
            getVisibility(key, surplus, state('a.0.power', val, NOON), NOON + seconds * 1000).visible;
        expect(look(400, 0)).toBe(false);
        expect(look(510, 1)).toBe(false);
        expect(look(490, 20)).toBe(false);
        expect(look(510, 25)).toBe(false);
        expect(look(510, 54)).toBe(false);
        expect(look(510, 55)).toBe(true);
        // and the other way round
        expect(look(490, 60)).toBe(true);
        expect(look(510, 70)).toBe(true);
        expect(look(490, 80)).toBe(true);
        expect(look(490, 139)).toBe(true);
        expect(look(490, 140)).toBe(false);
    });

    it('shows at once what was fulfilled before the page was opened', () => {
        expect(getVisibility(key, surplus, state('a.0.power', 800, NOON), NOON).visible).toBe(true);
    });
});

describe('getSwitchTime', () => {
    const both = rule({
        'visibility-oid': 'a.0.x',
        'visibility-cond': '==',
        'visibility-val': true,
        'visibility-count': 1,
        'visibility-oid1': 'a.0.y',
        'visibility-val1': true,
    });

    it('goes back through the changes to the one that made the difference', () => {
        // y went off first and x later: together they were not fulfilled since y
        expect(getSwitchTime(both, { ...state('a.0.x', false, 200), ...state('a.0.y', false, 100) }, 500)).toBe(100);
        expect(getSwitchTime(both, { ...state('a.0.x', true, 200), ...state('a.0.y', false, 100) }, 500)).toBe(null);
        expect(getSwitchTime(both, { ...state('a.0.x', true, 200), ...state('a.0.y', true, 100) }, 500)).toBe(200);
    });

    it('does not go beyond a number, whose value before nobody knows', () => {
        const mixed = rule({
            'visibility-oid': 'a.0.x',
            'visibility-cond': '==',
            'visibility-val': true,
            'visibility-count': 1,
            'visibility-oid1': 'a.0.n',
            'visibility-cond1': '>',
            'visibility-val1': 5,
        });
        expect(getSwitchTime(mixed, { ...state('a.0.x', false, 100), ...state('a.0.n', 9, 200) }, 500)).toBe(null);
        expect(getSwitchTime(mixed, { ...state('a.0.x', false, 200), ...state('a.0.n', 9, 100) }, 500)).toBe(200);
    });

    it('takes a time of a server whose clock is ahead for now', () => {
        expect(getSwitchTime(both, { ...state('a.0.x', false, 900), ...state('a.0.y', true, 1) }, 500)).toBe(500);
    });
});

describe('getWaitTime', () => {
    it('is never at once and never more than a timer can take', () => {
        expect(getWaitTime(1000, 1000)).toBe(100);
        expect(getWaitTime(6000, 1000)).toBe(5000);
        expect(getWaitTime(1e15, 1000)).toBe(2 ** 31 - 1);
    });
});
