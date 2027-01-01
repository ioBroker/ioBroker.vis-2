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
import type React from 'react';
import type { Component, JSX } from 'react';
import type {
    AnyWidgetId,
    RxWidgetInfo,
    VisRxWidgetStateValues,
    StateID,
    RxWidgetInfoAttributesField,
    RxRenderWidgetProps,
    RxWidgetInfoWriteable,
    Writeable,
    VisViewProps,
    VisBaseWidgetProps,
    VisWidgetCommand,
    VisFeature,
} from './index';
import VisBaseWidget, { type VisBaseWidgetState } from './visBaseWidget';
export type VisRxWidgetProps = VisBaseWidgetProps;

export interface VisRxData {
    _originalData?: string;
    filterkey?: string | string[];
    /** If value is hide widget should be hidden if user not in groups, else disabled */
    'visibility-groups-action': 'hide' | 'disabled';
    /** If entry in an array but user not in array, apply visibility-groups-action logic */
    'visibility-groups': string[];
}

export interface VisRxWidgetState extends VisBaseWidgetState {
    rxData: VisRxData;
    values: VisRxWidgetStateValues;
    visible: boolean;
    disabled?: boolean;
}

export declare const POSSIBLE_MUI_STYLES: string[];

declare class VisRxWidget<
    TRxData extends Record<string, any>,
    TState extends Partial<VisRxWidgetState> = VisRxWidgetState,
> extends VisBaseWidget<
    VisRxWidgetState &
        TState & {
            rxData: TRxData;
        }
> {
    static POSSIBLE_MUI_STYLES: string[];
    /**
     * What this vis-2 can do beyond the widget API of every version, see `VisFeature`. Older versions have no list at
     * all, so ask `window.visRxWidget.FEATURES?.includes(...)`.
     */
    static FEATURES?: VisFeature[];
    private linkContext;
    /** Method called when state changed */
    private readonly onStateChangedBind: (id: StateID, state: ioBroker.State, doNotApplyState?: any) => void;
    protected newState?: Partial<VisRxWidgetState & TState & { rxData: TRxData }> | null;
    private wrappedContent?: boolean;
    private updateTimer?: ReturnType<typeof setTimeout>;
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
    private filterDisplay?: '' | 'none' | 'block' | 'inline' | 'inline-block';
    constructor(props: VisRxWidgetProps);
    static findField(
        widgetInfo: RxWidgetInfo | RxWidgetInfoWriteable,
        name: string,
    ): Writeable<RxWidgetInfoAttributesField> | null;
    static getI18nPrefix(): string;
    static getText(text: ioBroker.StringOrTranslated): string;
    static t(key: string, ...args: string[]): string;
    static getLanguage(): ioBroker.Languages;
    onCommand(command: VisWidgetCommand, _option?: any): any;
    onStateUpdated(id: string, state: ioBroker.State): void;
    onIoBrokerStateChanged: (id: StateID, state: ioBroker.State | null | undefined) => void;
    /**
     * Called if ioBroker state changed
     */
    onStateChanged(
        /** state object */
        id?: StateID | null,
        /** state value */
        state?: ioBroker.State | null,
        /** if state should not be set */
        doNotApplyState?: boolean,
    ): Partial<
        VisRxWidgetState &
            TState & {
                rxData: TRxData;
            }
    > | null;
    /**
     * Calculate the attributes that have a binding with the given state
     *
     * @param stateId ID of the state
     * @param newState the state of the widget that gets the calculated values
     * @param evaluated the attributes calculated in this run already. An attribute is registered once per binding
     * and state in it, but `formatBinding` always calculates the whole text, so once is enough
     */
    applyBinding(stateId: string, newState: typeof this.state, evaluated?: Set<string>): void;
    componentDidMount(): void;
    onRxDataChanged(_prevRxData: typeof this.state.rxData): void;
    onRxStyleChanged(_prevRxStyle: typeof this.state.rxStyle): void;
    componentDidUpdate(prevProps: VisRxWidgetProps, prevState: typeof this.state): void;
    componentWillUnmount(): void;
    /**
     * Check if the logged-in user's group has visibility permissions for this widget
     */
    isWidgetVisibleForGroup(newState: typeof this.newState): boolean;
    /**
     * Checks if the widget is visible, according to the state, id
     *
     * @param stateId state id to check visibility for
     * @param newState the new state
     */
    checkVisibility(stateId?: string | null, newState?: typeof this.newState): boolean;
    onPropertiesUpdated(): void;
    formatValue(value: number | string, round?: 0 | 1): string;
    wrapContent(
        content: React.JSX.Element | React.JSX.Element[],
        addToHeader?: React.JSX.Element | null | React.JSX.Element[],
        cardContentStyle?: React.CSSProperties,
        headerStyle?: React.CSSProperties,
        onCardClick?: (e?: React.MouseEvent<HTMLDivElement>) => void,
        components?: Record<string, Component<any>>,
    ): JSX.Element | JSX.Element[] | null;
    renderWidgetBody(props: RxRenderWidgetProps): JSX.Element[] | JSX.Element | null;
    getWidgetView(view: string, props?: Partial<VisViewProps>): JSX.Element;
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
    ): JSX.Element | null;
    isSignalVisible(index: number): boolean;
    static text2style(textStyle: string, style: React.CSSProperties): React.CSSProperties;
    renderSignal(index: number): JSX.Element;
    renderLastChange(widgetStyle: CSSStyleDeclaration | React.CSSProperties): JSX.Element;
    renderSignals(): React.ReactNode;
    render(): React.JSX.Element | null;
    /**
     * Get information about a specific widget, needs to be implemented by widget class
     */
    getWidgetInfo(): Readonly<RxWidgetInfo>;
}

export default VisRxWidget;
