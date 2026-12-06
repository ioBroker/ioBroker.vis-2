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

import React, { useEffect, useRef, useState } from 'react';

import {
    angleOf,
    closedArc,
    DEFAULT_BACKGROUND,
    DEFAULT_RING_COLOR,
    DEFAULT_TEXT_COLOR,
    DEFAULT_TITLE_COLOR,
    FONT_FAMILY,
    GRID_PADDING,
    INTERVAL_COLORS,
    type MeterGaugeData,
    meterGaugeLayout,
    needleAngle,
    num,
    numberList,
    polar,
    ringSegment,
    ticksOf,
} from './meterGauge';

interface MeterGaugeDrawingProps {
    /** size of the plot area in px */
    width: number;
    height: number;
    data: Partial<MeterGaugeData>;
    value: number;
}

/**
 * The gauge in a plot area of a known size: the SVG, and above it the numbers of the ticks and the label as HTML,
 * as jqPlot put them next to its canvas.
 */
export function MeterGaugeDrawing(props: MeterGaugeDrawingProps): React.JSX.Element | null {
    const { data } = props;
    const layout = meterGaugeLayout(props.width, props.height, data);
    if (!layout) {
        return null;
    }
    const { cx, cy } = layout;
    const min = num(data.min, 0);
    const max = num(data.max, 100);

    const ringColor = data.ringColor || DEFAULT_RING_COLOR;
    // the renderer drew the ticks in the colour of the ring; `tickColor` is a setting of the React widget
    const tickColor = data.tickColor || ringColor;
    const textColor = data.tickColor || DEFAULT_TEXT_COLOR;
    const showTickLabels = data.showTickLabels !== false && data.showTickLabels !== 'false';

    const { ticks, minor } = ticksOf(data, min, max);
    const intervals = numberList(data.intervals);
    const intervalColors = data.intervalColors ? String(data.intervalColors).split(';') : [];

    // the face and the ring are an arc a little longer than a half circle, closed by a line below the middle
    const reach = Math.atan(layout.innerPad / layout.radius);
    const face = closedArc(cx, cy, layout.radius, Math.PI - reach, 2 * Math.PI + reach);
    const hubReach = Math.atan((layout.innerPad / layout.hubRadius) * 2);
    const hub = closedArc(cx, cy, layout.hubRadius, Math.PI - hubReach, 2 * Math.PI + hubReach);

    // the shadow: the ring and the hub drawn again and again, each time a bit further to the bottom right
    const shadowStep = layout.shadowOffset * Math.SQRT1_2;
    const shadowColor = `rgba(0,0,0,${layout.shadowAlpha})`;
    const shadows: React.JSX.Element[] = [];
    if (layout.shadowAlpha > 0) {
        for (let i = 1; i <= layout.shadowDepth; i++) {
            shadows.push(
                <path
                    key={`r${i}`}
                    d={face}
                    transform={`translate(${shadowStep * i} ${shadowStep * i})`}
                    fill="none"
                    stroke={shadowColor}
                    strokeWidth={layout.ringWidth}
                    strokeLinejoin="round"
                />,
            );
        }
        for (let i = 1; i <= Math.floor((layout.shadowDepth + 1) / 2); i++) {
            shadows.push(
                <path
                    key={`h${i}`}
                    d={hub}
                    transform={`translate(${shadowStep * i} ${shadowStep * i})`}
                    fill={shadowColor}
                />,
            );
        }
    }

    // the ticks: long ones with a number, and short ones between them
    const tickLines: React.JSX.Element[] = [];
    const tickLine = (key: string, value: number, length: number, strokeWidth: number): void => {
        const angle = angleOf(value, min, max);
        const outer = polar(cx, cy, layout.tickOuterRadius, angle);
        const inner = polar(cx, cy, layout.tickOuterRadius - length, angle);
        tickLines.push(
            <line
                key={key}
                x1={outer.x}
                y1={outer.y}
                x2={inner.x}
                y2={inner.y}
                stroke={tickColor}
                strokeWidth={strokeWidth}
                strokeLinecap="round"
            />,
        );
    };
    ticks.forEach((tick, index) => {
        tickLine(`t${index}`, tick, layout.tickLength, 1.5 + layout.diameter / 360);
        if (index < ticks.length - 1) {
            for (let k = 1; k <= minor; k++) {
                const value = tick + ((ticks[index + 1] - tick) * k) / (minor + 1);
                tickLine(`m${index}-${k}`, value, layout.tickLength / 2, 1 + layout.diameter / 440);
            }
        }
    });

    // the coloured bands: every interval reaches from the one before it to its own bound
    const bands = intervals.map((bound, index) => {
        const from = angleOf(index === 0 ? min : intervals[index - 1], min, max);
        const to = angleOf(bound, min, max);
        if (to <= from) {
            return null;
        }
        return (
            <path
                key={index}
                d={ringSegment(cx, cy, layout.intervalInnerRadius, layout.intervalOuterRadius, from, to)}
                fill={intervalColors[index]?.trim() || INTERVAL_COLORS[index % INTERVAL_COLORS.length]}
            />
        );
    });

    // the needle gets thinner towards its tip: ten pieces, each a little narrower than the one before
    const angle = needleAngle(props.value, min, max);
    const tipThickness = layout.needleThickness * 0.4;
    const needle: React.JSX.Element[] = [];
    for (let k = 0; k < 10; k++) {
        const from = polar(cx, cy, (layout.needleLength / 10) * k, angle);
        const to = polar(cx, cy, (layout.needleLength / 10) * (k + 1), angle);
        needle.push(
            <line
                key={k}
                x1={from.x}
                y1={from.y}
                x2={to.x}
                y2={to.y}
                stroke={ringColor}
                strokeWidth={layout.needleThickness - (k * (layout.needleThickness - tipThickness)) / 10}
                strokeLinecap="round"
            />,
        );
    }

    // a number sits inside its tick: left of it on the right side, right of it on the left side, below it on top
    const tickLabels = showTickLabels
        ? ticks.map((tick, index) => {
              const tickAngle = angleOf(tick, min, max);
              const end = polar(cx, cy, layout.tickOuterRadius - layout.tickLength, tickAngle);
              const across = (tickAngle - Math.PI) / Math.PI;
              const up = Math.sqrt(Math.abs(Math.sin(tickAngle)));
              return (
                  <div
                      key={index}
                      style={{
                          position: 'absolute',
                          left: end.x - layout.tickLabelPad * Math.cos(tickAngle),
                          top: end.y + (layout.tickLabelPad / 3) * up,
                          transform: `translate(${-across * 100}%, ${(up - 1) * 50}%)`,
                          fontSize: '0.75em',
                          color: textColor,
                          whiteSpace: 'nowrap',
                      }}
                  >
                      {tick}
                  </div>
              );
          })
        : null;

    return (
        <>
            <svg
                width={props.width}
                height={props.height}
                style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible' }}
            >
                <path
                    d={face}
                    fill={data.background || DEFAULT_BACKGROUND}
                />
                {shadows}
                <path
                    d={face}
                    fill="none"
                    stroke={ringColor}
                    strokeWidth={layout.ringWidth}
                    strokeLinejoin="round"
                />
                <path
                    d={hub}
                    fill={ringColor}
                />
                {tickLines}
                {bands}
                {needle}
            </svg>
            {tickLabels}
            {data.label ? (
                <div
                    style={{
                        position: 'absolute',
                        left: cx,
                        top:
                            0.5 * (cy - layout.hubRadius) +
                            0.5 * (cy - layout.tickOuterRadius + layout.tickLength + layout.tickLabelPad),
                        transform: 'translate(-50%, -50%)',
                        color: textColor,
                        whiteSpace: 'nowrap',
                    }}
                    // jqPlot wrote the label as HTML
                    dangerouslySetInnerHTML={{ __html: String(data.label) }}
                />
            ) : null}
        </>
    );
}

