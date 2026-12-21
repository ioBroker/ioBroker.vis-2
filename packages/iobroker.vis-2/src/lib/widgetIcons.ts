/**
 * The pictures of the tab "Widgets" (`widgetReport.ts`): the icon of an adapter and the previews of its widgets, as
 * addresses that admin can load. Admin serves the admin folder of an adapter as `adapter/<adapter>/...` and the file
 * storage of vis-2 as `files/vis-2/...`; both are given relative, so they hold behind a reverse proxy too.
 *
 * A picture is only a help to recognize a widget: where none is found for sure, there is none.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join, posix } from 'node:path';

/** A `data:` URL goes through the message to admin as a whole, so a big one is left out */
const MAX_DATA_URL = 20_000;

/** For `currentColor` of a drawing that becomes a picture of its own: it reads on the light and on the dark theme */
const DRAWING_COLOR = '#8a97a3';

const IMAGE_FILE = /\.(?:svg|png|jpe?g|gif|webp|avif|ico)$/i;

/** How many modules a name is followed through, see {@link BuiltModules} */
const MAX_IMPORTS = 3;

/** One entry of `exposes` in the federation manifest: a widget and the files it is made of */
export interface FederationExpose {
    name?: string;
    path?: string;
    assets?: { js?: { sync?: string[]; async?: string[] } };
}

/**
 * Encode the parts of a path for a URL
 *
 * @param path - with `/` between its parts
 */
function encodePath(path: string): string {
    return path.split('/').map(encodeURIComponent).join('/');
}

/**
 * A `data:` URL of an image if it may be used, else empty
 *
 * @param source - any address
 */
function dataUrl(source: string): string {
    return /^data:image\//i.test(source) && source.length <= MAX_DATA_URL ? source : '';
}

/**
 * A drawing as an address: as a picture it runs no scripts and brings no styles into admin
 *
 * @param svg - the `<svg>` element
 */
function drawingUrl(svg: string): string {
    const picture = /^<svg\b[^>]*\sxmlns=/i.test(svg)
        ? svg
        : svg.replace(/^<svg\b/i, '<svg xmlns="http://www.w3.org/2000/svg"');
    return dataUrl(`data:image/svg+xml,${encodeURIComponent(picture.replace(/currentColor/gi, DRAWING_COLOR))}`);
}

/**
 * The address of a picture in the admin folder of an adapter, empty if it is no picture there
 *
 * @param adapter - name of the adapter
 * @param icon - path of the picture, or a `data:` URL
 * @param baseDir - the folder in the admin folder that the path is relative to
 * @param fileExists - whether a file is in the admin folder of the adapter
 */
