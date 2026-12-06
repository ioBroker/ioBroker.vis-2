/**
 *  ioBroker.vis-2
 *  https://github.com/ioBroker/ioBroker.vis-2
 *
 *  Copyright (c) 2026 Denis Haev https://github.com/GermanBluefox,
 *  Creative Common Attribution-NonCommercial (CC BY-NC)
 *
 *  http://creativecommons.org/licenses/by-nc/4.0/
 *
 * Short content:
 * Licensees may copy, distribute, display and perform the work and make derivative works based on it only if they give the author or licensor the credits in the manner specified by these.
 * Licensees may copy, distribute, display, and perform the work and make derivative works based on it only for noncommercial purposes.
 * (Free for non-commercial use).
 */

/**
 * The geometry of the meter gauge (`tplJqplotGauge`), worked out the way the `MeterGaugeRenderer` of jqPlot did it,
 * so that projects made with the jqPlot widget look as they did. All lengths are px of the real widget - jqPlot drew
 * on a canvas of the real size, and the radii a project holds were set in px.
 */

/** The settings of the widget, as a project stores them: every one of them may arrive as a string */
export type MeterGaugeData = {
    oid: string;
    title: string;
    min: number | string;
    max: number | string;
    label: string;
    background: string;
    padding: number | string;
    /** the tick values, separated by semicolons */
    ticks: string;
    showTickLabels: boolean | string;
    tickPadding: number | string;
    tickColor: string;
    /** the upper bound of each coloured band, separated by semicolons */
    intervals: string;
    intervalColors: string;
    intervalInnerRadius: number | string;
    intervalOuterRadius: number | string;
    shadowOffset: number | string;
    shadowAlpha: number | string;
    shadowDepth: number | string;
    ringColor: string;
    ringWidth: number | string;
    needleThickness: number | string;
    needlePad: number | string;
    hubRadius: number | string;
};

/** The colours the renderer fell back to, kept so an untouched widget looks as it did */
export const DEFAULT_RING_COLOR = '#BBC6D0';
export const DEFAULT_BACKGROUND = '#efefef';
/** `.jqplot-meterGauge-tick` and `.jqplot-meterGauge-label` of the jqPlot style sheet */
export const DEFAULT_TEXT_COLOR = '#999';
/** `.jqplot-target`, which the title inherited */
export const DEFAULT_TITLE_COLOR = '#666';
export const FONT_FAMILY = '"Trebuchet MS", Arial, Helvetica, sans-serif';
/** The colours of the bands when `intervalColors` names fewer than there are bands */
export const INTERVAL_COLORS = [
    '#4bb2c5',
    '#EAA228',
    '#c5b47f',
    '#579575',
    '#839557',
    '#958c12',
    '#953579',
    '#4b5de4',
    '#d8b83f',
    '#ff5800',
    '#0085cc',
    '#c747a3',
    '#cddf54',
    '#FBD178',
    '#26B4E3',
    '#bd70c7',
];

/**
 * The room jqPlot left around the plot when its axes were hidden, as the gauge has them. The top is the height of
 * the title instead, when there is one.
 */
export const GRID_PADDING = { top: 10, right: 10, bottom: 23, left: 10 };

/** How far the needle may go past the ends of the scale, in degrees (`pegNeedle` of the renderer) */
const NEEDLE_PEG = 3;
/** The steps between ticks the renderer looked for to place the small ticks */
const TICK_POSITIONS = [1, 2, 2.5, 5, 10];

/** Read a setting that is a number, and fall back when it is empty or not a number */
export function num(value: number | string | undefined | null, fallback: number): number {
    if (value == null || value === '') {
        return fallback;
    }
    const parsed = parseFloat(value as string);
    return Number.isNaN(parsed) ? fallback : parsed;
}

/**
 * Read a size in px the way the jqPlot widget did: empty, `0` or not a number leaves it to the renderer.
 *
 * @param value - the setting
 */
