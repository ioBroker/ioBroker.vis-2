/**
 *  ioBroker.vis-2
 *  https://github.com/ioBroker/ioBroker.vis-2
 *
 *  Copyright (c) 2027 Denis Haev https://github.com/GermanBluefox,
 *  Creative Common Attribution-NonCommercial (CC BY-NC)
 *
 *  http://creativecommons.org/licenses/by-nc/4.0/
 */

import type { ViewSection, VisVisibilityCondition, WidgetData } from '@iobroker/types-vis-2';

import { isHiddenByCondition } from './visConditions';

/**
 * When a widget or a section of the grid layout is shown, beyond the one condition on a state that vis-1 had: several
 * conditions joined by "and" or "or", a time of the day, conditions on the age of a state, and delays - "the card of
 * the washing machine stays ten minutes after it has finished". Without the DOM and the store, so that it can be
 * tested.
 *
 * Something that has only the old condition is decided by isHiddenByCondition() alone, exactly as before.
 */

/** How many conditions can be added to the first one */
export const MAX_MORE_CONDITIONS = 4;

/** These look at the age of a state, in seconds: when it was written last, and when its value changed last */
export const AGE_CONDITIONS: readonly VisVisibilityCondition[] = ['updated within', 'changed within'];

/** With a time of the day in a rule, the clock is looked at least this often: it may be set or wake up, in ms */
const MAX_CLOCK_WAIT = 60_000;

/** setTimeout() fires at once with more than this, in ms */
const MAX_TIMEOUT = 2 ** 31 - 1;

const MINUTES_OF_DAY = 24 * 60;

export interface VisibilityCondition {
    oid: string;
    cond: string | null | undefined;
    val: unknown;
}

export interface VisibilityRule {
    conditions: VisibilityCondition[];
    /** One fulfilled condition is enough; otherwise all of them have to be */
    any: boolean;
    /** Minutes since midnight, or null if the rule has no time of the day */
    from: number | null;
    to: number | null;
    /** How long the conditions have to be fulfilled before it is shown, in ms */
    showDelay: number;
    /** How long it stays after the conditions are not fulfilled anymore, in ms */
    hideDelay: number;
}

/** `null`: a value is missing that is needed to decide */
type Result = boolean | null;

export function isAgeCondition(condition: string | null | undefined): boolean {
    return condition === 'updated within' || condition === 'changed within';
}

/** Minutes since midnight of a time like `7:05`, `22:00` or `24:00`, or null if it is none */
export function parseTimeOfDay(value: unknown): number | null {
    const match = typeof value === 'string' ? /^\s*(\d{1,2}):(\d{2})(?::\d{2})?\s*$/.exec(value) : null;
    if (!match) {
        return null;
    }
    const minutes = parseInt(match[1], 10) * 60 + parseInt(match[2], 10);
    return parseInt(match[2], 10) < 60 && minutes <= MINUTES_OF_DAY ? minutes : null;
}

/** Seconds as they are stored - a number, or a text of one from a binding - in ms; 0 for none */
function toMilliseconds(value: unknown): number {
    const seconds = typeof value === 'number' ? value : typeof value === 'string' ? parseFloat(value) : 0;
    return Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : 0;
}

function toCount(value: unknown): number {
    const count = parseInt(String(value), 10);
    return count > 0 ? Math.min(count, MAX_MORE_CONDITIONS) : 0;
}

/** Where the parts of a rule are stored; the number of the condition follows the names of a further one */
interface RuleAttributes {
    oid: string;
    cond: string;
    val: string;
    count: string;
    logic: string;
    from: string;
    to: string;
    showDelay: string;
    hideDelay: string;
}

const WIDGET_ATTRIBUTES: RuleAttributes = {
    oid: 'visibility-oid',
    cond: 'visibility-cond',
    val: 'visibility-val',
    count: 'visibility-count',
    logic: 'visibility-logic',
    from: 'visibility-from',
    to: 'visibility-to',
    showDelay: 'visibility-show-delay',
    hideDelay: 'visibility-hide-delay',
};

const SECTION_ATTRIBUTES: RuleAttributes = {
    oid: 'visibilityOid',
    cond: 'visibilityCond',
    val: 'visibilityVal',
    count: 'visibilityCount',
    logic: 'visibilityLogic',
    from: 'visibilityFrom',
    to: 'visibilityTo',
    showDelay: 'visibilityShowDelay',
    hideDelay: 'visibilityHideDelay',
};

/** Whether this data attribute of a widget is the state of one of the conditions of its visibility */
export function isVisibilityOidAttribute(attr: string): boolean {
    return /^visibility-oid\d*$/.test(attr);
}

