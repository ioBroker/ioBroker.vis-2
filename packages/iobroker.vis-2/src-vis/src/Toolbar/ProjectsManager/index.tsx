import React, { useEffect, useState } from 'react';
import {
    AppBar,
    Button,
    IconButton,
    Tooltip,
    Menu,
    MenuItem,
    Checkbox,
    Divider,
    CircularProgress,
    type PopoverProps,
} from '@mui/material';

import type JQuery from 'jquery';

import {
    Add as AddIcon,
    Edit as EditIcon,
    FileCopy as IconDocument,
    Person as PermissionsIcon,
} from '@mui/icons-material';
import { BiExport } from 'react-icons/bi';

import { IconUpload, IconTrash, I18n, type ThemeType, type Connection } from '@iobroker/gui-components';

import type Editor from '@/Editor';
import type { VisTheme } from '@iobroker/types-vis-2';
import { downloadBlob } from '@/Utilities/downloadFile';
import IODialog from '../../Components/IODialog';
import ImportProjectDialog, { getLiveHost } from './ImportProjectDialog';
import { base64ToBlob, describeTransferProblem, hostAnswerError, textOf } from './projectTransfer';
import ProjectDialog from './ProjectDialog';
import PermissionsDialog from './PermissionsDialog';

declare global {
    interface Window {
        $: JQuery;
    }
}

const styles: Record<string, React.CSSProperties> = {
    projectBlock: {
        display: 'flex',
        alignItems: 'center',
    },
    projectButton: {
        justifyContent: 'left',
        textTransform: 'none',
    },
    viewManageButtonActions: {
        textAlign: 'right',
        width: 220,
    },
    dialog: {
        minWidth: 400,
        minHeight: 300,
    },
    topBar: {
        flexDirection: 'row',
        borderRadius: 4,
        marginBottom: 12,
    },
    button: {
        margin: 4,
    },
    blink: {
        animation: 'my-vis-blink 3s infinite',
    },
};

interface ProjectsManagerProps {
    addProject: Editor['addProject'];
    loadProject: Editor['loadProject'];
    onClose: () => void;
    projects: string[];
    projectName: string;
    refreshProjects: Editor['refreshProjects'];
    socket: Connection;
    themeType: ThemeType;
    theme: VisTheme;
    adapterName: string;
    instance: number;
    selectedView: string;
    changeProject: Editor['changeProject'];
    deleteProject: Editor['deleteProject'];
    renameProject: Editor['renameProject'];
}

