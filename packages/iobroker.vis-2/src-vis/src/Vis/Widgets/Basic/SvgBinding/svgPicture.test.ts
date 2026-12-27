// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';

import { SvgBinder, missingElements } from './svgBinder';
import { instantiateSvg, parseDeclarations, parseStyleSheet, parseSvg, type SvgElementInfo } from './svgPicture';

const svg = (content: string, attributes = 'viewBox="0 0 100 100"'): string =>
    `<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" ${attributes}>${content}</svg>`;

const html = (content: string): string => parseSvg(svg(content)).svg.outerHTML;

const keys = (elements: SvgElementInfo[]): string[] => elements.flatMap(info => [info.key, ...keys(info.children)]);

describe('a manipulated picture', () => {
    it('runs nothing', () => {
        const attacks = [
            '<script>alert(1)</script>',
            '<rect width="1" height="1" onclick="alert(1)" onload="alert(1)"/>',
            '<foreignObject><iframe src="javascript:alert(1)"></iframe><body onload="alert(1)"/></foreignObject>',
            '<a href="javascript:alert(1)"><rect width="1" height="1"/></a>',
            '<a xlink:href="javascript:alert(1)"><rect width="1" height="1"/></a>',
            '<animate attributeName="href" values="javascript:alert(1)"/>',
            '<set attributeName="onmouseover" to="alert(1)"/>',
            '<use href="data:image/svg+xml;base64,PHN2Zz4=#x"/>',
            '<handler type="application/ecmascript">alert(1)</handler>',
            '<title><img src=x onerror=alert(1)></title>',
            '<desc><style><img src=x onerror=alert(1)></style></desc>',
            '<style><img src=x onerror=alert(1)></style>',
            '<image href="javascript:alert(1)"/>',
            '<math><mtext><table><mglyph><style><img src=x onerror=alert(1)>',
        ];
        for (const attack of attacks) {
            const result = html(`${attack}<circle r="1"/>`);
            expect(result, attack).not.toMatch(
                /script|onclick|onload|onerror|onmouseover|foreignObject|iframe|<img|<a[ >]|animate|<set|<style|data:/i,
            );
        }
    });

    it('loads nothing', () => {
        const attacks = [
            '<image href="https://example.com/a.png"/>',
            '<image xlink:href="//example.com/a.png"/>',
            '<image href="data:image/svg+xml;base64,PHN2Zz4="/>',
            '<use href="https://example.com/a.svg#b"/>',
            '<rect fill="url(https://example.com/a.svg#b)"/>',
            '<rect style="fill: url(\'https://example.com/a.svg#b\')"/>',
            '<rect style="background: url(https://example.com/a.png)"/>',
            '<rect style="fill: \\75rl(https://example.com/a.png)"/>',
            '<rect style="fill: u/**/rl(https://example.com/a.png)"/>',
            '<rect style="mask: image-set(\'https://example.com/a.png\' 1x)"/>',
            '<style>@import "https://example.com/a.css"; rect { fill: url(https://example.com/a.png) }</style><rect/>',
            '<style>@font-face { font-family: a; src: url(https://example.com/a.woff) }</style>',
            '<filter id="f"><feImage href="https://example.com/a.png"/></filter>',
        ];
        for (const attack of attacks) {
            expect(html(attack), attack).not.toMatch(/example\.com|data:|background|feImage/i);
        }
    });

    it('does not cover the page', () => {
        expect(html('<rect style="position: fixed; top: 0; z-index: 9; fill: red"/>')).toContain('style="fill: red"');
        expect(html('<style>body { display: none } svg { position: fixed }</style><rect/>')).not.toMatch(
            /<style|position|none/,
        );
    });

    it('does not draw endlessly', () => {
        let bomb = '<g id="a0"><rect width="1" height="1"/></g>';
        for (let i = 1; i < 12; i++) {
            bomb += `<g id="a${i}">${`<use href="#a${i - 1}"/>`.repeat(10)}</g>`;
        }
        expect(() => parseSvg(svg(bomb))).toThrow('too many elements');
        // one that shows itself
        expect(html('<g id="a"><use href="#a"/></g>')).not.toContain('<use');
    });

    it('does not stop the browser with CSS that is hard to read', () => {
        const started = Date.now();
        html(`<rect style="transform: scale()${'\tscale()'.repeat(200)}!"/>`);
        html(`<rect style="transform: scale()${'\tscale()'.repeat(50_000)}!"/>`);
        html(`<style><![CDATA[${'/*'.repeat(500_000)}]]></style>`);
        html(`<rect style="fill: red${' '.repeat(100_000)}!"/>`);
        expect(() => html(`<style>${'a{fill:red}'.repeat(5_001)}</style>`)).toThrow('too many styles');
        expect(Date.now() - started).toBeLessThan(5_000);
    });

    it('is refused if it is none, or too large', () => {
        expect(() => parseSvg('<html><body>404</body></html>')).toThrow('not an SVG');
        expect(() => parseSvg('')).toThrow('not an SVG');
        expect(() => parseSvg(svg('<g/>'.repeat(20_001)))).toThrow('too many elements');
        expect(() => parseSvg(' '.repeat(5_000_001))).toThrow('too large');
    });
});

