import React from 'react';
import { ThemeProvider, StyledEngineProvider } from '@mui/material/styles';

import {
    DialogContent,
    DialogTitle,
    LinearProgress,
    Snackbar,
    ListItemButton,
    Dialog,
    ListItemText,
    MenuList,
    Paper,
    DialogActions,
    TextField,
    Button,
    ListItemIcon,
} from '@mui/material';

import { Add as IconAdd, Close as IconClose, FileCopy as IconDocument } from '@mui/icons-material';

import {
    IconUpload,
    I18n,
    Loader,
    Connection,
    GenericApp,
    type GenericAppProps,
    type GenericAppState,
    type ThemeName,
    Utils,
    ScrollbarStyles,
} from '@iobroker/gui-components';

import type {
    AnyWidgetId,
    GroupWidgetId,
    Project,
    SingleWidgetId,
    ViewSettings,
    VisTheme,
    WidgetData,
    WidgetStyle,
} from '@iobroker/types-vis-2';
import VisEngine from './Vis/visEngine';
import {
    applyTitleAndIcon,
    extractBinding,
    prefetchFileOverHttp,
    readFile,
    readFileOverHttp,
    syncMultipleWidgets,
} from './Vis/visUtils';
import { registerWidgetsLoadIndicator } from './Vis/visLoadWidgets';
import VisWidgetsCatalog from './Vis/visWidgetsCatalog';
import { registerStandardWords } from './Vis/Widgets/Standard';
import type { IncompatibleWidgetSet } from './Vis/visWidgetSetCompatibility';
import { getNewViewSettings } from './Vis/visGridLayout';
import { IdleView } from './Vis/visIdleView';
import { getSleepReloadDelay, SleepReload } from './Vis/visSleepReload';
import { getHashOfPageLink, isViewHash, setLocationHash } from './Vis/visLocationHash';

import { store, updateActiveUser, updateProject } from './Store';
import createTheme from './theme';
import { hasProjectAccess, hasViewAccess, safeParseLS } from './Utilities/utils';

import enLang from './i18nRuntime/en.json';
import deLang from './i18nRuntime/de.json';
import ruLang from './i18nRuntime/ru.json';
import ptLang from './i18nRuntime/pt.json';
import nlLang from './i18nRuntime/nl.json';
import frLang from './i18nRuntime/fr.json';
import itLang from './i18nRuntime/it.json';
import esLang from './i18nRuntime/es.json';
import plLang from './i18nRuntime/pl.json';
import ukLang from './i18nRuntime/uk.json';
import zhLang from './i18nRuntime/zh-cn.json';
import { devSocketAddress } from '@/Utilities/devServer';

const styles: { editModeComponentStyle: React.CSSProperties } = {
    editModeComponentStyle: {
        zIndex: 1002,
    },
};

export interface RuntimeProps extends GenericAppProps {
    runtime?: boolean;
    setBackground: () => void;
    version: string;
}

export interface RuntimeState extends GenericAppState {
    theme: VisTheme;
    alert: boolean;
    alertType: 'info' | 'warning' | 'error' | 'success';
    alertMessage: string;
    /** Widget sets that were skipped because they were built for an older React. Empty if the user acknowledged them */
    incompatibleSets: IncompatibleWidgetSet[];
    runtime: boolean;
    projectName: string;
    selectedWidgets: AnyWidgetId[];
    editMode: boolean;
    widgetsLoaded: number;
    fonts: string[];
    visCommonCss: string | null;
    visUserCss: string | null;
    showProjectsDialog: boolean;
    showNewProjectDialog: boolean;
    showImportDialogDialog: boolean;
    newProjectName: string;
    projects: string[] | null;
    projectDoesNotExist: boolean;
    showProjectUpdateDialog: boolean;
    history: Project[];
    historyCursor: number;
    selectedView: string;
    createFirstProjectDialog: boolean;
    messageDialog: {
        text: string | React.JSX.Element;
        title: string;
        ok: string;
        callback: () => void;
        noClose?: boolean;
    } | null;
    currentUser: ioBroker.UserObject | null;
    userGroups: Record<ioBroker.ObjectIDs.Group, ioBroker.GroupObject>;
    splitSizes: [number, number, number];
    selectedGroup: GroupWidgetId | null;
    /**
     * The section of the grid layout that is edited in the attributes, and the view it belongs to - the ids of
     * sections repeat from view to view. Only the editor sets it.
     */
    selectedSection?: { view: string; id: string } | null;
    projectsDialog: boolean;
    showImportDialog: boolean;
    lockDragging: boolean;
    disableInteraction: boolean;
    widgetHint: 'light' | 'dark' | 'hide';
    ignoreMouseEvents: boolean;
    confirmDialog: {
        message: string;
        title: string;
        callback: (isYes: boolean) => void;
    } | null;
    showCodeDialog: {
        code: string;
        title: string;
        mode: 'json' | 'text' | 'javascript' | 'css' | 'html';
    } | null;
}

declare global {
    interface Window {
        sentryDSN?: string;
        disableDataReporting?: boolean;
        visAdapterInstance?: number;
    }
}

/** The files a project is shown with, each of them on its way */
interface ProjectFiles {
    projectName: string;
    /** `vis-views.json`; rejects if it cannot be read */
    project: Promise<string>;
    /** `vis-common-user.css`, or null if there is none */
    commonCss: Promise<string | null>;
    /** `vis-user.css` of the project, or null if there is none */
    userCss: Promise<string | null>;
}

export default class Runtime<
    P extends RuntimeProps = RuntimeProps,
    S extends RuntimeState = RuntimeState,
