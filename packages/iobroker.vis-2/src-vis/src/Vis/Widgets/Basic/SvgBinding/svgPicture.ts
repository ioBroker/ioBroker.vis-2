import DOMPurify from 'dompurify';

/**
 * Reads an SVG picture that comes from anywhere: only drawing is left of it, and its elements get names that states can
 * be bound to.
 *
 * DOMPurify takes the picture apart, with a list of what an SVG may contain here. On top of that no address leaves the
 * picture, and its CSS is written to the elements it is for: a `<style>` in a page is valid for the whole page, so two
 * pictures of the same drawing program (`.cls-1`) would color each other.
 */

const SVG_NS = 'http://www.w3.org/2000/svg';
/** Marks the elements with a name until the picture is on a page, see instantiateSvg */
const KEY_ATTR = 'data-vis-key';

/** A picture for a page has some thousand elements; more would only make the browser slow */
const MAX_ELEMENTS = 20_000;
const MAX_LENGTH = 5_000_000;
/** Every rule is looked up in the whole picture */
const MAX_RULES = 5_000;
/** A longer one is no drawing */
const MAX_TRANSFORM_LENGTH = 2_000;

/** What is drawn, and can be bound */
const DRAWN_TAGS = [
    'g',
    'path',
    'rect',
    'circle',
    'ellipse',
    'line',
    'polyline',
    'polygon',
    'text',
    'tspan',
    'image',
    'use',
    'svg',
];

const ALLOWED_TAGS = [
    ...DRAWN_TAGS,
    'textPath',
    'title',
    'defs',
    'symbol',
    'linearGradient',
    'radialGradient',
    'stop',
    'pattern',
    'clipPath',
    'mask',
    'marker',
    'filter',
    'feBlend',
    'feColorMatrix',
    'feComponentTransfer',
    'feComposite',
    'feDropShadow',
    'feFlood',
    'feFuncA',
    'feFuncB',
    'feFuncG',
    'feFuncR',
    'feGaussianBlur',
    'feMerge',
    'feMergeNode',
    'feOffset',
];

/** The CSS that is drawing. Each of these is an attribute of SVG, too */
const STYLE_PROPERTIES = [
    'alignment-baseline',
    'baseline-shift',
    'clip-path',
    'clip-rule',
    'color',
    'color-interpolation',
    'color-interpolation-filters',
    'display',
    'dominant-baseline',
    'fill',
    'fill-opacity',
    'fill-rule',
    'filter',
    'flood-color',
    'flood-opacity',
    'font-family',
    'font-size',
    'font-stretch',
    'font-style',
    'font-variant',
    'font-weight',
    'letter-spacing',
    'marker-end',
    'marker-mid',
    'marker-start',
    'mask',
    'opacity',
    'paint-order',
    'shape-rendering',
    'stop-color',
    'stop-opacity',
    'stroke',
    'stroke-dasharray',
    'stroke-dashoffset',
    'stroke-linecap',
    'stroke-linejoin',
    'stroke-miterlimit',
    'stroke-opacity',
    'stroke-width',
    'text-anchor',
    'text-decoration',
    'text-rendering',
    'vector-effect',
    'visibility',
    'word-spacing',
    'writing-mode',
];
/** These are CSS only */
const CSS_ONLY_PROPERTIES = ['isolation', 'marker', 'mix-blend-mode', 'white-space'];

const ALLOWED_ATTR = [
    ...STYLE_PROPERTIES,
    'amplitude',
    'class',
    'clipPathUnits',
    'cx',
    'cy',
    'd',
    'dx',
    'dy',
    'exponent',
    'filterUnits',
    'fr',
    'fx',
    'fy',
    'gradientTransform',
    'gradientUnits',
    'height',
    'href',
    'id',
    'in',
    'in2',
    'intercept',
    'k1',
    'k2',
    'k3',
    'k4',
    'lengthAdjust',
    'markerHeight',
    'markerUnits',
    'markerWidth',
    'maskContentUnits',
    'maskUnits',
    'mode',
    'offset',
    'operator',
    'orient',
    'pathLength',
    'patternContentUnits',
    'patternTransform',
    'patternUnits',
    'points',
    'preserveAspectRatio',
    'primitiveUnits',
    'r',
    'refX',
    'refY',
    'result',
    'rotate',
    'rx',
    'ry',
    'slope',
    'spreadMethod',
    'startOffset',
    'stdDeviation',
    'style',
    'tableValues',
    'textLength',
    'transform',
    'type',
    'values',
    'viewBox',
    'width',
    'x',
    'x1',
    'x2',
    'xlink:href',
    'xml:space',
    'y',
    'y1',
    'y2',
];