export function size(value: number | string | undefined | null): number | undefined {
    const parsed = parseFloat(value as string);
    return parsed > 0 ? parsed : undefined;
}

/** Read a list of numbers written with semicolons between them, as the attributes of this widget are */
export function numberList(value: string | undefined | null): number[] {
    if (!value) {
        return [];
    }
    return String(value)
        .split(';')
        .map(entry => parseFloat(entry))
        .filter(entry => !Number.isNaN(entry));
}

/**
 * Round ticks between `min` and `max`: a step of 1, 2, 2.5 or 5 times a power of ten that cuts the range into about
 * five pieces. Only for ranges where the way of jqPlot finds nothing.
 *
 * @param min - the lower end of the scale
 * @param max - the upper end of the scale
 */
function roundTicks(min: number, max: number): number[] {
    const rough = (max - min) / 5;
    const magnitude = 10 ** Math.floor(Math.log10(rough));
    const step = ([1, 2, 2.5, 5, 10].find(factor => factor * magnitude >= rough) || 10) * magnitude;
    const ticks: number[] = [];
    // a little slack, so that the end of the scale is not lost to a rounding error
    for (let tick = Math.ceil(min / step) * step; tick <= max + step / 1e6; tick += step) {
        ticks.push(parseFloat(tick.toPrecision(12)));
    }
    return ticks;
}

/**
 * The ticks the renderer put on the scale when none were given. The widget always gave it `min` and `max`, so it
 * spread the ticks evenly from one to the other: as many as the first of 5, 6, 4, 7, 3, 8, 9, 10 and 2 that gives
 * whole steps. Both ends of the scale get a number that way.
 *
 * @param min - the lower end of the scale
 * @param max - the upper end of the scale
 */
export function scaleTicks(min: number, max: number): number[] {
    const range = max - min;
    if (!(range > 0) || !Number.isFinite(range)) {
        return [];
    }
    // the trailing zeros of the range, but one, do not count: 100 is tried as 10, 2000 as 20
    let shift = 0;
    const text = String(range);
    if (range > 1 && !text.includes('.') && !text.includes('e')) {
        const zeros = text.search(/0+$/);
        shift = zeros > 0 ? text.length - zeros - 1 : 0;
    }
    const reduced = range / 10 ** shift;
    const count = [5, 6, 4, 7, 3, 8, 9, 10, 2].find(n => Number.isInteger(reduced / (n - 1)));
    if (!count) {
        return roundTicks(min, max);
    }
    const step = range / (count - 1);
    const ticks: number[] = [];
    for (let i = 0; i < count; i++) {
        ticks.push(parseFloat((min + i * step).toFixed(11)));
    }
    return ticks;
}

/**
 * How many small ticks the renderer drew between two numbered ones: 3 or 4 when the step is 4 or 5 times one of the
 * round steps of its order of magnitude (or the one below), 1 otherwise. For the ticks it made itself it also tried
 * to cut the step into 4, 5, 3, 6 or 2 whole pieces.
 *
 * @param step - the distance of two numbered ticks
 * @param factor - the order of magnitude jqPlot used for the step
 * @param fromScale - whether the renderer made the ticks itself rather than taking them from the setting
 */
export function minorTickCount(step: number, factor: number, fromScale: boolean): number {
    if (!(step > 0)) {
        return 0;
    }
    const match = (power: number): number | null => {
        for (let i = TICK_POSITIONS.length - 1; i >= 0; i--) {
            const ratio = step / (TICK_POSITIONS[i] * 10 ** power);
            if (Math.abs(ratio - 4) < 1e-9 || Math.abs(ratio - 5) < 1e-9) {
                return Math.round(ratio) - 1;
            }
        }
        return null;
    };
    const found = match(factor) ?? match(factor - 1);
    if (found != null) {
        return found;
    }
    if (fromScale) {
        const parts = [4, 5, 3, 6, 2].find(n => Number.isInteger(step / n));
        if (parts) {
            return parts - 1;
        }
    }
    return 1;
}

