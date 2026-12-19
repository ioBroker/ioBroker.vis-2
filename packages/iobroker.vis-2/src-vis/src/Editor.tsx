import React, { useRef } from 'react';
import { ThemeProvider, StyledEngineProvider, type SxProps } from '@mui/material/styles';
import {
    DndContext,
    MouseSensor,
    TouchSensor,
    useDroppable,
    useSensor,
    useSensors,
    type DragEndEvent,
    type DragStartEvent,
} from '@dnd-kit/core';
import ReactSplit, { SplitDirection } from '@devbookhq/splitter';

import {
    IconButton,
    Paper,
    Popper,
    Tabs,
    Tooltip,
    LinearProgress,
    Button,
    Dialog,
    DialogTitle,
    DialogActions,
    DialogContent,
    DialogContentText,
    Box,
} from '@mui/material';

import {
    Add as AddIcon,
    Close as CloseIcon,
    Code as CodeIcon,
    CodeOff as CodeOffIcon,
    Palette as IconPalette,
    ListAlt as IconAttributes,
    ClearAll as ClearAllIcon,
    Layers,
    AutoAwesome as AiIcon,
    PushPin as PinIcon,
    PushPinOutlined as PinOutlinedIcon,
} from '@mui/icons-material';

import {
    IconPlayPause,
    I18n,
    Utils,
    Confirm as ConfirmDialog,
    Message as MessageDialog,
    SelectFile as SelectFileDialog,
    Icon,
    ScrollbarStyles,
    type IobTheme,
} from '@iobroker/gui-components';

import type {
    AnyWidgetId,
    GroupData,
    GroupWidget,
    GroupWidgetId,
    MarketplaceWidgetRevision,
    Project,
    RxWidgetInfoGroup,
    SingleWidget,
    SingleWidgetId,
    ViewSection,
    ViewSettings,
    Widget,
    WidgetData,
    WidgetStyle,
    VisTheme,
} from '@iobroker/types-vis-2';
import { recalculateFields, store, updateProject } from './Store';

/**
 * The assistant, loaded the first time it is opened.
 *
 * It is a good part of a megabyte with its tools and its chat, and most sessions of the editor never
 * ask for it - so it is not in the bundle that has to arrive before the editor can be used.
 */
const AiChatPanel = React.lazy(() => import('./AiChat/AiChatPanel'));
import {
    isGroup,
    getNewWidgetId,
    getNewGroupId,
    pasteGroup,
    unsyncMultipleWidgets,
    deepClone,
    pasteSingleWidget,
    safeParseLS,
} from './Utilities/utils';

import Attributes from './Attributes';
import Palette from './Palette';
import Toolbar from './Toolbar';
import CodeDialog from './Components/CodeDialog';
import DraggableViewTab, { ViewTabsDnd } from './Components/DraggableViewTabs';
import CreateFirstProjectDialog from './Components/CreateFirstProjectDialog';
import { DndPreview } from './Utils';
import type { WidgetDragData } from './Palette/Widget';
import { rememberWidget } from './Palette/recentWidgets';
import VisWidgetsCatalog, {
    applyDefaultsOfNewFields,
    getWidgetTypes,
    parseAttributes,
    type WidgetAttributesGroupInfoStored,
    type WidgetType,
} from './Vis/visWidgetsCatalog';
import VisContextMenu from './Vis/visContextMenu';
import Runtime, { type RuntimeProps, type RuntimeState } from './Runtime';
import ImportProjectDialog from './Toolbar/ProjectsManager/ImportProjectDialog';
import { findWidgetUsages, syncMultipleWidgets } from './Vis/visUtils';
import {
    addToSection,
    copyWidgetsInto,
    findSectionOf,
    findSectionPlace,
    forgetWidgets,
    getSectionLabel,
    getSectionTransfer,
    insertSection,
    placeCopiesInSections,
    removeSection,
    type SectionPlace,
    type SectionTransfer,
} from './Utilities/viewTransfer';
import { getAdornerLayer } from './Vis/visAdornerLayer';
import { getDefaultGridSpan, getGridLayout } from './Vis/visGridLayout';
import MarketplaceDialog, { type MarketplaceDialogProps } from './Marketplace/MarketplaceDialog';
import type { VisEngineHandlers } from './Vis/visView';
import registerBasicWords from '@/Vis/Widgets/Basic/i18n';
import registerJqPlotWords from '@/Vis/Widgets/JqPlot/i18n';

import enLang from './i18n/en.json';
import deLang from './i18n/de.json';
import ruLang from './i18n/ru.json';
import ptLang from './i18n/pt.json';
import nlLang from './i18n/nl.json';
import frLang from './i18n/fr.json';
import itLang from './i18n/it.json';
import esLang from './i18n/es.json';
import plLang from './i18n/pl.json';
import ukLang from './i18n/uk.json';
import zhLang from './i18n/zh-cn.json';
import { isDevServer } from '@/Utilities/devServer';
import MissingWidgetsDialog from '@/Components/MissingWidgetsDialog';
import { isWebComponentType } from '@/Vis/WebComponents/webComponentSettings';
import { canAutoScrollDuringDrop, pointerInViewPane, type ViewDropData } from '@/Utilities/viewDrop';
import { findViewInPlaceOf } from '@/Utilities/viewRename';

/**
 * Below this width of the work area palette and attributes no longer stand in columns beside the view but
 * float over it when they are opened. The columns are at least 240 pixels each, and what is left between
 * them is too little for a view to be worked on.
 */
const NARROW_LAYOUT_WIDTH = 1200;

/**
 * Below these heights of the window the toolbar takes a narrower form than the one chosen: in its full form it
 * is well over a hundred pixels high, and on a low screen - or with the developer tools open - that is a good
 * part of what the view has.
 */
const TOOLBAR_NARROW_HEIGHT = 900;
const TOOLBAR_VERY_NARROW_HEIGHT = 700;

const TOOLBAR_FORMS: EditorState['toolbarHeight'][] = ['full', 'narrow', 'veryNarrow'];

/** The narrowest a column of the splitter gets, whatever its share says */
const COLUMN_MIN_WIDTH = 240;

/** What the canvas needs beside the view itself: the scrollbar it keeps free and the gutters of the splitter */
const CANVAS_MARGIN = 24;

const styles: Record<string, any> = {
    block: {
        // A flex column so the content area can take whatever the header and the tabs leave over. `overflow`
        // stays on `auto` as a safety net - nothing may become unreachable if a panel ever grows.
        display: 'flex',
        flexDirection: 'column',
        overflow: 'auto',
        height: '100%',
        // Horizontal only, on the 4 grid: the column fills its parent, so padding added top and bottom
        // would turn straight into a scrollbar. `boxSizing` keeps the border inside that height.
        padding: '0 12px',
        // the border has to be inside the height, as the document is on `content-box` since `CssBaseline`
        // was removed - otherwise every panel grows by 2px and the columns no longer line up
        boxSizing: 'border-box',
    },
    blockNarrow: {
        height: '100%',
    },
    blockVeryNarrow: {
        height: '100%',
    },
    canvas: {
        // The workspace is a flex column of `renderTabs()` and this - so the canvas takes the rest instead of
        // asking for a percentage of it. A `height: '100%'` here resolved against the auto-height wrapper and
        // therefore collapsed to zero, which took the drop area of `ViewDrop` with it: a widget could not be
        // dropped on a view at all. `minHeight: 0` is what lets a flex child shrink below its content.
        flex: 1,
        minHeight: 0,
    },
    menu: {
        display: 'flex',
        alignItems: 'center',
    },
    app: (theme: IobTheme): React.CSSProperties => ({
        backgroundColor: theme.palette.background.default,
        color: theme.palette.text.primary,
        // The toolbar takes the height it needs, the work area gets the rest. The columns used to guess the
        // height of the toolbar and were a few pixels too tall, which gave every column a second scrollbar
        // next to the one of its own list.
        height: '100vh',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
    }),
    tabsContainer: {
        width: '100%',
        display: 'flex',
        alignItems: 'center',
    },
    tab: {
        padding: '6px 12px',
    },
    tabButton: {
        display: 'inline-block',
        lineHeight: '36px',
        verticalAlign: 'top',
    },
    groupEditTab: (theme: VisTheme): React.CSSProperties => ({
        color: theme.palette.mode === 'dark' ? '#bad700' : '#f3bf00',
    }),
    tabsName: {
        whiteSpace: 'nowrap',
        display: 'flex',
        alignItems: 'center',
        textTransform: 'none',
    },
    viewTabs: (theme: VisTheme): SxProps => ({
        display: 'inline-block',
        ...theme.classes.viewTabs,
    }),
    viewTab: (theme: VisTheme): SxProps => ({
        padding: '6px 12px',
        ...theme.classes.viewTab,
    }),
    buttonShowAttributes: {
        position: 'absolute',
        top: 4,
        right: 0,
        zIndex: 10,
    },
    buttonShowPalette: {
        // position: 'absolute',
        // top: 4,
        // left: 0,
        // zIndex: 10,
    },
    iconBlink: {
        animationName: 'colorBlink',
        animationDuration: '1.5s',
        animationIterationCount: 'infinite',
    },
    listItemIcon: {
        width: 24,
        height: 24,
        marginRight: 8,
    },
    loadingText: (theme: VisTheme): React.CSSProperties => ({
        position: 'absolute',
        height: 50,
        backgroundColor: theme.palette.mode === 'dark' ? 'rgba(0,0,0,0.8)' : 'rgba(255,255,255,0.8)',
        color: theme.palette.mode === 'dark' ? 'white' : 'black',
        width: 320,
        zIndex: 2000,
        top: 50,
        borderRadius: '10px',
        left: 'calc(50% - 160px)',
        padding: '8px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
    }),
};

interface ViewDropProps {
    editMode: boolean;
    /** The pane the view scrolls in */
    paneRef: React.RefObject<HTMLDivElement | null>;
    children: React.JSX.Element;
}

const ViewDrop: React.FC<ViewDropProps> = props => {
    const targetRef = useRef<HTMLDivElement>(null);

    const { isOver, setNodeRef } = useDroppable({
        id: 'view',
        disabled: !props.editMode,
        // the rectangle is read when the widget is dropped, not now - the view is resized all the time
        data: {
            kind: 'view',
            getRect: () => targetRef.current?.getBoundingClientRect(),
            getPaneRect: () => props.paneRef.current?.getBoundingClientRect(),
        } satisfies ViewDropData,
    });

    return (
        <div
            ref={setNodeRef}
            style={
                isOver
                    ? {
                          borderStyle: 'dashed',
                          borderRadius: 4,
                          borderWidth: 1,
                          height: '100%',
                          width: '100%',
                      }
                    : { height: '100%', width: '100%' }
            }
        >
            <div
                ref={targetRef}
                style={{ height: '100%', width: '100%' }}
            >
                {props.children}
            </div>
        </div>
    );
};

/** Where the pointer is - a mouse event carries it directly, a touch event in one of its lists */
function pointerPoint(event: Event | null): { x: number; y: number } | null {
    if (event && 'clientX' in event) {
        const mouseEvent = event as MouseEvent;
        return { x: mouseEvent.clientX, y: mouseEvent.clientY };
    }
    // `touches` is empty once the finger is lifted, and then only `changedTouches` still knows where it was
    const touchEvent = event as TouchEvent | null;
    const touch = touchEvent?.touches?.[0] || touchEvent?.changedTouches?.[0];
    return touch ? { x: touch.clientX, y: touch.clientY } : null;
}

interface EditorDndProps {
    addMarketplaceWidget: Editor['addMarketplaceWidget'];
    addWidget: Editor['addWidget'];
    /** The view a dropped widget lands in - it decides in which frame the drop point is measured */
    selectedView: string;
    /** Where the pointer is while a widget is dragged, so the view can mark the section it would land in */
    onDragOverPoint: (point: { x: number; y: number } | null) => void;
    /** A widget is being dragged (true) or the drag is over, dropped or called off (false) */
    onDragActive: (active: boolean) => void;
    children: React.ReactNode;
}

/**
 * The drag and drop of the editor: a widget is taken out of the palette and dropped somewhere on the view.
 *
 * react-dnd needed two backends for this, one built on the native drag events of the browser and one on touch
 * events, and only one of them could be active. dnd-kit works on pointer events, so the two sensors below
 * cover mouse and finger at the same time. It has no `getClientOffset()` though, and the `delta` it offers
 * instead is not the same thing, so the pointer is followed here for the length of a drag.
 */
const EditorDnd: React.FC<EditorDndProps> = props => {
    const sensors = useSensors(
        // a few pixels of movement are what tells a drag from a click on a palette entry
        useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
        // on a touch screen a short hold does that, so that a swipe still scrolls the palette
        useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 5 } }),
    );

    /*
     * Where the pointer is, watched for the length of a drag.
     *
     * dnd-kit reports the drag as a start point plus a `delta`, but that delta is not the way the pointer
     * went: it carries the scroll of the containers the dragged item belongs to as well, so that a list which
     * scrolls under the cursor still hands over the right item. The palette is such a list, and a widget
     * taken from a palette scrolled down by 258 pixels therefore landed 258 pixels above the cursor - it was
     * exactly right as long as the palette stood at the top, which is why it was easy to miss.
     *
     * The pointer itself has no such second meaning, so it is read from the events directly.
     */
    const pointer = useRef<{ x: number; y: number } | null>(null);
    // the watcher is created once, so it reads the current callback out of a ref
    const onDragOverPoint = useRef(props.onDragOverPoint);
    onDragOverPoint.current = props.onDragOverPoint;
    const trackPointer = useRef((event: Event): void => {
        const point = pointerPoint(event);
        if (point) {
            pointer.current = point;
            onDragOverPoint.current(point);
        }
    }).current;

    const POINTER_EVENTS = ['pointermove', 'pointerup', 'touchmove', 'touchend'];

    const watchPointer = (on: boolean): void =>
        POINTER_EVENTS.forEach(name =>
            on
                ? window.addEventListener(name, trackPointer, { capture: true, passive: true })
                : window.removeEventListener(name, trackPointer, true),
        );

    const onDragStart = (event: DragStartEvent): void => {
        pointer.current = pointerPoint(event.activatorEvent);
        watchPointer(true);
        props.onDragActive(true);
    };

    const onDragEnd = (event: DragEndEvent): void => {
        watchPointer(false);
        // the mark of the section under the pointer goes with the drag
        props.onDragOverPoint(null);
        props.onDragActive(false);

        const target = event.over?.data.current as ViewDropData | undefined;
        const item = event.active.data.current as WidgetDragData | undefined;
        if (target?.kind !== 'view' || item?.kind !== 'widget') {
            return;
        }

        /*
         * Where the widget lands has to be measured in the frame its `left` and `top` will be read in: the
         * view. The drop area is only the pane the view sits in, and the two are not the same box - the pane
         * scrolls, and a view taller than the pane then begins above it. Measured against the pane, a widget
         * dropped on a scrolled view landed as far above the cursor as the view was scrolled down.
         *
         * The marks layer is that frame: an absolutely positioned child of the view, so it carries the scroll
         * and every offset the view has, and it is the same box the name plates and resize handles of the
         * widgets are already measured against.
         */
        const rect = getAdornerLayer(props.selectedView)?.getBoundingClientRect() ?? target.getRect();
        const drop = pointer.current;
        if (!rect || !drop) {
            return;
        }

        const x = drop.x - rect.x;
        const y = drop.y - rect.y;

        if (item.widgetSet === '__marketplace') {
            void props.addMarketplaceWidget((item.widgetType as MarketplaceWidgetRevision).id, x, y);
        } else {
            // the point on the screen as well: in the grid layout it decides the section the widget goes into
            void props.addWidget((item.widgetType as WidgetType).name, x, y, undefined, undefined, drop);
        }
    };

    return (
        <DndContext
            sensors={sensors}
            collisionDetection={pointerInViewPane}
            autoScroll={{ canScroll: canAutoScrollDuringDrop }}
            onDragStart={onDragStart}
            onDragEnd={onDragEnd}
            // a drag that is called off - the escape key - has to take the watcher and the mark with it as well
            onDragCancel={() => {
                watchPointer(false);
                props.onDragOverPoint(null);
                props.onDragActive(false);
            }}
        >
            <DndPreview />
            {props.children}
        </DndContext>
    );
};

