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

import React, { useState } from 'react';

import { Button } from '@mui/material';
import { Edit } from '@mui/icons-material';

import { I18n } from '@iobroker/gui-components';
import type {
    RxRenderWidgetProps,
    RxWidgetInfo,
    RxWidgetInfoCustomComponentProperties,
    VisBaseWidgetProps,
    WidgetData,
} from '@iobroker/types-vis-2';
import VisRxWidget from '@/Vis/visRxWidget';
import {
    BINDING_GROUP,
    readBindings,
    SVG_CONDITIONS,
    SVG_DIRECTIONS,
    SVG_MISSING,
    SVG_PROPERTIES,
    writeBindings,
} from './SvgBinding/bindings';
import type { SvgBinder } from './SvgBinding/svgBinder';
import type { instantiateSvg, SvgPicture } from './SvgBinding/svgPicture';

// only the editor needs it
const SvgBindingDialog = React.lazy(() => import('./SvgBinding/SvgBindingDialog'));

interface RxData {
    src: string;
    stretch: boolean;
    count: number;
}

const BindingsEditor = (props: {
    data: WidgetData;
    setData: (data: WidgetData) => void;
    context: RxWidgetInfoCustomComponentProperties['context'];
    disabled?: boolean;
}): React.JSX.Element => {
    const [open, setOpen] = useState(false);
    return (
        <>
            <Button
                className="svg-binding-edit"
                style={{ whiteSpace: 'nowrap' }}
                disabled={props.disabled || !props.data.src}
                onClick={() => setOpen(true)}
                variant="outlined"
                startIcon={<Edit />}
            >
                {I18n.t('Edit')}
            </Button>
            {open ? (
                <React.Suspense fallback={null}>
                    <SvgBindingDialog
                        context={props.context}
                        src={props.data.src}
                        bindings={readBindings(props.data)}
                        onClose={bindings => {
                            if (bindings) {
                                props.setData(writeBindings(bindings, props.data));
                            }
                            setOpen(false);
                        }}
                    />
                </React.Suspense>
            ) : null}
        </>
    );
};

/** Shows a field only for some of the properties */
function onlyFor(...properties: string[]): (data: WidgetData, index?: number) => boolean {
    return (data, index) => !properties.includes(data[`property${index}`]);
}

/**
 * `Basic - SVG with states`: a picture whose elements show the values of states.
 *
 * The file of the picture stays as it is: the widget only knows its address and which element shows which state. What
 * is drawn on the page is a copy, cleaned by `svgPicture.ts`; `svgBinder.ts` writes the values into it. React does not
 * know the elements of the picture, or it would compare thousands of them for each value.
 */
export default class BasicSvgBinding extends VisRxWidget<RxData> {
    private readonly refHost: React.RefObject<HTMLDivElement | null> = React.createRef<HTMLDivElement>();

    private picture: SvgPicture | null = null;

    private binder: SvgBinder | null = null;

    private svg: SVGSVGElement | null = null;

    /** The file and the bindings the picture on the page was made of */
    private shownSrc: string | null = null;

    private shownBindings = '';

    private frame: number | null = null;

    private mounted = false;

    private error = '';

    /** Loaded with the first picture */
    private code: { instantiateSvg: typeof instantiateSvg; SvgBinder: typeof SvgBinder } | null = null;

    constructor(props: VisBaseWidgetProps) {
        super(props);
    }

