const assert = require('node:assert');

const { analyzeProject, collectStateUsages, patternToRegExp } = require('../build/lib/stateUsages.js');

// The adapter with a stand-in for the Adapter class of adapter-core, as in testHelp.engine.js
class FakeAdapter {
    constructor(options) {
        this.options = options;
        this.config = {};
        this.namespace = 'vis-2.0';
        this.log = { error: () => {}, warn: () => {}, info: () => {}, debug: () => {} };
    }
}

function createAdapter() {
    const corePath = require.resolve('@iobroker/adapter-core');
    const mainPath = require.resolve('../build/main.js');
    const original = require.cache[corePath];
    require.cache[corePath] = { id: corePath, filename: corePath, loaded: true, exports: { Adapter: FakeAdapter } };
    delete require.cache[mainPath];
    try {
        return require(mainPath)({});
    } finally {
        if (original) {
            require.cache[corePath] = original;
        } else {
            delete require.cache[corePath];
        }
        delete require.cache[mainPath];
    }
}

const PROJECT = {
    ___settings: { theme: 'redmond', openedViews: ['Start'] },
    Start: {
        settings: {
            navigation: true,
            navigationEntryOid: '0_userdata.0.menu',
            style: { background: '{0_userdata.0.background}' },
            layout: 'grid',
            sections: [
                {
                    id: 's1',
                    title: 'Heating',
                    widgets: ['w00001'],
                    visibilityOid: '0_userdata.0.sectionShown',
                    visibilityCount: '1',
                    visibilityOid1: '0_userdata.0.sectionShown1',
                    // left over from more conditions
                    visibilityOid2: '0_userdata.0.sectionShown2',
                    value1Oid: 'hm-rpc.0.A.TEMPERATURE',
                    subtitle: 'set to {hm-rpc.0.A.SET_TEMPERATURE} °C',
                },
            ],
        },
        widgets: {
            // shows a value
            w00001: { tpl: 'tplValueFloat', data: { name: 'Temperature', oid: 'hm-rpc.0.A.TEMPERATURE' }, style: {} },
            // shows and switches the same state
            w00002: { tpl: 'tplJquiBool', data: { oid: 'hm-rpc.0.B.STATE' }, style: {} },
            // shows one state, writes another
            w00003: { tpl: 'tplJquiBool', data: { oid: 'hm-rpc.0.C.ACTUAL', click_id: 'hm-rpc.0.C.SET' }, style: {} },
            // writes nothing
            w00004: { tpl: 'tplJquiBool', data: { oid: 'hm-rpc.0.D.STATE', readOnly: true }, style: {} },
            // bindings, visibility and signals; no special values and no local variables
            w00005: {
                tpl: 'tplHtml',
                data: {
                    html: '{a:javascript.0.t1;b:javascript.0.t2;a+b} {username} {local_x} {javascript.0.t1}',
                    'visibility-oid': '0_userdata.0.visible',
                    'visibility-count': '1',
                    'visibility-oid1': '0_userdata.0.visible1',
                    'signals-oid-0': '0_userdata.0.signal',
                    'lc-oid': 'nothing_selected',
                },
                style: { color: '{javascript.0.color}' },
            },
            // a widget of a group, which gets its ID from the group
            g00001: {
                tpl: '_tplGroup',
                data: { name: 'Kitchen', members: ['w00006'], myOid: '0_userdata.0.group', attrType_myOid: 'id' },
                style: {},
                widgetSet: null,
            },
            w00006: { tpl: 'tplValueString', data: { oid: '%myOid%' }, style: {}, grouped: true, groupid: 'g00001' },
        },
    },
    Devices: {
        settings: {},
        widgets: {
            w00007: { tpl: 'tplRelSwitch', data: { oid: 'zigbee.0.lamp.state' }, style: {} },
            w00008: {
                tpl: 'tplAbsMedia',
                data: { oid: 'sonos.0.state', oidPlay: 'sonos.0.play', oidTitle: 'sonos.0.title' },
                style: {},
            },
            // a dialog button sets a state when it opens the dialog, a link button does not
            w00009: {
                tpl: 'tplJquiButtonLink',
                data: { html_dialog: '<b>x</b>', setId: '0_userdata.0.dialogOpen' },
                style: {},
            },
            w00010: { tpl: 'tplJquiButtonLink', data: { href: '#Start', setId: '0_userdata.0.stale' }, style: {} },
            // the old bulb is shown read-only
            w00011: { tpl: 'tplBulbOnOff', data: { oid: 'a.0.bulb' }, style: {} },
            // a switch that writes elsewhere reads its state only
            w00012: { tpl: 'tplValueBoolCtrl', data: { oid: 'a.0.shown', oidTrue: 'a.0.pressed' }, style: {} },
            // a widget of another set: read only, also with a pattern
            w00013: {
                tpl: 'tplMaterialSwitch',
                data: { oid: 'hm-rpc.0.*.STATE', 'oid-power': 'b.0.power' },
                style: {},
            },
            // a picture whose elements show states: it writes nothing
            w00014: {
                tpl: 'tplSvgBinding',
                data: {
                    count: 2,
                    element1: 'water',
                    property1: 'level',
                    oid1: 'a.0.level',
                    element2: 'pump',
                    property2: 'fill',
                    oid2: 'a.0.pump',
                    color_max2: '{a.0.color}',
                },
                style: {},
            },
        },
    },
};

