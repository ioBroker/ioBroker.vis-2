import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';

import { stringify } from '../../../../src/lib/convert';
import { isImageFile, packProjectWithoutImages, type ProjectFileReader } from './projectZip';

/**
 * A file storage in memory, answering like the socket: readFile with base64 gives the content as base64 - and a JSON
 * file encoded with encodeURIComponent before, as `readFile64` of `@iobroker/socket-classes` does
 */
function storage(files: Record<string, string | Uint8Array>): ProjectFileReader & { read: string[] } {
    const read: string[] = [];
    return {
        read,
        readDir: (_namespace, path) => {
            const entries = new Map<string, boolean>();
            for (const name of Object.keys(files)) {
                if (name.startsWith(`${path}/`)) {
                    const rest = name.substring(path.length + 1).split('/');
                    entries.set(rest[0], rest.length > 1);
                }
            }
            if (!entries.size) {
                return Promise.reject(new Error(`Not exists: ${path}`));
            }
            return Promise.resolve(
                [...entries].map(([file, isDir]) => ({ file, isDir }) as unknown as ioBroker.ReadDirResult),
            );
        },
        readFile: (_namespace, fileName) => {
            read.push(fileName);
            const content = files[fileName];
            const mimeType = fileName.endsWith('.json') ? 'application/json' : 'application/octet-stream';
            let bytes = typeof content === 'string' ? new TextEncoder().encode(content) : content;
            if (mimeType === 'application/json') {
                bytes = new TextEncoder().encode(encodeURIComponent(new TextDecoder().decode(bytes)));
            }
            return Promise.resolve({ file: btoa(String.fromCharCode(...bytes)), mimeType });
        },
    };
}

async function unzip(zip: Uint8Array): Promise<JSZip> {
    return JSZip.loadAsync(zip);
}

function fileNames(zip: JSZip): string[] {
    return Object.values(zip.files)
        .filter(file => !file.dir)
        .map(file => file.name)
        .sort();
}

describe('isImageFile', () => {
    it('knows pictures by their ending, in any case', () => {
        expect(isImageFile('main/img/a.png')).toBe(true);
        expect(isImageFile('B.JPG')).toBe(true);
        expect(isImageFile('icon.svg')).toBe(true);
        expect(isImageFile('photo.webp')).toBe(true);
    });

    it('leaves the other files', () => {
        expect(isImageFile('main/vis-views.json')).toBe(false);
        expect(isImageFile('main/vis-user.css')).toBe(false);
        expect(isImageFile('main/fonts/x.woff2')).toBe(false);
        expect(isImageFile('README')).toBe(false);
        // the ending of a folder is no ending of the file
        expect(isImageFile('main/old.png/notes')).toBe(false);
    });
});

describe('packProjectWithoutImages', () => {
    const font = new Uint8Array([0, 1, 2, 250, 255, 128, 10, 13]);
    const files = {
        'main/vis-views.json': '{"view": {"name": "Küche"}}',
        'main/vis-user.css': '.a { color: red; }',
        'main/img/a.png': new Uint8Array([137, 80, 78, 71]),
        'main/img/sub/b.JPG': new Uint8Array([255, 216]),
        'main/fonts/x.woff2': font,
        'other/vis-views.json': '{}',
    };

    it('packs every file but the pictures, with the paths relative to the project, as js-controller does', async () => {
        const socket = storage(files);
        const zip = await unzip(await packProjectWithoutImages(socket, 'vis-2.0', 'main', false));

        expect(fileNames(zip)).toEqual(['fonts/x.woff2', 'vis-user.css', 'vis-views.json']);
        // the pictures are not even read
        expect(socket.read.some(name => isImageFile(name))).toBe(false);
    });

    it('keeps the bytes of the files and the text of the views as they are', async () => {
        const zip = await unzip(await packProjectWithoutImages(storage(files), 'vis-2.0', 'main', false));

        expect([...(await zip.file('fonts/x.woff2')!.async('uint8array'))]).toEqual([...font]);
        expect(await zip.file('vis-views.json')!.async('string')).toBe('{"view": {"name": "Küche"}}');
    });

    it('anonymizes the views like the export through the host, also with a picture from another folder', async () => {
        const views = [
            '{',
            '  "w1": {',
            '    "src": "/icons-mfd-svg/light_light.svg",',
            '    "url": "http://192.168.1.5/cam.jpg",',
            '    "name": "Küche"',
            '  }',
            '}',
        ].join('\n');
        const zip = await unzip(
            await packProjectWithoutImages(storage({ 'main/vis-views.json': views }), 'vis-2.0', 'main', true),
        );
        const text = await zip.file('vis-views.json')!.async('string');

        expect(text).toContain('"src": "/vis-2.0/main/light_light.svg"');
        expect(text).toContain('//127.0.0.1/cam.jpg');
        expect(text).not.toContain('192.168.1.5');
        expect(text).toContain('Küche');
    });

    it('reports a folder that cannot be read', async () => {
        await expect(packProjectWithoutImages(storage(files), 'vis-2.0', 'missing', false)).rejects.toThrow(
            'Not exists: missing',
        );
    });
});

describe('stringify', () => {
    it('anonymizes a picture from another folder when called with three arguments, as js-controller does', () => {
        const views = '{\n  "src": "/icons-mfd-svg/a.svg"\n}';
        expect(stringify('main/vis-views.json', views, true)).toBe('{\n  "src": "/vis-2.0/main/a.svg"\n}');
    });
});
