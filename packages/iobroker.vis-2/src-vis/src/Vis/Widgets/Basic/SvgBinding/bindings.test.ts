import { describe, expect, it } from 'vitest';

import {
    applyBinding,
    formatText,
    isColor,
    levelBox,
    mixColors,
    partOfRange,
    readBindings,
    toNumber,
    writeBindings,
    type ElementLook,
    type SvgBinding,
} from './bindings';

function look(binding: SvgBinding, value: unknown): ElementLook {
    const result: ElementLook = {};
    applyBinding(result, binding, value);
    return result;
}

describe('the bindings in the data of the widget', () => {
    it('are attributes with a number, so the ID is found like any other', () => {
        const data = writeBindings([{ element: 'tank', property: 'level', oid: 'a.0.level', range_max: 200 }], {});
        expect(data).toEqual({
            count: 1,
            element1: 'tank',
            property1: 'level',
            oid1: 'a.0.level',
            range_max1: 200,
            'g_svg_binding-1': true,
        });
        expect(readBindings(data as any)).toEqual([
            { element: 'tank', property: 'level', oid: 'a.0.level', range_max: 200 },
        ]);
    });

    it('leave nothing behind when one is removed', () => {
        const a = { element: 'a', property: 'text', oid: 'a.0.a', unit: '%' };
        const b = { element: 'b', property: 'fill', oid: 'a.0.b' };
        const old = writeBindings([a, b], { src: 'x.svg' });
        expect(writeBindings([b], old as any)).toEqual({
            count: 1,
            element1: 'b',
            property1: 'fill',
            oid1: 'a.0.b',
            unit1: null,
            'g_svg_binding-1': true,
            element2: null,
            property2: null,
            oid2: null,
            'g_svg_binding-2': null,
        });
    });

    it('survive nonsense', () => {
        expect(readBindings(null)).toEqual([]);
        expect(readBindings({ count: 'x' } as any)).toEqual([]);
        expect(readBindings({ count: 1e9 } as any)).toHaveLength(1000);
    });
});

describe('values', () => {
    it('become numbers', () => {
        expect(['12.5', 7, true, 'false', '', ' ', null, undefined, 'abc', NaN, Infinity, {}].map(toNumber)).toEqual([
            12.5,
            7,
            1,
            0,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
        ]);
    });

    it('lie in a range', () => {
        expect(partOfRange({ property: 'level' }, 25)).toBe(0.25);
        expect(partOfRange({ property: 'level' }, -5)).toBe(0);
        expect(partOfRange({ property: 'level' }, 500)).toBe(1);
        expect(partOfRange({ property: 'level', range_min: '10', range_max: '30' }, '20')).toBe(0.5);
        // turned round: the distance to the water
        expect(partOfRange({ property: 'level', range_min: 200, range_max: 0 }, 50)).toBe(0.75);
        // a limit
        expect(partOfRange({ property: 'fill', range_min: 80, range_max: 80 }, 79)).toBe(0);
        expect(partOfRange({ property: 'fill', range_min: 80, range_max: 80 }, 80)).toBe(1);
        // a switch is at the ends
        expect(partOfRange({ property: 'fill' }, true)).toBe(1);
        expect(partOfRange({ property: 'fill' }, 'false')).toBe(0);
    });

    it('are shown as text', () => {
        expect(formatText({ unit: '°C', decimals: '1' }, 21.55, true)).toBe('21,6\u00a0°C');
        expect(formatText({ unit: '°' }, 90)).toBe('90°');
        expect(formatText({}, 21.55)).toBe('21.55');
        expect(formatText({ decimals: 1 }, '3')).toBe('3.0');
        expect(formatText({}, '007')).toBe('007');
        expect(formatText({ decimals: 1 }, 'on')).toBe('on');
        expect(formatText({}, false)).toBe('false');
    });
});

