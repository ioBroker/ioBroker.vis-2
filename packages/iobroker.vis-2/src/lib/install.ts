import {
    existsSync,
    readFileSync,
    writeFileSync,
    lstatSync,
    mkdirSync,
    readdirSync,
    unlinkSync,
    rmdirSync,
    statSync,
} from 'node:fs';
import { join, basename, normalize, relative } from 'node:path';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';

const wwwDir = existsSync(`${__dirname}/../../www/`) ? `${__dirname}/../../www/` : `${__dirname}/../www/`;

/** The HTML widget sets vis-2 brings itself in www/widgets; no adapter is named after them */
export const BUILT_IN_HTML_SETS = ['basic', 'jqplot', 'jqui', 'swipe', 'tabs'];

const generic = BUILT_IN_HTML_SETS;

function copyFileSync(source: string, target: string, forceBuild?: boolean): boolean {
    let targetFile = target;
    let changed = false;

    // if target is a directory a new file with the same name will be created
    if (existsSync(target)) {
        if (lstatSync(target).isDirectory()) {
            targetFile = join(target, basename(source));
        }
    }
    if (existsSync(targetFile)) {
        const newFile = readFileSync(source);
        if (forceBuild || !newFile.equals(readFileSync(targetFile))) {
            changed = true;
            writeFileSync(targetFile, newFile);
        }
    } else {
        changed = true;
        writeFileSync(targetFile, readFileSync(source));
    }

    return changed;
}

function copyFolderRecursiveSync(source: string, target: string, forceBuild?: boolean): boolean {
    let oldFiles: string[] = [];
    let files: string[] = [];
    let changed = false;

    // check if folder needs to be created or integrated
    const targetFolder = join(target, basename(source));
    if (!existsSync(targetFolder)) {
        mkdirSync(targetFolder);
    }

    // copy
    if (lstatSync(source).isDirectory()) {
        files = readdirSync(source);
        oldFiles = readdirSync(targetFolder);

        files.forEach(file => {
            const curSource = join(source, file);
            if (lstatSync(curSource).isDirectory()) {
                if (copyFolderRecursiveSync(curSource, targetFolder, forceBuild)) {
                    changed = true;
                }
            } else if (copyFileSync(curSource, targetFolder, forceBuild)) {
                changed = true;
            }
        });

        // Delete all old files
        if (target !== normalize(wwwDir)) {
            oldFiles.forEach(file => {
                const pathName = join(targetFolder, file);
                if (!files.includes(file) && !lstatSync(pathName).isDirectory()) {
                    try {
                        unlinkSync(pathName);
                        changed = true;
                    } catch (e) {
                        if ((e as NodeJS.ErrnoException).code !== 'ENOENT') {
                            throw e;
                        }
                    }
                }
            });
        }
    }

    return changed;
}

function deleteFolderRecursive(dirPath: string): void {
    let files = [];
    if (existsSync(dirPath)) {
        files = readdirSync(dirPath);
        files.forEach(file => {
            const curPath = `${dirPath}/${file}`;
            if (lstatSync(curPath).isDirectory()) {
                // recurse
                deleteFolderRecursive(curPath);
            } else {
                // delete file
                unlinkSync(curPath);
            }
        });
        rmdirSync(dirPath);
    }
}

