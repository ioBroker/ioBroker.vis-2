import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import {
    Alert,
    Autocomplete,
    Box,
    Button,
    Card,
    Chip,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    IconButton,
    LinearProgress,
    MenuItem,
    TextField,
    Typography,
} from '@mui/material';
import { Add, Check, ChevronRight, Close, Delete, ExpandMore, WarningAmber } from '@mui/icons-material';

import { ColorPicker, I18n, SelectID } from '@iobroker/gui-components';
import type { RxWidgetInfoCustomComponentContext } from '@iobroker/types-vis-2';

import {
    defaultOutput,
    defaultRange,
    SVG_CONDITIONS,
    SVG_DIRECTIONS,
    SVG_MISSING,
    SVG_PROPERTIES,
    type SvgBinding,
    type SvgProperty,
} from './bindings';
import { missingElements } from './svgBinder';
import { instantiateSvg, parseSvg, type SvgElementInfo, type SvgInstance, type SvgPicture } from './svgPicture';

interface SvgBindingDialogProps {
    /** The address of the picture, as it stands in the widget */
    src: string;
    bindings: SvgBinding[];
    context: RxWidgetInfoCustomComponentContext;
    /** With the bindings if they are applied */
    onClose: (bindings?: SvgBinding[]) => void;
}

type SetBinding = (changes: SvgBinding) => void;

const RANGE_PROPERTIES: unknown[] = ['fill', 'stroke', 'opacity', 'rotation', 'level'];

/** The properties an element can have: only text has text, and a part of a text cannot be turned or filled */
function propertiesOf(info: SvgElementInfo | undefined): SvgProperty[] {
    return SVG_PROPERTIES.filter(
        property =>
            !info ||
            ((property !== 'text' || info.hasText) &&
                (info.tag !== 'tspan' || (property !== 'rotation' && property !== 'level'))),
    );
}

/** The elements of the tree in one list */
function flatten(elements: SvgElementInfo[]): SvgElementInfo[] {
    return elements.flatMap(info => [info, ...flatten(info.children)]);
}

/** The way from the root of the tree to an element */
function pathTo(elements: SvgElementInfo[], key: string): SvgElementInfo[] {
    for (const info of elements) {
        if (info.key === key) {
            return [info];
        }
        const path = pathTo(info.children, key);
        if (path.length) {
            return [info, ...path];
        }
    }
    return [];
}

/** The address of the picture for the browser */
function resolveSrc(src: string, context: RxWidgetInfoCustomComponentContext): string {
    return src.startsWith('_PRJ_NAME')
        ? `../${context.adapterName}.${context.instance}/${context.projectName}${src.substring('_PRJ_NAME'.length)}`
        : src;
}

function SelectField(props: {
    label: string;
    value: unknown;
    options: { value: string; label: string }[];
    onChange: (value: string) => void;
}): React.JSX.Element {
    return (
        <TextField
            select
            size="small"
            variant="standard"
            label={I18n.t(props.label)}
            value={props.value}
            onChange={e => props.onChange(e.target.value)}
        >
            {props.options.map(option => (
                <MenuItem
                    key={option.value}
                    value={option.value}
                >
                    {option.label}
                </MenuItem>
            ))}
        </TextField>
    );
}

function InputField(props: {
    label: string;
    value: unknown;
    placeholder?: string | number;
    onChange: (value: string) => void;
}): React.JSX.Element {
    return (
        <TextField
            size="small"
            variant="standard"
            label={I18n.t(props.label)}
            // a text, as it can be a binding, too
            value={props.value ?? ''}
            placeholder={props.placeholder?.toString()}
            slotProps={{ inputLabel: { shrink: true } }}
            onChange={e => props.onChange(e.target.value)}
        />
    );
}

