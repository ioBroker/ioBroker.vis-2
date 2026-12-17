import React from 'react';
import {
    Button,
    ButtonBase,
    Checkbox,
    Divider,
    FormControl,
    FormControlLabel,
    IconButton,
    InputLabel,
    MenuItem,
    Select,
    TextField,
    Tooltip,
    Menu,
    type SelectChangeEvent,
} from '@mui/material';

import { Menu as MenuIcon, ArrowDropDown as ArrowDropDownIcon } from '@mui/icons-material';

import { I18n, type ThemeType } from '@iobroker/gui-components';
import type { ViewSettings, VisTheme } from '@iobroker/types-vis-2';

import { deepClone } from '@/Utilities/utils';
import { store } from '@/Store';
import type Editor from '@/Editor';
import MultiSelect from './MultiSelect';

const styles: Record<string, any> = {
    // a group of the header: the kit separates with a hairline instead of a drawn frame, and every
    // distance is a multiple of 4
    toolbarBlock: (theme: VisTheme): React.CSSProperties => ({
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        borderRight: `1px solid ${theme.palette.divider}`,
        padding: '0 12px',
        gap: 4,
    }),
    disabled: (theme: VisTheme) => ({
        color: theme.palette.action.disabled,
    }),
    /*
     * The buttons of a group.
     *
     * They wrap, because the narrowest form of the toolbar flattens every button of a group into this one
     * row (see `render`), which makes a group wider than the room the header has for it - and a flex item
     * that cannot shrink below its content overflows its container to the right, where the user part sits
     * (#570). With the wrap, the widest button is all a group needs, so it folds instead of running over.
     */
    toolbarItems: {
        display: 'flex',
        flexDirection: 'row',
        flexWrap: 'wrap',
        justifyContent: 'center',
        rowGap: 4,
        flex: 1,
    },
    toolbarCol: {
        display: 'flex',
        flexDirection: 'column',
    },
    toolbarRow: {
        display: 'flex',
        flexDirection: 'row',
    },
    toolbarLabel: {
        fontSize: '68%',
        opacity: 0.6,
        letterSpacing: '0.06em',
        textTransform: 'uppercase',
        paddingTop: 4,
    },
    toolbarTooltip: {
        pointerEvents: 'none',
    },
};

export interface BaseToolbarItem {
    name?: string;
    field?: keyof ViewSettings;
    hide?: boolean;
    doNotTranslateName?: boolean;
    onAction?: (value: any) => void;
}

export interface SelectToolbarItem extends BaseToolbarItem {
    type: 'select';
    items: { name: string; value: string }[];
    width: number;
    value?: string;
    onAction?: (value: SelectChangeEvent) => void;
}

export interface MultiselectToolbarItem extends BaseToolbarItem {
    type: 'multiselect';
    items: { name: string | React.JSX.Element; subName?: string; value: string; color?: string; icon?: string }[];
    width: number;
    value?: string[];
    onAction: (value: string[]) => void;
    id?: string;
}

export interface CheckboxToolbarItem extends BaseToolbarItem {
    type: 'checkbox';
    value?: boolean;
    onAction?: (value: string) => void;
}

export interface IconButtonToolbarItem extends BaseToolbarItem {
    type: 'icon-button';
    Icon: React.FC<any>;
    onAction: () => void;
    disabled?: boolean;
    selected?: boolean;
    size?: 'small' | 'inherit' | 'default' | 'large' | 'normal';
    color?: string;
    /** Style of the icon alone, e.g. a round background that the label of the button does not get */
    iconStyle?: React.CSSProperties;
    subName?: string;
}

export interface TextToolbarItem extends BaseToolbarItem {
    type: 'text';
    text: string;
}

export interface ButtonToolbarItem extends BaseToolbarItem {
    type: 'button';
    onAction: () => void;
}

/** A button that opens a few rows of buttons as a menu, for a block the toolbar has no room for */
export interface MenuToolbarItem extends BaseToolbarItem {
    type: 'menu';
    Icon: React.FC<any>;
    items: ToolbarItem[][];
}

export interface DividerToolbarItem extends BaseToolbarItem {
    type: 'divider';
}

export interface TextFieldToolbarItem extends BaseToolbarItem {
    type?: 'password' | 'number';
    value: string;
    onAction: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => void;
}

export type ToolbarItem =
    | SelectToolbarItem
    | MultiselectToolbarItem
    | CheckboxToolbarItem
    | IconButtonToolbarItem
    | TextToolbarItem
    | ButtonToolbarItem
    | DividerToolbarItem
    | MenuToolbarItem
    | TextFieldToolbarItem;