    static getWidgetInfo(): RxWidgetInfo {
        return {
            id: 'tplSvgBinding',
            visSet: 'basic',
            visName: 'SVG with states',
            visWidgetLabel: 'basic_svgb_widget',
            visPrev: 'widgets/basic/img/Prev_SvgBinding.svg',
            visHelp: 'help_svg_binding', // Description in the palette
            visAttrs: [
                {
                    name: 'common',
                    fields: [
                        {
                            name: 'src',
                            label: 'basic_svgb_src',
                            type: 'image',
                            default: 'widgets/basic/img/SvgBindingDemo.svg',
                        },
                        { name: 'stretch', type: 'checkbox' },
                        {
                            // the number of the bindings; the dialog adds and removes them
                            name: 'count',
                            label: 'basic_svgb_bindings',
                            type: 'custom',
                            noBinding: true,
                            component: (_field, data, onDataChange, props) => (
                                <BindingsEditor
                                    data={data}
                                    setData={onDataChange}
                                    context={props.context}
                                    disabled={props.disabled || props.selectedWidgets.length > 1}
                                />
                            ),
                        },
                    ],
                },
                {
                    name: BINDING_GROUP,
                    label: 'basic_svgb_binding',
                    indexFrom: 1,
                    indexTo: 'count',
                    fields: [
                        { name: 'element', label: 'basic_svgb_element', type: 'text' },
                        {
                            name: 'property',
                            label: 'basic_svgb_property',
                            type: 'select',
                            options: SVG_PROPERTIES.map(value => ({ value, label: `basic_svgb_${value}` })),
                            default: 'text',
                        },
                        { name: 'oid', label: 'basic_svgb_oid', type: 'id' },
                        {
                            name: 'condition',
                            label: 'basic_svgb_condition',
                            type: 'select',
                            options: SVG_CONDITIONS.map(value => ({
                                value,
                                label: value === 'true' || value === 'false' ? `basic_svgb_is_${value}` : value,
                            })),
                            default: 'true',
                            hidden: onlyFor('visible'),
                        },
                        {
                            name: 'compare',
                            label: 'basic_svgb_compare',
                            type: 'text',
                            hidden: (data: WidgetData, index?: number) =>
                                data[`property${index}`] !== 'visible' ||
                                ['', 'true', 'false'].includes(data[`condition${index}`] || ''),
                        },
                        {
                            name: 'range_min',
                            label: 'basic_svgb_range_min',
                            type: 'number',
                            hidden: onlyFor('fill', 'stroke', 'opacity', 'rotation', 'level'),
                        },
                        {
                            name: 'range_max',
                            label: 'basic_svgb_range_max',
                            type: 'number',
                            hidden: onlyFor('fill', 'stroke', 'opacity', 'rotation', 'level'),
                        },
                        {
                            name: 'color_min',
                            label: 'basic_svgb_color_min',
                            type: 'color',
                            hidden: onlyFor('fill', 'stroke'),
                        },
                        {
                            name: 'color_max',
                            label: 'basic_svgb_color_max',
                            type: 'color',
                            hidden: onlyFor('fill', 'stroke'),
                        },
                        {
                            name: 'out_min',
                            label: 'basic_svgb_out_min',
                            type: 'number',
                            hidden: onlyFor('opacity', 'rotation'),
                        },
                        {
                            name: 'out_max',
                            label: 'basic_svgb_out_max',
                            type: 'number',
                            hidden: onlyFor('opacity', 'rotation'),
                        },
                        {
                            name: 'pivot_x',
                            label: 'basic_svgb_pivot_x',
                            type: 'number',
                            hidden: onlyFor('rotation'),
                        },
                        {
                            name: 'pivot_y',
                            label: 'basic_svgb_pivot_y',
                            type: 'number',
                            hidden: onlyFor('rotation'),
                        },
                        {
                            name: 'direction',
                            label: 'basic_svgb_direction',
                            type: 'select',
                            options: SVG_DIRECTIONS.map(value => ({ value, label: `basic_svgb_${value}` })),
                            default: 'up',
                            hidden: onlyFor('level'),
                        },
                        { name: 'unit', label: 'basic_svgb_unit', type: 'text', hidden: onlyFor('text') },
                        {
                            name: 'decimals',
                            label: 'basic_svgb_decimals',
                            type: 'number',
                            min: 0,
                            max: 20,
                            hidden: onlyFor('text'),
                        },
                        {
                            name: 'missing',
                            label: 'basic_svgb_missing',
                            type: 'select',
                            options: SVG_MISSING.map(value => ({ value, label: `basic_svgb_missing_${value}` })),
                            default: 'dim',
                        },
                        {
                            name: 'missing_text',
                            label: 'basic_svgb_missing_text',
                            type: 'text',
                            hidden: onlyFor('text'),
                        },
                    ],
                },
            ],
            visDefaultStyle: {
                width: 300,
                height: 200,
            },
        };
    }

    // eslint-disable-next-line class-methods-use-this
    getWidgetInfo(): RxWidgetInfo {
        return BasicSvgBinding.getWidgetInfo();
    }

    componentDidMount(): void {
        super.componentDidMount();
        this.mounted = true;
        this.refresh();
    }