/** One binding: the state, what it changes, and how */
function BindingCard(props: {
    binding: SvgBinding;
    info: SvgElementInfo | undefined;
    setBinding: SetBinding;
    onDelete: () => void;
    context: RxWidgetInfoCustomComponentContext;
}): React.JSX.Element {
    const { binding, setBinding, context } = props;
    const [selectId, setSelectId] = useState(false);
    const property = binding.property as SvgProperty;
    const range = defaultRange(property);
    const output = defaultOutput(property);
    const oid = typeof binding.oid === 'string' ? binding.oid : '';
    const properties = propertiesOf(props.info);
    const field = (attr: keyof SvgBinding, placeholder?: string | number): React.JSX.Element => (
        <InputField
            label={`basic_svgb_${attr}`}
            value={binding[attr]}
            placeholder={placeholder}
            onChange={value => setBinding({ [attr]: value })}
        />
    );

    const onSelectId = async (id: string): Promise<void> => {
        setBinding({ oid: id });
        // the object knows the range and the unit; what the user has entered stays
        const common = (await context.socket.getObject(id).catch(() => null))?.common as
            | ioBroker.StateCommon
            | undefined;
        const changes: SvgBinding = { oid: id };
        if (property === 'text') {
            if (common?.unit && binding.unit === undefined) {
                changes.unit = common.unit;
            }
        } else if (
            RANGE_PROPERTIES.includes(property) &&
            binding.range_min === undefined &&
            binding.range_max === undefined &&
            typeof common?.min === 'number' &&
            typeof common.max === 'number'
        ) {
            changes.range_min = common.min;
            changes.range_max = common.max;
        }
        setBinding(changes);
    };

    return (
        <Card
            variant="outlined"
            className="svg-binding"
            sx={{ p: 1, mb: 1, flexShrink: 0 }}
        >
            <Box sx={{ display: 'flex', gap: 1, alignItems: 'flex-end' }}>
                <SelectField
                    label="basic_svgb_property"
                    value={property}
                    options={[...new Set([...properties, property])].map(value => ({
                        value,
                        label: I18n.t(`basic_svgb_${value}`),
                    }))}
                    onChange={value => setBinding({ property: value })}
                />
                <TextField
                    size="small"
                    variant="standard"
                    sx={{ flexGrow: 1 }}
                    label={I18n.t('basic_svgb_oid')}
                    value={oid}
                    onChange={e => setBinding({ oid: e.target.value })}
                    slotProps={{
                        inputLabel: { shrink: true },
                        input: {
                            endAdornment: (
                                <Button
                                    size="small"
                                    sx={{ minWidth: 30 }}
                                    aria-label={I18n.t('basic_svgb_oid')}
                                    onClick={() => setSelectId(true)}
                                >
                                    ...
                                </Button>
                            ),
                        },
                    }}
                />
                <IconButton
                    size="small"
                    aria-label={I18n.t('Delete')}
                    onClick={props.onDelete}
                >
                    <Delete />
                </IconButton>
            </Box>
            <Box
                sx={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))',
                    gap: 1,
                    mt: 1,
                    alignItems: 'end',
                }}
            >
                {property === 'text' ? field('unit') : null}
                {property === 'text' ? field('decimals') : null}
                {property === 'visible' ? (
                    <SelectField
                        label="basic_svgb_condition"
                        value={binding.condition ?? 'true'}
                        options={SVG_CONDITIONS.map(value => ({
                            value,
                            label: value === 'true' || value === 'false' ? I18n.t(`basic_svgb_is_${value}`) : value,
                        }))}
                        onChange={condition => setBinding({ condition })}
                    />
                ) : null}
                {property === 'visible' && !['true', 'false'].includes(String(binding.condition ?? 'true'))
                    ? field('compare')
                    : null}
                {RANGE_PROPERTIES.includes(property) ? field('range_min', range.min) : null}
                {RANGE_PROPERTIES.includes(property) ? field('range_max', range.max) : null}
                {property === 'fill' || property === 'stroke'
                    ? (['color_min', 'color_max'] as const).map(attr => (
                          <ColorPicker
                              key={attr}
                              // its label is long, and the button takes a part of the width
                              style={{ gridColumn: 'span 2' }}
                              label={I18n.t(`basic_svgb_${attr}`)}
                              value={typeof binding[attr] === 'string' ? binding[attr] : ''}
                              onChange={color => setBinding({ [attr]: color })}
                          />
                      ))
                    : null}
                {property === 'opacity' || property === 'rotation' ? field('out_min', output.min) : null}
                {property === 'opacity' || property === 'rotation' ? field('out_max', output.max) : null}
                {property === 'rotation' ? field('pivot_x', 50) : null}
                {property === 'rotation' ? field('pivot_y', 50) : null}
                {property === 'level' ? (
                    <SelectField
                        label="basic_svgb_direction"
                        value={binding.direction ?? 'up'}
                        options={SVG_DIRECTIONS.map(value => ({ value, label: I18n.t(`basic_svgb_${value}`) }))}
                        onChange={direction => setBinding({ direction })}
                    />
                ) : null}
                <SelectField
                    label="basic_svgb_missing"
                    value={binding.missing ?? 'dim'}
                    options={SVG_MISSING.map(value => ({ value, label: I18n.t(`basic_svgb_missing_${value}`) }))}
                    onChange={missing => setBinding({ missing })}
                />
                {property === 'text' ? field('missing_text', '–') : null}
            </Box>
            {selectId ? (
                <SelectID
                    imagePrefix="../"
                    theme={context.theme}
                    socket={context.socket}
                    selected={oid}
                    onOk={selected => {
                        const id = Array.isArray(selected) ? selected[0] : selected;
                        if (id) {
                            void onSelectId(id);
                        }
                    }}
                    onClose={() => setSelectId(false)}
                />
            ) : null}
        </Card>
    );
}

