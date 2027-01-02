/**
 * Where the views use states and objects - the answer to the message `getStateUsages` that admin sends to every
 * instance with `common.supportedMessages.stateUsages` (`StateUsagesRequest` / `StateUsagesAnswer` of js-controller 8,
 * defined here, as the published `@iobroker/types` may not have them yet). admin shows it in the object browser and
 * warns with it before an object is deleted.
 *
 * A widget uses the IDs the runtime subscribes for it: `getUsedObjectIDsInWidget` of `states.ts`, the copy of the one
 * in `src-vis/src/Vis/visUtils.tsx`, tells them. A view uses the IDs of its menu entry, of the bindings in its CSS and
 * of its sections, found the way `visNavigationSettings.ts`, `visViewStyle.ts` and `visSections.ts` find them.
 *
 * The projects are files, so a usage names no object; it links to the editor instead.
 */
import type { AnyWidgetId, GroupWidgetId, Project, VisStateUsage, Widget, WidgetData } from '@iobroker/types-vis-2';
import { extractBinding, getUsedObjectIDsInWidget, replaceGroupAttr } from './states';

/** `read`: the value is read or shown, `write`: it is written or controlled, `trigger`: its change starts something */
export type StateUsageAccess = 'read' | 'write' | 'trigger';

/** One usage as admin expects it (`StateUsage` of js-controller 8) */
export interface StateUsage {
    /** The ID, or the pattern if `pattern` is set */
    id: string;
    /** `id` has a `*` wildcard */
    pattern?: boolean;
    access?: StateUsageAccess[];
    /** The place, coarse to fine, in the language of the request: project, view, widget */
    where: string[];
    /** The object that holds the usage - none here, the projects are files */
    objectId?: string;
    /** The editor at this view with the widget selected; with the placeholders of `common.localLinks` */
    link?: string;
    active?: boolean;
    runtime?: boolean;
}

/** The request of admin (`StateUsagesRequest` of js-controller 8) */
export interface StateUsagesRequest {
    /** Only the usages of these IDs, including the patterns that match one of them; without them all */
    ids?: string[];
    /** The language of `where` */
    lang?: ioBroker.Languages;
}

/** The answer (`StateUsagesAnswer` of js-controller 8) */
export interface StateUsagesAnswer {
    version: 1;
    usages: StateUsage[];
    error?: string;
}

/** Where in a project an ID is used, before it is put into words: one per ID and place */
export interface ProjectUsage {
    /** The ID, or the pattern if `pattern` is set */
    id: string;
    pattern?: boolean;
    access: StateUsageAccess[];
    view: string;
    /** The widget that uses the ID; none if the view itself uses it */
    widget?: {
        id: AnyWidgetId;
        name?: string;
        tpl?: string;
        /** The group the widget is in */
        group?: { id: GroupWidgetId; name?: string };
    };
    /** What of the view uses the ID: its entry in the menu, the bindings in its CSS or a section of its grid */
    part?: 'menu' | 'css' | 'section';
    /** The title of the section, or its id */
    section?: string;
}

/**
 * How a widget of vis-2 itself writes. Every other ID is only read: a widget set does not say which of its states a
 * widget writes, so this is known only of the built-in widgets. Keep it in sync with the `setValue` calls of the widgets
 * in src-vis/src/Vis/Widgets.
 */
interface WriteRule {
    /** The attributes with the IDs the widget writes */
    write: string[];
    /** Attributes with an index that are written, like `oidZone` for `oidZone1`, `oidZone2`, … */
    indexed?: string[];
    /** An attribute of `write` is only read while one of these is set: the widget writes there instead */
    instead?: Record<string, string[]>;
    /** The widget writes nothing while `readOnly` is on */
    readOnly?: boolean;
    /** The widget writes only while one of these attributes is set */
    onlyWith?: string[];
}

