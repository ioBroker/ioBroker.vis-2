import React, { Component } from 'react';

import {
    Accordion,
    AccordionDetails,
    AccordionSummary,
    Checkbox,
    Button,
    IconButton,
    Tooltip,
    Box,
} from '@mui/material';

import {
    ArrowDownward,
    ArrowUpward,
    ExpandMore as ExpandMoreIcon,
    Lock as LockIcon,
    FilterAlt as FilterAltIcon,
    Colorize as ColorizeIcon,
    Code as CodeIcon,
    Info as InfoIcon,
    Add,
    LinkOff,
    Link as LinkIcon,
    ContentCopy,
    Visibility as VisibilityIcon,
    Tune as TuneIcon,
    AspectRatio as AspectRatioIcon,
    TextFields as TextFieldsIcon,
    FormatColorFill as FormatColorFillIcon,
    BorderStyle as BorderStyleIcon,
    Padding as PaddingIcon,
    History as HistoryIcon,
    AddAlert as AddAlertIcon,
} from '@mui/icons-material';

import { IconTrash, I18n, Icon, Utils, type Connection, type ThemeType } from '@iobroker/gui-components';

import { store, recalculateFields, updateWidget, selectWidget } from '@/Store';

import {
    type WidgetAttributeInfoStored,
    type WidgetAttributeIterable,
    type WidgetAttributesGroupInfoStored,
    type WidgetType,
    getWidgetTypes,
    parseAttributes,
} from '@/Vis/visWidgetsCatalog';
import BasicGroup from '@/Vis/Widgets/Basic/BasicGroup';
import { deepClone } from '@/Utilities/utils';
import type {
    AnyWidgetId,
    Project,
    Widget as SingleGroupWidget,
    VisTheme,
    WidgetData,
    WidgetStyle,
    GroupData,
    RxWidgetInfoGroup,
    AdditionalIconSet,
} from '@iobroker/types-vis-2';

import commonStyles from '@/Utilities/styles';
import WidgetField from './WidgetField';
import IODialog from '../../Components/IODialog';
import WidgetCSS from './WidgetCSS';
import WidgetJS from './WidgetJS';
import WidgetBindingField from './WidgetBindingField';
import FieldHelp, { hasFieldHelp } from '../FieldHelp';
import { isDevServer } from '@/Utilities/devServer';
import { hasOwnNameAttribute, widgetNameAttr } from '@/Vis/visWidgetName';
import { STATE_CONDITIONS } from '@/Vis/visConditions';
import { AGE_CONDITIONS, MAX_MORE_CONDITIONS } from '@/Vis/visVisibility';

/**
 * The mark in front of the name of a group, so that a group is found by its shape and not by reading every
 * label. Keyed by `group.<name>` for a group and by the plain name for everything else.
 *
 * `common` is the group a widget declares itself, and it is the only one whose icon says "the settings of this
 * widget" rather than naming a kind of CSS.
 */
const ICONS: Record<string, React.JSX.Element> = {
    'group.fixed': <FilterAltIcon fontSize="small" />,
    'group.common': <TuneIcon fontSize="small" />,
    'group.visibility': <VisibilityIcon fontSize="small" />,
    // position, size and z-index - what the box is and where it sits
    'group.css_common': <AspectRatioIcon fontSize="small" />,
    'group.css_font_text': <TextFieldsIcon fontSize="small" />,
    'group.css_background': <FormatColorFillIcon fontSize="small" />,
    'group.css_border': <BorderStyleIcon fontSize="small" />,
    // padding, margin and the shadow around the box
    'group.css_shadow_padding': <PaddingIcon fontSize="small" />,
    'group.last_change': <HistoryIcon fontSize="small" />,
    'group.signals': <AddAlertIcon fontSize="small" />,
    locked: <LockIcon fontSize="small" />,
};

type GroupAction = 'add' | 'delete' | 'down' | 'up' | 'clone';

/** The edge length of the little preview in the header of the attributes panel */
const WIDGET_ICON_HEIGHT = 28;

/** How the state of a condition of the visibility can be compared */
const VISIBILITY_CONDITIONS: string[] = [...STATE_CONDITIONS, ...AGE_CONDITIONS];

/** The `error` of a field with a time of the day; a binding says its time only at runtime */
function timeError(attr: string): string {
    return `data["${attr}"] && !data["${attr}"].includes("{") && !/^\\s*([01]?\\d|2[0-3]):[0-5]\\d\\s*$|^\\s*24:00\\s*$/.test(data["${attr}"]) ? "Enter the time as HH:MM" : ""`;
}

const IMAGE_TYPES = ['.png', '.jpg', '.svg', '.gif', '.apng', '.avif', '.webp'];

const styles: Record<string, any> = {
    groupSurface: (theme: VisTheme): React.CSSProperties => ({
        backgroundColor: theme.palette.mode === 'dark' ? 'rgba(255, 255, 255, 0.05)' : 'rgba(0, 0, 0, 0.04)',
    }),
    accordionRoot: {
        // Surfaces instead of lines: the group header carries its own background, so the border MUI
        // draws above and below every accordion is only noise. A 2px gap lets the darker panel show
        // through between the groups - that sliver is the separator, not a drawn line.
        border: 'none',
        p: 0,
        // after `m: 0`, otherwise the shorthand wipes it again
        m: 0,
        marginBottom: '2px',
        minHeight: 'initial',
        '&:before': {
            opacity: 0,
        },
    },
    checkBox: {
        marginTop: '-4px !important',
    },
    emptyMoreIcon: {
        width: 24,
        height: 24,
    },
    fieldTitle: {
        width: 190,
        fontSize: '80%',
        position: 'relative',
        lineHeight: '21px',
        // The label and its control share one centre line. A table cell inherits `middle` from the table
        // anyway, but only as long as nothing in between says otherwise - saying it here is what keeps a
        // label next to a tall control (a select) at the same height as one next to a short one (a checkbox).
        verticalAlign: 'middle',
    },
    fieldTitleDisabled: {
        opacity: 0.8,
    },
    fieldTitleError: (theme: VisTheme) => ({
        color: theme.palette.error.main,
    }),
    colorizeDiv: {
        '& svg:hover': {
            opacity: 1,
        },
        '& svg::active': {
            transform: 'scale(0.8)',
        },
    },
    colorize: {
        display: 'none',
        float: 'right',
        right: 0,
        cursor: 'pointer',
        opacity: 0.3,
    },
    fieldRow: {
        '&:hover $colorize': {
            display: 'initial',
        },
    },
    /*
     * One height for the rows that carry a field. The controls are not all the same height - a select is
     * 20px, a text field 27, a slider 31 - and the rows followed them, so the labels went down the column in
     * an uneven rhythm. `height` on a row is a minimum: the taller controls keep their room.
     */
    fieldRowHeight: {
        height: 28,
    },
    fieldDivider: {
        width: '100%',
        height: 2,
        backgroundColor: '#999999',
    },
    groupButton: {
        width: 24,
        height: 24,
    },
    grow: {
        flexGrow: 1,
    },
    fieldInput: {
        width: '100%',
        // The control is centred in its cell instead of hanging in the line box the cell would otherwise
        // build. MUI gives a `FormControl` `vertical-align: top`, so a control shorter than that line box -
        // a checkbox is 16px against 22px - sat at its top, three pixels above the label next to it.
        display: 'flex',
        alignItems: 'center',
    },
    /** The other half of `fieldTitle`: both cells centre their content, so the two sit on one line */
    fieldValue: {
        verticalAlign: 'middle',
    },
    // like the palette: the rows sit flush and read as a list, not as separate boxes
    groupSummary: {
        padding: '2px',
        paddingLeft: '8px',
    },
    groupSummaryExpanded: {
        padding: '2px',
        paddingLeft: '8px',
    },
    accordionOpenedSummary: {
        fontWeight: 'bold',
    },
    lightedPanel: (theme: VisTheme) => theme.classes.lightedPanel,
    accordionDetails: (theme: VisTheme) => ({
        ...theme.classes.lightedPanel,
        borderRadius: '0 0 4px 4px',
        flexDirection: 'column',
        p: 0,
        m: 0,
    }),
    infoIcon: {
        verticalAlign: 'middle',
        marginLeft: 3,
        // the size of the label, not the 24px an MUI icon brings: at that size it was taller than the row it
        // sits in and pushed that one row apart from all the others
        width: 16,
        height: 16,
    },
    bindIconSpan: {
        verticalAlign: 'middle',
        marginLeft: 3,
        float: 'right',
        cursor: 'pointer',
    },
    bindIcon: {
        width: 16,
        height: 16,
    },
    smallImageDiv: {
        width: 30,
        height: 30,
        display: 'inline-block',
        float: 'right',
    },
    smallImage: {
        maxWidth: '100%',
        maxHeight: '100%',
    },
    /*
     * The name plate of the selected widget: one row, one line, as high as the space the group list below
     * leaves for it (`calc(100% - 34px)`). Everything in it keeps its size except the widget title, which
     * is the one part that may be cut off when the panel is narrow.
     */
    widgetHeader: {
        display: 'flex',
        alignItems: 'center',
        gap: 6,
        height: 34,
        padding: '0 4px',
        boxSizing: 'border-box',
        overflow: 'hidden',
        whiteSpace: 'nowrap',
    },
    widgetIcon: {
        overflow: 'hidden',
        width: WIDGET_ICON_HEIGHT,
        height: WIDGET_ICON_HEIGHT,
        flexShrink: 0,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
    },
    icon: {
        width: '100%',
        height: '100%',
        objectFit: 'contain',
    },
    widgetImage: {
        display: 'block',
        width: WIDGET_ICON_HEIGHT,
        height: WIDGET_ICON_HEIGHT,
        // a legacy preview is scaled down in `componentDidUpdate`, and it should shrink towards its middle
        transformOrigin: '50% 50%',
    },
    devButtons: {
        marginLeft: 'auto',
        flexShrink: 0,
        display: 'flex',
        gap: 4,
    },
    devButton: {
        minWidth: 34,
        padding: '0 6px',
        fontSize: 11,
    },
    iconFolder: {
        verticalAlign: 'middle',
        marginRight: 6,
        marginTop: -3,
        fontSize: 20,
        color: '#00dc00',
    },
    listFolder: {
        backgroundColor: 'inherit',
        lineHeight: '36px',
    },
    coloredWidgetSet: {
        padding: '1px 5px',
        borderRadius: 4,
        fontSize: 11,
        fontWeight: 600,
        lineHeight: '16px',
        flexShrink: 0,
    },
    widgetName: {
        fontWeight: 'bold',
        flexShrink: 0,
    },
    widgetType: {
        fontSize: 12,
        fontStyle: 'italic',
        opacity: 0.8,
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        // a flex item refuses to become narrower than its text unless it is told it may
        minWidth: 0,
    },
    fieldHelp: (theme: VisTheme) => ({
        fontSize: 12,
        fontStyle: 'italic',
        pl: '16px',
        color: theme.palette.mode === 'dark' ? '#00931a' : '#014807',
    }),
};

