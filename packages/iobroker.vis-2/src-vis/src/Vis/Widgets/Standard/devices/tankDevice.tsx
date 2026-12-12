import React from 'react';

import { Opacity as TankIcon } from '@mui/icons-material';

import { Types } from '../Base/deviceTypes';

import TankGauge from '../Base/controls/TankGauge';
import { asNumber } from '../Base/controls/stateValue';
import { defineDeviceWidget, type StandardRxData } from '../Base/defineDeviceWidget';
import { limitsOf, toPercent } from '../Base/limits';

import { isTankWarning } from './tankWarning';

interface TankRxData extends StandardRxData {
    unit?: string;
    min?: number | string;
    max?: number | string;
    /** Places after the point */
    digits?: number | string;
    /** At or below this the tank is drawn as a warning */
    low?: number | string;
    /** At or above this the tank is drawn as a warning: a septic tank must not run over (#764) */
    high?: number | string;
    /** Where the number stands: `right`, `top`, `bottom`, `inside` or `none` */
    valuePosition?: 'right' | 'top' | 'bottom' | 'inside' | 'none';
}

/**
 * The fill level: a cistern, an oil tank, a pellet store, a battery.
 *
 * It is a number between two ends like any other, but nobody reads it as a number - it is read as a height,
 * the way one looks at a tank. The scale beside the bar is what makes that reading exact, and `low` is what
 * turns it into a warning before the tank is empty rather than after - or `high` before it runs over, for a
 * septic tank or a waste water tank.
 *
 * What the ends are comes from the object where it says so; `min` and `max` are there to overrule it.
 */
const tankDevice = defineDeviceWidget<TankRxData>({
    name: 'Tank',
    label: 'widget_tank',
    help: 'help_tank',
    picture: {
        glyph:
            '<path d="M12 3.5s6 6.5 6 10.5a6 6 0 0 1-12 0c0-4 6-10.5 6-10.5z" stroke-width="2" ' +
            'stroke-linejoin="round"/>',
        value: '72 %',
        tank: true,
        markerFill: { share: 72, wave: true },
    },
    prev:
        '<svg viewBox="0 0 32 32" width="28" height="28" fill="none">' +
        '<rect x="11" y="4" width="10" height="24" rx="5" stroke="currentColor" stroke-width="2"/>' +
        '<path d="M12 17h8v6a4 4 0 0 1-8 0z" fill="currentColor"/></svg>',
    deviceTypes: [Types.fillLevel],
    wizard: { states: { oid: 'ACTUAL' } },
    fields: [
        { name: 'oid', type: 'id', label: 'oid' },
        { name: 'unit', label: 'unit' },
        { name: 'min', type: 'number', label: 'tank_empty' },
        { name: 'max', type: 'number', label: 'tank_full' },
        { name: 'low', type: 'number', label: 'tank_low', tooltip: 'tank_low_tooltip' },
        { name: 'high', type: 'number', label: 'tank_high', tooltip: 'tank_high_tooltip' },
        { name: 'digits', type: 'number', label: 'digits', min: 0, max: 3 },
        {
            name: 'valuePosition',
            type: 'select',
            label: 'tank_value_position',
            default: 'right',
            tooltip: 'tank_value_position_tooltip',
            options: [
                { value: 'right', label: 'tank_value_right' },
                { value: 'top', label: 'tank_value_top' },
                { value: 'bottom', label: 'tank_value_bottom' },
                { value: 'inside', label: 'tank_value_inside' },
                { value: 'none', label: 'tank_value_none' },
            ],
        },
    ],
    tile: { columns: 4, rows: 4, minColumns: 2, minRows: 3 },
    markerShape: 'value',
    render: context => {
        const { data, accents, theme } = context;
        const limits = limitsOf(context, 'oid');
        const value = asNumber(context.valueOf('oid'));
        const known = value !== null;
        const unit = data.unit || context.commonOf('oid')?.unit || '';
        const digits = asNumber(data.digits);

        const warning = isTankWarning(value, asNumber(data.low), asNumber(data.high));
        const accent = !known ? accents.off : warning ? accents.red : accents.blue;

        const percent = known ? Math.round(toPercent(value, limits)) : null;
        const written = known ? value.toFixed(digits ?? (limits.max - limits.min > 20 ? 0 : 1)) : '--';
        const shown = context.isFloatComma ? written.replace('.', ',') : written;

        return {
            accent,
            // a tank that is running out or over is worth a card in its colour; an ordinary one is not
            active: warning,
            icon: <TankIcon style={{ width: '100%', height: '100%' }} />,
            // the gauge writes the number itself; the other two layouts have no room for it
            body:
                context.layout === 'default' ? (
                    <TankGauge
                        value={value}
                        min={limits.min}
                        max={limits.max}
                        unit={unit}
                        digits={digits ?? undefined}
                        accent={accent}
                        track={theme.palette.divider}
                        ink={context.css.text.color ?? theme.palette.text.primary}
                        quiet={context.css.text.color ?? theme.palette.text.secondary}
                        textStyle={context.css.text}
                        isFloatComma={context.isFloatComma}
                        valuePosition={data.valuePosition}
                    />
                ) : null,
            value: context.layout === 'default' ? undefined : `${shown}${unit ? ` ${unit}` : ''}`,
            valueColor: accent,
            stateText: `${shown}${unit ? ` ${unit}` : ''}`,
            // a marker has no room for a scale, so it shows how full the tank is in percent - and stands
            // that full itself, because that is how a tank is read
            marker: { text: percent === null ? '--' : `${percent}`, unit: '%' },
            // a tank holds a liquid, and a liquid has a surface
            fill: percent === null ? undefined : { share: percent, wave: true },
            chart: { attrs: ['oid'] },
        };
    },
});

export default tankDevice;