export interface ToolbarGroup {
    name?: string | React.JSX.Element;
    doNotTranslateName?: boolean;
    items: (ToolbarItem[][] | ToolbarItem[] | ToolbarItem | null)[];
    /** The group is shown as one button that opens it as a menu */
    compact?: { tooltip: string; icon: React.JSX.Element } | undefined;
}

interface ToolbarItemsProps {
    theme: VisTheme;
    themeType: ThemeType;
    group: ToolbarGroup;
    last?: boolean;
    toolbarHeight: 'full' | 'narrow' | 'veryNarrow';
    changeProject: Editor['changeProject'];
    selectedView: string;
    setSelectedWidgets: Editor['setSelectedWidgets'];
}

interface ToolbarItemsState {
    opened: HTMLButtonElement | null;
    /** The button of the `menu` item whose menu is open */
    openedMenu: HTMLButtonElement | null;
}

class ToolbarItems extends React.Component<ToolbarItemsProps, ToolbarItemsState> {
    constructor(props: ToolbarItemsProps) {
        super(props);
        this.state = { opened: null, openedMenu: null };
    }

    closeMenu(): void {
        this.setState({ opened: null });
    }

    onAction = (item: ToolbarItem, changeValue?: any): void => {
        this.closeMenu();

        if (item.onAction) {
            item.onAction(changeValue);
            return;
        }

        if (changeValue !== undefined && item.field) {
            const { visProject } = store.getState();
            const project = deepClone(visProject);
            (project[this.props.selectedView].settings[item.field] as any) = changeValue;

            void this.props.changeProject(project);
        }
    };

    getItemSelect(item: SelectToolbarItem, key: number, value: string): React.JSX.Element {
        return (
            <FormControl
                variant="standard"
                key={key}
                style={{ margin: '0px 10px' }}
            >
                {this.props.toolbarHeight !== 'veryNarrow' ? (
                    <InputLabel shrink>{I18n.t(item.name || '')}</InputLabel>
                ) : null}
                <Select
                    variant="standard"
                    style={{ width: item.width }}
                    value={item.value ? item.value : value}
                    onChange={e => this.onAction(item, e.target.value)}
                >
                    {item.items.map(selectItem => (
                        <MenuItem
                            value={selectItem.value}
                            key={selectItem.value}
                        >
                            {I18n.t(selectItem.name)}
                        </MenuItem>
                    ))}
                </Select>
            </FormControl>
        );
    }

    getItemMultiselect(item: MultiselectToolbarItem, key: number, value: string[]): React.JSX.Element {
        return (
            <MultiSelect
                theme={this.props.theme}
                key={key}
                // style={{ margin: '0px 10px' }}
                id={item.id}
                label={
                    this.props.toolbarHeight !== 'veryNarrow'
                        ? item.doNotTranslateName
                            ? item.name
                            : I18n.t(item.name || '')
                        : undefined
                }
                width={item.width}
                value={item.value ? item.value : value}
                onChange={_value => this.onAction(item, _value)}
                setSelectedWidgets={this.props.setSelectedWidgets as (widgets: string[]) => void}
                options={item.items.map(option => ({
                    name: option.name as string,
                    subname: option.subName,
                    value: option.value,
                    color: option.color,
                    icon: option.icon,
                }))}
                themeType={this.props.themeType}
            />
        );
        /*
        return <FormControl variant="standard" key={key} style={{ margin: '0px 10px' }}>
            {props.toolbarHeight !== 'veryNarrow' ? <InputLabel shrink>{I18n.t(item.name || '')}</InputLabel> : null}
            <Select
                variant="standard"
                style={{ width: item.width }}
                multiple
                value={item.value ? item.value : value}
                renderValue={selected => selected.map(selectedItem => {
                    const _item = item.items.find(foundItem => foundItem.value === selectedItem);
                    return _item ? _item.name : selectedItem;
                }).join(', ')}
                onChange={item.onChange ? item.onChange : e => change(e.target.value)}
            >
                {item.items.map(selectItem => <MenuItem
                    value={selectItem.value}
                    key={selectItem.value}
                >
                    {selectItem.subName ?
                        <div style={{ display: 'flex' }}>
                            <div><Checkbox checked={(item.value ? item.value : value).includes(selectItem.value)} /></div>
                            <div>
                                <div style={{ fontWeight: 'bold' }}>{selectItem.name}</div>
                                <div style={{ fontSize: 10, fontStyle: 'italic' }}>{selectItem.subName}</div>
                            </div>
                        </div>
                        :
                        <>
                            <Checkbox checked={(item.value ? item.value : value).includes(selectItem.value)} />
                            {I18n.t(selectItem.name)}
                        </>}
                </MenuItem>)}
            </Select>
        </FormControl>;
        */
    }

    getItemCheckbox(item: CheckboxToolbarItem, key: number, value: boolean): React.JSX.Element {
        return (
            <FormControlLabel
                key={key}
                control={
                    <Checkbox
                        checked={value}
                        onChange={e => this.onAction(item, e.target.checked)}
                        size="small"
                    />
                }
                label={I18n.t(item.name || '')}
            />
        );
    }

