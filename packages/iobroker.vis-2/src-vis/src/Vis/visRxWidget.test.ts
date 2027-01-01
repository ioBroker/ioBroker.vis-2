import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { VisRxWidget } from './visRxWidget';

/**
 * A widget without React: `setState` only records what it gets, and `commit()` applies it the way React
 * does later - so the time between the two, in which `this.state` is still old, can be tested.
 */
function createWidget(): {
    widget: any;
    setStates: any[];
    commit: () => void;
} {
    const widget: any = Object.create(VisRxWidget.prototype);
    const setStates: any[] = [];
    widget.props = { id: 'w000001', editMode: false, context: {} };
    widget.state = { values: {}, data: {}, style: {}, rxData: {}, rxStyle: {}, editMode: false };
    widget.linkContext = { IDs: [], bindings: {}, visibility: {}, lastChanges: {}, signals: {}, widgetAttrInfo: {} };
    widget.stateUpdatedTimers = new Set();
    widget.newState = null;
    widget.pendingValues = null;
    widget.checkVisibility = () => true;
    widget.updateMarksRect = () => {};
    widget.onRxDataChanged = () => {};
    widget.onRxStyleChanged = () => {};
    const callbacks: ((() => void) | undefined)[] = [];
    widget.setState = (state: any, callback?: () => void) => {
        setStates.push(state);
        callbacks.push(callback);
    };
    const commit = (): void => {
        const prevState = widget.state;
        widget.state = { ...widget.state, ...setStates.shift() };
        widget.componentDidUpdate(widget.props, prevState);
        callbacks.shift()?.();
    };
    return { widget, setStates, commit };
}

describe('VisRxWidget.onStateChanged', () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    // #565: after a view switch, a binding showed "undefined" until its state changed again
    it('keeps a value whose update React has not applied yet', () => {
        const { widget, setStates } = createWidget();

        // the first values after mounting, handed to setState together
        widget.onStateChanged('a.0.bool', { val: false, ack: true });
        widget.onStateChanged('a.0.number', { val: 1, ack: true });
        vi.advanceTimersByTime(60);
        expect(setStates).toHaveLength(1);

        // another state changes before React applied the first update
        widget.onStateChanged('a.0.number', { val: 2, ack: true });
        vi.advanceTimersByTime(60);

        expect(setStates).toHaveLength(2);
        expect(setStates[1].values['a.0.bool.val']).toBe(false);
        expect(setStates[1].values['a.0.number.val']).toBe(2);
    });

    it('starts from the state again once React applied the update', () => {
        const { widget, setStates, commit } = createWidget();

        widget.onStateChanged('a.0.number', { val: 1, ack: true });
        vi.advanceTimersByTime(60);
        commit();
        expect(widget.state.values['a.0.number.val']).toBe(1);

        // a value the state got afterwards in another way is not overwritten by the old pending one
        widget.state = { ...widget.state, values: { ...widget.state.values, 'a.0.other.val': 'x' } };
        widget.onStateChanged('a.0.number', { val: 2, ack: true });
        vi.advanceTimersByTime(60);

        expect(setStates[0].values['a.0.other.val']).toBe('x');
        expect(setStates[0].values['a.0.number.val']).toBe(2);
    });

    // JQuiButton, JQuiBinaryState and JQuiInput override componentDidUpdate without calling super
    it('forgets the pending values once React applied them, even if componentDidUpdate does not call super', () => {
        const { widget, commit } = createWidget();
        widget.componentDidUpdate = () => {};

        widget.onStateChanged('a.0.number', { val: 1, ack: true });
        vi.advanceTimersByTime(60);
        expect(widget.pendingValues).not.toBeNull();
        commit();

        expect(widget.pendingValues).toBeNull();
    });

    it('applies nothing for a change that changes nothing', () => {
        const { widget, setStates, commit } = createWidget();

        widget.onStateChanged('a.0.number', { val: 1, ack: true });
        vi.advanceTimersByTime(60);
        commit();
        widget.onStateChanged('a.0.number', { val: 1, ack: true });
        vi.advanceTimersByTime(60);

        expect(setStates).toHaveLength(0);
    });

    // #762: every change started the 50 ms again, so a state that changes every 20 ms was never shown
    it('shows a state that changes more often than every 50 ms at least every 50 ms', () => {
        const { widget, setStates } = createWidget();

        for (let val = 1; val <= 10; val++) {
            widget.onStateChanged('a.0.fast', { val, ack: true });
            vi.advanceTimersByTime(20);
        }
        vi.advanceTimersByTime(50);

        // each update with the value the state had when it was due
        expect(setStates.map(state => state.values['a.0.fast.val'])).toEqual([3, 6, 9, 10]);
    });
});