/** The elements of the picture as a tree */
function ElementTree(props: {
    elements: SvgElementInfo[];
    level: number;
    selected: string;
    /** The parents of the selected element are always open */
    path: string[];
    counts: Map<string, number>;
    opened: Record<string, boolean>;
    setOpened: (key: string, open: boolean) => void;
    onSelect: (key: string) => void;
    onHover: (key: string) => void;
}): React.JSX.Element {
    return (
        <>
            {props.elements.map(info => {
                const open = props.opened[info.key] ?? (props.level === 0 && props.elements.length < 10);
                const isOpen = open || (props.path.includes(info.key) && props.selected !== info.key);
                const selected = props.selected === info.key;
                return (
                    <React.Fragment key={info.key}>
                        <Box
                            className="svg-element"
                            role="treeitem"
                            aria-selected={selected}
                            data-key={info.key}
                            ref={(row: HTMLDivElement | null) => {
                                if (selected) {
                                    row?.scrollIntoView({ block: 'nearest' });
                                }
                            }}
                            sx={{
                                display: 'flex',
                                alignItems: 'center',
                                minHeight: 28,
                                pl: props.level * 2,
                                cursor: 'pointer',
                                borderRadius: 1,
                                backgroundColor: selected ? 'action.selected' : undefined,
                                '&:hover': { backgroundColor: selected ? 'action.selected' : 'action.hover' },
                            }}
                            onClick={() => props.onSelect(info.key)}
                            onMouseEnter={() => props.onHover(info.key)}
                            onMouseLeave={() => props.onHover('')}
                        >
                            {info.children.length ? (
                                <IconButton
                                    size="small"
                                    sx={{ p: 0 }}
                                    onClick={e => {
                                        e.stopPropagation();
                                        props.setOpened(info.key, !isOpen);
                                    }}
                                >
                                    {isOpen ? <ExpandMore fontSize="small" /> : <ChevronRight fontSize="small" />}
                                </IconButton>
                            ) : (
                                <Box sx={{ width: 20, flexShrink: 0 }} />
                            )}
                            <Typography
                                variant="body2"
                                noWrap
                                title={info.key}
                                sx={{ color: info.generated ? 'text.secondary' : undefined, flexGrow: 1 }}
                            >
                                {info.name}
                            </Typography>
                            {props.counts.get(info.key) ? (
                                <Chip
                                    size="small"
                                    color="primary"
                                    label={props.counts.get(info.key)}
                                />
                            ) : null}
                            <Typography
                                variant="caption"
                                sx={{ color: 'text.secondary', px: 1 }}
                            >
                                {info.tag}
                            </Typography>
                        </Box>
                        {isOpen && info.children.length ? (
                            <ElementTree
                                {...props}
                                elements={info.children}
                                level={props.level + 1}
                            />
                        ) : null}
                    </React.Fragment>
                );
            })}
        </>
    );
}