    componentDidUpdate(prevProps: VisBaseWidgetProps, prevState: typeof this.state): void {
        super.componentDidUpdate(prevProps, prevState);
        this.refresh();
    }

    componentWillUnmount(): void {
        this.mounted = false;
        if (this.frame !== null) {
            cancelAnimationFrame(this.frame);
            this.frame = null;
        }
        this.binder = null;
        this.picture = null;
        this.svg?.remove();
        this.svg = null;
        // it is mounted again in the strict mode of React
        this.shownSrc = null;
        super.componentWillUnmount();
    }

    /** Brings the picture up to date: at once if the file changed, else with the next frame, once for all values */
    private refresh(): void {
        const src = this.state.rxData.src || '';
        if (src !== this.shownSrc) {
            this.shownSrc = src;
            void this.load(src);
            return;
        }
        if (this.picture && this.frame === null) {
            this.frame = requestAnimationFrame(() => {
                this.frame = null;
                this.draw();
            });
        }
    }

    private async load(src: string): Promise<void> {
        let picture: SvgPicture | null = null;
        let error = '';
        try {
            // the sanitizer is only loaded for a page that has such a picture
            const [reader, binder] = await Promise.all([
                import('./SvgBinding/svgPicture'),
                import('./SvgBinding/svgBinder'),
            ]);
            this.code = { instantiateSvg: reader.instantiateSvg, SvgBinder: binder.SvgBinder };
            if (src) {
                // the file may have been replaced by a new one with the same name
                const response = await fetch(src, { cache: 'no-cache' });
                if (!response.ok) {
                    throw new Error(`${response.status} ${response.statusText}`);
                }
                picture = reader.parseSvg(await response.text());
            }
        } catch (e) {
            error = `${src}: ${(e as Error).message}`;
            console.error(`[${this.props.id}] Cannot show ${error}`);
        }
        // the widget is gone, or shows another picture by now
        if (!this.mounted || this.shownSrc !== src) {
            return;
        }
        this.picture = picture;
        this.shownBindings = '';
        this.svg?.remove();
        this.svg = null;
        this.binder = null;
        if (this.error !== error) {
            this.error = error;
            this.forceUpdate();
        }
        this.draw();
    }

    private draw(): void {
        if (!this.mounted || !this.picture || !this.code) {
            return;
        }
        const { rxData, values } = this.state;
        const bindings = readBindings(rxData as unknown as WidgetData);
        const json = JSON.stringify(bindings);
        if (!this.svg || !this.binder || json !== this.shownBindings) {
            // a new copy, so nothing of the old bindings stays
            this.shownBindings = json;
            this.svg?.remove();
            const instance = this.code.instantiateSvg(this.picture);
            this.svg = instance.svg;
            this.svg.style.setProperty('display', 'block');
            this.svg.style.setProperty('width', '100%');
            this.svg.style.setProperty('height', '100%');
            this.binder = new this.code.SvgBinder(instance, bindings);
        }
        const aspect = rxData.stretch ? 'none' : this.picture.svg.getAttribute('preserveAspectRatio');
        if (aspect) {
            this.svg.setAttribute('preserveAspectRatio', aspect);
        } else {
            this.svg.removeAttribute('preserveAspectRatio');
        }
        this.binder.update(id => values[`${id}.val`], !!this.props.context.systemConfig?.common?.isFloatComma);
        if (this.refHost.current && this.svg.parentElement !== this.refHost.current) {
            this.refHost.current.replaceChildren(this.svg);
        }
    }

    renderWidgetBody(props: RxRenderWidgetProps): React.JSX.Element | null {
        super.renderWidgetBody(props);

        if (this.props.editMode) {
            props.overlayClassNames.push('vis-editmode-helper');
        }

        return (
            <div
                className="vis-widget-body"
                style={{ overflow: 'hidden' }}
            >
                {this.props.editMode && (this.error || !this.state.rxData.src) ? (
                    <div style={{ padding: 8, overflow: 'hidden' }}>
                        {this.error ? I18n.t('basic_svgb_error', this.error) : I18n.t('basic_svgb_no_file')}
                    </div>
                ) : null}
                <div
                    ref={this.refHost}
                    style={{ width: '100%', height: '100%' }}
                />
            </div>
        );
    }
}