export async function adminImageUrl(
    adapter: string,
    icon: unknown,
    baseDir: string,
    fileExists: (adapter: string, file: string) => Promise<boolean>,
): Promise<string> {
    if (typeof icon !== 'string' || !icon) {
        return '';
    }
    if (/^[a-z][a-z0-9+.-]*:/i.test(icon)) {
        return dataUrl(icon);
    }
    const file = posix.normalize(posix.join(baseDir, icon.replace(/[?#].*$/, ''))).replace(/^\/+/, '');
    if (file.startsWith('..') || !IMAGE_FILE.test(file) || !(await fileExists(adapter, file))) {
        return '';
    }
    return `adapter/${encodeURIComponent(adapter)}/${encodePath(file)}`;
}

/**
 * The address of the preview of a widget, empty if it is no picture that vis-2 has
 *
 * @param preview - as the widget gives it: the path of a picture from the root of vis-2, a `data:` URL, a drawing
 * (`<svg>`), or HTML with a picture in it
 * @param wwwDir - `www/` of vis-2 on disk
 */
export function previewImageUrl(preview: string, wwwDir: string): string {
    let source = preview.trim();
    if (/^<svg\b/i.test(source)) {
        return drawingUrl(source);
    }
    if (source.startsWith('<')) {
        const [, double, single] = source.match(/<img\b[^>]*?\ssrc\s*=\s*(?:"([^"]*)"|'([^']*)')/i) || [];
        source = double ?? single ?? '';
    }
    if (/^data:/i.test(source)) {
        return dataUrl(source);
    }
    // a set of vis-1 may name the root itself: `/vis/widgets/...`
    const file = posix.normalize(source.replace(/[?#].*$/, '').replace(/^(?:\.\.)?\/vis(?:-2)?\//, ''));
    if (!/^(?:widgets|img)\//.test(file) || !IMAGE_FILE.test(file) || !existsSync(join(wwwDir, file))) {
        return '';
    }
    return `files/vis-2/${encodePath(file)}`;
}

/**
 * The string literal at a position of a module, null if there is none
 *
 * @param code - the module
 * @param start - where the quote is expected
 */
function readString(code: string, start: number): string | null {
    const quote = code[start];
    if (quote !== '"' && quote !== "'" && quote !== '`') {
        return null;
    }
    let text = '';
    for (let i = start + 1; i < code.length && text.length <= MAX_DATA_URL; i++) {
        if (code[i] === quote) {
            return text;
        }
        if (code[i] === '\\') {
            i++;
        }
        text += code[i] ?? '';
    }
    return null;
}

/**
 * The names in the braces of an `import` or `export`: `{ a as b, c }` as `[['a', 'b'], ['c', 'c']]`
 *
 * @param list - what stands in the braces
 */
function readNames(list: string): [string, string][] {
    return list.split(',').map(item => {
        const [from, to] = item.trim().split(/\s+as\s+/);
        return [from, to || from];
    });
}

/**
 * The built modules of a React widget set. What a widget says about itself (`getWidgetInfo`) is only known when it
 * runs, but its preview is nearly always a constant that can be read in the file: `visPrev:"widgets/..."`. Some sets
 * keep it in a module of its own, as a constant or as a function that puts the name of the widget into a path; the
 * name is followed there through the imports.
 */
class BuiltModules {
    private readonly codes = new Map<string, string>();

    constructor(private readonly dir: string) {}

    private read(file: string): string {
        let code = this.codes.get(file);
        if (code === undefined) {
            code = '';
            if (!posix.normalize(file).startsWith('..')) {
                try {
                    code = readFileSync(join(this.dir, file), 'utf8');
                } catch {
                    // a file that is missing has no preview
                }
            }
            this.codes.set(file, code);
        }
        return code;
    }

    /**
     * All different previews that a module gives to its widgets
     *
     * @param file - path in the folder of the set
     */
    previews(file: string): string[] {
        const code = this.read(file);
        const found = new Set<string>();
        for (const match of code.matchAll(/\bvisPrev\s*:\s*/g)) {
            const start = match.index + match[0].length;
            const [, name, bracket] = code.slice(start, start + 100).match(/^([\w$]+)\s*(\()?\s*/) || [];
            const text = readString(code, start);
            let preview: string;
            if (text !== null) {
                preview = this.fill(file, text, {}, MAX_IMPORTS);
            } else if (name && bracket) {
                const argument = readString(code, start + code.slice(start).indexOf('(') + 1);
                preview = argument === null ? '' : this.resolve(file, name, MAX_IMPORTS, argument);
            } else {
                preview = name ? this.resolve(file, name, MAX_IMPORTS) : '';
            }
            // one that cannot be read counts too: which widget the others belong to is not known then
            found.add(preview);
        }
        return [...found];
    }

    /**
     * Put the constants into a template: `widgets/${dir}/img/a.svg`. Empty if one of them is not known
     *
     * @param file - the module of the template
     * @param text - the template
     * @param known - the names that are known already
     * @param depth - how many modules may still be read
     */
    private fill(file: string, text: string, known: Record<string, string>, depth: number): string {
        let complete = true;
        const filled = text.replace(/\$\{([^}]*)\}/g, (_match, expression: string) => {
            const value =
                known[expression] ?? (/^[\w$]+$/.test(expression) ? this.resolve(file, expression, depth) : '');
            complete &&= !!value;
            return value;
        });
        return complete ? filled : '';
    }

    /**
     * The text that a name stands for in a module, empty if it cannot be read
     *
     * @param file - the module
     * @param name - the name of a constant, or of a function with one argument
     * @param depth - how many modules may still be read
     * @param argument - what the function is called with
     */
    private resolve(file: string, name: string, depth: number, argument?: string): string {
        if (depth <= 0) {
            return '';
        }
        const code = this.read(file);
        const escaped = name.replace(/\$/g, '\\$');

        for (const match of code.matchAll(new RegExp(`(?<![\\w$.])${escaped}\\s*=(?!=)\\s*`, 'g'))) {
            let start = match.index + match[0].length;
            const known: Record<string, string> = {};
            if (argument !== undefined) {
                const [arrow, parameter] = code.slice(start, start + 100).match(/^\(?\s*([\w$]+)\s*\)?\s*=>\s*/) || [];
                if (!arrow) {
                    continue;
                }
                known[parameter] = argument;
                start += arrow.length;
            }
            const text = readString(code, start);
            if (text !== null) {
                return this.fill(file, text, known, depth - 1);
            }
        }

        for (const [, list, target] of code.matchAll(/\bimport\s*\{([^}]*)\}\s*from\s*["'`](\.[^"'`]*)["'`]/g)) {
            const imported = readNames(list).find(([, local]) => local === name)?.[0];
            if (!imported) {
                continue;
            }
            const module = posix.join(posix.dirname(file), target);
            for (const [, exports] of this.read(module).matchAll(/\bexport\s*\{([^}]*)\}/g)) {
                const local = readNames(exports).find(([, exported]) => exported === imported)?.[0];
                if (local) {
                    return this.resolve(module, local, depth - 1, argument);
                }
            }
        }
        return '';
    }
}

/**
 * The previews of the widgets of a React set, in the order of the widgets; empty where none is found
 *
 * @param dir - directory of the remote entry on disk
 * @param exposes - `exposes` of its federation manifest
 * @param widgets - the widgets, `components` in `common.visWidgets`
 */
export function readReactPreviews(dir: string, exposes: FederationExpose[], widgets: string[]): string[] {
    const modules = new BuiltModules(dir);
    return widgets.map(widget => {
        const js = exposes.find(item => item.name === widget || item.path === `./${widget}`)?.assets?.js;
        const files = [...(js?.sync || []), ...(js?.async || [])].filter(file => typeof file === 'string');
        // The files of a widget hold what it imports too, even other widgets: the one named after it comes first,
        // as `Phone-<hash>.js` or `PhoneWidget-<hash>.js`
        const rank = (file: string): number => {
            const base = posix.basename(file);
            if (!base.startsWith(widget)) {
                return 2;
            }
            return /^[-.]/.test(base.slice(widget.length)) ? 0 : 1;
        };
        for (const wanted of [0, 1, 2]) {
            const found = new Set(files.filter(file => rank(file) === wanted).flatMap(file => modules.previews(file)));
            if (found.size) {
                // several: it cannot be told which of them is the one of this widget
                return found.size === 1 ? [...found][0] : '';
            }
        }
        return '';
    });
}