function getRule(data: Record<string, any>, names: RuleAttributes): VisibilityRule | null {
    const count = toCount(data[names.count]);
    const from = parseTimeOfDay(data[names.from]);
    const to = parseTimeOfDay(data[names.to]);
    const showDelay = toMilliseconds(data[names.showDelay]);
    const hideDelay = toMilliseconds(data[names.hideDelay]);
    const firstOid = typeof data[names.oid] === 'string' ? data[names.oid].trim() : '';

    if (
        !count &&
        from === null &&
        to === null &&
        !showDelay &&
        !hideDelay &&
        !(firstOid && isAgeCondition(data[names.cond]))
    ) {
        return null;
    }

    const conditions: VisibilityCondition[] = [];
    if (firstOid) {
        conditions.push({ oid: firstOid, cond: data[names.cond], val: data[names.val] });
    }
    for (let i = 1; i <= count; i++) {
        const oid = typeof data[`${names.oid}${i}`] === 'string' ? data[`${names.oid}${i}`].trim() : '';
        if (oid && oid !== 'nothing_selected') {
            conditions.push({
                oid,
                // what the editor shows while nothing is chosen
                cond: data[`${names.cond}${i}`] || '==',
                val: data[`${names.val}${i}`] ?? 1,
            });
        }
    }
    return { conditions, any: data[names.logic] === 'or', from, to, showDelay, hideDelay };
}

/** The rule of a widget, or null if it has nothing but the one condition of vis-1 */
export function getWidgetVisibilityRule(data: WidgetData | undefined | null): VisibilityRule | null {
    return data ? getRule(data, WIDGET_ATTRIBUTES) : null;
}

/** The rule of a section, or null if it has nothing but one condition */
export function getSectionVisibilityRule(section: ViewSection | undefined | null): VisibilityRule | null {
    if (!section || typeof section !== 'object') {
        return null;
    }
    const data = section as unknown as Record<string, any>;
    const rule = getRule(data, SECTION_ATTRIBUTES);
    // without a condition chosen, a section compares for equality, see DEFAULT_CONDITION
    rule?.conditions.forEach(condition => (condition.cond ||= '=='));
    return rule;
}

/** The states of the conditions of a section, the further ones only if they are in use */
export function getSectionVisibilityConditions(
    section: ViewSection | undefined | null,
): { oid: string; cond: string | null | undefined }[] {
    if (!section || typeof section !== 'object') {
        return [];
    }
    return (
        getSectionVisibilityRule(section)?.conditions || [
            { oid: section.visibilityOid || '', cond: section.visibilityCond },
        ]
    );
}

/** The time a state was written or changed, as its age condition needs it, or null if it is not known */
function getConditionTime(condition: VisibilityCondition, states: Record<string, any>): number | null {
    const time = states[`${condition.oid}.${condition.cond === 'changed within' ? 'lc' : 'ts'}`];
    return typeof time === 'number' && time > 0 ? time : null;
}

function evaluateCondition(condition: VisibilityCondition, states: Record<string, any>, now: number): Result {
    if (isAgeCondition(condition.cond)) {
        const time = getConditionTime(condition, states);
        return time === null ? null : now < time + toMilliseconds(condition.val);
    }
    if (!Object.keys(states).includes(`${condition.oid}.val`)) {
        return null;
    }
    return !isHiddenByCondition(states, condition.oid, condition.cond, condition.val, condition.oid);
}

/** Whether the conditions are fulfilled together; the time of the day and the delays are not looked at here */
export function evaluateConditions(rule: VisibilityRule, states: Record<string, any>, now: number): Result {
    if (!rule.conditions.length) {
        return true;
    }
    const results = rule.conditions.map(condition => evaluateCondition(condition, states, now));
    if (results.includes(rule.any)) {
        // one fulfilled is enough for "or", one not fulfilled is enough against "and"
        return rule.any;
    }
    return results.includes(null) ? null : !rule.any;
}

/** Whether it is within the time of the day; a time up to an earlier one goes over midnight */
export function isInTimeOfDay(rule: VisibilityRule, date: Date): boolean {
    if (rule.from === null && rule.to === null) {
        return true;
    }
    const from = rule.from ?? 0;
    const to = rule.to ?? MINUTES_OF_DAY;
    const minutes = date.getHours() * 60 + date.getMinutes();
    if (from === to) {
        return true;
    }
    return from < to ? minutes >= from && minutes < to : minutes >= from || minutes < to;
}

/**
 * When the conditions came to the result they have now, if the states tell it. Somebody who opens the page seven
 * minutes after the washing machine has finished sees the card for the three minutes that are left.
 *
 * Only a boolean tells it: when it changed, it was the other value before. What a number was before nobody knows, so
 * with a number that changed in between the answer is null, as it is when nothing changed the result.
 */