/** The only pictures inside of a picture: they come with it, and cannot contain anything but pixels */
const DATA_IMAGE = /^data:image\/(?:png|jpe?g|gif|webp);base64,[a-z\d+/=\s]+$/i;
/** `url(#id)`, and nothing that leads out of the picture */
const LOCAL_URL = /url\(\s*(["']?)#([^"'()\\]+)\1\s*\)/gi;

/** An element of the picture that states can be bound to */
export interface SvgElementInfo {
    /** The name it is found by, also after the picture was imported again */
    key: string;
    /** The name for the user */
    name: string;
    tag: string;
    /** It has neither an ID nor a title: the key was made of how it looks */
    generated: boolean;
    /** A text can be written into it */
    hasText: boolean;
    children: SvgElementInfo[];
}

/** A picture that was read. It is not on a page, see instantiateSvg */
export interface SvgPicture {
    svg: SVGSVGElement;
    /** The elements as a tree */
    elements: SvgElementInfo[];
}

/** One copy of a picture for a page */
export interface SvgInstance {
    svg: SVGSVGElement;
    /** Its elements by their keys */
    elements: Map<string, SVGElement>;
    /** The beginning of all IDs in this copy */
    prefix: string;
}

type Declarations = [property: string, value: string][];

/** Whether a value of CSS or of an attribute draws, and does not load or run anything */
function isSafeValue(value: string): boolean {
    const rest = value.replace(LOCAL_URL, '');
    return (
        // a backslash or a comment could hide a word from the check
        !/[\\<>{};@]|\/\*/.test(rest) &&
        !/(?:url|image|image-set|src|expression|element|paint|attr|env|var)\s*\(/i.test(rest)
    );
}

/** What stays of an attribute; `null` removes it */
function safeAttribute(tag: string, name: string, value: string): string | null {
    if (name === 'href' || name === 'xlink:href') {
        const address = value.trim();
        return address.startsWith('#') || (tag === 'image' && DATA_IMAGE.test(address)) ? address : null;
    }
    if (name === 'style') {
        // checked property by property, see applyStyles
        return value;
    }
    if (name === 'id' || name === 'class') {
        return value;
    }
    return isSafeValue(value) ? value : null;
}

/** Removes the comments of CSS. Not with a regular expression: thousands of `/*` without an end would take minutes */
function withoutComments(css: string): string {
    let result = '';
    let pos = 0;
    while (pos < css.length) {
        const start = css.indexOf('/*', pos);
        if (start === -1) {
            return result + css.substring(pos);
        }
        result += css.substring(pos, start);
        const end = css.indexOf('*/', start + 2);
        if (end === -1) {
            break;
        }
        pos = end + 2;
    }
    return result;
}

/** Splits CSS at a character that is neither in brackets nor in a text */
function splitCss(css: string, separator: string): string[] {
    const parts: string[] = [];
    let start = 0;
    let depth = 0;
    let quote = '';
    for (let i = 0; i < css.length; i++) {
        const c = css[i];
        if (quote) {
            quote = c === quote ? '' : quote;
        } else if (c === '"' || c === "'") {
            quote = c;
        } else if (c === '(' || c === '[') {
            depth++;
        } else if (c === ')' || c === ']') {
            depth--;
        } else if (c === separator && depth <= 0) {
            parts.push(css.substring(start, i));
            start = i + 1;
        }
    }
    parts.push(css.substring(start));
    return parts.map(part => part.trim()).filter(part => part);
}

/** The declarations of a `style` attribute or of a rule that only draw */
export function parseDeclarations(css: string): Declarations {
    const result: Declarations = [];
    splitCss(withoutComments(css), ';').forEach(declaration => {
        const colon = declaration.indexOf(':');
        const property = declaration.substring(0, colon).trim().toLowerCase();
        const value = declaration
            .substring(colon + 1)
            .trim()
            .replace(/!\s*important\s*$/i, '')
            .trim();
        if (
            colon > 0 &&
            value &&
            (STYLE_PROPERTIES.includes(property) ||
                CSS_ONLY_PROPERTIES.includes(property) ||
                property === 'transform' ||
                property === 'font') &&
            isSafeValue(value)
        ) {
            result.push([property, value]);
        }
    });
    return result;
}

/** How much a selector weighs: IDs, then classes and attributes, then the names of elements */
function specificity(selector: string): number {
    const ids = selector.match(/#[\w-]+/g)?.length || 0;
    const classes = selector.match(/\.[\w-]+|\[[^\]]*\]|::?[\w-]+/g)?.length || 0;
    const tags = selector.match(/(?:^|[\s>+~])[a-z][\w-]*/gi)?.length || 0;
    return ids * 1_000_000 + classes * 1_000 + tags;
}

/** The rules of a `<style>`. What stands under a condition (`@media`) or is an animation is left out */
export function parseStyleSheet(css: string): { selector: string; declarations: Declarations }[] {
    const rules: { selector: string; declarations: Declarations; weight: number }[] = [];
    const text = withoutComments(css);
    let pos = 0;
    while (pos < text.length) {
        const open = text.indexOf('{', pos);
        const head = text.substring(pos, open === -1 ? text.length : open).trim();
        const semicolon = text.indexOf(';', pos);
        if (head.startsWith('@') && semicolon !== -1 && (open === -1 || semicolon < open)) {
            // `@import ...;`
            pos = semicolon + 1;
            continue;
        }
        if (open === -1) {
            break;
        }
        let depth = 1;
        let end = open + 1;
        while (end < text.length && depth) {
            if (text[end] === '{') {
                depth++;
            } else if (text[end] === '}') {
                depth--;
            }
            end++;
        }
        if (!head.startsWith('@')) {
            const declarations = parseDeclarations(text.substring(open + 1, depth ? end : end - 1));
            splitCss(head, ',').forEach(selector =>
                rules.push({ selector, declarations, weight: specificity(selector) }),
            );
        }
        pos = end;
    }
    if (rules.length > MAX_RULES) {
        throw new Error('too many styles');
    }
    // the sort is stable, so of two rules of the same weight the later one wins
    return rules.sort((a, b) => a.weight - b.weight);
}

/** A `transform` of CSS as the attribute, which has no units. `null` if it cannot be written as one */
function transformAttribute(css: string): string | null {
    if (css === 'none') {
        return '';
    }
    if (css.length > MAX_TRANSFORM_LENGTH) {
        return null;
    }
    const plain = css
        .replace(/translateX\(([^),]+)\)/gi, 'translate($1, 0)')
        .replace(/translateY\(([^),]+)\)/gi, 'translate(0, $1)')
        .replace(/([\d.])(?:px|deg)\b/gi, '$1');
    // nothing but these functions
    const rest = plain.replace(/(?:matrix|translate|scale|rotate|skewX|skewY)\([\d\s.,e+-]*\)/g, '');
    return /[^\s,]/.test(rest) ? null : plain;
}

/** Writes the CSS of the picture to the elements it is for */
function applyStyles(svg: SVGSVGElement, sheets: string[]): void {
    const styles = new Map<Element, Map<string, string>>();
    const add = (element: Element, declarations: Declarations): void => {
        let style = styles.get(element);
        if (!style) {
            style = new Map();
            styles.set(element, style);
        }
        for (const [property, value] of declarations) {
            style.set(property, value);
        }
    };

    parseStyleSheet(sheets.join('\n')).forEach(({ selector, declarations }) => {
        if (!declarations.length) {
            return;
        }
        try {
            if (svg.matches(selector)) {
                add(svg, declarations);
            }
            svg.querySelectorAll(selector).forEach(element => add(element, declarations));
        } catch {
            // a selector the browser does not know
        }
    });
    [svg, ...svg.querySelectorAll('[style]')].forEach(element => {
        add(element, parseDeclarations(element.getAttribute('style') || ''));
        element.removeAttribute('style');
    });

    styles.forEach((style, element) => {
        const transform = style.get('transform');
        style.delete('transform');
        if (transform !== undefined) {
            // as an attribute, so that a rotation can be added to it
            const attribute = transformAttribute(transform);
            if (attribute !== null) {
                element.setAttribute('transform', attribute);
            }
        }
        if (style.size) {
            element.setAttribute('style', [...style].map(([property, value]) => `${property}: ${value}`).join('; '));
        }
    });
}

/** A length in the unit of the drawing */
function toPixels(length: string | null): number {
    const match = (length || '').trim().match(/^([\d.]+)(px|mm|cm|in|pt|pc)?$/);
    if (!match) {
        return 0;
    }
    const units: Record<string, number> = { px: 1, mm: 96 / 25.4, cm: 96 / 2.54, in: 96, pt: 96 / 72, pc: 16 };
    return (Number(match[1]) || 0) * units[match[2] || 'px'];
}

/** The ID an address in the picture leads to */
function localId(address: string): string {
    const id = address.trim().substring(1);
    try {
        return decodeURIComponent(id);
    } catch {
        return id;
    }
}

function getHref(element: Element): string | null {
    return element.getAttribute('href') ?? element.getAttribute('xlink:href');
}

/**
 * Refuses a picture that would draw too much, and removes a `<use>` that shows itself. Ten groups, each showing the
 * one before ten times, are ten billion elements - from a file of one kilobyte.
 */
function limitUses(svg: SVGSVGElement): void {
    const byId = new Map<string, Element>();
    svg.querySelectorAll('[id]').forEach(element => byId.set(element.id, element));
    const sizes = new Map<Element, number>();
    const open = new Set<Element>();
    const sizeOf = (element: Element): number => {
        const known = sizes.get(element);
        if (known !== undefined) {
            return known;
        }
        if (open.has(element)) {
            // it shows itself
            return Infinity;
        }
        open.add(element);
        let size = 1;
        for (const child of Array.from(element.children)) {
            size += sizeOf(child);
        }
        if (element.tagName === 'use') {
            const target = byId.get(localId(getHref(element) || '#'));
            if (target) {
                size += sizeOf(target);
            }
            if (size === Infinity) {
                element.remove();
                size = 0;
            }
        }
        open.delete(element);
        sizes.set(element, size);
        return size;
    };
    if (sizeOf(svg) > MAX_ELEMENTS) {
        throw new Error('too many elements');
    }
}

/** A short number for a text (FNV-1a) */
function hash(text: string): string {
    let value = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) {
        value = Math.imul(value ^ text.charCodeAt(i), 0x01000193);
    }
    return (value >>> 0).toString(16).padStart(8, '0');
}

/** The title of an element, not the one of its children */
function titleOf(element: Element): string {
    const title = Array.from(element.children).find(child => child.tagName === 'title');
    return title?.textContent?.trim().replace(/\s+/g, ' ') || '';
}

/**
 * Gives every element a key and returns them as a tree
 *
 * The key is the ID, else the title. An element with neither gets one made of what it looks like, not of where it
 * stands: after an element was added to the picture, a place would lead to the neighbour, and a pump would silently
 * show the state of the valve. An element that was redrawn is not found again, and its binding is reported.
 */
function nameElements(svg: SVGSVGElement): SvgElementInfo[] {
    const taken = new Set<string>();
    const isNamed = (element: Element): boolean =>
        DRAWN_TAGS.includes(element.tagName) && (element.tagName !== 'tspan' || !!element.id);

    // the IDs first: a title must not take the key from an element that has it as its ID
    const keys = new Map<Element, string>();
    svg.querySelectorAll('[id]').forEach(element => {
        if (isNamed(element) && !taken.has(element.id)) {
            taken.add(element.id);
            keys.set(element, element.id);
        }
    });

    const hashes = new Map<Element, string>();
    const hashOf = (element: Element): string => {
        let result = hashes.get(element);
        if (result === undefined) {
            const attributes = Array.from(element.attributes)
                .filter(attribute => attribute.name !== 'class' && attribute.name !== 'id')
                .map(attribute => `${attribute.name}=${attribute.value}`)
                .sort();
            const text = element.children.length ? '' : element.textContent || '';
            result = hash(
                [element.tagName, ...attributes, text, ...Array.from(element.children).map(hashOf)].join('\n'),
            );
            hashes.set(element, result);
        }
        return result;
    };

    const collect = (parent: Element): SvgElementInfo[] => {
        const infos: SvgElementInfo[] = [];
        for (const element of Array.from(parent.children)) {
            if (!isNamed(element)) {
                // definitions are not drawn, but an unnamed tspan may contain a named one
                if (element.tagName === 'tspan') {
                    infos.push(...collect(element));
                }
                continue;
            }
            const title = titleOf(element);
            let key = keys.get(element);
            let generated = false;
            if (key === undefined) {
                generated = !title || taken.has(title);
                const wanted = generated ? `${element.tagName}-${hashOf(element)}` : title;
                key = wanted;
                for (let i = 2; taken.has(key); i++) {
                    key = `${wanted}-${i}`;
                }
                taken.add(key);
            }
            element.setAttribute(KEY_ATTR, key);
            infos.push({
                key,
                name: title || key,
                tag: element.tagName,
                generated,
                hasText: element.tagName === 'text' || element.tagName === 'tspan',
                children: collect(element),
            });
        }
        return infos;
    };
    return collect(svg);
}

/**
 * Reads an SVG picture
 *
 * @param text - the content of the file. It is not trusted
 */
export function parseSvg(text: string): SvgPicture {
    if (text.length > MAX_LENGTH) {
        throw new Error('too large');
    }

    // an own instance: its hooks must not see what others sanitize
    const purify = DOMPurify(window);
    const sheets: string[] = [];
    purify.addHook('uponSanitizeElement', (node, data) => {
        if (data.tagName === 'style' && node.textContent) {
            sheets.push(node.textContent);
        }
    });
    purify.addHook('uponSanitizeAttribute', (node, data) => {
        const value = safeAttribute(node.tagName, data.attrName, data.attrValue);
        if (value === null) {
            data.keepAttr = false;
        } else {
            data.attrValue = value;
        }
    });
    const content = purify.sanitize(text, {
        ALLOWED_TAGS,
        ALLOWED_ATTR,
        ALLOW_DATA_ATTR: false,
        ALLOW_ARIA_ATTR: false,
        // It removes IDs like "title" or "body", which are good names. The IDs of the picture never reach the page.
        SANITIZE_DOM: false,
        RETURN_DOM_FRAGMENT: true,
    });

    const svg = content?.querySelector('svg');
    if (!svg || svg.namespaceURI !== SVG_NS) {
        throw new Error('not an SVG');
    }
    svg.remove();
    if (svg.querySelectorAll('*').length > MAX_ELEMENTS) {
        throw new Error('too many elements');
    }

    applyStyles(svg, sheets);
    limitUses(svg);

    // the widget gives the size
    if (!svg.getAttribute('viewBox')) {
        const width = toPixels(svg.getAttribute('width'));
        const height = toPixels(svg.getAttribute('height'));
        if (width && height) {
            svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
        }
    }
    ['width', 'height', 'x', 'y'].forEach(name => svg.removeAttribute(name));

    const elements = nameElements(svg);
    // the CSS of the page has classes, too
    [svg, ...svg.querySelectorAll('[class]')].forEach(element => element.removeAttribute('class'));

    return { svg, elements };
}

/** Counts the copies on this page */
let instances = 0;

/**
 * Makes a copy of a picture for the page
 *
 * All IDs in it are new, and so are the references to them: a second copy, or another picture with the same IDs, would
 * otherwise take its gradients and clip paths from the first one.
 *
 * @param picture - the picture that was read
 */
export function instantiateSvg(picture: SvgPicture): SvgInstance {
    const prefix = `vis-svg-${++instances}`;
    const svg = document.importNode(picture.svg, true);

    const ids = new Map<string, string>();
    [svg, ...svg.querySelectorAll('[id]')].forEach(element => {
        if (element.id) {
            const id = `${prefix}-${ids.size + 1}`;
            // of two elements with the same ID the first one is meant
            if (!ids.has(element.id)) {
                ids.set(element.id, id);
                element.id = id;
            } else {
                element.removeAttribute('id');
            }
        }
    });

    const elements = new Map<string, SVGElement>();
    [svg, ...svg.querySelectorAll('*')].forEach(element => {
        for (const { name, value } of Array.from(element.attributes)) {
            if (name === KEY_ATTR) {
                elements.set(value, element as SVGElement);
                element.removeAttribute(name);
            } else if ((name === 'href' || name === 'xlink:href') && value.startsWith('#')) {
                const id = ids.get(localId(value));
                element.removeAttribute(name);
                if (id) {
                    element.setAttribute('href', `#${id}`);
                }
            } else if (/url\(/i.test(value)) {
                element.setAttribute(
                    name,
                    value.replace(LOCAL_URL, (_all, _quote, id: string) => {
                        const known = ids.get(localId(`#${id}`));
                        // an ID that is not in the picture must not find one of the page
                        return known ? `url(#${known})` : 'none';
                    }),
                );
            }
        }
    });

    return { svg, elements, prefix };
}