const WRITE_OID: WriteRule = { write: ['oid'], readOnly: true };
/** The switches of jQui write `click_id` instead of the state they show, if it is set */
const JQUI_SWITCH: WriteRule = { write: ['oid', 'click_id'], instead: { oid: ['click_id'] }, readOnly: true };
const JQUI_SLIDER: WriteRule = {
    write: ['oid', 'click_id', 'oid-2', 'click_id-2'],
    instead: { oid: ['click_id'], 'oid-2': ['click_id-2'] },
};
/** With `oidTrue` (and `oidFalse`) or `urlTrue` the switch writes there, and only reads `oid` */
const BOOL_SWITCH: WriteRule = {
    write: ['oid', 'oidTrue', 'oidFalse'],
    instead: { oid: ['oidTrue', 'urlTrue'] },
    readOnly: true,
};
/** A button of jQui that opens a dialog sets `setId` */
const JQUI_BUTTON: WriteRule = { write: ['setId'], onlyWith: ['html_dialog', 'contains_view'] };

const WRITE_RULES: Record<string, WriteRule> = {
    tplBulbOnOffCtrl: BOOL_SWITCH,
    tplValueBoolCtrl: BOOL_SWITCH,
    tplValueBoolCheckbox: WRITE_OID,
    tplValueBoolSelect: WRITE_OID,
    tplValueBoolCtrlSvg: WRITE_OID,
    tplValueInput: WRITE_OID,
    tplBasicState: WRITE_OID,
    tplNote: WRITE_OID,
    tplSpeech2Text: WRITE_OID,
    tplTableBody: { write: ['selected_oid', 'ack_oid'] },
    tplJquiBool: JQUI_SWITCH,
    tplJquiRadio: JQUI_SWITCH,
    tplJquiToogle: JQUI_SWITCH,
    tplIconStateBool: JQUI_SWITCH,
    tplIconStatePushButton: JQUI_SWITCH,
    tplJquiButtonState: JQUI_SWITCH,
    tplJquiRadioList: JQUI_SWITCH,
    tplJquiRadioSteps: JQUI_SWITCH,
    tplJquiSelectList: JQUI_SWITCH,
    tplIconState: JQUI_SWITCH,
    tplIconInc: JQUI_SWITCH,
    tplJquiSlider: JQUI_SLIDER,
    tplJquiSliderVertical: JQUI_SLIDER,
    tplJquiInput: WRITE_OID,
    tplJquiInputSet: WRITE_OID,
    tplJquiInputDate: WRITE_OID,
    tplJquiInputDatetime: WRITE_OID,
    tplJquiButtonLink: JQUI_BUTTON,
    tplJquiButtonLinkBlank: JQUI_BUTTON,
    tplJquiButtonNav: JQUI_BUTTON,
    tplJquiNavPw: JQUI_BUTTON,
    tplJquiDialog: JQUI_BUTTON,
    tplJquiIconDialog: JQUI_BUTTON,
    tplJquiIconNav: JQUI_BUTTON,
    tplIconLink: JQUI_BUTTON,
    tplIconHttpGet: JQUI_BUTTON,
    tplContainerDialog: JQUI_BUTTON,
    tplContainerButtonDialog: JQUI_BUTTON,
    tplContainerIconDialog: JQUI_BUTTON,
    tplContainerDialogExternal: JQUI_BUTTON,
};

/** The devices of the widget sets "relative" and "absolute", `tplRel<name>` and `tplAbs<name>` */
const DEVICE_WRITE_RULES: Record<string, WriteRule> = {
    Switch: WRITE_OID,
    Button: { write: ['oid'] },
    Input: { write: ['oid'] },
    Knob: { write: ['oid'] },
    Dimmer: { write: ['oid', 'oidSwitch'] },
    Blind: { write: ['oid', 'oidUp', 'oidDown', 'oidStop'] },
    Lock: { write: ['oid', 'oidOpen'] },
    Media: { write: ['oid', 'oidPlay', 'oidPause', 'oidPrev', 'oidNext', 'oidMute', 'oidVolume'] },
    Rgb: {
        write: [
            'oid',
            'oidRed',
            'oidGreen',
            'oidBlue',
            'oidWhite',
            'oidSaturation',
            'oidBrightness',
            'oidCt',
            'oidSwitch',
        ],
    },
    Security: { write: ['oid', 'oidArmAway', 'oidArmHome', 'oidDisarm', 'oidDelay'], indexed: ['oidZone'] },
    Thermostat: { write: ['oid', 'oidPower', 'oidMode'] },
    Vacuum: { write: ['oid', 'oidHome', 'oidPause', 'oidMode'] },
};

