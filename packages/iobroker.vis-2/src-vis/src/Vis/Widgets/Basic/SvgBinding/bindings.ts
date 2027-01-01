import type { WidgetData } from '@iobroker/types-vis-2';
import { isConditionMet } from '../../../visConditions';

/**
 * The bindings of the widget "SVG picture": what a state does to an element of the picture.
 *
 * Plain logic without a DOM. `svgPicture.ts` knows the elements, `svgBinder.ts` brings both together.
 */

export const SVG_PROPERTIES = ['text', 'fill', 'stroke', 'visible', 'opacity', 'rotation', 'level'] as const;
/** What of an element a state changes */
export type SvgProperty = (typeof SVG_PROPERTIES)[number];

export const SVG_DIRECTIONS = ['up', 'down', 'right', 'left'] as const;
/** Where the fill level grows to */
export type SvgDirection = (typeof SVG_DIRECTIONS)[number];

export const SVG_MISSING = ['dim', 'hide', 'keep'] as const;
/** How an element looks while its state has no value: pale, not at all, or as it was drawn */
export type SvgMissing = (typeof SVG_MISSING)[number];

/** The conditions of the visibility, `true` needs no value to compare with */
export const SVG_CONDITIONS = ['true', 'false', '==', '!=', '<', '<=', '>', '>='] as const;

/**
 * The attributes of one binding. In the data of the widget they carry the number of the binding: `element1`, `oid1`,
 * `element2`, ... So the ID is an attribute like that of any other widget, and everything that looks for IDs - the
 * subscriptions, the groups, the usages that admin asks for - finds it without knowing this widget.
 */
export const BINDING_ATTRS = [
    'element',
    'property',
    'oid',
    'range_min',
    'range_max',
    'color_min',
    'color_max',
    'out_min',
    'out_max',
    'pivot_x',
    'pivot_y',
    'direction',
    'condition',
    'compare',
    'unit',
    'decimals',
    'missing',
    'missing_text',
] as const;

/** One binding. The values are as they were entered: a number can be a text, or the result of a vis binding */
export type SvgBinding = Partial<Record<(typeof BINDING_ATTRS)[number], string | number | boolean>>;

/** The name of the group of attributes, `g_<name>-<number>` marks it as used */
export const BINDING_GROUP = 'svg_binding';

const MAX_BINDINGS = 1000;

/** A rectangle, in the coordinates of the element */
export interface Box {
    x: number;
    y: number;
    width: number;
    height: number;
}

/** How an element looks now. What is not set is as it was drawn */
export interface ElementLook {
    text?: string;
    fill?: string;
    stroke?: string;
    visible?: boolean;
    /** 0..1 */
    opacity?: number;
    /** Degrees clockwise around the pivot, that is given in % of the box of the element */
    rotation?: { angle: number; pivotX: number; pivotY: number };
    /** How much of the element is shown, 0..1 */
    level?: { part: number; direction: SvgDirection };
    /** The value of a state is missing */
    dim?: boolean;
}

function isEmpty(value: unknown): boolean {
    return value === undefined || value === null || value === '';
}

/** The bindings of the data of the widget */
export function readBindings(data: WidgetData | null | undefined): SvgBinding[] {
    const count = Math.min(Number(data?.count) || 0, MAX_BINDINGS);
    const bindings: SvgBinding[] = [];
    for (let i = 1; i <= count; i++) {
        const binding: SvgBinding = {};
        BINDING_ATTRS.forEach(attr => {
            const value = data?.[`${attr}${i}`];
            if (!isEmpty(value)) {
                binding[attr] = value as string | number | boolean;
            }
        });
        bindings.push(binding);
    }
    return bindings;
}

/**
 * The attributes of the widget that hold these bindings
 *
 * @param bindings - the bindings
 * @param data - the data of the widget until now: what is no longer needed is given as `null`, which deletes it
 */
export function writeBindings(bindings: SvgBinding[], data: WidgetData | null | undefined): Record<string, unknown> {
    const result: Record<string, unknown> = { count: bindings.length };
    const last = Math.max(bindings.length, Math.min(Number(data?.count) || 0, MAX_BINDINGS));
    for (let i = 1; i <= last; i++) {
        const binding = bindings[i - 1];
        BINDING_ATTRS.forEach(attr => {
            const name = `${attr}${i}`;
            if (binding && !isEmpty(binding[attr])) {
                result[name] = binding[attr];
            } else if (data && name in data) {
                result[name] = null;
            }
        });
        const used = `g_${BINDING_GROUP}-${i}`;
        if (binding) {
            result[used] = true;
        } else if (data && used in data) {
            result[used] = null;
        }
    }
    return result;
}

