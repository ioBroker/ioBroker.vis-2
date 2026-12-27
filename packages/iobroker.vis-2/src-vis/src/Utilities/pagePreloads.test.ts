import { describe, expect, it } from 'vitest';

import { removeForeignPreloads, type PreloadChunks } from './pagePreloads';

const link = (file: string): string => `<link rel="modulepreload" crossorigin href="./${file}">`;

const chunks: PreloadChunks = {
    'assets/index-1.js': {
        isEntry: true,
        page: 'index.html',
        imports: ['assets/shared-1.js'],
        dynamicImports: ['assets/lazy-1.js'],
    },
    'assets/edit-1.js': {
        isEntry: true,
        page: 'edit.html',
        imports: ['assets/shared-1.js', 'assets/selectId-1.js', 'assets/lazy-1.js', 'assets/react-1.js'],
        dynamicImports: [],
    },
    // imports back what imports it: the chunks of the build do that
    'assets/selectId-1.js': { isEntry: false, imports: ['assets/edit-1.js', 'assets/icons-1.js'], dynamicImports: [] },
    'assets/icons-1.js': { isEntry: false, imports: [], dynamicImports: [] },
    'assets/shared-1.js': { isEntry: false, imports: [], dynamicImports: [] },
    'assets/lazy-1.js': { isEntry: false, imports: [], dynamicImports: [] },
    'assets/react-1.js': { isEntry: false, imports: [], dynamicImports: [] },
    // the federation runtime: an entry of its own, which belongs to both pages
    'assets/hostInit-1.js': { isEntry: true, imports: [], dynamicImports: ['assets/react-1.js'] },
};
const all = `<head>${Object.keys(chunks).map(link).join('')}</head>`;
const preloads = (html: string): string[] => Array.from(html.matchAll(/href="\.\/([^"]+)"/g), match => match[1]);

describe('removeForeignPreloads', () => {
    it('takes the editor, and what only the editor needs, out of the runtime page', () => {
        expect(preloads(removeForeignPreloads(all, 'index.html', chunks))).toEqual([
            'assets/index-1.js',
            'assets/shared-1.js',
            'assets/lazy-1.js',
            'assets/react-1.js',
            'assets/hostInit-1.js',
        ]);
    });

    it('takes only the entry of the runtime out of the editor page', () => {
        const kept = preloads(removeForeignPreloads(all, 'edit.html', chunks));
        expect(kept).toEqual(Object.keys(chunks).filter(file => file !== 'assets/index-1.js'));
    });

    it('leaves everything alone that it does not know', () => {
        const html = [
            '<link rel="modulepreload" crossorigin href="./remoteEntry.js?v=2.20.21">',
            '<link rel="stylesheet" crossorigin href="./assets/edit-1.js">',
            '<script type="module" src="./assets/edit-1.js"></script>',
            '<link rel="modulepreload">',
        ].join('\n');
        expect(removeForeignPreloads(html, 'index.html', chunks)).toBe(html);
        expect(removeForeignPreloads('', 'index.html', chunks)).toBe('');
    });

    it('changes nothing if there is no other page, or a chunk is missing', () => {
        expect(removeForeignPreloads(all, 'index.html', {})).toBe(all);
        const { 'assets/edit-1.js': _edit, ...onlyRuntime } = chunks;
        expect(removeForeignPreloads(all, 'index.html', onlyRuntime)).toBe(all);
        const broken: PreloadChunks = {
            'assets/edit-1.js': { isEntry: true, page: 'edit.html', imports: ['assets/gone.js'], dynamicImports: [] },
        };
        expect(removeForeignPreloads(link('assets/edit-1.js'), 'index.html', broken)).toBe('');
    });

    it('finds a preload with a query, an absolute path or other quotes', () => {
        const html =
            '<link rel=\'modulepreload\' href=\'/vis-2/assets/edit-1.js?v=1\'><link href="assets/icons-1.js" rel="modulepreload">';
        expect(removeForeignPreloads(html, 'index.html', chunks)).toBe('');
    });
});