export type EditorProps = RuntimeProps;

export interface EditorState extends RuntimeState {
    theme: VisTheme;
    needSave: boolean;
    widgetsClipboard: {
        type: 'cut' | 'copy' | '';
        view?: string;
        widgets: Record<string, Widget>;
        groupMembers?: Record<string, Widget>;
        /** Where each copied widget was in the grid layout of its view - a pasted copy goes there too */
        widgetSections?: Record<string, SectionPlace>;
        /** A whole section of the grid layout was copied; `widgets` are the widgets that come along with it */
        section?: ViewSection;
        /** Where the section was in the list of the sections - a cut one goes back there */
        sectionIndex?: number;
    };
    loadingProgress: {
        step: number;
        total: number;
    };
    deleteWidgetsDialog: boolean;
    viewsManager: boolean;
    updateWidgetsDialog: MarketplaceWidgetRevision | false;
    align: {
        alignType: 'width' | 'height';
        alignIndex: number;
        alignValues: number[];
        /** The selection the cached alignValues belong to. If the selection changes, they are collected again. */
        alignKey: string;
    };
    showCode: boolean;
    marketplaceDialog: Partial<MarketplaceDialogProps> | false;
    askAboutInclude: {
        wid: AnyWidgetId;
        toWid: AnyWidgetId;
        cb: (wid: AnyWidgetId, toWid: AnyWidgetId) => void;
    } | null;
    hidePalette: boolean;
    /** The assistant is open beside the work area */
    aiOpen: boolean;
    hideAttributes: boolean;
    /** The work area is too narrow for the columns: palette and attributes float over the view instead */
    narrowLayout: boolean;
    /**
     * Palette and attributes stay columns beside the view, even when its resolution does not fit between them.
     * Chosen with the pin in the head of the panels, see `updateNarrowLayout()`.
     */
    pinColumns: boolean;
    /** The view does not fit between the columns, but the window is wide enough for them: the pin is offered */
    columnsPinnable: boolean;
    /** The panel that floats over the view in the narrow layout */
    floatingPanel: 'palette' | 'attributes' | null;
    /** A widget is dragged out of the floating palette, which steps aside so the view can be seen */
    paletteDragging: boolean;
    toolbarHeight: 'full' | 'narrow' | 'veryNarrow';
    /** The form the height of the window asks for, see `TOOLBAR_NARROW_HEIGHT` */
    toolbarAuto: 'full' | 'narrow' | 'veryNarrow';
    /** The form was chosen by hand while the height decided it, so the height no longer does */
    toolbarAutoOff: boolean;
    loadingText: string;
    legacyFileSelector:
        | {
              callback: (data: { path: string; file: string }, userArg: any) => void;
              options: {
                  path?: string;
                  userArg?: any;
              };
          }
        | false
        | null;
}

declare global {
    interface Window {
        visAddWidget: (
            widgetType: string,
            x: number,
            y: number,
            data: Partial<WidgetData>,
            style: Partial<WidgetStyle>,
        ) => Promise<AnyWidgetId>;
    }
}

// The names of the attributes of the `basic` widgets. Only the editor shows them, so they are registered
// here and not from the widgets, which would carry eleven catalogs into the runtime bundle.
registerBasicWords();
registerJqPlotWords();

export default class Editor extends Runtime<EditorProps, EditorState> {
    /** The pane the view scrolls in, which is what a widget from the palette is dropped on */
    private readonly canvasRef = React.createRef<HTMLDivElement>();

    /**
     * Everything the editor says, which is far more than the runtime needs - see `Runtime.translations`, whose
     * catalog holds only the words a dashboard can show. The runtime does not carry these.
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

    mainRef: React.RefObject<HTMLDivElement | null> | null = null;

    /** Watches the width of the work area, which decides between the columns and the floating panels */
    layoutObserver: ResizeObserver | null = null;

    tempProject: Project | null = null;

    visEngineHandlers: Record<string, Partial<VisEngineHandlers>> = {};

    savingTimer: ReturnType<typeof setTimeout> | null = null;

    historyTimer: ReturnType<typeof setTimeout> | null = null;

    onIgnoreMouseEvents = (ignore: boolean): void => {
        if (this.state.ignoreMouseEvents !== ignore) {
            setTimeout(() => this.setState({ ignoreMouseEvents: ignore }), 100);
        }
    };

    initState = (newState: Partial<EditorState>): void => {
        this.visEngineHandlers = {};
        window.visAddWidget = this.addWidget; // Used for tests

        this.mainRef = React.createRef<HTMLDivElement | null>();

        // this function will be called from Runtime

        let runtime = false;

        if (window.location.search.includes('runtime') || !window.location.pathname.endsWith('edit.html')) {
            runtime = true;
        }
        if (window.location.search.includes('edit') || (isDevServer() && !window.location.search.includes('runtime'))) {
            runtime = false;
        }

        if (!runtime) {
            window.document.body.style.overflow = 'hidden';
        } else {
            window.document.body.style.overflow = 'visible'; // default behavior
        }

        Object.assign(newState, {
            runtime,
            viewsManager: false,
            projectsDialog: false,
            createFirstProjectDialog: false,
            align: {
                alignType: null,
                alignIndex: 0,
                alignValues: [],
                alignKey: '',
            },
            showCode: window.localStorage.getItem('showCode') === 'true',
            editMode: true,
            history: [],
            historyCursor: 0,
            widgetsClipboard: {
                type: null,
                widgets: {},
            },
            lockDragging: safeParseLS<boolean>('lockDragging', false),
            disableInteraction: safeParseLS<boolean>('disableInteraction', false),
            toolbarHeight: window.localStorage.getItem('Vis.toolbarForm') || 'full',
            toolbarAuto: Editor.getToolbarAuto(),
            toolbarAutoOff: false,
            updateWidgetsDialog: false,
            deleteWidgetsDialog: false,
            messageDialog: null,
            widgetHint: window.localStorage.getItem('widgetHint') || 'light',
            hidePalette: window.localStorage.getItem('Vis.hidePalette') === 'true',
            aiOpen: window.localStorage.getItem('Vis.aiOpen') === 'true',
            hideAttributes: window.localStorage.getItem('Vis.hideAttributes') === 'true',
            // a first guess until the work area is measured, so a small screen does not start with the columns
            narrowLayout: window.innerWidth < NARROW_LAYOUT_WIDTH,
            pinColumns: window.localStorage.getItem('Vis.pinColumns') === 'true',
            columnsPinnable: false,
            floatingPanel: null,
            paletteDragging: false,
            loadingProgress: { step: 0, total: 0 },
            loadingText: null,
            showCodeDialog: null,
            confirmDialog: null,
            showProjectUpdateDialog: false,
            ignoreMouseEvents: false,
            legacyFileSelector: null,
            askAboutInclude: null,
        });
    };

    componentDidMount(): void {
        super.componentDidMount();
        window.addEventListener('keydown', this.onKeyDown, false);
        window.addEventListener('beforeunload', this.onBeforeUnload, false);
        window.addEventListener('resize', this.onWindowResize, false);
    }

    componentWillUnmount(): void {
        if (this.savingTimer) {
            clearTimeout(this.savingTimer);
            this.savingTimer = null;
        }
        super.componentWillUnmount();
        window.removeEventListener('keydown', this.onKeyDown, false);
        window.removeEventListener('beforeunload', this.onBeforeUnload, false);
        window.removeEventListener('resize', this.onWindowResize, false);
        this.layoutObserver?.disconnect();
        this.layoutObserver = null;
    }

    /**
     * The work area is measured, not the window: the assistant beside it takes 380 pixels away, and with it
     * open a screen that is wide enough for the columns otherwise is no longer.
     */
    setMainRef = (el: HTMLDivElement | null): void => {
        if (this.mainRef) {
            this.mainRef.current = el;
        }
        this.layoutObserver?.disconnect();
        this.layoutObserver = null;
        if (el) {
            this.layoutObserver = new ResizeObserver(() => this.updateNarrowLayout());
            this.layoutObserver.observe(el);
        }
    };

    /**
     * Whether a widget type can be drawn: a React widget, a web component, or the template of a vis-1 widget in the
     * document. What is none of them is drawn as "Unknown widget type", see MissingWidgetsDialog.
     *
     * @param tpl - the widget type
     */
    static isWidgetTypeKnown(tpl: string): boolean {
        if (VisWidgetsCatalog.rxWidgets?.[tpl] || isWebComponentType(tpl)) {
            return true;
        }
        const template = document.getElementById(tpl);
        return template?.tagName === 'SCRIPT' && template.getAttribute('type') === 'text/ejs';
    }

    static getToolbarAuto(): EditorState['toolbarAuto'] {
        if (window.innerHeight < TOOLBAR_VERY_NARROW_HEIGHT) {
            return 'veryNarrow';
        }
        return window.innerHeight < TOOLBAR_NARROW_HEIGHT ? 'narrow' : 'full';
    }

    onWindowResize = (): void => {
        const toolbarAuto = Editor.getToolbarAuto();
        if (toolbarAuto !== this.state.toolbarAuto) {
            this.setState({ toolbarAuto });
        }
    };

    /** The form of the toolbar: the one chosen, or a narrower one if the window is too low for it */
    getToolbarHeight(): EditorState['toolbarHeight'] {
        if (this.state.toolbarAutoOff) {
            return this.state.toolbarHeight;
        }
        return TOOLBAR_FORMS[
            Math.max(TOOLBAR_FORMS.indexOf(this.state.toolbarHeight), TOOLBAR_FORMS.indexOf(this.state.toolbarAuto))
        ];
    }

    setToolbarHeight = (toolbarHeight: EditorState['toolbarHeight']): void => {
        window.localStorage.setItem('Vis.toolbarForm', toolbarHeight);
        // a click while the height decided the form would otherwise change nothing that can be seen
        const toolbarAutoOff = this.state.toolbarAutoOff || this.getToolbarHeight() !== this.state.toolbarHeight;
        this.setState({ toolbarHeight, toolbarAutoOff });
    };

    componentDidUpdate(): void {
        // the view, its resolution, the shares of the columns and which of them are shown all decide it as well
        this.updateNarrowLayout();
    }

    /**
     * The columns go when the work area is too narrow for them, or when the view has a resolution and would no
     * longer fit between them: a view of 1280 pixels on a screen of 1440 is otherwise only seen in part and
     * has to be scrolled sideways all the time, while over the whole width it fits.
     *
     * The width is that of the columns, not of the canvas now, so the decision does not undo itself: in the
     * narrow layout the canvas is as wide as the work area.
     *
     * Only the resolution can be overruled, with the pin in the head of the panels: whoever edits a view of
     * 1920 pixels on a screen of 1920 would otherwise never see the attributes beside it again and has to open
     * them over the view for every widget. A window too narrow for the columns stays one.
     */
    updateNarrowLayout(): void {
        const width = this.mainRef?.current?.clientWidth;
        if (!width) {
            return;
        }
        const narrowWindow = width < NARROW_LAYOUT_WIDTH;
        let viewTooWide = false;
        if (!narrowWindow) {
            const sizex = parseFloat(
                store.getState().visProject[this.state.selectedView]?.settings?.sizex as unknown as string,
            );
            if (sizex > 0) {
                const [paletteShare, , attributesShare] = this.state.splitSizes;
                const columns =
                    (this.state.hidePalette ? 0 : Math.max((width * paletteShare) / 100, COLUMN_MIN_WIDTH)) +
                    (this.state.hideAttributes ? 0 : Math.max((width * attributesShare) / 100, COLUMN_MIN_WIDTH));
                viewTooWide = width - columns < sizex + CANVAS_MARGIN;
            }
        }
        const narrowLayout = narrowWindow || (viewTooWide && !this.state.pinColumns);
        if (narrowLayout !== this.state.narrowLayout) {
            this.setState({ narrowLayout, columnsPinnable: viewTooWide, floatingPanel: null, paletteDragging: false });
        } else if (viewTooWide !== this.state.columnsPinnable) {
            this.setState({ columnsPinnable: viewTooWide });
        }
    }

    /**
     * Pins palette and attributes as columns beside the view, or lets them float over it again. The panel the
     * pin was clicked in becomes a column even if it was closed as one before - otherwise the click would only
     * take it away.
     */
    togglePinColumns = (): void => {
        const pinColumns = !this.state.pinColumns;
        window.localStorage.setItem('Vis.pinColumns', pinColumns ? 'true' : 'false');
        const showPalette = pinColumns && this.state.floatingPanel === 'palette' && this.state.hidePalette;
        const showAttributes = pinColumns && this.state.floatingPanel === 'attributes' && this.state.hideAttributes;
        if (showPalette) {
            window.localStorage.removeItem('Vis.hidePalette');
        }
        if (showAttributes) {
            window.localStorage.removeItem('Vis.hideAttributes');
        }
        // `componentDidUpdate` switches the layout
        this.setState({
            pinColumns,
            hidePalette: showPalette ? false : this.state.hidePalette,
            hideAttributes: showAttributes ? false : this.state.hideAttributes,
        });
    };

    /** The pin in the head of palette and attributes, only where it changes something, see `updateNarrowLayout()` */
    renderPinButton(): React.JSX.Element | null {
        if (!this.state.columnsPinnable) {
            return null;
        }
        return (
            <Tooltip
                title={I18n.t(
                    this.state.pinColumns
                        ? 'Let palette and attributes float over the view'
                        : 'Pin palette and attributes as columns beside the view',
                )}
                slotProps={{ popper: { sx: { pointerEvents: 'none' } } }}
            >
                <IconButton
                    size="small"
                    color={this.state.pinColumns ? 'primary' : undefined}
                    aria-pressed={this.state.pinColumns}
                    onClick={this.togglePinColumns}
                >
                    {this.state.pinColumns ? <PinIcon /> : <PinOutlinedIcon />}
                </IconButton>
            </Tooltip>
        );
    }

    toggleFloatingPanel(panel: 'palette' | 'attributes'): void {
        // one at a time: two of them leave nothing of the view to see on a screen this narrow
        this.setState({ floatingPanel: this.state.floatingPanel === panel ? null : panel });
    }

    /**
     * A widget taken out of the floating palette has to be dropped on the view the palette covers. So the
     * palette gets out of the way while the widget is dragged - hidden, not unmounted, as the entry being
     * dragged lives in it - and stays closed after the drop, which leaves the new widget in sight.
     */
    onDragActive = (active: boolean): void => {
        if (!this.state.narrowLayout || this.state.floatingPanel !== 'palette') {
            return;
        }
        if (active) {
            this.setState({ paletteDragging: true });
        } else {
            this.setState({ paletteDragging: false, floatingPanel: null });
        }
    };

    onBeforeUnload = (e: BeforeUnloadEvent): null | string => {
        if (this.state.needSave) {
            this.needRestart = true;
            e.returnValue = I18n.t("Project doesn't saved. Are you sure?");
            return e.returnValue;
        }

        return null;
    };

    /**
     * The keys of the editor are for the view: not while a field is edited, or a dialog or menu is open. Focus on
     * anything else does not count - e.g. after a switch of the view the tab or button of the view can still have it.
     */
    static isKeyForView(): boolean {
        const active = document.activeElement as HTMLElement | null;
        if (!active || active.tagName === 'BODY') {
            return true;
        }
        if (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.tagName === 'SELECT') {
            return false;
        }
        return !active.isContentEditable && !active.closest('[role="dialog"], [role="menu"], [role="listbox"]');
    }

