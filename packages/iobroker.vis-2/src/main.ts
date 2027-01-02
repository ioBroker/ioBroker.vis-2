/**
 *
 *      iobroker vis-2 Adapter
 *
 *      Copyright (c) 2021-2026, bluefox
 *
 *      CC-NC-BY 4.0 License
 *
 */
import { Adapter, type AdapterOptions, getAbsoluteInstanceDataDir } from '@iobroker/adapter-core';
import { AiBackend, readAdapterAiSettings } from '@iobroker/ai-core';
import { readFileSync, existsSync, readdirSync, statSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, normalize } from 'node:path';
import https from 'node:https';
import { verify } from 'jsonwebtoken';
import { contentFingerprint, filesFingerprint, syncWidgetSets, widgetFilesToCheck } from './lib/install';
import { RemoteWidgetCache, bringsWidgets, findRemoteWidgetAdapters, type FetchAdapterDir } from './lib/remoteWidgets';
import { VIS_AI_FIELDS, type AiConfigSlice } from './lib/ai';
import {
    type BrowserSeen,
    type ProjectInfo,
    HELP_COMMANDS,
    MAX_PROJECTS,
    helpText,
    projectInfo,
    rememberBrowser,
} from './lib/help';
import { type ProjectUsage, type StateUsagesAnswer, analyzeProject, collectStateUsages } from './lib/stateUsages';
import { type HealthFinding, type LicenseProblem, healthFindings, licenseEnd } from './lib/health';
import {
    collectWidgetReport,
    isForVis1Only,
    renderWidgetReport,
    reportLanguage,
    widgetHealthFindings,
    widgetReportJson,
    type WidgetHealthFinding,
    type WidgetReport,
} from './lib/widgetReport';
import { buildVisuAppCode, projectForCode, type VisuAppDeps } from './lib/visuApp';

/** What `getStateUsages` keeps of a project: its usages, or why it has none; null if the folder holds no project */
type ProjectUsages = { usages: ProjectUsage[]; error?: string } | null;

/** The result of a license check: what is wrong, or when the valid license ends (null if it does not end) */
interface LicenseResult {
    problem: LicenseProblem | null;
    end: number | null;
}

/**
 * What identifies the license of a widget adapter as its instance has it: a changed license is checked anew
 *
 * @param name - the name of the adapter
 * @param useLicenseManager - take the license from the license manager
 * @param license - the license from the configuration
 */
function widgetLicenseKey(name: string, useLicenseManager: unknown, license: unknown): string {
    return JSON.stringify([name, useLicenseManager, license]);
}

function loadIoPack(): ioBroker.AdapterObject {
    const path = `${__dirname}/../io-package.json`;
    try {
        return JSON.parse(readFileSync(path).toString());
    } catch (e) {
        console.error(`Cannot read or parse "${path}": ${(e as Error).message}`);
        process.exit(1);
    }
}

const ioPack: ioBroker.AdapterObject = loadIoPack();

const cert = readFileSync(`${__dirname}/lib/cloudCert.crt`);

/** admin waits 10 s for the answer to `getHealth`; what is not collected by then is answered from the last check */
const HEALTH_ANSWER_TIME = 8_000;

/** How long the answer about a license is given again without asking iobroker.net: every page asks once it opens */
const LICENSE_CHECK_TIME = 5 * 60_000;

const POSSIBLE_WIDGET_SETS_LOCATIONS = [
    normalize(`${__dirname}/../../`),
    normalize(`${__dirname}/../node_modules/`),
    normalize(`${__dirname}/../../../`),
    normalize(`${__dirname}/../../../../`),
    normalize(`${__dirname}/../../../../node_modules/`),
];

export interface VisAdapterConfig extends ioBroker.AdapterConfig, AiConfigSlice {
    defaultFileMode: number;
    license: string;
    useLicenseManager: boolean;
    doNotShowProjectDialog: boolean;
    loadingBackgroundColor: string;
    loadingHideLogo: boolean;
    loadingBackgroundImage: boolean;
    forceBuild: boolean;
}

const wwwDir = existsSync(`${__dirname}/../www`) ? `${__dirname}/../www` : `${__dirname}/www`;

/**
 * What the browser needs of an instance that brings React widgets or icon sets.
 *
 * The browser used to read every instance object to find these - the whole `native` of every adapter, 1 MB on an
 * ordinary system, and that before the first widget set could be asked for. `config.js` carries the list now.
 */
interface VisWidgetInstance {
    _id: string;
    common: {
        name: ioBroker.StringOrTranslated;
        version: string;
        icon?: string;
        /** The title of the adapter - only with web components: their set in the palette is named after it */
        titleLang?: ioBroker.StringOrTranslated;
        visWidgets?: ioBroker.InstanceCommon['visWidgets'];
        visIconSets?: Record<string, any>;
        /** The manifests of web components, relative to the admin folder of the adapter */
        webComponents?: string[];
    };
}

/**
 * The part of an instance object `config.js` lists, or null if the instance brings no widgets and no icons
 *
 * @param obj - the instance object
 */
function toVisWidgetInstance(obj: ioBroker.Object | null | undefined): VisWidgetInstance | null {
    const common =
        obj?.type === 'instance'
            ? (obj.common as ioBroker.InstanceCommon & { visIconSets?: any; webComponents?: string[] })
            : null;
    if (!obj || !common || (!common.visWidgets && !common.visIconSets && !common.webComponents)) {
        return null;
    }
    return {
        _id: obj._id,
        common: {
            name: common.name,
            version: common.version,
            icon: common.icon,
            titleLang: common.webComponents ? common.titleLang : undefined,
            visWidgets: common.visWidgets,
            visIconSets: common.visIconSets,
            webComponents: common.webComponents,
        },
    };
}

class VisAdapter extends Adapter {
    declare public visConfig: VisAdapterConfig;
    private widgetInstances: Record<string, string> = {};
    /** The instances that bring widgets or icon sets, as `config.js` lists them; sorted by id */
    private visWidgetInstances: VisWidgetInstance[] = [];
    /** The adapters with widgets of the last build - what `generateConfigPage` needs to run on its own */
    private enabledList: { path: string; name: string; pack: ioBroker.AdapterObject }[] = [];
    /** The vis-1 widget sets in `widgets.html` of the last build, in their order - `config.js` names them */
    private widgetsHtmlSets: string[] = [];
    /** The fingerprint of www/ at which a widget file was still missing in the file storage after the upload */
    private repairFailedFor: string | null = null;
    private stoppingPromise: null | (() => void) = null;
    /** The controller asked the adapter to stop: it closes the databases under a running build */
    private stopping = false;
    private isLicenseError = false;
    /** What is wrong with the license of vis-2 since the start; null if it is valid or was not checked yet */
    private licenseProblem: LicenseProblem | null = null;
    /** When the license of vis-2 ends, in ms; null if it does not end or is not known */
    private licenseEnd: number | null = null;
    /** The answers about licenses of widget adapters, see `checkWidgetLicense` */
    private readonly licenseChecks = new Map<string, { until: number; result: Promise<boolean> }>();
    /** The widget adapters whose license was not valid when a browser asked, with the license that was checked */
    private readonly widgetLicenseProblems = new Map<string, { key: string; problem: LicenseProblem }>();
    /** The error of the last upload into the file storage; null if it ran through */
    private uploadError: string | null = null;
    /** A widget file that the file storage still lacked after the last upload */
    private missingAfterUpload: string | null = null;
    private lastProgressUpdate: number = 0;
    private synchronizing = false;
    private synchronizingQueued: { forceBuild: boolean } | null = null;
    private vendorPrefix = '';
    /** The copies of the widgets of adapters that are installed on other hosts only */
    private remoteWidgets: RemoteWidgetCache | null = null;
    /** The browsers that reported the view they show (`changedView`), for `help`; the newest last */
    private browsers = new Map<string, BrowserSeen>();
    /** The last `control.instance` and `control.data` a browser wrote before its `changedView` */
    private controlSeen = { instance: '', data: '' };
    /** What `getStateUsages` found in each project, by its folder; forgotten when its `vis-views.json` changes */
    private projectUsages = new Map<string, Promise<ProjectUsages>>();
    /** The findings of the last `getHealth` that ran through with all widget sets read */
    private lastHealth: WidgetHealthFinding[] | null = null;
    /** The changes of the project files are followed, so `projectUsages` may be kept */
    private projectFilesWatched = false;
    /** The AI assistant of the editor: providers, keys and the pushed answers, see `@iobroker/ai-core` */
    private ai = new AiBackend(this, {
        // the own keys, or the AI settings of the system (`system.ai`) that are set up once in admin
        getSettings: () => readAdapterAiSettings(this, this.config, VIS_AI_FIELDS),
        // the command names the editor used before ai-core
        aliases: { getAvailableAiProviders: 'ai:providers', aiModels: 'ai:models', aiChat: 'ai:chat' },
    });

    constructor(options: Partial<AdapterOptions> = {}) {
        options = {
            ...options,
            name: 'vis-2',
            message: obj => this.processMessage(obj),
            unload: callback => {
                this.stopping = true;
                void this.ai.stop();
                if (this.synchronizing) {
                    void new Promise<void>((resolve): void => {
                        this.stoppingPromise = resolve;
                    }).then(() => callback?.());
                } else {
                    callback?.();
                }
            },
            ready: () => void this.main(),
            // the controller calls only this option (or the event), never a method of the same name
            objectChange: (id, obj) =>
                void this.objectChange(id, obj).catch(e =>
                    this.log.error(`Cannot process the change of "${id}": ${(e as Error).message}`),
                ),
            uiClientSubscribe: info =>
                this.ai.onUiClientSubscribe(info) ?? {
                    accepted: false,
                    error: `Unknown subscription type "${(info.message?.message as { type?: string } | undefined)?.type || ''}"`,
                },
            uiClientUnsubscribe: info => this.ai.onUiClientUnsubscribe(info),
            stateChange: (id, state) => this.onControlChange(id, state),
            fileChange: (id, fileName) => this.onProjectFileChange(id, fileName),
        };

        super({
            ...options,
            name: 'vis-2',
        });

        this.visConfig = this.config as VisAdapterConfig;
    }