/** The picture. A click selects the element under the pointer */
function PicturePane(props: {
    picture: SvgPicture;
    selected: string;
    hovered: string;
    onSelect: (key: string) => void;
}): React.JSX.Element {
    const host = useRef<HTMLDivElement>(null);
    const [instance, setInstance] = useState<SvgInstance | null>(null);
    const [frames, setFrames] = useState<{ selected?: React.CSSProperties; hovered?: React.CSSProperties }>({});
    const { selected, hovered } = props;

    useEffect(() => {
        const copy = instantiateSvg(props.picture);
        copy.svg.style.setProperty('width', '100%');
        copy.svg.style.setProperty('height', '100%');
        host.current?.replaceChildren(copy.svg);
        setInstance(copy);
        return () => copy.svg.remove();
    }, [props.picture]);

    const keys = useMemo(
        () => new Map([...(instance?.elements || [])].map(([key, el]) => [el as Element, key])),
        [instance],
    );

    const updateFrames = useCallback(() => {
        const frameOf = (key: string): React.CSSProperties | undefined => {
            const box = instance?.elements.get(key)?.getBoundingClientRect();
            const place = host.current?.getBoundingClientRect();
            return box && place
                ? { left: box.left - place.left, top: box.top - place.top, width: box.width, height: box.height }
                : undefined;
        };
        setFrames({ selected: frameOf(selected), hovered: frameOf(hovered) });
    }, [instance, selected, hovered]);

    useEffect(() => {
        updateFrames();
        const observer = new ResizeObserver(updateFrames);
        if (host.current) {
            observer.observe(host.current);
        }
        return () => observer.disconnect();
    }, [updateFrames]);

    return (
        <Box sx={{ position: 'relative', width: '100%', height: '100%' }}>
            <Box
                ref={host}
                className="svg-binding-picture"
                sx={{ width: '100%', height: '100%', cursor: 'pointer' }}
                onClick={e => {
                    for (let el = e.target as Element | null; el && el !== host.current; el = el.parentElement) {
                        const key = keys.get(el);
                        if (key !== undefined) {
                            props.onSelect(key);
                            return;
                        }
                    }
                    props.onSelect('');
                }}
            />
            {frames.hovered ? (
                <Box
                    style={frames.hovered}
                    sx={{
                        position: 'absolute',
                        pointerEvents: 'none',
                        outline: '1px dashed',
                        outlineColor: 'text.secondary',
                    }}
                />
            ) : null}
            {frames.selected ? (
                <Box
                    className="svg-binding-selected"
                    style={frames.selected}
                    sx={{
                        position: 'absolute',
                        pointerEvents: 'none',
                        outline: '2px solid',
                        outlineColor: 'primary.main',
                    }}
                />
            ) : null}
        </Box>
    );
}