interface MeterGaugeBodyProps {
    data: Partial<MeterGaugeData>;
    value: number;
    /** the text colour of the widget, if it has one: the title takes it */
    titleColor?: string;
    /** the font of the widget, if it has one */
    fontFamily?: string;
}

/**
 * The whole widget: the title on top, the gauge in the space below it. That space is measured, so the gauge is drawn
 * in px of the real size, like the canvas of jqPlot was.
 */
export function MeterGaugeBody(props: MeterGaugeBodyProps): React.JSX.Element {
    const plotRef = useRef<HTMLDivElement>(null);
    const [area, setArea] = useState<{ width: number; height: number }>({ width: 0, height: 0 });

    useEffect(() => {
        const element = plotRef.current;
        if (!element) {
            return undefined;
        }
        const measure = (): void => {
            const width = element.clientWidth;
            const height = element.clientHeight;
            setArea(old => (old.width === width && old.height === height ? old : { width, height }));
        };
        measure();
        if (typeof ResizeObserver === 'undefined') {
            window.addEventListener('resize', measure);
            return () => window.removeEventListener('resize', measure);
        }
        const observer = new ResizeObserver(measure);
        observer.observe(element);
        return () => observer.disconnect();
    }, []);

    const title = props.data.title ? String(props.data.title) : '';

    return (
        <div
            style={{
                width: '100%',
                height: '100%',
                display: 'flex',
                flexDirection: 'column',
                fontFamily: props.fontFamily || FONT_FAMILY,
            }}
        >
            {title ? (
                <div
                    style={{
                        flex: '0 0 auto',
                        textAlign: 'center',
                        fontSize: '1.2em',
                        paddingBottom: '0.5em',
                        color: props.titleColor || DEFAULT_TITLE_COLOR,
                    }}
                    // jqPlot wrote the title as HTML, so `<br>` and other markup in it keep working
                    dangerouslySetInnerHTML={{ __html: title }}
                />
            ) : null}
            <div
                ref={plotRef}
                style={{
                    position: 'relative',
                    flex: '1 1 auto',
                    minHeight: 0,
                    marginTop: title ? 0 : GRID_PADDING.top,
                    marginRight: GRID_PADDING.right,
                    marginBottom: GRID_PADDING.bottom,
                    marginLeft: GRID_PADDING.left,
                }}
            >
                {area.width > 0 && area.height > 0 ? (
                    <MeterGaugeDrawing
                        width={area.width}
                        height={area.height}
                        data={props.data}
                        value={props.value}
                    />
                ) : null}
            </div>
        </div>
    );
}