interface PaletteGroup extends WidgetAttributesGroupInfoStored {
    isStyle?: boolean;
    hasValues?: boolean;
}

interface WidgetProps {
    selectedView: string;
    selectedWidgets: AnyWidgetId[];
    socket: Connection;
    themeType: ThemeType;
    theme: VisTheme;
    projectName: string;
    adapterName: string;
    instance: number;
    widgetsLoaded: boolean;
    changeProject: (newProject: Project) => void;
    editMode: boolean;
    isAllClosed: boolean;
    setIsAllClosed: (isAllClosed: boolean) => void;
    isAllOpened: boolean;
    setIsAllOpened: (isAllOpened: boolean) => void;
    triggerAllOpened: number;
    triggerAllClosed: number;
    fonts: string[];
    cssClone: (attr: string, cb: (value: string | number | boolean | null) => void) => void;
    onPxToPercent: (widgets: string[], attr: string, cb: (newValues: (string | null)[]) => void) => void;
    onPercentToPx: (widgets: string[], attr: string, cb: (newValues: (string | null)[]) => void) => void;
    userGroups: ioBroker.UserGroup[];
    additionalSets: AdditionalIconSet;
}

interface WidgetState {
    cssDialogOpened: boolean;
    jsDialogOpened: boolean;
    clearGroup: PaletteGroup | null;
    showWidgetCode: boolean;
    triggerAllOpened: number;
    triggerAllClosed: number;
    accordionOpen: Record<string, 0 | 1 | 2>; // 0 - closed, 1 - opened, 2 - closing
    widgetsLoaded: boolean;
    widgetTypes: WidgetType[] | null;
    fields: PaletteGroup[] | null;
    transitionTime: number;
    bindFields: string[] | null;
    customFields: WidgetAttributesGroupInfoStored[] | null;
    isDifferent: { [fieldName: string]: boolean } | null;
    commonValues: { data?: WidgetData; style?: WidgetStyle } | null;
    widgetType: WidgetType | null;
}

class Widget extends Component<WidgetProps, WidgetState> {
    /** By the number of further conditions of the visibility */
    private readonly fieldsBefore: PaletteGroup[][];

    private readonly fieldsSignals: PaletteGroup[];

    private readonly imageRef: React.RefObject<HTMLImageElement | null>;

    private recalculateTimer: ReturnType<typeof setTimeout> | null = null;

    private triggerTimer: ReturnType<typeof setTimeout> | null = null;

    constructor(props: WidgetProps) {
        super(props);

        const accordionOpenStr = window.localStorage.getItem('attributesWidget');
        let accordionOpen: Record<string, 0 | 1 | 2>;
        if (accordionOpenStr?.[0] === '{') {
            try {
                accordionOpen = JSON.parse(accordionOpenStr) as Record<string, 0 | 1 | 2>;
                // convert from old
                Object.keys(accordionOpen).forEach(key => {
                    if ((accordionOpen[key] as any) === true || accordionOpen[key] === 1) {
                        accordionOpen[key] = 1;
                    } else {
                        accordionOpen[key] = 0;
                    }
                });
            } catch {
                accordionOpen = {};
            }
        } else {
            accordionOpen = {};
        }

        this.state = {
            cssDialogOpened: false,
            jsDialogOpened: false,
            clearGroup: null,
            showWidgetCode: window.localStorage.getItem('showWidgetCode') === 'true',
            triggerAllOpened: 0,
            triggerAllClosed: 0,
            accordionOpen,
            widgetsLoaded: props.widgetsLoaded,
            widgetTypes: null,
            fields: null,
            transitionTime: 0,
            bindFields: null,
            customFields: null,
            isDifferent: null,
            commonValues: null,
            widgetType: null,
        };

        this.fieldsBefore = [];
        for (let i = 0; i <= MAX_MORE_CONDITIONS; i++) {
            this.fieldsBefore.push(Widget.getFieldsBefore(i));
        }
        this.fieldsSignals = [];
        for (let i = 0; i <= 6; i++) {
            this.fieldsSignals.push(Widget.getSignals(i));
        }

        this.imageRef = React.createRef();
    }

    /** The further conditions of the visibility, see getWidgetVisibilityRule() */
    static getMoreConditions(count: number): WidgetAttributeInfoStored[] {
        const fields: WidgetAttributeInfoStored[] = [
            {
                name: 'visibility-count',
                label: 'Further conditions',
                type: 'select',
                options: Array.from({ length: MAX_MORE_CONDITIONS + 1 }, (_, i) => i.toString()),
                default: '0',
                noTranslation: true,
                immediateChange: true,
                tooltip: 'help_visibility_count',
            },
        ];
        if (count) {
            fields.push({
                name: 'visibility-logic',
                label: 'Conditions together',
                type: 'select',
                options: [
                    { value: 'and', label: 'all fulfilled' },
                    { value: 'or', label: 'at least one fulfilled' },
                ],
                default: 'and',
            });
        }
        for (let i = 1; i <= count; i++) {
            // the first condition has no number, so the others are counted from 2
            const index = i + 1;
            fields.push(
                { type: 'delimiter', name: 'ignored' },
                { name: `visibility-oid${i}`, singleName: 'visibility-oid', index, type: 'id' },
                {
                    name: `visibility-cond${i}`,
                    singleName: 'visibility-cond',
                    index,
                    type: 'select',
                    options: VISIBILITY_CONDITIONS,
                    default: '==',
                },
                { name: `visibility-val${i}`, singleName: 'visibility-val', index, default: 1 },
            );
        }
        if (count) {
            fields.push({ type: 'delimiter', name: 'ignored' });
        }
        return fields;
    }

    static getFieldsBefore(moreConditions = 0): PaletteGroup[] {
        return [
            {
                name: 'fixed',
                fields: [
                    { name: 'name' },
                    { name: 'comment' },
                    { name: 'class', type: 'class' },
                    { name: 'filterkey', type: 'filters' },
                    { name: 'multi-views', type: 'select-views' },
                    { name: 'locked', type: 'checkbox' },
                ],
            },
            {
                name: 'visibility',
                fields: [
                    { name: 'visibility-oid', type: 'id' },
                    {
                        name: 'visibility-cond',
                        type: 'select',
                        options: VISIBILITY_CONDITIONS,
                        default: '==',
                    },
                    { name: 'visibility-val', default: 1 },
                    ...Widget.getMoreConditions(moreConditions),
                    {
                        name: 'visibility-from',
                        label: 'Only from time',
                        tooltip: 'help_visibility_time',
                        error: timeError('visibility-from'),
                    },
                    {
                        name: 'visibility-to',
                        label: 'Only up to time',
                        tooltip: 'help_visibility_time',
                        error: timeError('visibility-to'),
                    },
                    {
                        name: 'visibility-show-delay',
                        label: 'Show after (s)',
                        type: 'number',
                        min: 0,
                        tooltip: 'help_visibility_show_delay',
                    },
                    {
                        name: 'visibility-hide-delay',
                        label: 'Hide after (s)',
                        type: 'number',
                        min: 0,
                        tooltip: 'help_visibility_hide_delay',
                    },
                    { name: 'visibility-groups', type: 'groups' },
                    {
                        name: 'visibility-groups-action',
                        type: 'select',
                        options: ['hide', 'disabled'],
                        default: 'hide',
                    },
                    // shown only at some widths of the view, see visWidthVisibility.ts
                    {
                        name: 'visibility-min-width',
                        label: 'Only from view width (px)',
                        type: 'number',
                        min: 0,
                        helpImage: 'visibilityMinWidth',
                    },
                    {
                        name: 'visibility-max-width',
                        label: 'Only up to view width (px)',
                        type: 'number',
                        min: 0,
                        helpImage: 'visibilityMaxWidth',
                    },
                ],
            },
        ];
    }

