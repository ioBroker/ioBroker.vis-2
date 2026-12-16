import React from 'react';

import { KeyboardArrowUp, KeyboardArrowDown, StopOutlined } from '@mui/icons-material';

import type { VisTheme } from '@iobroker/types-vis-2';

import { withAlpha } from './colorUtils';

export interface BlindButtonsProps {
    theme: VisTheme;
    disabled?: boolean;
    onUp: () => void;
    onStop?: () => void;
    onDown: () => void;
    /** The buttons stand side by side over the whole width instead of in a column */
    row?: boolean;
}

/** One of the three buttons of a blind */
export interface BlindButtonProps {
    theme: VisTheme;
    kind: 'up' | 'stop' | 'down';
    onClick: () => void;
    disabled?: boolean;
    /** The button takes what room the row leaves it, instead of being square */
    grow?: boolean;
}

const LOOK = {
    up: { title: '▲', Icon: KeyboardArrowUp },
    stop: { title: '■', Icon: StopOutlined },
    down: { title: '▼', Icon: KeyboardArrowDown },
};

/**
 * One button of a blind: filled with a faint tint of the text rather than outlined, as the mode buttons are,
 * so that every button of these sets has the same face.
 *
 * @param props - what it does, and in which theme to draw it
 */
export function BlindButton(props: BlindButtonProps): React.JSX.Element {
    const { theme } = props;
    const { title, Icon } = LOOK[props.kind];

    return (
        <button
            type="button"
            title={title}
            disabled={props.disabled}
            onClick={e => {
                e.stopPropagation();
                props.onClick();
            }}
            style={{
                width: props.grow ? undefined : 30,
                flex: props.grow ? 1 : undefined,
                flexShrink: 0,
                minWidth: 0,
                height: 30,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: 0,
                borderRadius: 9,
                border: 'none',
                background: withAlpha(theme.palette.text.primary, 0.07),
                color: theme.palette.text.secondary,
                cursor: props.disabled ? 'default' : 'pointer',
                opacity: props.disabled ? 0.5 : 1,
                // the house interaction of these sets: no colour shift, the button gives way under the finger
                transition: 'opacity 0.15s, transform 0.1s',
            }}
            onPointerDown={e => {
                e.stopPropagation();
                e.currentTarget.style.transform = 'scale(0.94)';
            }}
            onPointerUp={e => (e.currentTarget.style.transform = '')}
            onPointerLeave={e => (e.currentTarget.style.transform = '')}
        >
            <Icon fontSize="small" />
        </button>
    );
}

/**
 * Up, stop and down, stacked beside the window of a blind.
 *
 * Three square buttons in a column, as `ioBroker.aura` has them: the window is pulled for a position, these are
 * for the two ends, which is what a blind is asked for most of the time. Stop is left out when the device has no
 * state for it, and the column then holds two buttons.
 *
 * @param props - what to do, and in which theme to draw it
 */
export default function BlindButtons(props: BlindButtonsProps): React.JSX.Element {
    return (
        <div
            style={
                props.row
                    ? { display: 'flex', gap: 6, width: '100%' }
                    : { display: 'flex', flexDirection: 'column', gap: 6, height: '100%' }
            }
        >
            <BlindButton
                theme={props.theme}
                kind="up"
                grow={props.row}
                disabled={props.disabled}
                onClick={props.onUp}
            />
            {props.onStop ? (
                <BlindButton
                    theme={props.theme}
                    kind="stop"
                    grow={props.row}
                    disabled={props.disabled}
                    onClick={props.onStop}
                />
            ) : null}
            <BlindButton
                theme={props.theme}
                kind="down"
                grow={props.row}
                disabled={props.disabled}
                onClick={props.onDown}
            />
        </div>
    );
}
