/**
 *  ioBroker.vis
 *  https://github.com/ioBroker/ioBroker.vis
 *
 *  Copyright (c) 2022-2023 Denis Haev https://github.com/GermanBluefox,
 *  Creative Common Attribution-NonCommercial (CC BY-NC)
 *
 *  http://creativecommons.org/licenses/by-nc/4.0/
 *
 * Short content:
 * Licensees may copy, distribute, display and perform the work and make derivative works based on it only if they give the author or licensor the credits in the manner specified by these.
 * Licensees may copy, distribute, display, and perform the work and make derivative works based on it only for noncommercial purposes.
 * (Free for non-commercial use).
 */
import { type Moment } from 'moment';
import { deepClone } from '@/Utilities/utils';
import type {
    VisLegacy,
    AnyWidgetId,
    WidgetData,
    Widget,
    VisRxWidgetStateValues,
    VisBinding,
    VisBindingOperationArgument,
} from '@iobroker/types-vis-2';

import { getCommonStateText } from './visCommonStates';
import { extractBinding } from './visUtils';

interface VisFormatUtilsProps {
    vis: VisLegacy;
    /**
     * Reads an object, for the operation `states` (its `common.states`). Without it, only the objects in `vis.objects`
     * are known - in the editor that is all of them.
     */
    getObject?: (id: string) => Promise<ioBroker.Object | null | undefined>;
}

/** Called when `common.states` of an object came in, so that the bindings of its ID are calculated again */
export type CommonStatesListener = (id: string) => void;

/** Longest piece of a value that is written to the console */
const MAX_LOG_LENGTH = 200;

/**
 * Shorten a value for the console.
 *
 * Anything that is written here can be a whole widget attribute, and the HTML of a widget is easily some
 * hundred lines long. As braces in that HTML - the CSS of the widget, for example - are read as a binding, one
 * such widget produces hundreds of failing bindings, and every one of them used to print the complete HTML. A
 * log of a few thousand lines was the result, in which the errors that actually matter cannot be found anymore.
 *
 * @param value value to write to the console
 * @returns the value, cut off after `MAX_LOG_LENGTH` characters
 */
function shortenForLog(value: string): string {
    if (typeof value !== 'string' || value.length <= MAX_LOG_LENGTH) {
        return value;
    }
    return `${value.substring(0, MAX_LOG_LENGTH)}… (${value.length} characters)`;
}

/**
 * Which entry of an `array(...)` operation a value picks.
 *
 * A boolean names the second entry when it is true and the first when it is false, which is what the operation is
 * mostly used for: `{id.ack;array(not acknowledged,acknowledged)}` - that is even the example of the README, and it
 * gave `undefined` before, as `parseInt(true)` is no number. Everything else is read as the index it was.
 *
 * @param value the value of the state
 * @returns the index in the list of the operation
 */
export function getArrayIndex(value: any): number {
    if (value === true || value === 'true') {
        return 1;
    }
    if (value === false || value === 'false') {
        return 0;
    }
    return parseInt(value, 10);
}

class VisFormatUtils {
    private readonly vis: VisLegacy;

    private readonly bindingsCache: Record<string, VisBinding[]>;

    private readonly getObject: VisFormatUtilsProps['getObject'];

    /**
     * `common.states` of the objects a binding with `states` asked for: undefined while the object is read, null if
     * it has none or cannot be read. Read once per object and page, like "Values from the object" of the jQui
     * "States control".
     */
    private readonly commonStates = new Map<string, unknown>();

    private readonly commonStatesListeners = new Set<CommonStatesListener>();

    /**
     * The formulas of bindings that failed, with their error. A widget is rendered again with every value that
     * changes, and its failing formula failed again each time: the same error filled the console. It is reported
     * once now.
     */
    private readonly reportedEvalErrors = new Set<string>();

    constructor(props: VisFormatUtilsProps) {
        this.vis = props.vis;
        this.getObject = props.getObject;
        this.bindingsCache = {};
        // required options in vis
        //      user
        //      loginRequired
        //      instance
        //      language
        //      dateFormat
        //      _
        //      editMode
        //      states (originally canStates
    }

    /**
     * Be told when `common.states` of an object came in: a binding with `states` showed the plain value until then
     *
     * @param listener gets the ID of the object
     * @returns to call when the listener is not needed anymore
     */
    onCommonStates(listener: CommonStatesListener): () => void {
        this.commonStatesListeners.add(listener);
        return () => this.commonStatesListeners.delete(listener);
    }