    async objectChange(id: string, obj: ioBroker.Object | null | undefined): Promise<void> {
        // if it is an instance object
        if (
            id.startsWith('system.adapter.') &&
            id.match(/\d+$/) &&
            id !== 'system.adapter.vis.0' &&
            id !== 'system.adapter.vis-2.0'
        ) {
            if (obj && obj.type !== 'instance') {
                return;
            }
            const instanceId = id;
            id = id.substring('system.adapter.'.length).replace(/\.\d+$/, '');
            this.forgetWidgetLicense(id, instanceId, obj);
            let rebuild = false;
            // a set for vis-1 only is no set of vis-2, as in readAdapterList: else every change of its instance
            // object would start a rebuild that leaves the set out again
            if (!obj?.common?.version || isForVis1Only(obj)) {
                if (this.widgetInstances[id]) {
                    delete this.widgetInstances[id];
                    rebuild = true;
                }
            } else if (
                POSSIBLE_WIDGET_SETS_LOCATIONS.find(dir => existsSync(`${dir}/iobroker.${id}/widgets/`)) ||
                this.isRemoteWidgetInstance(id, obj)
            ) {
                // Check if the widgets folder exists
                // still exists
                if (!this.widgetInstances[id] || this.widgetInstances[id] !== obj.common.version) {
                    this.widgetInstances[id] = obj.common.version;
                    rebuild = true;
                }
            } else if (this.widgetInstances[id]) {
                delete this.widgetInstances[id];
                rebuild = true;
            }

            if (rebuild) {
                await this.buildHtmlPages(false);
            } else if (this.updateVisWidgetInstance(instanceId, obj)) {
                // Only what the instance announces changed, not the adapter - the developer mode of a widget set
                // does that, it points the url of the set to localhost. `config.js` is all that has to follow; a
                // running build reads the instances anew anyway, so it is only asked to run once more.
                if (this.synchronizing) {
                    await this.buildHtmlPages(false);
                } else {
                    await this.generateConfigPage(false, this.enabledList);
                }
            }
        }
    }

    /**
     * Take over a changed instance object into the list of `config.js`
     *
     * @param instanceId - id of the instance object
     * @param obj - the object, null if it was deleted
     * @returns true if the list changed
     */
    updateVisWidgetInstance(instanceId: string, obj: ioBroker.Object | null | undefined): boolean {
        const entry = toVisWidgetInstance(obj);
        const index = this.visWidgetInstances.findIndex(item => item._id === instanceId);
        const old = index === -1 ? null : this.visWidgetInstances[index];
        if (JSON.stringify(old) === JSON.stringify(entry)) {
            return false;
        }
        if (index !== -1) {
            this.visWidgetInstances.splice(index, 1);
        }
        if (entry) {
            this.visWidgetInstances.push(entry);
            this.visWidgetInstances.sort((a, b) => (a._id > b._id ? 1 : a._id < b._id ? -1 : 0));
        }
        return true;
    }

    async processMessage(msg: ioBroker.Message): Promise<void> {
        if (this.ai.handleMessage(msg)) {
            return;
        }
        if (msg?.command === 'help' && msg.callback) {
            const help = await this.helpAnswer().catch(e => `Cannot collect the help: ${(e as Error).message}`);
            this.sendTo(msg.from, msg.command, { help, commands: HELP_COMMANDS }, msg.callback);
            return;
        }
        if (msg?.command === 'getStateUsages') {
            // admin asks where the views use states (common.supportedMessages.stateUsages): without ids for all of
            // them whenever its object browser opens, so the projects are analyzed only after they changed
            if (msg.callback) {
                const answer = await this.getStateUsages(msg.message).catch(
                    (e): StateUsagesAnswer => ({ version: 1, usages: [], error: (e as Error).message }),
                );
                this.sendTo(msg.from, msg.command, answer, msg.callback);
            }
            return;
        }
        if (msg?.command === 'getHealth') {
            // the system health of admin (common.supportedMessages.health): from what is known, without asking
            // iobroker.net
            if (msg.callback) {
                const answer = await this.healthAnswer().catch(e => ({ error: (e as Error).message }));
                this.sendTo(msg.from, msg.command, answer, msg.callback);
            }
            return;
        }
        if (msg?.command === 'widgetSets') {
            // the tab "Widgets" of the instance settings (textSendTo) and AI agents: which widget sets were found,
            // of which type, and what is wrong with them
            if (msg.callback) {
                await this.answerWidgetSets(msg);
            }
            return;
        }
        if (msg?.command === 'visuAppProjects' || msg?.command === 'qrCode') {
            // the tab "App" of the instance settings: the projects to choose from and the QR code for the app
            if (msg.callback) {
                await this.answerVisuApp(msg);
            }
            return;
        }
        if (msg?.command === 'checkLicense' && msg.message && msg.callback) {
            // the socket lets this message through for users who may send nothing else, so it is not trusted
            if (typeof msg.message !== 'string' || !/^[a-z0-9_-]+$/i.test(msg.message)) {
                this.sendTo(msg.from, msg.command, { error: 'Invalid adapter name' }, msg.callback);
                return;
            }
            const obj = await this.getForeignObjectAsync(`system.adapter.${msg.message}.0`);
            if (!obj?.native || (!obj.native.license && !obj.native.useLicenseManager)) {
                console.log(`[${msg.message}] License not found`);
                this.rememberWidgetLicense(
                    msg.message,
                    widgetLicenseKey(msg.message, obj?.native?.useLicenseManager, obj?.native?.license),
                    { reason: 'missing' },
                );
                this.sendTo(msg.from, msg.command, { error: 'License not found' }, msg.callback);
            } else {
                const result = await this.checkWidgetLicense(
                    obj.native.license,
                    obj.native.useLicenseManager,
                    msg.message,
                );
                this.sendTo(msg.from, msg.command, { result }, msg.callback);
            }
        } else if (msg?.command === 'rebuild' && msg.callback) {
            if (!this.synchronizing) {
                this.sendTo(msg.from, msg.command, { result: 'done' }, msg.callback);
                await this.buildHtmlPages(true);
                this.log.warn('Force build done!');
            } else {
                this.sendTo(msg.from, msg.command, { error: 'already running' }, msg.callback);
            }
        }
    }

    /**
     * The answers for the tab "App" of the instance settings. The QR code may contain the password of iobroker.pro, so
     * only admin gets it, and neither the code nor an error with it may be logged.
     *
     * @param msg - `visuAppProjects` or `qrCode`, its `message` may carry the chosen `project`
     */
    private async answerVisuApp(msg: ioBroker.Message): Promise<void> {
        const projects = await this.projectNames();
        if (msg.command === 'visuAppProjects') {
            const options = projects.map(name => ({ label: name, value: name }));
            this.sendTo(msg.from, msg.command, options, msg.callback);
            return;
        }
        let code = '';
        if (msg.from?.startsWith('system.adapter.admin.')) {
            const deps: VisuAppDeps = {
                getObject: id => this.getForeignObjectAsync(id),
                getInstances: async adapter =>
                    Object.values(await this.getForeignObjectsAsync(`system.adapter.${adapter}.*`, 'instance')),
                isAlive: async id => !!(await this.getForeignStateAsync(`system.adapter.${id}.alive`))?.val,
                sendTo: (id, command, message) => this.sendToAsync(id, command, message, { timeout: 5_000 }),
                debug: text => this.log.debug(text),
            };
            const chosen = (msg.message as { project?: unknown } | undefined)?.project;
            try {
                code = await buildVisuAppCode(
                    deps,
                    projectForCode(projects, typeof chosen === 'string' ? chosen : undefined),
                );
            } catch (e) {
                this.log.warn(`Cannot create the QR code for the app: ${(e as Error).message}`);
            }
        }
        this.sendTo(msg.from, msg.command, code, msg.callback);
    }

    /** The folders with a project */
    private async projectNames(): Promise<string[]> {
        try {
            const names = (await this.readDirAsync(this.namespace, '')).filter(dir => dir.isDir).map(dir => dir.file);
            const exist = await Promise.all(
                names.map(name => this.fileExistsAsync(this.namespace, `${name}/vis-views.json`)),
            );
            return names.filter((_name, i) => exist[i]);
        } catch {
            // no project yet
            return [];
        }
    }

    /**
     * The answer to `getHealth`: what is wrong now, from what vis-2 found at the start, at the last build and when
     * the browsers asked for the licenses of widget sets, and what is wrong with the widget sets themselves
     */
    async healthAnswer(): Promise<(HealthFinding | WidgetHealthFinding)[]> {
        if (this.missingAfterUpload) {
            // "iobroker upload vis-2" may have brought it since; one look into the file storage
            if (await this.fileExistsAsync('vis-2', this.missingAfterUpload).catch(() => false)) {
                this.missingAfterUpload = null;
            }
        }
        const widgetSets = this.widgetSetFindings();
        const found = healthFindings({
            license: this.licenseProblem,
            licenseEnd: this.licenseEnd,
            uploadError: this.uploadError,
            missingWidgetFile: this.missingAfterUpload,
            remoteWidgets: this.remoteWidgets?.failed,
            // only of adapters that still bring widgets
            widgetLicenses: [...this.widgetLicenseProblems]
                .filter(([adapter]) => this.widgetInstances[adapter])
                .map(([adapter, { problem }]) => ({ adapter, problem })),
        });
        return [...found, ...(await widgetSets)];
    }

