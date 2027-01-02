/**
 *  ioBroker.vis-2
 *  https://github.com/ioBroker/ioBroker.vis-2
 *
 *  Copyright (c) 2022-2026 Denis Haev https://github.com/GermanBluefox,
 *  Creative Common Attribution-NonCommercial (CC BY-NC)
 *
 *  http://creativecommons.org/licenses/by-nc/4.0/
 *
 * Short content:
 * Licensees may copy, distribute, display and perform the work and make derivative works based on it only if they give the author or licensor the credits in the manner specified by these.
 * Licensees may copy, distribute, display, and perform the work and make derivative works based on it only for noncommercial purposes.
 * (Free for non-commercial use).
 */

import React from 'react';
import { Card, CardContent } from '@mui/material';

import { I18n, Icon } from '@iobroker/gui-components';
import type {
    AnyWidgetId,
    RxWidgetInfo,
    WidgetData,
    VisRxWidgetStateValues,
    RxWidgetInfoGroup,
    StateID,
    RxWidgetInfoAttributesFieldSimple,
    RxWidgetInfoAttributesField,
    RxWidgetInfoAttributesFieldCheckbox,
    VisLinkContextBinding,
    VisLinkContextItem,
    VisLinkContextSignalItem,
    RxRenderWidgetProps,
    RxWidgetInfoWriteable,
    Writeable,
    VisViewProps,
    VisBaseWidgetProps,
    VisWidgetCommand,
    GroupData,
    VisFeature,
} from '@iobroker/types-vis-2';
import { deepClone, calculateOverflow } from '../Utilities/utils';
import VisBaseWidget, { type VisBaseWidgetState } from './visBaseWidget';
import { addClass, getUsedObjectIDsInWidget, isIdAttribute, isIdValue, isLocalStateId } from './visUtils';
import { getWidgetVisibilityRule, isVisibilityOidAttribute } from './visVisibility';

type VisRxWidgetProps = VisBaseWidgetProps;

export interface VisRxData {
    _originalData?: string;
    filterkey?: string | string[];
    /** If value is hide widget should be hidden if user not in groups, else disabled */
    'visibility-groups-action': 'hide' | 'disabled';
    /** If entry in an array but user not in arrays, apply visibility-groups-action logic */
    'visibility-groups': string[];
}

export interface VisRxWidgetState extends VisBaseWidgetState {
    rxData: VisRxData;
    values: VisRxWidgetStateValues;
    visible: boolean;
    disabled?: boolean;
}

export const POSSIBLE_MUI_STYLES = [
    'background',
    'background-clip',
    'background-color',
    'background-image',
    'background-origin',
    'background-position',
    'background-repeat',
    'background-size',
    'border',
    'border-color',
    'border-radius',
    'border-style',
    'border-width',
    'box-shadow',
    'box-sizing',
    'color',
    'font-family',
    'font-size',
    'font-style',
    'font-variant',
    'font-weight',
    'letter-spacing',
    'line-height',
    'text-align',
    'text-shadow',
    'word-spacing',
];

/**
 * These styles draw a visible frame, so they must be applied either to the widget itself or to the MUI
 * component inside it, but never to both, as the frame would be drawn twice.
 *
 * `border-radius` is not one of them: it paints nothing, it only rounds what is painted. The widget keeps
 * its own background - only the frame moves to the component - so the radius has to stay on the widget as
 * well, or its square background fills in the corners the component rounded away.
 */
const FRAME_MUI_STYLES = ['border', 'border-color', 'border-style', 'border-width', 'box-shadow'];

/** Where a flex box puts its content for the text-align of the widget, see `getMuiStyle` */
const TEXT_ALIGN_TO_JUSTIFY: Record<string, string> = {
    left: 'flex-start',
    start: 'flex-start',
    right: 'flex-end',
    end: 'flex-end',
};

export class VisRxWidget<
    TRxData extends Record<string, any>,
    TState extends Partial<VisRxWidgetState> = VisRxWidgetState,