    /**
     * `common.states` of an object, if it is known; if not, it is read and the listeners are told when it came in
     *
     * @param id ID of the object
     */
    private getCommonStates(id: string): unknown {
        if (this.commonStates.has(id)) {
            return this.commonStates.get(id);
        }
        // the editor has all objects
        const known = this.vis.objects?.[id];
        if (known) {
            return known.common?.states;
        }
        if (!this.getObject || !id) {
            return undefined;
        }
        this.commonStates.set(id, undefined);
        this.getObject(id).then(
            obj => {
                const states = obj?.common?.states ?? null;
                this.commonStates.set(id, states);
                if (states) {
                    this.commonStatesListeners.forEach(listener => listener(id));
                }
            },
            (e: unknown) => {
                console.warn(`Cannot read the object ${id} for its states: ${e as Error}`);
                this.commonStates.set(id, null);
            },
        );
        return undefined;
    }

    // get value of Obj property PropPath. PropPath is string like "Prop1" or "Prop1.Prop2" ...
    private static getObjPropValue(obj: ioBroker.Object, propPath: string): any {
        if (!obj) {
            return undefined;
        }
        const parts = propPath.split('.');
        let _obj = obj as Record<string, any>;
        for (const part of parts) {
            _obj = _obj[part];
            if (!_obj) {
                return undefined;
            }
        }
        return _obj;
    }

    private getSpecialValues(
        name: string,
        view: string,
        wid: AnyWidgetId,
        widgetData: WidgetData,
    ): string | number | undefined | boolean {
        switch (name) {
            case 'username.val':
                return this.vis.user;
            case 'login.val':
                return this.vis.loginRequired;
            case 'instance.val':
                return this.vis.instance;
            case 'language.val':
                return this.vis.language;
            case 'wid.val':
                return wid;
            case 'wname.val':
                return widgetData?.name || wid;
            case 'view.val':
                return view;
            default:
                return undefined;
        }
    }

    static formatValue(value: number | string, decimals?: number | string, _format?: string): string {
        if (typeof decimals !== 'number') {
            // The caller put the format where the number of places goes. Take it over before `decimals` is
            // set, otherwise the format becomes the 2 that was just written there - which used to make this
            // return "1undefined234,50", because `format[0]` was then read off a number.
            _format = decimals;
            decimals = 2;
        }

        // format = (_format === undefined) ? (this.vis.isFloatComma) ? ".," : ",." : _format;
        // does not work...
        // using default german...
        const format = _format == null ? '.,' : _format;

        if (typeof value !== 'number') {
            value = parseFloat(value);
        }
        return Number.isNaN(value)
            ? ''
            : value
                  .toFixed(decimals || 0)
                  .replace(format[0], format[1])
                  .replace(/\B(?=(\d{3})+(?!\d))/g, format[0]);
    }

    private formatMomentDate(
        dateObj: string | number | Date,
        _format?: string,
        useTodayOrYesterday?: boolean,
        moment?: any,
    ): string {
        useTodayOrYesterday = typeof useTodayOrYesterday !== 'undefined' ? useTodayOrYesterday : false;

        if (!dateObj) {
            return '';
        }
        let momentObject: Moment | undefined;
        const type = typeof dateObj;
        if (type === 'string') {
            momentObject = moment(dateObj);
        } else if (type !== 'object') {
            const j = parseInt(dateObj as string, 10);
            if (j === dateObj) {
                // maybe this is an interval?
                if (j < 946681200) {
                    momentObject = moment(dateObj);
                } else {
                    // if less 2000.01.01 00:00:00
                    momentObject = j < 946681200000 ? moment(j * 1000) : moment(j);
                }
            } else {
                momentObject = moment(dateObj);
            }
        }
        const format = _format || this.vis.dateFormat || 'DD.MM.YYYY';

        let result;

        if (useTodayOrYesterday && momentObject && moment) {
            if (momentObject.isSame(moment(), 'day')) {
                const todayStr = this.vis._('Today');
                result =
                    moment(momentObject).format(
                        format.replace('dddd', todayStr).replace('ddd', todayStr).replace('dd', todayStr),
                    ) || '';
            }
            if (momentObject.isSame(moment().subtract(1, 'day'), 'day')) {
                const yesterdayStr = this.vis._('Yesterday');
                result =
                    moment(momentObject).format(
                        format.replace('dddd', yesterdayStr).replace('ddd', yesterdayStr).replace('dd', yesterdayStr),
                    ) || '';
            }
        } else {
            result = moment(momentObject).format(format) || '';
        }

        return result;
    }