    onKeyDown = async (e: KeyboardEvent): Promise<void> => {
        if (!this.state.editMode) {
            return;
        }
        const controlKey = e.ctrlKey || e.metaKey;
        if (Editor.isKeyForView()) {
            if (controlKey && e.key === 'z' && this.state.historyCursor !== 0) {
                e.preventDefault();
                await this.undo();
            } else if (controlKey && e.key === 'y' && this.state.historyCursor !== this.state.history.length - 1) {
                e.preventDefault();
                await this.redo();
            } else if (controlKey && e.key.toLowerCase() === 'v' && this.hasClipboard()) {
                // also while widgets are selected: the copies go next to them, see placePastedWidgets()
                e.preventDefault();
                await this.pasteWidgets();
            } else if (this.state.selectedWidgets.length) {
                if (controlKey && e.key.toLowerCase() === 'c') {
                    e.preventDefault();
                    await this.copyWidgets();
                } else if (controlKey && e.key === 'x') {
                    e.preventDefault();
                    await this.cutWidgets();
                } else if (e.key === 'Escape') {
                    e.preventDefault();
                    await this.setSelectedWidgets([]);
                } else if (e.key === 'Delete' || e.key === 'Backspace') {
                    // the key that says "delete" on the keyboard of a Mac is the one the browser calls Backspace
                    e.preventDefault();
                    this.deleteWidgets();
                }
            } else if (controlKey && (e.key === 'c' || e.key === 'x') && this.getSelectedSection()) {
                e.preventDefault();
                await this.copySection(this.getSelectedSection()!, e.key === 'x');
            } else if (controlKey && e.key === 'a') {
                e.preventDefault();
                if (this.state.selectedGroup) {
                    await this.setSelectedWidgets(
                        (
                            Object.keys(store.getState().visProject[this.state.selectedView].widgets) as AnyWidgetId[]
                        ).filter(
                            widget =>
                                !store.getState().visProject[this.state.selectedView].widgets[widget].data.locked &&
                                store.getState().visProject[this.state.selectedView].widgets[widget].groupid ===
                                    this.state.selectedGroup,
                        ),
                    );
                } else {
                    await this.setSelectedWidgets(
                        (
                            Object.keys(store.getState().visProject[this.state.selectedView].widgets) as AnyWidgetId[]
                        ).filter(
                            widget =>
                                !store.getState().visProject[this.state.selectedView].widgets[widget].data.locked &&
                                !store.getState().visProject[this.state.selectedView].widgets[widget].grouped,
                        ),
                    );
                }
            }
        }
    };

    setWidgetsLoadingProgress = (step: number, total: number): void => {
        this.setState({ loadingProgress: { step, total } });
    };

    onWidgetSetsChanged = (_id: string, state: ioBroker.State | null | undefined): void => {
        if (state && this.lastUploadedState && state.val !== this.lastUploadedState) {
            this.lastUploadedState = state.val;
            this.onVisChanged();
        }
    };

    setViewsManager = (isOpen: boolean): void => {
        if (!!isOpen !== this.state.viewsManager) {
            this.setState({ viewsManager: !!isOpen });
        }
    };

    setProjectsDialog = (isOpen: boolean): void => this.setState({ projectsDialog: isOpen });

    loadSelectedWidgets(selectedView: string): AnyWidgetId[] {
        selectedView ||= this.state.selectedView;
        const selectedWidgets: AnyWidgetId[] = safeParseLS<AnyWidgetId[]>(
            `${this.state.projectName}.${selectedView}.widgets`,
            [],
        );

        // Check that all selectedWidgets exist
        for (let i = selectedWidgets.length - 1; i >= 0; i--) {
            if (!store.getState().visProject[selectedView]?.widgets?.[selectedWidgets[i]]) {
                selectedWidgets.splice(i, 1);
            }
        }

        return selectedWidgets;
    }

    /**
     * Put a new widget of this type onto the selected view.
     *
     * @param widgetType - the type of the widget
     * @param x - where it goes, relative to the view
     * @param y - where it goes, relative to the view
     * @param data - data to take over, used by tests
     * @param style - style to take over, used by tests
     * @param dropPoint - where it was dropped, in client coordinates. In the grid layout it becomes a cell of the
     *     section under this point instead of an absolute widget at x/y.
     */
    addWidget = async (
        widgetType: string,
        x: number,
        y: number,
        data?: Partial<WidgetData>,
        style?: Partial<WidgetStyle>,
        dropPoint?: { x: number; y: number } | null,
    ): Promise<AnyWidgetId> => {
        // whichever way it was added - dropped from the palette, pasted, or by a wizard - this is where a
        // widget of this type comes into being, so this is where the palette learns that it was used
        rememberWidget(widgetType);

        const project = deepClone(store.getState().visProject);
        const widgets = project[this.state.selectedView].widgets;
        const newKey = getNewWidgetId(store.getState().visProject);
        widgets[newKey] = {
            tpl: widgetType,
            widgetSet: null,
            data: {
                bindings: [],
            },
            style: {
                bindings: [],
                left: `${x}px`,
                top: `${y}px`,
            },
        };

        if (this.state.selectedGroup) {
            widgets[newKey].grouped = true;
            widgets[newKey].groupid = this.state.selectedGroup;
            (widgets[this.state.selectedGroup].data.members ||= []).push(newKey);
        }

        // check if we have any fields contain "oid" in it and pre-fill it with "nothing_selected" value
        const widgetTypes = getWidgetTypes();
        const tplWidget = widgetTypes.find(item => item.name === widgetType);
        if (!tplWidget) {
            throw new Error(`Unknown widget type "${widgetType}"`);
        }

        // extract groups
        const fields: WidgetAttributesGroupInfoStored[] =
            parseAttributes(tplWidget.params as string | RxWidgetInfoGroup[]) || [];

        fields.forEach(group => {
            if (group.fields) {
                group.fields.forEach(field => {
                    if (field.name === 'oid') {
                        widgets[newKey].data.oid = 'nothing_selected';
                    }
                });
            }
        });
        // used by tests. Before the defaults, so that a `count` given here opens the groups that get them.
        data && Object.assign(widgets[newKey].data, data);
        // with the data, so that also the groups that the default of a count like `count` opens get theirs
        applyDefaultsOfNewFields(
            tplWidget.params as string | RxWidgetInfoGroup[],
            null,
            widgets[newKey].data,
            tplWidget.set,
        );

        // apply default style
        if (tplWidget.style) {
            Object.assign(widgets[newKey].style, tplWidget.style);
            if (widgets[newKey].style.position === 'relative') {
                widgets[newKey].style.width = '100%';
            }
        }

        // In the grid layout a widget dropped onto a section becomes a cell of it, as big as its type asks for
        const gridTarget =
            dropPoint && !this.state.selectedGroup
                ? this.visEngineHandlers[this.state.selectedView]?.gridDropTarget?.(dropPoint.x, dropPoint.y, newKey)
                : null;
        if (gridTarget) {
            const viewSettings = project[this.state.selectedView].settings;
            const span = getDefaultGridSpan(tplWidget.grid, tplWidget.style, getGridLayout(viewSettings));
            const newStyle = widgets[newKey].style;
            delete newStyle.left;
            delete newStyle.top;
            newStyle.position = 'relative';
            newStyle.gridColumns = span.columns;
            newStyle.gridRows = span.rows;
            viewSettings.sections = gridTarget.sections;
            viewSettings.order = gridTarget.order;
        }

        // used by tests
        style && Object.assign(widgets[newKey].style, style);

        const widgetSet = tplWidget.set;
        widgets[newKey].widgetSet = widgetSet || null;

        // Custom init of widgets
        if (tplWidget.init && widgetSet) {
            if (window.vis?.binds[widgetSet]?.[tplWidget.init]) {
                window.vis.binds[widgetSet][tplWidget.init](widgetType, widgets[newKey].data);
            }
        }

        await this.changeProject(project);
        await this.setSelectedWidgets([newKey]);
        return newKey;
    };

    deleteWidgets = (): void => this.setState({ deleteWidgetsDialog: true });

    updateWidgets = (marketplaceWidget: MarketplaceWidgetRevision): void =>
        this.setState({ updateWidgetsDialog: marketplaceWidget });

    updateWidgetsAction = async (
        marketplace: MarketplaceWidgetRevision,
        widgets: {
            name: string;
            widgets: AnyWidgetId[];
        }[],
    ): Promise<void> => {
        await this.installWidget(marketplace.widget_id, marketplace.id);
        const project = deepClone(store.getState().visProject);
        widgets.forEach(view => {
            view.widgets.forEach(widget => {
                const widgetData = project[view.name].widgets[widget];
                if (widgetData.tpl === '_tplGroup') {
                    widgetData.data.members?.forEach(member => {
                        delete project[view.name].widgets[member];
                    });
                }
                delete project[view.name].widgets[widget];
                Editor.importMarketplaceWidget(
                    project,
                    view.name,
                    JSON.parse(JSON.stringify(marketplace.widget)),
                    marketplace.id,
                    null,
                    null,
                    widget,
                    JSON.parse(JSON.stringify(widgetData.data)),
                    JSON.parse(JSON.stringify(widgetData.style)),
                );
            });
        });
        await this.changeProject(project);
    };

    deleteWidgetsAction = async (): Promise<void> => {
        const project = deepClone(store.getState().visProject);
        const widgets = project[this.state.selectedView].widgets;
        for (const selectedWidget of this.state.selectedWidgets) {
            if (widgets[selectedWidget].tpl === '_tplGroup') {
                widgets[selectedWidget].data.members?.forEach(member => {
                    delete widgets[member];
                });
            }
            if (widgets[selectedWidget].usedInWidget) {
                // find widget where this widget is used
                findWidgetUsages(project, null, selectedWidget).forEach(usage => {
                    console.log(`Widget removed from ${usage.wid}, attribute ${usage.attr}`);
                    project[usage.view].widgets[usage.wid].data[usage.attr] = '';
                });
            }
            // If this widget is a member of a group, remove it from the group too
            if (widgets[selectedWidget].groupid) {
                const group = widgets[widgets[selectedWidget].groupid];
                group?.data?.members?.splice(group.data.members.indexOf(selectedWidget), 1);
            }

            delete widgets[selectedWidget];
        }
        // the IDs are given to new widgets again, which would turn up in the section of the deleted ones
        forgetWidgets(
            project[this.state.selectedView],
            this.state.selectedWidgets.filter(wid => !widgets[wid]),
        );
        await this.setSelectedWidgets([]);
        await this.changeProject(project);
    };

    lockWidgets = async (type: 'lock' | 'unlock'): Promise<void> => {
        const project = deepClone(store.getState().visProject);
        const widgets = project[this.state.selectedView].widgets;
        this.state.selectedWidgets.forEach(selectedWidget => (widgets[selectedWidget].data.locked = type === 'lock'));
        await this.changeProject(project);
    };

    toggleWidgetHint = (): void => {
        let widgetHint: 'light' | 'dark' | 'hide';
        if (this.state.widgetHint === 'light') {
            widgetHint = 'dark';
        } else if (this.state.widgetHint === 'dark') {
            widgetHint = 'hide';
        } else {
            widgetHint = 'light';
        }
        this.setState({ widgetHint });
        window.localStorage.setItem('widgetHint', widgetHint);
    };

    cutWidgets = async (): Promise<void> => {
        await this.cutCopyWidgets('cut');
    };

    copyWidgets = async (): Promise<void> => {
        await this.cutCopyWidgets('copy');
    };

    cutCopyWidgets = async (type: 'cut' | 'copy'): Promise<void> => {
        const widgets: Record<string, Widget> = {};
        const groupMembers: Record<string, Widget> = {};
        const project = deepClone(store.getState().visProject);
        const { visProject } = deepClone(store.getState());

        this.state.selectedWidgets.forEach(selectedWidget => {
            widgets[selectedWidget] = visProject[this.state.selectedView].widgets[selectedWidget];
            const copiedWidget = widgets[selectedWidget];

            if (isGroup(copiedWidget)) {
                for (const wid of copiedWidget.data.members) {
                    groupMembers[wid] = visProject[this.state.selectedView].widgets[wid];
                }
            }

            if (project[this.state.selectedView]) {
                const widget = project[this.state.selectedView].widgets[selectedWidget];

                if (widget.groupid) {
                    delete widgets[selectedWidget].groupid;
                    delete widgets[selectedWidget].grouped;
                }
            }
        });

        // where the widgets are in the grid layout, see placePastedWidgets()
        const widgetSections: Record<string, SectionPlace> = {};
        this.state.selectedWidgets.forEach(selectedWidget => {
            const place = findSectionPlace(visProject[this.state.selectedView], selectedWidget);
            if (place) {
                widgetSections[selectedWidget] = place;
            }
        });

        await this.setStateAsync({
            widgetsClipboard: {
                type,
                view: this.state.selectedView,
                widgets,
                groupMembers,
                widgetSections,
            },
        });

        // deselect all widgets
        if (type === 'cut') {
            await this.deleteWidgetsAction();
        }
    };

    pasteWidgets = async (): Promise<void> => {
        if (this.state.widgetsClipboard.section) {
            await this.pasteSection();
            return;
        }
        const project = deepClone(store.getState().visProject);
        const widgets = project[this.state.selectedView].widgets;

        const newKeys: AnyWidgetId[] = [];
        const pasted: { from: AnyWidgetId; to: AnyWidgetId }[] = [];

        for (const clipboardWidgetId of Object.keys(this.state.widgetsClipboard.widgets)) {
            const newWidget = deepClone(this.state.widgetsClipboard.widgets[clipboardWidgetId as AnyWidgetId]);
            if (
                this.state.widgetsClipboard.type === 'copy' &&
                this.state.selectedView === this.state.widgetsClipboard.view
            ) {
                const boundingRect = Editor.getWidgetRelativeRect(clipboardWidgetId as AnyWidgetId);
                newWidget.style =
                    this.pxToPercent(newWidget.style, {
                        left: `${(boundingRect?.left ?? 0) + 10}px`,
                        top: `${(boundingRect?.top ?? 0) + 10}px`,
                    }) || newWidget.style;
            }
            let newKey: AnyWidgetId;

            if (isGroup(newWidget)) {
                newKey = pasteGroup({
                    group: newWidget,
                    widgets,
                    groupMembers: this.state.widgetsClipboard.groupMembers || {},
                    project,
                });
            } else {
                newKey = pasteSingleWidget({
                    widget: newWidget,
                    project,
                    selectedGroup: this.state.selectedGroup || undefined,
                    widgets,
                });
            }

            newKeys.push(newKey);
            pasted.push({ from: clipboardWidgetId as AnyWidgetId, to: newKey });
        }

        this.placePastedWidgets(project, pasted);

        await this.setSelectedWidgets([]);
        await this.changeProject(project);
        await this.setSelectedWidgets(newKeys);
    };

    /**
     * Where pasted widgets go in the grid layout: into the section that is selected, after a selected widget that is
     * in a section, or - in the view they were copied from - next to the widgets they are copies of, see
     * placeCopiesInSections(). Otherwise they go to the widgets no section lists, as before. Only relative widgets
     * are in sections, and the members of a group are not.
     *
     * @param project - the project with the pasted widgets; it is changed
     * @param pasted - every copied widget with its copy
     */
    placePastedWidgets(project: Project, pasted: { from: AnyWidgetId; to: AnyWidgetId }[]): void {
        const viewName = this.state.selectedView;
        const view = project[viewName];
        if (view?.settings?.layout !== 'grid' || this.state.selectedGroup) {
            return;
        }
        const relative = pasted.filter(one => view.widgets[one.to]?.style?.position === 'relative');
        if (!relative.length) {
            return;
        }

        const selectedSection = this.getSelectedSection();
        if (
            selectedSection &&
            addToSection(
                view,
                selectedSection,
                relative.map(one => one.to),
            )
        ) {
            return;
        }

        const clipboard = this.state.widgetsClipboard;
        const selected = this.state.selectedWidgets;
        // right after Ctrl+C the copied widgets are still selected - then they are not a place to paste to
        const selectionIsCopied = clipboard.view === viewName && selected.every(wid => clipboard.widgets[wid]);
        if (selected.length && !selectionIsCopied) {
            const at = [...selected].reverse().find(wid => findSectionOf(view, wid));
            if (at) {
                addToSection(
                    view,
                    findSectionOf(view, at)!,
                    relative.map(one => one.to),
                    at,
                );
                return;
            }
        }

        if (clipboard.view === viewName) {
            const copies: { from: string; to: AnyWidgetId; place: SectionPlace }[] = [];
            for (const one of relative) {
                const place = clipboard.widgetSections?.[one.from];
                if (place) {
                    copies.push({ ...one, place });
                }
            }
            placeCopiesInSections(view, copies);
        }
    }