    static getSignals(count: number): PaletteGroup {
        const result: PaletteGroup = {
            name: 'signals',
            fields: [
                {
                    name: 'signals-count',
                    label: 'signals-count',
                    type: 'select',
                    // noTranslation: true,
                    options: ['0', '1', '2', '3', '4', '5', '6'],
                    default: '0',
                    noTranslation: true,
                    immediateChange: true,
                },
            ],
        };

        for (let i = 0; i < count; i++) {
            const moreFields: WidgetAttributeInfoStored[] = [
                { type: 'delimiter', name: 'ignored' },
                { name: `signals-oid-${i}`, type: 'id' },
                {
                    name: `signals-cond-${i}`,
                    type: 'select',
                    noTranslation: true,
                    options: ['==', '!=', '<=', '>=', '<', '>', 'consist', 'not consist', 'exist', 'not exist'],
                    default: '==',
                },
                { name: `signals-val-${i}`, default: 'true' },
                {
                    name: `signals-icon-${i}`,
                    type: 'image',
                    default: '',
                    hidden: `!!data["signals-smallIcon-${i}"]`,
                },
                {
                    name: `signals-smallIcon-${i}`,
                    type: 'icon64',
                    default: '',
                    // one label for every signal, as the neighbouring fields of this group have it. A label
                    // per index needs a word per index: there were three, the third of them read "[3]", and
                    // the signals beyond them had none at all once six of them became possible (#562)
                    label: 'signals-smallIcon',
                    hidden: `!!data["signals-icon-${i}"]`,
                },
                {
                    name: `signals-color-${i}`,
                    type: 'color',
                    label: 'signals-color',
                    default: '',
                    hidden: `!data["signals-smallIcon-${i}"] && !data["signals-text-${i}"]`,
                },
                {
                    name: `signals-icon-size-${i}`,
                    type: 'slider',
                    min: 1,
                    max: 120,
                    step: 1,
                    default: 0,
                },
                { name: `signals-icon-style-${i}` },
                { name: `signals-text-${i}`, label: 'signals-text', tooltip: 'signals-text-tooltip' },
                { name: `signals-text-style-${i}` },
                { name: `signals-text-class-${i}` },
                { name: `signals-blink-${i}`, type: 'checkbox', default: false },
                {
                    name: `signals-horz-${i}`,
                    type: 'slider',
                    min: -20,
                    max: 120,
                    step: 1,
                    default: 0,
                },
                {
                    name: `signals-vert-${i}`,
                    type: 'slider',
                    min: -20,
                    max: 120,
                    step: 1,
                    default: 0,
                },
                { name: `signals-hide-edit-${i}`, type: 'checkbox', default: false },
            ];

            result.fields = result.fields.concat(moreFields);
        }

        return result;
    }

    static getFieldsAfter(widget: { data?: WidgetData; style?: WidgetStyle }, fonts: string[]): PaletteGroup[] {
        const groups: PaletteGroup[] = [
            {
                name: 'css_common',
                isStyle: true,
                fields: [
                    {
                        name: 'position',
                        type: 'nselect',
                        options: ['', 'relative', 'sticky'],
                        helpImage: 'position',
                        tooltip: 'help_position',
                    },
                    { name: 'display', type: 'nselect', options: ['', 'inline-block'] },
                    { name: 'left', type: 'dimension', helpImage: 'leftTop' },
                    { name: 'top', type: 'dimension', helpImage: 'leftTop' },
                    { name: 'width', type: 'dimension', helpImage: 'size' },
                    { name: 'height', type: 'dimension', helpImage: 'size' },
                    {
                        name: 'z-index',
                        helpImage: 'zIndex',
                        type: 'number',
                        min: -200,
                        max: 200,
                    },
                    {
                        name: 'overflow-x',
                        helpImage: 'overflowX',
                        type: 'nselect',
                        options: ['', 'visible', 'hidden', 'scroll', 'auto', 'initial', 'inherit'],
                    },
                    {
                        name: 'overflow-y',
                        helpImage: 'overflowY',
                        type: 'nselect',
                        options: ['', 'visible', 'hidden', 'scroll', 'auto', 'initial', 'inherit'],
                    },
                    { name: 'opacity', type: 'text', helpImage: 'opacity' },
                    {
                        name: 'cursor',
                        type: 'auto',
                        options: [
                            'alias',
                            'all-scroll',
                            'auto',
                            'cell',
                            'col-resize',
                            'context-menu',
                            'copy',
                            'crosshair',
                            'default',
                            'e-resize',
                            'ew-resize',
                            'grab',
                            'grabbing',
                            'help',
                            'move',
                            'n-resize',
                            'ne-resize',
                            'nesw-resize',
                            'ns-resize',
                            'nw-resize',
                            'nwse-resize',
                            'no-drop',
                            'none',
                            'not-allowed',
                            'pointer',
                            'progress',
                            'row-resize',
                            's-resize',
                            'se-resize',
                            'sw-resize',
                            'text',
                            'vertical-text',
                            'w-resize',
                            'wait',
                            'zoom-in',
                            'zoom-out',
                            'initial',
                            'inherit',
                        ],
                    },
                    { name: 'transform', helpImage: 'transform' },
                ],
            },
            {
                name: 'css_font_text',
                isStyle: true,
                fields: [
                    { name: 'color', type: 'color' },
                    {
                        name: 'text-align',
                        type: 'nselect',
                        options: ['', 'left', 'right', 'center', 'justify', 'initial', 'inherit'],
                    },
                    { name: 'text-shadow' },
                    {
                        name: 'font-family',
                        type: 'auto',
                        options: fonts,
                    },
                    {
                        name: 'font-style',
                        type: 'nselect',
                        options: ['', 'normal', 'italic', 'oblique', 'initial', 'inherit'],
                    },
                    {
                        name: 'font-variant',
                        type: 'nselect',
                        options: ['', 'normal', 'small-caps', 'initial', 'inherit'],
                    },
                    {
                        name: 'font-weight',
                        type: 'auto',
                        options: ['normal', 'bold', 'bolder', 'lighter', 'initial', 'inherit'],
                    },
                    {
                        name: 'font-size',
                        type: 'auto',
                        options: [
                            'medium',
                            'xx-small',
                            'x-small',
                            'small',
                            'large',
                            'x-large',
                            'xx-large',
                            'smaller',
                            'larger',
                            'initial',
                            'inherit',
                        ],
                    },
                    { name: 'line-height' },
                    { name: 'letter-spacing' },
                    { name: 'word-spacing' },
                ],
            },
            {
                name: 'css_background',
                isStyle: true,
                fields: [
                    { name: 'background' },
                    { name: 'background-color', type: 'color' },
                    { name: 'background-image' },
                    {
                        name: 'background-repeat',
                        type: 'nselect',
                        options: ['', 'repeat', 'repeat-x', 'repeat-y', 'no-repeat', 'initial', 'inherit'],
                    },
                    {
                        name: 'background-attachment',
                        type: 'nselect',
                        options: ['', 'scroll', 'fixed', 'local', 'initial', 'inherit'],
                    },
                    { name: 'background-position' },
                    { name: 'background-size' },
                    {
                        name: 'background-clip',
                        type: 'nselect',
                        options: ['', 'border-box', 'padding-box', 'content-box', 'initial', 'inherit'],
                    },
                    {
                        name: 'background-origin',
                        type: 'nselect',
                        options: ['', 'padding-box', 'border-box', 'content-box', 'initial', 'inherit'],
                    },
                ],
            },
            {
                name: 'css_border',
                isStyle: true,
                fields: [
                    // { name: 'box-sizing', type: 'nselect', options: ['', 'border-box', 'content-box']  },
                    { name: 'border-width', helpImage: 'border' },
                    {
                        name: 'border-style',
                        helpImage: 'border',
                        type: 'nselect',
                        options: [
                            '',
                            'dotted',
                            'dashed',
                            'solid',
                            'double',
                            'groove',
                            'ridge',
                            'inset',
                            'outset',
                            'hidden',
                        ],
                    },
                    { name: 'border-color', type: 'color', helpImage: 'border' },
                    { name: 'border-radius', helpImage: 'borderRadius' },
                ],
            },
            {
                name: 'css_shadow_padding',
                isStyle: true,
                fields: [
                    { name: 'padding', helpImage: 'padding' },
                    { name: 'padding-left', helpImage: 'paddingLeft' },
                    { name: 'padding-top', helpImage: 'paddingTop' },
                    { name: 'padding-right', helpImage: 'paddingRight' },
                    { name: 'padding-bottom', helpImage: 'paddingBottom' },
                    { name: 'box-shadow', helpImage: 'boxShadow' },
                    { name: 'margin-left', helpImage: 'marginLeft' },
                    { name: 'margin-top', helpImage: 'marginTop' },
                    { name: 'margin-right', helpImage: 'marginRight' },
                    { name: 'margin-bottom', helpImage: 'marginBottom' },
                ],
            },
            {
                name: 'last_change',
                fields: [
                    { name: 'lc-oid', type: 'id' },
                    {
                        name: 'lc-type',
                        type: 'select',
                        options: ['last-change', 'timestamp'],
                        default: 'last-change',
                    },
                    { name: 'lc-is-interval', type: 'checkbox', default: true },
                    { name: 'lc-is-moment', type: 'checkbox', default: false },
                    {
                        name: 'lc-format',
                        type: 'auto',
                        options: [
                            'YYYY.MM.DD hh:mm:ss',
                            'DD.MM.YYYY hh:mm:ss',
                            'YYYY.MM.DD',
                            'DD.MM.YYYY',
                            'YYYY/MM/DD hh:mm:ss',
                            'YYYY/MM/DD',
                            'hh:mm:ss',
                        ],
                        default: '',
                    },
                    {
                        name: 'lc-position-vert',
                        type: 'select',
                        options: ['top', 'middle', 'bottom'],
                        default: 'top',
                    },
                    {
                        name: 'lc-position-horz',
                        type: 'select',
                        options: ['left', /* 'middle', */ 'right'],
                        default: 'right',
                    },
                    {
                        name: 'lc-offset-vert',
                        type: 'slider',
                        min: -120,
                        max: 120,
                        step: 1,
                        default: 0,
                    },
                    {
                        name: 'lc-offset-horz',
                        type: 'slider',
                        min: -120,
                        max: 120,
                        step: 1,
                        default: 0,
                    },
                    {
                        name: 'lc-font-size',
                        type: 'auto',
                        options: [
                            '',
                            'medium',
                            'xx-small',
                            'x-small',
                            'small',
                            'large',
                            'x-large',
                            'xx-large',
                            'smaller',
                            'larger',
                            'initial',
                            'inherit',
                        ],
                        default: '12px',
                    },
                    {
                        name: 'lc-font-family',
                        type: 'auto',
                        default: '',
                        options: fonts,
                    },
                    {
                        name: 'lc-font-style',
                        type: 'auto',
                        options: ['', 'normal', 'italic', 'oblique', 'initial', 'inherit'],
                        default: '',
                    },
                    { name: 'lc-bkg-color', type: 'color', default: '' },
                    { name: 'lc-color', type: 'color', default: '' },
                    { name: 'lc-border-width', default: '0' },
                    {
                        name: 'lc-border-style',
                        type: 'auto',
                        options: [
                            '',
                            'none',
                            'hidden',
                            'dotted',
                            'dashed',
                            'solid',
                            'double',
                            'groove',
                            'ridge',
                            'inset',
                            'outset',
                            'initial',
                            'inherit',
                        ],
                        default: '',
                    },
                    { name: 'lc-border-color', type: 'color', default: '' },
                    {
                        name: 'lc-border-radius',
                        type: 'slider',
                        min: 0,
                        max: 20,
                        step: 1,
                        default: 10,
                    },
                    {
                        name: 'lc-padding',
                        type: 'slider',
                        min: 0,
                        max: 20,
                        step: 1,
                        default: 3,
                    },
                    {
                        name: 'lc-zindex',
                        type: 'slider',
                        min: -10,
                        max: 20,
                        step: 1,
                        default: 0,
                    },
                ],
            },
        ];
        if (widget.style?.position === 'relative' || widget.style?.position === 'sticky') {
            groups[0].fields = groups[0].fields.filter(f => f.name !== 'left' && f.name !== 'top');
        }

        return groups;
    }