> extends VisBaseWidget<VisRxWidgetState & TState & { rxData: TRxData }> {
    static POSSIBLE_MUI_STYLES = POSSIBLE_MUI_STYLES;

    /** What this vis-2 can do beyond the widget API of every version, see `VisFeature` */
    static FEATURES: VisFeature[] = ['services'];

    private linkContext: {
        IDs: string[];
        bindings: Record<StateID, VisLinkContextBinding[]>;
        visibility: Record<string, VisLinkContextItem[]>;
        lastChanges: Record<string, VisLinkContextItem[]>;
        signals: Record<string, VisLinkContextSignalItem[]>;
        widgetAttrInfo: Record<string, RxWidgetInfoAttributesField>;
    };

    /** Method called when state changed */
    private readonly onStateChangedBind: (
        id: StateID,
        state: ioBroker.State | null | undefined,
        doNotApplyState?: boolean,
    ) => void;

    // private newState?: Partial<VisRxWidgetState & TState & { rxData: TRxData }> | null;
    protected newState?: Partial<VisRxWidgetState & TState & { rxData: TRxData }> | null;

    private wrappedContent?: boolean;

    private updateTimer?: ReturnType<typeof setTimeout>;

    /**
     * The values handed to `setState` that React has not applied yet. Until then `this.state.values` is older,
     * and a state change in between must not start from it: it would drop the values of that update. A value
     * that comes only once, like the first one after the widget was mounted, then stayed missing (#565).
     */
    private pendingValues: VisRxWidgetStateValues | null = null;

    private ignoreMouseEvents?: boolean;

    private mouseDownOnView?:
        | null
        | ((
              e: React.MouseEvent,
              wid: AnyWidgetId,
              isRelative: boolean,
              isResize?: boolean,
              isDoubleClick?: boolean,
          ) => void);

    private bindingsTimer?: ReturnType<typeof setTimeout>;

    private informIncludedWidgets?: ReturnType<typeof setTimeout>;

    private stateUpdatedTimers: Set<ReturnType<typeof setTimeout>> = new Set();

    private filterDisplay?: '' | 'none' | 'block' | 'inline' | 'inline-block';

    /** state change handler for local state changes */
    private localStateChangeCb?: Parameters<typeof window.vis.registerOnChange>[0];

    /** true as soon as the widget is mounted and so subscribed to all known IDs */
    private rxMounted = false;

    /** Ends the listener for `common.states` of the bound objects, see componentDidMount */
    private stopCommonStates: (() => void) | null = null;

    /** object IDs that were subscribed because a binding delivered them, by widget attribute */
    private boundIds: Record<string, string> = {};

    constructor(props: VisRxWidgetProps) {
        super(props);

        const options: RxWidgetInfo = this.getWidgetInfo();

        const widgetAttrInfo: Record<string, RxWidgetInfoAttributesField> = {};
        // collect all attributes (only types)
        if (Array.isArray(options.visAttrs)) {
            options.visAttrs.forEach((group: RxWidgetInfoGroup) =>
                group.fields?.forEach(item => {
                    if (!item.name) {
                        return;
                    }
                    const type = (item as RxWidgetInfoAttributesFieldSimple).type;
                    widgetAttrInfo[item.name] = {
                        name: item.name,
                        // Fallback to '' for legacy widgets that omit the field type entirely
                        type: type || ('' as RxWidgetInfoAttributesFieldSimple['type']),
                    };
                }),
            );
        }

        this.linkContext = {
            IDs: [],
            bindings: {},
            visibility: {},
            lastChanges: {},
            signals: {},
            widgetAttrInfo,
        };

        getUsedObjectIDsInWidget(props.context.views, props.view, props.id, this.linkContext);

        // do not change it to a lambda function as onStateChanged could be inherited.
        this.onStateChangedBind = this.onStateChanged.bind(this);

        // apply bindings and modifications
        const newState = this.onStateChanged(null, null, true);

        if (newState) {
            newState.visible = this.checkVisibility(newState.rxData?.['visibility-oid'], newState);
        }

        this.resizeLocked = !!options.visResizeLocked;
        this.gridLimits = options.visDefaultGrid || null;

        // find in fields visResizable name
        // if resizable exists, take the resizable from data
        const visResizable: RxWidgetInfoAttributesFieldCheckbox = VisRxWidget.findField(
            options,
            'visResizable',
        ) as RxWidgetInfoAttributesFieldCheckbox;
        if (visResizable) {
            this.visDynamicResizable = {
                default: visResizable.default !== undefined ? visResizable.default : true,
                desiredSize: visResizable.desiredSize,
            };
        } else {
            this.visDynamicResizable = null;
        }

        this.state = {
            ...this.state,
            resizable:
                options.resizable === undefined
                    ? options.visResizable === undefined
                        ? true
                        : options.visResizable
                    : options.resizable,
            draggable: options.visDraggable === undefined ? true : options.visDraggable,
            resizeHandles:
                options.resizeHandles === undefined
                    ? options.visResizeHandles === undefined
                        ? ['n', 'e', 's', 'w', 'nw', 'ne', 'sw', 'se']
                        : options.visResizeHandles
                    : options.resizeHandles,
            rxData: newState?.rxData,
            rxStyle: newState?.rxStyle,
            values: {},
            visible: newState?.visible,
            disabled: false,
        };
    }

    static findField(
        widgetInfo: RxWidgetInfo | RxWidgetInfoWriteable,
        name: string,
    ): Writeable<RxWidgetInfoAttributesField> | null {
        if (!widgetInfo.visAttrs) {
            return null;
        }
        for (let g = 0; g < widgetInfo.visAttrs.length; g++) {
            const group = widgetInfo.visAttrs[g];
            if (group.fields) {
                for (let f = 0; f < group.fields.length; f++) {
                    if (group.fields[f].name === name) {
                        return group.fields[f];
                    }
                }
            }
        }

        return null;
    }

    static getI18nPrefix(): string {
        return '';
    }

    static getText(text: string | ioBroker.Translated): string {
        if (typeof text === 'object') {
            return text[I18n.getLanguage()] || text.en;
        }

        return text;
    }

    static t(key: string, ...args: string[]): string {
        // it is a very strange construction,
        // but "this" at this place takes the spout class (what is required) and not the instance
        if (this.getI18nPrefix) {
            return I18n.t(`${this.getI18nPrefix()}${key}`, ...args);
        }

        return I18n.t(key);
    }

    static getLanguage(): ioBroker.Languages {
        return I18n.getLanguage();
    }

    onCommand(command: VisWidgetCommand, _option?: any): any {
        const result = super.onCommand(command);
        if (result === false) {
            if (command === 'collectFilters') {
                return this.state.rxData?.filterkey;
            }

            if (command === 'changeFilter') {
                const visible = this.checkVisibility();
                if (visible !== this.state.visible) {
                    this.setState({ visible });
                }
            }
        }

        return result;
    }

    // eslint-disable-next-line class-methods-use-this
    onStateUpdated(_id: string, _state: Partial<ioBroker.State>): void {
        // will be overwritten in the widget implementation
    }

    onIoBrokerStateChanged = (id: StateID, state: ioBroker.State | null | undefined): void => {
        this.onStateChanged(id, state);
    };

    /**
     * Called if ioBroker state changed
     */
    onStateChanged(
        /** state object */
        id?: StateID | null,
        /** state value */
        state?: Partial<ioBroker.State> | null,
        /** if state should not be set */
        doNotApplyState?: boolean,
    ): Partial<VisRxWidgetState & TState & { rxData: TRxData }> | null {
        this.newState ||= {
            values: deepClone(this.pendingValues || this.state.values || {}),
            rxData: { ...this.state.data } as unknown as TRxData,
            rxStyle: { ...this.state.style },
            editMode: this.props.editMode,
            applyBindings: false,
        } as Partial<VisRxWidgetState & TState & { rxData: TRxData }>;

        if (!this.newState) {
            return null;
        }

        if (this.newState.rxData) {
            delete this.newState.rxData._originalData;
        }
        if (this.newState.rxStyle) {
            delete this.newState.rxStyle._originalData;
        }

        if (id && state) {
            const values = this.newState.values;
            // @ts-expect-error fix later
            Object.keys(state).forEach(attr => (values[`${id}.${attr}`] = state[attr]));
            // wait till the state is saved in this.newState.values
            const t = setTimeout(() => {
                this.stateUpdatedTimers.delete(t);
                this.onStateUpdated(id, state);
            }, 60);
            this.stateUpdatedTimers.add(t);
        }

        const evaluated = new Set<string>();
        Object.keys(this.linkContext.bindings).forEach(_id =>
            this.applyBinding(_id, this.newState as typeof this.state, evaluated),
        );

        // the visibility must be checked for every state, as the value to compare with can be a binding
        this.newState.visible = this.checkVisibility(null, this.newState);

        if (this.newState.rxData) {
            const userGroups = this.newState.rxData['visibility-groups'];
            this.newState.disabled = false;

            if (this.newState.rxData.filterkey && typeof this.newState.rxData.filterkey === 'string') {
                this.newState.rxData.filterkey = this.newState.rxData.filterkey
                    .split(/[;,]+/)
                    .map(f => f.trim())
                    .filter(f => f);
            }

            if (userGroups?.length && !this.isUserMemberOfGroup(this.props.context.user, userGroups)) {
                if (this.newState.rxData['visibility-groups-action'] === 'disabled') {
                    this.newState.disabled = true;
                } else {
                    this.newState.visible = false;
                }
            }
        }

        if (doNotApplyState) {
            const newState = this.newState;
            this.newState = null;
            return newState;
        }

        // An update is planned already: it takes `this.newState` as it is then, so this change too. The timer must
        // not start again: a state that changes more often than every 50 ms would never be shown (#762).
        if (this.updateTimer) {
            return null;
        }

        if (this.differsFromState(this.newState)) {
            this.updateTimer = setTimeout(() => {
                this.updateTimer = undefined;
                const newState = this.newState ?? null;
                this.newState = null;
                if (newState) {
                    const pendingValues = newState.values || null;
                    this.pendingValues = pendingValues;
                    // in the callback, not in componentDidUpdate: some widgets override that without calling super
                    this.setState(newState as VisRxWidgetState & TState & { rxData: TRxData }, () => {
                        if (this.pendingValues === pendingValues) {
                            this.pendingValues = null;
                        }
                    });
                }
            }, 50);
        } else {
            this.newState = null;
        }

        return null;
    }

    /** Whether the new state would show something else than the state: the same object first, else the JSON */
    private differsFromState(newState: Partial<VisRxWidgetState & TState & { rxData: TRxData }>): boolean {
        const state = this.state as Record<string, unknown>;
        const next = newState as Record<string, unknown>;
        return ['values', 'rxData', 'rxStyle', 'applyBindings'].some(
            attr => state[attr] !== next[attr] && JSON.stringify(state[attr]) !== JSON.stringify(next[attr]),
        );
    }

    /**
     * Calculate the attributes that have a binding with the given state
     *
     * @param stateId ID of the state
     * @param newState the state of the widget that gets the calculated values
     * @param evaluated the attributes calculated in this run already. An attribute is registered once per binding
     * and state in it, but `formatBinding` always calculates the whole text, so once is enough
     */
    applyBinding(stateId: string, newState: typeof this.state, evaluated?: Set<string>): void {
        this.linkContext.bindings[stateId]?.forEach(item => {
            // `widget`, `widgetOid` and `wname` read other attributes, which can change within the run
            if (evaluated && !/widget|wname/.test(item.format)) {
                const key = `${item.type}.${item.view}.${item.attr}`;
                if (evaluated.has(key)) {
                    return;
                }
                evaluated.add(key);
            }

            const value = this.props.context.formatUtils.formatBinding({
                format: item.format,
                view: item.view,
                wid: this.props.id,
                widget: this.props.context.views[item.view].widgets[this.props.id],
                widgetData: newState.rxData as WidgetData,
                values: newState.values,
                moment: this.props.context.moment,
            });

            if (item.type === 'data') {
                (newState.rxData as Record<string, any>)[item.attr] = value;
                this.subscribeBoundId(item.attr, value);
            } else if (newState.rxStyle) {
                (newState.rxStyle as Record<string, any>)[item.attr] = value;
            }
        });
    }

    /**
     * If a binding delivers an object ID (e.g. in the "oid" attribute), subscribe to this ID too
     *
     * @param attr name of the widget attribute
     * @param value the calculated value of the binding
     */
    subscribeBoundId(attr: string, value: unknown): void {
        if (!isIdAttribute(attr, this.linkContext.widgetAttrInfo)) {
            return;
        }

        const previous = this.boundIds[attr];

        if (!isIdValue(value)) {
            // the binding does not deliver an ID (anymore) => release the one of the last run
            if (previous) {
                delete this.boundIds[attr];
                this.releaseBoundId(previous);
            }
            return;
        }

        if (previous === value) {
            return;
        }

        if (previous) {
            delete this.boundIds[attr];
            this.releaseBoundId(previous);
        }

        if (this.linkContext.IDs.includes(value)) {
            // the ID is used by the widget anyway, so it is not ours to manage
            return;
        }

        this.boundIds[attr] = value;
        this.linkContext.IDs.push(value);

        if (isVisibilityOidAttribute(attr)) {
            this.linkContext.visibility[value] ||= [];
            this.linkContext.visibility[value].push({ view: this.props.view, widget: this.props.id });
        }

        // if not yet mounted, componentDidMount will subscribe to all collected IDs
        if (this.rxMounted) {
            void this.props.context.socket.subscribeState(value, this.onStateChangedBind);
        }
    }

    /**
     * Give up an object ID that was subscribed for a binding, because the binding delivers another one now
     *
     * @param id the object ID of the previous run
     */
    releaseBoundId(id: string): void {
        // another bound attribute may still need it
        if (Object.values(this.boundIds).includes(id)) {
            return;
        }

        const pos = this.linkContext.IDs.indexOf(id);
        if (pos !== -1) {
            this.linkContext.IDs.splice(pos, 1);
        }

        VisBaseWidget.removeFromArray(this.linkContext.visibility, [id], this.props.view, this.props.id);

        if (this.rxMounted) {
            this.props.context.socket.unsubscribeState(id, this.onStateChangedBind);
        }
    }

    componentDidMount(): void {
        super.componentDidMount();
        this.rxMounted = true;
        if (getWidgetVisibilityRule(this.state.rxData as WidgetData | GroupData)) {
            // a widget that is shown only at a time of the day waits for no state
            this.onVisibilityTime();
        }

        const localStateIds = this.linkContext.IDs.filter(id => isLocalStateId(id));

        if (localStateIds.length) {
            // we need to register changes of local states
            this.localStateChangeCb = (_arg, id, val, ack, ts) => {
                if (!localStateIds.includes(id)) {
                    return;
                }

                this.onStateChanged(id, { val, ack, ts });
            };

            window.vis.registerOnChange(this.localStateChangeCb, 'val', this.props.id);
        }

        if (this.linkContext.IDs.length) {
            this.props.context.socket
                .subscribeStateAsync(this.linkContext.IDs, this.onStateChangedBind)
                .catch(e => console.error(`Cannot subscribe on ${this.linkContext.IDs.join(', ')}: ${e as Error}`));
        }

        // a binding with `states` shows the plain value until `common.states` of its object came in
        this.stopCommonStates =
            this.props.context.formatUtils?.onCommonStates?.(id => {
                if (this.rxMounted && this.linkContext.bindings[id]) {
                    this.onStateChanged();
                }
            }) || null;
    }

    onRxDataChanged(_prevRxData: typeof this.state.rxData): void {
        // will be overwritten in the widget implementation
    }

    onRxStyleChanged(_prevRxStyle: typeof this.state.rxStyle): void {
        // will be overwritten in the widget implementation
    }

    componentDidUpdate(_prevProps: VisRxWidgetProps, prevState: typeof this.state): void {
        // the base class ends a gesture here, so it must not be cut off
        super.componentDidUpdate();
        if (prevState) {
            if (JSON.stringify(this.state.rxData) !== JSON.stringify(prevState.rxData)) {
                this.onRxDataChanged(prevState.rxData);
            }
            if (JSON.stringify(this.state.rxStyle) !== JSON.stringify(prevState.rxStyle)) {
                this.onRxStyleChanged(prevState.rxStyle);
            }
        }
    }

    componentWillUnmount(): void {
        if (this.updateTimer) {
            clearTimeout(this.updateTimer);
            this.updateTimer = undefined;
        }
        if (this.bindingsTimer) {
            clearTimeout(this.bindingsTimer);
            this.bindingsTimer = undefined;
        }
        if (this.informIncludedWidgets) {
            clearTimeout(this.informIncludedWidgets);
            this.informIncludedWidgets = undefined;
        }
        this.stateUpdatedTimers.forEach(t => clearTimeout(t));
        this.stateUpdatedTimers.clear();
        this.rxMounted = false;
        this.stopCommonStates?.();
        this.stopCommonStates = null;

        if (this.linkContext.IDs.length) {
            this.props.context.socket.unsubscribeState(this.linkContext.IDs, this.onStateChangedBind);
        }

        if (this.localStateChangeCb) {
            window.vis.unregisterOnChange(this.localStateChangeCb, 'val', this.props.id);
        }

        super.componentWillUnmount();
    }

    /**
     * Check if the logged-in user's group has visibility permissions for this widget
     */
    isWidgetVisibleForGroup(newState: typeof this.newState): boolean {
        const userGroups = newState?.rxData?.['visibility-groups'];

        if (newState?.rxData?.['visibility-groups-action'] === 'hide') {
            if (userGroups?.length && !this.isUserMemberOfGroup(this.props.context.user, userGroups)) {
                return false;
            }
        }

        return true;
    }

    /**
     * Checks if the widget is visible according to the state id
     *
     * @param stateId state id to check visibility for
     * @param newState the new state
     */
    checkVisibility(stateId?: string | null, newState?: typeof this.newState): boolean {
        newState ||= this.state;

        if (!this.isWidgetVisibleForGroup(newState)) {
            return false;
        }

        if (!this.state.editMode) {
            if (!this.isWidgetFilteredOut(newState.rxData as WidgetData | GroupData)) {
                if (stateId) {
                    if (this.linkContext.visibility[stateId]) {
                        return !this.isHiddenByState(newState.rxData as WidgetData | GroupData, newState.values || {});
                    }
                } else {
                    // check if visible
                    return !this.isHiddenByState(newState.rxData as WidgetData | GroupData, newState.values || {});
                }
            } else {
                return false;
            }
        }

        return true;
    }

    /** The time of the day, the age of a state or a delay may have shown or hidden the widget */
    protected onVisibilityTime(): void {
        const userGroups = this.state.rxData?.['visibility-groups'];
        const visible =
            this.checkVisibility() &&
            // as onStateChanged() decides it: everything but "disabled" hides
            !(
                userGroups?.length &&
                this.state.rxData['visibility-groups-action'] !== 'disabled' &&
                !this.isUserMemberOfGroup(this.props.context.user, userGroups)
            );
        if (visible !== this.state.visible) {
            this.setState({ visible });
        }
    }

    onPropertiesUpdated(): void {
        const oldIDs = this.linkContext.IDs;
        // the link context is built anew below, so the bound IDs are collected anew as well
        this.boundIds = {};
        this.linkContext = {
            IDs: [],
            bindings: {},
            visibility: {},
            lastChanges: {},
            signals: {},
            widgetAttrInfo: this.linkContext.widgetAttrInfo,
        };

        const context = this.props.context;

        // extract bindings anew as data or style was changes
        getUsedObjectIDsInWidget(context.views, this.props.view, this.props.id, this.linkContext);

        // subscribe to some new IDs and remove old IDs
        const unsubscribe = oldIDs.filter(id => !this.linkContext.IDs.includes(id));
        if (unsubscribe.length) {
            // legacy connection can process arrays
            context.socket.unsubscribeState(unsubscribe, this.onStateChangedBind);
        }

        const subscribe = this.linkContext.IDs.filter(id => !oldIDs.includes(id));
        if (subscribe.length) {
            // legacy connection can process arrays
            void context.socket.subscribeState(subscribe, this.onStateChangedBind);
        }

        this.onStateChanged();
    }

    formatValue(value: number | string, round?: 0 | 1): string {
        if (typeof value === 'number') {
            if (round === 1) {
                value = Math.round(value * 10) / 10;
            } else if (round === 0) {
                value = Math.round(value);
            } else {
                value = Math.round(value * 100) / 100;
            }
            if (this.props.context.systemConfig?.common?.isFloatComma) {
                value = value.toString().replace('.', ',');
            }
        }

        return value == null ? '' : value.toString();
    }

    wrapContent(
        content: React.JSX.Element | React.JSX.Element[],
        addToHeader?: React.JSX.Element | null | React.JSX.Element[],
        cardContentStyle?: React.CSSProperties,
        headerStyle?: React.CSSProperties,
        onCardClick?: (e?: React.MouseEvent<HTMLElement>) => void,
        components?: Record<string, React.ComponentType<any>>,
    ): React.JSX.Element | React.JSX.Element[] | null {
        if (this.props.context.views[this.props.view].widgets[this.props.id].usedInWidget) {
            return content;
        }

        const MyCard: React.ElementType = components?.Card || Card;
        const MyCardContent: React.ElementType = components?.CardContent || CardContent;

        const style = {
            width: 'calc(100% - 8px)',
            height: 'calc(100% - 8px)',
            margin: 4,
            boxSizing: 'border-box',
            ...this.props.customSettings?.viewStyle?.visCard,
        };

        // apply style from the element
        Object.keys(this.state.rxStyle || {}).forEach(attr => {
            const value = (this.state.rxStyle as Record<string, number | string | boolean | null | undefined>)[attr];
            if (value != null && POSSIBLE_MUI_STYLES.includes(attr)) {
                attr = attr.replace(/(-\w)/g, text => text[1].toUpperCase());
                style[attr] = value;
            }
        });

        this.wrappedContent = true;

        return (
            <MyCard
                className="vis_rx_widget_card"
                style={style}
                onClick={onCardClick}
            >
                <MyCardContent
                    className="vis_rx_widget_card_content"
                    style={{
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        height: 'calc(100% - 32px)',
                        paddingBottom: 16,
                        position: 'relative',
                        ...cardContentStyle,
                    }}
                >
                    {this.state.rxData.widgetTitle ? (
                        <div
                            className="vis_rx_widget_card_name"
                            style={{
                                display: 'flex',
                                justifyContent: 'space-between',
                                width: '100%',
                                alignItems: 'center',
                            }}
                        >
                            <div
                                className="vis_rx_widget_card_name_div"
                                style={{
                                    fontSize: 24,
                                    paddingTop: 0,
                                    paddingBottom: 4,
                                    ...headerStyle,
                                }}
                            >
                                {this.state.rxData.widgetTitle}
                            </div>
                            {addToHeader || null}
                        </div>
                    ) : (
                        addToHeader || null
                    )}
                    {content}
                </MyCardContent>
            </MyCard>
        );
    }

    /**
     * Collect the styles of the widget that a MUI component understands, to apply them to the component
     * inside the widget. The styles that draw a frame are removed from the widget itself, as it would be
     * drawn twice otherwise.
     *
     * @param props the properties of the widget, as given to `renderWidgetBody`
     * @param style styles of the MUI component itself, that the widget styles are merged into
     */
    protected getMuiStyle(props: RxRenderWidgetProps, style?: React.CSSProperties): React.CSSProperties {
        const muiStyle: React.CSSProperties = { ...style };

        Object.keys(this.state.rxStyle || {}).forEach(attr => {
            const value = (this.state.rxStyle as Record<string, number | string | boolean | null | undefined>)[attr];
            if (value != null && POSSIBLE_MUI_STYLES.includes(attr)) {
                const name = attr.replace(/(-\w)/g, text => text[1].toUpperCase());
                (muiStyle as Record<string, number | string | boolean | null | undefined>)[name] = value;
                if (FRAME_MUI_STYLES.includes(attr)) {
                    delete (props.style as Record<string, number | string | boolean | null | undefined>)[name];
                }
            }
        });

        if (muiStyle.borderWidth) {
            muiStyle.borderWidth = VisBaseWidget.correctStylePxValue(muiStyle.borderWidth);
        }
        if (muiStyle.fontSize) {
            muiStyle.fontSize = VisBaseWidget.correctStylePxValue(muiStyle.fontSize);
        }

        // A MUI button lays out its label as a flex box, which does not care for text-align (#426), so the label
        // is moved to the side the text is aligned to. Center is left as it is: a button has its label there
        // anyway, and a switch or a checkbox that spans the widget would leave its place at the start.
        const justify = TEXT_ALIGN_TO_JUSTIFY[muiStyle.textAlign as string];
        if (justify && !muiStyle.justifyContent) {
            muiStyle.justifyContent = justify;
        }

        return muiStyle;
    }

    // A widget may render several elements, as the base class and the published types allow - a card and the
    // dialog it opens, for one.
    renderWidgetBody(props: RxRenderWidgetProps): React.JSX.Element | (React.JSX.Element | null)[] | null {
        props.id = this.props.id;

        props.className = `vis-widget${this.state.rxData.class ? ` ${this.state.rxData.class}` : ''}`;

        if (!this.state.editMode && this.state.disabled) {
            props.className = addClass(props.className, 'vis-user-disabled');
        }

        // a navigation widget that leads to the view that is shown is the active entry of the navigation
        const navView = (this.state.rxData as unknown as { nav_view?: string }).nav_view;
        if (navView && navView === this.props.context.activeView) {
            props.className = addClass(props.className, 'vis-nav-active');
        }

        Object.keys(this.state.rxStyle || {}).forEach(attr => {
            const value = (this.state.rxStyle as Record<string, number | string | boolean | null | undefined>)[attr];
            if (value != null) {
                if (!this.wrappedContent || !POSSIBLE_MUI_STYLES.includes(attr)) {
                    attr = attr.replace(/(-\w)/g, text => text[1].toUpperCase());

                    (props.style as Record<string, number | string | boolean | null | undefined>)[attr] = value;
                }
            }
        });

        if (this.props.isRelative) {
            props.style.position = this.state.rxStyle?.position || 'relative';
            delete props.style.top;
            delete props.style.left;
        } else {
            props.style.position = 'absolute';
        }

        if (this.state.editMode) {
            const zIndex = this.state.rxStyle
                ? parseInt((this.state.rxStyle?.['z-index'] as unknown as string) || '0', 10)
                : 0;
            if (this.state.selected && !this.props.isRelative) {
                // A selected widget goes to the foreground, so that whatever lies on it does not hide the one
                // being edited. Only an absolute one: a relative widget sits in the flow, and the absolute
                // widgets drawn over it were put there on purpose. Lifting it above them lifts its overlay
                // too - and that overlay is what takes the mouse, so every click meant for the widget on top
                // went to the relative one underneath, which could not even be grabbed any more.
                // A selected widget that stays under something is still reachable: its name plate and its
                // resize handles are drawn in the adorner layer above every widget (see visAdornerLayer.ts).
                props.style.zIndex = 800 + zIndex;
            } else {
                props.style.zIndex = zIndex;
            }
        }

        return null;
    }

    getWidgetView(view: string, props?: Partial<VisViewProps>): React.JSX.Element {
        const context = this.props.context;
        const VisViewComponent = context.VisView;
        props ||= {};

        return (
            <VisViewComponent
                context={this.props.context}
                viewsActiveFilter={this.props.viewsActiveFilter || {}}
                activeView={view}
                editMode={false}
                key={`${this.props.id}_${view}`}
                view={view}
                visInWidget
                theme={this.props.context.theme}
                // a view in a dialog, a tab or a "view in widget" keeps the colors and the theme
                // that a surrounding layout (e.g. jaeger-design) gives to the widget
                customSettings={this.props.customSettings}
                {...props}
            />
        );
    }

    /**
     * Render another widget inside this widget.
     * Returns `null` if the widget cannot be rendered, e.g. if the widget sets are not loaded yet
     * or if the current user has no access to the requested widget.
     */
    getWidgetInWidget(
        view: string,
        wid: AnyWidgetId,
        props?: {
            index?: number;
            refParent?: React.RefObject<HTMLDivElement | null>;
            isRelative?: boolean;
        },
    ): React.JSX.Element | null {
        props ||= {};

        // old (can) widgets require props.refParent
        return this.props.context.VisView.getOneWidget(props.index || 0, this.props.context.views[view].widgets[wid], {
            // custom attributes
            context: this.props.context,
            editMode: this.state.editMode,
            id: wid,
            isRelative: props.isRelative !== undefined ? props.isRelative : true,
            mouseDownOnView: this.mouseDownOnView,
            moveAllowed: false,
            ignoreMouseEvents: this.state.editMode ? true : this.ignoreMouseEvents,
            onIgnoreMouseEvents: this.props.onIgnoreMouseEvents,
            refParent: props.refParent,
            askView: this.props.askView,
            relativeWidgetOrder: [wid],
            selectedGroup: this.props.selectedGroup,
            selectedWidgets: this.props.selectedWidgets,
            view,
            viewsActiveFilter: this.props.viewsActiveFilter,
            customSettings: this.props.customSettings,
        });
    }

    isSignalVisible(index: number): boolean {
        const oid = this.state.rxData[`signals-oid-${index}`];

        if (oid) {
            /** The state value */
            let val = this.state.values[`${oid}.val`];

            const condition = this.state.rxData[`signals-cond-${index}`] ?? '==';
            /** The value the state value needs to match */
            let targetValue = this.state.rxData[`signals-val-${index}`] ?? 'true';

            if (val == null) {
                // the user compares explicitly against null => use the "null" placeholder in the comparison below.
                // 'exist'/'not exist' must not depend on the comparison value, so they keep the early return.
                if (targetValue !== 'null' || condition === 'exist' || condition === 'not exist') {
                    return condition === 'not exist';
                }
                val = 'null';
            }

            if (!condition || targetValue == null) {
                return condition === 'not exist';
            }

            if (val === 'null' && condition !== 'exist' && condition !== 'not exist' && targetValue !== 'null') {
                return false;
            }

            const valueType = typeof val;

            if (valueType === 'boolean' || val === 'false' || val === 'true') {
                targetValue =
                    targetValue === 'true' || targetValue === true || targetValue === 1 || targetValue === '1';
            } else if (valueType === 'number') {
                targetValue = parseFloat(targetValue);
            } else if (valueType === 'object') {
                val = JSON.stringify(val);
            }

            switch (condition) {
                case '==':
                    targetValue = targetValue.toString();
                    val = val.toString();
                    if (val === '1') {
                        val = 'true';
                    }
                    if (targetValue === '1') {
                        targetValue = 'true';
                    }
                    if (val === '0') {
                        val = 'false';
                    }
                    if (targetValue === '0') {
                        targetValue = 'false';
                    }
                    return targetValue === val;
                case '!=':
                    targetValue = targetValue.toString();
                    val = val.toString();
                    if (val === '1') {
                        val = 'true';
                    }
                    if (targetValue === '1') {
                        targetValue = 'true';
                    }
                    if (val === '0') {
                        val = 'false';
                    }
                    if (targetValue === '0') {
                        targetValue = 'false';
                    }
                    return targetValue !== val;
                case '>=':
                    return val >= targetValue;
                case '<=':
                    return val <= targetValue;
                case '>':
                    return val > targetValue;
                case '<':
                    return val < targetValue;
                case 'consist':
                    targetValue = targetValue.toString();
                    val = val.toString();
                    return val.toString().includes(targetValue);
                case 'not consist':
                    targetValue = targetValue.toString();
                    val = val.toString();
                    return !val.toString().includes(targetValue);
                // 'exist'/'not exist' test the state value, not the comparison value
                case 'exist':
                    return val !== 'null';
                case 'not exist':
                    return val === 'null';
                default:
                    console.log(`Unknown signals condition for ${this.props.id}: ${condition}`);
                    return false;
            }
        } else {
            return false;
        }
    }

    static text2style(textStyle: string, style: React.CSSProperties): React.CSSProperties {
        if (textStyle) {
            style ||= {};
            const parts = textStyle.split(';');
            parts.forEach(part => {
                const [attr, value] = part.split(':');
                if (attr && value) {
                    // convert attr into camelCase notation
                    const attrParts = attr.trim().split('-');
                    for (let p = 1; p < attrParts.length; p++) {
                        attrParts[p] = attrParts[p][0].toUpperCase() + attrParts[p].substring(1);
                    }

                    (style as Record<string, string>)[attrParts.join('')] = value.trim();
                }
            });
        }
        return style;
    }

    renderSignal(index: number): React.JSX.Element | null {
        const oid = this.state.rxData[`signals-oid-${index}`];
        if (!oid || oid === 'nothing_selected') {
            return null;
        }
        if (this.props.editMode && this.state.rxData[`signals-hide-edit-${index}`]) {
            return null;
        }

        // check value
        if (this.props.editMode || this.isSignalVisible(index)) {
            let icon = this.state.rxData[`signals-smallIcon-${index}`];
            let color;
            if (icon) {
                color = this.state.rxData[`signals-color-${index}`];
            } else {
                icon = this.state.rxData[`signals-icon-${index}`];
            }

            const style: React.CSSProperties = {
                color,
                position: 'absolute',
                top: `${parseInt(this.state.rxData[`signals-vert-${index}`], 10) || 0}%`,
                left: `${parseInt(this.state.rxData[`signals-horz-${index}`], 10) || 0}%`,
                zIndex: 10,
                textAlign: 'center',
                // make it possible to click through signal if in front of the widget
                pointerEvents: 'none',
            };
            if (icon) {
                const imageStyle = {
                    width: parseFloat(this.state.rxData[`signals-icon-size-${index}`]) || 32,
                    height: 'auto',
                };
                icon = (
                    <Icon
                        src={icon}
                        style={imageStyle}
                        className="vis-signal-icon"
                    />
                );
            }
            VisRxWidget.text2style(this.state.rxData[`signals-icon-style-${index}`], style);
            let text = this.state.rxData[`signals-text-${index}`];
            if (text) {
                const textStyle = {
                    color: this.state.rxData[`signals-color-${index}`],
                };
                VisRxWidget.text2style(this.state.rxData[`signals-text-style-${index}`], textStyle);
                text = (
                    <div
                        className="vis-signal-text"
                        style={textStyle}
                    >
                        {this.state.rxData[`signals-text-${index}`].replace(
                            '%s',
                            (this.state.values[`${oid}.val`] ?? '').toString(),
                        )}
                    </div>
                );
            } else {
                text = null;
            }

            // class name only to address the icon by user's CSS
            return (
                <div
                    style={style}
                    className={this.state.rxData[`signals-blink-${index}`] ? 'vis-signals-blink' : undefined}
                >
                    {icon}
                    {text}
                </div>
            );
        }
        return null;
    }

    renderLastChange(widgetStyle: CSSStyleDeclaration | React.CSSProperties): React.JSX.Element | null {
        const oid = this.state.rxData['lc-oid'];
        if (!oid || oid === 'nothing_selected') {
            return null;
        }
        // show last change
        const border = parseInt(this.state.rxData['lc-border-radius'], 10) || 0;
        const style: Record<string, any> = {
            backgroundColor: 'rgba(182, 182, 182, 0.6)',
            fontFamily: 'Tahoma',
            position: 'absolute',
            zIndex: 0,
            borderRadius:
                this.state.rxData['lc-position-horz'] === 'left'
                    ? `${border}px 0 0 ${border}px`
                    : this.state.rxData['lc-position-horz'] === 'right'
                      ? `0 ${border}px ${border}px 0`
                      : border,
            whiteSpace: 'nowrap',
        };
        const fontSize = this.state.rxData['lc-font-size'];
        if (fontSize) {
            if (fontSize.match(/\D/)) {
                style.fontSize = this.state.rxData['lc-font-size'];
            } else {
                style.fontSize = parseFloat(this.state.rxData['lc-font-size']);
            }
        }
        if (this.state.rxData['lc-font-style']) {
            style.fontStyle = this.state.rxData['lc-font-style'];
        }
        if (this.state.rxData['lc-font-family']) {
            style.fontFamily = this.state.rxData['lc-font-family'];
        }
        if (this.state.rxData['lc-bkg-color']) {
            style.backgroundColor = this.state.rxData['lc-bkg-color'];
        }
        if (this.state.rxData['lc-color']) {
            style.color = this.state.rxData['lc-color'];
        }
        if (this.state.rxData['lc-border-width']) {
            style.borderWidth = parseInt(this.state.rxData['lc-border-width'], 10) || 0;
        }
        if (this.state.rxData['lc-border-style']) {
            style.borderStyle = this.state.rxData['lc-border-style'];
        }
        if (this.state.rxData['lc-border-color']) {
            style.borderColor = this.state.rxData['lc-border-color'];
        }
        const padding = parseInt(this.state.rxData['lc-padding'], 10);
        if (padding) {
            style.padding = padding;
        } else {
            style.paddingTop = 3;
            style.paddingBottom = 3;
        }
        if (this.state.rxData['lc-zindex']) {
            style.zIndex = this.state.rxData['lc-zindex'];
        }
        if (this.state.rxData['lc-position-vert'] === 'top') {
            style.top = parseInt(this.state.rxData['lc-offset-vert'], 10);
        } else if (this.state.rxData['lc-position-vert'] === 'bottom') {
            style.bottom = parseInt(this.state.rxData['lc-offset-vert'], 10);
        } else if (this.state.rxData['lc-position-vert'] === 'middle') {
            style.top = `calc(50% + ${parseInt(this.state.rxData['lc-offset-vert'], 10) - 10}px)`;
        }
        const offset = parseFloat(this.state.rxData['lc-offset-horz']) || 0;
        if (this.state.rxData['lc-position-horz'] === 'left') {
            style.right = `calc(100% - ${offset}px)`;
            if (!padding) {
                style.paddingRight = 10;
                style.paddingLeft = 10;
            }
        } else if (this.state.rxData['lc-position-horz'] === 'right') {
            style.left = `calc(100% + ${offset}px)`;
            if (!padding) {
                style.paddingRight = 10;
                style.paddingLeft = 10;
            }
        } else if (this.state.rxData['lc-position-horz'] === 'middle') {
            style.left = `calc(50% + ${offset}px)`;
        }

        const divLastChange = window.document.createElement('div');
        // `<div class="vis-last-change" data-type="${data['lc-type']}" data-format="${data['lc-format']}" data-interval="${data['lc-is-interval']}">${this.binds.basic.formatDate(this.states.attr(`${data['lc-oid']}.${data['lc-type'] === 'last-change' ? 'lc' : 'ts'}`), data['lc-format'], data['lc-is-interval'], data['lc-is-moment'])}</div>`
        divLastChange.className = '';

        calculateOverflow(widgetStyle);

        return (
            <div
                className="vis-last-change" // just to have a possibility to address it in the user's CSS
                style={style}
            >
                {this.formatDate(
                    this.state.values[
                        `${this.state.rxData['lc-oid']}.${this.state.rxData['lc-type'] === 'last-change' ? 'lc' : 'ts'}`
                    ],
                    this.state.rxData['lc-format'],
                    this.state.rxData['lc-is-interval'],
                    this.state.rxData['lc-is-moment'],
                    true,
                )}
            </div>
        );
    }

    renderSignals(): React.ReactNode {
        const count = parseInt(this.state.rxData?.['signals-count'], 10) || 0;

        if (!count) {
            return null;
        }

        const result = [];
        for (let i = 0; i < count; i++) {
            result.push(this.renderSignal(i));
        }

        return result;
    }

    render(): React.JSX.Element | null {
        if (!this.state.visible && !this.state.editMode) {
            return null;
        }

        if (this.state.applyBindings && !this.bindingsTimer) {
            this.bindingsTimer = setTimeout((): void => {
                this.bindingsTimer = undefined;
                this.onPropertiesUpdated();

                const refs: any[] = [];
                // if the widget has included widgets, so inform them about the new size or position
                const oWidget = this.props.context.views[this.props.view].widgets[this.props.id];
                const attrs = Object.keys(oWidget.data);
                attrs.forEach(attr => {
                    if (attr.startsWith('widget') && oWidget.data[attr]) {
                        const ref = this.props.askView?.('getRef', { id: oWidget.data[attr] });
                        ref && refs.push(ref);
                    }
                });

                this.informIncludedWidgets && clearTimeout(this.informIncludedWidgets);
                if (refs) {
                    this.informIncludedWidgets = setTimeout(() => {
                        this.informIncludedWidgets = undefined;
                        refs.forEach(ref => ref.onCommand('updatePosition'));
                    }, 200);
                }
            }, 10);
        }

        // restore visibility in editMode
        if (this.state.editMode && this.filterDisplay !== undefined && this.refService.current) {
            this.refService.current.style.display = this.filterDisplay;
            delete this.filterDisplay;
        }

        return super.render();
    }

    /**
     * Get information about a specific widget, needs to be implemented by widget class
     */
    // eslint-disable-next-line class-methods-use-this
    getWidgetInfo(): Readonly<RxWidgetInfo> {
        throw new Error('not implemented');
    }
}

export default VisRxWidget;
