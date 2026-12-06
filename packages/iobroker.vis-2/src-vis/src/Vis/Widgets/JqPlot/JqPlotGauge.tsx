/**
 *  ioBroker.vis-2
 *  https://github.com/ioBroker/ioBroker.vis-2
 *
 *  Copyright (c) 2026 Denis Haev https://github.com/GermanBluefox,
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

import type { RxRenderWidgetProps, RxWidgetInfo } from '@iobroker/types-vis-2';
import VisRxWidget from '../../visRxWidget';
import { type MeterGaugeData, num } from './meterGauge';
import { MeterGaugeBody } from './MeterGaugeDrawing';

/**
 * `jqplot - MeterGauge`: a state as a needle on a half-round scale.
 *
 * Replaces the can.js template `tplJqplotGauge`, which drew on a canvas through the jQuery plugin jqPlot. The
 * drawing is SVG here, but it is laid out as the `MeterGaugeRenderer` did it (`meterGauge.ts`): in px of the real
 * size of the widget, with the title as HTML above the gauge. Radii a project holds keep the size they had, and
 * everything the template offered is still a setting and keeps its name.
 */
class JqPlotGauge extends VisRxWidget<MeterGaugeData> {
    static getWidgetInfo(): RxWidgetInfo {
        return {
            id: 'tplJqplotGauge',
            // it is one single widget - a set of its own for it only made the palette longer
            visSet: 'basic',
            visName: 'MeterGauge',
            visPrev: 'widgets/jqplot/img/Prev_MeterGauge.svg',
            visAttrs: [
                {
                    name: 'common',
                    fields: [
                        { name: 'oid', type: 'id' },
                        { name: 'title', type: 'text' },
                        { name: 'min', type: 'number' },
                        { name: 'max', type: 'number' },
                        { name: 'label', type: 'text' },
                        { name: 'background', type: 'color' },
                        { name: 'padding', type: 'slider', min: 0, max: 50, step: 1 },
                    ],
                },
                {
                    name: 'ticks',
                    fields: [
                        { name: 'ticks', type: 'text', tooltip: 'ticks_tooltip' },
                        { name: 'showTickLabels', type: 'checkbox', default: true },
                        { name: 'tickPadding', type: 'slider', min: 0, max: 50, step: 1 },
                        // read by the can.js widget although its attribute list never offered it
                        { name: 'tickColor', type: 'color' },
                    ],
                },
                {
                    name: 'intervals',
                    fields: [
                        { name: 'intervals', type: 'text', tooltip: 'intervals_tooltip' },
                        { name: 'intervalColors', type: 'text', tooltip: 'intervalColors_tooltip' },
                        { name: 'intervalInnerRadius', type: 'slider', min: 0, max: 550, step: 1 },
                        { name: 'intervalOuterRadius', type: 'slider', min: 0, max: 550, step: 1 },
                    ],
                },
                {
                    name: 'shadow',
                    fields: [
                        { name: 'shadowOffset', type: 'slider', min: 0, max: 50, step: 1 },
                        { name: 'shadowAlpha', type: 'slider', min: 0, max: 1, step: 0.05 },
                        { name: 'shadowDepth', type: 'slider', min: 0, max: 50, step: 1 },
                    ],
                },
                {
                    name: 'ring',
                    fields: [
                        { name: 'ringColor', type: 'color' },
                        { name: 'ringWidth', type: 'slider', min: 0, max: 150, step: 1 },
                    ],
                },
                {
                    name: 'needle',
                    fields: [
                        { name: 'needleThickness', type: 'slider', min: 0, max: 50, step: 1 },
                        { name: 'needlePad', type: 'slider', min: 0, max: 150, step: 1 },
                        { name: 'hubRadius', type: 'slider', min: 0, max: 150, step: 1 },
                    ],
                },
            ],
            visWidgetLabel: 'jqplot_meter_gauge', // Label of widget
            visHelp: 'help_jqplot_meter_gauge', // Description in the palette
            visDefaultStyle: {
                width: 230,
                height: 140,
            },
        } as const;
    }

    // eslint-disable-next-line class-methods-use-this
    getWidgetInfo(): RxWidgetInfo {
        return JqPlotGauge.getWidgetInfo();
    }

    renderWidgetBody(props: RxRenderWidgetProps): React.JSX.Element {
        super.renderWidgetBody(props);

        // set default width and height
        props.style.width ??= 460;
        props.style.height ??= 280;

        const data = this.state.rxData;
        const value = num(this.state.values[`${data.oid}.val`] as number, num(data.min, 0));

        return (
            <div
                className="vis-widget-body"
                style={{ width: '100%', height: '100%' }}
            >
                <MeterGaugeBody
                    data={data}
                    value={value}
                    titleColor={this.state.rxStyle?.color}
                    fontFamily={this.state.rxStyle?.['font-family'] as string | undefined}
                />
            </div>
        );
    }
}

export default JqPlotGauge;