    static checkFunction(
        funcText: string | ((data: Record<string, any>, index: number, style: React.CSSProperties) => boolean),
        project: Project,
        selectedView: string,
        selectedWidgets: AnyWidgetId[],
        index?: number,
    ): boolean {
        try {
            let _func;
            if (typeof funcText === 'function') {
                _func = funcText;
            } else {
                _func = new Function('data', 'index', 'style', `return ${funcText}`);
            }
            const isHidden = [];
            for (let i = 0; i < selectedWidgets.length; i++) {
                const widget: SingleGroupWidget = project[selectedView].widgets[selectedWidgets[i]];
                const data = widget?.data;
                const style = widget?.style;
                if (!widget) {
                    // strange error
                    console.warn(`Strange error, that widget ${selectedWidgets[i]} does not exists`);
                    continue;
                }
                isHidden.push(_func(data || {}, index, style || {}));
            }
            let _isHdn = isHidden[0];
            if (_isHdn && isHidden.find((hidden, i) => i > 0 && !hidden)) {
                _isHdn = false;
            }
            if (_isHdn) {
                return true;
            }
        } catch (e) {
            console.error(`Cannot execute hidden on "${funcText.toString()}": ${e as Error}`);
        }
        return false;
    }

    componentDidMount(): void {
        if (this.state.widgetsLoaded) {
            this.setState({ widgetTypes: getWidgetTypes() }, () => this.recalculateFields());
        }
        this.setAccordionState();
    }

    static getDerivedStateFromProps(props: WidgetProps, state: WidgetState): Partial<WidgetState> | null {
        let newState: Partial<WidgetState> | null = null;
        if (props.widgetsLoaded && !state.widgetsLoaded) {
            newState = {};
            newState.widgetsLoaded = true;
            newState.widgetTypes = getWidgetTypes();
            store.dispatch(recalculateFields(true));
        }

        return newState;
    }

    recalculateFields(): void {
        const widgetTypes = this.state.widgetTypes;
        if (!widgetTypes) {
            return;
        }
        const widgets = store.getState().visProject[this.props.selectedView]?.widgets;
        if (!widgets || !this.props.selectedWidgets.length || this.props.selectedWidgets.find(wid => !widgets[wid])) {
            return;
        }

        let widget: SingleGroupWidget | undefined;
        let widgetType: WidgetType | undefined;
        const commonFields: Record<string, number> = {};
        const commonGroups: { common: number; [groupName: string]: number } = {
            common: this.props.selectedWidgets.length,
        };
        const selectedWidgetsFields: WidgetAttributesGroupInfoStored[][] = [];

        widgets &&
            this.props.selectedWidgets.forEach((wid, widgetIndex) => {
                const currentWidget = widgets[wid];
                if (!currentWidget) {
                    return;
                }
                widget = currentWidget;

                widgetType = widgetTypes.find(type => type.name === currentWidget.tpl);
                if (!widgetType) {
                    return;
                }

                let params: string | RxWidgetInfoGroup[];
                if (currentWidget.tpl === '_tplGroup') {
                    // The attributes of a group are built from the placeholders used by its members,
                    // so they cannot be taken from the static widget info.
                    params = BasicGroup._visAttrs(
                        currentWidget.data,
                        store.getState().visProject,
                        this.props.selectedView,
                    );
                } else if (typeof widgetType.params === 'function') {
                    params = widgetType.params(currentWidget.data, null, {
                        views: store.getState().visProject,
                        view: this.props.selectedView,
                        socket: this.props.socket,
                        themeType: this.props.themeType,
                        projectName: this.props.projectName,
                        adapterName: this.props.adapterName,
                        instance: this.props.instance,
                        id: wid,
                        widget: currentWidget,
                    });
                } else {
                    params = widgetType.params as string | RxWidgetInfoGroup[];
                }

                const fields: null | WidgetAttributesGroupInfoStored[] = parseAttributes(
                    params,
                    widgetIndex,
                    commonGroups,
                    commonFields,
                    widgetType.set,
                    currentWidget.data,
                );

                fields && selectedWidgetsFields.push(fields);
            });

        let fields: WidgetAttributesGroupInfoStored[];
        const bindFields: string[] = [];
        const commonValues: { data?: WidgetData; style?: WidgetStyle } = {};
        const isDifferent: { [fieldName: string]: boolean } = {};
        const newState: Partial<WidgetState> = {};

        if (this.props.selectedWidgets.length > 1) {
            fields =
                selectedWidgetsFields[0]?.filter(group => {
                    if (commonGroups[group.name] < this.props.selectedWidgets.length) {
                        return false;
                    }
                    group.fields = group.fields.filter(
                        field => commonFields[`${group.name}.${field.name}`] === this.props.selectedWidgets.length,
                    );
                    return true;
                }) || [];

            this.props.selectedWidgets.forEach((wid, widgetIndex) => {
                const currentWidget = widgets[wid];
                if (!currentWidget) {
                    return;
                }
                if (widgetIndex === 0) {
                    commonValues.data = { ...currentWidget.data };
                    commonValues.style = { ...currentWidget.style };
                } else {
                    // set in the widgetIndex === 0 branch above
                    const commonData = commonValues.data || {};
                    Object.keys(commonData).forEach(field => {
                        if (commonData[field] !== currentWidget.data[field]) {
                            commonData[field] = null;
                            isDifferent[field] = true;
                        }
                    });
                    const anyStyle: Record<string, number | string | boolean | null | undefined> =
                        commonValues.style as Record<string, number | string | boolean | null | undefined>;
                    Object.keys(anyStyle).forEach(field => {
                        if (
                            anyStyle[field] !==
                            (currentWidget.style as Record<string, number | string | boolean | null | undefined>)[field]
                        ) {
                            anyStyle[field] = null;
                            isDifferent[field] = true;
                        }
                    });

                    currentWidget.data.bindings?.forEach(
                        attr => !bindFields.includes(`data_${attr}`) && bindFields.push(`data_${attr}`),
                    );
                    currentWidget.style.bindings?.forEach(
                        attr => !bindFields.includes(`style_${attr}`) && bindFields.push(`style_${attr}`),
                    );
                }
            });
        } else {
            fields = selectedWidgetsFields[0];

            widgets[this.props.selectedWidgets[0]].data.bindings?.forEach(
                attr => !bindFields.includes(`data_${attr}`) && bindFields.push(`data_${attr}`),
            );
            widgets[this.props.selectedWidgets[0]].style.bindings?.forEach(
                attr => !bindFields.includes(`style_${attr}`) && bindFields.push(`style_${attr}`),
            );
        }

        newState.bindFields = bindFields.sort();
        newState.customFields = fields;
        newState.isDifferent = isDifferent;
        newState.commonValues = commonValues;
        newState.widgetType = widgetType ?? null;

        const maxSignalsCount = this.fieldsSignals.length - 1;
        let signalsCount = 3;

        if (this.props.selectedWidgets.length === 1) {
            const singleWidget = widgets[this.props.selectedWidgets[0]];
            const widgetData = singleWidget.data;
            signalsCount = 0;
            // detect signals count
            if (!widgetData['signals-count']) {
                let i = 0;
                while (widgetData[`signals-oid-${i}`]) {
                    i++;
                }
                signalsCount = Math.max(0, Math.min(i + 1, maxSignalsCount));
                if (signalsCount > 1) {
                    store.dispatch(
                        updateWidget({
                            widgetId: this.props.selectedWidgets[0],
                            viewId: this.props.selectedView,
                            data: { ...singleWidget, data: { ...widgetData, 'signals-count': signalsCount } },
                        }),
                    );
                }
            } else {
                const parsedSignalsCount = parseInt(widgetData['signals-count'], 10);
                signalsCount = Number.isFinite(parsedSignalsCount)
                    ? Math.max(0, Math.min(parsedSignalsCount, maxSignalsCount))
                    : 0;
            }
        }

        const fieldsAfter = Widget.getFieldsAfter(
            this.props.selectedWidgets.length === 1 && widget ? widget : commonValues,
            this.props.fonts,
        );
        const fieldsSignals = this.fieldsSignals[signalsCount];
        if (fields) {
            const customGroups: PaletteGroup[] = fields.map(group => ({
                fields: group.fields,
                name: group.name,
                hidden: group.hidden,
                label: group.label,
                index: group.index,
                iterable: group.iterable,
                singleName: group.singleName,
            }));

            const moreConditions = parseInt(
                (this.props.selectedWidgets.length === 1
                    ? widgets[this.props.selectedWidgets[0]].data
                    : commonValues.data)?.['visibility-count'],
                10,
            );
            const allFieldsBefore = this.fieldsBefore[Math.max(0, Math.min(moreConditions || 0, MAX_MORE_CONDITIONS))];

            // a widget with an attribute `name` of its own keeps the name it has in the editor elsewhere, see
            // visWidgetName.ts - otherwise the two fields would write one value
            const fieldsBefore = hasOwnNameAttribute(customGroups)
                ? allFieldsBefore.map(group =>
                      group.name === 'fixed'
                          ? {
                                ...group,
                                fields: group.fields.map(field =>
                                    field.name === 'name'
                                        ? { ...field, name: widgetNameAttr(true), singleName: 'name' }
                                        : field,
                                ),
                            }
                          : group,
                  )
                : allFieldsBefore;

            newState.fields = [...fieldsBefore, ...customGroups, ...fieldsAfter, ...[fieldsSignals]];
        }

        widgets &&
            newState.fields?.forEach((group: PaletteGroup) => {
                const type = group.isStyle ? 'style' : 'data';
                const found = this.props.selectedWidgets.find(selectedWidget => {
                    const fieldFound = group.fields.find(field => {
                        const fieldValue: string | number | boolean | null | undefined = (
                            widgets[selectedWidget][type] as Record<string, string | number | boolean | null>
                        )[field.name];
                        return fieldValue !== undefined;
                    });
                    return fieldFound !== undefined;
                });
                group.hasValues = found !== undefined;
            });

        newState.transitionTime = 0;

        this.setState(newState as WidgetState, () => this.setAccordionState());
        store.dispatch(recalculateFields(false));
    }