export function getSwitchTime(rule: VisibilityRule, states: Record<string, any>, now: number): number | null {
    const result = evaluateConditions(rule, states, now);
    if (result === null || rule.conditions.some(condition => isAgeCondition(condition.cond))) {
        return null;
    }
    const known = Object.keys(states);
    const before = Object.fromEntries(
        rule.conditions
            .map(({ oid }) => `${oid}.val`)
            .filter(attr => known.includes(attr))
            .map(attr => [attr, states[attr]] as [string, unknown]),
    );
    const changes = [...new Set(rule.conditions.map(({ oid }) => oid))]
        .map(oid => ({ oid, lc: states[`${oid}.lc`] as unknown }))
        .sort((a, b) => (Number(b.lc) || 0) - (Number(a.lc) || 0));
    for (const { oid, lc } of changes) {
        if (typeof lc !== 'number' || typeof before[`${oid}.val`] !== 'boolean') {
            return null;
        }
        before[`${oid}.val`] = !before[`${oid}.val`];
        if (evaluateConditions(rule, before, now) !== result) {
            return Math.min(lc, now);
        }
    }
    return null;
}

interface RememberedVisibility {
    met: boolean;
    /** When the conditions came to `met`, or null if that is long ago or not known */
    since: number | null;
    visible: boolean;
    /** It left the page since, so a change can have been at any time, see leaveVisibility() */
    left?: boolean;
}

/** What was seen of every widget and section with a delay, for as long as the page is open */
const remembered = new Map<string, RememberedVisibility>();

export interface VisibilityResult {
    visible: boolean;
    /** When to look again although no state has changed, as a time in ms, or null if only a state can change it */
    next: number | null;
}

/**
 * Whether something with this rule is shown now, and when that can change by itself.
 *
 * @param key - the widget or the section, unique in the page: for a delay it has to be known what was before
 * @param rule - see getWidgetVisibilityRule()
 * @param states - the values of the states, by `<id>.val`, `<id>.ts` and `<id>.lc`
 * @param now - the time in ms
 */
export function getVisibility(
    key: string,
    rule: VisibilityRule,
    states: Record<string, any>,
    now: number,
): VisibilityResult {
    const times: number[] = [];

    for (const condition of rule.conditions) {
        if (isAgeCondition(condition.cond)) {
            const time = getConditionTime(condition, states);
            const end = time === null ? 0 : time + toMilliseconds(condition.val);
            if (end > now) {
                times.push(end);
            }
        }
    }
    const inTime = isInTimeOfDay(rule, new Date(now));
    if (rule.from !== null || rule.to !== null) {
        // the next full minute is the earliest time it can change
        times.push(now - (now % MAX_CLOCK_WAIT) + MAX_CLOCK_WAIT);
    }

    const met = evaluateConditions(rule, states, now);
    let shown: boolean;
    if (met === null) {
        // not all values have come in yet: hide, so that it does not flash up, and take it for no change
        shown = false;
    } else if (!rule.showDelay && !rule.hideDelay) {
        shown = met;
    } else {
        const known = remembered.get(key);
        const switched = getSwitchTime(rule, states, now);
        let since = switched;
        if (known?.met === met) {
            // it may have switched there and back while it was not on the page, and the states may tell
            if (known.since !== null && (switched === null || switched < known.since)) {
                since = known.since;
            }
        } else if (since === null && known && !known.left) {
            // it is on the page and was different until now
            since = now;
        }
        // what it showed before counts only if that was the same wait
        const wasVisible = known && !(known.left && since !== known.since) ? known.visible : undefined;
        const delay = met ? rule.showDelay : rule.hideDelay;
        const waiting = since !== null && now < since + delay;
        if (waiting) {
            times.push((since as number) + delay);
        }
        // While it waits to be shown it stays as it was. A first look at something that waits to be hidden takes it
        // for shown before.
        shown = met ? !waiting || !!wasVisible : waiting && (wasVisible ?? true);
        remembered.set(key, { met, since, visible: shown });
    }

    return {
        visible: shown && inTime,
        next: times.length ? Math.min(...times) : null,
    };
}

/** The time to wait for the next look, for setTimeout() */
export function getWaitTime(next: number, now: number): number {
    // not at once: a widget that shows a new state does it within 50 ms, and this look must come after it
    return Math.min(Math.max(next - now, 100), MAX_TIMEOUT);
}

/** Tell that a widget or a section is not on the page anymore: nobody sees when its conditions change from now on */
export function leaveVisibility(key: string): void {
    const known = remembered.get(key);
    if (known) {
        known.left = true;
    }
}