    private static _put(token: string, dateObj: Date, result: string): string {
        let v: string | number = '';

        switch (token) {
            case 'YYYY':
            case 'JJJJ':
            case 'ГГГГ':
            case 'YY':
            case 'JJ':
            case 'ГГ':
                v = dateObj.getFullYear();
                if (token.length === 2) {
                    v %= 100;
                }
                break;
            case 'MM':
            case 'M':
            case 'ММ':
            case 'М':
                v = dateObj.getMonth() + 1;
                if (v < 10 && token.length === 2) {
                    v = `0${v}`;
                }
                break;
            case 'DD':
            case 'TT':
            case 'D':
            case 'T':
            case 'ДД':
            case 'Д':
                v = dateObj.getDate();
                if (v < 10 && token.length === 2) {
                    v = `0${v}`;
                }
                break;
            case 'hh':
            case 'SS':
            case 'h':
            case 'S':
            case 'чч':
            case 'ч':
                v = dateObj.getHours();
                if (v < 10 && token.length === 2) {
                    v = `0${v}`;
                }
                break;
            case 'mm':
            case 'm':
            case 'мм':
            case 'м':
                v = dateObj.getMinutes();
                if (v < 10 && token.length === 2) {
                    v = `0${v}`;
                }
                break;
            case 'ss':
            case 's':
            case 'cc':
            case 'c':
                v = dateObj.getSeconds();
                if (v < 10 && token.length === 2) {
                    v = `0${v}`;
                }
                v = v.toString();
                break;
            case 'sss':
            case 'ссс':
                v = dateObj.getMilliseconds();
                if (v < 10) {
                    v = `00${v}`;
                } else if (v < 100) {
                    v = `0${v}`;
                }
                v = v.toString();
                break;
            default:
                break;
        }

        result += v;
        return result;
    }

    formatDate(dateObj: string | Date | number, isDuration?: boolean | string, _format?: string): string {
        // copied from js-controller/lib/adapter.js
        if ((typeof isDuration === 'string' && isDuration.toLowerCase() === 'duration') || isDuration === true) {
            isDuration = true;
        }
        if (typeof isDuration !== 'boolean') {
            _format = isDuration;
            isDuration = false;
        }

        if (!dateObj) {
            return '';
        }
        // a state may deliver the timestamp as string, and "1710500000000" is no date string
        if (typeof dateObj === 'string' && dateObj.trim() && !isNaN(Number(dateObj))) {
            dateObj = Number(dateObj);
        }
        let realDateObj: Date;
        const type = typeof dateObj;
        if (type === 'string') {
            realDateObj = new Date(dateObj);
        } else if (type !== 'object') {
            const j = dateObj as number;
            // maybe this is an interval
            if (j < 946681200) {
                isDuration = true;
                realDateObj = new Date(j);
            } else {
                // if less 2000.01.01 00:00:00
                realDateObj = j < 946681200000 ? new Date(j * 1000) : new Date(j);
            }
        } else {
            realDateObj = dateObj as Date;
        }
        if (isNaN(realDateObj.getTime())) {
            // show the unparsable value instead of "NaN:NaN:NaN"
            return type === 'string' ? (dateObj as string) : '';
        }
        const format = _format || this.vis.dateFormat || 'DD.MM.YYYY';

        isDuration &&
            realDateObj.setMilliseconds(realDateObj.getMilliseconds() + realDateObj.getTimezoneOffset() * 60 * 1000);

        const validFormatChars = 'YJГMМDTДhSчmмsс';
        let result = '';
        let s = '';

        for (let i = 0; i < format.length; i++) {
            if (validFormatChars.includes(format[i])) {
                // combine format character
                s += format[i];
            } else {
                result = VisFormatUtils._put(s, realDateObj, result);
                s = '';
                result += format[i];
            }
        }

        return VisFormatUtils._put(s, realDateObj, result);
    }

    /**
     * The bindings of a text as they are remembered, without a copy: only for reading. A widget calculates its
     * bindings with every value that changes, and the copy was more expensive than the calculation.
     */
    private getBindings(format: string): VisBinding[] | null {
        if (!format) {
            return null;
        }
        if (this.vis.editMode) {
            return extractBinding(format);
        }

        const cached = this.bindingsCache[format];
        if (cached) {
            return cached;
        }

        const result = extractBinding(format);
        if (result) {
            this.bindingsCache[format] = result;
        }

        return result;
    }

    extractBinding(format: string): VisBinding[] | null {
        const bindings = this.getBindings(format);
        // the caller may change what it gets
        return bindings && deepClone(bindings);
    }