    componentWillUnmount(): void {
        this.recalculateTimer && clearTimeout(this.recalculateTimer);
        this.recalculateTimer = null;

        this.triggerTimer && clearTimeout(this.triggerTimer);
        this.triggerTimer = null;
    }

    renderHeader(widgets: Record<string, SingleGroupWidget>): React.JSX.Element {
        const widgetTypes = this.state.widgetTypes || [];
        let list;
        // If selected only one widget, show its icon
        if (this.props.selectedWidgets.length === 1) {
            const tpl = widgets[this.props.selectedWidgets[0]].tpl;
            const _widgetType = widgetTypes.find(foundWidgetType => foundWidgetType.name === tpl);
            let widgetLabel = _widgetType?.title || '';
            let widgetColor = _widgetType?.setColor;
            if (_widgetType?.label) {
                widgetLabel = I18n.t(_widgetType.label);
            }
            // remove legacy stuff
            widgetLabel = widgetLabel.split('<br')[0];
            widgetLabel = widgetLabel.split('<span')[0];
            widgetLabel = widgetLabel.split('<div')[0];

            let setLabel = _widgetType?.set;
            if (_widgetType?.setLabel) {
                setLabel = I18n.t(_widgetType.setLabel);
            } else if (setLabel) {
                const widgetWithSetLabel = widgetTypes.find(w => w.set === setLabel && w.setLabel);
                if (widgetWithSetLabel?.setLabel) {
                    widgetColor = widgetWithSetLabel.setColor;
                    setLabel = I18n.t(widgetWithSetLabel.setLabel);
                }
            }

            const preview = _widgetType?.preview;
            let widgetIcon = preview || '';
            if (widgetIcon.startsWith('<img')) {
                const prev = widgetIcon.match(/src="([^"]+)"/);
                if (prev?.[1]) {
                    widgetIcon = prev[1];
                }
            }

            let img;
            if (_widgetType?.preview?.startsWith('<img')) {
                const m = _widgetType?.preview.match(/src="([^"]+)"/) || _widgetType?.preview.match(/src='([^']+)'/);
                if (m) {
                    img = (
                        <img
                            src={m[1]}
                            style={styles.icon}
                            alt={this.props.selectedWidgets[0]}
                        />
                    );
                }
            } else if (preview && IMAGE_TYPES.find(ext => preview.toLowerCase().endsWith(ext))) {
                img = (
                    <img
                        src={_widgetType?.preview}
                        style={styles.icon}
                        alt={this.props.selectedWidgets[0]}
                    />
                );
            }

            if (!img) {
                img = (
                    <span
                        style={styles.widgetImage}
                        ref={this.imageRef}
                        dangerouslySetInnerHTML={{ __html: preview || '' }}
                    />
                );
            }