/** The write rule of a widget, if it is one of vis-2 that writes */
function writeRuleOf(widget: Widget): WriteRule | undefined {
    const tpl = typeof widget.tpl === 'string' ? widget.tpl : '';
    const device = tpl.match(/^tpl(?:Rel|Abs)(\w+)$/);
    const rule = WRITE_RULES[tpl] || (device ? DEVICE_WRITE_RULES[device[1]] : undefined);
    const data: WidgetData = widget.data || {};
    if (!rule || (rule.readOnly && data.readOnly) || (rule.onlyWith && !rule.onlyWith.some(attr => data[attr]))) {
        return undefined;
    }
    return rule;
}

/** Whether an attribute holds a value, the way the widgets check it */
function isSet(value: unknown): boolean {
    return typeof value === 'string' && !!value.trim() && value !== 'nothing_selected';
}

/** Whether the widget writes into the ID of this attribute */
function isWritten(rule: WriteRule, attr: string, data: WidgetData): boolean {
    if (rule.instead?.[attr]?.some(other => isSet(data[other]))) {
        return false;
    }
    if (rule.write.includes(attr)) {
        return true;
    }
    const base = attr.replace(/\d+$/, '');
    return base !== attr && !!rule.indexed?.includes(base);
}

/** Characters that are in no ID, the same as `isIdValue` of visUtils.tsx checks (`*` is a pattern here) */
const NO_ID = /[\]["'`\\<>,;?]/;

/**
 * Whether a value names a state or an object - like `isStateId` of `visSections.ts`: no special value of a binding
 * like `username`, no local variable of the browser (`local_…`)
 */
function isUsedId(id: unknown): id is string {
    return (
        typeof id === 'string' &&
        id.length < 300 &&
        id.includes('.') &&
        !id.startsWith('local_') &&
        id !== 'nothing_selected' &&
        !NO_ID.test(id)
    );
}

/** The IDs of the bindings in a text, like `{javascript.0.temp}°C` or `{a:x.y;b:z.w;a+b}` */
function bindingIds(text: unknown): string[] {
    const ids: string[] = [];
    if (typeof text !== 'string' || !text.includes('{')) {
        return ids;
    }
    for (const binding of extractBinding(text) || []) {
        ids.push(binding.systemOid);
        const args = binding.operations?.[0]?.arg;
        if (Array.isArray(args)) {
            for (const arg of args) {
                const id = (arg as { systemOid?: string } | null)?.systemOid;
                if (id) {
                    ids.push(id);
                }
            }
        }
    }
    return ids;
}

/** Collects the accesses of every ID of one place */
class PlaceIds {
    readonly ids = new Map<string, Set<StateUsageAccess>>();

    add(id: unknown, access: StateUsageAccess[]): void {
        const trimmed = typeof id === 'string' ? id.trim() : id;
        if (!isUsedId(trimmed)) {
            return;
        }
        let set = this.ids.get(trimmed);
        if (!set) {
            set = new Set();
            this.ids.set(trimmed, set);
        }
        access.forEach(a => set.add(a));
    }
}

/**
 * The IDs a widget uses: those the runtime subscribes for it, and those it only writes, like `click_id`
 *
 * @param project - the project
 * @param view - the view of the widget
 * @param wid - the widget
 */
function widgetIds(project: Project, view: string, wid: AnyWidgetId): PlaceIds {
    const place = new PlaceIds();
    const seen = new Set<string>();
    let widget: Widget = project[view].widgets[wid];
    const linkContext: VisStateUsage = { IDs: [], visibility: {}, bindings: {}, lastChanges: {}, signals: {} };
    try {
        getUsedObjectIDsInWidget(project, view, wid, linkContext, (id, attr, binding, converted) => {
            widget = converted;
            seen.add(attr);
            const rule = binding ? undefined : writeRuleOf(converted);
            place.add(id, rule && isWritten(rule, attr, converted.data || {}) ? ['read', 'write'] : ['read']);
        });
    } catch {
        // a broken widget, which the runtime cannot show either
        return place;
    }

    // the runtime does not subscribe what a widget only writes
    const rule = writeRuleOf(widget);
    const data: WidgetData = widget.data || {};
    if (rule) {
        const groupData = widget.groupid ? project[view].widgets[widget.groupid]?.data : undefined;
        for (const attr of rule.write) {
            let id = data[attr];
            if (seen.has(attr) || typeof id !== 'string' || !isWritten(rule, attr, data)) {
                continue;
            }
            if (groupData) {
                const replaced = replaceGroupAttr(id, groupData);
                id = replaced.doesMatch ? replaced.newString : id;
            }
            place.add(id, ['write']);
        }
    }
    return place;
}

/**
 * The IDs a view uses itself, apart from its widgets
 *
 * @param settings - the settings of the view
 */
function viewIds(settings: unknown): { part: 'menu' | 'css' | 'section'; section?: string; place: PlaceIds }[] {
    const result: { part: 'menu' | 'css' | 'section'; section?: string; place: PlaceIds }[] = [];
    if (!settings || typeof settings !== 'object') {
        return result;
    }
    const s = settings as Record<string, unknown>;

    // the entry of the view in the menu is shown by a state, see getNavigationEntryStateIds()
    if (s.navigation && !s.navigationHideEntry && typeof s.navigationEntryOid === 'string') {
        const place = new PlaceIds();
        place.add(s.navigationEntryOid, ['read']);
        result.push({ part: 'menu', place });
    }

    // the bindings in the CSS of the view, see getViewStyleStateIds()
    if (s.style && typeof s.style === 'object') {
        const place = new PlaceIds();
        Object.values(s.style).forEach(value => bindingIds(value).forEach(id => place.add(id, ['read'])));
        result.push({ part: 'css', place });
    }

    // the sections of the grid layout, see getSectionStateIds()
    if (s.layout === 'grid' && Array.isArray(s.sections)) {
        for (const section of s.sections as Record<string, unknown>[]) {
            if (!section || typeof section !== 'object') {
                continue;
            }
            const place = new PlaceIds();
            place.add(section.visibilityOid, ['read']);
            // the further conditions, see getSectionVisibilityRule()
            for (let i = 1; i <= Math.min(Number(section.visibilityCount) || 0, 4); i++) {
                place.add(section[`visibilityOid${i}`], ['read']);
            }
            if (section.collapsible) {
                place.add(section.expandOid, ['read']);
            }
            place.add(section.value1Oid, ['read']);
            place.add(section.value2Oid, ['read']);
            for (const [attr, value] of Object.entries(section)) {
                if (attr !== 'id' && attr !== 'widgets' && attr !== 'bindings') {
                    bindingIds(value).forEach(id => place.add(id, ['read']));
                }
            }
            const title = typeof section.title === 'string' ? section.title.trim() : '';
            result.push({
                part: 'section',
                section: title || (typeof section.id === 'string' ? section.id : ''),
                place,
            });
        }
    }
    return result.filter(item => item.place.ids.size);
}

/** The name the user gave a widget */
function nameOf(widget: Widget | undefined): string | undefined {
    const name = widget?.data?.name;
    return typeof name === 'string' && name.trim() ? name.trim() : undefined;
}

/** The group a widget is in, like `getWidgetGroup` of `states.ts`, but without trusting the file */
function groupOf(widgets: Record<string, Widget>, wid: AnyWidgetId, widget: Widget): GroupWidgetId | undefined {
    if (widget.groupid && widgets[widget.groupid]) {
        return widget.groupid;
    }
    if (!widget.grouped && !widget.groupped) {
        return undefined;
    }
    return Object.keys(widgets).find(id => {
        const members: unknown = widgets[id]?.data?.members;
        return id !== wid && Array.isArray(members) && members.includes(wid);
    }) as GroupWidgetId | undefined;
}

/**
 * Lists where a project uses which IDs: one entry per ID and widget, or part of a view.
 *
 * @param project - the parsed `vis-views.json`
 */
export function analyzeProject(project: unknown): ProjectUsage[] {
    const result: ProjectUsage[] = [];
    if (!project || typeof project !== 'object') {
        return result;
    }
    const views = project as Project;
    for (const [view, value] of Object.entries(views)) {
        if (view === '___settings' || !value || typeof value !== 'object') {
            continue;
        }
        const widgets: Record<string, Widget> = value.widgets && typeof value.widgets === 'object' ? value.widgets : {};
        for (const wid of Object.keys(widgets) as AnyWidgetId[]) {
            const widget = widgets[wid];
            if (!widget || typeof widget !== 'object') {
                continue;
            }
            const place = widgetIds(views, view, wid);
            if (!place.ids.size) {
                continue;
            }
            const groupId = groupOf(widgets, wid, widget);
            const group = groupId ? { id: groupId, name: nameOf(widgets[groupId]) } : undefined;
            const info: ProjectUsage['widget'] = {
                id: wid,
                name: nameOf(widget),
                tpl: typeof widget.tpl === 'string' ? widget.tpl : undefined,
                group,
            };
            for (const [id, access] of place.ids) {
                result.push({
                    id,
                    ...(id.includes('*') ? { pattern: true } : {}),
                    access: [...access],
                    view,
                    widget: info,
                });
            }
        }
        for (const { part, section, place } of viewIds(value.settings)) {
            for (const [id, access] of place.ids) {
                result.push({
                    id,
                    ...(id.includes('*') ? { pattern: true } : {}),
                    access: [...access],
                    view,
                    part,
                    ...(section !== undefined ? { section } : {}),
                });
            }
        }
    }
    return result;
}

/**
 * Converts a pattern (`*` or `/regex/flags`) into a regular expression; null if it is broken.
 *
 * @param pattern the pattern
 */
export function patternToRegExp(pattern: string): RegExp | null {
    try {
        const m = pattern.match(/^\/(.+)\/([a-z]*)$/);
        if (m) {
            return new RegExp(m[1], m[2].replace(/[gy]/g, ''));
        }
        return new RegExp(`^${pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`);
    } catch {
        return null;
    }
}

const WORDS: Record<string, ioBroker.Translated> = {
    'Project %s': {
        en: 'Project %s',
        de: 'Projekt %s',
        ru: 'Проект %s',
        pt: 'Projeto %s',
        nl: 'Project %s',
        fr: 'Projet %s',
        it: 'Progetto %s',
        es: 'Proyecto %s',
        pl: 'Projekt %s',
        uk: 'Проєкт %s',
        'zh-cn': '项目 %s',
    },
    'View %s': {
        en: 'View %s',
        de: 'Seite %s',
        ru: 'Страница %s',
        pt: 'Vista %s',
        nl: 'Weergave %s',
        fr: 'Vue %s',
        it: 'Vista %s',
        es: 'Vista %s',
        pl: 'Widok %s',
        uk: 'Сторінка %s',
        'zh-cn': '视图 %s',
    },
    'Widget %s': {
        en: 'Widget %s',
        de: 'Widget %s',
        ru: 'Виджет %s',
        pt: 'Widget %s',
        nl: 'Widget %s',
        fr: 'Widget %s',
        it: 'Widget %s',
        es: 'Widget %s',
        pl: 'Widżet %s',
        uk: 'Віджет %s',
        'zh-cn': '小部件 %s',
    },
    'Group %s': {
        en: 'Group %s',
        de: 'Gruppe %s',
        ru: 'Группа %s',
        pt: 'Grupo %s',
        nl: 'Groep %s',
        fr: 'Groupe %s',
        it: 'Gruppo %s',
        es: 'Grupo %s',
        pl: 'Grupa %s',
        uk: 'Група %s',
        'zh-cn': '组 %s',
    },
    'Section %s': {
        en: 'Section %s',
        de: 'Abschnitt %s',
        ru: 'Секция %s',
        pt: 'Seção %s',
        nl: 'Sectie %s',
        fr: 'Section %s',
        it: 'Sezione %s',
        es: 'Sección %s',
        pl: 'Sekcja %s',
        uk: 'Секція %s',
        'zh-cn': '分区 %s',
    },
    'Menu entry': {
        en: 'Menu entry',
        de: 'Menüeintrag',
        ru: 'Пункт меню',
        pt: 'Item do menu',
        nl: 'Menu-item',
        fr: 'Entrée de menu',
        it: 'Voce di menu',
        es: 'Entrada del menú',
        pl: 'Pozycja menu',
        uk: 'Пункт меню',
        'zh-cn': '菜单项',
    },
};

function translate(word: string, lang: ioBroker.Languages | undefined, arg = ''): string {
    const text = WORDS[word][lang || 'en'] || WORDS[word].en;
    return text.replace('%s', arg);
}

/** A widget in `where`: its ID with the name the user gave it, or else its type */
function widgetLabel(id: string, name: string | undefined, tpl?: string): string {
    if (name) {
        return `${id} "${name}"`;
    }
    return tpl && !tpl.startsWith('_') ? `${id} (${tpl})` : id;
}

/*
 * A project, a widget or a view in the link. Only what would break that part of the address is encoded: admin takes
 * `%word%` for a placeholder of `common.localLinks` and replaces it, so "Living%20Room%20Light" would lose "%20Room%".
 * The browser encodes the rest itself. A name like "a/b/c" still gives such a "%2Fb%"; views are seldom named so.
 */

/** In `?<project>&widget=<id>`: `#` would end it, `&` would split it */
function searchPart(text: string): string {
    return text.replace(/[%#&]/g, c => encodeURIComponent(c));
}

/** In `#<view>`: the editor splits it at `/` (see `VisEngine.getCurrentPath`) */
function hashPart(text: string): string {
    return text.replace(/[%/]/g, c => encodeURIComponent(c));
}

/** The editor of vis-2, as in `common.localLinks` */
const EDITOR_LINK = '%web_protocol%://%ip%:%web_port%/vis-2/edit.html';

export interface CollectOptions {
    /** The projects with their usages, see `analyzeProject` */
    projects: { name: string; usages: ProjectUsage[] }[];
    /** Only the usages of these IDs, including the patterns that match one of them */
    ids?: string[];
    lang?: ioBroker.Languages;
}

/**
 * The usages of the projects in the form admin expects.
 *
 * @param options the projects and the request
 */
export function collectStateUsages(options: CollectOptions): StateUsage[] {
    const { projects, ids, lang } = options;
    const wanted = ids?.length ? new Set(ids) : null;
    const regExps = new Map<string, RegExp | null>();
    const matches = (id: string, pattern?: boolean): boolean => {
        if (!wanted) {
            return true;
        }
        if (!pattern) {
            return wanted.has(id);
        }
        let re = regExps.get(id);
        if (re === undefined) {
            re = patternToRegExp(id);
            regExps.set(id, re);
        }
        if (!re) {
            return false;
        }
        for (const one of wanted) {
            if (re.test(one)) {
                return true;
            }
        }
        return false;
    };

    const result: StateUsage[] = [];
    for (const project of projects) {
        for (const usage of project.usages) {
            if (!matches(usage.id, usage.pattern)) {
                continue;
            }
            const where = [translate('Project %s', lang, project.name), translate('View %s', lang, usage.view)];
            let selected: string | undefined;
            if (usage.widget) {
                const { id, name, tpl, group } = usage.widget;
                if (group) {
                    where.push(translate('Group %s', lang, widgetLabel(group.id, group.name)));
                }
                const isGroup = id.startsWith('g');
                where.push(translate(isGroup ? 'Group %s' : 'Widget %s', lang, widgetLabel(id, name, tpl)));
                // the editor selects a widget of a group only inside the group: the group is selected
                selected = group?.id || id;
            } else if (usage.part === 'menu') {
                where.push(translate('Menu entry', lang));
            } else if (usage.part === 'css') {
                where.push('CSS');
            } else if (usage.part === 'section') {
                where.push(translate('Section %s', lang, usage.section || ''));
            }
            result.push({
                id: usage.id,
                ...(usage.pattern ? { pattern: true } : {}),
                access: usage.access,
                where,
                link: `${EDITOR_LINK}?${searchPart(project.name)}${selected ? `&widget=${searchPart(selected)}` : ''}#${hashPart(usage.view)}`,
            });
        }
    }
    return result;
}
