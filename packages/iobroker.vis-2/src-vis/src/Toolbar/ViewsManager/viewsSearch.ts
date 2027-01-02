import type { Project } from '@iobroker/types-vis-2';

export interface ViewsSearchResult {
    /** Names of the views to show */
    views: Set<string>;
    /** IDs of the folders to show: the ones that match and the ones on the way to a match */
    folders: Set<string>;
}

/**
 * Which views and folders of the tree match the search text. `null` means that nothing is searched.
 *
 * A view matches by its name. A folder that matches by its name is shown with everything it contains.
 */
export function searchViews(project: Project, search: string): ViewsSearchResult | null {
    const text = search.trim().toLowerCase();
    if (!text) {
        return null;
    }

    const allFolders = project.___settings.folders || [];
    const result: ViewsSearchResult = { views: new Set(), folders: new Set() };

    /** The folder and all folders above it */
    const pathTo = (folderId: string | undefined): typeof allFolders => {
        const path: typeof allFolders = [];
        let folder = allFolders.find(f => f.id === folderId);
        while (folder && !path.includes(folder)) {
            path.push(folder);
            const parentId = folder.parentId;
            folder = allFolders.find(f => f.id === parentId);
        }
        return path;
    };

    const isInMatchingFolder = (path: typeof allFolders): boolean =>
        path.some(folder => folder.name.toLowerCase().includes(text));

    const showPath = (path: typeof allFolders): void => path.forEach(folder => result.folders.add(folder.id));

    allFolders.forEach(folder => {
        const path = pathTo(folder.id);
        if (isInMatchingFolder(path)) {
            showPath(path);
        }
    });

    Object.keys(project)
        .filter(name => !name.startsWith('___'))
        .forEach(name => {
            const path = pathTo(project[name].parentId);
            if (name.toLowerCase().includes(text) || isInMatchingFolder(path)) {
                result.views.add(name);
                showPath(path);
            }
        });

    return result;
}