    /** The section of the grid layout of the selected view that is selected by a click on it */
    getSelectedSection(): string | null {
        return this.state.selectedSection && this.state.selectedSection.view === this.state.selectedView
            ? this.state.selectedSection.id
            : null;
    }

    /** Something is in the clipboard of the editor that can be pasted: widgets, or a section */
    hasClipboard(): boolean {
        return !!this.state.widgetsClipboard.section || !!Object.keys(this.state.widgetsClipboard.widgets).length;
    }

    /**
     * Copy a section of the grid layout of the selected view, with its widgets, into the clipboard of the editor -
     * or cut it out of the view.
     *
     * @param sectionId - the section
     * @param cut - remove the section and its widgets from the view
     */
    copySection = async (sectionId: string, cut?: boolean): Promise<void> => {
        const viewName = this.state.selectedView;
        const view = store.getState().visProject[viewName];
        const transfer = getSectionTransfer(view, sectionId);
        if (!transfer) {
            return;
        }
        await this.setStateAsync({
            widgetsClipboard: {
                type: cut ? 'cut' : 'copy',
                view: viewName,
                widgets: transfer.widgets,
                section: transfer.section,
                sectionIndex: (view.settings.sections || []).findIndex(section => section?.id === sectionId),
            },
        });
        if (cut) {
            const project = deepClone(store.getState().visProject);
            removeSection(project, viewName, sectionId);
            this.setSelectedSection(null);
            await this.changeProject(project);
        }
    };

    /**
     * Paste the section in the clipboard: after the selected section, after the section of a selected widget, after
     * the section it is a copy of - or, if it was cut, where it was. Otherwise at the end.
     */
    pasteSection = async (): Promise<void> => {
        const clipboard = this.state.widgetsClipboard;
        if (!clipboard.section) {
            return;
        }
        const viewName = this.state.selectedView;
        const sections = store.getState().visProject[viewName]?.settings?.sections || [];
        const after =
            this.getSelectedSection() ||
            this.state.selectedWidgets
                .map(wid => findSectionOf(store.getState().visProject[viewName], wid))
                .find(Boolean) ||
            (clipboard.view === viewName && clipboard.type === 'copy' ? clipboard.section.id : null);

        let index: number | undefined;
        if (after) {
            const pos = sections.findIndex(section => section?.id === after);
            index = pos === -1 ? undefined : pos + 1;
        } else if (clipboard.view === viewName && clipboard.type === 'cut') {
            index = clipboard.sectionIndex;
        }
        await this.insertSectionTransfer({ section: clipboard.section, widgets: clipboard.widgets }, index);
    };

    /**
     * Put a section into the grid layout of the selected view, with new IDs for it and its widgets, and select it. A
     * view without the grid layout gets only the widgets.
     *
     * @param transfer - the section and its widgets
     * @param index - where it goes in the list of the sections; at the end if not given
     */
    insertSectionTransfer = async (transfer: SectionTransfer, index?: number): Promise<void> => {
        const viewName = this.state.selectedView;
        const project = deepClone(store.getState().visProject);
        if (!project[viewName]) {
            return;
        }
        if (project[viewName].settings?.layout !== 'grid') {
            const ids = Array.isArray(transfer.section.widgets) ? transfer.section.widgets : [];
            const newIds = copyWidgetsInto(project, viewName, transfer.widgets, ids);
            await this.setSelectedWidgets([]);
            await this.changeProject(project);
            await this.setSelectedWidgets(ids.map(wid => newIds[wid]).filter(Boolean));
            return;
        }
        const sectionId = insertSection(project, viewName, transfer, index);
        await this.setSelectedWidgets([]);
        await this.changeProject(project);
        this.setSelectedSection(sectionId);
    };

    /**
     * Put a copy of a section of the selected view, with copies of its widgets, right after it.
     *
     * @param sectionId - the section
     */
    duplicateSection = async (sectionId: string): Promise<void> => {
        const view = store.getState().visProject[this.state.selectedView];
        const transfer = getSectionTransfer(view, sectionId);
        if (transfer) {
            const pos = (view.settings.sections || []).findIndex(section => section?.id === sectionId);
            await this.insertSectionTransfer(transfer, pos + 1);
        }
    };

    cloneWidgets = async (): Promise<void> => {
        const project = deepClone(store.getState().visProject);
        const widgets = project[this.state.selectedView].widgets;

        const newKeys: SingleWidgetId[] = [];
        const clones: { from: string; to: AnyWidgetId; place: SectionPlace }[] = [];
        this.state.selectedWidgets.forEach(selectedWidget => {
            const newWidget = deepClone(widgets[selectedWidget]);
            const boundingRect = Editor.getWidgetRelativeRect(selectedWidget);
            newWidget.style =
                this.pxToPercent(newWidget.style, {
                    left: (boundingRect?.left ?? 0) + 10,
                    top: (boundingRect?.top ?? 0) + 10,
                }) || newWidget.style;

            let newKey: AnyWidgetId;
            if (isGroup(newWidget)) {
                newKey = pasteGroup({
                    group: newWidget,
                    widgets,
                    groupMembers: widgets,
                    project,
                });
            } else {
                newKey = pasteSingleWidget({
                    widget: newWidget,
                    project,
                    selectedGroup: this.state.selectedGroup || undefined,
                    widgets,
                });

                newKeys.push(newKey);
            }
            // in the grid layout the copy goes right after its original
            const place = this.state.selectedGroup
                ? null
                : findSectionPlace(project[this.state.selectedView], selectedWidget);
            if (place && newWidget.style?.position === 'relative') {
                clones.push({ from: selectedWidget, to: newKey, place });
            }
        });
        placeCopiesInSections(project[this.state.selectedView], clones);
        await this.setSelectedWidgets([]);
        await this.changeProject(project);
        await this.setSelectedWidgets(newKeys);
    };

    alignWidgets = (
        type:
            | 'left'
            | 'right'
            | 'top'
            | 'bottom'
            | 'horizontal-center'
            | 'vertical-center'
            | 'horizontal-equal'
            | 'vertical-equal'
            | 'width'
            | 'height',
    ): void => {
        const project = deepClone(store.getState().visProject);
        const widgets = project[this.state.selectedView].widgets;
        const newCoordinates = {
            left: 0,
            top: 0,
            width: 0,
            height: 0,
            right: 0,
            bottom: 0,
        };
        const selectedWidgets: {
            id: AnyWidgetId;
            widget: Widget;
            coordinate: DOMRect;
        }[] = [];
        this.state.selectedWidgets.forEach(selectedWidget => {
            const boundingRect = Editor.getWidgetRelativeRect(selectedWidget);
            if (boundingRect) {
                selectedWidgets.push({
                    id: selectedWidget,
                    widget: widgets[selectedWidget],
                    coordinate: boundingRect,
                });
            }
        });
        if (type === 'left') {
            selectedWidgets.forEach(selectedWidget => {
                if (newCoordinates.left === 0 || selectedWidget.coordinate.left < newCoordinates.left) {
                    newCoordinates.left = selectedWidget.coordinate.left;
                }
            });
            selectedWidgets.forEach(selectedWidget => (selectedWidget.widget.style.left = `${newCoordinates.left}px`));
        } else if (type === 'right') {
            selectedWidgets.forEach(selectedWidget => {
                if (newCoordinates.right === 0 || selectedWidget.coordinate.right > newCoordinates.right) {
                    newCoordinates.right = selectedWidget.coordinate.right;
                }
            });
            selectedWidgets.forEach(
                selectedWidget =>
                    (selectedWidget.widget.style.left = `${newCoordinates.right - selectedWidget.coordinate.width}px`),
            );
        } else if (type === 'top') {
            selectedWidgets.forEach(selectedWidget => {
                if (newCoordinates.top === 0 || selectedWidget.coordinate.top < newCoordinates.top) {
                    newCoordinates.top = selectedWidget.coordinate.top;
                }
            });
            selectedWidgets.forEach(selectedWidget => (selectedWidget.widget.style.top = `${newCoordinates.top}px`));
        } else if (type === 'bottom') {
            selectedWidgets.forEach(selectedWidget => {
                if (newCoordinates.bottom === 0 || selectedWidget.coordinate.bottom > newCoordinates.bottom) {
                    newCoordinates.bottom = selectedWidget.coordinate.bottom;
                }
            });
            selectedWidgets.forEach(
                selectedWidget =>
                    (selectedWidget.widget.style.top = `${newCoordinates.bottom - selectedWidget.coordinate.height}px`),
            );
        } else if (type === 'horizontal-center') {
            selectedWidgets.forEach(selectedWidget => {
                if (newCoordinates.left === 0 || selectedWidget.coordinate.left < newCoordinates.left) {
                    newCoordinates.left = selectedWidget.coordinate.left;
                }
                if (newCoordinates.right === 0 || selectedWidget.coordinate.right > newCoordinates.right) {
                    newCoordinates.right = selectedWidget.coordinate.right;
                }
            });
            selectedWidgets.forEach(
                selectedWidget =>
                    (selectedWidget.widget.style.left = `${newCoordinates.left + (newCoordinates.right - newCoordinates.left) / 2 - selectedWidget.coordinate.width / 2}px`),
            );
        } else if (type === 'vertical-center') {
            selectedWidgets.forEach(selectedWidget => {
                if (newCoordinates.top === 0 || selectedWidget.coordinate.top < newCoordinates.top) {
                    newCoordinates.top = selectedWidget.coordinate.top;
                }
                if (newCoordinates.bottom === 0 || selectedWidget.coordinate.bottom > newCoordinates.bottom) {
                    newCoordinates.bottom = selectedWidget.coordinate.bottom;
                }
            });
            selectedWidgets.forEach(
                selectedWidget =>
                    (selectedWidget.widget.style.top = `${newCoordinates.top + (newCoordinates.bottom - newCoordinates.top) / 2 - selectedWidget.coordinate.height / 2}px`),
            );
        } else if (type === 'horizontal-equal') {
            let widgetsWidth = 0;
            let spaceWidth = 0;
            let currentLeft = 0;
            selectedWidgets.sort((selectedWidget1, selectedWidget2) =>
                selectedWidget1.coordinate.left > selectedWidget2.coordinate.left ? 1 : -1,
            );
            selectedWidgets.forEach(selectedWidget => {
                if (newCoordinates.left === 0 || selectedWidget.coordinate.left < newCoordinates.left) {
                    newCoordinates.left = selectedWidget.coordinate.left;
                }
                if (newCoordinates.right === 0 || selectedWidget.coordinate.right > newCoordinates.right) {
                    newCoordinates.right = selectedWidget.coordinate.right;
                }
                widgetsWidth += selectedWidget.coordinate.width;
            });
            spaceWidth = newCoordinates.right - newCoordinates.left - widgetsWidth;
            if (spaceWidth < 0) {
                spaceWidth = 0;
            }
            selectedWidgets.forEach((selectedWidget, index) => {
                selectedWidget.widget.style.left = `${newCoordinates.left + currentLeft}px`;
                currentLeft += selectedWidget.coordinate.width;
                if (index < selectedWidgets.length - 1) {
                    currentLeft += spaceWidth / (selectedWidgets.length - 1);
                }
            });
        } else if (type === 'vertical-equal') {
            let widgetsHeight = 0;
            let spaceHeight = 0;
            let currentTop = 0;
            selectedWidgets.sort((selectedWidget1, selectedWidget2) =>
                selectedWidget1.coordinate.top > selectedWidget2.coordinate.top ? 1 : -1,
            );
            selectedWidgets.forEach(selectedWidget => {
                if (newCoordinates.top === 0 || selectedWidget.coordinate.top < newCoordinates.top) {
                    newCoordinates.top = selectedWidget.coordinate.top;
                }
                if (newCoordinates.bottom === 0 || selectedWidget.coordinate.bottom > newCoordinates.bottom) {
                    newCoordinates.bottom = selectedWidget.coordinate.bottom;
                }
                widgetsHeight += selectedWidget.coordinate.height;
            });
            spaceHeight = newCoordinates.bottom - newCoordinates.top - widgetsHeight;
            if (spaceHeight < 0) {
                spaceHeight = 0;
            }
            selectedWidgets.forEach((selectedWidget, index) => {
                selectedWidget.widget.style.top = `${newCoordinates.top + currentTop}px`;
                currentTop += selectedWidget.coordinate.height;
                if (index < selectedWidgets.length - 1) {
                    currentTop += spaceHeight / (selectedWidgets.length - 1);
                }
            });
        } else if (type === 'width') {
            let { alignIndex, alignType, alignValues } = this.state.align;
            // The collected values belong to one selection. As soon as the selection or the type changes,
            // they must be collected again, otherwise the widths of a previous selection would be applied.
            const alignKey = this.state.selectedWidgets.join(',');
            if (alignType !== 'width' || this.state.align.alignKey !== alignKey) {
                alignType = 'width';
                alignIndex = 0;
                alignValues = [];
            }
            if (!alignValues.length) {
                this.state.selectedWidgets.forEach(selectedWidget => {
                    const boundingRect = window.document.getElementById(selectedWidget)?.getBoundingClientRect();
                    if (!boundingRect) {
                        return;
                    }
                    const w = boundingRect.width;
                    if (alignValues.indexOf(w) === -1) {
                        alignValues.push(w);
                    }
                });
            }

            alignIndex++;
            if (alignIndex >= alignValues.length) {
                alignIndex = 0;
            }

            this.state.selectedWidgets.forEach(selectedWidget => {
                widgets[selectedWidget].style.width = alignValues[alignIndex];
            });
            this.setState({ align: { alignType, alignIndex, alignValues, alignKey } });
        } else if (type === 'height') {
            let { alignIndex, alignType, alignValues } = this.state.align;
            // see the comment in the 'width' branch above
            const alignKey = this.state.selectedWidgets.join(',');
            if (alignType !== 'height' || this.state.align.alignKey !== alignKey) {
                alignType = 'height';
                alignIndex = 0;
                alignValues = [];
            }
            if (!alignValues.length) {
                this.state.selectedWidgets.forEach(selectedWidget => {
                    const boundingRect = window.document.getElementById(selectedWidget)?.getBoundingClientRect();
                    if (!boundingRect) {
                        return;
                    }
                    const h = boundingRect.height;
                    if (alignValues.indexOf(h) === -1) {
                        alignValues.push(h);
                    }
                });
            }

            alignIndex++;
            if (alignIndex >= alignValues.length) {
                alignIndex = 0;
            }

            this.state.selectedWidgets.forEach(selectedWidget => {
                widgets[selectedWidget].style.height = alignValues[alignIndex];
            });
            this.setState({ align: { alignType, alignIndex, alignValues, alignKey } });
        }
        void this.changeProject(project);
    };