    /**
     * Format given binding
     */
    formatBinding(options: {
        format: string;
        view: string;
        wid: AnyWidgetId;
        widget: Widget;
        widgetData: WidgetData;
        values?: VisRxWidgetStateValues;
        moment: any;
    }): string {
        const { view, wid, widget, widgetData, moment } = options;

        let { format } = options;

        // typed as a plain record, because the IDs are indexed dynamically. VisRxWidgetStateValues has
        // only template literal index signatures and cannot be indexed with an arbitrary string.
        const _values: Record<string, any> = options.values || this.vis.states;

        // the oid of a widget inside a group is written as a group attribute (%attr%) - only widgetData carries
        // the value of that attribute, widget.data still holds the placeholder
        const widgetOid: string = (widgetData?.oid as string) || widget?.data?.oid;

        const oids = this.getBindings(options.format);

        for (const oid of oids || []) {
            let value: any;
            if (oid.visOid) {
                value = this.getSpecialValues(oid.visOid, view, wid, widgetData);
                if (value == null) {
                    value = _values[oid.visOid];
                }
            }

            if (oid.operations) {
                for (const operation of oid.operations) {
                    if (operation.op === 'eval') {
                        let string = ''; // '(function() {';
                        // whether a value of the formula is not there (yet): the values are still being read
                        let valueMissing = false;
                        const evalArgs: VisBindingOperationArgument[] = operation.arg as VisBindingOperationArgument[];
                        for (let a = 0; a < evalArgs.length; a++) {
                            if (!evalArgs[a].name) {
                                continue;
                            }
                            value = this.getSpecialValues(evalArgs[a].visOid, view, wid, widgetData);

                            if (value == null) {
                                value = evalArgs[a].visOid.startsWith('widgetOid.')
                                    ? _values[evalArgs[a].visOid.replace(/^widgetOid\./g, `${widgetOid}.`)]
                                    : _values[evalArgs[a].visOid];
                            }
                            if (value === null) {
                                string += `const ${evalArgs[a].name} = null;`;
                            } else if (value === undefined) {
                                valueMissing = true;
                                string += `const ${evalArgs[a].name} = undefined;`;
                            } else {
                                const type = typeof value;
                                if (type === 'string') {
                                    let parsed: unknown = value;
                                    try {
                                        parsed = JSON.parse(value);
                                    } catch {
                                        // not JSON: the text it is
                                    }
                                    // JSON.stringify writes a literal that JavaScript reads back as it was, whatever
                                    // quotes, backslashes or line breaks it holds (#45). An array or an object is
                                    // passed as such, everything else as a text.
                                    string += `const ${evalArgs[a].name} = ${
                                        typeof parsed === 'object'
                                            ? JSON.stringify(parsed)
                                            : // a number or a boolean of JSON, as a text
                                              JSON.stringify(
                                                  typeof parsed === 'string' ? parsed : JSON.stringify(parsed),
                                              )
                                    };`;
                                } else if (type === 'object') {
                                    string += `const ${evalArgs[a].name} = ${JSON.stringify(value)};`;
                                } else {
                                    // boolean, number, ...
                                    string += `const ${evalArgs[a].name} = ${value.toString()};`;
                                }
                            }
                        }

                        const { formula } = operation;
                        if (formula?.includes('widget.')) {
                            const w = deepClone(widget);
                            w.data = widgetData;
                            string += `const widget = ${JSON.stringify(w)};`;
                        }
                        // vis-1 wrote the quotes of a formula in HTML attributes as \" - in the formula only: in the
                        // values above, \" is a quote inside a text and must stay one
                        string += `return ${formula?.replace(/\\"/g, '"')};`;

                        // string += '}())';
                        try {
                            value = new Function(string)();

                            if (value && typeof value === 'object') {
                                value = JSON.stringify(value);
                            }
                        } catch (e) {
                            // While a value is not there yet, many formulas fail, e.g. `v.toFixed(2)` with v
                            // undefined. That is no error: the binding is calculated again when the value arrives.
                            // Only a debug line tells about it, for a state that does not exist at all.
                            const key = `${valueMissing ? 'missing' : 'error'}\n${oid.token}\n${e as Error}`;
                            if (!this.reportedEvalErrors.has(key)) {
                                this.reportedEvalErrors.add(key);
                                const text = `binding ${shortenForLog(oid.token)}: ${e as Error}. Script: ${shortenForLog(string)}`;
                                if (valueMissing) {
                                    console.debug(`Value missing (not yet received?) in the ${text}`);
                                } else {
                                    console.error(`Error in the ${text}`);
                                }
                            }
                            value = 0;
                        }
                    } else {
                        const operationArg: string | number | undefined | null | string[] = operation.arg as
                            | string
                            | number
                            | undefined
                            | null
                            | string[];

                        switch (operation.op) {
                            case '*':
                                if (operationArg != null) {
                                    value = parseFloat(value) * (operationArg as number);
                                }
                                break;

                            case '/':
                                if (operationArg != null) {
                                    value = parseFloat(value) / (operationArg as number);
                                }
                                break;
                            case '+':
                                if (operationArg != null) {
                                    value = parseFloat(value) + (operationArg as number);
                                }
                                break;
                            case '-':
                                if (operationArg != null) {
                                    value = parseFloat(value) - (operationArg as number);
                                }
                                break;
                            case '%':
                                if (operationArg != null) {
                                    value = parseFloat(value) % (operationArg as number);
                                }
                                break;
                            case 'round':
                                if (operationArg === undefined) {
                                    value = Math.round(parseFloat(value));
                                } else {
                                    value = parseFloat(value).toFixed(operationArg as number);
                                }
                                break;
                            case 'pow':
                                if (operationArg === undefined) {
                                    value = parseFloat(value) * parseFloat(value);
                                } else {
                                    value = parseFloat(value) ** (operationArg as number);
                                }
                                break;
                            case 'sqrt':
                                value = Math.sqrt(parseFloat(value));
                                break;
                            case 'hex':
                                value = Math.round(parseFloat(value)).toString(16);
                                break;
                            case 'hex2':
                                value = Math.round(parseFloat(value)).toString(16);
                                if (value.length < 2) {
                                    value = `0${value}`;
                                }
                                break;
                            case 'HEX':
                                value = Math.round(parseFloat(value)).toString(16).toUpperCase();
                                break;
                            case 'HEX2':
                                value = Math.round(parseFloat(value)).toString(16).toUpperCase();
                                if (value.length < 2) {
                                    value = `0${value}`;
                                }
                                break;
                            case 'value':
                                value = VisFormatUtils.formatValue(value, parseInt(operationArg as string, 10));
                                break;
                            case 'array':
                                value = (operationArg as string[])[getArrayIndex(value)];
                                break;
                            case 'date':
                                value = this.formatDate(value, operationArg as string);
                                break;
                            case 'momentDate':
                                if (operationArg != null && typeof operationArg === 'string') {
                                    const params = operationArg.split(',');

                                    if (params.length === 1) {
                                        value = this.formatMomentDate(value, params[0], false, moment);
                                    } else if (params.length === 2) {
                                        value = this.formatMomentDate(value, params[0], !!params[1], moment);
                                    } else {
                                        value = 'error';
                                    }
                                }
                                break;
                            case 'min':
                                value = parseFloat(value);
                                value = operationArg != null && value < operationArg ? operationArg : value;
                                break;
                            case 'max':
                                value = parseFloat(value);
                                value = operationArg != null && value > operationArg ? operationArg : value;
                                break;
                            case 'random':
                                if (operationArg === undefined) {
                                    value = Math.random();
                                } else {
                                    value = Math.random() * (operationArg as number);
                                }
                                break;
                            case 'floor':
                                value = Math.floor(parseFloat(value));
                                break;
                            case 'ceil':
                                value = Math.ceil(parseFloat(value));
                                break;
                            case 'states': {
                                const text = getCommonStateText(
                                    this.getCommonStates(oid.systemOid),
                                    value,
                                    this.vis.language,
                                );
                                if (text !== undefined) {
                                    value = text;
                                } else if (typeof operationArg === 'string' && this.commonStates.get(oid.systemOid)) {
                                    // the list is there, but the value is not in it
                                    value = operationArg;
                                }
                                break;
                            }
                            case 'json':
                                if (value && typeof value === 'string') {
                                    try {
                                        value = JSON.parse(value);
                                    } catch {
                                        console.warn(`Cannot parse JSON string: ${shortenForLog(value)}`);
                                    }
                                }
                                if (value && typeof value === 'object') {
                                    value = VisFormatUtils.getObjPropValue(value, operationArg as string);
                                }
                                break;
                            default:
                                // unknown condition
                                console.warn(`Unknown operator: ${shortenForLog(format)}`);
                                break;
                        } // switch
                    }
                }
            } // if for
            format = format.replace(oid.token, value);
        } // for

        format = format.replace(/{{/g, '{').replace(/}}/g, '}');

        return format;
    }
}

export default VisFormatUtils;
