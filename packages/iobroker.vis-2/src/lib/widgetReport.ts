/**
 * Which widget sets vis-2 found, of which type, and what is wrong with them - for the tab "Widgets" of the instance
 * settings (`textSendTo` in admin/jsonConfig.json) and for the message `widgetSets`.
 *
 * The four types are the four ways a widget gets into vis-2:
 *
 * - `vis-1`: an HTML file in `widgets/` of an adapter with can.js templates, put into `widgets.html`
 * - `vis-2`: the widgets vis-2 brings itself (`src-vis/src/Vis/Widgets`)
 * - `react`: a React widget set of an adapter, loaded by module federation (`common.visWidgets`)
 * - `web-components`: custom elements of an adapter with a manifest (`common.webComponents`)
 *
 * Everything is checked here that can be seen without a browser: the files on disk and in the file storage, the
 * federation manifest of a React set (the same check as `visWidgetSetCompatibility.ts` of the browser), the
 * manifests of the web components and the copies of the widgets of other hosts. What only fails while a browser
 * loads a set is reported by the editor itself.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, normalize, posix } from 'node:path';
import { BUILT_IN_HTML_SETS } from './install';
import { REMOTE_MARKER_FILE, bringsWidgets, type WidgetSetSource } from './remoteWidgets';
import { adminImageUrl, previewImageUrl, readReactPreviews, type FederationExpose } from './widgetIcons';
import { REPORT_LANGUAGES, REPORT_WORDS, type ReportLanguage, type ReportWord } from './widgetReportWords';

export type WidgetSetKind = 'vis-1' | 'vis-2' | 'react' | 'web-components';

export type ProblemLevel = 'error' | 'warning' | 'info';

export type ProblemCode = Extract<
    ReportWord,
    | 'fileMissing'
    | 'notUploaded'
    | 'noWidgets'
    | 'noUrl'
    | 'developerMode'
    | 'external'
    | 'reactNotShared'
    | 'jsxRuntime'
    | 'noManifest'
    | 'i18nDeprecated'
    | 'i18nMissing'
    | 'vis1Only'
    | 'remoteCopy'
    | 'remoteOld'
    | 'remoteTooOld'
    | 'remoteUnavailable'
    | 'nameMismatch'
    | 'duplicateName'
    | 'manifestMissing'
    | 'manifestInvalid'
    | 'moduleMissing'
    | 'moduleManifest'
    | 'duplicateTag'
>;

export interface WidgetSetProblem {
    level: ProblemLevel;
    code: ProblemCode;
    /** What is filled into the text, see {@link REPORT_WORDS} */
    args?: string[];
}

export interface WidgetSetEntry {
    /** Name of the set: the HTML file of vis-1, the remote of a React set, the adapter of web components */
    name: string;
    kind: WidgetSetKind;
    /** e.g. `vis-2-widgets-material`; `vis-2` for its own sets */
    adapter: string;
    version: string;
    /** The widgets as far as they are known without a browser; undefined if they are not */
    widgets?: string[];
    /** With `icons` only: the address of the icon of the adapter in admin, empty if it has none */
    adapterIcon?: string;
    /** With `icons` only: the addresses of the previews of `widgets` in admin, in their order; empty where none is */
    widgetIcons?: string[];
    /** Of a React set: the React it was built with, as its federation manifest says */
    react?: string;
    problems: WidgetSetProblem[];
}

export interface WidgetReport {
    /** vis-2 is reading the widget sets right now, the list may be incomplete */
    building: boolean;
    /** The React vis-2 itself runs on, e.g. `19.3.1` */
    react: string;
    sets: WidgetSetEntry[];
}

/** What the report is made of; the adapter gives it, a test fakes it */
export interface WidgetReportSource {
    /** All instance objects */
    instances: (ioBroker.Object | null | undefined)[];
    /** The host vis-2 runs on */
    ownHost: string;
    /** Whether the js-controller here can fetch the widgets of other hosts (8.0 or newer) */
    canFetchRemote: boolean;
    /** The adapters with widgets of the last build, see `readAdapterList` */
    enabledList: WidgetSetSource[];
    /** The vis-1 sets in `widgets.html` of the last build */
    htmlSets: string[];
    /** `www/` of vis-2 on disk */
    wwwDir: string;
    /** Where the copies of the widgets of other hosts are kept, see `RemoteWidgetCache` */
    remoteDir: string;
    /** vis-2 is reading the widget sets right now */
    building: boolean;
    /** Version of vis-2 */
    version: string;
    /** Whether a file is in the file storage of vis-2, e.g. `widgets/hqwidgets.html` */
    storageExists: (file: string) => Promise<boolean>;
    /** A file of the admin folder of an adapter in the file storage (`<adapter>.admin`), null if it is missing */
    readAdminFile: (adapter: string, file: string) => Promise<string | null>;
    /** Whether a file is in the admin folder of an adapter in the file storage */
    adminFileExists: (adapter: string, file: string) => Promise<boolean>;
    /** Look for the icons of the adapters and the previews of the widgets too: only the table shows them */
    icons?: boolean;
}

/**
 * The sets of the widgets vis-2 brings itself, as their `visSet` names them. The HTML files of the same names in
 * `www/widgets` only bring the code that the widgets of vis-1 projects still call, so they are no sets of their own.
 */
