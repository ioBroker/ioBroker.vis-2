import React from 'react';

import type { VisTheme } from '@iobroker/types-vis-2';

import { withAlpha } from './colorUtils';

/** One of the things a device can be set to */
export interface Mode {
    /** What is written into the state */
    value: string | number | boolean;
    /** What it is called */
    label: string;
    /** The symbol of this mode, where one is known */
    icon?: React.ReactNode;
    /**
     * What it is called where the button is narrow: `22°` for `22°C`.
     *
     * Modes that all have one stand in a single row however narrow the card is, and say the shorter word
     * once the long one no longer fits - see `.vis-mode-short` in `vis.css`.
     */
    short?: string;
}

export interface ModeButtonsProps {
    modes: Mode[];
    /** Which one the device is in */
    current: string | number | boolean | undefined;
    /** The colour of the one it is in */
    accent: string;
    theme: VisTheme;
    onChange: (value: string | number | boolean) => void;
    disabled?: boolean;
}

/**
 * The modes of a device as a row of buttons: heating, cooling, off, whatever the object offers.
 *
 * What the modes are is not this component's business and not the widget's either - it is the object's, in
 * `common.states`. A thermostat that knows four of them gets four buttons, one that knows two gets two, and
 * neither the widget nor the user has to keep a list of what some manufacturer calls its comfort programme.
 *
 * @param props - the modes, which one is on, and where a press goes
 */
export default function ModeButtons(props: ModeButtonsProps): React.JSX.Element | null {
    if (!props.modes.length) {
        return null;
    }

    /*
     * As many buttons in a row as there is room for, and the rest in the next row.
     *
     * In one row that has to hold them all, four temperatures on a card half a phone wide were four buttons
     * of thirty pixels saying `1…` and `2…`. A button that cannot say what it does is not one, so below about
     * fifty pixels a button goes to the next row instead of getting narrower.
     *
     * Numbers are the exception: four temperatures broke into three and a lonely fourth on a narrow card. A
     * number says what it does in two digits, so modes that have a short word stay in one row and drop the
     * unit when the row gets narrow - `18°` instead of `18°C`, decided by the width of the row itself.
     */
    const oneRow = props.modes.length <= 6 && props.modes.every(mode => mode.short);

    return (
        <div
            className={oneRow ? 'vis-mode-buttons vis-mode-buttons-row' : 'vis-mode-buttons'}
            data-count={oneRow ? props.modes.length : undefined}
            style={{
                display: 'grid',
                gridTemplateColumns: oneRow
                    ? `repeat(${props.modes.length}, minmax(0, 1fr))`
                    : 'repeat(auto-fit, minmax(52px, 1fr))',
                gap: 6,
                width: '100%',
            }}
        >
            {props.modes.map(mode => {
                const on = `${mode.value}` === `${props.current}`;
                return (
                    <button
                        key={`${mode.value}`}
                        type="button"
                        disabled={props.disabled}
                        onClick={() => props.onChange(mode.value)}
                        style={{
                            flex: 1,
                            minWidth: 0,
                            display: 'flex',
                            flexDirection: 'column',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: 2,
                            minHeight: 32,
                            padding: '6px 4px',
                            // as round as the plate under the icon of the card, which is a third of its size
                            borderRadius: 10,
                            cursor: props.disabled ? undefined : 'pointer',
                            // filled rather than outlined: a row of chips, the chosen one in the colour of the state
                            border: 'none',
                            background: on
                                ? withAlpha(props.accent, 0.16)
                                : withAlpha(props.theme.palette.text.primary, 0.06),
                            transition: 'background 0.2s, border-color 0.2s, color 0.2s',
                            color: on ? props.accent : props.theme.palette.text.secondary,
                            font: 'inherit',
                            fontSize: 13,
                            fontWeight: 500,
                            lineHeight: 1.2,
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                        }}
                    >
                        {mode.icon ? <span style={{ display: 'flex', width: 16, height: 16 }}>{mode.icon}</span> : null}
                        <span
                            style={{
                                maxWidth: '100%',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                            }}
                        >
                            {mode.short ? (
                                <>
                                    <span className="vis-mode-long">{mode.label}</span>
                                    <span className="vis-mode-short">{mode.short}</span>
                                </>
                            ) : (
                                mode.label
                            )}
                        </span>
                    </button>
                );
            })}
        </div>
    );
}