    orderWidgets = (type: 'front' | 'back'): Promise<void> => {
        const project = deepClone(store.getState().visProject);
        const widgets = project[this.state.selectedView].widgets;
        let minZ = 0;
        let maxZ = 0;
        (Object.keys(widgets) as AnyWidgetId[]).forEach(widget => {
            const currentZ = parseInt((widgets[widget].style['z-index'] ?? 0).toString()) || 0;
            if (minZ > currentZ || minZ === 0) {
                minZ = currentZ;
            }
            if (maxZ < currentZ || maxZ === 0) {
                maxZ = currentZ;
            }
        });

        this.state.selectedWidgets.forEach(selectedWidget => {
            const currentZ = parseInt((widgets[selectedWidget].style['z-index'] ?? 0).toString()) || 0;
            if (type === 'front' && currentZ <= maxZ) {
                widgets[selectedWidget].style['z-index'] = maxZ + 1;
                if (widgets[selectedWidget].style['z-index'] > 1599) {
                    widgets[selectedWidget].style['z-index'] = 1599;
                }
            }
            if (type === 'back' && currentZ >= minZ) {
                widgets[selectedWidget].style['z-index'] = minZ - 1;
                if (widgets[selectedWidget].style['z-index'] < 0) {
                    widgets[selectedWidget].style['z-index'] = 0;
                }
            }
        });

        return this.changeProject(project);
    };

    static getWidgetRelativeRect(widget: AnyWidgetId): DOMRect | null {
        const el = window.document.getElementById(widget);
        const container = window.document.getElementById('vis-react-container');
        if (el && container) {
            const widgetBoundingRect = el.getBoundingClientRect();
            const viewBoundingRect = container.getBoundingClientRect();
            return {
                left: widgetBoundingRect.left - viewBoundingRect.left,
                top: widgetBoundingRect.top - viewBoundingRect.top,
                right: widgetBoundingRect.right - viewBoundingRect.left,
                bottom: widgetBoundingRect.bottom - viewBoundingRect.top,
                width: widgetBoundingRect.width,
                height: widgetBoundingRect.height,
            } as DOMRect;
        }

        return null;
    }

    groupWidgets = async (): Promise<void> => {
        const project = deepClone(store.getState().visProject);
        const widgets = project[this.state.selectedView].widgets;
        const group: GroupWidget = {
            tpl: '_tplGroup',
            widgetSet: 'basic',
            data: {
                members: this.state.selectedWidgets,
            },
            style: {},
        };
        const groupId = getNewGroupId(project);
        let left = 0;
        let top = 0;
        let right = 0;
        let bottom = 0;
        this.state.selectedWidgets.forEach(selectedWidget => {
            widgets[selectedWidget].grouped = true;
            widgets[selectedWidget].groupid = groupId;
            const widgetBoundingRect = Editor.getWidgetRelativeRect(selectedWidget);
            if (!widgetBoundingRect) {
                return;
            }
            if (!left || widgetBoundingRect.left < left) {
                left = widgetBoundingRect.left;
            }
            if (!top || widgetBoundingRect.top < top) {
                top = widgetBoundingRect.top;
            }
            if (!right || widgetBoundingRect.right > right) {
                right = widgetBoundingRect.right;
            }
            if (!bottom || widgetBoundingRect.bottom > bottom) {
                bottom = widgetBoundingRect.bottom;
            }
        });
        this.state.selectedWidgets.forEach(selectedWidget => {
            const widgetBoundingRect = Editor.getWidgetRelativeRect(selectedWidget);
            if (!widgetBoundingRect) {
                return;
            }
            widgets[selectedWidget].style.left = widgetBoundingRect.left - left;
            widgets[selectedWidget].style.top = widgetBoundingRect.top - top;
        });

        if (this.state.selectedGroup) {
            group.grouped = true;
            group.groupid = this.state.selectedGroup;

            const parentGroupWidget = widgets[this.state.selectedGroup];
            parentGroupWidget.data.members.push(groupId);
            // and remove the ungrouped versions
            for (const wid of this.state.selectedWidgets) {
                const idx = parentGroupWidget.data.members.indexOf(wid);
                parentGroupWidget.data.members.splice(idx, 1);
            }
        }

        // left/top are relative to the view. If the new group becomes a member of another group,
        // it is rendered inside the container of that group, so its position must be relative to it.
        // Counterpart of the same calculation in ungroupWidgets().
        const parentGroupRect = this.state.selectedGroup
            ? Editor.getWidgetRelativeRect(this.state.selectedGroup)
            : null;

        group.style.left = `${left - (parentGroupRect?.left || 0)}px`;
        group.style.top = `${top - (parentGroupRect?.top || 0)}px`;
        group.style.width = `${right - left}px`;
        group.style.height = `${bottom - top}px`;
        widgets[groupId] = group;

        await this.changeProject(project);
        await this.setSelectedWidgets([groupId]);
    };

    ungroupWidgets = async (): Promise<void> => {
        const project = deepClone(store.getState().visProject);
        const widgets = project[this.state.selectedView].widgets;
        // remember the group ID, as setSelectedWidgets below replaces this.state.selectedWidgets
        const groupId = this.state.selectedWidgets[0];
        const group = widgets[groupId];

        // if the group is a member of another group, the members stay in that group and their
        // coordinates must be relative to it and not to the view
        const parentGroupRect = this.state.selectedGroup
            ? Editor.getWidgetRelativeRect(this.state.selectedGroup)
            : null;

        const members = group.data.members || [];

        for (const member of members) {
            const widgetBoundingRect = Editor.getWidgetRelativeRect(member);

            if (widgetBoundingRect) {
                widgets[member].style.left = `${widgetBoundingRect.left - (parentGroupRect?.left || 0)}px`;
                widgets[member].style.top = `${widgetBoundingRect.top - (parentGroupRect?.top || 0)}px`;
                widgets[member].style.width = `${widgetBoundingRect.width}px`;
                widgets[member].style.height = `${widgetBoundingRect.height}px`;
            }

            delete widgets[member].grouped;
            delete widgets[member].groupid;
        }

        if (this.state.selectedGroup) {
            const parentGroupWidget = widgets[this.state.selectedGroup];

            // if ungrouped nested group, re-add the single members
            for (const member of members) {
                (parentGroupWidget.data.members ||= []).push(member);

                widgets[member].grouped = true;
                widgets[member].groupid = this.state.selectedGroup;
            }

            const parentMembers = (parentGroupWidget.data.members ||= []);
            const idx = parentMembers.indexOf(groupId);
            parentMembers.splice(idx, 1);
        }

        await this.setSelectedWidgets(members);

        delete widgets[groupId];

        return this.changeProject(project);
    };

    setSelectedGroup = (groupId: GroupWidgetId): void => {
        if (store.getState().visProject[this.state.selectedView].widgets[groupId].marketplace) {
            return;
        }
        this.setState({ selectedGroup: groupId });
        void this.setSelectedWidgets([]);
    };

    undo = async (): Promise<void> => {
        await this.restoreFromHistory(this.state.historyCursor - 1);
    };

    redo = async (): Promise<void> => {
        await this.restoreFromHistory(this.state.historyCursor + 1);
    };

    /**
     * Put back the project of an entry of the history.
     *
     * Undoing or redoing a rename takes the selected view away, so the view that took its place is selected, and in
     * the same render as the project (see renameView of ViewDialog) - a render with a selected view that is not in
     * the project left the editor empty.
     *
     * The entry itself stays as it is: it may be the very object the store holds and has frozen, and changeProject
     * writes a new `ts` into what it gets - a redo right after an undo failed with "Cannot assign to read only
     * property 'ts'".
     *
     * @param cursor the entry of the history
     */
    async restoreFromHistory(cursor: number): Promise<void> {
        if (!this.state.history[cursor]) {
            return;
        }
        const project = deepClone(this.state.history[cursor]);
        const view = findViewInPlaceOf(this.state.selectedView, store.getState().visProject, project);
        await Promise.all([
            this.setSelectedWidgets([]),
            this.changeProject(project, true),
            view !== null ? this.changeView(view) : undefined,
        ]);
        await this.setStateAsync({ historyCursor: cursor });
    }

    toggleLockDragging = (): void => {
        window.localStorage.setItem('lockDragging', JSON.stringify(!this.state.lockDragging));
        this.setState({ lockDragging: !this.state.lockDragging });
    };

    toggleDisableInteraction = (): void => {
        window.localStorage.setItem('disableInteraction', JSON.stringify(!this.state.disableInteraction));
        this.setState({ disableInteraction: !this.state.disableInteraction });
    };

    saveHistory(project: Project): void {
        this.historyTimer && clearTimeout(this.historyTimer);

        this.historyTimer = setTimeout(() => {
            this.historyTimer = null;

            let history = deepClone(this.state.history);
            let historyCursor = this.state.historyCursor;
            if (historyCursor !== history.length - 1) {
                history = history.slice(0, historyCursor + 1);
            }
            history.push(project);
            if (history.length > 50) {
                history.shift();
            }
            historyCursor = history.length - 1;
            this.setState({ history, historyCursor });
        }, 1000);
    }

    changeProject = async (project: Project, ignoreHistory = false): Promise<void> => {
        // set timestamp
        project.___settings.ts = `${Date.now()}.${Math.random().toString(36).substring(7)}`;

        syncMultipleWidgets(project);

        if (!ignoreHistory) {
            // do not save history too often
            this.saveHistory(project);
        }

        store.dispatch(updateProject(project));
        store.dispatch(recalculateFields(true));
        await this.setStateAsync({ needSave: true });

        // save changes after 1 second
        this.savingTimer && clearTimeout(this.savingTimer);
        this.savingTimer = setTimeout(async () => {
            this.savingTimer = null;

            // remove all special structures. project will be cloned in unsyncMultipleWidgets
            project = unsyncMultipleWidgets(project);

            const projectStr = JSON.stringify(project, null, 2);

            if ('TextEncoder' in window) {
                const encoder = new TextEncoder();
                const data = encoder.encode(projectStr);
                await this.socket.writeFile64(
                    this.adapterId,
                    `${this.state.projectName}/vis-views.json`,
                    data as unknown as string,
                );
            } else {
                await this.socket.writeFile64(this.adapterId, `${this.state.projectName}/vis-views.json`, projectStr);
            }

            this.setState({ needSave: false });
            if (this.needRestart) {
                window.location.reload();
            }
        }, 1_000);
    };

    renameProject = async (fromProjectName: string, toProjectName: string): Promise<void> => {
        try {
            await this.socket.rename(this.adapterId, fromProjectName, toProjectName);
            if (this.state.projectName === fromProjectName) {
                window.location.href = `?${toProjectName}${window.location.hash || ''}`;
            } else {
                await this.refreshProjects();
            }
        } catch (e) {
            window.alert(`Cannot rename: ${e as Error}`);
            console.error(e);
        }
    };

    deleteProject = async (projectName: string): Promise<void> => {
        try {
            await this.socket.deleteFolder(this.adapterId, projectName);
            await this.refreshProjects();
            if (this.state.projectName === projectName && this.state.projects?.length) {
                await this.loadProject(this.state.projects[0]);
            }
        } catch (e) {
            console.error(e);
        }
    };

    toggleView = async (view: string, isShow: boolean, isActivate = false): Promise<void> => {
        let changed = false;
        const project = deepClone(store.getState().visProject);
        const pos = project.___settings.openedViews.indexOf(view);
        if (isShow && pos === -1) {
            project.___settings.openedViews.unshift(view);
            changed = true;
        } else if (!isShow && pos !== -1) {
            project.___settings.openedViews.splice(pos, 1);
            changed = true;
        }

        if (changed) {
            await this.changeProject(project, false);
        }

        if (isActivate) {
            this.setViewsManager(false);
            await this.changeView(view);
        } else if (!project.___settings.openedViews.includes(this.state.selectedView)) {
            // the tab that was showing is gone, so the next one takes over - and where the last one was
            // closed there is none, which is a workspace without a view rather than a view called
            // `undefined`
            await this.changeView(project.___settings.openedViews[0] || '');
        }
    };

    /**
     * Put an open view in another place of the tab bar.
     *
     * The order of the tabs is the order of `___settings.openedViews`, so moving a tab is moving that entry.
     *
     * @param view the view that was dragged
     * @param before the view it was dropped on; the dragged one takes its place
     */
    moveOpenedView = async (view: string, before: string): Promise<void> => {
        if (view === before) {
            return;
        }
        const project = deepClone(store.getState().visProject);
        const openedViews = project.___settings.openedViews;
        const from = openedViews.indexOf(view);
        const to = openedViews.indexOf(before);
        if (from === -1 || to === -1) {
            return;
        }
        openedViews.splice(from, 1);
        openedViews.splice(to, 0, view);
        await this.changeProject(project, false);
    };

    setSelectedWidgets = async (
        selectedWidgets: AnyWidgetId[],
        selectedView?: string | (() => void),
        cb?: () => void,
    ): Promise<void> => {
        if (typeof selectedView === 'function') {
            cb = selectedView;
            selectedView = undefined;
        }

        if (cb) {
            // It should never happen, as cb not used
            // eslint-disable-next-line
            debugger;
        }

        store.dispatch(recalculateFields(true));

        if (selectedView) {
            window.localStorage.setItem(
                `${this.state.projectName}.${selectedView}.widgets`,
                JSON.stringify(selectedWidgets),
            );
            // changeView reads selected widgets from localStorage
            await this.changeView(selectedView /* , true, true, true */);
        } else {
            window.localStorage.setItem(
                `${this.state.projectName}.${this.state.selectedView}.widgets`,
                JSON.stringify(selectedWidgets),
            );

            // a selected widget shows its own section in the attributes, see setSelectedSection()
            await this.setStateAsync(
                selectedWidgets.length ? { selectedWidgets, selectedSection: null } : { selectedWidgets },
            );
        }
    };

    /**
     * Select a section of the grid layout of the selected view, to edit it in the attributes. That is the way to a
     * section without widgets; the section of a selected widget is shown anyway. The widgets are deselected, so that
     * the attributes show this section and not the one of a widget.
     *
     * @param sectionId - the id of the section, or null to select none
     */
    setSelectedSection = (sectionId: string | null): void => {
        this.setState({ selectedSection: sectionId ? { view: this.state.selectedView, id: sectionId } : null });
        if (sectionId && this.state.selectedWidgets.length) {
            void this.setSelectedWidgets([]);
        }
    };

    toggleCode = (): void => {
        const oldShowCode = this.state.showCode;
        this.setState({ showCode: !oldShowCode });
        window.localStorage.setItem('showCode', JSON.stringify(!oldShowCode));
    };

    onWidgetsChanged = (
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
    ): void => {
        const tempProject = (this.tempProject ||= deepClone(store.getState().visProject));
        changedData?.forEach(item => {
            if (item.style) {
                const currentStyle = tempProject[item.view].widgets[item.wid].style;
                if (item.style.noPxToPercent) {
                    delete item.style.noPxToPercent;
                    Object.assign(currentStyle, item.style);
                } else {
                    const percentStyle = this.pxToPercent(currentStyle, item.style);
                    Object.assign(currentStyle, percentStyle);
                }
                (Object.keys(currentStyle) as (keyof WidgetStyle)[]).forEach(key => {
                    if (currentStyle[key] == null) {
                        delete currentStyle[key];
                    }
                });
            }
            if (item.data) {
                const currentData = tempProject[item.view].widgets[item.wid].data;
                Object.assign(currentData, item.data);
                Object.keys(currentData).forEach(key => {
                    if (currentData[key] == null) {
                        delete currentData[key];
                    }
                });
            }
        });

        // settings of view are changed
        if (view && viewSettings) {
            // special processing for group editing
            if (viewSettings.order && this.state.selectedGroup) {
                const order = viewSettings.order;
                delete viewSettings.order;
                const widget = tempProject[this.state.selectedView].widgets[this.state.selectedGroup];
                widget.data ||= {} as GroupData;
                widget.data.members = order;
            }

            (Object.keys(viewSettings) as (keyof ViewSettings)[]).forEach(attr => {
                if (viewSettings[attr] === null) {
                    delete tempProject[view].settings[attr];
                } else {
                    (tempProject[view].settings[attr] as any) = viewSettings[attr];
                }
            });
        }

        this.changeTimer && clearTimeout(this.changeTimer);

        // collect changes from all widgets
        this.changeTimer = setTimeout(() => {
            this.changeTimer = null;
            void this.changeProject(tempProject);
            this.tempProject = null;
        }, 200);
    };

