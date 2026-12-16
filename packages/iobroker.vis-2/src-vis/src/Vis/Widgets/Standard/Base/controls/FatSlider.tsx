import React from 'react';

import { Slider } from '@mui/material';

export interface FatSliderProps {
    value: number;
    min: number;
    max: number;
    step?: number;
    disabled?: boolean;
    /** The colour of the part that is filled and of the knob */
    color: string;
    /**
     * A thinner rail and a smaller knob, for a slider that is one row among others.
     *
     * The full size is made for a card that is about this one value, where the slider is the thing one
     * reaches for. In a list it is one of six rows, and a rail as thick as the words beside it are tall reads
     * as a bar chart rather than as a control.
     */
    slim?: boolean;
    /** It stands upright and takes the height of what is around it, rather than lying across the width */
    vertical?: boolean;
    /**
     * The colours of a scale, from the minimum to the maximum.
     *
     * With them the whole rail shows what the values mean, so there is no filled part, and the knob is white:
     * in the colour of the device it would disappear on the part of the scale that has the same colour.
     */
    scale?: string[];
    /** Called while the knob is dragged, so the widget can follow along */
    onChange?: (value: number) => void;
    /** Called once, when the knob is let go */
    onChangeCommitted: (value: number) => void;
}

/**
 * The slider of these widget sets: a rail you can hit and a knob you can grab.
 *
 * MUI's small slider is four pixels of rail and a twelve pixel knob - fine beside a menu, too little on a wall
 * tablet, where the thing is operated with a thumb. This one is a six pixel rail with an eighteen pixel knob -
 * the knob is what the thumb looks for, the rail only has to be seen - and the filled part carries the colour of
 * the device, so the slider says the same thing as the rest of the card. The knob is white on every slider, as
 * on the toggle beside it.
 *
 * @param props - where it stands, what it may be, and what to do when it is moved
 */
export default function FatSlider(props: FatSliderProps): React.JSX.Element {
    const rail = props.slim ? 4 : 6;
    const thumb = props.slim ? 14 : 18;
    const halo = Math.round(thumb * 0.65);

    return (
        <Slider
            orientation={props.vertical ? 'vertical' : 'horizontal'}
            value={props.value}
            min={props.min}
            max={props.max}
            step={props.step}
            disabled={props.disabled}
            track={props.scale ? false : 'normal'}
            onChange={(_e, value) => props.onChange?.(value)}
            onChangeCommitted={(_e, value) => props.onChangeCommitted(value)}
            sx={{
                ...(props.vertical
                    ? {
                          width: rail,
                          // the knob reaches half its size past either end of the rail, and has to stay in the box
                          height: `calc(100% - ${thumb}px)`,
                          margin: `${thumb / 2}px 0`,
                          padding: `0 ${halo}px`,
                          '& .MuiSlider-rail, & .MuiSlider-track': { width: rail },
                      }
                    : {
                          width: '100%',
                          height: rail,
                          padding: `${halo}px 0`,
                          '& .MuiSlider-rail, & .MuiSlider-track': { height: rail },
                      }),
                color: props.color,
                transition: 'color 0.3s',
                '& .MuiSlider-rail': {
                    borderRadius: rail / 2,
                    ...(props.scale
                        ? {
                              opacity: 1,
                              // the minimum of an upright slider is at the bottom
                              background: `linear-gradient(to ${props.vertical ? 'top' : 'right'}, ${props.scale.join(', ')})`,
                          }
                        : { opacity: 0.35, backgroundColor: 'text.disabled' }),
                },
                '& .MuiSlider-track': {
                    border: 'none',
                    borderRadius: rail / 2,
                },
                '& .MuiSlider-thumb': {
                    width: thumb,
                    height: thumb,
                    backgroundColor: '#fff',
                    boxShadow: '0 1px 4px rgba(0, 0, 0, 0.4)',
                    '&::before': { boxShadow: 'none' },
                    // the halo of MUI sits under the finger on a touch screen and hides the knob
                    '&:hover, &.Mui-focusVisible': { boxShadow: '0 0 0 8px rgba(0, 0, 0, 0.08)' },
                    '&.Mui-active': { boxShadow: '0 0 0 12px rgba(0, 0, 0, 0.12)' },
                },
            }}
        />
    );
}
