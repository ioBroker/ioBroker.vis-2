import React, { useState } from 'react';
import { CircularProgress, TextField, Typography } from '@mui/material';

import { IconUpload, I18n, Confirm as ConfirmDialog, type Connection } from '@iobroker/gui-components';

import type Editor from '@/Editor';
import UploadFile from '../../Components/UploadFile';
import IODialog from '../../Components/IODialog';
import { describeTransferProblem, hostAnswerError } from './projectTransfer';

/**
 * How long the dialog waits for the answer of the server before it gives up by itself.
 *
 * The pure web sockets of web 10 answer a request that takes too long with 'timeout' on their own, after 30
 * seconds - or, from `@iobroker/ws-server` 4.6.0 on, as long as the server reports that it is still unpacking, up to
 * 10 minutes. The dialog must not cut that short: its own 60 seconds ended the import of a large project with an
 * error while the server was still writing it. This is only the last resort for a socket that never answers, like
 * the socket.io of older web adapters.
 */
const IMPORT_TIMEOUT = 11 * 60_000;

export const getLiveHost = async (socket: Connection): Promise<string | null> => {
    const res = await socket.getObjectViewSystem('host', 'system.host.', 'system.host.\u9999');
    const hosts = Object.keys(res).map(id => `${id}.alive`);
    if (!hosts.length) {
        return null;
    }
    const states = await socket.getForeignStates(hosts);
    for (const h in states) {
        if (states[h]?.val) {
            return h.substring(0, h.length - '.alive'.length);
        }
    }

    return null;
};

interface ImportProjectDialogProps {
    onClose: (isYes?: boolean, projectName?: string) => void;
    projectName: string;
    refreshProjects: Editor['refreshProjects'];
    socket: Connection;
    loadProject: Editor['loadProject'];
    adapterName: string;
    instance: number;
    openNewProjectOnCreate?: boolean;
    projects: string[];
}

/** Shown in the button "Import" while the server unpacks the project */
const ImportProgressIcon = (): React.JSX.Element => (
    <CircularProgress
        size={18}
        color="inherit"
    />
);

const ImportProjectDialog: React.FC<ImportProjectDialogProps> = props => {
    const [projectName, setProjectName] = useState('');
    const [projectData, setProjectData] = useState<string | null>(null);
    const [showConfirmation, setShowConfirmation] = useState(false);
    const [askOpenProject, setAskOpenProject] = useState(false);
    const [working, setWorking] = useState(false);

    const importProject = (): void => {
        if (props.projects.includes(projectName) && !showConfirmation) {
            setShowConfirmation(true);
            return;
        }

        setWorking(true);

        void getLiveHost(props.socket).then(host => {
            if (!host) {
                window.alert(I18n.t('No live hosts found!'));
                setWorking(false);
                return;
            }

            let timeout: ReturnType<typeof setTimeout> | null = setTimeout(() => {
                timeout = null;
                setWorking(false);
                window.alert(I18n.t('Cannot upload project: %s', describeTransferProblem('timeout', I18n.t)));
            }, IMPORT_TIMEOUT);

            props.socket.getRawSocket().emit(
                'sendToHost',
                host,
                'writeDirAsZip',
                {
                    id: `${props.adapterName}.${props.instance}`,
                    name: projectName || 'main',
                    data: projectData?.split(',')[1] || '',
                },
                // the host answers with an object, the socket itself with 'timeout' or 'disconnected' (#760)
                async (result: { error?: string } | string) => {
                    setWorking(false);
                    timeout && clearTimeout(timeout);
                    timeout = null;

                    const problem = hostAnswerError(result);
                    if (problem) {
                        window.alert(I18n.t('Cannot upload project: %s', describeTransferProblem(problem, I18n.t)));
                    } else if (props.projectName !== projectName || props.openNewProjectOnCreate) {
                        if (props.openNewProjectOnCreate) {
                            props.onClose(true, projectName); // open the new project immediately
                        } else {
                            await props.refreshProjects(false);
                            setAskOpenProject(true);
                        }
                    } else {
                        await props.refreshProjects(true);
                        props.onClose(true, projectName);
                    }
                },
            );
        });

        return;
    };

    const confirmDialog = showConfirmation ? (
        <ConfirmDialog
            title={I18n.t('Project already exists.')}
            text={I18n.t('Do you want to overwrite it?')}
            ok={I18n.t('Overwrite')}
            cancel={I18n.t('Cancel')}
            onClose={isYes => {
                setShowConfirmation(false);
                isYes && importProject();
            }}
        />
    ) : null;

    const askOpenDialog = askOpenProject ? (
        <ConfirmDialog
            title={I18n.t('Project "%s" was successfully imported', projectName)}
            text={I18n.t('Open it?', projectName)}
            ok={I18n.t('Open')}
            cancel={I18n.t('Ignore')}
            onClose={isYes => {
                setAskOpenProject(false);
                if (isYes) {
                    void props.loadProject(projectName);
                }
                props.onClose(isYes, projectName);
            }}
        />
    ) : null;

    return (
        <IODialog
            title="Import project"
            onClose={() => props.onClose()}
            maxWidth="sm"
            fullWidth
            actionNoClose
            action={importProject}
            actionTitle="Import"
            ActionIcon={working ? ImportProgressIcon : IconUpload}
            actionDisabled={!projectName?.length || !projectData || working}
            closeDisabled={working}
        >
            <UploadFile
                disabled={working}
                busy={
                    working ? (
                        <>
                            <Typography align="center">{I18n.t('Importing project ...')}</Typography>
                            <Typography
                                variant="caption"
                                sx={{ color: 'text.secondary' }}
                                align="center"
                            >
                                {I18n.t('This can take a while')}
                            </Typography>
                        </>
                    ) : null
                }
                onUpload={(name, data) => {
                    if (name.match(/^\d\d\d\d-\d\d-\d\d-/)) {
                        setProjectName(name.substring(11).replace(/\.zip$/i, ''));
                    } else {
                        setProjectName(name.replace(/\.zip$/i, ''));
                    }
                    setProjectData(data as string);
                }}
                accept={{
                    'application/zip': ['.zip'],
                }}
            />
            <TextField
                variant="standard"
                fullWidth
                sx={{ mt: 2 }}
                disabled={working}
                label={I18n.t('Project name')}
                helperText={props.projects.includes(projectName) ? I18n.t('Project already exists') : ''}
                error={props.projects.includes(projectName)}
                value={projectName}
                onChange={e => setProjectName(e.target.value.replace(/[^\da-zA-Z\-_.]/g, ''))}
            />
            {confirmDialog}
            {askOpenDialog}
        </IODialog>
    );
};

export default ImportProjectDialog;