export const BUILT_IN_SETS = ['basic', 'jqui', 'swipe', 'relative', 'absolute'];

/** The vis-1 sets that bring only fonts or styles and no widgets: `vis-google-fonts`. Having no widgets is no problem */
const NO_WIDGETS_SETS = ['google-fonts'];

/** The React of vis-2 if its own federation manifest cannot be read */
const DEFAULT_REACT = '19';

/** First React major that rejects the elements of an older one, see `visWidgetSetCompatibility.ts` */
const BREAKING_REACT_MAJOR = 19;

/** The two names the federation manifest is written under, depending on the bundler */
const MANIFEST_FILES = ['mf-manifest.json', 'mf-stats.json'];

const KIND_ORDER: WidgetSetKind[] = ['react', 'web-components', 'vis-1', 'vis-2'];
const LEVEL_ORDER: (ProblemLevel | 'ok')[] = ['error', 'warning', 'info', 'ok'];

interface FederationManifest {
    shared?: { name: string; version?: string }[];
    exposes?: FederationExpose[];
}

type VisWidgetCollection = ioBroker.VisWidget & { ignoreInVersions?: number[] };

/**
 * Whether the widgets of an instance are for vis-1 only: vis-2 leaves its sets out
 *
 * @param obj - the instance object
 */
export function isForVis1Only(obj: ioBroker.Object | null | undefined): boolean {
    const visWidgets = obj?.type === 'instance' ? obj.common.visWidgets : undefined;
    return !!visWidgets && Object.values(visWidgets).some(w => w?.ignoreInVersions?.includes(2));
}

/**
 * The adapter of an instance ID
 *
 * @param id - like `system.adapter.vis-2-widgets-material.0`
 */
function adapterOf(id: string): string {
    return id.replace(/^system\.adapter\./, '').replace(/\.\d+$/, '');
}

/**
 * The names and previews (HTML) of the widgets of a vis-1 set: of all its `<script type="text/ejs">`. A value may hold
 * `>` (the preview is HTML), so the attributes are read with their quotes.
 *
 * @param html - content of the HTML file of the set
 */