    onFontsUpdate(fonts: string[]): void {
        this.setState({ fonts });
    }

    cssClone = (attr: string, cb: (value: string | number | boolean | null) => void): void => {
        const onStealStyle = this.visEngineHandlers[this.state.selectedView]?.onStealStyle;
        if (onStealStyle) {
            onStealStyle(attr, cb);
        } else {
            cb?.(attr); // cancel selection
        }
    };

    registerCallback = (
        name:
            | 'onStealStyle'
            | 'pxToPercent'
            | 'onPxToPercent'
            | 'onPercentToPx'
            | 'gridDropTarget'
            | 'gridDropHighlight',
        view: string,
        cb?: (...args: any) => any,
    ): void => {
        if (cb) {
            this.visEngineHandlers[view] ||= {};
            if (name === 'onStealStyle') {
                this.visEngineHandlers[view].onStealStyle = cb as VisEngineHandlers['onStealStyle'];
            } else if (name === 'pxToPercent') {
                this.visEngineHandlers[view].pxToPercent = cb as VisEngineHandlers['pxToPercent'];
            } else if (name === 'onPxToPercent') {
                this.visEngineHandlers[view].onPxToPercent = cb as VisEngineHandlers['onPxToPercent'];
            } else if (name === 'onPercentToPx') {
                this.visEngineHandlers[view].onPercentToPx = cb as VisEngineHandlers['onPercentToPx'];
            } else if (name === 'gridDropTarget') {
                this.visEngineHandlers[view].gridDropTarget = cb as VisEngineHandlers['gridDropTarget'];
            } else if (name === 'gridDropHighlight') {
                this.visEngineHandlers[view].gridDropHighlight = cb as VisEngineHandlers['gridDropHighlight'];
            } else {
                throw new Error(`Unknown callback name: ${name as string}`);
            }
        } else if (this.visEngineHandlers[view]) {
            delete this.visEngineHandlers[view][name];
            if (!Object.keys(this.visEngineHandlers[view]).length) {
                delete this.visEngineHandlers[view];
            }
        }
    };

    /**
     * While a widget from the palette is dragged: the view marks the section it would land in, see
     * VisView.gridDropHighlight(). Over no section nothing is marked - there it becomes an absolute widget.
     *
     * @param point - the cursor in client coordinates, or null when the drag is over
     */
    onPaletteDragOver = (point: { x: number; y: number } | null): void => {
        this.visEngineHandlers[this.state.selectedView]?.gridDropHighlight?.(point);
    };

    onPxToPercent = (
        wids: AnyWidgetId[],
        attr: string,
        cb: (results: (string | null)[]) => void,
    ): (string | null)[] | null => {
        const handler = this.visEngineHandlers[this.state.selectedView]?.onPxToPercent;
        if (handler) {
            return handler(wids, attr, cb);
        }

        return null;
    };

    pxToPercent = (oldStyle: WidgetStyle, newStyle: WidgetStyle): WidgetStyle | null => {
        const handler = this.visEngineHandlers[this.state.selectedView]?.pxToPercent;
        if (handler) {
            return handler(oldStyle, newStyle);
        }
        // cb && cb(wids, attr, null); // cancel selection
        return null;
    };

    onPercentToPx = (
        wids: AnyWidgetId[],
        attr: string,
        cb: (results: (string | null)[]) => void,
    ): (string | null)[] | null => {
        const handler = this.visEngineHandlers[this.state.selectedView]?.onPercentToPx;
        if (handler) {
            return handler(wids, attr, cb);
        }
        return null;
        // cb && cb(wids, attr, null); // cancel selection
    };

    saveCssFile = (directory: string, fileName: string, data: string): void => {
        if (fileName.endsWith('vis-common-user.css')) {
            this.setState({ visCommonCss: data });
        } else if (fileName.endsWith('vis-user.css')) {
            this.setState({ visUserCss: data });
        }

        void this.socket.writeFile64(directory, fileName, data);
    };

    showConfirmDialog(confirmDialog: {
        message: string;
        title: string;
        icon: string;
        width: number;
        callback: (isYes: boolean) => void;
    }): void {
        this.setState({ confirmDialog });
    }

    showCodeDialog(codeDialog: {
        code: string;
        title: string;
        mode: 'json' | 'html' | 'javascript' | 'text' | 'css';
    }): void {
        this.setState({ showCodeDialog: codeDialog });
    }

    setMarketplaceDialog = (marketplaceDialog: Partial<MarketplaceDialogProps>): void =>
        this.setState({ marketplaceDialog });

    installWidget = async (widgetId: string, id: string): Promise<void> => {
        if (window.VisMarketplace?.api) {
            const project = deepClone(store.getState().visProject);
            const marketplaceWidget = await window.VisMarketplace.api.apiGetWidgetRevision(widgetId, id);
            if (!project.___settings.marketplace) {
                project.___settings.marketplace = [];
            }
            const widgetIndex = project.___settings.marketplace.findIndex(
                item => item.widget_id === marketplaceWidget.widget_id,
            );
            if (widgetIndex === -1) {
                project.___settings.marketplace.push(marketplaceWidget);
            } else {
                project.___settings.marketplace[widgetIndex] = marketplaceWidget;
            }
            await this.changeProject(project);
        }
    };

    uninstallWidget = async (widget: string): Promise<void> => {
        const project = deepClone(store.getState().visProject);
        const marketplace = project.___settings.marketplace;
        const widgetIndex = marketplace ? marketplace.findIndex(item => item.id === widget) : -1;
        if (marketplace && widgetIndex !== -1) {
            marketplace.splice(widgetIndex, 1);
        }
        await this.changeProject(project);
    };

    static importMarketplaceWidget(
        project: Project,
        view: string,
        widgets: (GroupWidget | SingleWidget)[],
        id: string,
        x: number | null,
        y: number | null,
        widgetId?: AnyWidgetId,
        oldData?: WidgetData,
        oldStyle?: WidgetStyle,
    ): Project {
        const newWidgets: Record<AnyWidgetId, Widget> = {};

        widgets.forEach(_widget => {
            if (_widget.isRoot) {
                const revision = store.getState().visProject.___settings.marketplace?.find(item => item.id === id);
                if (revision) {
                    _widget.marketplace = deepClone(revision);
                }
            }
            if (isGroup(_widget)) {
                let newKey: AnyWidgetId = getNewGroupId(store.getState().visProject);
                if (_widget.isRoot) {
                    if (widgetId && oldData && oldStyle) {
                        newKey = widgetId;
                        oldData.members = _widget.data.members;
                        _widget.data = oldData as GroupData;
                        _widget.style = oldStyle;
                    } else {
                        _widget.style.top = y;
                        _widget.style.left = x;
                    }
                }
                newWidgets[newKey] = _widget;
                // find all widgets that belong to this group and change groupid
                let w;
                do {
                    w = widgets.find(item => item.groupid === _widget._id);
                    if (w) {
                        w.groupid = newKey as GroupWidgetId;
                    }
                } while (w);
            } else {
                const newKey = getNewWidgetId(store.getState().visProject);
                newWidgets[newKey as GroupWidgetId] = _widget;
                const groupId = _widget.groupid;
                const members = groupId ? newWidgets[groupId]?.data?.members : undefined;
                if (_widget.grouped && members) {
                    // find group
                    const pos = members.indexOf(_widget._id as AnyWidgetId);
                    if (pos !== -1) {
                        members[pos] = newKey;
                    }
                }
            }
        });

        (Object.keys(newWidgets) as AnyWidgetId[]).forEach(wid => delete newWidgets[wid]._id);

        (project[view].widgets as Record<AnyWidgetId, Widget>) = { ...project[view].widgets, ...newWidgets };
        return project;
    }

    addMarketplaceWidget = async (
        id: string,
        x: number | null,
        y: number | null,
        widgetId?: AnyWidgetId,
        oldData?: WidgetData,
        oldStyle?: WidgetStyle,
    ): Promise<void> => {
        const project = deepClone(store.getState().visProject);
        const revision = store.getState().visProject.___settings.marketplace?.find(item => item.id === id);
        if (!revision) {
            return;
        }
        const widgets = deepClone(revision.widget);
        Editor.importMarketplaceWidget(
            project,
            this.state.selectedView,
            widgets,
            id,
            x,
            y,
            widgetId,
            oldData,
            oldStyle,
        );
        await this.changeProject(project);
    };

    updateWidget = async (id: AnyWidgetId): Promise<void> => {
        const project = deepClone(store.getState().visProject);
        const widget = project[this.state.selectedView].widgets[id];
        const widgetMarketplace = widget?.marketplace;
        if (widgetMarketplace) {
            const revision = store
                .getState()
                .visProject.___settings.marketplace?.find(item => item.widget_id === widgetMarketplace.widget_id);
            const marketplace: MarketplaceWidgetRevision | null = revision ? deepClone(revision) : null;
            await this.deleteWidgetsAction();
            if (marketplace) {
                await this.addMarketplaceWidget(marketplace.id, null, null, id, widget.data, widget.style);
            }
        }
    };

    renderAskAboutIncludeDialog(): React.JSX.Element | null {
        if (this.state.askAboutInclude) {
            return (
                <Dialog
                    open={!0}
                    onClose={() => this.setState({ askAboutInclude: null })}
                >
                    <DialogTitle id="alert-dialog-title">{I18n.t('Include widget?')}</DialogTitle>
                    <DialogContent>
                        <DialogContentText>
                            {I18n.t(
                                'Do you want to include "%s" widget into "%s"?',
                                this.state.askAboutInclude.wid,
                                this.state.askAboutInclude.toWid,
                            )}
                        </DialogContentText>
                    </DialogContent>
                    <DialogActions>
                        <Button
                            variant="outlined"
                            onClick={() => {
                                const project = deepClone(store.getState().visProject);
                                const toWid = this.state.askAboutInclude?.toWid;
                                if (!toWid) {
                                    return;
                                }
                                project[this.state.selectedView].widgets[toWid].data.doNotWantIncludeWidgets = true;
                                void this.changeProject(project, true).then(() =>
                                    this.setState({ askAboutInclude: null }),
                                );
                            }}
                        >
                            {I18n.t('Do not ask again')}
                        </Button>
                        <Button
                            variant="contained"
                            onClick={() => {
                                const askAboutInclude = this.state.askAboutInclude;
                                this.setState({ askAboutInclude: null });
                                askAboutInclude?.cb(askAboutInclude.wid, askAboutInclude.toWid);
                            }}
                            color="primary"
                            autoFocus
                            startIcon={<AddIcon />}
                        >
                            {I18n.t('Add')}
                        </Button>
                        <Button
                            variant="contained"
                            onClick={() => this.setState({ askAboutInclude: null })}
                            color="grey"
                            startIcon={<CloseIcon />}
                        >
                            {I18n.t('Cancel')}
                        </Button>
                    </DialogActions>
                </Dialog>
            );
        }

        return null;
    }

    askAboutInclude = (
        wid: AnyWidgetId,
        toWid: AnyWidgetId,
        cb: (wid: AnyWidgetId, toWid: AnyWidgetId) => void,
    ): void => this.setState({ askAboutInclude: { wid, toWid, cb } });

    renderTabs(): React.JSX.Element {
        const { visProject } = store.getState();
        // every view once: the tabs are keyed by their view, and two with the same key end the editor in
        // "Maximum update depth exceeded"
        const views = visProject.___settings.openedViews.filter(
            (view, index, list) => !!visProject[view] && list.indexOf(view) === index,
        );

        return (
            <div style={styles.tabsContainer}>
                {this.state.hidePalette || this.state.narrowLayout ? (
                    <Tooltip
                        title={I18n.t('Show palette')}
                        slotProps={{ popper: { sx: { pointerEvents: 'none' } } }}
                    >
                        <div style={styles.tabButton}>
                            <IconButton
                                size="small"
                                color={this.state.floatingPanel === 'palette' ? 'primary' : undefined}
                                onClick={() => {
                                    if (this.state.narrowLayout) {
                                        this.toggleFloatingPanel('palette');
                                        return;
                                    }
                                    window.localStorage.removeItem('Vis.hidePalette');
                                    this.setState({ hidePalette: false });
                                }}
                            >
                                <IconPalette />
                            </IconButton>
                        </div>
                    </Tooltip>
                ) : null}
                {!this.state.showCode ? (
                    <Tooltip
                        title={I18n.t('Toggle runtime')}
                        slotProps={{ popper: { sx: { pointerEvents: 'none' } } }}
                    >
                        <div style={styles.tabButton}>
                            <IconButton
                                onClick={() => this.setState({ editMode: !this.state.editMode })}
                                size="small"
                                disabled={!!this.state.selectedGroup}
                                style={this.state.selectedGroup ? { opacity: 0.5 } : undefined}
                            >
                                <IconPlayPause
                                    running={!this.state.editMode}
                                    style={{ color: this.state.editMode ? 'green' : 'red' }}
                                />
                            </IconButton>
                        </div>
                    </Tooltip>
                ) : null}
                <Tooltip
                    title={I18n.t('Show view')}
                    slotProps={{ popper: { sx: { pointerEvents: 'none' } } }}
                >
                    <div style={styles.tabButton}>
                        <IconButton
                            onClick={() => this.setViewsManager(true)}
                            size="small"
                            disabled={!!this.state.selectedGroup}
                        >
                            <Layers style={views.length ? undefined : styles.iconBlink} />
                        </IconButton>
                    </div>
                </Tooltip>
                <ViewTabsDnd onMove={(view, before) => void this.moveOpenedView(view, before)}>
                    <Tabs
                        value={
                            this.state.selectedView === 'null' ||
                            this.state.selectedView === 'undefined' ||
                            !this.state.selectedView
                                ? views[0] || ''
                                : this.state.selectedView
                        }
                        style={{
                            width: `calc(100% - ${68 + (!this.state.showCode ? 40 : 0) + (this.state.hidePalette || this.state.narrowLayout ? 40 : 0) + (this.state.hideAttributes || this.state.narrowLayout ? 40 : 0) + (!this.state.aiOpen ? 40 : 0)}px)`,
                        }}
                        sx={styles.viewTabs}
                        variant="scrollable"
                        scrollButtons="auto"
                    >
                        {views.map(view => {
                            const isGroupEdited = !!this.state.selectedGroup && view === this.state.selectedView;
                            const viewSettings = isGroupEdited ? {} : store.getState().visProject[view].settings || {};
                            let icon = viewSettings.navigationIcon || viewSettings.navigationImage;
                            if (icon?.startsWith('_PRJ_NAME/')) {
                                icon = `../${this.adapterName}.${this.instance}/${this.state.projectName}${icon.substring(9)}`; // "_PRJ_NAME".length = 9
                            }

                            return (
                                <DraggableViewTab
                                    view={view}
                                    component="span"
                                    disabled={!!this.state.selectedGroup && view !== this.state.selectedView}
                                    label={
                                        <Box
                                            component="span"
                                            style={Utils.getStyle(
                                                this.state.theme,
                                                isGroupEdited && styles.groupEditTab,
                                                styles.tabsName,
                                            )}
                                        >
                                            {icon ? (
                                                <Icon
                                                    src={icon}
                                                    style={styles.listItemIcon}
                                                />
                                            ) : null}
                                            {isGroupEdited
                                                ? `${I18n.t('Group %s', this.state.selectedGroup)}`
                                                : viewSettings.navigationTitle || view}
                                            <Tooltip
                                                title={isGroupEdited ? I18n.t('Close group editor') : I18n.t('Hide')}
                                                slotProps={{ popper: { sx: { pointerEvents: 'none' } } }}
                                            >
                                                <span>
                                                    <IconButton
                                                        size="small"
                                                        disabled={
                                                            !!this.state.selectedGroup &&
                                                            view !== this.state.selectedView
                                                        }
                                                        onClick={e => {
                                                            e.stopPropagation();
                                                            if (isGroupEdited) {
                                                                this.setState({ selectedGroup: null });
                                                            } else {
                                                                void this.toggleView(view, false);
                                                            }
                                                        }}
                                                    >
                                                        <CloseIcon fontSize="small" />
                                                    </IconButton>
                                                </span>
                                            </Tooltip>
                                        </Box>
                                    }
                                    sx={styles.viewTab}
                                    value={view}
                                    onClick={() => this.changeView(view)}
                                    key={view}
                                    // wrapped
                                />
                            );
                        })}
                    </Tabs>
                </ViewTabsDnd>
                <IconButton
                    onClick={() => this.toggleCode()}
                    size="small"
                    style={{
                        ...styles.tabButton,
                        cursor: 'default',
                        opacity: this.state.showCode ? 1 : 0,
                        width: 34,
                        height: 34,
                    }}
                >
                    {this.state.showCode ? <CodeOffIcon /> : <CodeIcon />}
                </IconButton>
                {views.length > 1 ? (
                    <Tooltip
                        title={I18n.t('Close all but current view')}
                        slotProps={{ popper: { sx: { pointerEvents: 'none' } } }}
                    >
                        <div style={styles.tabButton}>
                            <IconButton
                                size="small"
                                onClick={() => {
                                    const project = deepClone(store.getState().visProject);
                                    project.___settings.openedViews = [this.state.selectedView];
                                    void this.changeProject(project, true);
                                }}
                            >
                                <ClearAllIcon />
                            </IconButton>
                        </div>
                    </Tooltip>
                ) : null}
                {this.renderAiButton()}
                {this.state.hideAttributes || this.state.narrowLayout ? (
                    <Tooltip
                        title={I18n.t('Show attributes')}
                        slotProps={{ popper: { sx: { pointerEvents: 'none' } } }}
                    >
                        <div style={styles.tabButton}>
                            <IconButton
                                size="small"
                                color={this.state.floatingPanel === 'attributes' ? 'primary' : undefined}
                                onClick={() => {
                                    if (this.state.narrowLayout) {
                                        this.toggleFloatingPanel('attributes');
                                        return;
                                    }
                                    window.localStorage.removeItem('Vis.hideAttributes');
                                    this.setState({ hideAttributes: false });
                                }}
                            >
                                <IconAttributes />
                            </IconButton>
                        </div>
                    </Tooltip>
                ) : null}
            </div>
        );
    }

