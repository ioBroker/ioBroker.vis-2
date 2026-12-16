import React from 'react';

import { PowerSettingsNewOutlined as SwitchIcon } from '@mui/icons-material';

import { Types } from '../Base/deviceTypes';

import { defineDeviceWidget, type StandardRxData } from '../Base/defineDeviceWidget';
import SlideToggle from '../Base/controls/SlideToggle';
import { withAlpha } from '../Base/controls/colorUtils';

interface SwitchRxData extends StandardRxData {
    /** What the device reports, if that is not the state it is switched by */
    oid2?: string;
    /** The value that counts as on; without it anything truthy does */
    onValue?: string;
    readOnly?: boolean | 'true';
}

/** `true`, `1`, `on` - a state that says the device is running */
function isOn(value: unknown, onValue?: string): boolean {
    if (onValue !== undefined && onValue !== '') {
        return value?.toString() === onValue;
    }
    if (typeof value === 'string') {
        return value !== '' && value !== '0' && value.toLowerCase() !== 'false' && value.toLowerCase() !== 'off';
    }
    return !!value;
}

/**
 * The switch: a socket, a lamp, a pump - anything that is on or off.
 *
 * It is also where a kind of device none of the others knows ends up, as long as its state is a boolean. Blue
 * is what a switch that is on looks like: green used to be, but green said "all is well" on half the cards of a
 * page, and a socket that is on is not good news, it is simply on.
 *
 * A card that was made higher than a switch needs - beside a window, say - shows the icon large in the free
 * room between the name and the value instead of leaving a hole there. On a card of normal height that room is
 * not there and the large icon is not drawn; which of the two is decided by the room itself
 * (`.vis-switch-figure` in `vis.css`), so nobody has to set it.
 */
const switchDevice = defineDeviceWidget<SwitchRxData>({
    name: 'Switch',
    label: 'widget_switch',
    prev:
        '<svg viewBox="0 0 32 32" width="28" height="28" fill="none">' +
        '<rect x="2" y="9" width="28" height="14" rx="7" fill="currentColor" opacity="0.3"/>' +
        '<circle cx="23" cy="16" r="6" fill="currentColor"/></svg>',
    help: 'help_switch',
    picture: {
        glyph:
            '<path d="M12 4v8" stroke-width="2" stroke-linecap="round"/>' +
            '<path d="M6.3 6.3a8 8 0 1 0 11.4 0" stroke-width="2" stroke-linecap="round"/>',
        toggle: true,
    },
    deviceTypes: [Types.socket, Types.light, Types.fan, Types.pump, Types.airPurifier, Types.unknown],
    // a pump says `POWER`, a fan and a purifier `SPEED`, and the catch-all `STATE`
    wizard: { states: { oid: ['SET', 'POWER', 'SPEED', 'STATE', 'ACTUAL'] } },
    fields: [
        { name: 'oid', type: 'id', label: 'oid' },
        { name: 'oid2', type: 'id', label: 'oid_actual' },
        { name: 'onValue', label: 'on_value' },
        { name: 'readOnly', type: 'checkbox', label: 'read_only' },
    ],
    tile: { columns: 6, rows: 2, minColumns: 3 },
    markerShape: 'icon',
    // a socket, a pump or a gate on a switch is worth a question before it happens
    confirmable: true,
    render: context => {
        const { data, values, t, accents } = context;
        const reported = data.oid2 ? context.valueOf('oid2') : values[`${data.oid}.val`];
        const known = reported !== undefined && reported !== null;
        const on = isOn(reported, data.onValue);
        const readOnly = data.readOnly === true || data.readOnly === 'true';
        const accent = known && on ? accents.blue : accents.off;
        const icon = <SwitchIcon style={{ width: '100%', height: '100%' }} />;

        const toggle = (): void => {
            if (!readOnly && data.oid) {
                // through `act`, so the widget can ask first where it was told to
                context.act(on ? 'off' : 'on', () => context.setValue(data.oid, !on));
            }
        };

        return {
            accent,
            active: known && on,
            icon,
            /*
             * Only under a name: a card without one moves its value and switch up into the header's place, so a
             * tile one row high still shows icon, value and switch, and a body would hold that row down.
             */
            body:
                context.layout === 'default' && data.widgetTitle && (!data.header || data.header === 'full') ? (
                    <div className="vis-switch-figure">
                        <div
                            className="vis-switch-figure-plate"
                            style={{ color: accent, background: withAlpha(accent, known && on ? 0.18 : 0.1) }}
                        >
                            <div className="vis-switch-figure-icon">{icon}</div>
                        </div>
                    </div>
                ) : undefined,
            value: known ? t(on ? 'on' : 'off') : '--',
            valueColor: accent,
            stateText: known ? t(on ? 'on' : 'off') : '--',
            control: readOnly ? null : (
                <SlideToggle
                    on={on}
                    disabled={!known}
                    color={accents.blue}
                    offColor={context.theme.palette.divider}
                    onChange={toggle}
                />
            ),
            onClick: readOnly ? undefined : toggle,
        };
    },
});

export default switchDevice;
