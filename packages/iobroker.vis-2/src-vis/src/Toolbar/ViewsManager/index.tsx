import React, { useEffect, useRef, useState } from 'react';

import { DndContext, MouseSensor, TouchSensor, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';

import { AppBar, IconButton, InputAdornment, TextField, Tooltip } from '@mui/material';

import {
    Add as AddIcon,
    Clear as ClearIcon,
    CreateNewFolder as CreateNewFolderIcon,
    Search as SearchIcon,
    Visibility as VisibilityIcon,
    VisibilityOff as VisibilityOffIcon,
} from '@mui/icons-material';

import { IconUpload, I18n, type ThemeName, type ThemeType } from '@iobroker/gui-components';

import type Editor from '@/Editor';
import type { VisTheme } from '@iobroker/types-vis-2';
import IODialog from '../../Components/IODialog';
import Folder from './Folder';
import Root from './Root';
import View from './View';
import ExportDialog from './ExportDialog';
import ImportDialog from './ImportDialog';
import FolderDialog from './FolderDialog';
import { DndPreview } from '../../Utils';
import { store } from '../../Store';
import type { ViewsDragData, ViewsDropData } from './viewsDnd';
import { searchViews } from './viewsSearch';
import { deepClone, hasViewAccess, safeParseLS } from '../../Utilities/utils';

const styles: Record<string, any> = {
    dialog: {
        minWidth: 400,
        minHeight: 300,
    },
    topBar: {
        flexDirection: 'row',
        borderRadius: 4,
        marginBottom: 12,
        alignItems: 'center',
        // stays in reach when a long list is scrolled
        top: 0,
    },
    search: {
        flex: 1,
        minWidth: 150,
        margin: '0 8px',
    },
    noViewsFound: {
        opacity: 0.6,
        textAlign: 'center',
    },
    folderContainer: {
        clear: 'right',
        '& $viewManageButtonActions': {
            visibility: 'hidden',
        },
        '&:hover $viewManageButtonActions': {
            visibility: 'initial',
        },
    },
    viewContainer: {
        clear: 'right',
        '& $viewManageButtonActions': {
            visibility: 'hidden',
        },
        '&:hover $viewManageButtonActions': {
            visibility: 'initial',
        },
    },
};

interface ViewsManagerProps {
    changeProject: Editor['changeProject'];
    changeView: Editor['changeView'];
    name?: string;
    onClose: () => void;
    showDialog: (
        type: 'add' | 'rename' | 'delete' | 'copy',
        view?: string | null,
        parentId?: string | null,
        cb?: (dialogName: string) => void,
    ) => void;
    themeName: ThemeName;
    themeType: ThemeType;
    theme: VisTheme;
    toggleView: Editor['toggleView'];
    editMode: boolean;
    selectedView: string;
}

const ViewsManager: React.FC<ViewsManagerProps> = props => {
    const [exportDialog, setExportDialog] = useState<string | false>(false);
    const [importDialog, setImportDialog] = useState<string | false>(false);

    const [folderDialog, setFolderDialog] = useState<'add' | 'rename' | 'delete' | null>(null);
    const [folderDialogName, setFolderDialogName] = useState('');
    const [folderDialogId, setFolderDialogId] = useState<string | null>(null);
    const [folderDialogParentId, setFolderDialogParentId] = useState<string | null>(null);
    const [isDragging, setIsDragging] = useState('');
    const [isOverRoot, setIsOverRoot] = useState(false);

    const [search, setSearch] = useState('');
    // the dialog is centered, so it would jump with every typed letter if the list got shorter
    const [listHeight, setListHeight] = useState(0);
    const listRef = useRef<HTMLDivElement>(null);

    const changeSearch = (text: string): void => {
        if (!text) {
            setListHeight(0);
        } else if (!search) {
            setListHeight(listRef.current?.offsetHeight || 0);
        }
        setSearch(text);
        // the matches are at the top, even if the list was scrolled down
        listRef.current?.closest('.MuiDialogContent-root')?.scrollTo({ top: 0 });
    };

    const [foldersCollapsed, setFoldersCollapsed] = useState<string[]>([]);
    useEffect(() => {
        const stored = safeParseLS<string[] | null>('ViewsManager.foldersCollapsed', null);
        if (stored) {
            setFoldersCollapsed(stored);
        }
    }, []);

    const { visProject, activeUser } = store.getState();

    const moveFolder = (id: string, parentId: string): void => {
        const project = deepClone(visProject);
        const folder = project.___settings.folders?.find(f => f.id === id);
        if (folder) {
            folder.parentId = parentId;
        }
        void props.changeProject(project);
    };

    const moveView = (name: string, parentId: string): void => {
        const project = deepClone(visProject);
        project[name].parentId = parentId;
        void props.changeProject(project);
    };

    const sensors = useSensors(
        // a few pixels of movement tell a drag from a click on the icon
        useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
        // on a touch screen a short hold does, so that a swipe still scrolls the list
        useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 5 } }),
    );

    /**
     * Where a dragged view or folder ends up.
     *
     * With react-dnd this was spread over the tree: every drop target returned a folder, and every drag source
     * picked that result up again in its own `end` handler. dnd-kit reports the pair to the context, so both
     * moves are made here.
     */
    const onDragEnd = (event: DragEndEvent): void => {
        const item = event.active.data.current as ViewsDragData | undefined;
        const target = event.over?.data.current as ViewsDropData | undefined;
        if (!item || target?.kind !== 'viewsTarget') {
            return;
        }
        // the root of the tree has no folder, and `null` as a parent is what puts an item there
        const parentId = target.folder ? target.folder.id : (null as unknown as string);

        if (item.kind === 'view') {
            moveView(item.name, parentId);
        } else {
            moveFolder(item.folder.id, parentId);
        }
    };

    const found = searchViews(visProject, search);

    const renderViews = (parentId?: string): React.JSX.Element[] =>
        Object.keys(visProject)
            .filter(name => !name.startsWith('___'))
            .filter(name => !found || found.views.has(name))
            .filter(name => (parentId ? visProject[name].parentId === parentId : !visProject[name].parentId))
            .sort((name1, name2) => name1.toLowerCase().localeCompare(name2.toLowerCase()))
            .map(name => (
                <div
                    key={name}
                    style={styles.viewContainer}
                >
                    <View
                        name={name}
                        setIsDragging={setIsDragging}
                        isDragging={isDragging}
                        moveView={moveView}
                        setExportDialog={setExportDialog}
                        setImportDialog={setImportDialog}
                        openedViews={store.getState().visProject.___settings.openedViews}
                        {...props}
                        selectedView={props.selectedView}
                        theme={props.theme}
                        hasPermissions={hasViewAccess({
                            view: name,
                            user: activeUser,
                            project: visProject,
                            editMode: props.editMode,
                        })}
                    />
                </div>
            ));

    const renderFolders = (parentId?: string): React.JSX.Element[] => {
        const folders = visProject.___settings.folders
            .filter(folder => !found || found.folders.has(folder.id))
            .filter(folder => (parentId ? folder.parentId === parentId : !folder.parentId))
            .sort((folder1, folder2) => folder1.name.toLowerCase().localeCompare(folder2.name.toLowerCase()));

        return folders.map(folder => (
            <div key={folder.id}>
                <div style={styles.folderContainer}>
                    <Folder
                        setIsDragging={setIsDragging}
                        isDragging={isDragging}
                        folder={folder}
                        theme={props.theme}
                        editMode={props.editMode}
                        setFolderDialog={setFolderDialog}
                        setFolderDialogName={setFolderDialogName}
                        setFolderDialogId={setFolderDialogId}
                        setFolderDialogParentId={setFolderDialogParentId}
                        moveFolder={moveFolder}
                        // while searching, all found folders are open and the stored state stays as it is
                        foldersCollapsed={found ? [] : foldersCollapsed}
                        setFoldersCollapsed={setFoldersCollapsed}
                        collapseDisabled={!!found}
                        showDialog={props.showDialog}
                    />
                </div>
                {!found && foldersCollapsed.includes(folder.id) ? null : (
                    <div style={{ paddingLeft: 10 }}>
                        {renderFolders(folder.id)}
                        {renderViews(folder.id)}
                    </div>
                )}
            </div>
        ));
    };

    return (
        <IODialog
            onClose={props.onClose}
            title="Manage views"
            closeTitle="Close"
        >
            <div style={styles.dialog}>
                <DndContext
                    sensors={sensors}
                    onDragEnd={onDragEnd}
                >
                    <DndPreview />
                    <AppBar
                        position="sticky"
                        style={styles.topBar}
                    >
                        {props.editMode ? (
                            <Tooltip
                                title={I18n.t('Add view')}
                                slotProps={{ popper: { sx: { pointerEvents: 'none' } } }}
                            >
                                <IconButton
                                    size="small"
                                    onClick={() =>
                                        props.showDialog('add', props.name, null, (newView: string) => {
                                            newView && props.onClose();
                                        })
                                    }
                                >
                                    <AddIcon />
                                </IconButton>
                            </Tooltip>
                        ) : null}
                        {props.editMode ? (
                            <Tooltip
                                title={I18n.t('Import')}
                                slotProps={{ popper: { sx: { pointerEvents: 'none' } } }}
                            >
                                <IconButton
                                    onClick={() => setImportDialog('')}
                                    size="small"
                                >
                                    <IconUpload fontSize="inherit" />
                                </IconButton>
                            </Tooltip>
                        ) : null}
                        {props.editMode ? (
                            <Tooltip
                                title={I18n.t('Add folder')}
                                slotProps={{ popper: { sx: { pointerEvents: 'none' } } }}
                            >
                                <IconButton
                                    size="small"
                                    onClick={() => {
                                        setFolderDialog('add');
                                        setFolderDialogName('');
                                        setFolderDialogParentId(null);
                                    }}
                                >
                                    <CreateNewFolderIcon />
                                </IconButton>
                            </Tooltip>
                        ) : null}
                        {props.editMode ? (
                            <Tooltip
                                title={I18n.t('Show all views')}
                                slotProps={{ popper: { sx: { pointerEvents: 'none' } } }}
                            >
                                <IconButton
                                    size="small"
                                    onClick={async () => {
                                        const proj = deepClone(store.getState().visProject);
                                        const opened = proj.___settings.openedViews;

                                        for (const view of Object.keys(proj)) {
                                            // a view that is open already keeps its one tab: listed twice
                                            // it got two tabs with the same key, and the editor ended in
                                            // "Maximum update depth exceeded" - on every load of the project
                                            if (!view.startsWith('___') && !opened.includes(view)) {
                                                opened.push(view);
                                            }
                                        }

                                        await props.changeProject(proj, false);
                                    }}
                                >
                                    <VisibilityIcon />
                                </IconButton>
                            </Tooltip>
                        ) : null}
                        {props.editMode ? (
                            <Tooltip
                                title={I18n.t('Hide all views')}
                                slotProps={{ popper: { sx: { pointerEvents: 'none' } } }}
                            >
                                <IconButton
                                    size="small"
                                    onClick={async () => {
                                        const proj = deepClone(store.getState().visProject);
                                        proj.___settings.openedViews = [];

                                        await props.changeProject(proj, false);
                                    }}
                                >
                                    <VisibilityOffIcon />
                                </IconButton>
                            </Tooltip>
                        ) : null}
                        <TextField
                            variant="standard"
                            autoFocus
                            style={styles.search}
                            placeholder={I18n.t('Search')}
                            value={search}
                            onChange={e => changeSearch(e.target.value)}
                            onKeyDown={e => {
                                // the first Escape empties the field, the next one closes the dialog
                                if (e.key === 'Escape' && search) {
                                    e.stopPropagation();
                                    changeSearch('');
                                }
                            }}
                            slotProps={{
                                input: {
                                    startAdornment: (
                                        <InputAdornment position="start">
                                            <SearchIcon fontSize="small" />
                                        </InputAdornment>
                                    ),
                                    endAdornment: search ? (
                                        <InputAdornment position="end">
                                            <IconButton
                                                size="small"
                                                title={I18n.t('Clear')}
                                                onClick={() => changeSearch('')}
                                            >
                                                <ClearIcon fontSize="small" />
                                            </IconButton>
                                        </InputAdornment>
                                    ) : null,
                                },
                            }}
                        />
                    </AppBar>
                    <div
                        ref={listRef}
                        style={{
                            minHeight: listHeight || undefined,
                            width: '100%',
                            borderStyle: 'dashed',
                            borderRadius: 4,
                            borderWidth: 1,
                            borderColor: isOverRoot ? 'rgba(200, 200, 200, 1)' : 'rgba(128, 128, 128, 0)',
                            lineHeight: '32px',
                            verticalAlign: 'middle',
                        }}
                    >
                        {renderFolders()}
                        {renderViews()}
                        {found && !found.views.size && !found.folders.size ? (
                            <div style={styles.noViewsFound}>{I18n.t('No views found')}</div>
                        ) : null}
                        <Root
                            isDragging={isDragging}
                            setIsOverRoot={setIsOverRoot}
                        />
                    </div>
                </DndContext>
            </div>
            {folderDialog ? (
                <FolderDialog
                    dialog={folderDialog}
                    dialogFolder={folderDialogId}
                    dialogName={folderDialogName}
                    dialogParentId={folderDialogParentId}
                    closeDialog={() => setFolderDialog(null)}
                    setDialogFolder={setFolderDialogId}
                    setDialogName={setFolderDialogName}
                    changeProject={props.changeProject}
                />
            ) : null}
            {importDialog !== false ? (
                <ImportDialog
                    onClose={() => setImportDialog(false)}
                    view={importDialog || ''}
                    changeProject={props.changeProject}
                    changeView={props.changeView}
                    themeType={props.themeType}
                />
            ) : null}
            {exportDialog !== false ? (
                <ExportDialog
                    onClose={() => setExportDialog(false)}
                    view={exportDialog || ''}
                    themeType={props.themeType}
                />
            ) : null}
        </IODialog>
    );
};

export default ViewsManager;