/** The numbered ticks of the scale and the number of small ticks between two of them */
export function ticksOf(data: Partial<MeterGaugeData>, min: number, max: number): { ticks: number[]; minor: number } {
    const given = numberList(data.ticks);
    if (given.length >= 2) {
        const step = given[1] - given[0];
        return { ticks: given, minor: minorTickCount(step, Math.floor(Math.log10(step)), false) };
    }
    if (given.length === 1) {
        // a single tick: the old widget doubled it, which gave no step and so no small ticks
        return { ticks: given, minor: 0 };
    }
    const ticks = scaleTicks(min, max);
    if (ticks.length < 2) {
        return { ticks, minor: 0 };
    }
    return { ticks, minor: minorTickCount(ticks[1] - ticks[0], Math.floor(Math.log10(max - min)), true) };
}

/** Everything the drawing needs, in px of the plot area */
export interface MeterGaugeLayout {
    /** the middle of the half circle */
    cx: number;
    cy: number;
    /** radius of the middle of the ring */
    radius: number;
    diameter: number;
    ringWidth: number;
    /** how far the face and the ring reach below the middle */
    innerPad: number;
    hubRadius: number;
    needleThickness: number;
    needleLength: number;
    tickPadding: number;
    /** the ticks run from here inwards */
    tickOuterRadius: number;
    tickLength: number;
    /** how far the numbers of the ticks sit from the inner end of the ticks */
    tickLabelPad: number;
    intervalInnerRadius: number;
    intervalOuterRadius: number;
    shadowOffset: number;
    shadowAlpha: number;
    shadowDepth: number;
}

/**
 * Lay the gauge out in a plot area of the given size, as `MeterGaugeRenderer.draw` did for a half circle.
 *
 * @param width - width of the plot area in px
 * @param height - height of the plot area in px
 * @param data - the settings of the widget
 * @returns null when the area is too small to draw anything
 */
export function meterGaugeLayout(
    width: number,
    height: number,
    data: Partial<MeterGaugeData>,
): MeterGaugeLayout | null {
    const padding = size(data.padding) ?? Math.round(Math.min(width, height) / 30);
    const w = width - 2 * padding;
    const h = height - 2 * padding;
    const needlePad = size(data.needlePad) ?? 6;

    let ringWidth: number;
    let needleThickness: number;
    let innerPad: number;
    let diameter: number;
    if (w >= 2 * h) {
        // wide: the height decides
        ringWidth = size(data.ringWidth) ?? (2 * h) / 35;
        needleThickness = size(data.needleThickness) ?? 2 + ringWidth ** 0.8;
        innerPad = ringWidth / 2 + needleThickness / 2 + needlePad;
        diameter = 2 * (h - 2 * innerPad);
    } else {
        // narrow: the width decides
        ringWidth = size(data.ringWidth) ?? w / 35;
        needleThickness = size(data.needleThickness) ?? 2 + ringWidth ** 0.8;
        innerPad = ringWidth / 2 + needleThickness / 2 + needlePad;
        diameter = w - 2 * innerPad - ringWidth - padding;
    }
    if (!(diameter > 0)) {
        return null;
    }

    const radius = diameter / 2;
    const hubRadius = size(data.hubRadius) ?? diameter / 18;
    // the renderer always worked this out itself; the setting is used when there is one
    const tickPadding = size(data.tickPadding) ?? 3 + (diameter / 20) ** 0.7;
    const tickOuterRadius = radius - ringWidth / 2 - tickPadding;
    const tickLength = radius / 13;
    const showTickLabels = data.showTickLabels !== false && data.showTickLabels !== 'false';

    const shadowAlphaSetting = parseFloat(data.shadowAlpha as string);

    return {
        cx: width / 2,
        cy: height - padding - ringWidth - innerPad,
        radius,
        diameter,
        ringWidth,
        innerPad,
        hubRadius,
        needleThickness: Math.max(2, needleThickness),
        needleLength: (tickOuterRadius - tickLength) * 0.85,
        tickPadding,
        tickOuterRadius,
        tickLength,
        tickLabelPad: tickPadding * (1 - 1 / (diameter / 80 + 1)),
        intervalInnerRadius: size(data.intervalInnerRadius) ?? hubRadius * 1.5,
        intervalOuterRadius:
            size(data.intervalOuterRadius) ??
            (showTickLabels
                ? tickOuterRadius - tickLength - tickPadding - diameter / 8
                : tickOuterRadius - tickLength - diameter / 16),
        shadowOffset: size(data.shadowOffset) ?? 0.5 + ringWidth / 9,
        // jqPlot always drew a faint shadow; a transparency of 0 set on purpose turns it off
        shadowAlpha: Number.isNaN(shadowAlphaSetting) ? 0.07 : Math.max(0, Math.min(1, shadowAlphaSetting)),
        shadowDepth: Math.round(size(data.shadowDepth) ?? 4),
    };
}