describe('the drawing', () => {
    it('stays as it is', () => {
        const result = html(
            '<defs><linearGradient id="g" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="red"/></linearGradient>' +
                '<clipPath id="c"><rect width="5" height="5"/></clipPath></defs>' +
                '<g transform="translate(1 2) rotate(30)"><path d="M0 0L1 1" fill="url(#g)" clip-path="url(#c)"/></g>' +
                '<image href="data:image/png;base64,iVBORw0KGgo=" width="1" height="1"/>',
        );
        expect(result).toContain('linearGradient');
        expect(result).toContain('transform="translate(1 2) rotate(30)"');
        expect(result).toContain('fill="url(#g)"');
        expect(result).toContain('clip-path="url(#c)"');
        expect(result).toContain('data:image/png;base64,iVBORw0KGgo=');
    });

    it('takes its size from the widget', () => {
        const { svg: result } = parseSvg(svg('<rect/>', 'width="200px" height="100"'));
        expect(result.getAttribute('viewBox')).toBe('0 0 200 100');
        expect(result.hasAttribute('width')).toBe(false);
    });

    it('has its CSS at the elements, by weight and order', () => {
        const { svg: result } = parseSvg(
            svg(
                '<style><![CDATA[ /* a */ .b { fill: blue; stroke: red } #x { fill: green } .a > rect, .b { stroke: black }' +
                    ' @media print { rect { fill: white } } ]]></style>' +
                    '<g class="a"><rect id="x" class="b" fill="yellow"/><rect class="b" style="fill: #123 !important"/></g>',
            ),
        );
        const [first, second] = Array.from(result.querySelectorAll('rect'));
        expect(first.getAttribute('style')).toBe('fill: green; stroke: black');
        expect(second.getAttribute('style')).toBe('fill: #123; stroke: black');
        expect(first.hasAttribute('class')).toBe(false);
    });

    it('has a transformation of CSS as an attribute, so a rotation can be added', () => {
        expect(html('<rect style="transform: translate(10px, 5px) rotate(45deg)"/>')).toContain(
            'transform="translate(10, 5) rotate(45)"',
        );
    });

    it('reads CSS', () => {
        expect(parseDeclarations('fill: url("#a;b"); STROKE:red; ; x; foo: bar; opacity: .5')).toEqual([
            ['fill', 'url("#a;b")'],
            ['stroke', 'red'],
            ['opacity', '.5'],
        ]);
        expect(
            parseStyleSheet('@charset "x"; .a{fill:red} @media x{.b{fill:red}} .c{fill:blue').map(r => r.selector),
        ).toEqual(['.a', '.c']);
    });
});

describe('the names of the elements', () => {
    const picture =
        '<g id="pump"><title>Pump 1</title><rect width="5" height="5"/></g><circle r="3"><title>Lamp</title></circle>';

    it('are the ID, the title, or made of the look', () => {
        const { elements } = parseSvg(svg(picture));
        expect(elements).toMatchObject([
            { key: 'pump', name: 'Pump 1', generated: false, children: [{ tag: 'rect', generated: true }] },
            { key: 'Lamp', name: 'Lamp', generated: false },
        ]);
        expect(elements[0].children[0].key).toMatch(/^rect-[\da-f]{8}$/);
    });

    it('may be words of the page', () => {
        expect(keys(parseSvg(svg('<rect id="title"/><rect id="body"/><text id="name">x</text>')).elements)).toEqual([
            'title',
            'body',
            'name',
        ]);
    });

    it('stay the same when the picture is imported again with more in it', () => {
        const before = keys(parseSvg(svg(picture)).elements);
        const after = keys(parseSvg(svg(`<rect width="9" height="9"/><g>${picture}</g>`)).elements);
        expect(before.every(key => after.includes(key))).toBe(true);
    });

    it('are all different', () => {
        const all = keys(
            parseSvg(
                svg(
                    '<rect/><rect/><rect id="a"/><rect id="a"/><rect><title>a</title></rect><rect><title>b</title></rect><rect><title>b</title></rect>',
                ),
            ).elements,
        );
        expect(all).toHaveLength(7);
        expect(new Set(all).size).toBe(7);
    });

    it('leave out what is not drawn', () => {
        expect(
            keys(
                parseSvg(svg('<defs><rect id="a"/></defs><clipPath id="b"><rect/></clipPath><rect id="c"/>')).elements,
            ),
        ).toEqual(['c']);
    });
});