describe('colors', () => {
    it('are mixed', () => {
        expect(mixColors('#000000', '#ffffff', 0)).toBe('#000000');
        expect(mixColors('#000', '#ffffff', 0.5)).toBe('rgba(128, 128, 128, 1)');
        expect(mixColors('rgba(0, 0, 0, 0)', '#ff0000', 0.5)).toBe('rgba(128, 0, 0, 0.5)');
        expect(mixColors('red', 'green', 0.4)).toBe('red');
    });

    it('are only colors', () => {
        expect(['#fff', '#12345678', 'rgb(1, 2, 3)', 'hsl(120deg 50% 50%)', 'red', 'none'].every(isColor)).toBe(true);
        expect(['#ff', 'url(#a)', 'red;x:y', 'url(http://x)', 'var(--a)', '', 5, 'rgb(1,2,3);a:b'].some(isColor)).toBe(
            false,
        );
    });
});

describe('the look of an element', () => {
    it('follows the value', () => {
        expect(look({ property: 'level' }, 25)).toEqual({ level: { part: 0.25, direction: 'up' } });
        expect(look({ property: 'rotation' }, 90)).toEqual({ rotation: { angle: 90, pivotX: 50, pivotY: 50 } });
        expect(look({ property: 'rotation', range_max: 100, out_min: -90, out_max: 90, pivot_y: 100 }, 50)).toEqual({
            rotation: { angle: 0, pivotX: 50, pivotY: 100 },
        });
        expect(look({ property: 'opacity' }, 40)).toEqual({ opacity: 0.4 });
        expect(look({ property: 'fill', color_min: '#00ff00', color_max: '#ff0000' }, true)).toEqual({
            fill: '#ff0000',
        });
        // the state is a color
        expect(look({ property: 'stroke' }, '#123456')).toEqual({ stroke: '#123456' });
    });

    it('is visible under a condition', () => {
        expect(look({ property: 'visible' }, true)).toEqual({ visible: true });
        expect(look({ property: 'visible' }, 0)).toEqual({ visible: false });
        expect(look({ property: 'visible', condition: 'false' }, false)).toEqual({ visible: true });
        expect(look({ property: 'visible', condition: '>', compare: '20' }, 21)).toEqual({ visible: true });
        expect(look({ property: 'visible', condition: '>', compare: '20' }, 9)).toEqual({ visible: false });
        expect(look({ property: 'visible', condition: '==', compare: 'open' }, 'open')).toEqual({ visible: true });
    });

    it('is hidden if one of its bindings hides it', () => {
        const result: ElementLook = {};
        applyBinding(result, { property: 'visible' }, false);
        applyBinding(result, { property: 'visible' }, true);
        expect(result.visible).toBe(false);
    });

    it('tells that a value is missing', () => {
        for (const value of [undefined, null, 'abc']) {
            expect(look({ property: 'level' }, value)).toEqual({ dim: true });
        }
        expect(look({ property: 'level', missing: 'hide' }, null)).toEqual({ visible: false });
        expect(look({ property: 'level', missing: 'keep' }, null)).toEqual({});
        expect(look({ property: 'text' }, null)).toEqual({ text: '–', dim: true });
        expect(look({ property: 'text', missing_text: '?', missing: 'keep' }, undefined)).toEqual({ text: '?' });
        expect(look({ property: 'fill' }, 'url(http://example.com)')).toEqual({ dim: true });
    });
});

describe('the fill level', () => {
    const box = { x: 10, y: 20, width: 40, height: 100 };

    it('shows the lower quarter at 25 %', () => {
        const visible = levelBox(box, 0.25, 'up');
        expect(visible.y).toBe(95);
        // the line around the element is not cut
        expect(visible.y + visible.height).toBeGreaterThan(120);
        expect(visible.x).toBeLessThan(10);
        expect(visible.x + visible.width).toBeGreaterThan(50);
    });

    it('grows to every side', () => {
        const down = levelBox(box, 0.25, 'down');
        expect(down.y + down.height).toBe(45);
        const right = levelBox(box, 0.25, 'right');
        expect(right.x + right.width).toBe(20);
        expect(levelBox(box, 0.25, 'left').x).toBe(40);
    });

    it('shows nothing at 0 and all at 100 %', () => {
        expect(levelBox(box, 0, 'up')).toMatchObject({ width: 0, height: 0 });
        expect(levelBox(box, 1, 'up').y).toBeLessThan(20);
    });
});