/** The dialog to bind the elements of a picture to states */
export default function SvgBindingDialog(props: SvgBindingDialogProps): React.JSX.Element {
    const { context } = props;
    const [bindings, setBindings] = useState<SvgBinding[]>(props.bindings);
    const [picture, setPicture] = useState<SvgPicture | null>(null);
    const [error, setError] = useState('');
    const [selected, setSelected] = useState('');
    const [hovered, setHovered] = useState('');
    const [opened, setOpened] = useState<Record<string, boolean>>({});
    const src = resolveSrc(props.src, context);

    useEffect(() => {
        let active = true;
        fetch(src, { cache: 'no-cache' })
            .then(async response => {
                if (!response.ok) {
                    throw new Error(`${response.status} ${response.statusText}`);
                }
                const result = parseSvg(await response.text());
                if (active) {
                    setPicture(result);
                }
            })
            .catch((e: Error) => active && setError(`${src}: ${e.message}`));
        return () => {
            active = false;
        };
    }, [src]);

    const all = useMemo(() => flatten(picture?.elements || []), [picture]);
    const byKey = useMemo(() => new Map(all.map(info => [info.key, info])), [all]);
    const path = useMemo(() => pathTo(picture?.elements || [], selected), [picture, selected]);
    const orphans = picture ? missingElements(bindings, byKey) : [];
    const counts = new Map<string, number>();
    bindings.forEach(({ element }) => counts.set(String(element), (counts.get(String(element)) || 0) + 1));

    const setBinding = (index: number, changes: SvgBinding): void =>
        setBindings(old => old.map((binding, i) => (i === index ? { ...binding, ...changes } : binding)));

    const addBinding = (): void => {
        const possible = propertiesOf(byKey.get(selected));
        // the first one that is not taken
        const used = bindings.filter(({ element }) => element === selected).map(({ property }) => property);
        const property = possible.find(name => !used.includes(name)) || possible[0];
        setBindings([...bindings, { element: selected, property }]);
    };

    return (
        <Dialog
            open
            fullWidth
            maxWidth="xl"
            onClose={() => props.onClose()}
        >
            <DialogTitle>{I18n.t('basic_svgb_dialog')}</DialogTitle>
            <DialogContent
                sx={{
                    display: 'flex',
                    // one below the other on a small screen
                    flexDirection: { xs: 'column', md: 'row' },
                    gap: 2,
                    height: 'calc(90vh - 130px)',
                }}
            >
                {!picture && !error ? <LinearProgress sx={{ width: '100%' }} /> : null}
                {error ? (
                    <Alert
                        severity="error"
                        sx={{ alignSelf: 'flex-start' }}
                    >
                        {I18n.t('basic_svgb_error', error)}
                    </Alert>
                ) : null}
                {picture ? (
                    <>
                        <Box
                            sx={{
                                flex: '1 1 50%',
                                minWidth: 0,
                                minHeight: 200,
                                p: 1,
                                border: 1,
                                borderColor: 'divider',
                                borderRadius: 1,
                                overflow: 'hidden',
                            }}
                        >
                            <PicturePane
                                picture={picture}
                                selected={selected}
                                hovered={hovered}
                                onSelect={setSelected}
                            />
                        </Box>
                        <Box
                            sx={{
                                flex: '1 1 50%',
                                minWidth: 0,
                                minHeight: 0,
                                display: 'flex',
                                flexDirection: 'column',
                                gap: 1,
                            }}
                        >
                            {orphans.length ? (
                                <Alert
                                    severity="warning"
                                    icon={<WarningAmber />}
                                    className="svg-binding-orphans"
                                    sx={{ maxHeight: '35%', overflow: 'auto', flexShrink: 0 }}
                                >
                                    {I18n.t('basic_svgb_orphans')}
                                    {orphans.map(name => (
                                        <Box
                                            key={name}
                                            sx={{ display: 'flex', alignItems: 'center', gap: 1, mt: 1 }}
                                        >
                                            <Typography
                                                variant="body2"
                                                noWrap
                                                title={name}
                                                sx={{ width: 150 }}
                                            >
                                                {name} ({counts.get(name)})
                                            </Typography>
                                            <Autocomplete
                                                size="small"
                                                sx={{ width: 220 }}
                                                options={all}
                                                getOptionLabel={info => info.name}
                                                getOptionKey={info => info.key}
                                                value={null}
                                                onChange={(_e, info) => {
                                                    if (info) {
                                                        setBindings(
                                                            bindings.map(binding =>
                                                                binding.element === name
                                                                    ? { ...binding, element: info.key }
                                                                    : binding,
                                                            ),
                                                        );
                                                        setSelected(info.key);
                                                    }
                                                }}
                                                renderInput={params => (
                                                    <TextField
                                                        {...params}
                                                        variant="standard"
                                                        label={I18n.t('basic_svgb_reassign')}
                                                    />
                                                )}
                                            />
                                            <IconButton
                                                size="small"
                                                aria-label={I18n.t('Delete')}
                                                onClick={() =>
                                                    setBindings(bindings.filter(({ element }) => element !== name))
                                                }
                                            >
                                                <Delete />
                                            </IconButton>
                                        </Box>
                                    ))}
                                </Alert>
                            ) : null}
                            <Box
                                role="tree"
                                sx={{
                                    flex: '1 1 40%',
                                    minHeight: 80,
                                    overflow: 'auto',
                                    border: 1,
                                    borderColor: 'divider',
                                    borderRadius: 1,
                                }}
                            >
                                <ElementTree
                                    elements={picture.elements}
                                    level={0}
                                    selected={selected}
                                    path={path.map(info => info.key)}
                                    counts={counts}
                                    opened={opened}
                                    setOpened={(key, open) => setOpened({ ...opened, [key]: open })}
                                    onSelect={setSelected}
                                    onHover={setHovered}
                                />
                            </Box>
                            {selected ? (
                                <Box sx={{ flex: '1 1 60%', minHeight: 0, overflow: 'auto' }}>
                                    <Box
                                        sx={{
                                            display: 'flex',
                                            alignItems: 'center',
                                            gap: 0.5,
                                            mb: 1,
                                            flexWrap: 'wrap',
                                        }}
                                    >
                                        {path.map(info => (
                                            // a click in the picture finds the smallest part, its group is one step back
                                            <Chip
                                                key={info.key}
                                                size="small"
                                                label={info.name}
                                                color={info.key === selected ? 'primary' : undefined}
                                                variant={info.key === selected ? 'filled' : 'outlined'}
                                                onClick={() => setSelected(info.key)}
                                            />
                                        ))}
                                        <Box sx={{ flexGrow: 1 }} />
                                        <Button
                                            size="small"
                                            variant="contained"
                                            className="svg-binding-add"
                                            startIcon={<Add />}
                                            onClick={addBinding}
                                        >
                                            {I18n.t('basic_svgb_add')}
                                        </Button>
                                    </Box>
                                    {bindings.map((binding, index) =>
                                        binding.element === selected ? (
                                            <BindingCard
                                                // the order does not change, and there is no better name
                                                key={index}
                                                binding={binding}
                                                info={byKey.get(selected)}
                                                context={context}
                                                setBinding={changes => setBinding(index, changes)}
                                                onDelete={() => setBindings(bindings.filter((_b, i) => i !== index))}
                                            />
                                        ) : null,
                                    )}
                                </Box>
                            ) : (
                                <Typography
                                    variant="body2"
                                    sx={{ color: 'text.secondary' }}
                                >
                                    {I18n.t('basic_svgb_select_element')}
                                </Typography>
                            )}
                        </Box>
                    </>
                ) : null}
            </DialogContent>
            <DialogActions>
                <Button
                    variant="contained"
                    className="svg-binding-apply"
                    disabled={!picture || JSON.stringify(bindings) === JSON.stringify(props.bindings)}
                    onClick={() => props.onClose(bindings)}
                    startIcon={<Check />}
                >
                    {I18n.t('Apply')}
                </Button>
                <Button
                    variant="contained"
                    color="grey"
                    onClick={() => props.onClose()}
                    startIcon={<Close />}
                >
                    {I18n.t('Cancel')}
                </Button>
            </DialogActions>
        </Dialog>
    );
}