export function readVis1Templates(html: string): { name: string; preview: string }[] {
    const widgets: { name: string; preview: string }[] = [];
    const tags = html.matchAll(/<script\b((?:[^>"']|"[^"]*"|'[^']*')*)>/gi);
    for (const [, attributes] of tags) {
        const values: Record<string, string> = {};
        for (const [, name, double, single] of attributes.matchAll(/([\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
            values[name.toLowerCase()] = double ?? single;
        }
        if (values.type?.toLowerCase() === 'text/ejs' && values.id) {
            widgets.push({ name: values['data-vis-name'] || values.id, preview: values['data-vis-prev'] || '' });
        }
    }
    return widgets;
}

/**
 * Read a JSON file, null if it is missing or no JSON
 *
 * @param file - path on disk
 */
function readJson<T>(file: string): T | null {
    try {
        return JSON.parse(readFileSync(file, 'utf8')) as T;
    } catch {
        return null;
    }
}

/**
 * The federation manifest next to the remote entry of a React set
 *
 * @param dir - directory of the remote entry on disk
 */
function readFederationManifest(dir: string): FederationManifest | null {
    for (const file of MANIFEST_FILES) {
        const manifest = readJson<FederationManifest>(join(dir, file));
        if (manifest) {
            return manifest;
        }
    }
    return null;
}

/**
 * What is wrong with the manifest of a web component - the same check as `checkManifest` of
 * `@iobroker/web-components` 0.8, which is a module for the browser. `module` is required, as the loader requires it
 * of a manifest file
 *
 * @param manifest - the parsed manifest file
 */
export function checkWebComponentManifest(manifest: unknown): string | null {
    if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
        return 'no manifest';
    }
    const m = manifest as Record<string, any>;
    if (m.manifestVersion !== 1) {
        return `unknown manifestVersion ${String(m.manifestVersion)}`;
    }
    if (typeof m.tag !== 'string' || !/^[a-z][a-z0-9._]*-[a-z0-9._-]*$/.test(m.tag)) {
        return `"${String(m.tag)}" is no valid name of a custom element`;
    }
    if (!m.name) {
        return 'name is missing';
    }
    if (typeof m.module !== 'string' || !m.module) {
        return 'module is missing: the file of the element';
    }
    if (m.size !== undefined) {
        const size = m.size as Record<string, unknown> | null;
        const isPx = (value: unknown): boolean => typeof value === 'number' && Number.isFinite(value) && value > 0;
        if (!size || typeof size !== 'object' || !isPx(size.width) || !isPx(size.height)) {
            return 'size needs a width and a height in px';
        }
        if (size.noResize !== undefined && typeof size.noResize !== 'boolean') {
            return 'size.noResize must be true or false';
        }
    }
    if (m.editsValue !== undefined && typeof m.editsValue !== 'boolean') {
        return 'editsValue must be true or false';
    }
    const settings = m.settings as { type?: string; items?: unknown } | undefined;
    if (!settings || (settings.type !== 'panel' && settings.type !== 'tabs')) {
        return 'settings must be a JSON-Config panel or tabs';
    }
    if (!settings.items || typeof settings.items !== 'object') {
        return 'settings have no items';
    }
    return null;
}

/**
 * The text of a manifest in English, for the list of the widgets
 *
 * @param text - a string or `{ en, de, ... }`
 */
function englishText(text: unknown): string {
    if (text && typeof text === 'object') {
        const texts = text as Record<string, string>;
        return texts.en || Object.values(texts).find(value => !!value) || '';
    }
    return typeof text === 'string' ? text : '';
}

/** The worst level of the problems of a set, `ok` if there are none or only notes */
function worstLevel(entry: WidgetSetEntry): ProblemLevel | 'ok' {
    if (entry.problems.some(problem => problem.level === 'error')) {
        return 'error';
    }
    if (entry.problems.some(problem => problem.level === 'warning')) {
        return 'warning';
    }
    return entry.problems.length ? 'info' : 'ok';
}

/**
 * Collect the widget sets and check them
 *
 * @param source - where everything comes from
 */
export async function collectWidgetReport(source: WidgetReportSource): Promise<WidgetReport> {
    const remoteDir = normalize(source.remoteDir);
    const sets: WidgetSetEntry[] = [];

    const ownReact = readFederationManifest(source.wwwDir)?.shared?.find(item => item.name === 'react')?.version;
    const react = ownReact || DEFAULT_REACT;
    const reactMajor = parseInt(react, 10) || parseInt(DEFAULT_REACT, 10);

    // the instances by adapter, those on this host first: its package is the one that was copied
    const byAdapter = new Map<string, ioBroker.InstanceObject[]>();
    for (const obj of source.instances) {
        if (obj?.type !== 'instance' || !obj.common?.version) {
            continue;
        }
        const adapter = adapterOf(obj._id);
        if (adapter === 'vis' || adapter === 'vis-2') {
            continue;
        }
        const list = byAdapter.get(adapter) || [];
        list.push(obj);
        byAdapter.set(adapter, list);
    }
    const isOwnHost = (obj: ioBroker.InstanceObject): boolean => !obj.common.host || obj.common.host === source.ownHost;
    for (const list of byAdapter.values()) {
        list.sort((a, b) => Number(isOwnHost(b)) - Number(isOwnHost(a)) || a._id.localeCompare(b._id));
    }

    const enabledByName = new Map(
        source.enabledList.map(entry => [entry.name.replace(/^iobroker\./i, '').toLowerCase(), entry]),
    );

    /** The problem of an adapter that only has instances on other hosts and whose widgets could not be fetched */
    const remoteProblem = (adapter: string): WidgetSetProblem | null => {
        const list = byAdapter.get(adapter) || [];
        if (!list.length || list.some(isOwnHost) || enabledByName.has(adapter)) {
            return null;
        }
        const hosts = [...new Set(list.map(obj => obj.common.host))].join(', ');
        return source.canFetchRemote
            ? { level: 'warning', code: 'remoteUnavailable', args: [hosts] }
            : { level: 'warning', code: 'remoteTooOld', args: [hosts] };
    };

    /** Where the widgets of an adapter came from if they are a copy of another host */
    const remoteNotes = (entry: WidgetSetSource | undefined): WidgetSetProblem[] => {
        if (!entry || !normalize(entry.path).startsWith(remoteDir)) {
            return [];
        }
        const marker = readJson<{ host?: string; version?: string }>(join(entry.path, REMOTE_MARKER_FILE));
        if (!marker?.host) {
            return [];
        }
        const version = entry.pack?.common?.version;
        if (version && marker.version && marker.version !== version) {
            return [{ level: 'warning', code: 'remoteOld', args: [marker.version, marker.host] }];
        }
        return [{ level: 'info', code: 'remoteCopy', args: [marker.host] }];
    };

    // ---- vis-2: the widgets vis-2 brings itself ----
    for (const name of BUILT_IN_SETS) {
        sets.push({ name, kind: 'vis-2', adapter: 'vis-2', version: source.version, problems: [] });
    }

    // ---- vis-1: the HTML sets in widgets.html ----
    const findHtmlAdapter = (name: string): WidgetSetSource | undefined =>
        enabledByName.get(`vis-${name}`.toLowerCase()) || enabledByName.get(name.toLowerCase());

    for (const name of source.htmlSets) {
        if (BUILT_IN_HTML_SETS.includes(name)) {
            continue;
        }
        const entry = findHtmlAdapter(name);
        const file = `widgets/${name}.html`;
        const problems: WidgetSetProblem[] = [];
        let widgets: string[] | undefined;
        let widgetIcons: string[] | undefined;
        if (!existsSync(join(source.wwwDir, file))) {
            problems.push({ level: 'error', code: 'fileMissing', args: [file] });
        } else {
            const templates = readVis1Templates(readFileSync(join(source.wwwDir, file), 'utf8'));
            widgets = templates.map(template => template.name);
            if (source.icons) {
                widgetIcons = templates.map(template => previewImageUrl(template.preview, source.wwwDir));
            }
            if (!widgets.length && !NO_WIDGETS_SETS.includes(name)) {
                problems.push({ level: 'warning', code: 'noWidgets' });
            }
            // the upload comes at the end of reading the sets: until then a file is missing there for a reason
            if (!source.building && !(await source.storageExists(file))) {
                problems.push({ level: 'error', code: 'notUploaded', args: [file] });
            }
        }
        problems.push(...remoteNotes(entry));
        sets.push({
            name,
            kind: 'vis-1',
            adapter: entry ? entry.name.replace(/^iobroker\./i, '') : '',
            version: entry?.pack?.common?.version || '',
            widgets,
            widgetIcons,
            problems,
        });
    }

    // the HTML files of an adapter that no adapter is named after: the build deletes them (syncWidgetSets)
    if (!source.building) {
        for (const entry of source.enabledList) {
            if (entry.pack?.common?.visWidgets) {
                continue;
            }
            let files: string[] = [];
            try {
                files = readdirSync(join(entry.path, 'widgets')).filter(file => file.endsWith('.html'));
            } catch {
                // no widgets folder, nothing to drop
            }
            for (const file of files) {
                const name = file.replace(/\.html$/, '');
                if (!BUILT_IN_HTML_SETS.includes(name) && !findHtmlAdapter(name)) {
                    sets.push({
                        name,
                        kind: 'vis-1',
                        adapter: entry.name.replace(/^iobroker\./i, ''),
                        version: entry.pack?.common?.version || '',
                        problems: [{ level: 'error', code: 'nameMismatch', args: [name] }],
                    });
                }
            }
        }
    }

    // adapters with vis-1 widgets on other hosts only, whose widgets could not be fetched
    for (const [adapter, list] of byAdapter) {
        const common = list[0].common;
        if (common.visWidgets || !bringsWidgets(adapter, common)) {
            continue;
        }
        const problem = remoteProblem(adapter);
        if (problem) {
            sets.push({ name: adapter, kind: 'vis-1', adapter, version: common.version, problems: [problem] });
        }
    }

    // ---- react: common.visWidgets ----
    const remoteNames = new Map<string, Set<string>>();
    const reactSets: WidgetSetEntry[] = [];
    for (const [adapter, list] of byAdapter) {
        const visWidgets = list[0].common.visWidgets;
        if (!visWidgets || typeof visWidgets !== 'object') {
            continue;
        }
        const entry = enabledByName.get(adapter);
        const notFetched = remoteProblem(adapter);
        for (const key of Object.keys(visWidgets)) {
            if (key === 'i18n') {
                continue;
            }
            const collection = visWidgets[key] || ({} as VisWidgetCollection);
            const name = collection.name || key;
            const set: WidgetSetEntry = {
                name,
                kind: 'react',
                adapter,
                version: list[0].common.version,
                widgets: Array.isArray(collection.components) ? collection.components.map(String) : undefined,
                problems: [],
            };
            reactSets.push(set);
            if (visWidgets.i18n) {
                // it still works: the browser only warns
                set.problems.push({ level: 'info', code: 'i18nDeprecated' });
            }
            if (Array.isArray(collection.ignoreInVersions) && collection.ignoreInVersions.includes(2)) {
                set.problems.push({ level: 'info', code: 'vis1Only' });
                continue;
            }
            const names = remoteNames.get(name) || new Set<string>();
            names.add(adapter);
            remoteNames.set(name, names);

            if (!set.widgets?.length) {
                set.problems.push({ level: 'warning', code: 'noWidgets' });
            }
            const url = typeof collection.url === 'string' ? collection.url : '';
            if (!url) {
                set.problems.push({ level: 'error', code: 'noUrl' });
                continue;
            }
            if (/^https?:\/\//i.test(url)) {
                // the developer mode points the set to the dev server of the widget set
                set.problems.push(
                    url.startsWith('http://')
                        ? { level: 'warning', code: 'developerMode', args: [url] }
                        : { level: 'info', code: 'external', args: [url] },
                );
                continue;
            }
            const file = posix.normalize(`widgets/${url}`);
            if (!existsSync(join(source.wwwDir, file))) {
                set.problems.push(notFetched || { level: 'error', code: 'fileMissing', args: [file] });
                continue;
            }
            if (!source.building && !(await source.storageExists(file))) {
                set.problems.push({ level: 'error', code: 'notUploaded', args: [file] });
            }
            const dir = join(source.wwwDir, posix.dirname(file));
            const manifest = readFederationManifest(dir);
            if (source.icons && set.widgets && Array.isArray(manifest?.exposes)) {
                set.widgetIcons = readReactPreviews(dir, manifest.exposes, set.widgets).map(preview =>
                    previewImageUrl(preview, source.wwwDir),
                );
            }
            if (manifest?.shared?.length) {
                const shared = manifest.shared.map(item => item.name);
                set.react = manifest.shared.find(item => item.name === 'react')?.version;
                if (!shared.includes('react')) {
                    set.problems.push({ level: 'error', code: 'reactNotShared' });
                } else if (reactMajor >= BREAKING_REACT_MAJOR && !shared.includes('react/jsx-runtime')) {
                    set.problems.push({ level: 'error', code: 'jsxRuntime', args: [String(reactMajor)] });
                }
            } else {
                set.problems.push({ level: 'info', code: 'noManifest', args: [String(reactMajor)] });
            }
            if ((collection.i18n as unknown) === true && !existsSync(join(dir, 'i18n', 'en.json'))) {
                set.problems.push({
                    level: 'warning',
                    code: 'i18nMissing',
                    args: [`${posix.dirname(file)}/i18n/*.json`],
                });
            }
            set.problems.push(...remoteNotes(entry));
        }
    }
    // two adapters with a remote of the same name: the federation registers only the first
    for (const set of reactSets) {
        const others = [...(remoteNames.get(set.name) || [])].filter(adapter => adapter !== set.adapter);
        if (others.length && !set.problems.some(problem => problem.code === 'vis1Only')) {
            set.problems.unshift({ level: 'error', code: 'duplicateName', args: [others.join(', ')] });
        }
    }
    sets.push(...reactSets);

    // ---- web components: common.webComponents ----
    const tags = new Map<string, string[]>();
    const componentSets: { set: WidgetSetEntry; tags: string[] }[] = [];
    for (const [adapter, list] of byAdapter) {
        const files = (list[0].common as { webComponents?: unknown }).webComponents;
        if (!Array.isArray(files)) {
            continue;
        }
        const set: WidgetSetEntry = {
            name: adapter,
            kind: 'web-components',
            adapter,
            version: list[0].common.version,
            widgets: [],
            widgetIcons: source.icons ? [] : undefined,
            problems: [],
        };
        const ownTags: string[] = [];
        for (let index = 0; index < files.length; index++) {
            // a path, or the short form of the manifest with the path in `manifest` (@iobroker/web-components 0.8)
            const entry: unknown = files[index];
            const item =
                typeof entry === 'string'
                    ? entry
                    : entry &&
                        typeof entry === 'object' &&
                        typeof (entry as { manifest?: unknown }).manifest === 'string'
                      ? (entry as { manifest: string }).manifest
                      : '';
            if (!item) {
                set.problems.push({
                    level: 'error',
                    code: 'manifestInvalid',
                    args: [`common.webComponents[${index}]`, 'names no manifest file'],
                });
                continue;
            }
            const file = posix.normalize(item.replace(/^\/+/, ''));
            if (!/\.json$/i.test(file)) {
                // a module that exports its manifest (@iobroker/web-components before 0.3)
                set.widgets!.push(posix.basename(file));
                set.widgetIcons?.push('');
                set.problems.push({ level: 'info', code: 'moduleManifest', args: [file] });
                continue;
            }
            if (file.startsWith('..')) {
                set.problems.push({
                    level: 'error',
                    code: 'manifestInvalid',
                    args: [item, 'it must be in the admin folder of the adapter'],
                });
                continue;
            }
            const text = await source.readAdminFile(adapter, file);
            if (text === null) {
                set.problems.push({ level: 'error', code: 'manifestMissing', args: [`${adapter}.admin/${file}`] });
                continue;
            }
            let manifest: Record<string, any>;
            try {
                manifest = JSON.parse(text);
            } catch {
                set.problems.push({ level: 'error', code: 'manifestInvalid', args: [file, 'no valid JSON'] });
                continue;
            }
            const problem = checkWebComponentManifest(manifest);
            if (problem) {
                set.problems.push({ level: 'error', code: 'manifestInvalid', args: [file, problem] });
                continue;
            }
            const name = englishText(manifest.name);
            set.widgets!.push(name ? `${name} <${manifest.tag}>` : `<${manifest.tag}>`);
            set.widgetIcons?.push(
                await adminImageUrl(adapter, manifest.icon, posix.dirname(file), source.adminFileExists),
            );
            ownTags.push(manifest.tag);
            const tagAdapters = tags.get(manifest.tag) || [];
            tagAdapters.push(adapter);
            tags.set(manifest.tag, tagAdapters);
            if (!/^[a-z][a-z0-9+.-]*:/i.test(manifest.module)) {
                const module = posix.normalize(posix.join(posix.dirname(file), manifest.module));
                if (module.startsWith('..') || !(await source.adminFileExists(adapter, module))) {
                    set.problems.push({ level: 'error', code: 'moduleMissing', args: [`${adapter}.admin/${module}`] });
                }
            }
        }
        if (!files.length) {
            set.problems.push({ level: 'warning', code: 'noWidgets' });
        }
        componentSets.push({ set, tags: ownTags });
    }
    // the same element of two adapters: the palette takes the first one only
    for (const { set, tags: ownTags } of componentSets) {
        for (const tag of ownTags) {
            const others = [...new Set(tags.get(tag))].filter(adapter => adapter !== set.adapter);
            if (others.length) {
                set.problems.push({ level: 'warning', code: 'duplicateTag', args: [tag, others.join(', ')] });
            }
        }
        sets.push(set);
    }

    if (source.icons) {
        const icons = new Map<string, string>();
        for (const obj of source.instances) {
            const adapter = obj?.type === 'instance' ? adapterOf(obj._id) : '';
            if (adapter && !icons.get(adapter) && sets.some(set => set.adapter === adapter)) {
                icons.set(adapter, await adminImageUrl(adapter, obj!.common.icon, '', source.adminFileExists));
            }
        }
        for (const set of sets) {
            set.adapterIcon = icons.get(set.adapter) || '';
        }
    }

    sets.sort(
        (a, b) =>
            LEVEL_ORDER.indexOf(worstLevel(a)) - LEVEL_ORDER.indexOf(worstLevel(b)) ||
            KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) ||
            a.name.localeCompare(b.name) ||
            a.adapter.localeCompare(b.adapter),
    );

    return { building: source.building, react, sets };
}

/**
 * The language of the report: the given one if it is known, else English
 *
 * @param lang - e.g. `de`
 */
export function reportLanguage(lang: unknown): ReportLanguage {
    return REPORT_LANGUAGES.includes(lang as ReportLanguage) ? (lang as ReportLanguage) : 'en';
}

/**
 * Escape a text for HTML
 *
 * @param text - any text
 */
function escapeHtml(text: string): string {
    return text
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

/**
 * A word of the report with its arguments filled in
 *
 * @param key - the word
 * @param lang - the language
 * @param args - for `{0}`, `{1}`...
 * @param html - escape the word and the arguments for HTML
 */
function word(key: ReportWord, lang: ReportLanguage, args: (string | number)[] = [], html = false): string {
    let text: string = REPORT_WORDS[key][lang] || REPORT_WORDS[key].en;
    if (html) {
        text = escapeHtml(text);
    }
    return text.replace(/\{(\d+)\}/g, (match, index: string) => {
        const arg = args[parseInt(index, 10)];
        if (arg === undefined) {
            return match;
        }
        return html ? escapeHtml(String(arg)) : String(arg);
    });
}

/**
 * The text of a problem
 *
 * @param problem - the problem
 * @param lang - the language
 */
export function problemText(problem: WidgetSetProblem, lang: ReportLanguage): string {
    return word(problem.code, lang, problem.args);
}

/**
 * The report for the message `widgetSets` with `format: 'json'`: the texts of the problems in the given language
 *
 * @param report - the report
 * @param lang - the language
 */
export function widgetReportJson(
    report: WidgetReport,
    lang: ReportLanguage,
): Omit<WidgetReport, 'sets'> & { sets: (WidgetSetEntry & { problems: (WidgetSetProblem & { text: string })[] })[] } {
    return {
        ...report,
        sets: report.sets.map(set => ({
            ...set,
            problems: set.problems.map(problem => ({ ...problem, text: problemText(problem, lang) })),
        })),
    };
}

/**
 * A finding of the system health of admin, the answer to `getHealth` (`ioBroker.HealthFinding` of newer
 * `@iobroker/types`)
 */
export interface WidgetHealthFinding {
    check: ProblemCode;
    severity: 'error' | 'warning' | 'info';
    lens: 'running' | 'config';
    subject: string;
    title: ioBroker.Translated;
    message: ioBroker.Translated;
    link: string;
}

/**
 * The problems that `lib/health.ts` reports to the system health from what the last build found, as
 * `widgetFilesMissing`: a file the file storage lacks after the upload, and the widgets of another host that could not
 * be fetched. The tab "Widgets" shows them, the system health only once.
 */
export const REPORTED_BY_HEALTH: ProblemCode[] = ['notUploaded', 'remoteUnavailable'];

/** The problems a user can do nothing about but update or install the adapter again, and the advice for them */
const HEALTH_ADVICE: Partial<Record<ProblemCode, ReportWord>> = {
    fileMissing: 'adviceReinstall',
    noWidgets: 'adviceUpdate',
    noUrl: 'adviceUpdate',
    i18nMissing: 'adviceUpdate',
    nameMismatch: 'adviceUpdate',
    duplicateName: 'adviceUpdate',
    manifestMissing: 'adviceUpdate',
    manifestInvalid: 'adviceUpdate',
    moduleMissing: 'adviceUpdate',
    duplicateTag: 'adviceUpdate',
};

/**
 * What a finding is about: the set, and for a problem of which one set may have several, its file or element too.
 * It must stay the same as long as the problem does, so "Don't report again" in admin holds: no version in it.
 *
 * @param set - the set
 * @param problem - one of its problems
 */
function healthSubject(set: WidgetSetEntry, problem: WidgetSetProblem): string {
    const base =
        set.kind === 'web-components' || !set.adapter || set.adapter === set.name
            ? set.adapter || set.name
            : `${set.adapter}/${set.name}`;
    switch (problem.code) {
        case 'manifestMissing':
        case 'moduleMissing':
            // `<adapter>.admin/<file>`
            return problem.args?.[0] || base;
        case 'manifestInvalid':
            return `${base}/${problem.args?.[0] || ''}`;
        case 'duplicateTag':
            return `${base} <${problem.args?.[0] || ''}>`;
        default:
            return base;
    }
}

/**
 * The problems of the widget sets as findings for the system health of admin (message `getHealth`): the errors and
 * warnings, not the notes - nobody has to act on those - and not those of {@link REPORTED_BY_HEALTH}. Every finding
 * leads to the tab "Widgets" of the instance settings, which shows the whole list.
 *
 * @param report - the report
 * @param namespace - of this instance, e.g. `vis-2.0`
 */
export function widgetHealthFindings(report: WidgetReport, namespace: string): WidgetHealthFinding[] {
    const findings: WidgetHealthFinding[] = [];
    const seen = new Set<string>();
    for (const set of report.sets) {
        const label =
            set.kind === 'web-components'
                ? `${set.adapter} ${set.version}`.trim()
                : set.adapter
                  ? `${set.name} (${`${set.adapter} ${set.version}`.trim()})`
                  : set.name;
        for (const problem of set.problems) {
            if (problem.level === 'info' || REPORTED_BY_HEALTH.includes(problem.code)) {
                continue;
            }
            const subject = healthSubject(set, problem);
            // admin shows only the first finding of a kind and subject
            if (seen.has(`${problem.code}/${subject}`)) {
                continue;
            }
            seen.add(`${problem.code}/${subject}`);
            const advice = HEALTH_ADVICE[problem.code];
            const titleWord = `title_${problem.code}`;
            const title = {} as ioBroker.Translated;
            const message = {} as ioBroker.Translated;
            for (const lang of REPORT_LANGUAGES) {
                title[lang] = titleWord in REPORT_WORDS ? word(titleWord as ReportWord, lang) : problem.code;
                message[lang] = `${label}: ${problemText(problem, lang)}${advice ? `. ${word(advice, lang)}` : ''}`;
            }
            findings.push({
                check: problem.code,
                severity: problem.level,
                lens: problem.code === 'developerMode' ? 'config' : 'running',
                subject,
                title,
                message,
                link: `#tab-instances/config/system.adapter.${namespace}/widgets`,
            });
        }
    }
    return findings;
}

const KIND_COLORS: Record<WidgetSetKind, string> = {
    'vis-1': '#8d6e63',
    'vis-2': '#1e88e5',
    react: '#00897b',
    'web-components': '#8e24aa',
};

const LEVEL_COLORS: Record<ProblemLevel | 'ok', string> = {
    error: '#e53935',
    warning: '#fb8c00',
    info: '#78909c',
    ok: '#43a047',
};

const LEVEL_SIGNS: Record<ProblemLevel, string> = {
    error: '●',
    warning: '▲',
    info: 'ℹ',
};

/** The styles of the table; they only use colors that read on the light and on the dark theme of admin */
const STYLE = `<style>
.vis2-wr{font-size:14px;line-height:1.45}
.vis2-wr p{margin:0 0 8px}
.vis2-wr .vis2-wr-scroll{overflow-x:auto}
.vis2-wr table{border-collapse:collapse;width:100%}
.vis2-wr th,.vis2-wr td{border-bottom:1px solid rgba(128,128,128,.3);padding:6px 8px;text-align:left;vertical-align:top}
.vis2-wr th{font-weight:600;background:rgba(128,128,128,.12);white-space:nowrap}
.vis2-wr .vis2-wr-kind{display:inline-block;padding:1px 8px;border-radius:10px;color:#fff;font-size:12px;white-space:nowrap}
.vis2-wr .vis2-wr-dim{opacity:.7;font-size:12px}
.vis2-wr .vis2-wr-name{font-family:monospace;font-size:13px;white-space:nowrap}
.vis2-wr .vis2-wr-problem{margin:0 0 2px}
.vis2-wr summary{cursor:pointer;white-space:nowrap}
.vis2-wr .vis2-wr-list{font-size:12px;opacity:.85;max-width:420px;word-break:break-word}
.vis2-wr img{object-fit:contain;vertical-align:middle}
.vis2-wr .vis2-wr-icon{width:24px;height:24px;margin-right:8px}
.vis2-wr .vis2-wr-thumb{width:24px;height:24px;margin-left:6px;border-radius:4px;background:rgba(128,128,128,.4)}
.vis2-wr details[open] .vis2-wr-thumbs{display:none}
.vis2-wr .vis2-wr-tiles{display:flex;flex-wrap:wrap;gap:8px;width:420px;max-width:100%;margin-top:6px}
.vis2-wr .vis2-wr-tile{width:76px;font-size:11px;line-height:1.25;text-align:center;overflow-wrap:anywhere}
.vis2-wr .vis2-wr-prev{display:block;box-sizing:border-box;width:76px;height:52px;padding:4px;margin-bottom:3px;border-radius:6px;background:rgba(128,128,128,.4)}
</style>`;

/** How many previews a row shows before the list of its widgets is opened */
const MAX_THUMBS = 4;

/**
 * A picture of the table. It is loaded when it gets visible: those of a closed list are not loaded at all. The name
 * stands beside it, so it has no text of its own, and one that cannot be loaded leaves no broken picture.
 *
 * @param url - the address in admin
 * @param className - its style
 */
function image(url: string, className: string): string {
    return `<img class="${className}" src="${escapeHtml(url)}" alt="" loading="lazy">`;
}

/**
 * The widgets of a set: their number and first previews, and the list to open - with the previews as tiles, or the
 * names only if there is no preview
 *
 * @param set - the set
 */
function renderWidgets(set: WidgetSetEntry): string {
    if (!set.widgets?.length) {
        return set.widgets ? '0' : '—';
    }
    const icons = (set.widgetIcons || []).filter(icon => icon);
    if (!icons.length) {
        return (
            `<details><summary>${set.widgets.length}</summary>` +
            `<div class="vis2-wr-list">${set.widgets.map(escapeHtml).join(', ')}</div></details>`
        );
    }
    const thumbs = icons.slice(0, MAX_THUMBS).map(icon => image(icon, 'vis2-wr-thumb'));
    if (icons.length > MAX_THUMBS) {
        thumbs.push(' …');
    }
    const tiles = set.widgets.map((widget, index) => {
        const icon = set.widgetIcons?.[index];
        return (
            `<div class="vis2-wr-tile">${icon ? image(icon, 'vis2-wr-prev') : '<span class="vis2-wr-prev"></span>'}` +
            `${escapeHtml(widget)}</div>`
        );
    });
    return (
        `<details><summary>${set.widgets.length}<span class="vis2-wr-thumbs">${thumbs.join('')}</span></summary>` +
        `<div class="vis2-wr-tiles">${tiles.join('')}</div></details>`
    );
}

/**
 * The report as an HTML table, for `textSendTo` with `container: "html"` in the instance settings. Everything that
 * comes from the objects or files of other adapters is escaped.
 *
 * @param report - the report
 * @param lang - the language
 */
export function renderWidgetReport(report: WidgetReport, lang: ReportLanguage): string {
    const t = (key: ReportWord, ...args: (string | number)[]): string => word(key, lang, args, true);

    const counts: Record<WidgetSetKind, number> = { 'vis-1': 0, 'vis-2': 0, react: 0, 'web-components': 0 };
    let errors = 0;
    let warnings = 0;
    for (const set of report.sets) {
        counts[set.kind]++;
        errors += set.problems.filter(problem => problem.level === 'error').length;
        warnings += set.problems.filter(problem => problem.level === 'warning').length;
    }

    const parts: string[] = [STYLE, '<div class="vis2-wr">'];
    if (report.building) {
        parts.push(`<p style="color:${LEVEL_COLORS.warning}">${t('building')}</p>`);
    }
    if (!report.sets.length) {
        parts.push(`<p>${t('none')}</p></div>`);
        return parts.join('');
    }

    const kinds = KIND_ORDER.filter(kind => counts[kind])
        .map(kind => `${counts[kind]} ${kind === 'web-components' ? 'web components' : kind}`)
        .join(', ');
    const state: string[] = [];
    if (errors) {
        state.push(`<b style="color:${LEVEL_COLORS.error}">${errors === 1 ? t('error1') : t('errors', errors)}</b>`);
    }
    if (warnings) {
        state.push(
            `<b style="color:${LEVEL_COLORS.warning}">${warnings === 1 ? t('warning1') : t('warnings', warnings)}</b>`,
        );
    }
    if (!state.length) {
        state.push(`<b style="color:${LEVEL_COLORS.ok}">${t('noProblems')}</b>`);
    }
    parts.push(`<p><b>${t('summary', report.sets.length)}</b> (${escapeHtml(kinds)}) · ${state.join(', ')}</p>`);
    parts.push(`<p class="vis2-wr-dim">${t('legend')}</p>`);

    parts.push('<div class="vis2-wr-scroll"><table><thead><tr>');
    for (const key of ['col_set', 'col_kind', 'col_adapter', 'col_version', 'col_widgets', 'col_problems'] as const) {
        parts.push(`<th>${t(key)}</th>`);
    }
    parts.push('</tr></thead><tbody>');

    for (const set of report.sets) {
        const level = worstLevel(set);
        const mark = level === 'error' || level === 'warning' ? `box-shadow:inset 3px 0 ${LEVEL_COLORS[level]};` : '';
        const kind =
            `<span class="vis2-wr-kind" style="background:${KIND_COLORS[set.kind]}">` +
            `${set.kind === 'web-components' ? 'web components' : set.kind}</span>${
                set.react ? `<div class="vis2-wr-dim">React ${escapeHtml(set.react)}</div>` : ''
            }`;
        const adapter =
            (set.adapterIcon ? image(set.adapterIcon, 'vis2-wr-icon') : '') +
            (set.kind === 'vis-2'
                ? `vis-2 <span class="vis2-wr-dim">(${t('builtIn')})</span>`
                : escapeHtml(set.adapter || '—'));
        const problems = set.problems.length
            ? set.problems
                  .map(
                      problem =>
                          `<div class="vis2-wr-problem"><span style="color:${LEVEL_COLORS[problem.level]}">` +
                          `${LEVEL_SIGNS[problem.level]}</span> ${word(problem.code, lang, problem.args, true)}</div>`,
                  )
                  .join('')
            : `<span style="color:${LEVEL_COLORS.ok}">✔ ${t('ok')}</span>`;

        parts.push(
            '<tr>' +
                `<td style="${mark}"><span class="vis2-wr-name">${escapeHtml(set.name)}</span></td>` +
                `<td>${kind}</td>` +
                `<td>${adapter}</td>` +
                `<td>${escapeHtml(set.version || '—')}</td>` +
                `<td>${renderWidgets(set)}</td>` +
                `<td>${problems}</td>` +
                '</tr>',
        );
    }
    parts.push('</tbody></table></div>');
    parts.push(`<p class="vis2-wr-dim" style="margin-top:8px">${t('footnote')}</p>`);
    parts.push('</div>');
    return parts.join('');
}