describe('two copies on a page', () => {
    const picture = parseSvg(
        svg(
            '<defs><linearGradient id="g"/></defs><rect id="a" fill="url(#g)" style="stroke: url(\'#g\')"/><use xlink:href="#a"/><rect fill="url(#other)"/>',
        ),
    );

    it('share no ID, and each finds its own', () => {
        const [one, two] = [instantiateSvg(picture), instantiateSvg(picture)];
        const idsOf = (root: Element): string[] => Array.from(root.querySelectorAll('[id]')).map(el => el.id);
        expect(idsOf(one.svg)).toHaveLength(2);
        expect(idsOf(one.svg).filter(id => idsOf(two.svg).includes(id))).toEqual([]);
        for (const { svg: root, elements } of [one, two]) {
            const gradient = root.querySelector('linearGradient')?.id;
            expect(elements.get('a')?.getAttribute('fill')).toBe(`url(#${gradient})`);
            expect(elements.get('a')?.getAttribute('style')).toBe(`stroke: url(#${gradient})`);
            expect(root.querySelector('use')?.getAttribute('href')).toBe(`#${elements.get('a')?.id}`);
            // nothing of the page is found
            expect(root.outerHTML).not.toContain('other');
            expect(root.outerHTML).not.toContain('data-vis-key');
        }
    });
});

describe('the values in the picture', () => {
    const picture = parseSvg(
        svg(
            '<rect id="tank" x="10" y="20" width="40" height="100" clip-path="url(#c)" transform="translate(5 5)"/>' +
                '<clipPath id="c"><rect/></clipPath>' +
                '<text id="value" x="1" y="2"><tspan x="3" y="4">12</tspan><tspan>3</tspan></text>',
        ),
    );
    // jsdom does not lay out
    const measure = (instance: ReturnType<typeof instantiateSvg>): void =>
        instance.elements.forEach(el => ((el as any).getBBox = () => ({ x: 10, y: 20, width: 40, height: 100 })));

    it('are written and taken back', () => {
        const instance = instantiateSvg(picture);
        measure(instance);
        const binder = new SvgBinder(instance, [
            { element: 'tank', property: 'level', oid: 'a.0.level' },
            { element: 'tank', property: 'rotation', oid: 'a.0.angle' },
            { element: 'value', property: 'text', oid: 'a.0.level', unit: '%' },
        ]);
        const values: Record<string, unknown> = { 'a.0.level': 25, 'a.0.angle': 90 };
        binder.update(id => values[id]);
        const tank = instance.elements.get('tank') as SVGElement;
        expect(tank.getAttribute('transform')).toBe('translate(5 5) rotate(90 30 70)');
        const level = instance.svg.querySelector(
            `[id="${tank.style.getPropertyValue('clip-path').match(/#([^)"]+)/)?.[1]}"]`,
        );
        expect(level?.firstElementChild?.getAttribute('y')).toBe('95');
        // the drawn clip path is still in force
        expect(level?.getAttribute('clip-path')).toBe(`url(#${instance.svg.querySelector('clipPath')?.id})`);
        const text = instance.elements.get('value') as SVGElement;
        expect(text.innerHTML).toBe('<tspan x="3" y="4">25&nbsp;%</tspan>');

        values['a.0.angle'] = null;
        binder.update(id => values[id]);
        expect(tank.getAttribute('transform')).toBe('translate(5 5)');
        expect(tank.style.getPropertyValue('opacity')).toBe('0.35');
        values['a.0.angle'] = 0;
        binder.update(id => values[id]);
        expect(tank.style.getPropertyValue('opacity')).toBe('');
        expect(document.body.children).toHaveLength(0);
    });

    it('do not leave the text as markup', () => {
        const instance = instantiateSvg(picture);
        new SvgBinder(instance, [{ element: 'value', property: 'text', oid: 'a' }]).update(
            () => '<img src=x onerror=alert(1)>',
        );
        expect(instance.svg.querySelector('img')).toBeNull();
        expect(instance.elements.get('value')?.textContent).toBe('<img src=x onerror=alert(1)>');
    });

    it('name the elements that are no longer there', () => {
        const { elements } = instantiateSvg(picture);
        const bindings = [{ element: 'tank' }, { element: 'gone' }, { element: 'gone' }, {}];
        expect(missingElements(bindings, elements)).toEqual(['gone']);
    });
});