    /**
     * Answer `widgetSets`: the widget sets as an HTML table for the instance settings, or with `format: "json"` as data
     *
     * @param msg - the message; `message` may carry `lang` and `format`
     */
    async answerWidgetSets(msg: ioBroker.Message): Promise<void> {
        const options = (msg.message && typeof msg.message === 'object' ? msg.message : {}) as {
            lang?: string;
            format?: string;
        };
        let lang = options.lang;
        if (!lang) {
            try {
                lang = (await this.getForeignObjectAsync('system.config'))?.common?.language;
            } catch {
                // English then
            }
        }
        const language = reportLanguage(lang);
        try {
            // the icons are addresses in admin: of use in the table only
            const report = await this.widgetReport(options.format !== 'json');
            this.sendTo(
                msg.from,
                msg.command,
                options.format === 'json' ? widgetReportJson(report, language) : renderWidgetReport(report, language),
                msg.callback,
            );
        } catch (e) {
            const error = (e as Error).message || String(e);
            this.log.warn(`Cannot collect the widget sets: ${error}`);
            this.sendTo(
                msg.from,
                msg.command,
                options.format === 'json'
                    ? { error }
                    : `<span style="color:#e53935">${error.replace(/[&<>"']/g, char => `&#${char.charCodeAt(0)};`)}</span>`,
                msg.callback,
            );
        }
    }

    /**
     * The problems of the widget sets for the system health of admin, as the tab "Widgets" shows them. While the
     * widget sets are read, and if the check takes too long or fails, the findings of the last complete check are
     * given: a set half copied is no finding.
     */
    async widgetSetFindings(): Promise<WidgetHealthFinding[]> {
        if (this.synchronizing) {
            return this.lastHealth || [];
        }
        const check = this.widgetReport().then(report => {
            const findings = widgetHealthFindings(report, this.namespace);
            if (!report.building) {
                this.lastHealth = findings;
            }
            return findings;
        });
        let timer: ReturnType<typeof setTimeout> | undefined;
        const late = new Promise<null>(resolve => (timer = setTimeout(() => resolve(null), HEALTH_ANSWER_TIME)));
        try {
            return (await Promise.race([check, late])) || this.lastHealth || [];
        } catch (e) {
            const error = (e as Error).message || String(e);
            this.log.warn(`Cannot check the widget sets for the system health: ${error}`);
            return this.lastHealth || [];
        } finally {
            clearTimeout(timer);
            // a check that came too late still fills lastHealth; its error was told already, or nobody waits
            check.catch(() => {});
        }
    }

    /**
     * Which widget sets the last build found, of which type, and what is wrong with them
     *
     * @param icons - look for the icons of the adapters and the previews of the widgets too
     */
    async widgetReport(icons = false): Promise<WidgetReport> {
        const res = await this.getObjectViewAsync('system', 'instance', {});
        return collectWidgetReport({
            instances: res.rows.map(item => item.value),
            ownHost: this.host || '',
            canFetchRemote: !!this.getFetchAdapterDir(),
            enabledList: this.enabledList,
            htmlSets: this.widgetsHtmlSets,
            wwwDir,
            remoteDir: this.remoteWidgetsDir(),
            building: this.synchronizing,
            version: ioPack.common.version,
            // an error of the file storage is not reported as a missing file
            storageExists: file => this.fileExistsAsync('vis-2', file).catch(() => true),
            readAdminFile: async (adapter, file) => {
                try {
                    const { file: data } = await this.readFileAsync(`${adapter}.admin`, file);
                    return data?.toString() ?? null;
                } catch {
                    return null;
                }
            },
            adminFileExists: (adapter, file) => this.fileExistsAsync(`${adapter}.admin`, file).catch(() => true),
            icons,
        });
    }

    /**
     * Keep what the license check of a widget adapter found, for `getHealth`
     *
     * @param name - the name of the adapter, as the browser asked for it
     * @param key - the license that was checked, see {@link widgetLicenseKey}
     * @param problem - what is wrong, null if the license is valid
     */
    rememberWidgetLicense(name: string, key: string, problem: LicenseProblem | null): void {
        if (!problem) {
            this.widgetLicenseProblems.delete(name);
        } else if (name !== 'vis' && name !== 'vis-2' && this.widgetInstances[name]) {
            // anyone who may send messages can ask for any adapter: only widget sets are kept
            this.widgetLicenseProblems.set(name, { key, problem });
        }
    }

    /**
     * Forget what was found about the license of a widget adapter once its first instance has another license or
     * is gone: it is not known until a browser asks again
     *
     * @param name - the name of the adapter
     * @param instanceId - the id of the changed instance object
     * @param obj - the object, null if it was deleted
     */
    forgetWidgetLicense(name: string, instanceId: string, obj: ioBroker.Object | null | undefined): void {
        const known = this.widgetLicenseProblems.get(name);
        if (
            known &&
            instanceId === `system.adapter.${name}.0` &&
            (!obj || known.key !== widgetLicenseKey(name, obj.native?.useLicenseManager, obj.native?.license))
        ) {
            this.widgetLicenseProblems.delete(name);
        }
    }

    /**
     * Follow the views the browsers report (`changedView`), so `help` can name them; the last report from before the
     * start counts too
     */
    async watchBrowsers(): Promise<void> {
        try {
            await this.subscribeStatesAsync('control.*');
            const [instance, data, command] = await Promise.all(
                ['instance', 'data', 'command'].map(name => this.getStateAsync(`control.${name}`)),
            );
            if (command?.ack && command.val === 'changedView') {
                rememberBrowser(this.browsers, {
                    instance: String(instance?.val ?? ''),
                    view: String(data?.val ?? ''),
                    ts: command.ts,
                });
            }
        } catch (e) {
            this.log.warn(`Cannot follow the views of the browsers: ${(e as Error).message}`);
        }
    }

    /**
     * A browser writes `control.instance`, `control.data` and then `control.command` = "changedView", all with ack
     *
     * @param id - the state
     * @param state - its new value
     */
    onControlChange(id: string, state: ioBroker.State | null | undefined): void {
        if (!state?.ack) {
            return;
        }
        const name = id.substring(this.namespace.length + 1);
        if (name === 'control.instance') {
            this.controlSeen.instance = String(state.val ?? '');
        } else if (name === 'control.data') {
            this.controlSeen.data = String(state.val ?? '');
        } else if (name === 'control.command' && state.val === 'changedView') {
            rememberBrowser(this.browsers, {
                instance: this.controlSeen.instance,
                view: this.controlSeen.data,
                ts: state.ts,
            });
        }
    }

    /** The text of `help`, with the projects and views as they are now */
    async helpAnswer(): Promise<string> {
        const projects: ProjectInfo[] = [];
        let moreProjects = 0;
        let dirs: ioBroker.ReadDirResult[] = [];
        try {
            dirs = (await this.readDirAsync(this.namespace, '')).filter(dir => dir.isDir);
        } catch {
            // no files yet
        }
        dirs.sort((a, b) => a.file.localeCompare(b.file));
        for (const dir of dirs) {
            if (projects.length >= MAX_PROJECTS) {
                moreProjects++;
                continue;
            }
            try {
                const { file } = await this.readFileAsync(this.namespace, `${dir.file}/vis-views.json`);
                if (file !== null) {
                    projects.push(projectInfo(dir.file, JSON.parse(file.toString())));
                }
            } catch {
                // a folder without a project, e.g. of images
            }
        }
        return helpText({
            namespace: this.namespace,
            projects,
            moreProjects,
            browsers: [...this.browsers.values()],
            now: Date.now(),
        });
    }

    /** Follow the changes of the projects, so `getStateUsages` analyzes a project only after it changed */
    async watchProjects(): Promise<void> {
        try {
            await this.subscribeForeignFiles(this.namespace, '*/vis-views.json');
            this.projectFilesWatched = true;
        } catch (e) {
            this.log.warn(`Cannot follow the changes of the projects: ${(e as Error).message}`);
        }
    }

