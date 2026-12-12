import React from 'react';
import {
    Add as AddIcon,
    AutoAwesome as WizardIcon,
    Edit as EditIcon,
    FileCopy as FileCopyIcon,
} from '@mui/icons-material';

import { Button, TextField } from '@mui/material';

import { IconTrash, I18n } from '@iobroker/gui-components';

import { store } from '@/Store';
import { deepClone } from '@/Utilities/utils';
import { useFocus } from '@/Utils';
import IODialog from '@/Components/IODialog';
import { getNewViewSettings } from '@/Vis/visGridLayout';
import type { Project } from '@iobroker/types-vis-2';
import { insertView } from '@/Utilities/viewTransfer';
import { renameViewInProject } from '@/Utilities/viewRename';

interface ViewDialogProps {
    changeProject: (project: Project) => Promise<void>;
    changeView: (viewName: string) => Promise<void>;
    dialog: string;
    /** Name of view */
    dialogName: string;
    dialogView?: string;
    dialogCallback?: { cb: (dialogName: string) => void } | null;
    selectedView: string;
    closeDialog: () => void;
    setDialogName: (dialogName: string) => void;
    setDialogView: (view?: string) => void;
    dialogParentId?: string;
    noTranslation: boolean;
    setDialogParentId: (parentId?: string) => void;
    /** Leave the naming of a single view and let the wizard build the pages out of the devices instead */
    onWizard?: () => void;
}

const ViewDialog = (props: ViewDialogProps): React.JSX.Element | null => {
    const inputField = useFocus(!!props.dialog && props.dialog !== 'delete', props.dialog === 'add');

    const deleteView = async (): Promise<void> => {
        const view = props.dialogView || props.selectedView;
        const project = deepClone(store.getState().visProject);
        delete project[view];
        await props.changeView(Object.keys(project).filter(foundView => !foundView.startsWith('__'))[0]);
        await props.changeProject(project);
        props.closeDialog(); // close dialog
    };

    const addView = async (): Promise<void> => {
        const project: Project = deepClone(store.getState().visProject);
        project[props.dialogName.trim()] = {
            name: props.dialogName,
            parentId: props.dialogParentId,
            // a new view uses the grid layout with sections
            settings: getNewViewSettings(),
            widgets: {},
            activeWidgets: [],
            filterList: [],
            rerender: false,
        };
        await props.changeProject(project);
        await props.changeView(props.dialogName.trim());
        props.closeDialog(); // close dialog
        props.dialogCallback?.cb(props.dialogName.trim());
    };

    const renameView = async (): Promise<void> => {
        const oldViewName = props.dialogView || props.selectedView;
        const newViewName = props.dialogName.trim();
        const project = deepClone(store.getState().visProject);
        if (!renameViewInProject(project, oldViewName, newViewName)) {
            return;
        }

        // Both start in the same tick, so the project and the selected view change in ONE render. The render after
        // the project alone still had the old name as the selected view, which is not in the project any more: the
        // editor dropped its whole tree for that, and the engine mounted anew loaded every object and widget set
        // again - long enough on a big installation to look as if the editor never finished loading.
        await Promise.all([props.changeProject(project), props.changeView(newViewName)]);
        props.closeDialog();
        props.dialogCallback?.cb(newViewName);
    };

    const copyView = async (): Promise<void> => {
        const view = props.dialogView || props.selectedView;
        const newView = props.dialogName.trim();
        const project = deepClone(store.getState().visProject);
        // the copy gets widgets of its own, and stays in the folder of the view
        insertView(project, newView, project[view], project[view].parentId);

        await props.changeProject(project);
        await props.changeView(newView);
        props.closeDialog();
        props.dialogCallback?.cb(newView);
    };

    const dialogTitles: Record<string, string> = {
        delete: I18n.t('Do you want to delete view "%s"?', props.dialogView || props.selectedView),
        copy: I18n.t('Copy view "%s"', props.dialogView || props.selectedView),
        rename: I18n.t('Rename view "%s"', props.dialogView || props.selectedView),
        add: I18n.t('Add view'),
    };

    const dialogButtons: Record<string, string> = {
        delete: I18n.t('Delete'),
        copy: I18n.t('Create copy'),
        rename: I18n.t('Rename'),
        add: I18n.t('Add'),
    };

    const dialogActions: Record<string, () => Promise<void>> = {
        delete: deleteView,
        copy: copyView,
        rename: renameView,
        add: addView,
    };

    const dialogInputs: Record<string, string> = {
        copy: I18n.t('Name of copy'),
        rename: I18n.t('New name'),
        add: I18n.t('Name'),
    };

    const dialogIcons: Record<string, unknown> = {
        delete: IconTrash,
        copy: FileCopyIcon,
        rename: EditIcon,
        add: AddIcon,
    };

    const DialogIcon = dialogIcons[props.dialog];

    let dialogDisabled = false;
    if (props.dialog !== 'delete') {
        if (!props.dialogName || store.getState().visProject[props.dialogName.trim()]) {
            dialogDisabled = true;
        }
    }

    if (!props.dialog) {
        return null;
    }

    return (
        <IODialog
            title={dialogTitles[props.dialog]}
            noTranslation={props.noTranslation}
            actionTitle={dialogButtons[props.dialog]}
            onClose={() => {
                props.closeDialog();
                props.setDialogView(undefined);
                props.setDialogParentId(undefined);
            }}
            ActionIcon={DialogIcon || null}
            action={dialogActions[props.dialog]}
            actionColor={props.dialog === 'delete' ? 'secondary' : 'primary'}
            actionDisabled={dialogDisabled}
            dialogActions={
                props.dialog === 'add' && props.onWizard ? (
                    <Button
                        variant="outlined"
                        color="primary"
                        startIcon={<WizardIcon />}
                        onClick={() => {
                            props.closeDialog();
                            props.onWizard!();
                        }}
                    >
                        {I18n.t('From devices...')}
                    </Button>
                ) : null
            }
        >
            {props.dialog === 'delete' ? null : (
                <TextField
                    inputRef={inputField}
                    variant="standard"
                    label={dialogInputs[props.dialog]}
                    fullWidth
                    value={props.dialogName}
                    onChange={e => props.setDialogName(e.target.value)}
                />
            )}
        </IODialog>
    );
};

export default ViewDialog;