/**
 * The angle of a value on the scale, in radians as a canvas counts them: clockwise, 0 to the right, so the scale
 * runs from PI (left) over 1.5 PI (top) to 2 PI (right).
 *
 * @param value - the value
 * @param min - the lower end of the scale
 * @param max - the upper end of the scale
 * @param overshoot - how far past the ends the angle may go, in degrees
 */
export function angleOf(value: number, min: number, max: number, overshoot = 0): number {
    if (!(max > min)) {
        return Math.PI;
    }
    const slack = overshoot / 180;
    const share = Math.min(1 + slack, Math.max(-slack, (value - min) / (max - min)));
    return Math.PI + share * Math.PI;
}

/** The angle of the needle: it may go a little past the ends of the scale, as with `pegNeedle` */
export function needleAngle(value: number, min: number, max: number): number {
    return angleOf(value, min, max, NEEDLE_PEG);
}

/** A point at `radius` from the middle, at an angle as {@link angleOf} gives it */
export function polar(cx: number, cy: number, radius: number, angle: number): { x: number; y: number } {
    return { x: cx + radius * Math.cos(angle), y: cy + radius * Math.sin(angle) };
}

/**
 * An arc that is closed by a straight line, as `arc()` and `closePath()` on a canvas give it.
 *
 * @param cx - the middle
 * @param cy - the middle
 * @param radius - the radius
 * @param from - start angle, see {@link angleOf}
 * @param to - end angle, bigger than `from`: the arc runs clockwise
 */
export function closedArc(cx: number, cy: number, radius: number, from: number, to: number): string {
    const a = polar(cx, cy, radius, from);
    const b = polar(cx, cy, radius, to);
    const large = to - from > Math.PI ? 1 : 0;
    return `M ${a.x} ${a.y} A ${radius} ${radius} 0 ${large} 1 ${b.x} ${b.y} Z`;
}

/**
 * A segment of a ring between two radii, from `from` to `to` clockwise.
 *
 * @param cx - the middle
 * @param cy - the middle
 * @param inner - the smaller radius
 * @param outer - the bigger radius
 * @param from - start angle, see {@link angleOf}
 * @param to - end angle
 */
export function ringSegment(cx: number, cy: number, inner: number, outer: number, from: number, to: number): string {
    const large = to - from > Math.PI ? 1 : 0;
    const a = polar(cx, cy, inner, from);
    const b = polar(cx, cy, inner, to);
    const c = polar(cx, cy, outer, to);
    const d = polar(cx, cy, outer, from);
    return (
        `M ${a.x} ${a.y} A ${inner} ${inner} 0 ${large} 1 ${b.x} ${b.y} ` +
        `L ${c.x} ${c.y} A ${outer} ${outer} 0 ${large} 0 ${d.x} ${d.y} Z`
    );
}