            let widgetBackColor;
            if (widgetColor) {
                widgetBackColor = Utils.getInvertedColor(widgetColor, this.props.themeType, false);
                if (widgetBackColor === '#DDD') {
                    widgetBackColor = '#FFF';
                } else if (widgetBackColor === '#111') {
                    widgetBackColor = '#000';
                }
            }
            if (tpl === '_tplGroup') {
                widgetLabel = I18n.t('group');
            }
            const marketplace = widgets[this.props.selectedWidgets[0]].marketplace;
            if (marketplace) {
                setLabel = `${marketplace.name}`;
                widgetLabel = `${I18n.t('version')} ${marketplace.version}`;
            }
            list = (
                <div style={styles.widgetHeader}>
                    {widgetIcon ? <div style={styles.widgetIcon}>{img}</div> : null}
                    <div style={styles.widgetName}>{this.props.selectedWidgets[0]}</div>
                    {setLabel ? (
                        <div
                            style={{
                                ...styles.coloredWidgetSet,
                                color: widgetColor,
                                backgroundColor: widgetBackColor,
                            }}
                        >
                            {setLabel}
                        </div>
                    ) : null}
                    {/* Many a widget is called after the set it comes from, and saying that twice says nothing */}
                    {widgetLabel && widgetLabel !== setLabel ? (
                        <div style={styles.widgetType}>{widgetLabel}</div>
                    ) : null}
                    {!widgets[this.props.selectedWidgets[0]].marketplace && (
                        <>
                            {isDevServer() ? (
                                <div style={styles.devButtons}>
                                    <Button
                                        size="small"
                                        sx={styles.devButton}
                                        onClick={() => this.setState({ cssDialogOpened: true })}
                                    >
                                        CSS
                                    </Button>
                                    <Button
                                        size="small"
                                        sx={styles.devButton}
                                        onClick={() => this.setState({ jsDialogOpened: true })}
                                    >
                                        JS
                                    </Button>
                                </div>
                            ) : null}
                            {this.state.cssDialogOpened ? (
                                <WidgetCSS
                                    onClose={() => this.setState({ cssDialogOpened: false })}
                                    widget={widgets[this.props.selectedWidgets[0]]}
                                    onChange={value => {
                                        const project = deepClone(store.getState().visProject);
                                        project[this.props.selectedView].widgets[this.props.selectedWidgets[0]].css =
                                            value;
                                        this.props.changeProject(project);
                                    }}
                                    themeType={this.props.themeType}
                                    editMode={this.props.editMode}
                                />
                            ) : null}
                            {this.state.jsDialogOpened ? (
                                <WidgetJS
                                    onClose={() => this.setState({ jsDialogOpened: false })}
                                    widget={widgets[this.props.selectedWidgets[0]]}
                                    onChange={value => {
                                        const project = deepClone(store.getState().visProject);
                                        project[this.props.selectedView].widgets[this.props.selectedWidgets[0]].js =
                                            value;
                                        this.props.changeProject(project);
                                    }}
                                    themeType={this.props.themeType}
                                    editMode={this.props.editMode}
                                />
                            ) : null}
                        </>
                    )}
                </div>
            );
        } else {
            list = (
                <div style={styles.widgetHeader}>
                    <div style={styles.widgetName}>{I18n.t('%s widgets', this.props.selectedWidgets.length)}</div>
                    <div style={styles.widgetType}>{this.props.selectedWidgets.join(', ')}</div>
                </div>
            );
        }
        return (
            <div
                key="header"
                style={{ width: '100%', overflow: 'hidden' }}
            >
                {list}
            </div>
        );
    }

    setAccordionState(accordionOpen?: { [groupName: string]: 0 | 1 | 2 }, cb?: () => void): void {
        if (!this.state.fields) {
            return;
        }

        const _accordionOpen = accordionOpen || this.state.accordionOpen;
        const allOpened = !this.state.fields.find(
            group => _accordionOpen[group.name] === 0 || _accordionOpen[group.name] === 2,
        );
        const allClosed = !this.state.fields.find(group => _accordionOpen[group.name] === 1);

        if (this.props.isAllClosed !== allClosed) {
            setTimeout(() => this.props.setIsAllClosed(allClosed), 50);
        }
        if (this.props.isAllOpened !== allOpened) {
            setTimeout(() => this.props.setIsAllOpened(allOpened), 50);
        }

        if (accordionOpen && JSON.stringify(accordionOpen) !== JSON.stringify(this.state.accordionOpen)) {
            window.localStorage.setItem('attributesWidget', JSON.stringify(accordionOpen));
            this.setState({ accordionOpen }, cb ? () => cb() : undefined);
        } else {
            cb?.();
        }
        setTimeout(() => this.setState({ transitionTime: 200 }), 500);
    }

    componentDidUpdate(prevProps: WidgetProps): void {
        // the attributes are calculated for the selected widgets of the selected view,
        // so a view change must rebuild them even if the selection itself was restored from the localStorage
        if (
            prevProps.selectedView !== this.props.selectedView ||
            prevProps.selectedWidgets.join(',') !== this.props.selectedWidgets.join(',')
        ) {
            this.recalculateFields();
        }

        // scale the old style HTML widget icon
        if (this.imageRef.current?.children[0]) {
            const height = this.imageRef.current.children[0].clientHeight;
            if (height > WIDGET_ICON_HEIGHT) {
                this.imageRef.current.style.transform = `scale(${WIDGET_ICON_HEIGHT / height})`;
            }
        }
    }

    onGroupMove(e: React.MouseEvent, index: number, iterable: WidgetAttributeIterable, direction: GroupAction): void {
        e.stopPropagation();
        const project = deepClone(store.getState().visProject);
        const fields = this.state.fields;
        if (!fields) {
            return;
        }
        const indexTo = iterable.indexTo;
        const oldGroup = fields.find(f => f.name === `${iterable.group}-${index}`);
        const _widgets = project[this.props.selectedView].widgets;
        const accordionOpen = { ...this.state.accordionOpen };

        // if deletion
        if (direction === 'delete') {
            if (indexTo) {
                const lastGroup = fields.find(f => f.singleName === iterable.group && f.iterable?.isLast);
                if (lastGroup?.index === undefined) {
                    return;
                }
                for (let idx = index; idx < lastGroup.index; idx++) {
                    const idxGroup = fields.find(f => f.name === `${iterable.group}-${idx}`);
                    const idxGroupPlus = fields.find(f => f.name === `${iterable.group}-${idx + 1}`);
                    if (!idxGroup || !idxGroupPlus) {
                        continue;
                    }
                    // for every selected widget
                    this.props.selectedWidgets.forEach(wid => {
                        const widgetData = _widgets[wid].data;
                        // move all fields of the group to -1
                        idxGroup.fields.forEach(
                            (_attr, i) =>
                                (widgetData[idxGroup.fields[i].name] = widgetData[idxGroupPlus.fields[i].name]),
                        );

                        // move the group-used flag
                        widgetData[`g_${iterable.group}-${idx}`] = widgetData[`g_${iterable.group}-${idx + 1}`];

                        // move the opened flag
                        accordionOpen[`${iterable.group}-${idx}`] = accordionOpen[`${iterable.group}-${idx + 1}`];
                    });
                }

                // delete last group
                this.props.selectedWidgets.forEach(wid => {
                    // order all attributes for better readability
                    const widgetData = _widgets[wid].data;

                    // delete all fields of the group
                    lastGroup.fields.forEach(attr => {
                        delete widgetData[attr.name];
                    });

                    // delete group-used flag
                    delete widgetData[`g_${iterable.group}-${lastGroup.index}`];

                    // delete the opened flag
                    delete accordionOpen[`${iterable.group}-${lastGroup.index}`];
                    widgetData[indexTo]--;
                });

                this.setAccordionState(accordionOpen, () => {
                    this.props.changeProject(project);
                    store.dispatch(recalculateFields(true));
                });
            }
            return;
        }

        if (direction === 'clone') {
            const lastGroup = fields.find(f => f.singleName === iterable.group && f.iterable?.isLast);
            if (lastGroup?.index === undefined || indexTo === undefined) {
                return;
            }
            // move all indexes after the current one
            // add one line
            const maxIndex = lastGroup.index;
            this.props.selectedWidgets.forEach(wid => {
                // order all attributes for better readability
                const widgetData = _widgets[wid].data;
                for (let i = maxIndex; i > index; i--) {
                    lastGroup.fields.forEach(attr => {
                        const oldName = attr.name.replace(/\d?\d+$/, i.toString());
                        widgetData[oldName.replace(/\d?\d+$/, (i + 1).toString())] = widgetData[oldName];
                    });

                    // move group-used flag
                    widgetData[`g_${iterable.group}-${i + 1}`] = widgetData[`g_${iterable.group}-${i}`];

                    // move the opened flag
                    accordionOpen[`${iterable.group}-${i + 1}`] = accordionOpen[`${iterable.group}-${i}`];
                }
                // copy current into index + 1
                lastGroup.fields.forEach(attr => {
                    const oldName = attr.name.replace(/\d?\d+$/, index.toString());
                    widgetData[oldName.replace(/\d?\d+$/, (index + 1).toString())] = widgetData[oldName];
                });

                // enable group-used flag
                widgetData[`g_${iterable.group}-${index + 1}`] = true;

                // enable the opened flag
                accordionOpen[`${iterable.group}-${index + 1}`] = 1; // open
                widgetData[indexTo] = maxIndex + 1;
            });
            this.setAccordionState(accordionOpen, () => {
                this.props.changeProject(project);
                store.dispatch(recalculateFields(true));
            });
            return;
        }

        if (direction === 'add') {
            const lastGroup = fields.find(f => f.singleName === iterable.group && f.iterable?.isLast);
            if (lastGroup?.index === undefined || indexTo === undefined) {
                return;
            }
            // add one line
            const newIndex = lastGroup.index + 1;
            this.props.selectedWidgets.forEach(wid => {
                // order all attributes for better readability
                const widgetData = _widgets[wid].data;

                lastGroup.fields.forEach((_attr, i) => {
                    const name = lastGroup.fields[i].name.replace(/\d?\d+$/, newIndex.toString());
                    widgetData[name] = _attr.default ?? null;
                });

                // enable group-used flag
                widgetData[`g_${iterable.group}-${newIndex}`] = true;

                // enable the opened flag
                accordionOpen[`${iterable.group}-${newIndex}`] = 1; // open
                widgetData[indexTo] = newIndex;
            });
            this.setAccordionState(accordionOpen, () => {
                this.props.changeProject(project);
                store.dispatch(recalculateFields(true));
            });
        } else {
            const newIndex = index + (direction === 'up' ? -1 : 1);
            const newGroup = fields.find(f => f.name === `${iterable.group}-${newIndex}`);
            if (!oldGroup || !newGroup) {
                return;
            }

            // for every selected widget
            this.props.selectedWidgets.forEach(wid => {
                // order all attributes for better readability
                const oldWidgetData = _widgets[wid].data;
                const widgetData: GroupData | WidgetData = {};
                Object.keys(oldWidgetData)
                    .sort()
                    .forEach(key => (widgetData[key] = oldWidgetData[key]));
                _widgets[wid].data = widgetData;

                // switch all fields of the group
                oldGroup.fields.forEach((attr, i) => {
                    const value = widgetData[newGroup.fields[i].name];
                    widgetData[newGroup.fields[i].name] = widgetData[attr.name];
                    widgetData[attr.name] = value;
                });

                // switch group-used flag
                let value = widgetData[`g_${iterable.group}-${newIndex}`];
                widgetData[`g_${iterable.group}-${newIndex}`] = widgetData[`g_${iterable.group}-${index}`];
                widgetData[`g_${iterable.group}-${index}`] = value;

                if (accordionOpen[`${iterable.group}-${newIndex}`] !== accordionOpen[`${iterable.group}-${index}`]) {
                    // copy the opened flag
                    value = accordionOpen[`${iterable.group}-${newIndex}`];
                    accordionOpen[`${iterable.group}-${newIndex}`] = accordionOpen[`${iterable.group}-${index}`];
                    accordionOpen[`${iterable.group}-${index}`] = value;
                    this.setState({ accordionOpen });
                }
            });

            this.setAccordionState(accordionOpen, () => {
                this.props.changeProject(project);
                store.dispatch(recalculateFields(true));
            });
        }
    }

    renderGroupHeader(group: PaletteGroup): React.JSX.Element {
        // locals, because the narrowing of group.iterable/group.index would not survive
        // into the onClick closures below
        const iterable = group.iterable;
        const groupIndex = group.index;

        return (
            <AccordionSummary
                sx={{
                    '&.MuiAccordionSummary-root': Utils.getStyle(
                        this.props.theme,
                        commonStyles.clearPadding,
                        this.state.accordionOpen[group.name] === 1 && group.hasValues
                            ? styles.groupSummaryExpanded
                            : styles.groupSummary,
                        styles.groupSurface,
                    ),
                    '& .MuiAccordionSummary-content': Utils.getStyle(
                        this.props.theme,
                        commonStyles.clearPadding,
                        this.state.accordionOpen[group.name] === 1 && group.hasValues && styles.accordionOpenedSummary,
                    ),
                    '& .Mui-expanded': commonStyles.clearPadding,
                    // expandIcon: classes.clearPadding,
                }}
                expandIcon={group.hasValues ? <ExpandMoreIcon /> : <div style={styles.emptyMoreIcon} />}
            >
                <div
                    style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        width: '100%',
                        alignItems: 'center',
                    }}
                >
                    {/* the gap keeps the icon off the label; without it they touch at `fontSize="small"` */}
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        {ICONS[`group.${group.singleName || group.name}`]
                            ? ICONS[`group.${group.singleName || group.name}`]
                            : null}
                        {group.label
                            ? I18n.t(group.label) + (group.index !== undefined ? ` [${group.index}]` : '')
                            : window.vis._(`group_${group.singleName || group.name}`) +
                              (group.index !== undefined ? ` [${group.index}]` : '')}
                    </div>
                    {iterable && groupIndex !== undefined ? (
                        <>
                            <div style={styles.grow} />
                            {iterable.indexTo ? (
                                <Tooltip
                                    title={I18n.t('Clone')}
                                    slotProps={{ popper: { sx: { pointerEvents: 'none' } } }}
                                >
                                    <IconButton
                                        style={styles.groupButton}
                                        size="small"
                                        onClick={e => this.onGroupMove(e, groupIndex, iterable, 'clone')}
                                    >
                                        <ContentCopy />
                                    </IconButton>
                                </Tooltip>
                            ) : null}
                            {iterable.indexTo ? (
                                <Tooltip
                                    title={I18n.t('Delete')}
                                    slotProps={{ popper: { sx: { pointerEvents: 'none' } } }}
                                >
                                    <IconButton
                                        style={styles.groupButton}
                                        size="small"
                                        onClick={e => this.onGroupMove(e, groupIndex, iterable, 'delete')}
                                    >
                                        <IconTrash />
                                    </IconButton>
                                </Tooltip>
                            ) : null}
                            {iterable.isFirst ? (
                                <div style={styles.groupButton} />
                            ) : (
                                <Tooltip
                                    title={I18n.t('Move up')}
                                    slotProps={{ popper: { sx: { pointerEvents: 'none' } } }}
                                >
                                    <IconButton
                                        style={styles.groupButton}
                                        size="small"
                                        onClick={e => this.onGroupMove(e, groupIndex, iterable, 'up')}
                                    >
                                        <ArrowUpward />
                                    </IconButton>
                                </Tooltip>
                            )}
                            {iterable.isLast ? (
                                iterable.indexTo ? (
                                    <Tooltip
                                        title={I18n.t('Add')}
                                        slotProps={{ popper: { sx: { pointerEvents: 'none' } } }}
                                    >
                                        <IconButton
                                            style={styles.groupButton}
                                            size="small"
                                            onClick={e => this.onGroupMove(e, groupIndex, iterable, 'add')}
                                        >
                                            <Add />
                                        </IconButton>
                                    </Tooltip>
                                ) : (
                                    <div style={styles.groupButton} />
                                )
                            ) : (
                                <Tooltip
                                    title={I18n.t('Move down')}
                                    slotProps={{ popper: { sx: { pointerEvents: 'none' } } }}
                                >
                                    <IconButton
                                        style={styles.groupButton}
                                        size="small"
                                        onClick={e => this.onGroupMove(e, groupIndex, iterable, 'down')}
                                    >
                                        <ArrowDownward />
                                    </IconButton>
                                </Tooltip>
                            )}
                        </>
                    ) : null}
                    <div>
                        <Checkbox
                            checked={group.hasValues}
                            onClick={e => {
                                if (group.hasValues) {
                                    const type = group.isStyle ? 'style' : 'data';
                                    // check is any attribute from this group is used
                                    let found = false;
                                    for (const selectedWidget of this.props.selectedWidgets) {
                                        for (const groupField of group.fields) {
                                            const value: number | string | boolean | null | undefined = (
                                                store.getState().visProject[this.props.selectedView].widgets[
                                                    selectedWidget
                                                ][type] as Record<string, number | string | boolean | null>
                                            )[groupField.name];
                                            if (value != null) {
                                                found = true;
                                                break;
                                            }
                                        }
                                    }

                                    if (found) {
                                        this.setState({ clearGroup: group });
                                    } else {
                                        this.onGroupDelete(group);
                                    }
                                } else {
                                    const project = deepClone(store.getState().visProject);
                                    const type = group.isStyle ? 'style' : 'data';
                                    this.props.selectedWidgets.forEach(wid => {
                                        group.fields.forEach(field => {
                                            const styleOrData: Record<
                                                string,
                                                number | string | boolean | null | undefined
                                            > = project[this.props.selectedView].widgets[wid][type] as Record<
                                                string,
                                                number | string | boolean | null | undefined
                                            >;
                                            if (styleOrData[field.name] === undefined) {
                                                styleOrData[field.name] = field.default || null;
                                            }
                                        });
                                        project[this.props.selectedView].widgets[wid].data[`g_${group.name}`] = true;
                                    });
                                    const accordionOpen = { ...this.state.accordionOpen };
                                    accordionOpen[group.name] = 1;
                                    this.setAccordionState(accordionOpen, () => this.props.changeProject(project));
                                }
                                e.stopPropagation();
                                store.dispatch(recalculateFields(true));
                            }}
                            size="small"
                            sx={Utils.getStyle(
                                this.props.theme,
                                commonStyles.fieldContent,
                                commonStyles.clearPadding,
                                styles.checkBox,
                            )}
                        />
                    </div>
                </div>
            </AccordionSummary>
        );
    }

    changeBinding(isStyle: boolean, attr: string): void {
        const project = deepClone(store.getState().visProject);
        const type = isStyle ? 'style' : 'data';
        for (const wid of this.props.selectedWidgets) {
            const widget = project[this.props.selectedView].widgets[wid];
            const bindings = (widget[type].bindings ||= []);
            if (bindings.includes(attr)) {
                bindings.splice(bindings.indexOf(attr), 1);
            } else {
                bindings.push(attr);
            }
        }

        this.props.changeProject(project);
        store.dispatch(recalculateFields(true));
    }

    renderFieldRow(
        group: PaletteGroup,
        field: WidgetAttributeInfoStored,
        fieldIndex: number,
    ): React.JSX.Element | null {
        if (!field) {
            return null;
        }

        const selectedWidget = selectWidget(store.getState(), this.props.selectedView, this.props.selectedWidgets[0]);

        let error;
        let disabled = false;
        if (field.hidden) {
            if (field.hidden === true) {
                return null;
            }
            if (
                Widget.checkFunction(
                    field.hidden,
                    store.getState().visProject,
                    this.props.selectedView,
                    this.props.selectedWidgets,
                    field.index,
                )
            ) {
                return null;
            }
        }
        if (field.type === 'help') {
            return (
                <Box
                    component="tr"
                    key={fieldIndex}
                    sx={styles.fieldRow}
                >
                    <Box
                        component="td"
                        colSpan={2}
                        sx={styles.fieldHelp}
                        style={field.style}
                    >
                        {field.noTranslation ? field.text : I18n.t(field.text || '')}
                    </Box>
                </Box>
            );
        }
        if (field.type === 'delimiter') {
            return (
                <Box
                    component="tr"
                    key={fieldIndex}
                    sx={styles.fieldRow}
                >
                    <td
                        colSpan={2}
                        style={{ ...styles.fieldDivider, ...field.style }}
                    />
                </Box>
            );
        }

        if (field.error) {
            error = Widget.checkFunction(
                field.error,
                store.getState().visProject,
                this.props.selectedView,
                this.props.selectedWidgets,
                field.index,
            );
        }
        if (field.disabled) {
            if (field.disabled === true) {
                disabled = true;
            } else {
                disabled = !!Widget.checkFunction(
                    field.disabled,
                    store.getState().visProject,
                    this.props.selectedView,
                    this.props.selectedWidgets,
                    field.index,
                );
            }
        }
        let label;
        if (field.label === '') {
            label = '';
            // @ts-expect-error deprecated
        } else if (field.title) {
            // @ts-expect-error deprecated
            label = field.title;
        } else if (field.label) {
            label = I18n.t(field.label);
        } else {
            label =
                window.vis._(field.singleName || field.name) + (field.index !== undefined ? ` [${field.index}]` : '');
        }

        const labelStyle: React.CSSProperties = {};

        if (label.trim().startsWith('<b')) {
            label = label.match(/<b>(.*?)<\/b>/)?.[1] ?? label;
            labelStyle.fontWeight = 'bold';
            labelStyle.color = '#4dabf5';
        }
        if (label.trim().startsWith('<i')) {
            label = label.match(/<i>(.*?)<\/i>/)?.[1] ?? label;
            labelStyle.fontStyle = 'italic';
        }

        let helpText = field.tooltip ? I18n.t(field.tooltip) : undefined;
        // the words of the `basic` and `jqplot` sets live only in the legacy dictionary, see `registerWords`
        if (field.tooltip && helpText === field.tooltip) {
            helpText = window.vis._(field.tooltip);
        }

        const isBoundField = (this.state.bindFields || []).includes(
            group.isStyle ? `style_${field.name}` : `data_${field.name}`,
        );

        return (
            <Box
                component="tr"
                key={fieldIndex}
                sx={{ ...styles.fieldRow, ...styles.fieldRowHeight }}
            >
                <Box
                    component="td"
                    sx={Utils.getStyle(
                        this.props.theme,
                        styles.fieldTitle,
                        disabled && styles.fieldTitleDisabled,
                        error && styles.fieldTitleError,
                    )}
                    style={labelStyle}
                >
                    {ICONS[field.singleName || field.name] ? ICONS[field.singleName || field.name] : null}
                    <FieldHelp
                        image={field.helpImage}
                        text={helpText}
                    >
                        <span>{label}</span>
                    </FieldHelp>
                    {field.type === 'image' &&
                    !this.state.isDifferent?.[field.name] &&
                    selectedWidget?.data[field.name] ? (
                        <div style={styles.smallImageDiv}>
                            <Icon
                                src={
                                    selectedWidget.data[field.name].startsWith('_PRJ_NAME/')
                                        ? selectedWidget.data[field.name].replace(
                                              '_PRJ_NAME/',
                                              `../${this.props.adapterName}.${this.props.instance}/${this.props.projectName}/`,
                                          )
                                        : selectedWidget.data[field.name]
                                }
                                style={styles.smallImage}
                                onError={e => {
                                    (e.target as HTMLImageElement).onerror = null;
                                    (e.target as HTMLImageElement).style.display = 'none';
                                }}
                                alt={field.name}
                            />
                        </div>
                    ) : null}
                    {(field.type !== 'custom' || field.label) &&
                    // Checkboxes have no binding by default as widget must support value 'true' too. Bindings can deliver only strings
                    ((field.type === 'checkbox' && field.noBinding === false) ||
                        (field.type !== 'checkbox' && !field.noBinding)) ? (
                        isBoundField ? (
                            <span
                                style={styles.bindIconSpan}
                                title={I18n.t('Deactivate binding and use field as standard input')}
                            >
                                <LinkOff
                                    onClick={() =>
                                        this.props.editMode && this.changeBinding(!!group.isStyle, field.name)
                                    }
                                    style={{ ...styles.bindIcon, cursor: disabled ? 'default' : undefined }}
                                />
                            </span>
                        ) : (
                            <span
                                style={styles.bindIconSpan}
                                title={I18n.t('Use field as binding')}
                            >
                                <LinkIcon
                                    style={{ ...styles.bindIcon, cursor: disabled ? 'default' : undefined }}
                                    onClick={() =>
                                        this.props.editMode && this.changeBinding(!!group.isStyle, field.name)
                                    }
                                />
                            </span>
                        )
                    ) : null}
                    {group.isStyle ? (
                        <Box
                            component="span"
                            sx={styles.colorizeDiv}
                        >
                            <ColorizeIcon
                                fontSize="small"
                                style={styles.colorize}
                                onClick={() =>
                                    this.props.cssClone(field.name, newValue => {
                                        if (newValue != null) {
                                            const project = deepClone(store.getState().visProject);
                                            this.props.selectedWidgets.forEach(wid => {
                                                if (project[this.props.selectedView].widgets[wid]) {
                                                    project[this.props.selectedView].widgets[wid].style ||= {};
                                                    (
                                                        project[this.props.selectedView].widgets[wid].style as Record<
                                                            string,
                                                            string | number | boolean | null
                                                        >
                                                    )[field.name] = newValue;
                                                }
                                            });
                                            this.props.changeProject(project);
                                        }
                                    })
                                }
                            />
                        </Box>
                    ) : null}
                    {hasFieldHelp(field.helpImage, helpText) ? (
                        <FieldHelp
                            image={field.helpImage}
                            text={helpText}
                        >
                            <InfoIcon style={styles.infoIcon} />
                        </FieldHelp>
                    ) : null}
                </Box>
                <Box
                    component="td"
                    sx={styles.fieldValue}
                >
                    <div style={styles.fieldInput}>
                        {isBoundField ? (
                            <WidgetBindingField
                                theme={this.props.theme}
                                disabled={disabled}
                                field={field}
                                label={label}
                                widget={
                                    this.props.selectedWidgets.length > 1 ? this.state.commonValues : selectedWidget
                                }
                                isStyle={!!group.isStyle}
                                selectedView={this.props.selectedView}
                                selectedWidgets={this.props.selectedWidgets}
                                isDifferent={this.state.isDifferent?.[field.name]}
                                socket={this.props.socket}
                                changeProject={this.props.changeProject}
                            />
                        ) : (
                            <WidgetField
                                widgetType={this.state.widgetType || undefined}
                                themeType={this.props.themeType}
                                theme={this.props.theme}
                                disabled={disabled}
                                field={field}
                                widget={
                                    this.props.selectedWidgets.length > 1
                                        ? (this.state.commonValues as SingleGroupWidget)
                                        : selectedWidget
                                }
                                widgetId={this.props.selectedWidgets.length > 1 ? null : this.props.selectedWidgets[0]}
                                isStyle={!!group.isStyle}
                                index={group.index}
                                isDifferent={this.state.isDifferent?.[field.name]}
                                selectedView={this.props.selectedView}
                                socket={this.props.socket}
                                changeProject={this.props.changeProject}
                                fonts={this.props.fonts}
                                adapterName={this.props.adapterName}
                                instance={this.props.instance}
                                projectName={this.props.projectName}
                                onPxToPercent={this.props.onPxToPercent}
                                onPercentToPx={this.props.onPercentToPx}
                                userGroups={this.props.userGroups}
                                error={error}
                                selectedWidgets={this.props.selectedWidgets}
                                additionalSets={this.props.additionalSets}
                            />
                        )}
                    </div>
                </Box>
            </Box>
        );
    }

    renderGroupBody(group: PaletteGroup): React.JSX.Element | null {
        if (this.state.accordionOpen[group.name] === 0 || !group.hasValues) {
            return null;
        }
        return (
            <AccordionDetails sx={styles.accordionDetails}>
                <table style={{ width: '100%' }}>
                    <tbody>
                        {group.fields.map((field, fieldIndex) => this.renderFieldRow(group, field, fieldIndex))}
                    </tbody>
                </table>
            </AccordionDetails>
        );
    }

    renderGroup(group: PaletteGroup): React.JSX.Element {
        return (
            <Accordion
                sx={{
                    '&.MuiAccordion-root': styles.accordionRoot,
                    '& .Mui-expanded': commonStyles.clearPadding,
                }}
                square
                key={group.name}
                elevation={0}
                expanded={this.state.accordionOpen[group.name] === 1 && group.hasValues}
                onChange={(_e, expanded) => {
                    const accordionOpen = { ...this.state.accordionOpen };
                    accordionOpen[group.name] = expanded ? 1 : 2;
                    this.setAccordionState(accordionOpen, () => {
                        if (!expanded) {
                            setTimeout(() => {
                                const _accordionOpen = { ...this.state.accordionOpen };
                                _accordionOpen[group.name] = 0;
                            }, 200);
                        }
                    });
                }}
                slotProps={{ transition: { timeout: this.state.transitionTime } }}
            >
                {this.renderGroupHeader(group)}
                {this.renderGroupBody(group)}
            </Accordion>
        );
    }

    onGroupDelete(group: PaletteGroup): void {
        const project = deepClone(store.getState().visProject);
        const type = group.isStyle ? 'style' : 'data';
        this.props.selectedWidgets.forEach(wid => {
            group.fields.forEach(field => {
                delete (project[this.props.selectedView].widgets[wid][type] as Record<string, any>)[field.name];
            });
            delete project[this.props.selectedView].widgets[wid].data[`g_${group.name}`];
        });

        this.props.changeProject(project);
        store.dispatch(recalculateFields(true));
    }

    render(): React.JSX.Element | (React.JSX.Element | null)[] | null {
        if (store.getState().recalculateFields && !this.recalculateTimer) {
            this.recalculateTimer = setTimeout(() => {
                this.recalculateTimer = null;
                this.recalculateFields();
            }, 50);
        }

        if (!this.state.widgetTypes) {
            return null;
        }

        // check that for all selected widgets the widget type loaded and exists
        const widgets = store.getState().visProject[this.props.selectedView]?.widgets;
        let widgetsExist = 0;
        widgets &&
            this.props.selectedWidgets.forEach(selectedWidget => {
                if (
                    widgets[selectedWidget] &&
                    this.state.widgetTypes?.find(type => type.name === widgets[selectedWidget].tpl)
                ) {
                    widgetsExist++;
                }
            });
        if (!widgets || this.props.selectedWidgets.length !== widgetsExist) {
            return null;
        }

        // detect triggers from parent to open all groups
        if (this.props.triggerAllOpened !== this.state.triggerAllOpened) {
            this.triggerTimer ||= setTimeout(() => {
                this.triggerTimer = null;
                const accordionOpen: { [groupName: string]: 0 | 1 | 2 } = {};
                this.state.fields?.forEach(group => (accordionOpen[group.name] = 1));
                this.setState({ triggerAllOpened: this.props.triggerAllOpened }, () =>
                    this.setAccordionState(accordionOpen),
                );
            }, 50);
        }
        // detect triggers from parent to close all groups
        if (this.props.triggerAllClosed !== this.state.triggerAllClosed) {
            this.triggerTimer ||= setTimeout(() => {
                this.triggerTimer = null;
                const accordionOpen: { [groupName: string]: 0 | 1 | 2 } = {};
                this.state.fields?.forEach(group => (accordionOpen[group.name] = 0));
                this.setState({ triggerAllClosed: this.props.triggerAllClosed }, () =>
                    this.setAccordionState(accordionOpen),
                );
            }, 50);
        }

        let jsonCustomFields = null;
        if (this.state.showWidgetCode) {
            try {
                jsonCustomFields = JSON.stringify(this.state.customFields, null, 2);
            } catch {
                // ignore
            }
        }

        return [
            this.renderHeader(widgets),
            this.state.fields ? (
                <div
                    key="groups"
                    style={{ height: 'calc(100% - 34px)', overflowY: 'auto' }}
                >
                    {this.state.fields.map(group => {
                        if (group.hidden) {
                            if (group.hidden === true) {
                                return null;
                            }
                            if (
                                Widget.checkFunction(
                                    group.hidden,
                                    store.getState().visProject,
                                    this.props.selectedView,
                                    this.props.selectedWidgets,
                                    group.index,
                                )
                            ) {
                                return null;
                            }
                        }

                        return this.renderGroup(group);
                    })}

                    {this.state.clearGroup ? (
                        <IODialog
                            title="Are you sure"
                            onClose={() => this.setState({ clearGroup: null })}
                            action={() => this.state.clearGroup && this.onGroupDelete(this.state.clearGroup)}
                            actionTitle="Clear"
                        >
                            {I18n.t('Fields of group will be cleaned')}
                        </IODialog>
                    ) : null}

                    <Button
                        style={{ opacity: this.state.showWidgetCode ? 1 : 0 }}
                        onClick={() => {
                            window.localStorage.setItem('showWidgetCode', this.state.showWidgetCode ? 'false' : 'true');
                            this.setState({ showWidgetCode: !this.state.showWidgetCode });
                        }}
                        startIcon={<CodeIcon />}
                    >
                        {this.state.showWidgetCode ? I18n.t('hide code') : I18n.t('show code')}
                    </Button>

                    {this.state.showWidgetCode ? (
                        <pre>
                            {JSON.stringify(
                                selectWidget(store.getState(), this.props.selectedView, this.props.selectedWidgets[0]),
                                null,
                                2,
                            )}
                            {jsonCustomFields}
                        </pre>
                    ) : null}
                </div>
            ) : null,
        ];
    }
}

export default Widget;
