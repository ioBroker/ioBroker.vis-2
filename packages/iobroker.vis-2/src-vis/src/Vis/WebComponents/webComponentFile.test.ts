import { describe, expect, it } from 'vitest';

import { getFileDialogScope, toComponentFile, toStoredFile } from './webComponentFile';

const PROJECT = 'vis-2.0/main';

describe('toComponentFile', () => {
    it('fills in the folder of the project', () => {
        expect(toComponentFile('_PRJ_NAME/img/car.png', PROJECT)).toBe('vis-2.0/main/img/car.png');
        expect(toComponentFile('_PRJ_NAME/img/car.png')).toBe('_PRJ_NAME/img/car.png');
    });

    it('takes the ../ of the other picture fields off a file of the storage only', () => {
        expect(toComponentFile('../0_userdata.0/car.png', PROJECT)).toBe('0_userdata.0/car.png');
        expect(toComponentFile('../../vis-2.0/main/car.png', PROJECT)).toBe('vis-2.0/main/car.png');
        expect(toComponentFile('../adapter/demo/car.png', PROJECT)).toBe('../adapter/demo/car.png');
    });

    it('leaves everything else as it is', () => {
        for (const value of [
            '',
            '0_userdata.0/car.png',
            'https://example.com/car.png',
            'data:image/png;base64,AA==',
            '<svg/>',
        ]) {
            expect(toComponentFile(value, PROJECT)).toBe(value);
        }
    });
});

describe('toStoredFile', () => {
    it('stores a file of the project independent of the name of the project', () => {
        expect(toStoredFile('vis-2.0/main/img/car.png', PROJECT)).toBe('_PRJ_NAME/img/car.png');
        expect(toStoredFile('/vis-2.0/main/car.png', PROJECT)).toBe('_PRJ_NAME/car.png');
        // another project whose name starts the same
        expect(toStoredFile('vis-2.0/main2/car.png', PROJECT)).toBe('vis-2.0/main2/car.png');
    });

    it('stores any other file as the contract names it', () => {
        expect(toStoredFile('0_userdata.0/car.png', PROJECT)).toBe('0_userdata.0/car.png');
        expect(toStoredFile('vis-2.0/main/car.png')).toBe('vis-2.0/main/car.png');
    });

    it('gives the component the file that was chosen', () => {
        for (const file of ['vis-2.0/main/img/car.png', '0_userdata.0/my car.png']) {
            expect(toComponentFile(toStoredFile(file, PROJECT), PROJECT)).toBe(file);
        }
    });
});

describe('getFileDialogScope', () => {
    it('starts in the project, unless the chosen file lies elsewhere', () => {
        const project = { restrictToFolder: PROJECT, allowNonRestricted: true };
        expect(getFileDialogScope('', undefined, PROJECT)).toEqual(project);
        expect(getFileDialogScope('_PRJ_NAME/car.png', undefined, PROJECT)).toEqual({
            ...project,
            selected: 'vis-2.0/main/car.png',
        });
        expect(getFileDialogScope('0_userdata.0/car.png', undefined, PROJECT)).toEqual({
            selected: '0_userdata.0/car.png',
        });
        expect(getFileDialogScope('')).toEqual({ selected: undefined });
    });

    it('selects nothing for what is no file of the storage', () => {
        for (const value of ['https://example.com/car.png', 'data:image/png;base64,AA==', '<svg/>', '//host/a.png']) {
            expect(getFileDialogScope(value)).toEqual({ selected: undefined });
        }
    });

    it('stays in limitPath', () => {
        const folder = { limitPath: 'demo.0/img', restrictToFolder: 'demo.0/img' };
        expect(getFileDialogScope('', 'demo.0/img/', PROJECT)).toEqual(folder);
        expect(getFileDialogScope('0_userdata.0/a.png', 'demo.0/img')).toEqual(folder);
        expect(getFileDialogScope('demo.0/img/a.png', 'demo.0/img')).toEqual({
            ...folder,
            selected: 'demo.0/img/a.png',
        });
    });
});