    /** The handle that opens the assistant; it sits in the tabs, so it covers nothing in the attributes (#739) */
    renderAiButton(): React.JSX.Element | null {
        if (this.state.aiOpen) {
            return null;
        }
        return (
            <Tooltip
                title={I18n.t('vis_ai_title')}
                slotProps={{ popper: { sx: { pointerEvents: 'none' } } }}
            >
                <div style={styles.tabButton}>
                    <IconButton
                        size="small"
                        color="primary"
                        onClick={() => {
                            window.localStorage.setItem('Vis.aiOpen', 'true');
                            this.setState({ aiOpen: true });
                        }}
                    >
                        <AiIcon />
                    </IconButton>
                </div>
            </Tooltip>
        );
    }

    /** The assistant beside the work area, which is where it can be watched while it builds */
    renderAiPanel(): React.JSX.Element | null {
        if (!this.state.aiOpen) {
            return null;
        }
        return (
            <div
                style={{
                    width: 380,
                    flexShrink: 0,
                    height: '100%',
                    borderLeft: `1px solid ${this.state.theme.palette.divider}`,
                    background: this.state.theme.palette.background.paper,
                }}
            >
                <React.Suspense fallback={null}>
                    <AiChatPanel
                        socket={this.socket}
                        instance={`${this.adapterName}.${this.instance}`}
                        selectedView={this.state.selectedView}
                        theme={this.state.theme}
                        changeProject={this.changeProject}
                        openView={view => {
                            this.changeView(view).catch(e => console.error(`Cannot open the view: ${e as Error}`));
                        }}
                        selectWidgets={(view, widgets) => {
                            if (view !== this.state.selectedView) {
                                this.changeView(view)
                                    .then(() => this.setSelectedWidgets(widgets))
                                    .catch(e => console.error(`Cannot open the view: ${e as Error}`));
                            } else {
                                void this.setSelectedWidgets(widgets);
                            }
                        }}
                        onClose={() => {
                            window.localStorage.setItem('Vis.aiOpen', 'false');
                            this.setState({ aiOpen: false });
                        }}
                    />
                </React.Suspense>
            </div>
        );
    }

    /** Palette or attributes over the view, at the edge their column would have stood at */
    renderFloatingPanel(): React.JSX.Element | null {
        const panel = this.state.floatingPanel;
        if (!this.state.narrowLayout || !panel) {
            return null;
        }
        return (
            <Paper
                elevation={8}
                square
                style={{
                    position: 'absolute',
                    top: 0,
                    bottom: 0,
                    [panel === 'palette' ? 'left' : 'right']: 0,
                    // a strip of the view stays free beside it on a phone, too
                    width: 'min(360px, calc(100% - 48px))',
                    // above the widgets of the view, below the menus and dialogs the panels open themselves
                    zIndex: 1200,
                    visibility: this.state.paletteDragging ? 'hidden' : undefined,
                }}
            >
                {panel === 'palette' ? this.renderPalette() : this.renderAttributes()}
            </Paper>
        );
    }

    renderPalette(): React.JSX.Element {
        return (
            <div
                className="vis-editor-column"
                style={{
                    ...styles.block,
                    ...(this.getToolbarHeight() === 'narrow' ? styles.blockNarrow : undefined),
                    ...(this.getToolbarHeight() === 'veryNarrow' ? styles.blockVeryNarrow : undefined),
                    ...this.state.theme.classes.lightedPanel,
                    // square corners on purpose: a rounded panel reads as dated in this editor
                    border: `1px solid ${this.state.theme.palette.divider}`,
                    display: this.state.hidePalette && !this.state.narrowLayout ? 'none' : undefined,
                }}
            >
                {this.state.widgetsLoaded !== Runtime.WIDGETS_LOADING_STEP_ALL_LOADED ? (
                    <LinearProgress
                        variant="indeterminate"
                        value={(this.state.loadingProgress.step / this.state.loadingProgress.total) * 100}
                    />
                ) : null}
                <Palette
                    theme={this.state.theme}
                    widgetsLoaded={this.state.widgetsLoaded === Runtime.WIDGETS_LOADING_STEP_ALL_LOADED}
                    onHide={() => {
                        // floating, the panel is only closed: the choice for the columns stays as it was
                        if (this.state.narrowLayout) {
                            this.setState({ floatingPanel: null });
                            return;
                        }
                        window.localStorage.setItem('Vis.hidePalette', 'true');
                        this.setState({ hidePalette: true });
                    }}
                    pinButton={this.renderPinButton()}
                    uninstallWidget={this.uninstallWidget}
                    setMarketplaceDialog={this.setMarketplaceDialog}
                    updateWidgets={this.updateWidgets}
                    selectedView={this.state.selectedView}
                    changeView={this.changeView}
                    changeProject={this.changeProject}
                    socket={this.socket}
                    editMode={this.state.editMode}
                    themeType={this.state.themeType}
                />
            </div>
        );
    }

