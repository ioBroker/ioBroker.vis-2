import { describe, expect, it } from 'vitest';

import { angleOf, meterGaugeLayout, needleAngle, scaleTicks, size, ticksOf } from './meterGauge';

describe('meter gauge: sizes', () => {
    it('reads empty, 0 and words as "let the renderer decide", as the jqPlot widget did', () => {
        expect(size(undefined)).toBeUndefined();
        expect(size('')).toBeUndefined();
        expect(size(0)).toBeUndefined();
        expect(size('0')).toBeUndefined();
        expect(size('abc')).toBeUndefined();
        expect(size('12')).toBe(12);
        expect(size(7.5)).toBe(7.5);
    });
});

describe('meter gauge: ticks', () => {
    it('spreads the ticks from min to max, so both ends get a number', () => {
        expect(scaleTicks(0, 100)).toEqual([0, 20, 40, 60, 80, 100]);
        expect(scaleTicks(0, 35)).toEqual([0, 7, 14, 21, 28, 35]);
        expect(scaleTicks(-10, 40)).toEqual([-10, 0, 10, 20, 30, 40]);
        expect(scaleTicks(0, 200)).toEqual([0, 50, 100, 150, 200]);
    });

    it('falls back to round steps where jqPlot found no whole one', () => {
        expect(scaleTicks(0, 2.5)).toEqual([0, 0.5, 1, 1.5, 2, 2.5]);
    });

    it('gives no ticks for an empty scale', () => {
        expect(scaleTicks(10, 10)).toEqual([]);
        expect(scaleTicks(10, 0)).toEqual([]);
    });

    it('draws small ticks between the numbered ones as jqPlot did', () => {
        // 0..100 in steps of 20: three small ticks, at 5, 10 and 15
        expect(ticksOf({}, 0, 100)).toEqual({ ticks: [0, 20, 40, 60, 80, 100], minor: 3 });
        // a step of 50 is 5 times 10: four small ticks
        expect(ticksOf({ ticks: '0;50;100' }, 0, 100)).toEqual({ ticks: [0, 50, 100], minor: 4 });
    });

    it('takes the ticks of the setting', () => {
        expect(ticksOf({ ticks: '0;25;75;100' }, 0, 100).ticks).toEqual([0, 25, 75, 100]);
        expect(ticksOf({ ticks: '42' }, 0, 100)).toEqual({ ticks: [42], minor: 0 });
    });
});

describe('meter gauge: layout', () => {
    it('keeps the radii of a project in px, whatever the size of the widget', () => {
        // the gauge of the forum thread: 274 x 162 with a title of two lines leaves a plot of about 254 x 85
        const layout = meterGaugeLayout(254, 85, { intervalInnerRadius: 50, intervalOuterRadius: '60' })!;
        expect(layout.intervalInnerRadius).toBe(50);
        expect(layout.intervalOuterRadius).toBe(60);

        // wide: the height decides, as in MeterGaugeRenderer.draw
        const padding = Math.round(85 / 30);
        const h = 85 - 2 * padding;
        const ringWidth = (2 * h) / 35;
        const needleThickness = 2 + ringWidth ** 0.8;
        const innerPad = ringWidth / 2 + needleThickness / 2 + 6;
        expect(layout.ringWidth).toBeCloseTo(ringWidth, 6);
        expect(layout.diameter).toBeCloseTo(2 * (h - 2 * innerPad), 6);
        expect(layout.cx).toBe(127);
        expect(layout.cy).toBeCloseTo(85 - padding - ringWidth - innerPad, 6);
    });

    it('lets the width decide for a narrow area', () => {
        const layout = meterGaugeLayout(200, 200, {})!;
        const padding = Math.round(200 / 30);
        const w = 200 - 2 * padding;
        const ringWidth = w / 35;
        const innerPad = ringWidth / 2 + (2 + ringWidth ** 0.8) / 2 + 6;
        expect(layout.diameter).toBeCloseTo(w - 2 * innerPad - ringWidth - padding, 6);
    });

    it('puts the bands between the hub and the ticks when no radius is set', () => {
        const layout = meterGaugeLayout(440, 230, {})!;
        expect(layout.intervalInnerRadius).toBeCloseTo(layout.hubRadius * 1.5, 6);
        expect(layout.intervalOuterRadius).toBeCloseTo(
            layout.tickOuterRadius - layout.tickLength - layout.tickPadding - layout.diameter / 8,
            6,
        );
        expect(layout.intervalOuterRadius).toBeGreaterThan(layout.intervalInnerRadius);
    });

    it('uses the sizes that are set', () => {
        const layout = meterGaugeLayout(440, 230, {
            ringWidth: '10',
            hubRadius: 12,
            needleThickness: 8,
            padding: 5,
        })!;
        expect(layout.ringWidth).toBe(10);
        expect(layout.hubRadius).toBe(12);
        expect(layout.needleThickness).toBe(8);
    });

    it('draws the faint shadow of jqPlot unless the transparency is set to 0', () => {
        expect(meterGaugeLayout(440, 230, {})!.shadowAlpha).toBe(0.07);
        expect(meterGaugeLayout(440, 230, { shadowAlpha: '' })!.shadowAlpha).toBe(0.07);
        expect(meterGaugeLayout(440, 230, { shadowAlpha: 0 })!.shadowAlpha).toBe(0);
        expect(meterGaugeLayout(440, 230, { shadowAlpha: '0.3' })!.shadowAlpha).toBe(0.3);
    });

    it('draws nothing in an area that is too small', () => {
        expect(meterGaugeLayout(20, 10, {})).toBeNull();
    });
});

describe('meter gauge: angles', () => {
    it('runs the scale from the left over the top to the right', () => {
        expect(angleOf(0, 0, 100)).toBe(Math.PI);
        expect(angleOf(50, 0, 100)).toBeCloseTo(1.5 * Math.PI, 9);
        expect(angleOf(100, 0, 100)).toBe(2 * Math.PI);
        expect(angleOf(150, 0, 100)).toBe(2 * Math.PI);
        expect(angleOf(-50, 0, 100)).toBe(Math.PI);
    });

    it('lets the needle go 3 degrees past the ends', () => {
        expect(needleAngle(1000, 0, 100)).toBeCloseTo(2 * Math.PI + (3 * Math.PI) / 180, 9);
        expect(needleAngle(-1000, 0, 100)).toBeCloseTo(Math.PI - (3 * Math.PI) / 180, 9);
    });
});