> extends GenericApp<P, S> {
    static WIDGETS_LOADING_STEP_NOT_STARTED = 0;

    static WIDGETS_LOADING_STEP_HTML_LOADED = 1;

    static WIDGETS_LOADING_STEP_ALL_LOADED = 2;

    alert: typeof window.alert;

    adapterId: string;

    checkTimeout: ReturnType<typeof setTimeout> | null = null;

    resolutionTimer: ReturnType<typeof setTimeout> | null = null;

    /** Goes back to the view of the project settings after a time without input (#13) */
    idleView = new IdleView({
        getState: () => {
            const project = store.getState().visProject;
            return {
                settings: project?.___settings,
                view: this.state.selectedView,
                views: Object.keys(project || {}).filter(view => view !== '___settings'),
                active: !!this.state.runtime,
            };
        },
        onIdle: view => this.changeView(view).catch(e => console.error(`Cannot change view: ${e as Error}`)),
    });

    /** Reloads the runtime after the device slept longer than the project settings say (#339) */
    sleepReload = new SleepReload({
        getDelay: () => (this.state.runtime ? getSleepReloadDelay(store.getState().visProject?.___settings) : 0),
        reload: () => window.location.reload(),
    });

    lastProjectJSONfile = '';

    subscribedProject: string | null = null;

    changeTimer: ReturnType<typeof setTimeout> | null = null;

    needRestart = false;

    lastUploadedState: ioBroker.StateValue = null;

    /** The files of a project that were asked for before `loadProject` needed them, see {@link prefetchProject} */
    private prefetchedProject: ProjectFiles | null = null;

    protected checkForUpdates?: () => Promise<void>;

    protected getNewWidgetId?: (project: Project) => SingleWidgetId;

    protected getNewGroupId?: (project: Project) => GroupWidgetId;

    protected changeProject?: (project: Project, ignoreHistory?: boolean) => Promise<void>;

    protected renderImportProjectDialog?(): React.JSX.Element | null;

    protected setSelectedWidgets!: (
        selectedWidgets: AnyWidgetId[],
        selectedView?: string | (() => void),
        cb?: () => void,
    ) => Promise<void>;

    protected setSelectedGroup?: (selectedGroup: GroupWidgetId) => void;

    protected setSelectedSection?: (sectionId: string | null) => void;

    protected duplicateSection?: (sectionId: string) => Promise<void>;

    protected onWidgetsChanged?: (
        changedData:
            | {
                  wid: AnyWidgetId;
                  view: string;
                  style?: WidgetStyle;
                  data?: WidgetData;
              }[]
            | null,
        view?: string,
        viewSettings?: ViewSettings,
    ) => void;

    protected onFontsUpdate?(fonts: string[]): void;

    protected registerCallback?: (
        name:
            | 'onStealStyle'
            | 'pxToPercent'
            | 'onPxToPercent'
            | 'onPercentToPx'
            | 'gridDropTarget'
            | 'gridDropHighlight',
        view: string,
        cb?: (...args: any) => any,
    ) => void;

    protected onIgnoreMouseEvents?: (ignore: boolean) => void;

    protected askAboutInclude?: (
        wid: AnyWidgetId,
        toWid: AnyWidgetId,
        cb: (wid: AnyWidgetId, toWid: AnyWidgetId) => void,
    ) => void;

    protected showConfirmDialog?(dialog: {
        message: string;
        title: string;
        icon: string;
        width: number;
        callback: (isYes: boolean) => void;
    }): void;

    protected showCodeDialog?(dialog: { code: string; title: string; mode: string }): void;

    protected showLegacyFileSelector?: (
        callback: (data: { path: string; file: string }, userArg: any) => void,
        options: {
            path?: string;
            userArg?: any;
        },
    ) => void;

    protected initState?: (newState: Partial<S | RuntimeState>) => void;

    protected setLoadingText?: (text: string | null) => void;

    /**
     * The words this app knows.
     *
     * The runtime carries only the ones it can actually show; the editor overrides this with its own, much
     * bigger catalog. `tasks.js buildEditor()` copies every word of `i18nRuntime` that the editor catalog is
     * missing into it, so a word that both need is written down once, here.
     */
    protected static translations: Record<string, Record<string, string>> = {
        en: enLang,
        de: deLang,
        ru: ruLang,
        pt: ptLang,
        nl: nlLang,
        fr: frLang,
        it: itLang,
        es: esLang,
        pl: plLang,
        uk: ukLang,
        'zh-cn': zhLang,
    };

    constructor(props: P) {
        const extendedProps = { ...props };
        // `new.target` is the class that is really being built, so the editor gets its own catalog here
        extendedProps.translations = new.target.translations;

        extendedProps.Connection = Connection as unknown as Connection;
        if (!window.disableDataReporting) {
            extendedProps.sentryDSN = window.sentryDSN;
        }

        // on the dev server the page comes from vite and everything else from a running ioBroker, so the
        // socket has to be told where that is; see Utilities/devServer.ts
        const devSocket = devSocketAddress();
        if (devSocket) {
            extendedProps.socket = devSocket;
        }
        if (window.socketUrl?.startsWith(':')) {
            window.socketUrl = `${window.location.protocol}//${window.location.hostname}${window.socketUrl}`;
        }

        // for projects starting with numbers, adapter-react extracts the wrong instance number, as we have no instance in url explicitly
        extendedProps.instance = window.visAdapterInstance;

        super(props, extendedProps);

        // do not control this state
        this.socket.setStateToIgnore('nothing_selected');

        this.alert = window.alert;

        window.alert = message => {
            if (message?.toString().toLowerCase().includes('error')) {
                console.error(message);
                this.showAlert(message.toString(), 'error');
            } else {
                console.log(message);
                this.showAlert(message.toString(), 'info');
            }
        };

        this.adapterId = `${this.adapterName}.0`;

        // temporary disable translation warnings
        // I18n.disableWarning(true);
        registerWidgetsLoadIndicator(this.setWidgetsLoadingProgress);
    }

    // eslint-disable-next-line class-methods-use-this
    createTheme(name?: ThemeName | null): VisTheme {
        return createTheme(Utils.getThemeName(name));
    }

    /**
     * Change the theme, and the colour of the page under the views with it.
     *
     * What has no background of its own - the menu of a view whose colours were left to the theme, the edges
     * beside a view - shows the body. Only the editor used to repaint it, so a theme switch in the runtime
     * (the theme widget) left a light page on a black body.
     *
     * @param newThemeName - the theme to change to; without it the next one
     */
    toggleTheme(newThemeName?: ThemeName): void {
        super.toggleTheme(newThemeName);

        // apply background color only if not in iframe
        this.props.setBackground();
    }

    setWidgetsLoadingProgress!: (step: number, total: number) => void;

    setStateAsync(newState: Partial<RuntimeState | S>): Promise<void> {
        return new Promise(resolve => {
            this.setState(newState as RuntimeState, () => resolve());
        });
    }

    componentDidMount(): void {
        super.componentDidMount();

        const newState: Partial<RuntimeState> = {
            alert: false,
            alertType: 'info',
            alertMessage: '',
            incompatibleSets: [],
            runtime: true,
            // the engine is created for this project as soon as it is loaded (see loadProject): with another name
            // here, it was created for that one first, and read its CSS (#765)
            projectName: Runtime.getProjectNameOfPage(),
            selectedWidgets: [],
            editMode: false,
            widgetsLoaded: Runtime.WIDGETS_LOADING_STEP_NOT_STARTED,
            fonts: [],
            visCommonCss: null,
            visUserCss: null,
            showProjectsDialog: false,
            showNewProjectDialog: false,
            showImportDialogDialog: false,
            newProjectName: '',
            projects: null,
            projectDoesNotExist: false,
        };

        if (this.initState) {
            // get edit states
            this.initState(newState);
        }

        this.setState(newState as S);

        window.addEventListener('hashchange', this.onHashChange, false);
        document.addEventListener('click', this.onViewLinkClick, false);
        this.idleView.start();
        this.sleepReload.start();

        if (newState.runtime) {
            // Listen for resize changes
            window.addEventListener('orientationchange', this.orientationChange, false);
            window.addEventListener('resize', this.orientationChange, false);
        }
    }

    componentWillUnmount(): void {
        super.componentWillUnmount();
        window.removeEventListener('hashchange', this.onHashChange, false);
        document.removeEventListener('click', this.onViewLinkClick, false);
        this.idleView.stop();
        this.sleepReload.stop();
        if (this.checkTimeout) {
            clearTimeout(this.checkTimeout);
            this.checkTimeout = null;
        }

        if (this.resolutionTimer) {
            clearTimeout(this.resolutionTimer);
            this.resolutionTimer = null;
        }

        if (this.state.runtime) {
            window.removeEventListener('orientationchange', this.orientationChange, false);
            window.removeEventListener('resize', this.orientationChange, false);
        }
        window.alert = this.alert;
    }

    onHashChange = (): void => {
        const currentPath = VisEngine.getCurrentPath();
        this.changeView(currentPath.view).catch(e => console.error(`Cannot change view: ${e}`));
    };

    /**
     * A link to another view of the project, e.g. `<a href="#Kitchen">` in an HTML widget, changes the view without
     * a navigation, which makes Safari load the whole page again (#743, see `setLocationHash`)
     *
     * @param event - the click anywhere on the page
     */
    onViewLinkClick = (event: MouseEvent): void => {
        if (
            this.state.editMode ||
            event.defaultPrevented ||
            event.button !== 0 ||
            event.metaKey ||
            event.ctrlKey ||
            event.shiftKey ||
            event.altKey
        ) {
            return;
        }
        const anchor = (event.target as Element | null)?.closest?.('a[href]');
        if (
            !(anchor instanceof HTMLAnchorElement) ||
            (anchor.target && anchor.target !== '_self') ||
            anchor.hasAttribute('download')
        ) {
            return;
        }
        const hash = getHashOfPageLink(anchor.href, window.location.href);
        if (hash && isViewHash(hash, store.getState().visProject)) {
            event.preventDefault();
            setLocationHash(hash);
        }
    };

    onProjectChange = (_id: string, fileName: string): void => {
        if (fileName.endsWith('.json')) {
            if (this.checkTimeout) {
                clearTimeout(this.checkTimeout);
            }
            // if runtime => just update project
            if (this.state.runtime) {
                this.checkTimeout = setTimeout(() => {
                    this.checkTimeout = null;
                    void this.loadProject(this.state.projectName);
                }, 500);
            } else if (fileName.endsWith(`${this.state.projectName}/vis-views.json`)) {
                // wait a little bit to avoid multiple calls
                this.checkTimeout = setTimeout(() => {
                    this.checkTimeout = null;
                    // compare last executed file with new one
                    void readFile(this.socket as unknown as Connection, this.adapterId, fileName).then(file => {
                        try {
                            const newTs =
                                typeof file === 'string'
                                    ? (JSON.parse(file) as Project).___settings.ts
                                    : (JSON.parse(file.file) as Project).___settings.ts;
                            const oldTs = store.getState().visProject.___settings.ts;
                            if (newTs === oldTs) {
                                return;
                            }
                            const tsInt = parseInt((newTs || '0').split('.')[0], 10);
                            if (tsInt < parseInt((oldTs || '0').split('.')[0], 10)) {
                                // ignore older files
                                return;
                            }
                        } catch (e) {
                            console.warn(`Cannot parse project file "${fileName}": ${e as Error}`);
                        }

                        this.setState({ showProjectUpdateDialog: true });
                    });
                }, 500);
            }
        }
    };

    fixProject(project: Project): void {
        project.___settings ||= {} as Project['___settings'];
        project.___settings.folders ||= [];
        project.___settings.openedViews ||= [];

        // fix project
        Object.keys(project).forEach(view => {
            if (view === '___settings') {
                // rename all "set" to "widgetSet" in a marketplace
                project.___settings.marketplace?.forEach(group => {
                    group.widget?.forEach(widget => {
                        if (widget.set) {
                            widget.widgetSet = widget.set;
                            delete widget.set;
                        }
                    });
                });

                return;
            }
            if (!project[view]) {
                delete project[view];
                return;
            }
            project[view].settings ||= {};
            project[view].settings.style ||= {};
            project[view].widgets ||= {};
            if (project[view].widgets) {
                (Object.keys(project[view].widgets) as AnyWidgetId[]).forEach(wid => {
                    const widget = project[view].widgets[wid];
                    if (!widget) {
                        delete project[view].widgets[wid];
                        return;
                    }
                    widget.data ||= {};
                    widget.style ||= {};

                    if (widget.data.members && !Array.isArray(widget.data.members)) {
                        widget.data.members = [];
                    }

                    // delete box-sizing as it is always 'border-box' now
                    delete widget.style['box-sizing'];

                    // collect all attributes with bindings
                    if (!widget.data.bindings && !Array.isArray(widget.data.bindings)) {
                        widget.data.bindings = [];
                        Object.keys(widget.data).forEach(attr => {
                            if (
                                attr === 'bindings' ||
                                !widget.data[attr] ||
                                attr.startsWith('g_') ||
                                typeof widget.data[attr] !== 'string'
                            ) {
                                return;
                            }

                            // Process bindings in data attributes
                            const OIDs = extractBinding(widget.data[attr]);
                            if (OIDs) {
                                widget.data.bindings?.push(attr);
                            }
                        });
                    }
                    if (!widget.style.bindings && !Array.isArray(widget.style.bindings)) {
                        widget.style.bindings = [];
                        (Object.keys(widget.style) as (keyof typeof widget.style)[]).forEach(attr => {
                            if (
                                attr === 'bindings' ||
                                !widget.style[attr] ||
                                attr.startsWith('g_') ||
                                typeof widget.data[attr] !== 'string'
                            ) {
                                return;
                            }

                            // Process bindings in data attributes
                            const OIDs = extractBinding(widget.style[attr].toString());
                            if (OIDs) {
                                widget.style.bindings?.push(attr);
                            }
                        });
                    }

                    widget.data.members?.forEach(
                        (_wid, i) => (widget.data.members![i] = _wid.replace(/\s/g, '_') as AnyWidgetId),
                    );

                    if (wid.includes(' ')) {
                        const newWid: SingleWidgetId = wid.replace(/\s/g, '_') as SingleWidgetId;
                        delete project[view].widgets[wid];
                        project[view].widgets[newWid] = widget;
                    }

                    if (!this.state.runtime && this.getNewWidgetId && this.getNewGroupId) {
                        // If the widget is not unique, change its name (only in editor mode)
                        if (Object.keys(project).find(v => v !== view && project[v].widgets?.[wid])) {
                            const _newWid: AnyWidgetId =
                                wid[0] === 'g' ? this.getNewGroupId(project) : this.getNewWidgetId(project);
                            console.log(`Rename widget ${wid} to ${_newWid}`);
                            delete project[view].widgets[wid];
                            project[view].widgets[_newWid as SingleWidgetId] = widget;
                        }
                    }

                    // fix Groups
                    if (widget.tpl === '_tplGroup' && widget.data.attrCount !== undefined) {
                        widget.data.members ||= [];
                        // replace attrNameX with attrName_groupAttrX and attrTypeX with attrType_groupAttrX
                        for (let i = 1; i <= widget.data.attrCount; i++) {
                            const attrName = widget.data[`attrName${i}`];
                            const attrType = widget.data[`attrType${i}`];
                            widget.data[`attrName_groupAttr${i}`] = attrName || `groupAttr${i}`;
                            widget.data[`attrType_groupAttr${i}`] = attrType || '';
                            delete widget.data[`attrName${i}`];
                            delete widget.data[`attrType${i}`];
                        }
                        delete widget.data.attrCount;
                    }
                });
            }
        });
    }

    static findViewWithNearestResolution(project: Project, resultRequired?: boolean): string | null | undefined {
        const w = window.innerWidth;
        const h = window.innerHeight;

        let result = null;
        const views: string[] = [];
        let difference = 10000;

        // First, find all with the best fitting width
        if (project) {
            Object.keys(project).forEach(view => {
                if (view === '___settings') {
                    return;
                }
                if (
                    project[view].settings?.useAsDefault &&
                    // If difference less than 20%
                    Math.abs((project[view].settings.sizex || 0) - w) / (project[view].settings.sizex || 1) < 0.2
                ) {
                    views.push(view);
                }
            });
        }

        for (let i = 0; i < views.length; i++) {
            if (Math.abs((project[views[i]].settings.sizey || 0) - h) < difference) {
                result = views[i];
                difference = Math.abs((project[views[i]].settings.sizey || 0) - h);
            }
        }

        // try to find by ratio
        if (!result) {
            const ratio = w / h;
            difference = 10000;

            if (project) {
                Object.keys(project).forEach(view => {
                    if (view === '___settings') {
                        return;
                    }
                    const sizeX = parseInt(project[view].settings?.sizex?.toString() || '0', 10);
                    const sizeY = parseInt(project[view].settings?.sizey?.toString() || '0', 10);
                    if (
                        project[view].settings?.useAsDefault &&
                        // If difference less than 20%
                        sizeY &&
                        Math.abs(ratio - sizeX / sizeY) < difference
                    ) {
                        result = view;
                        difference = Math.abs(ratio - sizeX / sizeY);
                    }
                });
            }
        }
        if (!result && resultRequired && project) {
            // try to find view with useAsDefault
            result = Object.keys(project).find(view => !view.startsWith('__') && project[view].settings?.useAsDefault);
        }
        if (!result && resultRequired) {
            // take first view
            return (project && Object.keys(project).find(view => !view.startsWith('__'))) || '';
        }

        return result;
    }

    /**
     * The project the page is opened for: `?<project>` of the URL, else the one opened last, else `main`
     */
    static getProjectNameOfPage(): string {
        let projectName = window.location.search.replace('?', '');
        if (projectName) {
            projectName = decodeURIComponent(projectName.split('&')[0]).split('/')[0];
            if (projectName.includes('=')) {
                projectName = '';
            }
        }
        return projectName || window.localStorage.getItem('projectName') || 'main';
    }

    /**
     * The widget the editor is opened for: `edit.html?<project>&widget=<id>#<view>`, like the links of admin to where
     * a state is used. It is taken off the address, so it is selected once and not again whenever the project loads.
     */
    static takeWidgetOfPage(): string | null {
        const match = window.location.search.match(/[?&]widget=([^&]*)/);
        if (!match) {
            return null;
        }
        const search = window.location.search.replace(match[0], '').replace(/^&/, '?');
        try {
            window.history.replaceState(
                window.history.state,
                '',
                `${window.location.pathname}${search}${window.location.hash}`,
            );
        } catch {
            // a sandboxed frame may not change the history
        }
        try {
            return decodeURIComponent(match[1]);
        } catch {
            return match[1];
        }
    }

    /**
     * Ask for the files of the project of this page while the page still starts.
     *
     * Over HTTP they do not need the socket (see readProjectFiles), so they can travel while the socket connects
     * instead of after it. Whatever is not taken over by `loadProject` is simply not used.
     *
     * @param adapterId - the storage of the projects, like `vis-2.0`
     */
    static prefetchProjectFiles(adapterId: string): void {
        const projectName = Runtime.getProjectNameOfPage();
        prefetchFileOverHttp(adapterId, `${projectName}/vis-views.json`);
        prefetchFileOverHttp(adapterId, 'vis-common-user.css');
        prefetchFileOverHttp(adapterId, `${projectName}/vis-user.css`);
    }

    /**
     * Ask for the files of a project: the project itself and the two style sheets it is shown with.
     *
     * The style sheets used to be read by the engine only once the widgets were there, so the first frame of a
     * view came without them.
     *
     * @param projectName - name of the project
     * @returns The three files on their way
     */
    readProjectFiles(projectName: string): ProjectFiles {
        // Over HTTP first, see readFileOverHttp. Whatever it does not deliver is asked of the socket - also a 404:
        // a reverse proxy in front of the web adapter may not pass the file storage, and a project taken for
        // missing would bring up the project dialog.
        //
        // What comes over HTTP may be old, though: with "cache" in its settings the web adapter keeps every file it
        // served in RAM and hands out that first version for good - a `?query` does not get past it either. A
        // project saved since then came back as it was, so the editor seemed not to save, and the runtime showed
        // a page long gone. So the answer is held against the size the file storage knows, and a file whose size
        // differs is read from the socket.
        const listings = new Map<string, Promise<ioBroker.ReadDirResult[] | null>>();
        const sizeInStorage = (fileName: string): Promise<number | null> => {
            const pos = fileName.lastIndexOf('/');
            const dir = pos === -1 ? '' : fileName.substring(0, pos);
            let listing = listings.get(dir);
            if (!listing) {
                listing = this.socket.readDir(this.adapterId, dir).catch((): null => null);
                listings.set(dir, listing);
            }
            return listing.then(
                entries => entries?.find(entry => entry.file === fileName.substring(pos + 1))?.stats?.size ?? null,
            );
        };
        const read = (fileName: string): Promise<string> =>
            readFileOverHttp(this.adapterId, fileName)
                .catch((): null => null)
                .then(async data => {
                    if (data !== null) {
                        const size = await sizeInStorage(fileName);
                        // no size to compare with: the HTTP answer is all there is to go by
                        if (size === null || size === new TextEncoder().encode(data).length) {
                            return data;
                        }
                    }
                    const file = await readFile(this.socket, this.adapterId, fileName);
                    return typeof file === 'object' ? file.file : file;
                });
        const files: ProjectFiles = {
            projectName,
            project: read(`${projectName}/vis-views.json`),
            commonCss: read('vis-common-user.css').catch(() => null),
            userCss: read(`${projectName}/vis-user.css`).catch(() => null),
        };
        // whoever takes the files over handles the error; a prefetch that nobody takes must not end up unhandled
        files.project.catch(() => {});
        return files;
    }

    /**
     * Start reading a project before `loadProject` is called for it - it is the biggest answer of the whole start
     *
     * @param projectName - name of the project that will be loaded next
     */
    prefetchProject(projectName: string): void {
        this.prefetchedProject = this.readProjectFiles(projectName);
    }

    loadProject = async (projectName: string): Promise<void> => {
        let fileStr: string;
        this.setLoadingText?.('Load project file...');
        // a prefetch is only good once: later calls come because the files have changed
        const files =
            this.prefetchedProject?.projectName === projectName
                ? this.prefetchedProject
                : this.readProjectFiles(projectName);
        this.prefetchedProject = null;
        try {
            fileStr = await files.project;
        } catch (err) {
            console.warn(`Cannot read project file "${projectName}/vis-views.json": ${err as Error}`);
            fileStr = '{}';
        }
        this.setLoadingText?.(null);

        if (!fileStr || fileStr === '{}') {
            // read if show projects dialog allowed
            const obj = await this.socket.getObject(`system.adapter.${this.adapterName}.${this.instance}`);
            if (this.state.runtime && obj?.native.doNotShowProjectDialog) {
                this.setState({ projectDoesNotExist: true });
            } else {
                if (!this.state.projects) {
                    await this.refreshProjects();
                }
                // show project dialog
                this.setState({ showProjectsDialog: true });
            }
            return;
        }

        fileStr = fileStr.toString();

        if (!this.state.runtime) {
            // remember the last loaded project file
            this.lastProjectJSONfile = fileStr;
        }

        let project: Project;
        try {
            project = JSON.parse(fileStr);
        } catch {
            window.alert('Cannot parse project file!');
            project = {
                'Cannot parse project file!': {
                    widgets: {},
                },
            } as unknown as Project;
        }

        this.fixProject(project);

        // take selected view from hash
        const currentPath = VisEngine.getCurrentPath();
        let selectedView = currentPath.view;
        if (!selectedView || !project[selectedView]) {
            if (this.state.runtime) {
                selectedView = Runtime.findViewWithNearestResolution(project, true) || '';
            } else {
                // take from local storage
                if (Object.keys(project).includes(window.localStorage.getItem('selectedView') || '')) {
                    selectedView = window.localStorage.getItem('selectedView') || '';
                }
                // take first view
                if (!selectedView || !project[selectedView]) {
                    selectedView = Object.keys(project).find(view => !view.startsWith('__')) || '';
                }
            }
        }

        // a view that is gone has no tab, and a view has one tab: a project in which "Show all views" had listed
        // the open views a second time (until 2.20.11) gave two tabs the same key, and the editor ended in
        // "Maximum update depth exceeded" on every load
        project.___settings.openedViews = project.___settings.openedViews.filter(
            (view, index, list) => !!project[view] && list.indexOf(view) === index,
        );

        if (!project.___settings.openedViews.length) {
            const view = Object.keys(project).find(_view => _view !== '___settings');
            if (view) {
                project.___settings.openedViews[0] = view;
            }
        }

        // check that selectedView and openedViews exist
        if (!project[selectedView]) {
            selectedView = project.___settings.openedViews[0] || '';
            window.localStorage.setItem('selectedView', selectedView);
        } else if (
            project.___settings.openedViews &&
            !project.___settings.openedViews.includes(selectedView) &&
            !this.state.runtime &&
            // a view named in the address gets a tab, as on a change of the address (see changeView)
            selectedView !== currentPath.view
        ) {
            selectedView = project.___settings.openedViews[0];
            window.localStorage.setItem('selectedView', selectedView);
        }

        applyTitleAndIcon(project.___settings.title, project.___settings.favicon, {
            projectName,
            instance: this.instance,
            adapterName: this.adapterName,
            themeType: this.state.themeType,
        });

        window.localStorage.setItem('projectName', projectName);

        if (
            this.subscribedProject &&
            (this.subscribedProject !== projectName || project.___settings.reloadOnEdit === false)
        ) {
            this.socket.unsubscribeFiles(this.adapterId, `${this.subscribedProject}/*`, this.onProjectChange);
            this.subscribedProject = null;
        }

        // copy multi-views to corresponding views
        syncMultipleWidgets(project);

        if (this.state.runtime) {
            if (project.___settings.reloadOnEdit !== false) {
                this.subscribedProject = projectName;
                // subscribe on changes
                await this.socket.subscribeFiles(this.adapterId, `${projectName}/*`, this.onProjectChange);
            }

            // set overflow mode in runtime mode
            window.document.body.style.overflow = project.___settings?.bodyOverflow || 'auto';
        } else {
            this.subscribedProject = projectName;
            // subscribe on changes
            await this.socket.subscribeFiles(this.adapterId, `${projectName}/*`, this.onProjectChange);
        }

        store.dispatch(updateProject(project));

        if (this.state.runtime && this.socket.isConnected()) {
            // The React widget sets depend on the project only, not on the vis-1 sets in widgets.html that the
            // engine loads first. So they load side by side, instead of one after the other - see onWidgetsLoaded.
            // The sets of the first view come first, the others follow while it is already shown.
            // The editor waits: it loads every set and may change the project on the way.
            VisWidgetsCatalog.onCatalogExtended = () =>
                this.setState({ incompatibleSets: Runtime.getUnacknowledgedSets() });
            void VisWidgetsCatalog.collectRxInformation(this.socket, store.getState().visProject, undefined, [
                selectedView,
            ]).then(() =>
                // a view of React widgets does not wait for widgets.html, see the constructor of VisEngine
                this.setState({
                    widgetsLoaded: Runtime.WIDGETS_LOADING_STEP_ALL_LOADED,
                    incompatibleSets: Runtime.getUnacknowledgedSets(),
                }),
            );
        }

        const [visCommonCss, visUserCss] = await Promise.all([files.commonCss, files.userCss]);

        await this.setStateAsync({
            visCommonCss,
            visUserCss,
            history: [project],
            historyCursor: 0,
            projectName,
        });

        if (!this.state.runtime) {
            // changeView selects the widgets remembered for the view
            const widget = Runtime.takeWidgetOfPage();
            if (widget && project[selectedView]?.widgets?.[widget as AnyWidgetId]) {
                window.localStorage.setItem(`${projectName}.${selectedView}.widgets`, JSON.stringify([widget]));
            }
        }

        await this.changeView(selectedView);

        // only in edit mode and only after VisMarketplace was loaded
        if (!this.state.runtime && this.checkForUpdates) {
            // check if some marketplace widgets were updated
            await this.checkForUpdates();
        }
    };

    orientationChange = (): void => {
        if (this.resolutionTimer) {
            clearTimeout(this.resolutionTimer);
            this.resolutionTimer = null;
        }
        if (!this.state.editMode) {
            this.resolutionTimer = setTimeout(async () => {
                this.resolutionTimer = null;
                const project = store.getState().visProject;
                // Only the views that offer themselves for a resolution take part in this game. Every other
                // view was opened deliberately - by its URL, by the navigation or by a widget - and a resize
                // must not throw the user out of it. On a phone a resize happens on every scroll, as the
                // address bar appears and disappears.
                if (!project[this.state.selectedView]?.settings?.useAsDefault) {
                    return;
                }
                const view = Runtime.findViewWithNearestResolution(project);
                if (view && view !== this.state.selectedView) {
                    await this.changeView(view);
                }
            }, 200);
        }
    };

    // this function is required here if the project not defined
    refreshProjects = async (reloadCurrentProject?: boolean): Promise<void> => {
        let projects: ioBroker.ReadDirResult[];

        let failed = false;
        try {
            projects = await this.socket.readDir(this.adapterId, '');
        } catch (e) {
            console.warn(`Cannot read the list of projects: ${e as Error}`);
            projects = [];
            failed = true;
        }

        // a read that failed is no answer: a list that is there stays, instead of turning into "no projects at
        // all", which offers to create the first one
        if (!failed || !this.state.projects) {
            await this.setStateAsync({
                projects: projects.filter(dir => dir.isDir).map(dir => dir.file),
                createFirstProjectDialog: !projects.length,
            });
        }
        if (reloadCurrentProject) {
            await this.loadProject(this.state.projectName);
        }
    };

    onVisChanged(): void {
        this.setState({
            messageDialog: {
                text: I18n.t('Detected new version of vis files. Reloading in 2 seconds...'),
                title: I18n.t('Reloading'),
                ok: I18n.t('Reload now'),
                callback: () => {
                    if (!this.state.runtime && this.changeTimer) {
                        this.needRestart = true;
                    } else {
                        setTimeout(() => window.location.reload(), 2000);
                    }
                },
            },
        });
        if (!this.state.runtime && this.changeTimer) {
            this.needRestart = true;
        } else {
            setTimeout(() => window.location.reload(), 2000);
        }
    }

    onWidgetSetsChanged = (id: string, state: ioBroker.State | null | undefined): void => {
        if (state && this.lastUploadedState && state.val !== this.lastUploadedState) {
            this.lastUploadedState = state.val;
            this.onVisChanged();
        }
    };

    async onConnectionReady(): Promise<void> {
        // preload all widgets first
        if (this.state.widgetsLoaded === Runtime.WIDGETS_LOADING_STEP_HTML_LOADED) {
            await VisWidgetsCatalog.collectRxInformation(this.socket, store.getState().visProject, this.changeProject);
            await this.setStateAsync({ widgetsLoaded: Runtime.WIDGETS_LOADING_STEP_ALL_LOADED });
        }

        const projectName = Runtime.getProjectNameOfPage();

        // None of the requests below waits for another one. They used to go out one after the other - a dozen
        // round trips before the project was even asked for, which is what a remote connection pays most for.
        this.prefetchProject(projectName);

        const uploadedId = `${this.adapterName}.${this.instance}.info.uploaded`;
        const [currentUser, groups, uploadedState] = await Promise.all([
            // getCurrentUser gives just the name, like "admin"
            this.socket.getCurrentUser().then(userName => this.socket.getObject(`system.user.${userName || 'admin'}`)),
            this.socket.getGroups(),
            this.socket
                .subscribeState(uploadedId, this.onWidgetSetsChanged)
                .then(() => this.socket.getState(uploadedId)),
            registerStandardWords(I18n.getLanguage()),
        ]);

        const name =
            typeof currentUser?.common.name === 'object'
                ? currentUser.common.name[I18n.getLanguage()] || currentUser.common.name.en
                : currentUser?.common.name || 'admin';

        store.dispatch(updateActiveUser(name));

        const userGroups: Record<ioBroker.ObjectIDs.Group, ioBroker.GroupObject> = {};
        groups.forEach(group => (userGroups[group._id] = group));

        await this.setStateAsync({
            currentUser,
            userGroups,
            selectedView: '',
            splitSizes: safeParseLS<[number, number, number]>('Vis.splitSizes', [20, 60, 20]),
        });

        if (uploadedState && uploadedState.val !== this.lastUploadedState) {
            if (this.lastUploadedState) {
                this.onVisChanged();
            } else {
                this.lastUploadedState = uploadedState.val;
            }
        }

        let projects = this.state.projects;
        if (!this.state.runtime) {
            await this.refreshProjects();
            projects = null;
        }

        if (!projects || projects.includes(projectName)) {
            await this.loadProject(projectName);
        } else {
            // read if show projects dialog allowed
            const obj =
                this.state.runtime &&
                (await this.socket.getObject(`system.adapter.${this.adapterName}.${this.instance}`));
            if (this.state.runtime && obj?.native.doNotShowProjectDialog) {
                this.setState({ projectDoesNotExist: true });
            } else {
                if (!projects) {
                    await this.refreshProjects();
                }
                // show project dialog
                this.setState({ showProjectsDialog: true });
            }
        }
    }

    changeView = async (selectedView: string): Promise<void> => {
        if (selectedView === this.state.selectedView) {
            // inform about inView navigation
            if (this.state.runtime || !this.state.editMode) {
                const currentPath = VisEngine.getCurrentPath();
                const newHash = VisEngine.buildPath(currentPath.view, currentPath.path);
                window.vis.lastChangedView = this.state.projectName
                    ? `${this.state.projectName}/${newHash.replace(/^#/, '')}`
                    : newHash.replace(/^#/, '');
                void window.vis.conn.sendCommand(window.vis.instance, 'changedView', window.vis.lastChangedView);
            }
            return;
        }
        const newState: Partial<RuntimeState> = {
            selectedView,
        };

        const selectedWidgets: AnyWidgetId[] = safeParseLS<AnyWidgetId[]>(
            `${this.state.projectName}.${selectedView}.widgets`,
            [],
        );

        // Check that all selectedWidgets exist.
        // splice() returns the REMOVED entries, so the result must not be assigned back to selectedWidgets,
        // otherwise the selection ends up being exactly the widget that does not exist anymore.
        for (let i = selectedWidgets.length - 1; i >= 0; i--) {
            if (!store.getState().visProject[selectedView]?.widgets?.[selectedWidgets[i]]) {
                selectedWidgets.splice(i, 1);
            }
        }
        newState.selectedWidgets = selectedWidgets;

        // no view is open at all, which is what closing the last tab leaves: nothing to add to the tabs
        if (
            selectedView &&
            !this.state.runtime &&
            !store.getState().visProject.___settings.openedViews.includes(selectedView) &&
            this.changeProject
        ) {
            const project = JSON.parse(JSON.stringify(store.getState().visProject));
            project.___settings.openedViews.push(selectedView);
            await this.changeProject(project, true);
        }

        if ((this.state.runtime || !this.state.editMode) && window.vis) {
            const currentPath = VisEngine.getCurrentPath();
            const newHash = VisEngine.buildPath(currentPath.view, currentPath.path);

            window.vis.lastChangedView = this.state.projectName
                ? `${this.state.projectName}/${newHash.replace(/^#/, '')}`
                : newHash.replace(/^#/, '');
            void window.vis.conn.sendCommand(window.vis.instance, 'changedView', window.vis.lastChangedView);

            // inform the legacy widgets
            (window.jQuery as any)?.(window).trigger('viewChanged', selectedView);
        }

        // disable group edit if view changed
        if (this.state.selectedGroup) {
            newState.selectedGroup = null;
        }

        window.localStorage.setItem('selectedView', selectedView);

        const currentPath = VisEngine.getCurrentPath();
        const newPath = VisEngine.buildPath(selectedView, currentPath.path);

        // without a navigation: Safari would load the whole page again (#743)
        setLocationHash(newPath);

        await this.setStateAsync(newState);
        // the time until going back counts from the view that is open now
        this.idleView.restart();
    };

    showAlert(message: string, type: 'error' | 'warning' | 'info' | 'success'): void {
        if (type !== 'error' && type !== 'warning' && type !== 'info' && type !== 'success') {
            type = 'info';
        }

        this.setState({
            alert: true,
            alertType: type,
            alertMessage: message,
        });
    }

    renderAlertDialog = (): React.JSX.Element => (
        <Snackbar
            key="__snackbar_134__"
            style={
                this.state.alertType === 'error'
                    ? { backgroundColor: '#f44336' }
                    : this.state.alertType === 'success'
                      ? { backgroundColor: '#4caf50' }
                      : undefined
            }
            open={this.state.alert}
            autoHideDuration={6000}
            onClick={() => this.setState({ alert: false })}
            onClose={(e, reason) => {
                if (reason === 'clickaway') {
                    return;
                }
                this.setState({ alert: false });
            }}
            message={this.state.alertMessage}
        />
    );

    /** Key under which the acknowledgement of the incompatible widget sets is remembered */
    static INCOMPATIBLE_SETS_ACK = 'Vis.incompatibleSetsAck';

    /**
     * Widget sets that were skipped and that the user has not acknowledged yet
     *
     * The acknowledgement is remembered by the names of the sets, so the dialog stays away on every further load
     * but comes back as soon as another widget set is affected.
     */
    static getUnacknowledgedSets(): IncompatibleWidgetSet[] {
        const sets = VisWidgetsCatalog.incompatibleSets;
        if (!sets.length) {
            return [];
        }
        const acknowledged = window.localStorage.getItem(Runtime.INCOMPATIBLE_SETS_ACK);
        return acknowledged === Runtime.getSetsKey(sets) ? [] : sets;
    }

    /**
     * Identity of a list of widget sets, independent of the order they were loaded in
     *
     * @param sets - the skipped widget sets
     * @returns The adapter names, sorted and joined
     */
    static getSetsKey(sets: IncompatibleWidgetSet[]): string {
        return sets
            .map(set => set.adapter)
            .sort()
            .join(',');
    }

    async onWidgetsLoaded(): Promise<void> {
        if (this.state.widgetsLoaded === Runtime.WIDGETS_LOADING_STEP_ALL_LOADED) {
            // the runtime showed the view already, see loadProject - a lost connection now must not take it away
            return;
        }
        let widgetsLoaded = Runtime.WIDGETS_LOADING_STEP_HTML_LOADED;
        if (this.socket.isConnected()) {
            await VisWidgetsCatalog.collectRxInformation(this.socket, store.getState().visProject, this.changeProject);
            widgetsLoaded = Runtime.WIDGETS_LOADING_STEP_ALL_LOADED;
        }
        this.setState({ widgetsLoaded, incompatibleSets: Runtime.getUnacknowledgedSets() });
    }

    acknowledgeIncompatibleSets(): void {
        window.localStorage.setItem(
            Runtime.INCOMPATIBLE_SETS_ACK,
            Runtime.getSetsKey(VisWidgetsCatalog.incompatibleSets),
        );
        this.setState({ incompatibleSets: [] });
    }

    addProject = async (projectName: string, doNotLoad?: boolean): Promise<void> => {
        try {
            const project: Project = {
                ___settings: {
                    folders: [],
                    openedViews: [],
                },
                default: {
                    name: 'Default',
                    // a new view uses the grid layout with sections
                    settings: getNewViewSettings(),
                    widgets: {},
                    activeWidgets: {},
                },
            } as unknown as Project;
            await this.socket.writeFile64(this.adapterId, `${projectName}/vis-views.json`, JSON.stringify(project));
            await this.socket.writeFile64(this.adapterId, `${projectName}/vis-user.css`, '');
            if (!doNotLoad) {
                await this.refreshProjects();
                await this.loadProject(projectName);
                // close dialog
                this.setState({ projectsDialog: false });
            }
        } catch (e) {
            window.alert(`Cannot create project: ${(e as Error).toString()}`);
        }
    };

    showCreateNewProjectDialog(): React.JSX.Element | null {
        if (!this.state.showNewProjectDialog) {
            return null;
        }
        return (
            <Dialog
                open={!0}
                onClose={() => this.setState({ showNewProjectDialog: false })}
            >
                <DialogTitle>{I18n.t('Create new project')}</DialogTitle>
                <DialogContent>
                    <TextField
                        variant="standard"
                        label={I18n.t('Project name')}
                        autoFocus
                        fullWidth
                        onKeyDown={async e => {
                            if (
                                e.key === 'Enter' &&
                                this.state.newProjectName &&
                                !this.state.projects?.includes(this.state.newProjectName)
                            ) {
                                await this.addProject(this.state.newProjectName);
                                window.location.href = `edit.html?${this.state.newProjectName}`;
                            }
                        }}
                        value={this.state.newProjectName}
                        onChange={e => this.setState({ newProjectName: e.target.value })}
                        margin="dense"
                    />
                </DialogContent>
                <DialogActions>
                    <Button
                        id="create_new_project_ok_buton"
                        variant="contained"
                        // default
                        color="primary"
                        disabled={
                            !this.state.newProjectName || !!this.state.projects?.includes(this.state.newProjectName)
                        }
                        onClick={async () => {
                            await this.addProject(this.state.newProjectName, true);
                            window.location.href = `edit.html?${this.state.newProjectName}`;
                        }}
                        startIcon={<IconAdd />}
                    >
                        {I18n.t('Create')}
                    </Button>
                    <Button
                        variant="contained"
                        // default
                        color="grey"
                        onClick={() => this.setState({ showNewProjectDialog: false })}
                        startIcon={<IconClose />}
                    >
                        {I18n.t('Cancel')}
                    </Button>
                </DialogActions>
            </Dialog>
        );
    }

    showSmallProjectsDialog(): React.JSX.Element {
        return (
            <Dialog
                open={!0}
                maxWidth="sm"
                onClose={() => {
                    /* do nothing */
                }}
            >
                <DialogTitle>
                    <img
                        src={this.props.runtime ? './favicon.ico' : './faviconEdit.ico'}
                        alt="vis-2"
                        style={{ width: 24, marginRight: 10, marginTop: 4 }}
                    />
                    {!this.state.projects?.length
                        ? I18n.t('Create or import new "vis-2" project')
                        : I18n.t('Select vis-2 project')}
                </DialogTitle>
                <DialogContent>
                    {!this.state.projects ? (
                        <LinearProgress />
                    ) : (
                        <Paper>
                            {!this.state.projects.length ? (
                                <div style={{ width: '100%', fontSize: 20, padding: 10 }}>
                                    {I18n.t('welcome_message')}
                                </div>
                            ) : null}
                            <MenuList>
                                {this.state.projects.map(project => (
                                    <ListItemButton
                                        key={project}
                                        onClick={() => (window.location.href = `?${project}`)}
                                    >
                                        <ListItemIcon>
                                            <IconDocument />
                                        </ListItemIcon>
                                        <ListItemText>{project}</ListItemText>
                                    </ListItemButton>
                                ))}
                                <ListItemButton
                                    id="create_new_project"
                                    onClick={() =>
                                        this.setState({
                                            showNewProjectDialog: true,
                                            newProjectName: this.state.projects?.length ? '' : 'main',
                                        })
                                    }
                                    style={{ backgroundColor: '#112233', color: '#ffffff' }}
                                >
                                    <ListItemIcon>
                                        <IconAdd />
                                    </ListItemIcon>
                                    <ListItemText>{I18n.t('Create new project')}</ListItemText>
                                </ListItemButton>
                                {this.renderImportProjectDialog ? (
                                    <ListItemButton
                                        onClick={() => this.setState({ showImportDialog: true })}
                                        style={{ backgroundColor: '#112233', color: '#4b9ed3' }}
                                    >
                                        <ListItemIcon>
                                            <IconUpload fontSize="inherit" />
                                        </ListItemIcon>
                                        <ListItemText>{I18n.t('Import project')}</ListItemText>
                                    </ListItemButton>
                                ) : null}
                            </MenuList>
                        </Paper>
                    )}
                </DialogContent>
                {this.showCreateNewProjectDialog()}
                {this.renderImportProjectDialog ? this.renderImportProjectDialog() : null}
                {this.renderAlertDialog()}
            </Dialog>
        );
    }

    renderProjectDoesNotExist(): React.JSX.Element {
        return (
            <div
                style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    right: 0,
                    bottom: 0,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: 36,
                    color: '#982828',
                }}
            >
                {I18n.t('Project "%s" does not exist', this.state.projectName)}
            </div>
        );
    }

    getVisEngine(): React.JSX.Element {
        if (!this.state.runtime && this.state.projectDoesNotExist) {
            return this.renderProjectDoesNotExist();
        }

        if (!this.state.runtime && this.state.showProjectsDialog) {
            return this.showSmallProjectsDialog();
        }

        const { visProject, activeUser } = store.getState();

        if (
            !hasProjectAccess({
                editMode: this.state.editMode,
                project: visProject,
                user: activeUser,
            }) ||
            !hasViewAccess({
                editMode: this.state.editMode,
                project: visProject,
                user: activeUser,
                view: this.state.selectedView,
            })
        ) {
            console.warn(
                `User "${activeUser}" has no permissions for ${this.state.editMode ? 'edit mode' : 'runtime'} of project "${this.state.projectName}" with view "${this.state.selectedView}"`,
            );
            if (this.state.projects) {
                return this.showSmallProjectsDialog();
            }

            void this.refreshProjects().then(() => {
                this.setState({ showProjectsDialog: true });
            });
            return <div />;
        }

        return (
            <VisEngine
                key={this.state.projectName}
                widgetsLoaded={this.state.widgetsLoaded}
                activeView={this.state.selectedView || ''}
                editMode={!this.state.runtime && this.state.editMode}
                runtime={this.state.runtime}
                socket={this.socket}
                visCommonCss={this.state.visCommonCss || ''}
                visUserCss={this.state.visUserCss || ''}
                lang={this.socket.systemLang}
                adapterName={this.adapterName}
                instance={this.instance}
                selectedWidgets={this.state.selectedWidgets}
                setSelectedWidgets={this.setSelectedWidgets}
                onLoaded={() => this.onWidgetsLoaded()}
                selectedGroup={this.state.selectedGroup}
                setSelectedGroup={this.setSelectedGroup}
                selectedSection={
                    // `selectedSection &&` rather than `?.`: with the last view closed there is no view
                    // either, and `undefined === undefined` used to be taken for a section of this view
                    this.state.selectedSection && this.state.selectedSection.view === this.state.selectedView
                        ? this.state.selectedSection.id
                        : null
                }
                setSelectedSection={this.setSelectedSection}
                duplicateSection={this.duplicateSection}
                onWidgetsChanged={this.onWidgetsChanged}
                projectName={this.state.projectName}
                lockDragging={this.state.lockDragging}
                disableInteraction={this.state.disableInteraction}
                widgetHint={this.state.widgetHint}
                onFontsUpdate={this.state.runtime ? undefined : (fonts: string[]) => this.onFontsUpdate?.(fonts)}
                registerEditorCallback={this.state.runtime ? undefined : this.registerCallback}
                themeType={this.state.themeType}
                themeName={this.state.themeName}
                theme={this.state.theme}
                adapterId={this.adapterId}
                editModeComponentStyle={styles.editModeComponentStyle}
                onIgnoreMouseEvents={this.onIgnoreMouseEvents}
                setLoadingText={this.setLoadingText}
                onConfirmDialog={(
                    message: string,
                    title: string,
                    icon: string,
                    width: number,
                    callback: (isYes: boolean) => void,
                ) =>
                    this.showConfirmDialog?.({
                        message,
                        title,
                        icon,
                        width,
                        callback,
                    })
                }
                onShowCode={(code: string, title: string, mode: string) => this.showCodeDialog?.({ code, title, mode })}
                currentUser={this.state.currentUser}
                userGroups={this.state.userGroups}
                renderAlertDialog={this.renderAlertDialog}
                showLegacyFileSelector={this.showLegacyFileSelector}
                toggleTheme={(newThemeName: ThemeName) => this.toggleTheme(newThemeName)}
                askAboutInclude={this.askAboutInclude}
                changeProject={this.changeProject}
            />
        );
    }

    renderLoader(): React.JSX.Element | null {
        // the loader hides the logo by itself, but still shows the configured background
        return (
            <Loader
                themeType={this.state.themeType}
                backgroundColor={window.loadingBackgroundColor}
                backgroundImage={window.loadingBackgroundImage}
            />
        );
    }

    render(): React.JSX.Element {
        return (
            <StyledEngineProvider injectFirst>
                <ThemeProvider theme={this.state.theme}>
                    <ScrollbarStyles theme={this.state.theme} />
                    {!this.state.loaded || !store.getState().visProject.___settings
                        ? this.renderLoader()
                        : this.getVisEngine()}
                    {this.state.projectDoesNotExist ? this.renderProjectDoesNotExist() : null}
                    {this.state.showProjectsDialog ? this.showSmallProjectsDialog() : null}
                </ThemeProvider>
            </StyledEngineProvider>
        );
    }
}