    renderWorkspace(): React.JSX.Element {
        const visEngine = this.getVisEngine();

        return (
            <div
                key="engine"
                // Fills the pane of the splitter, so the canvas below has a definite height to take its share
                // of. Without it the wrapper is only as tall as the tabs and every percentage height inside
                // resolves to `auto`.
                style={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' }}
            >
                {this.renderTabs()}
                <div
                    ref={this.canvasRef}
                    style={{
                        ...styles.canvas,
                        overflow: this.state.editMode
                            ? 'auto'
                            : store.getState().visProject.___settings?.bodyOverflow || 'auto',
                        // In edit mode the room for the scrollbar is kept free. A widget whose height follows
                        // its width - a responsive layout of a widget set, say - otherwise flickers: it grows
                        // a little too tall, the bar appears, the canvas is 10px narrower, the widget becomes
                        // shorter, the bar goes, and it starts over. In the runtime the page belongs to the
                        // project, so nothing is reserved there.
                        scrollbarGutter: this.state.editMode ? 'stable' : undefined,
                    }}
                >
                    {this.state.showCode ? <pre>{JSON.stringify(store.getState().visProject, null, 2)}</pre> : null}
                    <ViewDrop
                        editMode={this.state.editMode}
                        paneRef={this.canvasRef}
                    >
                        <div
                            id="vis-react-container"
                            style={{
                                position: 'relative',
                                display: this.state.showCode ? 'none' : 'block',
                                width: '100%',
                                height: '100%',
                            }}
                        >
                            <VisContextMenu
                                disabled={!this.state.editMode || this.state.ignoreMouseEvents}
                                selectedWidgets={this.state.selectedWidgets}
                                deleteWidgets={this.deleteWidgets}
                                setSelectedWidgets={this.setSelectedWidgets}
                                cutWidgets={this.cutWidgets}
                                copyWidgets={this.copyWidgets}
                                pasteWidgets={this.pasteWidgets}
                                orderWidgets={this.orderWidgets}
                                widgetsClipboard={this.state.widgetsClipboard}
                                selectedView={this.state.selectedView}
                                changeProject={this.changeProject}
                                lockWidgets={this.lockWidgets}
                                groupWidgets={this.groupWidgets}
                                ungroupWidgets={this.ungroupWidgets}
                                setSelectedGroup={this.setSelectedGroup}
                                setMarketplaceDialog={this.setMarketplaceDialog}
                                themeType={this.state.themeType}
                            >
                                {visEngine}
                            </VisContextMenu>
                        </div>
                    </ViewDrop>
                </div>
            </div>
        );
    }

    renderAttributes(): React.JSX.Element {
        return (
            <div
                className="vis-editor-column"
                style={{
                    ...styles.block,
                    ...(this.getToolbarHeight() === 'narrow' ? styles.blockNarrow : undefined),
                    ...(this.getToolbarHeight() === 'veryNarrow' ? styles.blockVeryNarrow : undefined),
                    ...this.state.theme.classes.lightedPanel,
                    // square corners on purpose: a rounded panel reads as dated in this editor
                    border: `1px solid ${this.state.theme.palette.divider}`,
                }}
            >
                <Attributes
                    theme={this.state.theme}
                    selectedView={this.state.selectedView}
                    userGroups={this.state.userGroups}
                    changeProject={this.changeProject}
                    openedViews={store.getState().visProject.___settings.openedViews}
                    projectName={this.state.projectName}
                    themeType={this.state.themeType}
                    selectedWidgets={this.state.editMode ? this.state.selectedWidgets : []}
                    selectedSection={
                        this.state.editMode &&
                        this.state.selectedSection &&
                        this.state.selectedSection.view === this.state.selectedView
                            ? this.state.selectedSection.id
                            : null
                    }
                    widgetsLoaded={this.state.widgetsLoaded === Runtime.WIDGETS_LOADING_STEP_ALL_LOADED}
                    copySection={this.copySection}
                    duplicateSection={this.duplicateSection}
                    insertSectionTransfer={this.insertSectionTransfer}
                    socket={this.socket}
                    fonts={this.state.fonts}
                    adapterName={this.adapterName}
                    instance={this.instance}
                    cssClone={this.cssClone}
                    onPxToPercent={this.onPxToPercent}
                    onPercentToPx={this.onPercentToPx}
                    saveCssFile={this.saveCssFile}
                    editMode={this.state.editMode}
                    onHide={() => {
                        if (this.state.narrowLayout) {
                            this.setState({ floatingPanel: null });
                            return;
                        }
                        window.localStorage.setItem('Vis.hideAttributes', 'true');
                        this.setState({ hideAttributes: true });
                    }}
                    pinButton={this.renderPinButton()}
                    adapterId={this.adapterId}
                    additionalSets={VisWidgetsCatalog.additionalSets || {}}
                />
            </div>
        );
    }

    renderConfirmDialog(): React.JSX.Element | null {
        if (this.state.confirmDialog) {
            return (
                <ConfirmDialog
                    text={this.state.confirmDialog.message}
                    title={this.state.confirmDialog.title}
                    fullWidth={false}
                    ok={I18n.t('Ok')}
                    onClose={isYes => {
                        const callback = this.state.confirmDialog?.callback;
                        this.setState({ confirmDialog: null }, () => typeof callback === 'function' && callback(isYes));
                    }}
                />
            );
        }

        return null;
    }

    renderShowCodeDialog(): React.JSX.Element | null {
        if (this.state.showCodeDialog !== null) {
            return (
                <CodeDialog
                    themeType={this.state.themeType}
                    onClose={() => this.setState({ showCodeDialog: null })}
                    title={this.state.showCodeDialog.title}
                    code={this.state.showCodeDialog.code}
                    mode={this.state.showCodeDialog.mode}
                />
            );
        }

        return null;
    }

    renderShowProjectUpdateDialog(): React.JSX.Element | null {
        if (!this.state.showProjectUpdateDialog) {
            return null;
        }
        return (
            <ConfirmDialog
                text={I18n.t('Project was updated by another browser instance. Do you want to reload it?')}
                title={I18n.t('Project was updated')}
                fullWidth={false}
                onClose={result =>
                    this.setState({ showProjectUpdateDialog: false }, () => {
                        if (result) {
                            void this.loadProject(this.state.projectName);
                        }
                    })
                }
            />
        );
    }

    renderCreateFirstProjectDialog(): React.JSX.Element | null {
        return this.state.createFirstProjectDialog ? (
            <CreateFirstProjectDialog
                onClose={() => this.setState({ createFirstProjectDialog: false })}
                addProject={this.addProject}
            />
        ) : null;
    }

    renderUpdateDialog(): React.JSX.Element | null {
        if (!this.state.updateWidgetsDialog) {
            return null;
        }
        const widgets: {
            name: string;
            widgets: AnyWidgetId[];
        }[] = [];
        Object.keys(store.getState().visProject).forEach(view => {
            if (view !== '___settings') {
                const viewWidgets: {
                    name: string;
                    widgets: AnyWidgetId[];
                } = {
                    name: view,
                    widgets: [],
                };
                const pWidgets = store.getState().visProject[view].widgets;
                (Object.keys(pWidgets) as AnyWidgetId[]).forEach(widget => {
                    if (
                        this.state.updateWidgetsDialog &&
                        pWidgets[widget].marketplace?.widget_id === this.state.updateWidgetsDialog.widget_id &&
                        pWidgets[widget].marketplace?.version !== this.state.updateWidgetsDialog.version
                    ) {
                        viewWidgets.widgets.push(widget);
                    }
                });
                if (viewWidgets.widgets.length) {
                    widgets.push(viewWidgets);
                }
            }
        });
        return (
            <ConfirmDialog
                fullWidth={false}
                title={I18n.t('Update widgets')}
                text={
                    <>
                        <div>{I18n.t('Are you sure to update widgets:')}</div>
                        <div>
                            {widgets.map(view => (
                                <div key={view.name}>
                                    <b>
                                        {view.name}
                                        {': '}
                                    </b>
                                    {view.widgets.join(', ')}
                                </div>
                            ))}
                        </div>
                    </>
                }
                ok={I18n.t('Update')}
                dialogName="updateDialog"
                suppressQuestionMinutes={5}
                onClose={isYes => {
                    if (isYes) {
                        if (this.state.updateWidgetsDialog) {
                            void this.updateWidgetsAction(this.state.updateWidgetsDialog, widgets);
                        }
                    }
                    this.setState({ updateWidgetsDialog: false });
                }}
            />
        );
    }

    setLoadingText = (text: string | null): void => {
        if (!text) {
            this.setState({ loadingText: '' });
        } else {
            this.setState({ loadingText: I18n.t(text) });
        }
    };

    renderDeleteDialog(): React.JSX.Element | null {
        return this.state.deleteWidgetsDialog ? (
            <ConfirmDialog
                fullWidth={false}
                title={I18n.t('Delete widgets')}
                text={I18n.t('Are you sure to delete widgets %s?', this.state.selectedWidgets.join(', '))}
                ok={I18n.t('Delete')}
                dialogName="deleteDialog"
                suppressQuestionMinutes={5}
                onClose={isYes => {
                    if (isYes) {
                        void this.deleteWidgetsAction();
                    }
                    this.setState({ deleteWidgetsDialog: false });
                }}
            />
        ) : null;
    }

    renderMessageDialog(): React.JSX.Element | null {
        return this.state.messageDialog ? (
            <MessageDialog
                text={this.state.messageDialog.text}
                title={this.state.messageDialog.title}
                onClose={() => {
                    if (!this.state.messageDialog?.noClose) {
                        this.setState({ messageDialog: null });
                    }
                }}
            />
        ) : null;
    }

    renderImportProjectDialog(): React.JSX.Element | null {
        if (!this.state.showImportDialog) {
            return null;
        }
        return (
            <ImportProjectDialog
                projects={this.state.projects || []}
                onClose={(created, newProjectName) => {
                    this.setState({ showImportDialog: false });
                    if (newProjectName) {
                        window.location.href = `edit.html?${newProjectName}`;
                    }
                }}
                openNewProjectOnCreate
                projectName={this.state.projectName}
                socket={this.socket}
                adapterName={this.adapterName}
                instance={this.instance}
                loadProject={this.loadProject}
                refreshProjects={this.refreshProjects}
            />
        );
    }

    showLegacyFileSelector = (
        callback: (data: { path: string; file: string }, userArg: any) => void,
        options: {
            path?: string;
            userArg?: any;
        },
    ): void => this.setState({ legacyFileSelector: { callback, options } });

    renderLegacyFileSelectorDialog(): React.JSX.Element | null {
        return this.state.legacyFileSelector ? (
            <SelectFileDialog
                title={I18n.t('Select file')}
                onClose={() => this.setState({ legacyFileSelector: false })}
                restrictToFolder={`${this.adapterName}.${this.instance}/${this.state.projectName}`}
                allowNonRestricted
                allowUpload
                allowDownload
                allowCreateFolder
                allowDelete
                allowView
                showToolbar
                imagePrefix="../"
                theme={this.state.theme}
                selected={this.state.legacyFileSelector.options?.path || ''}
                filterByType="images"
                onOk={_selected => {
                    let selected = Array.isArray(_selected) ? _selected[0] : _selected;
                    if (!selected) {
                        return;
                    }
                    const projectPrefix = `${this.adapterName}.${this.instance}/${this.state.projectName}/`;
                    if (selected.startsWith(projectPrefix)) {
                        selected = `_PRJ_NAME/${selected.substring(projectPrefix.length)}`;
                    } else if (selected.startsWith('/')) {
                        selected = `..${selected}`;
                    } else if (!selected.startsWith('.')) {
                        selected = `../${selected}`;
                    }
                    const parts = selected.split('/');
                    const file = parts.pop();
                    const path = `${parts.join('/')}/`;
                    this.state.legacyFileSelector &&
                        this.state.legacyFileSelector.callback(
                            { path, file: file || '' },
                            this.state.legacyFileSelector.options?.userArg,
                        );
                    this.setState({ legacyFileSelector: null });
                }}
                socket={this.socket}
            />
        ) : null;
    }

    renderLoadingText(): React.JSX.Element | null {
        if (!this.state.loadingText) {
            return null;
        }
        return (
            <Box
                component="div"
                sx={styles.loadingText}
            >
                {this.state.loadingText}
            </Box>
        );
    }

    render(): React.JSX.Element {
        if (this.state.projectDoesNotExist) {
            return (
                <StyledEngineProvider injectFirst>
                    <ThemeProvider theme={this.state.theme}>{this.renderProjectDoesNotExist()}</ThemeProvider>
                </StyledEngineProvider>
            );
        }

        if (this.state.showProjectsDialog) {
            return (
                <StyledEngineProvider injectFirst>
                    <ThemeProvider theme={this.state.theme}>{this.showSmallProjectsDialog()}</ThemeProvider>
                </StyledEngineProvider>
            );
        }

        if (!this.state.loaded || !store.getState().visProject.___settings || !this.state.userGroups) {
            return (
                <StyledEngineProvider injectFirst>
                    <ThemeProvider theme={this.state.theme}>
                        {this.renderLoadingText()}
                        {this.renderLoader()}
                    </ThemeProvider>
                </StyledEngineProvider>
            );
        }

        if (this.state.runtime) {
            return this.getVisEngine();
        }

        for (const widgetId of this.state.selectedWidgets) {
            if (!store.getState().visProject[this.state.selectedView]?.widgets[widgetId]) {
                void this.setSelectedWidgets([]);
                return <div />;
            }
        }

        return (
            <StyledEngineProvider injectFirst>
                <ThemeProvider theme={this.state.theme}>
                    <ScrollbarStyles theme={this.state.theme} />
                    <style>
                        {`
/* the header and the tabs of a column take their height, the content area takes the rest - without this
   the margins of the heading push the column past its own height and it grows a second scrollbar */
.vis-editor-column > :last-child {
    flex: 1;
    min-height: 0;
}
/* the heading brings a top margin of its own, which counts towards the height of the column and is what
   is left over for a second scrollbar - at the very top of a panel it has nothing to space out anyway */
.vis-editor-column > :first-child {
    margin-top: 0;
}
/* The columns are the chrome of the editor, not text one reads: dragging the divider between them, or a
   widget out of the palette, would otherwise sweep a selection across every label it passes - and once a
   selection stands, the browser drags THAT on the next attempt. What one types or wants to copy stays
   selectable, the fields and the code blocks say so for themselves. */
.vis-editor-column {
    user-select: none;
}
.vis-editor-column input,
.vis-editor-column textarea,
.vis-editor-column pre,
.vis-editor-column [contenteditable='true'] {
    user-select: text;
}
@keyframes colorBlink {
    0% {
        color: #FF0000;
    }
    50% {
        color: ${this.state.theme.palette.text.primary};
    }
    100% {
        color: #FF0000
    }
}`}
                    </style>
                    <Popper
                        id="vis_main_popper"
                        placement="top-start"
                        anchorEl={this.mainRef?.current}
                        open={this.hasClipboard()}
                        style={{ width: '100%', textAlign: 'center', pointerEvents: 'none' }}
                    >
                        <Paper
                            style={{
                                display: 'inline-block',
                                pointerEvents: 'initial',
                                zIndex: 1000,
                                padding: 10,
                                cursor: 'pointer',
                                opacity: 0.8,
                            }}
                            title={I18n.t('Click to close')}
                            onClick={() => this.setState({ widgetsClipboard: { widgets: {}, type: '' } })}
                        >
                            {this.state.widgetsClipboard.section
                                ? `${I18n.t('Section')} ${getSectionLabel(this.state.widgetsClipboard.section)}`
                                : Object.keys(this.state.widgetsClipboard.widgets).join(', ')}
                        </Paper>
                    </Popper>
                    <Box
                        component="div"
                        sx={styles.app}
                    >
                        <Toolbar
                            selectedView={this.state.selectedView}
                            changeView={this.changeView}
                            changeProject={this.changeProject}
                            openedViews={store.getState().visProject.___settings.openedViews}
                            toggleView={this.toggleView}
                            socket={this.socket}
                            projects={this.state.projects || []}
                            loadProject={this.loadProject}
                            projectName={this.state.projectName}
                            addProject={this.addProject}
                            renameProject={this.renameProject}
                            deleteProject={this.deleteProject}
                            needSave={this.state.needSave}
                            currentUser={this.state.currentUser}
                            themeName={this.state.themeName}
                            themeType={this.state.themeType}
                            theme={this.state.theme}
                            toggleTheme={() => this.toggleTheme()}
                            refreshProjects={this.refreshProjects}
                            viewsManager={this.state.viewsManager}
                            setViewsManager={this.setViewsManager}
                            projectsDialog={
                                this.state.projects?.length
                                    ? this.state.projectsDialog
                                    : !this.state.createFirstProjectDialog
                            }
                            setProjectsDialog={this.setProjectsDialog}
                            selectedWidgets={this.state.editMode ? this.state.selectedWidgets : []}
                            setSelectedWidgets={this.setSelectedWidgets}
                            history={this.state.history}
                            historyCursor={this.state.historyCursor}
                            undo={this.undo}
                            redo={this.redo}
                            deleteWidgets={this.deleteWidgets}
                            widgetsLoaded={this.state.widgetsLoaded === Runtime.WIDGETS_LOADING_STEP_ALL_LOADED}
                            widgetsClipboard={this.state.widgetsClipboard}
                            cutWidgets={this.cutWidgets}
                            copyWidgets={this.copyWidgets}
                            pasteWidgets={this.pasteWidgets}
                            alignWidgets={this.alignWidgets}
                            cloneWidgets={this.cloneWidgets}
                            orderWidgets={this.orderWidgets}
                            lockDragging={this.state.lockDragging}
                            // disableInteraction={this.state.disableInteraction}
                            toggleLockDragging={this.toggleLockDragging}
                            // toggleDisableInteraction={this.toggleDisableInteraction}
                            adapterName={this.adapterName}
                            selectedGroup={this.state.selectedGroup || undefined}
                            // setSelectedGroup={this.setSelectedGroup}
                            widgetHint={this.state.widgetHint}
                            toggleWidgetHint={this.toggleWidgetHint}
                            instance={this.instance}
                            editMode={this.state.editMode}
                            toolbarHeight={this.getToolbarHeight()}
                            setToolbarHeight={this.setToolbarHeight}
                            version={this.props.version}
                        />
                        <div
                            // `minHeight: 0` is what lets a flex child shrink to its share instead of
                            // growing with its content
                            style={{ display: 'flex', flexDirection: 'row', flex: 1, minHeight: 0 }}
                        >
                            <div
                                style={{ position: 'relative', flex: 1, minWidth: 0, height: '100%' }}
                                ref={this.setMainRef}
                            >
                                <EditorDnd
                                    addWidget={this.addWidget}
                                    selectedView={this.state.selectedView}
                                    addMarketplaceWidget={this.addMarketplaceWidget}
                                    onDragOverPoint={this.onPaletteDragOver}
                                    onDragActive={this.onDragActive}
                                >
                                    {/* The workspace is rendered exactly once: alone when there is no panel beside
                                        it, otherwise inside the splitter. Twice meant two copies of every widget
                                        with the same ids, the second one below the first and the page scrolled. */}
                                    {(this.state.hidePalette && this.state.hideAttributes) || this.state.narrowLayout
                                        ? this.renderWorkspace()
                                        : null}
                                    {this.renderFloatingPanel()}
                                    {(this.state.hidePalette && this.state.hideAttributes) ||
                                    this.state.narrowLayout ? null : (
                                        <ReactSplit
                                            direction={SplitDirection.Horizontal}
                                            initialSizes={
                                                this.state.hidePalette && !this.state.hideAttributes
                                                    ? [
                                                          this.state.splitSizes[0] + this.state.splitSizes[1],
                                                          this.state.splitSizes[2],
                                                      ]
                                                    : !this.state.hidePalette && this.state.hideAttributes
                                                      ? [
                                                            this.state.splitSizes[0],
                                                            this.state.splitSizes[1] + this.state.splitSizes[2],
                                                        ]
                                                      : this.state.splitSizes
                                            }
                                            minWidths={
                                                this.state.hidePalette && !this.state.hideAttributes
                                                    ? [0, 240]
                                                    : !this.state.hidePalette && this.state.hideAttributes
                                                      ? [240, 0]
                                                      : [240, 0, 240]
                                            }
                                            onResizeFinished={(gutterIdx: number, newSizes: number[]) => {
                                                let splitSizes: [number, number, number] = [0, 0, 0];
                                                if (this.state.hidePalette && !this.state.hideAttributes) {
                                                    splitSizes[0] = this.state.splitSizes[0];
                                                    splitSizes[1] = newSizes[0] - this.state.splitSizes[0];
                                                    splitSizes[2] = newSizes[1];
                                                } else if (!this.state.hidePalette && this.state.hideAttributes) {
                                                    splitSizes[0] = newSizes[0];
                                                    splitSizes[1] = newSizes[1] - this.state.splitSizes[2];
                                                    splitSizes[2] = this.state.splitSizes[2];
                                                } else {
                                                    splitSizes = newSizes as [number, number, number];
                                                }

                                                const sum = splitSizes.reduce((prev, curr) => prev + curr);
                                                if (Math.ceil(sum) !== 100) {
                                                    if (Math.ceil(sum) === 101 || Math.ceil(sum) === 99) {
                                                        // Round the first 2 sizes to 0.01 and calculate the last
                                                        splitSizes[0] = Math.round(splitSizes[0] * 100) / 100;
                                                        splitSizes[1] = Math.round(splitSizes[1] * 100) / 100;
                                                        splitSizes[2] = 100 - splitSizes[0] - splitSizes[1];
                                                        this.setState({ splitSizes });
                                                        window.localStorage.setItem(
                                                            'Vis.splitSizes',
                                                            JSON.stringify(splitSizes),
                                                        );
                                                    } else {
                                                        // https://github.com/devbookhq/splitter/issues/15
                                                        console.log(
                                                            'Decline resize, to work around bug in @devbookhq/splitter',
                                                        );
                                                        this.setState({ splitSizes: this.state.splitSizes });
                                                    }
                                                } else {
                                                    this.setState({ splitSizes });
                                                    window.localStorage.setItem(
                                                        'Vis.splitSizes',
                                                        JSON.stringify(splitSizes),
                                                    );
                                                }
                                            }}
                                            // theme={this.state.themeType === 'dark' ? GutterTheme.Dark : GutterTheme.Light}
                                            gutterClassName={
                                                this.state.themeType === 'dark' ? 'Dark visGutter' : 'Light visGutter'
                                            }
                                        >
                                            {!this.state.hidePalette ? this.renderPalette() : null}
                                            {this.renderWorkspace()}
                                            {!this.state.hideAttributes ? this.renderAttributes() : null}
                                        </ReactSplit>
                                    )}
                                </EditorDnd>
                            </div>
                            {this.renderAiPanel()}
                        </div>
                    </Box>
                    {this.renderLoadingText()}
                    {this.renderCreateFirstProjectDialog()}
                    {this.renderDeleteDialog()}
                    {this.renderUpdateDialog()}
                    {this.renderAlertDialog()}
                    {this.renderConfirmDialog()}
                    {this.renderShowCodeDialog()}
                    {this.renderShowProjectUpdateDialog()}
                    {this.renderMessageDialog()}
                    {this.renderLegacyFileSelectorDialog()}
                    {this.renderAskAboutIncludeDialog()}
                    {this.state.widgetsLoaded === Runtime.WIDGETS_LOADING_STEP_ALL_LOADED &&
                    store.getState().visProject?.___settings ? (
                        <MissingWidgetsDialog
                            // what is missing is worked out once per project, when its widget sets are loaded
                            key={this.state.projectName}
                            socket={this.socket}
                            project={store.getState().visProject}
                            isKnown={Editor.isWidgetTypeKnown}
                            incompatibleSets={this.state.incompatibleSets || []}
                            adapterName={this.adapterName}
                            instance={this.instance}
                            onClose={() => this.acknowledgeIncompatibleSets()}
                        />
                    ) : null}
                    {this.state.marketplaceDialog ? (
                        <MarketplaceDialog
                            onClose={() => this.setState({ marketplaceDialog: false })}
                            installWidget={this.installWidget}
                            updateWidgets={this.updateWidgets}
                            installedWidgets={store.getState().visProject?.___settings.marketplace || []}
                            {...this.state.marketplaceDialog}
                            themeName={this.state.themeName}
                        />
                    ) : null}
                </ThemeProvider>
            </StyledEngineProvider>
        );
    }
}