/** The number of a value, `null` if it is none. A switch is 0 or 1 */
export function toNumber(value: unknown): number | null {
    if (value === true || value === 'true') {
        return 1;
    }
    if (value === false || value === 'false') {
        return 0;
    }
    if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) {
        return null;
    }
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
}

function numberOr(value: unknown, fallback: number): number {
    return toNumber(value) ?? fallback;
}

/** The range of the values: 0..100, for a rotation 0..360 */
export function defaultRange(property: unknown): { min: number; max: number } {
    return { min: 0, max: property === 'rotation' ? 360 : 100 };
}

/** What the ends of the range stand for: 0..100 %, or 0..360 degrees */
export function defaultOutput(property: unknown): { min: number; max: number } {
    return { min: 0, max: property === 'rotation' ? 360 : 100 };
}

/**
 * Where a value lies in the range of the binding, 0..1
 *
 * A switch is at one of the ends, whatever the range is. A range without a width is a limit: below it is 0, from it on 1.
 */
export function partOfRange(binding: SvgBinding, value: unknown): number | null {
    const number = toNumber(value);
    if (number === null) {
        return null;
    }
    if (typeof value === 'boolean' || value === 'true' || value === 'false') {
        return number;
    }
    const range = defaultRange(binding.property);
    const min = numberOr(binding.range_min, range.min);
    const max = numberOr(binding.range_max, range.max);
    if (min === max) {
        return number >= min ? 1 : 0;
    }
    // the range can be turned round, e.g. the distance of a sensor to the surface of the water
    return Math.min(1, Math.max(0, (number - min) / (max - min)));
}

/** Red, green, blue (0..255) and alpha (0..1) of a color */
function parseColor(color: string): [number, number, number, number] | null {
    const hex = color.match(/^#([\da-f]{3,8})$/i)?.[1];
    if (hex) {
        if (hex.length === 5 || hex.length === 7) {
            return null;
        }
        const long = hex.length < 6 ? hex.replace(/./g, '$&$&') : hex;
        const part = (pos: number): number => parseInt(long.substring(pos, pos + 2), 16);
        return [part(0), part(2), part(4), long.length === 8 ? part(6) / 255 : 1];
    }
    const rgb = color.match(/^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+)(%?))?\s*\)$/i);
    if (rgb) {
        const alpha = rgb[4] === undefined ? 1 : Number(rgb[4]) / (rgb[5] ? 100 : 1);
        return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3]), alpha];
    }
    return null;
}

/** Whether a text is a color and nothing else, so it can be written into the style of an element */
export function isColor(value: unknown): value is string {
    return (
        typeof value === 'string' &&
        value.length < 100 &&
        (/^#([\da-f]{3}|[\da-f]{4}|[\da-f]{6}|[\da-f]{8})$/i.test(value) ||
            /^(rgb|hsl)a?\([\d\s.,%/+-]+(deg)?[\d\s.,%/+-]*\)$/i.test(value) ||
            // the names of colors, and none, transparent and currentColor
            /^[a-z]{3,24}$/i.test(value))
    );
}

/** A color between two others. Colors with a name cannot be mixed, there it is the nearer one */
export function mixColors(from: string, to: string, part: number): string {
    const a = parseColor(from);
    const b = parseColor(to);
    if (part <= 0 || part >= 1 || !a || !b) {
        return part >= 0.5 ? to : from;
    }
    const mix = (i: number): number => a[i] + (b[i] - a[i]) * part;
    return `rgba(${Math.round(mix(0))}, ${Math.round(mix(1))}, ${Math.round(mix(2))}, ${Math.round(mix(3) * 1000) / 1000})`;
}

/** The text of a value: rounded, with the decimal separator of the system and the unit */
export function formatText(binding: SvgBinding, value: unknown, floatComma?: boolean): string {
    let text: string;
    // a text that only looks like a number stays as it is, unless it has to be rounded
    const decimals = toNumber(binding.decimals);
    const number =
        typeof value === 'number' || (decimals !== null && typeof value === 'string') ? toNumber(value) : null;
    if (number !== null) {
        text = decimals === null ? number.toString() : number.toFixed(Math.min(20, Math.max(0, Math.round(decimals))));
        if (floatComma) {
            text = text.replace('.', ',');
        }
    } else if (typeof value === 'object') {
        text = JSON.stringify(value);
    } else {
        text = `${value as string | number | boolean}`;
    }
    const unit = isEmpty(binding.unit) ? '' : String(binding.unit);
    // "21 °C" and "50 %", but "90°"
    return unit ? `${text}${/^[°'"]$/.test(unit) ? '' : '\u00a0'}${unit}` : text;
}