export function syncWidgetSets(
    enabledList: { path: string; name: string; pack: ioBroker.AdapterObject }[],
    forceBuild?: boolean,
): {
    widgetSets: { name: string; v2: boolean }[];
    filesChanged: boolean;
} {
    let filesChanged = false;
    let name: string;
    const v2: Record<string, boolean> = {};

    const normalizedWwwDir = normalize(wwwDir);
    // Now we have the list of widgets => copy them all to widgets directory
    for (let d = 0; d < enabledList.length; d++) {
        const _changed = copyFolderRecursiveSync(`${enabledList[d].path}/widgets/`, normalizedWwwDir, forceBuild);
        if (_changed) {
            filesChanged = true;
        }
        console.log(
            `Check ${enabledList[d].path.replace(/\\/g, '/').split('/').pop()}... ${_changed ? 'COPIED.' : 'no changes.'}`,
        );
        v2[enabledList[d].name.replace('iobroker.', '').replace('ioBroker.', '')] =
            !!enabledList[d].pack.common.visWidgets;
    }

    const widgetSets: { name: string; v2: boolean }[] = [];

    // Read the list of installed widgets
    const installed = readdirSync(`${wwwDir}widgets/`);
    for (let d = 0; d < installed.length; d++) {
        if (installed[d].match(/\.html$/)) {
            name = installed[d].replace('.html', '');
            const isGeneric = generic.includes(name);

            const found = enabledList.find(
                w => w.name.toLowerCase() === `iobroker.vis-${name}` || w.name.toLowerCase() === `iobroker.${name}`,
            );

            if (!found && !isGeneric) {
                filesChanged = true;
                // delete
                unlinkSync(`${wwwDir}widgets/${name}.html`);
                if (existsSync(`${wwwDir}widgets/${name}`)) {
                    deleteFolderRecursive(normalize(`${wwwDir}widgets/${name}`));
                }
            } else {
                // the sets vis-2 ships itself come from no adapter, so none of them is a vis-2 set
                widgetSets.push({ name, v2: isGeneric ? false : v2[name] });
            }
        }
    }

    return { widgetSets, filesChanged };
}

/**
 * The files in the `vis-2` file storage that show whether the widget sets in www/widgets were uploaded:
 * the HTML file of every set and the entry of every vis-2 widget collection. Only files present on disk
 * are listed, so a collection that names a missing file does not cause an upload on every start.
 */
export function widgetFilesToCheck(
    widgetSets: { name: string }[],
    enabledList: { pack: ioBroker.AdapterObject }[],
): string[] {
    const files = widgetSets.map(set => `widgets/${set.name}.html`);
    for (const { pack } of enabledList) {
        for (const collection of Object.values(pack.common.visWidgets || {})) {
            if (collection.url && !collection.url.startsWith('http')) {
                files.push(`widgets/${collection.url}`);
            }
        }
    }
    return files.filter(file => existsSync(`${wwwDir}${file}`));
}

/** The files with their paths in `dir`, always in the same order */
function sortByName(dir: string, files: string[]): { file: string; name: string }[] {
    const entries = files.map(file => ({ file, name: relative(dir, file).replace(/\\/g, '/') }));
    return entries.sort((a, b) => (a.name > b.name ? 1 : a.name < b.name ? -1 : 0));
}

/**
 * The fingerprint of the files in `dir` that an upload writes into the file storage: their paths, sizes and times
 * of modification. Copying a widget set writes only the files that changed, so the fingerprint changes exactly then.
 * Stored after an upload that ran through, it tells the next start whether the file storage has these files.
 */
export function filesFingerprint(dir: string, files: string[]): string {
    const hash = createHash('sha256');
    for (const { file, name } of sortByName(dir, files)) {
        const stat = statSync(file, { throwIfNoEntry: false });
        hash.update(`${name}\t${stat?.size ?? -1}\t${Math.floor(stat?.mtimeMs ?? 0)}\n`);
    }
    return hash.digest('hex');
}

/**
 * The fingerprint of what is in the files, whatever their times are. The same files have other times on the other host
 * of a redundant pair, or after the same version was installed again. It has to read everything, so it is only used if
 * `filesFingerprint` has changed.
 */
export async function contentFingerprint(dir: string, files: string[]): Promise<string> {
    const hash = createHash('sha256');
    for (const { file, name } of sortByName(dir, files)) {
        // a file that is gone meanwhile has no content
        const content = createHash('sha256').update(await readFile(file).catch(() => ''));
        hash.update(`${name}\t${content.digest('hex')}\n`);
    }
    return hash.digest('hex');
}
