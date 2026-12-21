const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { adminImageUrl, previewImageUrl, readReactPreviews } = require('../build/lib/widgetIcons.js');
const { collectWidgetReport, renderWidgetReport, widgetReportJson } = require('../build/lib/widgetReport.js');

function write(file, content = '') {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content));
}

/** An entry of `exposes` as the federation writes it: with the files of everything the widget imports */
const expose = (name, sync, async = []) => ({ name, path: `./${name}`, assets: { js: { sync, async } } });

describe('icons of the widget report', () => {
    let root;

    before(() => (root = fs.mkdtempSync(path.join(os.tmpdir(), 'vis-2-icons-'))));
    after(() => fs.rmSync(root, { recursive: true, force: true }));

    it('gives the address of a picture in the admin folder of an adapter', async () => {
        const exists = async (adapter, file) => ['a b.png', 'tile.svg', 'secret.txt'].includes(file);
        assert.strictEqual(await adminImageUrl('demo', 'a b.png', '', exists), 'adapter/demo/a%20b.png');
        assert.strictEqual(
            await adminImageUrl('demo', '../tile.svg', 'webcomponents', exists),
            'adapter/demo/tile.svg',
        );
        assert.strictEqual(
            await adminImageUrl('demo', 'data:image/png;base64,AA', '', exists),
            'data:image/png;base64,AA',
        );

        for (const icon of [
            undefined,
            '',
            'missing.png',
            'secret.txt',
            '../../tile.svg',
            'https://example.com/a.png',
            'javascript:alert(1)',
            'data:text/html,x',
            `data:image/png;base64,${'A'.repeat(50000)}`,
        ]) {
            assert.strictEqual(await adminImageUrl('demo', icon, 'x', exists), '', String(icon).slice(0, 40));
        }
    });

    it('gives the address of a preview that vis-2 has', () => {
        write(path.join(root, 'widgets', 'demo', 'img', 'a b.png'));
        write(path.join(root, 'widgets', 'demo', 'demo.js'));
        write(path.join(root, 'img', 'bulb.png'));
        const url = 'files/vis-2/widgets/demo/img/a%20b.png';

        assert.strictEqual(previewImageUrl('widgets/demo/img/a b.png', root), url);
        assert.strictEqual(previewImageUrl('/vis/widgets/demo/img/a b.png?v=1', root), url);
        assert.strictEqual(previewImageUrl('../vis-2/widgets/demo/img/a b.png', root), url);
        assert.strictEqual(
            previewImageUrl('<div id="p"><img class="x" src="widgets/demo/img/a b.png"></div>', root),
            url,
        );
        assert.strictEqual(previewImageUrl('<img src="img/bulb.png"/>', root), 'files/vis-2/img/bulb.png');

        // a drawing gets what it needs as a picture of its own
        const drawing = previewImageUrl('<svg viewBox="0 0 8 8"><path d="M0 0h8" stroke="currentColor"/></svg>', root);
        assert.match(drawing, /^data:image\/svg\+xml,[^"'<>]+$/);
        assert.strictEqual(
            decodeURIComponent(drawing.replace('data:image/svg+xml,', '')),
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><path d="M0 0h8" stroke="#8a97a3"/></svg>',
        );

        for (const preview of [
            '',
            '<div>Text</div>',
            'widgets/demo/img/missing.png',
            'widgets/demo/demo.js',
            'widgets/../../secret.png',
            'https://example.com/a.png',
        ]) {
            assert.strictEqual(previewImageUrl(preview, root), '', preview);
        }
    });

    it('reads the previews of React widgets from their built files', () => {
        const dir = path.join(root, 'react');
        const module = (name, code) => write(path.join(dir, 'assets', name), code);
        module('dist-1.js', 'export{a as t}');
        module(
            'Lamp-1.js',
            'class A{static getWidgetInfo(){return{id:"tplLamp",visPrev:"widgets/demo/lamp.png",x:1}}}',
        );
        // imports the lamp, whose preview must not be taken for its own
        module('Room-1.js', 'import{A as e}from"./Lamp-1.js";var i={visPrev:`widgets/demo/room.png`}');
        module('PhoneWidget-1.js', 'import{n as f}from"./host-1.js";var i={visPrev:`widgets/${f}/phone.svg`}');
        module('host-1.js', 'var a=1,$b=`demo`;export{a,$b as n}');
        module('Frame-1.js', "import { a as t, o as s } from './previews-1.js';var i={visPrev:s,visPrevLarge:t}");
        module('previews-1.js', 'var q="widgets/demo/frame.png",r="x";export{r as a,q as o};');
        module('Blind-1.js', 'import{p as c}from"./fields-1.js";var i={visPrev:c(`blind`),visOrder:1}');
        module('fields-1.js', 'var z=1,te=e=>`widgets/demo/prev_${e}.svg`;export{te as p}');
        // what cannot be read, and two widgets in one file
        module('Magic-1.js', 'var i={visPrev:e.preview()}');
        module('bundle-1.js', 'var i={visPrev:"widgets/demo/one.png"},j={visPrev:"widgets/demo/two.png"}');
        // imports that go round in a circle
        module('Loop-1.js', 'import{b as b}from"./Loop-2.js";var i={visPrev:b};export{b}');
        module('Loop-2.js', 'import{b as b}from"./Loop-1.js";export{b}');

        const js = (...names) => names.map(name => `assets/${name}`);
        const exposes = [
            expose('Lamp', js('dist-1.js', 'Lamp-1.js')),
            expose('Room', js('dist-1.js', 'Lamp-1.js', 'Room-1.js')),
            expose('Phone', js('dist-1.js'), js('PhoneWidget-1.js', 'host-1.js')),
            expose('Frame', js('Frame-1.js', 'previews-1.js')),
            expose('Blind', js('Blind-1.js')),
            expose('Magic', js('Magic-1.js')),
            expose('One', js('bundle-1.js')),
            expose('Loop', js('Loop-1.js')),
            expose('Gone', js('Gone-1.js', '../../secret.js')),
            { name: 'Empty' },
        ];
        const widgets = [...exposes.map(item => item.name), 'Unknown'];
        const previews = readReactPreviews(dir, exposes, widgets);
        assert.deepStrictEqual(Object.fromEntries(widgets.map((widget, index) => [widget, previews[index]])), {
            Lamp: 'widgets/demo/lamp.png',
            Room: 'widgets/demo/room.png',
            Phone: 'widgets/demo/phone.svg',
            Frame: 'widgets/demo/frame.png',
            Blind: 'widgets/demo/prev_blind.svg',
            Magic: '',
            One: '',
            Loop: '',
            Gone: '',
            Empty: '',
            Unknown: '',
        });
    });

    describe('in the report', () => {
        let source;

        before(() => {
            const www = path.join(root, 'www');
            const widgets = path.join(www, 'widgets');
            write(path.join(widgets, 'react', 'customWidgets.js'));
            write(path.join(widgets, 'react', 'mf-manifest.json'), {
                shared: [{ name: 'react', version: '19.3.1' }, { name: 'react/jsx-runtime' }],
                exposes: ['A', 'B', 'C', 'D', 'E', 'F'].map(name => expose(name, [`${name}-1.js`])),
            });
            for (const name of ['A', 'B', 'C', 'D', 'E']) {
                write(path.join(widgets, 'react', `${name}-1.js`), `x={visPrev:"widgets/react/${name}.png"}`);
                write(path.join(widgets, 'react', `${name}.png`));
            }
            write(path.join(widgets, 'old.png'));
            write(
                path.join(widgets, 'old.html'),
                '<script id="tplOld" type="text/ejs" data-vis-prev=\'<img src="widgets/old.png">\'></script>' +
                    '<script id="tplText" type="text/ejs" data-vis-prev="Text"></script>',
            );

            const instance = (id, common) => ({
                _id: `system.adapter.${id}`,
                type: 'instance',
                common: { host: 'h', version: '1.0.0', ...common },
            });
            const files = {
                'vis-2.admin/vis-2.svg': '',
                'demo.admin/demo.png': '',
                'demo.admin/wc/tile.json': JSON.stringify({
                    manifestVersion: 1,
                    tag: 'iob-tile',
                    name: 'Tile',
                    icon: '../tile.svg',
                    module: 'tile.js',
                    settings: { type: 'panel', items: {} },
                }),
                'demo.admin/tile.svg': '',
                'demo.admin/wc/tile.js': '',
            };
            source = {
                instances: [
                    instance('vis-2.0', { icon: 'vis-2.svg' }),
                    instance('demo.0', {
                        icon: 'demo.png',
                        visWidgets: {
                            demo: { url: 'react/customWidgets.js', components: ['A', 'B', 'C', 'D', 'E', 'F'] },
                        },
                        webComponents: ['wc/tile.json', 'wc/old.js'],
                    }),
                    instance('old.0', { icon: 'missing.png' }),
                ],
                ownHost: 'h',
                canFetchRemote: true,
                enabledList: [
                    { name: 'iobroker.old', path: path.join(root, 'old'), pack: { common: { version: '1.0.0' } } },
                ],
                htmlSets: ['old'],
                wwwDir: www,
                remoteDir: path.join(root, 'remote'),
                building: false,
                version: '2.20.19',
                storageExists: async () => true,
                readAdminFile: async (adapter, file) => files[`${adapter}.admin/${file}`] ?? null,
                adminFileExists: async (adapter, file) => `${adapter}.admin/${file}` in files,
            };
        });

        it('finds them for all types of widget sets', async () => {
            const { sets } = await collectWidgetReport({ ...source, icons: true });
            const icons = kind => {
                const set = sets.find(item => item.kind === kind);
                return [set.adapterIcon, set.widgetIcons];
            };
            assert.deepStrictEqual(icons('react'), [
                'adapter/demo/demo.png',
                [...['A', 'B', 'C', 'D', 'E'].map(name => `files/vis-2/widgets/react/${name}.png`), ''],
            ]);
            assert.deepStrictEqual(icons('web-components'), ['adapter/demo/demo.png', ['adapter/demo/tile.svg', '']]);
            assert.deepStrictEqual(icons('vis-1'), ['', ['files/vis-2/widgets/old.png', '']]);
            assert.deepStrictEqual(icons('vis-2'), ['adapter/vis-2/vis-2.svg', undefined]);
        });

        it('shows them in the table: some in the row, all in the list to open', async () => {
            const html = renderWidgetReport(await collectWidgetReport({ ...source, icons: true }), 'en');
            const row = html.split('<tr>').find(item => item.includes('>react</span>'));
            assert.match(row, /<img class="vis2-wr-icon" src="adapter\/demo\/demo.png" alt="" loading="lazy">demo/);
            assert.strictEqual(row.match(/vis2-wr-thumb"/g).length, 4);
            assert.strictEqual(row.match(/<img class="vis2-wr-prev"/g).length, 5);
            // the widget without a preview keeps its place and its name
            assert.match(row, /<span class="vis2-wr-prev"><\/span>F<\/div>/);
        });

        it('leaves them out where nobody sees them: in JSON and in the system health', async () => {
            const report = await collectWidgetReport(source);
            assert.ok(!JSON.stringify(widgetReportJson(report, 'en')).includes('Icon'));
            assert.ok(!renderWidgetReport(report, 'en').includes('<img'));
        });
    });
});