describe('VisRxWidget bindings', () => {
    /** A widget whose bindings are registered the way the runtime does it, and the formats it evaluates */
    async function createBoundWidget(
        data: Record<string, any>,
        style: Record<string, any> = {},
    ): Promise<{ widget: any; formats: string[] }> {
        const { default: VisFormatUtils } = await import('./visFormatUtils');
        const { getUsedObjectIDsInWidget } = await import('./visUtils');
        const views: any = { v: { widgets: { w000001: { tpl: 'tplHtml', data, style } } } };
        const { widget } = createWidget();
        const formatUtils = new VisFormatUtils({ vis: { editMode: false, states: {} } as any });
        const formats: string[] = [];
        const formatBinding = formatUtils.formatBinding.bind(formatUtils);
        formatUtils.formatBinding = options => {
            formats.push(options.format);
            return formatBinding(options);
        };
        widget.props.view = 'v';
        widget.props.context = { formatUtils, views };
        widget.state = { ...widget.state, data, style };
        getUsedObjectIDsInWidget(views, 'v', 'w000001', widget.linkContext);
        return { widget, formats };
    }

    it('evaluates an attribute once per state change, however many bindings it has', async () => {
        const html = '{a.0.x} {a.0.x} {v:a.0.x;w:a.0.y;v+w} {a.0.y}';
        const { widget, formats } = await createBoundWidget({ html }, { color: '{a.0.x}{a.0.y}' });

        widget.onStateChanged('a.0.x', { val: 1 }, true);
        expect(formats).toEqual([html, '{a.0.x}{a.0.y}']);

        widget.state.values = { 'a.0.x.val': 1 };
        const newState = widget.onStateChanged('a.0.y', { val: 2 }, true);
        expect(formats).toHaveLength(4);
        expect(newState.rxData.html).toBe('1 1 3 2');
        expect(newState.rxStyle.color).toBe('12');
    });

    it('keeps an attribute of the data and one of the style with the same name apart', async () => {
        const { widget } = await createBoundWidget({ color: 'd{a.0.x}' }, { color: 's{a.0.x}' });

        const newState = widget.onStateChanged('a.0.x', { val: 1 }, true);
        expect(newState.rxData.color).toBe('d1');
        expect(newState.rxStyle.color).toBe('s1');
    });

    it('shows an empty or missing value without failing', async () => {
        const { widget } = await createBoundWidget({ html: '[{a.0.x}][{v:a.0.x;v===null?"none":v}]' });

        expect(widget.onStateChanged('a.0.x', { val: null }, true).rxData.html).toBe('[null][none]');
        expect(() => widget.onStateChanged('a.0.x', null, true)).not.toThrow();
    });

    // the name is bound too and may be calculated after the first evaluation of the text
    it('evaluates a binding that reads other attributes of the widget again', async () => {
        const { widget } = await createBoundWidget({ html: '{a.0.x} {n:wname;x:a.0.y;n+x}', name: 'N{a.0.x}' });

        widget.state.values = { 'a.0.y.val': 2 };
        expect(widget.onStateChanged('a.0.x', { val: 1 }, true).rxData.html).toBe('1 N12');
    });
});

