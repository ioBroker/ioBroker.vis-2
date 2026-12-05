import JSZip from 'jszip';

// the same function js-controller calls when it packs a project, so both exports anonymize alike
import { stringify } from '../../../../src/lib/convert';
import { base64ToBytes } from './projectTransfer';

/** The endings of the pictures that an export without images leaves out */
const IMAGE_EXTENSIONS = new Set([
    'apng',
    'avif',
    'bmp',
    'gif',
    'ico',
    'jfif',
    'jpeg',
    'jpg',
    'png',
    'svg',
    'tif',
    'tiff',
    'webp',
]);

/**
 * Whether the file is a picture, by its ending
 *
 * @param fileName name or path of the file
 */
export function isImageFile(fileName: string): boolean {
    const dot = fileName.lastIndexOf('.');
    if (dot === -1 || dot < fileName.lastIndexOf('/')) {
        return false;
    }
    return IMAGE_EXTENSIONS.has(fileName.substring(dot + 1).toLowerCase());
}

/** What the export needs from the socket: the two calls that read the file storage */
export interface ProjectFileReader {
    readDir(namespace: string | null, path: string): Promise<ioBroker.ReadDirResult[]>;
    readFile(
        namespace: string | null,
        fileName: string,
        base64?: boolean,
    ): Promise<{ file: string; mimeType?: string }>;
}

/**
 * The bytes of a file as `readFile(..., true)` gives it. The socket server encodes a JSON file with
 * `encodeURIComponent` before it makes base64 of it (`readFile64` of `@iobroker/socket-classes`), so that has to be
 * undone - by the same test as there, or `vis-views.json` lands in the archive as `%7B%0A%20%20...`
 *
 * @param fileName path of the file
 * @param base64 what the server sent
 * @param mimeType the type the server sent along
 */
export function fileBytes(fileName: string, base64: string, mimeType?: string): Uint8Array<ArrayBuffer> {
    const bytes = base64ToBytes(base64);
    if (
        mimeType === 'application/json' ||
        mimeType === 'application/json5' ||
        fileName.toLowerCase().endsWith('.json5')
    ) {
        return new TextEncoder().encode(decodeURIComponent(new TextDecoder().decode(bytes)));
    }
    return bytes;
}

/**
 * Every file in a folder of the file storage and in its subfolders
 *
 * @param socket reads the file storage
 * @param namespace the storage, `vis-2.0`
 * @param folder the folder, `main` or `main/img`
 * @returns the paths, starting with the folder: `main/vis-views.json`
 */
async function listFiles(socket: ProjectFileReader, namespace: string, folder: string): Promise<string[]> {
    const result: string[] = [];
    for (const entry of await socket.readDir(namespace, folder)) {
        const path = `${folder}/${entry.file}`;
        if (entry.isDir) {
            result.push(...(await listFiles(socket, namespace, path)));
        } else {
            result.push(path);
        }
    }
    return result;
}

/**
 * Pack a project without its pictures, in the browser
 *
 * The archive has the layout of the one js-controller makes with `readDirAsZip` - the paths relative to the project
 * folder - so the import takes it alike. The import only writes the files of the archive, so the pictures of a
 * project that is imported over itself stay as they are.
 *
 * @param socket reads the file storage
 * @param namespace the storage, `vis-2.0`
 * @param projectName the project, its folder in the storage
 * @param anonymize the same as the anonymized export: no addresses, passwords or serial numbers in the views
 * @returns the zip archive
 */
export async function packProjectWithoutImages(
    socket: ProjectFileReader,
    namespace: string,
    projectName: string,
    anonymize: boolean,
): Promise<Uint8Array<ArrayBuffer>> {
    const zip = new JSZip();
    const files = (await listFiles(socket, namespace, projectName)).filter(path => !isImageFile(path));

    for (const path of files) {
        const { file, mimeType } = await socket.readFile(namespace, path, true);
        const bytes = fileBytes(path, file, mimeType);
        // in the archive, the path is relative to the project folder
        const nameInZip = path.substring(projectName.length + 1);
        if (anonymize && path.endsWith('vis-views.json')) {
            zip.file(nameInZip, stringify(path, new TextDecoder().decode(bytes), true));
        } else {
            zip.file(nameInZip, bytes);
        }
    }

    return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' }) as Promise<Uint8Array<ArrayBuffer>>;
}