    getItemIconButton(item: IconButtonToolbarItem, key: number, full: boolean): React.JSX.Element {
        return this.props.toolbarHeight !== 'veryNarrow' && full ? (
            <div
                key={key}
                style={{ textAlign: 'center' }}
            >
                <ButtonBase
                    sx={item.disabled ? styles.disabled : undefined}
                    onClick={() => this.onAction(item)}
                    disabled={item.disabled}
                    style={{
                        flexDirection: 'column',
                        // as wide as the longest word of the label, so that "Einstellungen" does not run into the
                        // next button - a label of several words still breaks into lines
                        width: 'min-content',
                        minWidth: 60,
                        paddingLeft: 4,
                        paddingRight: 4,
                        borderRadius: 4,
                        height: '100%',
                        justifyContent: 'start',
                        color: item.color || undefined,
                    }}
                >
                    <div>
                        <item.Icon
                            fontSize={item.size ? item.size : 'small'}
                            style={item.iconStyle}
                        />
                    </div>
                    <div>{I18n.t(item.name || '')}</div>
                    {item.subName ? <div style={{ fontSize: 10, opacity: 0.6 }}>{item.subName}</div> : null}
                </ButtonBase>
            </div>
        ) : (
            <Tooltip
                key={key}
                title={I18n.t(item.name || '')}
                slotProps={{ popper: { sx: { pointerEvents: 'none' } } }}
            >
                <div>
                    <IconButton
                        color={item.selected ? 'primary' : undefined}
                        size="small"
                        key={key}
                        disabled={item.disabled}
                        onClick={() => this.onAction(item)}
                        style={{ height: full ? '100%' : undefined, color: item.color }}
                    >
                        <item.Icon
                            fontSize={(item.size ? item.size : 'small') as any}
                            style={item.iconStyle}
                        />
                    </IconButton>
                </div>
            </Tooltip>
        );
    }

    /**
     * The menu stays open after a click: aligning the width is done by clicking the same button again until
     * the widgets have the width that is wanted.
     */
    getItemMenu(item: MenuToolbarItem, key: number, full: boolean): React.JSX.Element {
        const open = (e: React.MouseEvent<HTMLButtonElement>): void => this.setState({ openedMenu: e.currentTarget });
        const name = I18n.t(item.name || '');

        return (
            <React.Fragment key={key}>
                {this.props.toolbarHeight !== 'veryNarrow' && full ? (
                    <div style={{ textAlign: 'center' }}>
                        <ButtonBase
                            onClick={open}
                            style={{
                                flexDirection: 'column',
                                minWidth: 60,
                                borderRadius: 4,
                                height: '100%',
                                justifyContent: 'start',
                            }}
                        >
                            <div>
                                <item.Icon fontSize="small" />
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center' }}>
                                {name}
                                <ArrowDropDownIcon fontSize="small" />
                            </div>
                        </ButtonBase>
                    </div>
                ) : (
                    <Tooltip
                        title={name}
                        slotProps={{ popper: { sx: { pointerEvents: 'none' } } }}
                    >
                        <IconButton
                            size="small"
                            onClick={open}
                        >
                            <item.Icon fontSize="small" />
                            <ArrowDropDownIcon
                                fontSize="small"
                                style={{ marginLeft: -4 }}
                            />
                        </IconButton>
                    </Tooltip>
                )}
                <Menu
                    open={!!this.state.openedMenu}
                    anchorEl={this.state.openedMenu}
                    onClose={() => this.setState({ openedMenu: null })}
                >
                    <div style={{ ...styles.toolbarCol, padding: '0 8px' }}>
                        {item.items.map((row, rowKey) => (
                            <div
                                key={rowKey}
                                style={styles.toolbarRow}
                            >
                                {row.map((subItem, subKey) => this.getItem(subItem, subKey, false))}
                            </div>
                        ))}
                    </div>
                </Menu>
            </React.Fragment>
        );
    }