const ProjectsManager: React.FC<ProjectsManagerProps> = props => {
    const [dialog, setDialog] = useState<'add' | 'rename' | 'delete' | null>(null);
    const [dialogName, setDialogName] = useState<string>('');
    const [dialogProject, setDialogProject] = useState<string | null>(null);
    const [showExportDialog, setShowExportDialog] = useState<string | false | null>(null);
    const [exportWithoutImages, setExportWithoutImages] = useState(false);
    const [showPermissionsDialog, setShowPermissionsDialog] = useState(false);
    const [anchorEl, setAnchorEl] = useState<PopoverProps['anchorEl']>(null);
    const [working, setWorking] = useState<string | boolean>(false);

    const [importDialog, setImportDialog] = useState(false);

    // The list the editor holds was read when it started. Since then a project may have been added, renamed or
    // deleted in another browser, by another user or by a script, so the dialog reads it again every time it opens
    const { refreshProjects } = props;
    useEffect(() => {
        void refreshProjects();
    }, [refreshProjects]);

    if (!props.projects) {
        return null;
    }

    const showDialog = (type: 'add' | 'rename' | 'delete', project?: string): void => {
        project ||= props.selectedView;

        const dialogDefaultName = {
            add: 'New project',
            rename: project,
            delete: '',
        };

        setDialog(type);
        setDialogProject(project);
        setDialogName(dialogDefaultName[type]);
    };

    /**
     * The name of the downloaded file. The import proposes the project name from it, so the export without images
     * gets the same one
     *
     * @param projectName the project
     */
    const exportFileName = (projectName: string | false | null): string => {
        const d = new Date();
        const month = String(d.getMonth() + 1).padStart(2, '0');
        const day = String(d.getDate()).padStart(2, '0');
        return `${d.getFullYear()}-${month}-${day}-${projectName || 'main'}.zip`;
    };

    /**
     * Export the project without its pictures: the editor reads the other files itself and packs them, the host is
     * not asked. The archive stays small however many pictures the project has
     *
     * @param projectName the project
     * @param isAnonymize anonymize the views as the export through the host does
     */
    const exportProjectWithoutImages = async (
        projectName: string | false | null,
        isAnonymize?: boolean,
    ): Promise<void> => {
        setWorking(projectName || false);
        try {
            // JSZip is loaded only when somebody exports like this
            const { packProjectWithoutImages } = await import('./projectZip');
            const zip = await packProjectWithoutImages(
                props.socket,
                `${props.adapterName}.${props.instance}`,
                projectName || 'main',
                !!isAnonymize,
            );
            downloadBlob(new Blob([zip], { type: 'application/zip' }), exportFileName(projectName));
        } catch (e) {
            window.alert(
                I18n.t('Cannot export project: %s', describeTransferProblem(textOf(e) || 'no answer', I18n.t)),
            );
        } finally {
            setWorking(false);
        }
    };

    const exportProject = async (projectName: string | false | null, isAnonymize?: boolean): Promise<void> => {
        if (exportWithoutImages) {
            await exportProjectWithoutImages(projectName, isAnonymize);
            return;
        }
        setWorking(projectName || false);
        const host = await getLiveHost(props.socket);

        if (!host) {
            setWorking(false);
            window.alert(I18n.t('No live hosts found!'));
            return;
        }

        // to do find active host
        props.socket.getRawSocket().emit(
            'sendToHost',
            host,
            'readDirAsZip',
            {
                id: `${props.adapterName}.${props.instance}`,
                name: projectName || 'main',
                options: {
                    settings: isAnonymize,
                },
            },
            // the host answers with an object, the socket itself with 'timeout' or 'disconnected' (#760)
            (answer: { error?: string; data?: string } | string) => {
                setWorking(false);
                const problem = hostAnswerError(answer);
                const data = typeof answer === 'object' ? answer?.data : undefined;
                if (problem || !data) {
                    window.alert(
                        I18n.t('Cannot export project: %s', describeTransferProblem(problem || 'no answer', I18n.t)),
                    );
                    return;
                }
                downloadBlob(base64ToBlob(data, 'application/zip'), exportFileName(projectName));
            },
        );
    };

    const exportDialog = (
        <Menu
            onClose={() => setShowExportDialog(false)}
            open={!!showExportDialog}
            anchorEl={anchorEl}
        >
            <Tooltip
                title={I18n.t('export_without_images_tooltip')}
                placement="right"
            >
                <MenuItem onClick={() => setExportWithoutImages(!exportWithoutImages)}>
                    <Checkbox
                        size="small"
                        checked={exportWithoutImages}
                        tabIndex={-1}
                        disableRipple
                        sx={{ p: 0, mr: 1 }}
                    />
                    {I18n.t('export_without_images')}
                </MenuItem>
            </Tooltip>
            <Divider />
            <MenuItem
                onClick={async () => {
                    setAnchorEl(null);
                    setShowExportDialog(null);
                    await exportProject(showExportDialog);
                }}
            >
                {I18n.t('normal')}
            </MenuItem>
            <MenuItem
                onClick={async () => {
                    setAnchorEl(null);
                    setShowExportDialog(null);
                    await exportProject(showExportDialog, true);
                }}
            >
                {I18n.t('anonymize')}
            </MenuItem>
        </Menu>
    );

    return (
        <IODialog
            onClose={props.onClose}
            title="Manage projects"
            closeTitle="Close"
            closeDisabled={!props.projects.length || !!working}
        >
            <style>
                {` 
@keyframes my-vis-blink {
    0% {
        background-color: ${props.theme.palette.primary.light};
    }
    50% {
        background-color: ${props.theme.palette.secondary.main};
    }
}         
            `}
            </style>
            <div style={styles.dialog}>
                <AppBar
                    position="static"
                    style={styles.topBar}
                >
                    <Tooltip
                        title={I18n.t('Add')}
                        // size="small"
                        slotProps={{ popper: { sx: { pointerEvents: 'none' } } }}
                    >
                        <IconButton
                            onClick={() => showDialog('add')}
                            size="small"
                            style={{ ...styles.button, ...(!props.projects.length ? styles.blink : undefined) }}
                        >
                            <AddIcon />
                        </IconButton>
                    </Tooltip>
                    <Tooltip
                        title={I18n.t('Import')}
                        slotProps={{ popper: { sx: { pointerEvents: 'none' } } }}
                    >
                        <IconButton
                            onClick={() => setImportDialog(true)}
                            size="small"
                            style={{ ...styles.button, width: 34 }}
                        >
                            <IconUpload fontSize="inherit" />
                        </IconButton>
                    </Tooltip>
                </AppBar>
                {props.projects
                    .sort((projName1, projName2) => projName1.toLowerCase().localeCompare(projName2))
                    .map((projectName, key) => (
                        <div
                            key={key}
                            style={styles.projectBlock}
                        >
                            <Button
                                fullWidth
                                style={styles.projectButton}
                                color={projectName === props.projectName ? 'primary' : 'grey'}
                                onClick={() => (window.location.href = `?${projectName}`)}
                                startIcon={<IconDocument />}
                            >
                                {projectName}
                            </Button>
                            <span style={styles.viewManageButtonActions}>
                                <Tooltip
                                    title={I18n.t('Permissions')}
                                    slotProps={{ popper: { sx: { pointerEvents: 'none' } } }}
                                >
                                    {working === projectName ? (
                                        <CircularProgress size={22} />
                                    ) : (
                                        <IconButton
                                            onClick={event => {
                                                setAnchorEl(event.currentTarget);
                                                // TODO ensure correct project is opened
                                                if (props.projectName !== projectName) {
                                                    void props.loadProject(projectName);
                                                }
                                                setShowPermissionsDialog(!!projectName);
                                            }}
                                            size="small"
                                        >
                                            <PermissionsIcon fontSize="medium" />
                                        </IconButton>
                                    )}
                                </Tooltip>
                                <Tooltip
                                    title={I18n.t('Export')}
                                    slotProps={{ popper: { sx: { pointerEvents: 'none' } } }}
                                >
                                    {working === projectName ? (
                                        <CircularProgress size={22} />
                                    ) : (
                                        <IconButton
                                            onClick={event => {
                                                setAnchorEl(event.currentTarget);
                                                setShowExportDialog(projectName);
                                            }}
                                            size="small"
                                        >
                                            <BiExport fontSize="medium" />
                                        </IconButton>
                                    )}
                                </Tooltip>
                                <Tooltip
                                    title={I18n.t('Edit')}
                                    slotProps={{ popper: { sx: { pointerEvents: 'none' } } }}
                                >
                                    <span>
                                        <IconButton
                                            size="small"
                                            onClick={() => showDialog('rename', projectName)}
                                            disabled={!!working}
                                        >
                                            <EditIcon />
                                        </IconButton>
                                    </span>
                                </Tooltip>
                                <Tooltip
                                    title={I18n.t('Delete')}
                                    onClick={() => showDialog('delete', projectName)}
                                    slotProps={{ popper: { sx: { pointerEvents: 'none' } } }}
                                >
                                    <span>
                                        <IconButton
                                            size="small"
                                            disabled={!!working}
                                        >
                                            <IconTrash />
                                        </IconButton>
                                    </span>
                                </Tooltip>
                            </span>
                        </div>
                    ))}
            </div>
            {exportDialog}
            {dialog ? (
                <ProjectDialog
                    dialog={dialog}
                    dialogProject={dialogProject || undefined}
                    dialogName={dialogName}
                    closeDialog={() => setDialog(null)}
                    setDialogProject={setDialogProject}
                    setDialogName={setDialogName}
                    addProject={props.addProject}
                    deleteProject={props.deleteProject}
                    projects={props.projects}
                    renameProject={props.renameProject}
                />
            ) : null}
            {showPermissionsDialog ? (
                <PermissionsDialog
                    socket={props.socket}
                    changeProject={props.changeProject}
                    onClose={() => setShowPermissionsDialog(false)}
                    // loadProject={props.loadProject}
                />
            ) : null}
            {importDialog ? (
                <ImportProjectDialog
                    projects={props.projects}
                    onClose={(created, newProjectName) => {
                        setImportDialog(false);
                        if (created && props.projectName !== newProjectName) {
                            window.location.href = `?${newProjectName}`;
                        } else if (created) {
                            props.onClose();
                        }
                    }}
                    projectName={props.projectName}
                    socket={props.socket}
                    refreshProjects={props.refreshProjects}
                    loadProject={props.loadProject}
                    adapterName={props.adapterName}
                    instance={props.instance}
                    openNewProjectOnCreate
                />
            ) : null}
        </IODialog>
    );
};

export default ProjectsManager;