describe('VisRxWidget subscriptions', () => {
    function createSocket(): { socket: any; handlers: Record<string, any[]> } {
        // like the socket client: a callback is removed only if it is the one that was subscribed
        const handlers: Record<string, any[]> = {};
        const subscribe = (ids: string | string[], cb: any): Promise<void> => {
            (Array.isArray(ids) ? ids : [ids]).forEach(id => (handlers[id] ||= []).push(cb));
            return Promise.resolve();
        };
        const socket = {
            subscribeState: subscribe,
            subscribeStateAsync: subscribe,
            unsubscribeState: (ids: string | string[], cb: any): void =>
                (Array.isArray(ids) ? ids : [ids]).forEach(id => {
                    const pos = handlers[id]?.indexOf(cb) ?? -1;
                    pos !== -1 && handlers[id].splice(pos, 1);
                }),
        };
        return { socket, handlers };
    }

    // #565: every view switch left the callbacks of the unmounted widgets behind
    it('removes the callback it subscribed when it is unmounted', () => {
        vi.spyOn(Object.getPrototypeOf(VisRxWidget.prototype), 'componentDidMount').mockImplementation(() => {});
        vi.spyOn(Object.getPrototypeOf(VisRxWidget.prototype), 'componentWillUnmount').mockImplementation(() => {});
        const { socket, handlers } = createSocket();

        for (let i = 0; i < 3; i++) {
            const { widget } = createWidget();
            widget.props.context = { socket };
            widget.onStateChangedBind = widget.onStateChanged.bind(widget);
            widget.linkContext.IDs = ['a.0.bool', 'a.0.number'];
            widget.componentDidMount();
            expect(handlers['a.0.bool']).toHaveLength(1);
            widget.componentWillUnmount();
        }

        expect(handlers['a.0.bool']).toHaveLength(0);
        expect(handlers['a.0.number']).toHaveLength(0);
    });

    // the binding operation `states` shows the plain value until common.states of the object came in
    it('calculates a binding with states again when the object came in, and stops listening when unmounted', async () => {
        vi.spyOn(Object.getPrototypeOf(VisRxWidget.prototype), 'componentDidMount').mockImplementation(() => {});
        vi.spyOn(Object.getPrototypeOf(VisRxWidget.prototype), 'componentWillUnmount').mockImplementation(() => {});
        const { default: VisFormatUtils } = await import('./visFormatUtils');
        const { socket } = createSocket();
        let resolveObject: (obj: any) => void = () => {};
        const formatUtils = new VisFormatUtils({
            vis: { editMode: false, states: {}, language: 'de', objects: {} } as any,
            getObject: () =>
                new Promise(resolve => {
                    resolveObject = resolve;
                }),
        });
        const format = 'Fenster: {a.0.window;states}';

        const { widget, setStates, commit } = createWidget();
        widget.props.view = 'v';
        widget.props.context = {
            socket,
            formatUtils,
            views: { v: { widgets: { w000001: { tpl: 'tplHtml', data: { html: format }, style: {} } } } },
        };
        widget.state = { ...widget.state, data: { html: format }, values: { 'a.0.window.val': 2 } };
        widget.onStateChangedBind = widget.onStateChanged.bind(widget);
        widget.linkContext.IDs = ['a.0.window'];
        widget.linkContext.bindings = { 'a.0.window': [{ format, view: 'v', type: 'data', attr: 'html' }] };
        widget.subscribeBoundId = () => {};

        vi.useFakeTimers();
        try {
            widget.componentDidMount();
            widget.onStateChanged();
            vi.advanceTimersByTime(60);
            expect(setStates[0].rxData.html).toBe('Fenster: 2');
            commit();

            resolveObject({ common: { states: { 0: 'Zu', 2: { en: 'Open', de: 'Offen' } } } });
            await vi.advanceTimersByTimeAsync(60);
            expect(setStates[0].rxData.html).toBe('Fenster: Offen');
            commit();

            widget.componentWillUnmount();
            expect((formatUtils as any).commonStatesListeners.size).toBe(0);
        } finally {
            vi.useRealTimers();
        }
    });
});
