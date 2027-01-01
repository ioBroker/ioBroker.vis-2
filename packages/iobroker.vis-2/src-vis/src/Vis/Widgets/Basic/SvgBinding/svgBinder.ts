import { applyBinding, levelBox, type Box, type ElementLook, type SvgBinding } from './bindings';
import type { SvgInstance } from './svgPicture';

const SVG_NS = 'http://www.w3.org/2000/svg';
/** How pale an element is while its state has no value */
const DIM = 0.35;

/** An element with bindings, and how it was drawn */
interface Target {
    element: SVGElement;
    bindings: SvgBinding[];
    box: Box;
    style: string | null;
    transform: string | null;
    /** The element that takes the text */
    text: Element | null;
    /** The clip path of the fill level, made when it is needed */
    level?: { id: string; rect: Element };
    /** The look on the page, to write only what has changed */
    look: string;
}

/** The names of the elements that are bound, but are not in the picture */
export function missingElements(bindings: SvgBinding[], elements: { has(key: string): boolean }): string[] {
    const names = bindings.map(binding => String(binding.element ?? '')).filter(name => name && !elements.has(name));
    return [...new Set(names)];
}

/** The box of an element in its own coordinates, without its `transform` */
function boxOf(element: SVGElement): Box {
    try {
        const { x, y, width, height } = (element as SVGGraphicsElement).getBBox();
        return { x, y, width, height };
    } catch {
        return { x: 0, y: 0, width: 0, height: 0 };
    }
}

/** Shows the values of states in one copy of a picture */
export class SvgBinder {
    private readonly targets: Target[] = [];

    private levels = 0;

    /**
     * @param instance - the copy of the picture
     * @param bindings - all bindings; those of elements that are not in the picture do nothing
     */
    constructor(
        private readonly instance: SvgInstance,
        bindings: SvgBinding[],
    ) {
        const byElement = new Map<SVGElement, SvgBinding[]>();
        bindings.forEach(binding => {
            const element = instance.elements.get(String(binding.element ?? ''));
            if (element && binding.oid && binding.property) {
                byElement.set(element, [...(byElement.get(element) || []), binding]);
            }
        });

        this.measure(() =>
            byElement.forEach((own, element) =>
                this.targets.push({
                    element,
                    bindings: own,
                    box: own.some(binding => binding.property === 'rotation' || binding.property === 'level')
                        ? boxOf(element)
                        : { x: 0, y: 0, width: 0, height: 0 },
                    style: element.getAttribute('style'),
                    transform: element.getAttribute('transform'),
                    text: element.tagName === 'text' || element.tagName === 'tspan' ? element : null,
                    look: '{}',
                }),
            ),
        );
    }

    /**
     * Elements have a size only on a page that shows them, and a widget can be on a view that is hidden. So they are
     * measured beside the page, before the picture gets to its place.
     */
    private measure(read: () => void): void {
        const { svg } = this.instance;
        if (svg.isConnected) {
            read();
            return;
        }
        const place = document.createElement('div');
        place.style.cssText =
            'position: absolute; left: 0; top: 0; width: 200px; height: 200px; overflow: hidden; visibility: hidden; pointer-events: none;';
        place.appendChild(svg);
        document.body.appendChild(place);
        try {
            read();
        } finally {
            svg.remove();
            place.remove();
        }
    }

    /**
     * Shows the values
     *
     * @param getValue - gives the value of a state; `undefined` while it is not known
     * @param floatComma - the numbers have a comma
     */
    update(getValue: (id: string) => unknown, floatComma?: boolean): void {
        this.targets.forEach(target => {
            const look: ElementLook = {};
            target.bindings.forEach(binding => applyBinding(look, binding, getValue(String(binding.oid)), floatComma));
            const json = JSON.stringify(look);
            if (json !== target.look) {
                target.look = json;
                this.draw(target, look);
            }
        });
    }

    private draw(target: Target, look: ElementLook): void {
        const { element, box } = target;

        if (look.text !== undefined && target.text && target.text.textContent !== look.text) {
            // Drawing programs put the text into a tspan that has the place and the font.
            let leaf = target.text;
            for (let next = leaf.querySelector('tspan'); next; next = leaf.querySelector('tspan')) {
                leaf = next;
            }
            if (leaf !== target.text) {
                target.text.querySelectorAll('tspan').forEach(tspan => {
                    if (!tspan.contains(leaf)) {
                        tspan.remove();
                    }
                });
            }
            leaf.textContent = look.text;
        }

        // always from how it was drawn, so nothing of the last value stays
        this.restore(element, 'style', target.style);
        const { style } = element;
        if (look.fill) {
            style.setProperty('fill', look.fill);
        }
        if (look.stroke) {
            style.setProperty('stroke', look.stroke);
        }
        if (look.visible === false) {
            style.setProperty('display', 'none');
        } else if (look.visible) {
            // it may be drawn as hidden, e.g. on a hidden layer
            style.setProperty('display', 'inline');
            style.setProperty('visibility', 'visible');
        }
        if (look.opacity !== undefined || look.dim) {
            const drawn = parseFloat(style.getPropertyValue('opacity') || element.getAttribute('opacity') || '1');
            const opacity = look.opacity ?? (Number.isFinite(drawn) ? drawn : 1);
            style.setProperty('opacity', String(look.dim ? opacity * DIM : opacity));
        }

        if (look.rotation) {
            const { angle, pivotX, pivotY } = look.rotation;
            const x = box.x + (box.width * pivotX) / 100;
            const y = box.y + (box.height * pivotY) / 100;
            // behind the transformation of the drawing, so in the coordinates the box was measured in
            element.setAttribute('transform', `${target.transform || ''} rotate(${angle} ${x} ${y})`.trim());
        } else {
            this.restore(element, 'transform', target.transform);
        }

        if (look.level) {
            target.level ||= this.createLevel(element);
            const visible = levelBox(box, look.level.part, look.level.direction);
            Object.entries(visible).forEach(([name, value]) => target.level?.rect.setAttribute(name, String(value)));
            style.setProperty('clip-path', `url(#${target.level.id})`);
        }
    }

    // eslint-disable-next-line class-methods-use-this
    private restore(element: Element, name: string, value: string | null): void {
        if (value === null) {
            element.removeAttribute(name);
        } else {
            element.setAttribute(name, value);
        }
    }

    /** A clip path for the fill level. The one the element was drawn with stays in force: it clips the new one */
    private createLevel(element: SVGElement): { id: string; rect: Element } {
        const id = `${this.instance.prefix}-level-${++this.levels}`;
        const clipPath = document.createElementNS(SVG_NS, 'clipPath');
        clipPath.id = id;
        clipPath.setAttribute('clipPathUnits', 'userSpaceOnUse');
        const drawn = element.style.getPropertyValue('clip-path') || element.getAttribute('clip-path');
        if (drawn && drawn !== 'none') {
            clipPath.setAttribute('clip-path', drawn.replace(/["']/g, ''));
        }
        const rect = document.createElementNS(SVG_NS, 'rect');
        clipPath.appendChild(rect);
        this.instance.svg.appendChild(clipPath);
        return { id, rect };
    }
}
