/**
 * The value of a `file` setting: how vis-2 stores it and what the component gets.
 *
 * The contract names a file as `<adapter>.<instance>/path/file.png`. A file of the project is stored as
 * `_PRJ_NAME/path/file.png` like every other picture in vis-2, so it is still found after the project was renamed,
 * copied or imported somewhere else. Everything else - a URL, a `data:` URL, an SVG - passes as it is.
 */

/** Stands for the folder of the project in the stored value */
const PROJECT_PREFIX = '_PRJ_NAME/';

/** `<adapter>.<instance>/...`, with the `../` in front that the picture fields of vis-2 write */
const RELATIVE_FILE = /^(?:\.\.\/)+([^/.\s]+\.\d+\/)/;

/** What cannot be a path in the file storage: a URL of any kind or the source of an SVG */
const NO_FILE = /^\s*(?:<|\/\/|[a-z][a-z0-9+-]*:)/i;

/**
 * What the component gets
 *
 * @param value the value as vis-2 holds it
 * @param projectPath the folder of the project, e.g. `vis-2.0/main`; without it, `_PRJ_NAME` stays
 */
export function toComponentFile(value: string, projectPath?: string): string {
    if (projectPath && value.startsWith(PROJECT_PREFIX)) {
        return `${projectPath}/${value.substring(PROJECT_PREFIX.length)}`;
    }
    return value.replace(RELATIVE_FILE, '$1');
}

/**
 * What vis-2 stores for a file chosen in the dialog
 *
 * @param file the path in the file storage
 * @param projectPath the folder of the project, e.g. `vis-2.0/main`; without it, the path is stored as it is
 */
export function toStoredFile(file: string, projectPath?: string): string {
    const path = file.replace(/^\/+/, '');
    return projectPath && path.startsWith(`${projectPath}/`)
        ? `${PROJECT_PREFIX}${path.substring(projectPath.length + 1)}`
        : path;
}

/** The part of the properties of the file dialog that decides which files it offers */
export interface FileDialogScope {
    selected?: string;
    limitPath?: string;
    restrictToFolder?: string;
    allowNonRestricted?: boolean;
}

/**
 * Where the file dialog opens
 *
 * With `limitPath` it shows only that folder. Else it starts in the folder of the project, with the button to all
 * files, or at the chosen file if that lies elsewhere.
 *
 * @param value the value as vis-2 holds it
 * @param limitPath `limitPath` of the setting
 * @param projectPath the folder of the project, e.g. `vis-2.0/main`
 */
export function getFileDialogScope(value: string, limitPath?: string, projectPath?: string): FileDialogScope {
    const file = toComponentFile(value, projectPath);
    const selected = file && !NO_FILE.test(file) ? file : undefined;
    const isIn = (folder: string): boolean => !!selected?.startsWith(`${folder}/`);
    if (limitPath) {
        const folder = limitPath.replace(/\/+$/, '');
        // `restrictToFolder` opens the folder; without it the dialog starts where another one was left
        return { limitPath: folder, restrictToFolder: folder, selected: isIn(folder) ? selected : undefined };
    }
    if (projectPath && (!selected || isIn(projectPath))) {
        return { restrictToFolder: projectPath, allowNonRestricted: true, selected };
    }
    return { selected };
}