    getItem(item: ToolbarItem, key: number, full?: boolean): null | React.JSX.Element {
        const { visProject } = store.getState();
        const view = visProject[this.props.selectedView];

        if (!item || item.hide) {
            return null;
        }

        let value = view && item.field ? view.settings[item.field] : null;
        if (item.field && value == null) {
            value = '';
        }

        if (item.type === 'select') {
            return this.getItemSelect(item, key, value as string);
        }

        if (item.type === 'multiselect') {
            return this.getItemMultiselect(item, key, value as string[]);
        }

        if (item.type === 'checkbox') {
            return this.getItemCheckbox(item, key, value as boolean);
        }

        if (item.type === 'icon-button') {
            return this.getItemIconButton(item, key, !!full);
        }

        if (item.type === 'menu') {
            return this.getItemMenu(item, key, !!full);
        }

        if (item.type === 'text') {
            return (
                <span
                    key={key}
                    style={styles.text}
                >{`${I18n.t(item.text)}:`}</span>
            );
        }

        if (item.type === 'button') {
            return (
                <Button
                    key={key}
                    variant="outlined"
                    onClick={() => this.onAction(item)}
                    size="small"
                    style={styles.button}
                >
                    {I18n.t(item.name || '')}
                </Button>
            );
        }

        if (item.type === 'divider') {
            return (
                <Divider
                    key={key}
                    orientation="vertical"
                    flexItem
                    style={{ margin: '0px 10px' }}
                />
            );
        }

        return (
            <TextField
                variant="standard"
                key={key}
                value={value}
                type={item.type}
                onChange={e => this.onAction(item, e.target.value)}
                slotProps={{ inputLabel: { shrink: true } }}
                label={this.props.toolbarHeight !== 'veryNarrow' ? I18n.t(item.name || '') : null}
                style={styles.textInput}
            />
        );
    }

    render(): React.JSX.Element | React.JSX.Element[] {
        let items = this.props.group.items;
        const name = this.props.group.name;
        const doNotTranslateName = this.props.group.doNotTranslateName;

        // flatten buttons
        if (this.props.toolbarHeight === 'veryNarrow') {
            const _items: ToolbarItem[] = [];
            items.forEach(item => {
                if (Array.isArray(item)) {
                    item.forEach(_item => {
                        if (Array.isArray(_item)) {
                            _item.forEach(__item => _items.push(__item));
                        } else {
                            _items.push(_item);
                        }
                    });
                } else if (item) {
                    _items.push(item);
                }
            });
            items = _items;
        }

        const div = (
            <div
                style={{ ...styles.toolbarBlock(this.props.theme), borderRightWidth: this.props.last ? 0 : undefined }}
            >
                <div style={styles.toolbarItems}>
                    {items.map((item, key) => {
                        if (Array.isArray(item)) {
                            return (
                                <div
                                    key={key}
                                    style={styles.toolbarCol}
                                >
                                    {(item as ToolbarItem[][]).map((subItem, subKey) => (
                                        <div
                                            key={subKey}
                                            style={styles.toolbarRow}
                                        >
                                            {subItem.map((subItem2, subKey2) => this.getItem(subItem2, subKey2, false))}
                                        </div>
                                    ))}
                                </div>
                            );
                        }
                        return item ? this.getItem(item, key, true) : null;
                    })}
                </div>
                {this.props.toolbarHeight === 'full' ? (
                    <div style={styles.toolbarLabel}>
                        <span>{typeof name === 'string' ? (doNotTranslateName ? name : I18n.t(name)) : name}</span>
                    </div>
                ) : null}
            </div>
        );

        if (this.props.group.compact) {
            const title = I18n.t(this.props.group.compact.tooltip);
            const icon = this.props.group.compact.icon || <MenuIcon fontSize="small" />;
            const toggle = (e: React.MouseEvent<HTMLButtonElement>): void =>
                this.setState({ opened: this.state.opened ? null : e.currentTarget });

            return [
                // a group of its own in the row, so it is set off from the others like one
                <div
                    key="icon"
                    style={{
                        ...styles.toolbarBlock(this.props.theme),
                        borderRightWidth: this.props.last ? 0 : undefined,
                        justifyContent: 'center',
                    }}
                >
                    {this.props.toolbarHeight === 'veryNarrow' ? (
                        <Tooltip
                            title={title}
                            slotProps={{ popper: { sx: { pointerEvents: 'none' } } }}
                        >
                            <IconButton
                                size="small"
                                onClick={toggle}
                            >
                                {icon}
                            </IconButton>
                        </Tooltip>
                    ) : (
                        // looks like the buttons of the other groups, with the arrow saying that it opens
                        <ButtonBase
                            onClick={toggle}
                            style={{ flexDirection: 'column', minWidth: 60, borderRadius: 4, padding: '0 4px' }}
                        >
                            <div>{icon}</div>
                            <div style={{ display: 'flex', alignItems: 'center' }}>
                                {title}
                                <ArrowDropDownIcon fontSize="small" />
                            </div>
                        </ButtonBase>
                    )}
                </div>,
                <Menu
                    key="menu"
                    onClose={() => this.closeMenu()}
                    open={!!this.state.opened}
                    anchorEl={this.state.opened}
                    sx={{
                        '& .MuiList-root': {
                            border: '2px solid grey',
                            borderRadius: 4,
                        },
                    }}
                >
                    {div}
                </Menu>,
            ];
        }

        return div;
    }
}

export default ToolbarItems;