/** The usages of a project as "view widget id access", sorted */
function summary(usages) {
    return usages
        .map(
            u =>
                `${u.view} ${u.widget?.id || u.part} ${u.id} ${[...u.access].sort().join('+')}${u.pattern ? ' *' : ''}`,
        )
        .sort();
}

describe('getStateUsages', () => {
    describe('analyzeProject', () => {
        it('finds the IDs of the widgets and the views with their access', () => {
            assert.deepStrictEqual(summary(analyzeProject(JSON.parse(JSON.stringify(PROJECT)))), [
                'Devices w00007 zigbee.0.lamp.state read+write',
                'Devices w00008 sonos.0.play read+write',
                'Devices w00008 sonos.0.state read+write',
                'Devices w00008 sonos.0.title read',
                'Devices w00009 0_userdata.0.dialogOpen write',
                'Devices w00011 a.0.bulb read',
                'Devices w00012 a.0.pressed read+write',
                'Devices w00012 a.0.shown read',
                'Devices w00013 b.0.power read',
                'Devices w00013 hm-rpc.0.*.STATE read *',
                'Devices w00014 a.0.color read',
                'Devices w00014 a.0.level read',
                'Devices w00014 a.0.pump read',
                'Start css 0_userdata.0.background read',
                'Start menu 0_userdata.0.menu read',
                'Start section 0_userdata.0.sectionShown read',
                'Start section 0_userdata.0.sectionShown1 read',
                'Start section hm-rpc.0.A.SET_TEMPERATURE read',
                'Start section hm-rpc.0.A.TEMPERATURE read',
                'Start w00001 hm-rpc.0.A.TEMPERATURE read',
                'Start w00002 hm-rpc.0.B.STATE read+write',
                'Start w00003 hm-rpc.0.C.ACTUAL read',
                'Start w00003 hm-rpc.0.C.SET write',
                'Start w00004 hm-rpc.0.D.STATE read',
                'Start w00005 0_userdata.0.signal read',
                'Start w00005 0_userdata.0.visible read',
                'Start w00005 0_userdata.0.visible1 read',
                'Start w00005 javascript.0.color read',
                'Start w00005 javascript.0.t1 read',
                'Start w00005 javascript.0.t2 read',
                'Start w00006 0_userdata.0.group read',
            ]);
        });

        it('names the widget, its type and its group', () => {
            const usages = analyzeProject(JSON.parse(JSON.stringify(PROJECT)));
            assert.deepStrictEqual(usages.find(u => u.widget?.id === 'w00001').widget, {
                id: 'w00001',
                name: 'Temperature',
                tpl: 'tplValueFloat',
                group: undefined,
            });
            assert.deepStrictEqual(usages.find(u => u.widget?.id === 'w00006').widget.group, {
                id: 'g00001',
                name: 'Kitchen',
            });
            assert.strictEqual(usages.find(u => u.part === 'section').section, 'Heating');
        });

        it('takes a broken project as empty or skips what is broken', () => {
            assert.deepStrictEqual(analyzeProject(null), []);
            assert.deepStrictEqual(analyzeProject('text'), []);
            assert.deepStrictEqual(
                summary(
                    analyzeProject({
                        a: null,
                        b: { widgets: null },
                        c: { settings: { style: null, sections: [null] }, widgets: { w1: null, w2: { tpl: 'x' } } },
                        d: { widgets: { w3: { tpl: 'tplShowValue', data: { oid: 'a.0.b' } } } },
                    }),
                ),
                ['d w3 a.0.b read'],
            );
        });
    });

    describe('collectStateUsages', () => {
        const projects = [{ name: 'main', usages: analyzeProject(JSON.parse(JSON.stringify(PROJECT))) }];

        it('puts the place into words and links to the editor with the widget selected', () => {
            const usages = collectStateUsages({ projects, ids: ['hm-rpc.0.C.SET'] });
            assert.deepStrictEqual(usages, [
                {
                    id: 'hm-rpc.0.C.SET',
                    access: ['write'],
                    where: ['Project main', 'View Start', 'Widget w00003 (tplJquiBool)'],
                    link: '%web_protocol%://%ip%:%web_port%/vis-2/edit.html?main&widget=w00003#Start',
                },
            ]);
        });

        it('selects the group of a widget of a group and names the view parts', () => {
            const usages = collectStateUsages({
                projects,
                ids: [
                    '0_userdata.0.group',
                    '0_userdata.0.menu',
                    '0_userdata.0.background',
                    '0_userdata.0.sectionShown',
                ],
            });
            assert.deepStrictEqual(usages.map(u => [u.where.join(' › '), u.link.replace(/^.*edit\.html/, '')]).sort(), [
                ['Project main › View Start › CSS', '?main#Start'],
                [
                    'Project main › View Start › Group g00001 "Kitchen" › Widget w00006 (tplValueString)',
                    '?main&widget=g00001#Start',
                ],
                ['Project main › View Start › Menu entry', '?main#Start'],
                ['Project main › View Start › Section Heating', '?main#Start'],
            ]);
        });

        it('answers the ids with the patterns that match them', () => {
            const usages = collectStateUsages({ projects, ids: ['hm-rpc.0.X.STATE', 'hm-rpc.0.B.STATE'] });
            assert.deepStrictEqual(usages.map(u => `${u.id} ${u.where[2]}${u.pattern ? ' *' : ''}`).sort(), [
                'hm-rpc.0.*.STATE Widget w00013 (tplMaterialSwitch) *',
                'hm-rpc.0.B.STATE Widget w00002 (tplJquiBool)',
            ]);
            assert.strictEqual(collectStateUsages({ projects, ids: ['nothing.0.here'] }).length, 0);
        });

        it('gives all usages without ids', () => {
            assert.strictEqual(collectStateUsages({ projects }).length, projects[0].usages.length);
            assert.strictEqual(collectStateUsages({ projects, ids: [] }).length, projects[0].usages.length);
        });

        it('speaks the language of the request and English otherwise', () => {
            const [de] = collectStateUsages({ projects, ids: ['0_userdata.0.group'], lang: 'de' });
            assert.deepStrictEqual(de.where, [
                'Projekt main',
                'Seite Start',
                'Gruppe g00001 "Kitchen"',
                'Widget w00006 (tplValueString)',
            ]);
            const [ru] = collectStateUsages({ projects, ids: ['0_userdata.0.menu'], lang: 'ru' });
            assert.deepStrictEqual(ru.where, ['Проект main', 'Страница Start', 'Пункт меню']);
            const [xx] = collectStateUsages({ projects, ids: ['0_userdata.0.menu'], lang: 'xx' });
            assert.deepStrictEqual(xx.where, ['Project main', 'View Start', 'Menu entry']);
        });

        it('keeps the link free of anything admin would take for a placeholder', () => {
            const usages = collectStateUsages({
                projects: [
                    {
                        name: 'my house & #2',
                        usages: analyzeProject({
                            'Living Room Main': { widgets: { w1: { tpl: 'tplValueFloat', data: { oid: 'a.0.b' } } } },
                            'A/B#C 50%': { widgets: { w2: { tpl: 'tplValueFloat', data: { oid: 'a.0.b' } } } },
                        }),
                    },
                ],
            });
            assert.deepStrictEqual(
                usages.map(u => u.link.replace(/^.*edit\.html/, '')),
                ['?my house %26 %232&widget=w1#Living Room Main', '?my house %26 %232&widget=w2#A%2FB#C 50%25'],
            );
            usages.forEach(u => assert.doesNotMatch(u.link.replace(/%web_\w+%|%ip%/g, ''), /%\w+%/));
        });
    });

    describe('patternToRegExp', () => {
        it('knows wildcards and regular expressions', () => {
            assert.ok(patternToRegExp('hm-rpc.0.*.STATE').test('hm-rpc.0.ABC.STATE'));
            assert.ok(!patternToRegExp('hm-rpc.0.*.STATE').test('hm-rpc.0.ABC.LEVEL'));
            assert.ok(patternToRegExp('/^a\\.0\\./g').test('a.0.x'));
            assert.strictEqual(patternToRegExp('/(/'), null);
        });
    });

    describe('the adapter', () => {
        function prepare() {
            const adapter = createAdapter();
            const reads = [];
            adapter.readDirAsync = async () => [
                { file: 'main', isDir: true },
                { file: 'images', isDir: true },
                { file: 'readme.txt', isDir: false },
            ];
            adapter.readFileAsync = async (_ns, file) => {
                reads.push(file);
                if (file === 'main/vis-views.json') {
                    return { file: Buffer.from(JSON.stringify(PROJECT)) };
                }
                throw new Error('Not exists');
            };
            const ask = message =>
                new Promise(resolve => {
                    adapter.sendTo = (to, command, answer, callback) => resolve({ to, command, answer, callback });
                    void adapter.processMessage({
                        command: 'getStateUsages',
                        message,
                        from: 'system.adapter.admin.0',
                        callback: { id: 5 },
                    });
                });
            return { adapter, reads, ask };
        }

        it('answers with the usages of the projects in its files', async () => {
            const { ask } = prepare();
            const { to, command, answer, callback } = await ask({ ids: ['zigbee.0.lamp.state'], lang: 'en' });
            assert.strictEqual(to, 'system.adapter.admin.0');
            assert.strictEqual(command, 'getStateUsages');
            assert.deepStrictEqual(callback, { id: 5 });
            assert.deepStrictEqual(answer, {
                version: 1,
                usages: [
                    {
                        id: 'zigbee.0.lamp.state',
                        access: ['read', 'write'],
                        where: ['Project main', 'View Devices', 'Widget w00007 (tplRelSwitch)'],
                        link: '%web_protocol%://%ip%:%web_port%/vis-2/edit.html?main&widget=w00007#Devices',
                    },
                ],
            });
        });

        it('reads a project again only after its file changed', async () => {
            const { adapter, reads, ask } = prepare();
            adapter.subscribeForeignFiles = async (id, pattern) =>
                assert.deepStrictEqual([id, pattern], ['vis-2.0', '*/vis-views.json']);
            await adapter.watchProjects();

            const first = await ask(undefined);
            assert.strictEqual(first.answer.usages.length, analyzeProject(PROJECT).length);
            assert.deepStrictEqual(reads, ['images/vis-views.json', 'main/vis-views.json']);

            await ask({ ids: ['hm-rpc.0.B.STATE'] });
            assert.strictEqual(reads.length, 2);

            // another file of the project and a file of another instance change nothing
            adapter.options.fileChange('vis-2.0', 'main/vis-user.css', 10);
            adapter.options.fileChange('vis-2.1', 'main/vis-views.json', 10);
            await ask(undefined);
            assert.strictEqual(reads.length, 2);

            adapter.options.fileChange('vis-2.0', 'main/vis-views.json', 10);
            await ask(undefined);
            assert.deepStrictEqual(reads.slice(2), ['main/vis-views.json']);
        });

        it('reads the projects every time if it cannot follow their changes', async () => {
            const { adapter, reads, ask } = prepare();
            adapter.subscribeForeignFiles = async () => {
                throw new Error('no');
            };
            await adapter.watchProjects();
            await ask(undefined);
            await ask(undefined);
            assert.strictEqual(reads.filter(file => file === 'main/vis-views.json').length, 2);
        });

        it('says when a project cannot be read', async () => {
            const { adapter, ask } = prepare();
            adapter.readFileAsync = async () => ({ file: Buffer.from('{broken') });
            const { answer } = await ask(undefined);
            assert.deepStrictEqual(answer.usages, []);
            assert.match(answer.error, /Cannot analyze the project "main"/);
        });
    });
});
