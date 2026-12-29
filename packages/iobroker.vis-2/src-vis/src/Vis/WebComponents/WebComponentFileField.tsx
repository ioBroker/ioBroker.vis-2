/**
 * The field of a `file` setting: a text field with a button that opens the file dialog, in the attributes panel of
 * the editor and in the forms vis-2 renders for a component. A file can be uploaded in the dialog, but not deleted.
 */
import React, { useState } from 'react';

import { Button, IconButton, TextField } from '@mui/material';
import { Clear as ClearIcon } from '@mui/icons-material';

import { I18n, SelectFile, type Connection, type IobTheme } from '@iobroker/gui-components';
import type { WebComponentSetting } from '@iobroker/web-components';

import { getFileDialogScope, toStoredFile } from './webComponentFile';

export interface WebComponentFileFieldProps {
    /** The setting as the manifest describes it */
    setting: WebComponentSetting;
    /** The value as vis-2 holds it */
    value: unknown;
    /** The folder of the project, e.g. `vis-2.0/main`; the forms of the components know none */
    projectPath?: string;
    socket: Connection;
    theme: IobTheme;
    /** The label in the field; the attributes panel shows its own */
    label?: string;
    /** A help text below the field */
    help?: string;
    disabled?: boolean;
    onChange: (value: string) => void;
}

export default function WebComponentFileField(props: WebComponentFileFieldProps): React.JSX.Element {
    const { setting, projectPath, disabled, onChange } = props;
    const [dialog, setDialog] = useState(false);
    const value = typeof props.value === 'string' ? props.value : '';

    return (
        <>
            <TextField
                variant="standard"
                fullWidth
                label={props.label}
                helperText={props.help}
                disabled={disabled}
                value={value}
                onChange={e => onChange(e.target.value)}
                slotProps={{
                    htmlInput: { readOnly: !!setting.disableEdit },
                    input: {
                        endAdornment: (
                            <>
                                {value && !disabled ? (
                                    <IconButton
                                        size="small"
                                        tabIndex={-1}
                                        title={I18n.t('Clear')}
                                        onClick={() => onChange('')}
                                    >
                                        <ClearIcon fontSize="small" />
                                    </IconButton>
                                ) : null}
                                <Button
                                    size="small"
                                    style={{ minWidth: 30 }}
                                    disabled={disabled}
                                    onClick={() => setDialog(true)}
                                >
                                    ...
                                </Button>
                            </>
                        ),
                    },
                }}
            />
            {dialog ? (
                <SelectFile
                    imagePrefix="../"
                    theme={props.theme}
                    socket={props.socket}
                    {...getFileDialogScope(value, setting.limitPath, projectPath)}
                    filterFiles={setting.filterFiles}
                    allowUpload
                    allowCreateFolder
                    allowView
                    showToolbar
                    onOk={selected => {
                        const file = Array.isArray(selected) ? selected[0] : selected;
                        if (file) {
                            onChange(toStoredFile(file, projectPath));
                        }
                    }}
                    onClose={() => setDialog(false)}
                />
            ) : null}
        </>
    );
}