    /**
     * A project file was written or deleted: its usages are analyzed again when they are asked for
     *
     * @param id - the owner of the file, e.g. "vis-2.0"
     * @param fileName - e.g. "main/vis-views.json"
     */
    onProjectFileChange(id: string, fileName: string): void {
        const project =
            id === this.namespace && typeof fileName === 'string' && fileName.match(/^\/*([^/]+)\/vis-views\.json$/);
        if (project) {
            this.projectUsages.delete(project[1]);
        }
    }

    /**
     * Where the views of all projects use states and objects, the answer to `getStateUsages`
     *
     * @param request - `{ids?, lang?}`: only the usages of these IDs; the language of the places
     */
    async getStateUsages(request: unknown): Promise<StateUsagesAnswer> {
        const started = Date.now();
        const { ids, lang } = (request && typeof request === 'object' ? request : {}) as Record<string, unknown>;
        let dirs: ioBroker.ReadDirResult[] = [];
        try {
            dirs = (await this.readDirAsync(this.namespace, '')).filter(dir => dir.isDir);
        } catch (e) {
            // no files yet
            if (!/not exist/i.test((e as Error).message)) {
                return { version: 1, usages: [], error: `Cannot read the projects: ${(e as Error).message}` };
            }
        }
        dirs.sort((a, b) => a.file.localeCompare(b.file));

        // the folders that are gone
        const names = new Set(dirs.map(dir => dir.file));
        for (const name of this.projectUsages.keys()) {
            if (!names.has(name)) {
                this.projectUsages.delete(name);
            }
        }

        const projects: { name: string; usages: ProjectUsage[] }[] = [];
        const errors: string[] = [];
        for (const { file: name } of dirs) {
            let analysis = this.projectFilesWatched ? this.projectUsages.get(name) : undefined;
            if (!analysis) {
                analysis = this.readProjectUsages(name);
                if (this.projectFilesWatched) {
                    this.projectUsages.set(name, analysis);
                }
            }
            const result = await analysis;
            if (result) {
                projects.push({ name, usages: result.usages });
                if (result.error) {
                    errors.push(result.error);
                }
            }
        }

        const usages = collectStateUsages({
            projects,
            ids: Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string' && !!id) : undefined,
            lang: typeof lang === 'string' ? (lang as ioBroker.Languages) : undefined,
        });
        this.log.debug(
            `getStateUsages: ${usages.length} usages in ${projects.length} projects in ${Date.now() - started} ms`,
        );
        return { version: 1, usages, ...(errors.length ? { error: errors.join('; ') } : {}) };
    }

    /**
     * Analyze one project
     *
     * @param name - the folder of the project
     * @returns its usages, null if the folder holds no project
     */
    async readProjectUsages(name: string): Promise<ProjectUsages> {
        let text: string;
        try {
            const { file } = await this.readFileAsync(this.namespace, `${name}/vis-views.json`);
            if (file === null) {
                return null;
            }
            text = file.toString();
        } catch {
            // a folder without a project, e.g. of images
            return null;
        }
        try {
            return { usages: analyzeProject(JSON.parse(text)) };
        } catch (e) {
            return { usages: [], error: `Cannot analyze the project "${name}": ${(e as Error).message}` };
        }
    }

    static collectWidgetSets(
        dir: string,
        sets?: { path: string; name: string; pack: ioBroker.AdapterObject }[],
    ): { path: string; name: string; pack: ioBroker.AdapterObject }[] {
        sets ||= [];
        if (!existsSync(dir)) {
            return sets;
        }
        const dirs: string[] = readdirSync(dir);
        dir = dir.replace(/\\/g, '/');
        if (!dir.endsWith('/')) {
            dir += '/';
        }
        for (let d = 0; d < dirs.length; d++) {
            const name = dirs[d].toLowerCase();
            const widgetPath = `${dir}${dirs[d]}/widgets/`;
            if (name.startsWith('iobroker.') && !sets.find(s => s.name === name) && existsSync(widgetPath)) {
                let pack;
                try {
                    pack = JSON.parse(readFileSync(`${dir}${dirs[d]}/io-package.json`).toString());
                } catch (e) {
                    pack = null;
                    console.warn(`Cannot parse "${dir}${dirs[d]}/io-package.json": ${e}`);
                }
                sets.push({ path: dir + dirs[d], name, pack });
            }
        }

        return sets;
    }

    async readAdapterList(): Promise<{ path: string; name: string; pack: ioBroker.AdapterObject }[]> {
        const res = await this.getObjectViewAsync('system', 'instance', {});

        this.visWidgetInstances = res.rows
            .map(item => toVisWidgetInstance(item.value))
            .filter((item): item is VisWidgetInstance => !!item)
            .sort((a, b) => (a._id > b._id ? 1 : a._id < b._id ? -1 : 0));

        const instances: string[] = [];
        res.rows.forEach(item => {
            const obj = item.value;
            if (isForVis1Only(obj)) {
                return;
            }
            const name = obj?._id?.replace('system.adapter.', '').replace(/\.\d+$/, '');
            if (name && !instances.includes(name)) {
                instances.push(name);
            }
        });

        instances.sort();

        let sets: { path: string; name: string; pack: ioBroker.AdapterObject }[] = [];
        POSSIBLE_WIDGET_SETS_LOCATIONS.forEach(dir => VisAdapter.collectWidgetSets(dir, sets));
        sets = sets.filter(s => instances.includes(s.name.substring('iobroker.'.length)));

        // the widgets of adapters that are installed on other hosts only are fetched from there
        try {
            const remote = findRemoteWidgetAdapters(
                res.rows.map(item => item.value).filter(obj => !isForVis1Only(obj)),
                this.host || '',
                adapter => sets.some(set => set.name === `iobroker.${adapter}`),
            );
            sets.push(...(await this.getRemoteWidgets().collect(remote)));
        } catch (e) {
            this.log.warn(`Cannot collect the widgets of adapters on other hosts: ${(e as Error).message}`);
        }

        return sets;
    }

    /**
     * `fetchAdapterDir` of the js-controller, which fetches a directory of an adapter from another host
     *
     * @returns the method, or undefined if the js-controller is older than 8.0
     */
    getFetchAdapterDir(): FetchAdapterDir | undefined {
        const fetchAdapterDir = (this as unknown as { fetchAdapterDir?: FetchAdapterDir }).fetchAdapterDir;
        return typeof fetchAdapterDir === 'function' ? fetchAdapterDir.bind(this) : undefined;
    }

    /** Where the copies of the widgets of other hosts are kept */
    remoteWidgetsDir(): string {
        return join(getAbsoluteInstanceDataDir(this), 'remote-widgets');
    }

    /** The copies of the widgets of adapters on other hosts, in the data directory of this instance */
    getRemoteWidgets(): RemoteWidgetCache {
        this.remoteWidgets ||= new RemoteWidgetCache(
            this.remoteWidgetsDir(),
            this.host || '',
            this.getFetchAdapterDir(),
            async host => !!(await this.getForeignStateAsync(`system.host.${host}.alive`))?.val,
            this.log,
        );
        return this.remoteWidgets;
    }

    /**
     * Whether an instance on another host brings widgets that can be fetched from there
     *
     * @param adapter - name of the adapter
     * @param obj - the instance object
     */
    isRemoteWidgetInstance(adapter: string, obj: ioBroker.Object | null | undefined): boolean {
        return (
            obj?.type === 'instance' &&
            !!obj.common.host &&
            obj.common.host !== this.host &&
            bringsWidgets(adapter, obj.common) &&
            !!this.getFetchAdapterDir()
        );
    }

    /**
     * Copy the widget sets, write config.js and widgets.html and upload what changed. One build at a time: a call
     * during a build runs once after it. A build that fails ends like one that runs through, else every later build
     * would wait for it and the stop of the adapter too; its error goes to the caller, except during a stop, which
     * closes the databases under it.
     */
    async buildHtmlPages(forceBuild: boolean): Promise<void> {
        if (this.synchronizing) {
            this.synchronizingQueued = { forceBuild };
            return;
        }

        this.synchronizing = true;
        try {
            await this.buildPages(forceBuild);
        } catch (e) {
            if (!this.stopping) {
                throw e;
            }
        } finally {
            this.synchronizing = false;
            if (typeof this.stoppingPromise === 'function') {
                this.stoppingPromise();
                this.stoppingPromise = null;
            } else if (this.synchronizingQueued && !this.visConfig.forceBuild && !this.stopping) {
                const queued = this.synchronizingQueued.forceBuild;
                this.synchronizingQueued = null;
                setImmediate(() =>
                    this.buildHtmlPages(queued).catch(e =>
                        this.log.error(`Cannot build the pages: ${(e as Error).message || String(e)}`),
                    ),
                );
            }
        }
    }

    private async buildPages(forceBuild: boolean): Promise<void> {
        const enabledList = await this.readAdapterList();
        this.enabledList = enabledList;

        // before config.js, which names the sets of widgets.html
        const { widgetSets, filesChanged } = syncWidgetSets(enabledList, forceBuild);
        this.widgetsHtmlSets = widgetSets.filter(set => !set.v2).map(set => set.name);

        const configChanged = await this.generateConfigPage(forceBuild, enabledList);

        this.widgetInstances = {};
        enabledList.forEach(
            instance =>
                (this.widgetInstances[instance.name.substring('iobroker.'.length)] = instance.pack?.common?.version),
        );

        const widgetsChanged = await this.generateWidgetsHtml(widgetSets, forceBuild);

        let uploadedIndexHtml: string | null;
        let indexHtml = '';
        if (existsSync(`${wwwDir}/index.html`)) {
            indexHtml = readFileSync(`${wwwDir}/index.html`).toString('utf8');
            try {
                const file = await this.readFileAsync('vis-2', 'index.html');
                if (typeof file === 'object') {
                    uploadedIndexHtml = file.file?.toString('utf8') ?? '';
                } else {
                    uploadedIndexHtml = (file as string).toString();
                }
            } catch {
                // ignore
                uploadedIndexHtml = '';
            }
        } else {
            uploadedIndexHtml = '';
        }

        let uploadedEditHtml: string | null;
        let editHtml = '';
        if (existsSync(`${wwwDir}/edit.html`)) {
            editHtml = readFileSync(`${wwwDir}/edit.html`).toString('utf8');
            try {
                const file = await this.readFileAsync('vis-2', 'edit.html');
                if (typeof file === 'object') {
                    uploadedEditHtml = file.file?.toString('utf8') ?? '';
                } else {
                    uploadedEditHtml = (file as string).toString();
                }
            } catch {
                // ignore
                uploadedEditHtml = '';
            }
        } else {
            uploadedEditHtml = '';
        }

        // the files on disk at the last upload that ran through: a stop or a kill on the way leaves the old one, even
        // when the files were copied before the upload started
        const files = this.walk(wwwDir);
        const fingerprint = filesFingerprint(wwwDir, files);
        const uploadedState = await this.getStateAsync('info.uploadedFingerprint');
        // an older version stored only the first one
        const [uploadedFingerprint, uploadedContent] = String(uploadedState?.val ?? '').split(' ');

        // An upload makes every open page load again. So files that were written, but are the same as the uploaded ones,
        // do not need it: on the other host of a redundant pair this would happen after every takeover.
        const isWritten = filesChanged || fingerprint !== uploadedFingerprint;
        const content = isWritten || !uploadedContent ? await contentFingerprint(wwwDir, files) : uploadedContent;

        const uploadNeeded =
            configChanged ||
            widgetsChanged ||
            uploadedIndexHtml !== indexHtml ||
            uploadedEditHtml !== editHtml ||
            forceBuild ||
            (isWritten && content !== uploadedContent);

        let missingFile: string | null = null;
        if (!uploadNeeded && this.repairFailedFor !== fingerprint) {
            missingFile = await this.missingWidgetFile(widgetSets, enabledList);
            if (missingFile) {
                this.log.info(`${missingFile} is missing in the file storage, uploading the widgets again`);
            }
        }

        if (uploadNeeded || missingFile) {
            let uploaded = false;
            try {
                await this.uploadAdapter();
                uploaded = true;
                this.uploadError = null;
            } catch (e) {
                this.log.error(`Could not upload adapter: ${e.message}`);
                // what the file storage has now is not known: the error says it all
                this.uploadError = e.message || String(e);
                this.missingAfterUpload = null;
            }

            // the adapter stops: buildHtmlPages lets it go on
            if (this.stoppingPromise) {
                return;
            }

            await this.setState('info.uploaded', Date.now(), true);

            if (uploaded) {
                await this.setState('info.uploadedFingerprint', `${fingerprint} ${content}`, true);

                // A file the upload could not write would start the next upload at every rebuild, and a rebuild
                // follows every change of a widget adapter. One more try only when the files change, or at the next
                // start.
                missingFile = await this.missingWidgetFile(widgetSets, enabledList);
                this.missingAfterUpload = missingFile;
                if (missingFile) {
                    this.repairFailedFor = fingerprint;
                    this.log.warn(
                        `${missingFile} is still missing in the file storage after the upload. The widget set will not be shown. Run "iobroker upload vis-2" or check the file storage`,
                    );
                }
            }
        } else {
            // the file storage has the pages of www/: an upload that failed before is repaired
            this.uploadError = null;
            if (this.repairFailedFor !== fingerprint) {
                // the file storage was looked into above and has all widget files
                this.missingAfterUpload = null;
            }
            if (uploadedState?.val !== `${fingerprint} ${content}`) {
                // the next start on this host does not have to read all files again
                await this.setState('info.uploadedFingerprint', `${fingerprint} ${content}`, true);
            }
            const state = await this.getStateAsync('info.uploaded');
            if (state?.val == null) {
                await this.setState('info.uploaded', Date.now(), true);
            }
        }
    }

    /**
     * The files on disk can be complete while the file storage lacks some of them: a restart stopped the
     * upload, and the next start found nothing to copy. Then the browser gets a 404 for the widget set.
     *
     * @returns the first file of the widget sets that the file storage lacks, null if it has them all
     */
    async missingWidgetFile(
        widgetSets: { name: string }[],
        enabledList: { pack: ioBroker.AdapterObject }[],
    ): Promise<string | null> {
        for (const file of widgetFilesToCheck(widgetSets, enabledList)) {
            // an error of the file storage is no reason for an upload, which would fail the same way
            if (!(await this.fileExistsAsync('vis-2', file).catch(() => true))) {
                return file;
            }
        }
        return null;
    }

    async generateWidgetsHtml(widgetSets: { name: string; v2: boolean }[], forceBuild: boolean): Promise<boolean> {
        let text = '';
        for (let w = 0; w < widgetSets.length; w++) {
            const widgetSet = widgetSets[w];
            let file;
            const name = `${widgetSet.name}.html`;

            // ignore the HTML file if adapter has widgets for vis-1 and vis-2. Vis-2 will be loaded from js file and nor from html
            if (widgetSet.v2) {
                continue;
            }

            try {
                file = readFileSync(`${wwwDir}/widgets/${name}`);
                // extract all css and js

                // mark all scripts with data-widgetset attribute
                file = file.toString().replace(/<script/g, `<script data-widgetset="${name.replace('.html', '')}"`);

                text += `<!-- --------------${name}--- START -->\n${file.toString()}\n<!-- --------------${name}--- END -->\n`;
            } catch {
                this.log.warn(`Cannot read file www/widgets/${name}`);
            }
        }

        let data;
        try {
            data = await this.readFileAsync('vis-2', 'widgets.html');
        } catch {
            // ignore
        }
        if (typeof data === 'object') {
            data = data.file;
        }
        if (data && (data !== text || forceBuild)) {
            try {
                writeFileSync(`${wwwDir}/widgets.html`, text);
                // upload a file to DB
                await this.writeFileAsync('vis-2', 'www/widgets.html', text);
            } catch (e) {
                this.log.error(`Cannot write file www/widgets.html: ${e}`);
            }
            return true;
        } else if (
            !existsSync(`${wwwDir}/widgets.html`) ||
            readFileSync(`${wwwDir}/widgets.html`).toString() !== text
        ) {
            try {
                writeFileSync(`${wwwDir}/widgets.html`, text);
            } catch (e) {
                this.log.error(`Cannot write file www/widgets.html: ${e}`);
            }
        }

        return false;
    }

    async generateConfigPage(
        forceBuild: boolean,
        enabledList: { path: string; name: string; pack: ioBroker.AdapterObject }[],
    ): Promise<boolean> {
        let changed = forceBuild || false;

        // for back compatibility with vis.1 on cloud
        const widgetSets = ['basic', 'jqplot', 'jqui', 'swipe', 'tabs'];

        // collect vis-1 widgets
        enabledList.forEach(obj => {
            if (!obj.pack?.common?.visWidgets) {
                // where the adapter was found - this looked next to `main.js` before, which is in `build/` now,
                // and found none of them
                const widgetsPath = `${obj.path}/widgets`;
                if (existsSync(widgetsPath)) {
                    readdirSync(widgetsPath).forEach(file => {
                        if (file.match(/\.html$/)) {
                            const folderName = file.replace('.html', '');
                            !widgetSets.includes(folderName) && widgetSets.push(folderName);
                        }
                    });
                }
            }
        });

        const configJs = `window.isLicenseError = ${this.isLicenseError};
// inject the adapter instance
window.visAdapterInstance = ${this.instance};
window.vendorPrefix = '${this.vendorPrefix}';
window.disableDataReporting = ${(this.common as any)?.disableDataReporting ? 'true' : 'false'};
window.loadingBackgroundColor = '${this.visConfig.loadingBackgroundColor || ''}';
window.loadingBackgroundImage = '${this.visConfig.loadingBackgroundImage ? `../${this.namespace}/loading-bg.png` : ''}';
window.loadingHideLogo = '${this.visConfig.loadingHideLogo ? 'true' : ''}';
// the instances that bring React widgets or icon sets, so that the browser does not have to read all instances
window.visWidgetInstances = ${JSON.stringify(this.visWidgetInstances)};
// for back compatibility with vis.1 on cloud
window.visConfig = {
    "widgetSets": ${JSON.stringify(widgetSets)},
    // the vis-1 sets in widgets.html, in its order: the cloud puts the file together out of its own copies
    "widgetsHtml": ${JSON.stringify(this.widgetsHtmlSets)}
};
if (typeof exports !== 'undefined') {
    exports.config = visConfig;
} else {
    window.visConfig.language = window.navigator.userLanguage || window.navigator.language;
}
`;

        // upload config.js
        let currentConfigJs: string;
        try {
            const file = await this.readFileAsync('vis-2', 'config.js');
            currentConfigJs = file.file?.toString('utf8') ?? '';
        } catch {
            // ignore
            currentConfigJs = '';
        }

        if (!currentConfigJs || currentConfigJs !== configJs || forceBuild) {
            changed = true;
            this.log.info('config.js changed. Upload.');
            await this.writeFileAsync('vis-2', 'config.js', configJs);
            try {
                writeFileSync(`${wwwDir}/config.js`, configJs);
                if (!existsSync(`${wwwDir}/js`)) {
                    mkdirSync(`${wwwDir}/js`);
                }
                writeFileSync(`${wwwDir}/js/config.js`, configJs); // backwards compatibility with cloud
            } catch (e) {
                this.log.error(`Cannot write file www/config.js: ${e}`);
            }
        } else if (!existsSync(`${wwwDir}/config.js`) || readFileSync(`${wwwDir}/config.js`).toString() !== configJs) {
            try {
                writeFileSync(`${wwwDir}/config.js`, configJs);
                if (!existsSync(`${wwwDir}/js`)) {
                    mkdirSync(`${wwwDir}/js`);
                }
                writeFileSync(`${wwwDir}/js/config.js`, configJs); // backwards compatibility with cloud
            } catch (e) {
                this.log.error(`Cannot write file www/config.js: ${e}`);
            }
        }
        if (!existsSync(`${wwwDir}/js/config.js`) || readFileSync(`${wwwDir}/js/config.js`).toString() !== configJs) {
            try {
                !existsSync(`${wwwDir}/js`) && mkdirSync(`${wwwDir}/js`);
                writeFileSync(`${wwwDir}/js/config.js`, configJs); // backwards compatibility with cloud
            } catch (e) {
                this.log.error(`Cannot write file www/config.js: ${e}`);
            }
        }

        // Create a common user CSS file
        let data: string | null;
        try {
            const file = await this.readFileAsync(this.namespace, 'vis-common-user.css');
            if (file?.file) {
                data = file.file.toString();
            } else {
                data = null;
            }
        } catch {
            data = null;
        }

        if (data === null) {
            await this.writeFileAsync(this.namespace, 'vis-common-user.css', '');
        }

        return changed;
    }

    // delete this function as js.controller 4.0 will be mainstream
    async getSuitableLicensesEx(
        all: boolean,
        name: string,
    ): Promise<{ json: string; usedBy: string; invoice: string; decoded: { valid_till: string } }[]> {
        // activate it again as js-controller 5.0.19 will be mainstream
        // return this.getSuitableLicenses(all, name);

        const licenses: {
            name: string;
            json: string;
            usedBy: string;
            invoice: string;
            decoded: {
                name: string;
                valid_till: string;
                version: string;
                uuid: string;
                invoice: string;
            };
        }[] = [];
        try {
            const obj = await this.getForeignObjectAsync('system.licenses');
            const uuidObj = await this.getForeignObjectAsync('system.meta.uuid');

            if (!uuidObj?.native?.uuid) {
                this.log.error('No UUID found!');
                return licenses;
            }
            const uuid: string = uuidObj.native.uuid;

            if (obj?.native?.licenses?.length) {
                const now = Date.now();
                const _obj = name
                    ? await this.getForeignObjectAsync(`system.adapter.${name === 'vis' ? 'vis-2' : name}`)
                    : null;

                let version: string;
                if (_obj?.common?.version) {
                    version = _obj.common.version.split('.')[0];
                } else {
                    version = this.pack?.version.split('.')[0] || '';
                }

                (
                    obj.native.licenses as {
                        name: string;
                        json: string;
                        usedBy: string;
                        invoice: string;
                        decoded: {
                            name: string;
                            valid_till: string;
                            version: string;
                            uuid: string;
                            invoice: string;
                        };
                    }[]
                ).forEach(license => {
                    try {
                        const decoded: {
                            name: string;
                            valid_till: string;
                            version: string;
                            uuid: string;
                            invoice: string;
                        } = verify(license.json, cert) as {
                            name: string;
                            valid_till: string;
                            version: string;
                            uuid: string;
                            invoice: string;
                        };
                        if (
                            decoded.name &&
                            (!decoded.valid_till ||
                                decoded.valid_till === '0000-00-00 00:00:00' ||
                                new Date(decoded.valid_till).getTime() > now)
                        ) {
                            if (
                                decoded.name.startsWith(`iobroker.${name || 'vis-2'}`) &&
                                (all || !license.usedBy || license.usedBy === this.namespace)
                            ) {
                                // Licenses for version ranges 0.x and 1.x are handled identically and are valid for both version ranges.
                                //
                                // If license is for adapter with version 0 or 1
                                if (
                                    decoded.version === '&lt;2' ||
                                    decoded.version === '<2' ||
                                    decoded.version === '<1' ||
                                    decoded.version === '<=1'
                                ) {
                                    // check the current adapter major version
                                    if (version !== '0' && version !== '1') {
                                        // exception if vis-1 has UUID, so it is valid for vis-2
                                        const exception =
                                            decoded.name === 'iobroker.vis' && version === '2' && decoded.uuid;

                                        if (!exception) {
                                            return;
                                        }
                                    }
                                } else if (decoded.version && decoded.version !== version) {
                                    // Licenses for adapter versions >=2 need to match to the adapter major version,
                                    // which means that a new major version requires new licenses if it would be "included"
                                    // in the last purchase

                                    // decoded.version could be only '<2' or direct version, like "2", "3" and so on
                                    return;
                                }

                                if (decoded.uuid && decoded.uuid !== uuid) {
                                    // License is not for this server
                                    return;
                                }

                                // remove free license if commercial license found
                                if (decoded.invoice !== 'free') {
                                    const pos = licenses.findIndex(item => item.invoice === 'free');
                                    if (pos !== -1) {
                                        licenses.splice(pos, 1);
                                    }
                                }
                                license.decoded = decoded;
                                licenses.push(license);
                            }
                        }
                    } catch (err) {
                        this.log.error(`Cannot decode license "${license.name}": ${err.message}`);
                    }
                });
            }
        } catch {
            // ignore
        }

        licenses.sort((a, b): 0 | 1 | -1 => {
            const aInvoice = a.decoded.invoice !== 'free';
            const bInvoice = b.decoded.invoice !== 'free';
            if (aInvoice === bInvoice) {
                return 0;
            }
            if (aInvoice) {
                return -1;
            }
            if (bInvoice) {
                return 1;
            }
            return 0;
        });

        return licenses;
    }

    async checkLicense(
        license: {
            name: string;
            version: string;
            expires: number;
            // eslint-disable-next-line @typescript-eslint/no-redundant-type-constituents
            invoice: 'free' | string;
            // eslint-disable-next-line @typescript-eslint/no-redundant-type-constituents
            type: 'commercial' | string;
            uuid: string;
        },
        uuid: string,
        originalError: Error | undefined,
        adapterName: string,
    ): Promise<LicenseProblem | null> {
        const _obj = adapterName
            ? await this.getForeignObjectAsync(`system.adapter.${adapterName === 'vis' ? 'vis-2' : adapterName}`)
            : null;
        let version;
        if (_obj?.common?.version) {
            version = _obj.common.version.split('.')[0];
        } else {
            version = this.version?.split('.')[0];
        }

        license.name = license.name.replace(/\.action$/, '');
        license.name = license.name.replace(/\.offline$/, '');

        if (license && license.expires * 1000 < new Date().getTime()) {
            this.log.error(`License error: Expired on ${new Date(license.expires * 1000).toString()}`);
            return { reason: 'expired', end: license.expires * 1000 };
        }
        if (!license) {
            this.log.error(`License error: License is empty${originalError ? ` and ${originalError}` : ''}`);
            return { reason: 'missing' };
        }
        if (uuid.length !== 36 && license.invoice === 'free' && !uuid.startsWith('IO')) {
            this.log.error('Cannot use free license with commercial device!');
            return { reason: 'freeOnCommercial' };
        }
        if (license.name !== adapterName && license.name !== `iobroker.${adapterName}`) {
            this.log.error(`License is for other adapter "${license.name}". Expected "iobroker.${adapterName}"`);
            return { reason: 'otherAdapter', detail: license.name };
        }
        if (
            (license.type !== 'commercial' && version !== '1' && version !== license.version) ||
            (version === '1' &&
                license.version !== '&lt;2' &&
                license.version !== '<2' &&
                license.version !== '<1' &&
                license.version !== '<=1')
        ) {
            this.log.error(
                `License is for other adapter version "${license.name}@${license.version}". Expected "iobroker.${adapterName}@${version}"`,
            );
            return { reason: 'otherVersion', detail: `${license.name}@${license.version}` };
        }
        const code = [];
        for (let i = 0; i < license.type.length; i++) {
            code.push(`\\u00${license.type.charCodeAt(i).toString(16)}`);
        }

        if (license.uuid && uuid !== license.uuid) {
            this.log.error(`License is for other device with UUID "${license.uuid}". This device has UUID "${uuid}"`);
            return { reason: 'otherDevice' };
        }

        const t = '\u0063\u006f\u006d\u006d\u0065\u0072\u0063\u0069\u0061\u006c';
        // only a commercial license is valid without iobroker.net
        const notVerified: LicenseProblem = {
            reason: 'notVerified',
            detail: originalError ? String(originalError.message || originalError) : undefined,
        };
        if (t.length !== code.length) {
            if (originalError) {
                this.log.error(`Cannot check license: ${originalError}`);
            }
            return notVerified;
        }
        for (let s = 0; s < code.length; s++) {
            if (code[s] !== `\\u00${t.charCodeAt(s).toString(16)}`) {
                if (originalError) {
                    this.log.error(`Cannot check license: ${originalError}`);
                }
                return notVerified;
            }
        }

        return null;
    }

    async check(
        license: string,
        uuid: string,
        originalError: Error | undefined,
        name: string,
    ): Promise<LicenseProblem | null> {
        try {
            const decoded: {
                name: string;
                version: string;
                expires: number;
                // eslint-disable-next-line @typescript-eslint/no-redundant-type-constituents
                invoice: 'free' | string;
                // eslint-disable-next-line @typescript-eslint/no-redundant-type-constituents
                type: 'commercial' | string;
                uuid: string;
            } = verify(license, cert, { algorithms: ['RS256'] }) as {
                name: string;
                version: string;
                expires: number;
                // eslint-disable-next-line @typescript-eslint/no-redundant-type-constituents
                invoice: 'free' | string;
                // eslint-disable-next-line @typescript-eslint/no-redundant-type-constituents
                type: 'commercial' | string;
                uuid: string;
            };
            return await this.checkLicense(decoded, uuid, originalError, name);
        } catch (err) {
            this.log.error(`Cannot check license: ${(originalError as Error) || (err as Error)}`);
            const error = (originalError as Error) || (err as Error);
            return { reason: 'notVerified', detail: String(error?.message || error) };
        }
    }

    async doLicense(license: string, uuid: string, adapterName: string): Promise<LicenseProblem | null> {
        let version = this.version?.split('.')[0] || '2';
        // take the version of checked adapter
        if (adapterName !== 'vis' && adapterName !== 'vis-2') {
            const obj = await this.getForeignObjectAsync(`system.adapter.${adapterName}.0`);
            if (obj?.common?.version) {
                version = obj.common.version.split('.')[0];
            } else {
                version = '1';
            }
        }

        return new Promise((resolve, reject) => {
            const data = JSON.stringify({
                json: license,
                uuid,
                version,
            });

            // An object of options to indicate where to post to
            const postOptions = {
                host: 'iobroker.net',
                path: '/api/v1/public/cert',
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Content-Length': Buffer.byteLength(data),
                },
                timeout: 10_000,
            };

            // Set up the request
            const postReq = https
                .request(postOptions, res => {
                    res.setEncoding('utf8');
                    let result = '';
                    res.on('data', chunk => (result += chunk));

                    res.on('end', (): void => {
                        try {
                            const data = JSON.parse(result);
                            if (data.result === 'OK') {
                                data.name = data.name.replace(/\.action$/, '').replace(/\.offline$/, '');

                                if (data.name !== `iobroker.${adapterName}` && data.name !== adapterName) {
                                    this.log.error(
                                        `License is for other adapter "${data.name}". Expected "iobroker.${adapterName}"`,
                                    );
                                    resolve({ reason: 'otherAdapter', detail: data.name });
                                } else if (uuid.length !== 36 && uuid.substring(0, 2) !== 'IO') {
                                    try {
                                        const decoded: {
                                            name: string;
                                            version: string;
                                            expires: number;
                                            // eslint-disable-next-line @typescript-eslint/no-redundant-type-constituents
                                            invoice: 'free' | string;
                                            // eslint-disable-next-line @typescript-eslint/no-redundant-type-constituents
                                            type: 'commercial' | string;
                                            uuid: string;
                                        } = verify(license, cert, { algorithms: ['RS256'] }) as {
                                            name: string;
                                            version: string;
                                            expires: number;
                                            // eslint-disable-next-line @typescript-eslint/no-redundant-type-constituents
                                            invoice: 'free' | string;
                                            // eslint-disable-next-line @typescript-eslint/no-redundant-type-constituents
                                            type: 'commercial' | string;
                                            uuid: string;
                                        };
                                        if (!decoded || decoded.invoice === 'free') {
                                            this.log.error('Cannot use free license with commercial device!');
                                            resolve({ reason: 'freeOnCommercial' });
                                        } else {
                                            resolve(null);
                                        }
                                    } catch (err) {
                                        this.log.error(`Cannot check license: ${err}`);
                                        resolve({
                                            reason: 'notVerified',
                                            detail: String((err as Error)?.message || err),
                                        });
                                    }
                                } else {
                                    this.log.info('vis-2 license is OK.');
                                    resolve(null);
                                }
                            } else {
                                this.log.error(
                                    `License is invalid! Nothing updated. Error: ${data ? data.error || data.result : 'unknown'}`,
                                );
                                resolve({
                                    reason: 'rejected',
                                    detail: String((data ? data.error || data.result : '') || 'unknown'),
                                });
                            }
                        } catch (err: unknown) {
                            this.log.warn(`License is invalid 2. Error: ${err as Error}`);
                            reject(err instanceof Error ? err : new Error(String(err)));
                        }
                    });

                    res.on('error', err => {
                        this.log.warn(`License is invalid. Error: ${err}`);
                        reject(err);
                    });
                })
                .on('error', err => {
                    this.log.warn(`License is invalid 1. Error: ${err}`);
                    reject(err);
                })
                .on('timeout', () => {
                    this.log.warn('License check timed out after 10s');
                    postReq.destroy(new Error('license check timeout'));
                });

            postReq.write(data);
            postReq.end();
        });
    }

    /**
     * Collect Files of an adapter-specific directory from the iobroker storage
     *
     * @param adapterPath path in the adapter-specific storage space
     * @param _result result as string
     */
    async collectExistingFilesToDelete(adapterPath: string, _result?: string[]): Promise<string[]> {
        _result ||= [];
        let files: ioBroker.ReadDirResult[];

        if (this.stoppingPromise) {
            return _result;
        }

        try {
            this.log.debug(`Scanning ${adapterPath}`);
            files = await this.readDirAsync('vis-2', adapterPath);
        } catch {
            // ignore err
            files = [];
        }

        if (files?.length) {
            for (const file of files) {
                if (file.file === '.' || file.file === '..') {
                    continue;
                }
                const newPath: string = adapterPath + file.file;
                if (file.isDir) {
                    try {
                        const filesToDelete = await this.collectExistingFilesToDelete(`${newPath}/`);
                        _result = _result.concat(filesToDelete);
                    } catch (err) {
                        this.log.warn(`Cannot delete folder "${adapterPath}${newPath}/": ${err.message}`);
                    }
                } else if (!_result.includes(newPath)) {
                    _result.push(newPath);
                }
            }
        }

        return _result;
    }

    async eraseFiles(files: string[]): Promise<void> {
        if (files?.length) {
            const uploadID = 'system.adapter.vis-2.upload';

            await this.setForeignStateAsync(uploadID, 1, true);

            for (let f = 0; f < files.length; f++) {
                const file = files[f];
                if (file === '/index.html' || file === '/edit.html') {
                    continue;
                }
                if (this.stoppingPromise) {
                    return;
                }
                const now = Date.now();
                if (!this.lastProgressUpdate || now - this.lastProgressUpdate > 1000) {
                    this.lastProgressUpdate = now;
                    await this.setForeignStateAsync(
                        uploadID,
                        // upload starts from 0% and runs to 50% and round to 10th
                        Math.round((100 * (10 / 2) * f) / files.length) / 10,
                        true,
                    );
                }
                try {
                    await this.unlinkAsync('vis-2', file);
                } catch (err) {
                    this.log.error(`Cannot delete file "${file}": ${err}`);
                }
            }
            await this.setForeignStateAsync(uploadID, 50, true);
        }
    }

    async upload(files: string[]): Promise<void> {
        const uploadID = 'system.adapter.vis-2.upload';

        if (files.length) {
            await this.setForeignStateAsync(uploadID, 50, true);
        }

        const wwwLen = `${wwwDir}/`.length;

        for (let f = 0; f < files.length; f++) {
            const file = files[f];

            if (this.stoppingPromise) {
                return;
            }

            const attName = file.substring(wwwLen).replace(/\\/g, '/');
            if (attName === 'index.html' || attName === 'edit.html') {
                continue;
            }
            // write upload status into log
            if (files.length - f > 100) {
                (!f || !((files.length - f - 1) % 50)) &&
                    this.log.debug(`upload [${files.length - f - 1}] ${file.substring(wwwLen)} ${attName}`);
            } else if (files.length - f - 1 > 20) {
                (!f || !((files.length - f - 1) % 10)) &&
                    this.log.debug(`upload [${files.length - f - 1}] ${file.substring(wwwLen)} ${attName}`);
            } else {
                this.log.debug(`upload [${files.length - f - 1}] ${file.substring(wwwLen)} ${attName}`);
            }

            // Update upload indicator
            const now = Date.now();
            if (!this.lastProgressUpdate || now - this.lastProgressUpdate > 2000) {
                this.lastProgressUpdate = now;
                await this.setForeignStateAsync(
                    uploadID,
                    // upload starts from 50% and runs to 100%
                    50 + Math.round((100 * (10 / 2) * f) / files.length) / 10,
                    true,
                );
            }

            try {
                const data = readFileSync(file);
                await this.writeFileAsync('vis-2', attName, data);
            } catch (e) {
                this.log.error(`Error: Cannot upload ${file}: ${e.message}`);
            }
        }

        // Set upload progress to 0;
        if (files.length) {
            await this.setForeignStateAsync(uploadID, 0, true);
        }
    }

    // Read synchronous all files recursively from local directory
    walk(dir: string, _results?: string[]): string[] {
        const results = _results || [];

        if (this.stoppingPromise) {
            return results;
        }

        try {
            if (existsSync(dir)) {
                const list = readdirSync(dir);
                list.map(file => {
                    const stat = statSync(`${dir}/${file}`);
                    if (stat.isDirectory()) {
                        this.walk(`${dir}/${file}`, results);
                    } else {
                        if (
                            !file.endsWith('.npmignore') &&
                            !file.endsWith('.gitignore') &&
                            !file.endsWith('.DS_Store') &&
                            !file.endsWith('_socket/info.js')
                        ) {
                            results.push(`${dir}/${file}`);
                        }
                    }
                });
            }
        } catch (err) {
            console.error(err);
        }

        return results;
    }

    /**
     * Upload given adapter
     */
    async uploadAdapter(): Promise<void> {
        if (!existsSync(wwwDir)) {
            return;
        }

        // Create "upload progress" object if not exists
        let obj;
        const _id = 'system.adapter.vis-2.upload' as string;
        try {
            obj = await this.getForeignObjectAsync(_id);
        } catch {
            // ignore
        }
        if (!obj) {
            await this.setForeignObject(_id, {
                _id,
                type: 'state',
                common: {
                    name: 'vis-2.upload',
                    type: 'number',
                    role: 'indicator.state',
                    unit: '%',
                    min: 0,
                    max: 100,
                    def: 0,
                    desc: 'Upload process indicator',
                    read: true,
                    write: false,
                },
                native: {},
            } as ioBroker.StateObject);
        }

        await this.setForeignStateAsync(`system.adapter.vis-2.upload`, 0, true);

        let result;
        try {
            result = await this.getForeignObjectAsync('vis-2');
        } catch {
            // ignore
        }
        // Read all names with subtrees from the local directory
        const files = this.walk(wwwDir);
        if (!result) {
            await this.setForeignObject('vis-2', {
                _id: 'vis-2',
                type: 'meta',
                common: {
                    name: 'vis-2',
                    type: 'meta.folder',
                },
                native: {},
            });
        }

        // write temp index.html and edit.html. They also mark the upload as unfinished: if a restart stops it
        // from here on, the next start finds them different from www/ and uploads again.
        await this.writeFileAsync(
            'vis-2',
            'index.html',
            readFileSync(`${__dirname}/lib/updating.html`).toString('utf8'),
        );
        await this.writeFileAsync(
            'vis-2',
            'edit.html',
            readFileSync(`${__dirname}/lib/updating.html`).toString('utf8'),
        );

        const filesToDelete = await this.collectExistingFilesToDelete('/');
        this.log.debug(`Erasing files: ${filesToDelete.length}`);

        if (this.stoppingPromise) {
            return;
        }

        // delete old files, before upload of new
        await this.eraseFiles(filesToDelete);
        await this.upload(files);

        if (this.stoppingPromise) {
            return;
        }

        // restore normal files
        await this.writeFileAsync('vis-2', 'index.html', readFileSync(`${wwwDir}/index.html`).toString('utf8'));
        await this.writeFileAsync('vis-2', 'edit.html', readFileSync(`${wwwDir}/edit.html`).toString('utf8'));
    }

    async copyFolder(sourceId: string, sourcePath: string, targetId: string, targetPath: string): Promise<void> {
        let files;
        try {
            files = await this.readDirAsync(sourceId, sourcePath);
        } catch {
            return;
        }

        for (let f = 0; f < files.length; f++) {
            if (files[f].isDir) {
                await this.copyFolder(
                    sourceId,
                    `${sourcePath}/${files[f].file}`,
                    targetId,
                    `${targetPath}/${files[f].file}`,
                );
            } else {
                const data = await this.readFileAsync(sourceId, `${sourcePath}/${files[f].file}`);
                // null: the storage lists the file, but its content is lost
                if (data.file !== null) {
                    await this.writeFileAsync(targetId, `${targetPath}/${files[f].file}`, data.file);
                }
            }
        }
    }

    async checkL(license: string, useLicenseManager: boolean, name: string): Promise<LicenseResult> {
        if (name === 'vis-2') {
            name = 'vis';
        }
        const uuidObj = await this.getForeignObjectAsync('system.meta.uuid');
        if (!uuidObj?.native?.uuid) {
            this.log.error('UUID not found!');
            return { problem: { reason: 'notVerified', detail: 'UUID not found' }, end: null };
        }
        // the list of the license manager knows the end of a license too
        let listedEnd: number | null = null;
        if (useLicenseManager) {
            const result = await this.getSuitableLicensesEx(true, name);
            license = result[0]?.json;
            listedEnd = licenseEnd(result[0]?.decoded);
        }

        if (!license) {
            this.log.error(`No license found for ${name}. Please get one on https://iobroker.net !`);
            return { problem: { reason: 'missing' }, end: null };
        }

        license = license.trim();

        let problem: LicenseProblem | null;
        try {
            problem = await this.doLicense(license, uuidObj.native.uuid, name);
        } catch (err: unknown) {
            problem = await this.check(license, uuidObj.native.uuid, (err as Error) || null, name);
        }
        return { problem, end: problem ? null : (this.endOfLicense(license) ?? listedEnd) };
    }

    /**
     * When a license ends, read from the license itself
     *
     * @param license - the license, as entered
     * @returns the end in ms, null if it does not end or cannot be read
     */
    endOfLicense(license: string): number | null {
        try {
            return licenseEnd(verify(license, cert, { algorithms: ['RS256'] }) as { expires?: unknown });
        } catch {
            return null;
        }
    }

    /**
     * The license of a widget adapter, as `checkL` says it, but not more often than `LICENSE_CHECK_TIME`.
     *
     * Every check posts the license to iobroker.net and writes into the log when something is wrong with it, and
     * the browsers can ask as often as they like. A license that was changed is another key, so it counts at once;
     * only what the license manager finds is seen with a delay. Pages that ask at the same time share one check.
     *
     * @param license the license from the configuration of the instance
     * @param useLicenseManager take the license from the license manager instead
     * @param name the name of the adapter
     */
    private checkWidgetLicense(license: string, useLicenseManager: boolean, name: string): Promise<boolean> {
        const key = widgetLicenseKey(name, useLicenseManager, license);
        const known = this.licenseChecks.get(key);
        if (known && known.until > Date.now()) {
            return known.result;
        }
        const result = this.checkL(license, useLicenseManager, name).then(({ problem }) => {
            this.rememberWidgetLicense(name, key, problem);
            return !problem;
        });
        this.licenseChecks.set(key, { until: Date.now() + LICENSE_CHECK_TIME, result });
        // a check that broke says nothing about the license: the next page asks again
        result.catch(() => this.licenseChecks.delete(key));
        return result;
    }

    async exportFormOlderVersions(): Promise<void> {
        // Check if first start of vis-2
        let files: ioBroker.ReadDirResult[] | undefined;
        try {
            files = await this.readDirAsync('vis-2.0', '');
        } catch {
            // ignore
        }

        // if no files found, try to copy from vis-2-beta.0
        if (!files?.length) {
            // if vis-2-beta installed, copy files from vis-2-beta to vis-2
            try {
                files = await this.readDirAsync('vis-2-beta.0', '');
            } catch {
                // ignore
            }

            if (files?.length) {
                // copy recursive all
                await this.copyFolder('vis-2-beta.0', '', 'vis-2.0', '');
            } else {
                // try to copy from vis.0
                try {
                    files = await this.readDirAsync('vis.0', '');
                } catch {
                    // ignore
                }
                if (files?.length) {
                    // copy recursive all
                    await this.copyFolder('vis.0', '', 'vis-2.0', '');
                }
            }
        }
    }

    async main(): Promise<void> {
        this.visConfig = this.config as VisAdapterConfig;
        // the credentials of the assistant follow the credential manager from here on
        await this.ai.start();
        await this.watchBrowsers();
        await this.watchProjects();

        const visObj = await this.getForeignObjectAsync('vis-2');
        await this.setForeignStateAsync('system.adapter.vis-2.upload', 0, true);

        if (!existsSync(wwwDir)) {
            this.log.error(
                'Cannot find www folder. Looks like adapter was installed from github! Please install it from npm!',
            );
            return;
        }

        // create a vis "meta" object if not exists
        if (visObj?.type !== 'meta') {
            await this.setForeignObject('vis-2', {
                type: 'meta',
                common: {
                    name: 'vis-2 core files',
                    type: 'meta.user',
                },
                native: {},
            });
        }

        // create a vis-2.0 "meta" object, if not exists
        const visObjNS = await this.getForeignObjectAsync(this.namespace);
        if (visObjNS?.type !== 'meta') {
            await this.setForeignObject(this.namespace, {
                type: 'meta',
                common: {
                    name: 'user files and images for vis-2',
                    type: 'meta.user',
                },
                native: {},
            });
        }

        // repair chart view
        const systemView = await this.getForeignObjectAsync('_design/system');
        if (systemView?.views && !systemView.views.chart) {
            systemView.views.chart = {
                map: "function(doc) { if (doc.type === 'chart') emit(doc._id, doc) }",
            };
            await this.setForeignObject(systemView._id, systemView);
        }

        // Change running mode to daemon, enable messagebox and correct the local links
        const instanceObj = await this.getForeignObjectAsync(`system.adapter.${this.namespace}`);
        if (
            instanceObj?.common &&
            (instanceObj.common.mode !== 'daemon' || // mode must be "daemon"
                !instanceObj.common.messagebox || // messagebox must be enabled
                JSON.stringify(instanceObj.common.localLinks) !== JSON.stringify(ioPack.common.localLinks))
        ) {
            instanceObj.common.mode = 'daemon';
            instanceObj.common.messagebox = true;
            instanceObj.common.localLinks = ioPack.common.localLinks;

            await this.setForeignObject(instanceObj._id, instanceObj);
            // controller will do restart
            return;
        }

        let systemConfig;
        try {
            systemConfig = await this.getForeignObjectAsync('system.config');
        } catch (e) {
            this.log.warn(`Cannot read systemConfig: ${e}`);
        }

        if (!systemConfig) {
            this.log.error('Cannot find object system.config');
        }

        let uuid: ioBroker.Object | null | undefined = null;
        try {
            uuid = await this.getForeignObjectAsync('system.meta.uuid');
        } catch (e) {
            this.log.warn(`Cannot read UUID: ${e}`);
        }
        this.vendorPrefix =
            systemConfig?.native?.vendor?.uuidPrefix ||
            (uuid?.native?.uuid?.length > 36 ? uuid?.native.uuid.substring(0, 2) : '');

        // first check license
        if (
            !this.visConfig.useLicenseManager &&
            (!this.visConfig.license || typeof this.visConfig.license !== 'string')
        ) {
            this.isLicenseError = true;
            this.licenseProblem = { reason: 'missing' };
            this.log.error('No license found for vis-2. Please get one on https://iobroker.net !');
        } else {
            const { problem, end } = await this.checkL(this.visConfig.license, this.visConfig.useLicenseManager, 'vis');
            this.isLicenseError = !!problem;
            this.licenseProblem = problem;
            this.licenseEnd = end;
        }

        await this.exportFormOlderVersions();

        await this.buildHtmlPages(this.visConfig.forceBuild);

        if (this.visConfig.forceBuild) {
            this.log.warn('Force build done! Restarting...');
            await this.extendForeignObjectAsync(`system.adapter.${this.namespace}`, {
                native: { forceBuild: false },
            });
        } else {
            this.subscribeForeignObjects('system.adapter.*');
        }
    }
}

if (require.main !== module) {
    // Export the constructor in compact mode
    module.exports = (options: Partial<AdapterOptions> | undefined) => new VisAdapter(options);
} else {
    // otherwise start the instance directly
    (() => new VisAdapter())();
}