/** Whether a value can be shown by the binding at all */
function isMissing(property: unknown, value: unknown): boolean {
    if (value === undefined || value === null) {
        return true;
    }
    switch (property) {
        case 'opacity':
        case 'rotation':
        case 'level':
            return toNumber(value) === null;
        case 'fill':
        case 'stroke':
            return toNumber(value) === null && !isColor(value);
        default:
            return false;
    }
}

function isVisible(binding: SvgBinding, value: unknown): boolean {
    const condition = isEmpty(binding.condition) ? 'true' : binding.condition;
    if (condition === 'true' || condition === 'false') {
        const on = toNumber(value) === null ? value !== '' : toNumber(value) !== 0;
        return on === (condition === 'true');
    }
    return isConditionMet({ 'value.val': value }, 'value', condition as string, binding.compare ?? '', 'svg');
}

/**
 * Adds to the look of an element what a binding makes of the value of its state
 *
 * @param look - the look of the element so far
 * @param binding - the binding
 * @param value - the value of the state; `undefined` until it is known
 * @param floatComma - the numbers have a comma
 */
export function applyBinding(look: ElementLook, binding: SvgBinding, value: unknown, floatComma?: boolean): void {
    const { property } = binding;

    if (isMissing(property, value)) {
        if (property === 'text') {
            look.text = isEmpty(binding.missing_text) ? '–' : String(binding.missing_text);
        }
        if (binding.missing === 'hide') {
            look.visible = false;
        } else if (binding.missing !== 'keep') {
            look.dim = true;
        }
        return;
    }

    const part = partOfRange(binding, value) ?? 0;
    const output = defaultOutput(property);
    const scaled = (): number => {
        const min = numberOr(binding.out_min, output.min);
        return min + (numberOr(binding.out_max, output.max) - min) * part;
    };

    switch (property) {
        case 'text':
            look.text = formatText(binding, value, floatComma);
            break;
        case 'fill':
        case 'stroke': {
            let color: string | undefined;
            if (toNumber(value) === null) {
                // the state is a color itself
                color = value as string;
            } else {
                const from = isColor(binding.color_min) ? binding.color_min : undefined;
                const to = isColor(binding.color_max) ? binding.color_max : undefined;
                color = from && to ? mixColors(from, to, part) : part >= 0.5 ? to : from;
            }
            if (color) {
                look[property] = color;
            }
            break;
        }
        case 'visible':
            // hidden by one binding is hidden
            look.visible = look.visible !== false && isVisible(binding, value);
            break;
        case 'opacity':
            look.opacity = Math.min(1, Math.max(0, scaled() / 100));
            break;
        case 'rotation':
            look.rotation = {
                angle: scaled(),
                pivotX: numberOr(binding.pivot_x, 50),
                pivotY: numberOr(binding.pivot_y, 50),
            };
            break;
        case 'level':
            look.level = {
                part,
                direction: SVG_DIRECTIONS.includes(binding.direction as SvgDirection)
                    ? (binding.direction as SvgDirection)
                    : 'up',
            };
            break;
    }
}

/**
 * The part of an element that a fill level shows
 *
 * It ends exactly at the level and reaches beyond the box on the other sides, or the line around the element would be
 * cut in half there.
 *
 * @param box - the box of the element
 * @param part - the level, 0..1
 * @param direction - where the level grows to
 */
export function levelBox(box: Box, part: number, direction: SvgDirection): Box {
    if (part <= 0) {
        return { x: box.x, y: box.y, width: 0, height: 0 };
    }
    const more = Math.max(box.width, box.height, 1);
    let left = box.x - more;
    let right = box.x + box.width + more;
    let top = box.y - more;
    let bottom = box.y + box.height + more;
    if (part < 1) {
        if (direction === 'up') {
            top = box.y + box.height * (1 - part);
        } else if (direction === 'down') {
            bottom = box.y + box.height * part;
        } else if (direction === 'right') {
            right = box.x + box.width * part;
        } else {
            left = box.x + box.width * (1 - part);
        }
    }
    return { x: left, y: top, width: right - left, height: bottom - top };
}
