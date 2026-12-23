const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
    collectWidgetReport,
    readVis1Templates,
    renderWidgetReport,
    REPORTED_BY_HEALTH,
    widgetHealthFindings,
    widgetReportJson,
    reportLanguage,
} = require('../build/lib/widgetReport.js');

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

/** Send a message to the adapter and wait for its answer */
function ask(adapter, command, message) {
    return new Promise(resolve => {
        adapter.sendTo = (to, cmd, answer, callback) => resolve({ to, cmd, answer, callback });
        void adapter.processMessage({ command, message, from: 'system.adapter.admin.0', callback: { id: 1 } });
    });
}

function write(file, content) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content));
}

function instance(id, common) {
    return { _id: `system.adapter.${id}`, type: 'instance', common: { host: 'vis-host', version: '1.0.0', ...common } };
}

const TEMPLATE = (id, name) =>
    `<script id="${id}" type="text/ejs" class="vis-tpl" data-vis-set="x" data-vis-name="${name}"\n` +
    `        data-vis-prev='<div class="a"><img src="x.png"></div>'>\n<div></div>\n</script>\n`;

const MANIFEST_19 = { shared: [{ name: 'react', version: '19.3.1' }, { name: 'react/jsx-runtime' }] };
const MANIFEST_18 = { shared: [{ name: 'react', version: '18.3.1' }] };

const COMPONENT = {
    manifestVersion: 1,
    tag: 'iob-tile',
    name: { en: 'Tile', de: 'Kachel' },
    module: 'tile.js',
    settings: { type: 'panel', items: {} },
};

/** An installation with one example of everything the report knows */
function createSystem() {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vis-2-report-'));
    const www = path.join(root, 'www');
    const remoteDir = path.join(root, 'data', 'remote-widgets');

    // vis-2 itself runs on React 19
    write(path.join(www, 'mf-manifest.json'), { shared: [{ name: 'react', version: '19.3.1' }] });
    // the built-in HTML sets are no sets of their own
    write(path.join(www, 'widgets', 'basic.html'), '<script type="text/javascript">x()</script>');

    // vis-1: a good set, an uploaded one without widgets, and a copy from another host of an older version
    write(path.join(www, 'widgets', 'hqwidgets.html'), TEMPLATE('tplHqButton', 'On/Off') + TEMPLATE('tplHqLamp', ''));
    write(path.join(www, 'widgets', 'empty.html'), '<div></div>');
    write(path.join(www, 'widgets', 'farset.html'), TEMPLATE('tplFar', 'Far'));
    const hq = { path: path.join(root, 'adapters', 'iobroker.vis-hqwidgets'), name: 'iobroker.vis-hqwidgets' };
    write(path.join(hq.path, 'widgets', 'hqwidgets.html'), '');
    // a file that no adapter is named after: the build drops it
    write(path.join(hq.path, 'widgets', 'otherName.html'), '');
    const empty = { path: path.join(root, 'adapters', 'iobroker.empty'), name: 'iobroker.empty' };
    const far = { path: path.join(remoteDir, 'iobroker.farset'), name: 'iobroker.farset' };
    write(path.join(far.path, 'remote.json'), { host: 'far-host', version: '1.0.0' });
    // vis-google-fonts brings only fonts, no widgets
    write(
        path.join(www, 'widgets', 'google-fonts.html'),
        '<style>\n@font-face {\n\tfont-family: Alegreya-Black;\n\tsrc: url(widgets/google-fonts/fonts/A.ttf);\n}\n</style>\n',
    );
    const fonts = { path: path.join(root, 'adapters', 'iobroker.vis-google-fonts'), name: 'iobroker.vis-google-fonts' };

    // react: one fine, one for React 18, one without manifest, one in developer mode, two with the same name
    write(path.join(www, 'widgets', 'material', 'customWidgets.js'), '');
    write(path.join(www, 'widgets', 'material', 'mf-manifest.json'), MANIFEST_19);
    write(path.join(www, 'widgets', 'old', 'customWidgets.js'), '');
    write(path.join(www, 'widgets', 'old', 'mf-manifest.json'), MANIFEST_18);
    write(path.join(www, 'widgets', 'plain', 'customWidgets.js'), '');
    write(path.join(www, 'widgets', 'twin', 'customWidgets.js'), '');
    write(path.join(www, 'widgets', 'twin', 'mf-manifest.json'), MANIFEST_19);
    write(path.join(www, 'widgets', 'twin2', 'customWidgets.js'), '');
    write(path.join(www, 'widgets', 'twin2', 'mf-manifest.json'), MANIFEST_19);
    const set = (name, url, extra) => ({ [name]: { name, url, components: ['A', 'B'], ...extra } });

    const instances = [
        instance('vis-2.0', {}),
        instance('vis-hqwidgets.0', {}),
        instance('empty.0', { restartAdapters: ['vis-2'] }),
        instance('farset.0', { host: 'far-host', version: '1.1.0', restartAdapters: ['vis-2'] }),
        // vis-1 widgets on another host that could not be fetched
        instance('lost.0', { host: 'off-host', restartAdapters: ['vis-2'] }),
        instance('vis-2-widgets-material.0', {
            visWidgets: set('vis2materialWidgets', 'material/customWidgets.js', { i18n: true }),
        }),
        instance('vis-2-widgets-material.1', {
            visWidgets: set('vis2materialWidgets', 'material/customWidgets.js', { i18n: true }),
        }),
        instance('old.0', { visWidgets: set('oldWidgets', 'old/customWidgets.js') }),
        instance('plain.0', { visWidgets: set('plainWidgets', 'plain/customWidgets.js') }),
        instance('dev.0', { visWidgets: set('devWidgets', 'http://localhost:4173/customWidgets.js') }),
        instance('missing.0', { visWidgets: set('missingWidgets', 'missing/customWidgets.js') }),
        instance('twin.0', { visWidgets: set('twinWidgets', 'twin/customWidgets.js') }),
        instance('twin2.0', { visWidgets: set('twinWidgets', 'twin2/customWidgets.js') }),
        instance('vis1only.0', {
            visWidgets: set('onlyForVis1', 'vis1only/customWidgets.js', { ignoreInVersions: [2] }),
        }),
        // web components: a good one, one whose module is missing, a broken one, and the same tag twice
        instance('tiles.0', {
            webComponents: [
                'webcomponents/tile.json',
                'webcomponents/old.js',
                // the short form of a manifest (@iobroker/web-components 0.8)
                { manifest: 'webcomponents/lamp.json', tag: 'iob-lamp', name: { en: 'Lamp' } },
                { tag: 'iob-nothing' },
            ],
        }),
        instance('broken.0', { webComponents: ['wc/missing.json', 'wc/bad.json', 'wc/nomodule.json'] }),
        instance('copy.0', { webComponents: ['wc/tile.json'] }),
    ];

    const adminFiles = {
        'tiles.admin/webcomponents/tile.json': JSON.stringify(COMPONENT),
        'tiles.admin/webcomponents/tile.js': '',
        'tiles.admin/webcomponents/lamp.json': JSON.stringify({ ...COMPONENT, tag: 'iob-lamp', name: 'Lamp' }),
        'broken.admin/wc/bad.json': '{ not json',
        'broken.admin/wc/nomodule.json': JSON.stringify({ ...COMPONENT, tag: 'iob-x', module: undefined }),
        'copy.admin/wc/tile.json': JSON.stringify({ ...COMPONENT, module: 'missing.js' }),
    };

    // the files the upload did not write
    const notUploaded = new Set(['widgets/empty.html', 'widgets/material/customWidgets.js']);

    return {
        root,
        source: {
            instances,
            ownHost: 'vis-host',
            canFetchRemote: true,
            enabledList: [hq, empty, far, fonts].map(entry => ({
                ...entry,
                pack: { common: { version: entry === far ? '1.1.0' : '1.0.0' } },
            })),
            htmlSets: ['basic', 'hqwidgets', 'empty', 'farset', 'google-fonts'],
            wwwDir: www,
            remoteDir,
            building: false,
            version: '2.20.19',
            storageExists: async file => !notUploaded.has(file),
            readAdminFile: async (adapter, file) => adminFiles[`${adapter}.admin/${file}`] ?? null,
            adminFileExists: async (adapter, file) => `${adapter}.admin/${file}` in adminFiles,
        },
    };
}

function find(report, kind, name) {
    const set = report.sets.find(item => item.kind === kind && item.name === name);
    assert.ok(set, `${kind} ${name} is listed`);
    return set;
}

function codes(set) {
    return set.problems.map(problem => problem.code).sort();
}

describe('widget report', () => {
    let system;
    let report;

    before(async () => {
        system = createSystem();
        report = await collectWidgetReport(system.source);
    });

    after(() => fs.rmSync(system.root, { recursive: true, force: true }));

    it('reads the templates of a vis-1 set, also with a > in a value', () => {
        const preview = '<div class="a"><img src="x.png"></div>';
        assert.deepStrictEqual(readVis1Templates(TEMPLATE('tplA', 'Lamp') + TEMPLATE('tplB', '')), [
            { name: 'Lamp', preview },
            { name: 'tplB', preview },
        ]);
        assert.deepStrictEqual(readVis1Templates('<script type="text/javascript" id="x"></script>'), []);
    });

    it('takes the React of vis-2 from its own federation manifest', () => {
        assert.strictEqual(report.react, '19.3.1');
    });

    it('lists the sets vis-2 brings itself, but not its HTML files', () => {
        for (const name of ['basic', 'jqui', 'swipe', 'relative', 'absolute']) {
            assert.deepStrictEqual(find(report, 'vis-2', name).problems, []);
        }
        assert.ok(!report.sets.some(set => set.kind === 'vis-1' && set.name === 'basic'));
    });

    it('checks the vis-1 sets', () => {
        const hq = find(report, 'vis-1', 'hqwidgets');
        assert.strictEqual(hq.adapter, 'vis-hqwidgets');
        assert.deepStrictEqual(hq.widgets, ['On/Off', 'tplHqLamp']);
        assert.deepStrictEqual(hq.problems, []);

        assert.deepStrictEqual(codes(find(report, 'vis-1', 'empty')), ['noWidgets', 'notUploaded']);
        assert.deepStrictEqual(find(report, 'vis-1', 'farset').problems, [
            { level: 'warning', code: 'remoteOld', args: ['1.0.0', 'far-host'] },
        ]);
        assert.deepStrictEqual(find(report, 'vis-1', 'otherName').problems, [
            { level: 'error', code: 'nameMismatch', args: ['otherName'] },
        ]);
        assert.deepStrictEqual(find(report, 'vis-1', 'lost').problems, [
            { level: 'warning', code: 'remoteUnavailable', args: ['off-host'] },
        ]);
    });

    it('does not miss widgets in google-fonts, which brings only fonts', () => {
        const fonts = find(report, 'vis-1', 'google-fonts');
        assert.strictEqual(fonts.adapter, 'vis-google-fonts');
        assert.deepStrictEqual(fonts.widgets, []);
        assert.deepStrictEqual(fonts.problems, []);
    });

    it('checks the React sets', () => {
        const material = report.sets.filter(set => set.name === 'vis2materialWidgets');
        assert.strictEqual(material.length, 1, 'two instances of an adapter are one set');
        assert.strictEqual(material[0].react, '19.3.1');
        assert.deepStrictEqual(codes(material[0]), ['i18nMissing', 'notUploaded']);

        assert.deepStrictEqual(find(report, 'react', 'oldWidgets').problems, [
            { level: 'error', code: 'jsxRuntime', args: ['19'] },
        ]);
        assert.deepStrictEqual(codes(find(report, 'react', 'plainWidgets')), ['noManifest']);
        assert.deepStrictEqual(codes(find(report, 'react', 'devWidgets')), ['developerMode']);
        assert.deepStrictEqual(find(report, 'react', 'missingWidgets').problems, [
            { level: 'error', code: 'fileMissing', args: ['widgets/missing/customWidgets.js'] },
        ]);
        assert.deepStrictEqual(codes(find(report, 'react', 'onlyForVis1')), ['vis1Only']);

        const twins = report.sets.filter(set => set.name === 'twinWidgets');
        assert.deepStrictEqual(
            twins.map(set => set.problems[0].args[0]).sort(),
            ['twin', 'twin2'],
            'each names the other adapter',
        );
    });

    it('checks the web components', () => {
        const tiles = find(report, 'web-components', 'tiles');
        assert.deepStrictEqual(tiles.widgets, ['Tile <iob-tile>', 'old.js', 'Lamp <iob-lamp>']);
        assert.deepStrictEqual(codes(tiles), ['duplicateTag', 'manifestInvalid', 'moduleManifest']);
        assert.deepStrictEqual(tiles.problems.find(problem => problem.code === 'manifestInvalid').args, [
            'common.webComponents[3]',
            'names no manifest file',
        ]);

        const broken = find(report, 'web-components', 'broken');
        assert.deepStrictEqual(codes(broken), ['manifestInvalid', 'manifestInvalid', 'manifestMissing']);
        assert.match(broken.problems.find(problem => problem.args[1]?.includes('module')).args[1], /module/);

        assert.deepStrictEqual(codes(find(report, 'web-components', 'copy')), ['duplicateTag', 'moduleMissing']);
    });

    it('puts the sets with errors first', () => {
        const levels = report.sets.map(set =>
            set.problems.some(p => p.level === 'error') ? 0 : set.problems.some(p => p.level === 'warning') ? 1 : 2,
        );
        assert.deepStrictEqual(
            levels,
            [...levels].sort((a, b) => a - b),
        );
    });

    it('renders an HTML table with everything of other adapters escaped', async () => {
        const source = createSystem().source;
        source.instances.push(
            instance('evil.0', {
                version: '<img src=x onerror=alert(1)>',
                visWidgets: { x: { name: '<script>alert(1)</script>', url: 'http://"><b>', components: ['<i>'] } },
            }),
        );
        const html = renderWidgetReport(await collectWidgetReport(source), 'de');
        assert.ok(!html.includes('<script>alert'), 'no script of an adapter');
        assert.ok(!html.includes('<img src=x'), 'no tag of an adapter');
        assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
        assert.match(html, /<th>Widget-Set<\/th>/);
        assert.match(html, /Entwicklermodus: geladen von http:\/\/&quot;&gt;&lt;b&gt;/);
        assert.match(html, /vis-2 <span class="vis2-wr-dim">\(eingebaut\)<\/span>/);
        assert.match(html, /\d+ Fehler<\/b>, <b[^>]*>\d+ Warnungen<\/b>/);

        const one = renderWidgetReport(
            {
                building: false,
                react: '19',
                sets: [
                    {
                        name: 'a',
                        kind: 'react',
                        adapter: 'a',
                        version: '1',
                        problems: [{ level: 'warning', code: 'noWidgets' }],
                    },
                ],
            },
            'de',
        );
        assert.match(one, />1 Warnung<\/b>/);
    });

    it('gives the texts in JSON and falls back to English', () => {
        assert.strictEqual(reportLanguage('xx'), 'en');
        const json = widgetReportJson(report, reportLanguage('en'));
        const old = json.sets.find(set => set.name === 'oldWidgets');
        assert.strictEqual(
            old.problems[0].text,
            'Built for React 18, does not run with React 19: the adapter has to be updated',
        );
    });

    it('gives the errors and warnings as findings of the system health', () => {
        const findings = widgetHealthFindings(report, 'vis-2.0');
        const problems = report.sets
            .flatMap(set => set.problems)
            .filter(problem => problem.level !== 'info' && !REPORTED_BY_HEALTH.includes(problem.code));
        assert.strictEqual(findings.length, problems.length, 'one finding per error or warning');
        assert.ok(!findings.some(finding => finding.check === 'remoteCopy' || finding.check === 'noManifest'));
        // lib/health.ts reports these from the last build
        assert.ok(report.sets.some(set => set.problems.some(problem => problem.code === 'notUploaded')));
        assert.ok(!findings.some(finding => REPORTED_BY_HEALTH.includes(finding.check)));

        for (const finding of findings) {
            assert.match(finding.check, /^[A-Za-z0-9_-]{1,64}$/);
            assert.ok(['error', 'warning'].includes(finding.severity));
            assert.strictEqual(finding.link, '#tab-instances/config/system.adapter.vis-2.0/widgets');
            for (const lang of ['en', 'de', 'ru', 'pt', 'nl', 'fr', 'it', 'es', 'pl', 'uk', 'zh-cn']) {
                assert.ok(
                    finding.title[lang] && finding.title[lang] !== finding.check,
                    `title ${finding.check} ${lang}`,
                );
                assert.ok(finding.message[lang].length <= 500, `message ${finding.check} ${lang}`);
                assert.ok(finding.title[lang].length <= 120, `title ${finding.check} ${lang}`);
            }
        }
        // admin shows only the first finding of a kind and subject
        const keys = findings.map(finding => `${finding.check}/${finding.subject}`);
        assert.strictEqual(new Set(keys).size, keys.length, 'the subjects of a kind differ');

        const old = findings.find(finding => finding.check === 'jsxRuntime');
        assert.strictEqual(old.severity, 'error');
        assert.strictEqual(old.lens, 'running');
        assert.strictEqual(old.subject, 'old/oldWidgets');
        assert.strictEqual(old.title.de, 'Widget-Sets für ein älteres React');
        assert.strictEqual(
            old.message.en,
            'oldWidgets (old 1.0.0): Built for React 18, does not run with React 19: the adapter has to be updated',
        );
        assert.strictEqual(findings.find(finding => finding.check === 'developerMode').lens, 'config');

        const manifests = findings.filter(finding => finding.check === 'manifestInvalid').map(f => f.subject);
        assert.deepStrictEqual(manifests.sort(), [
            'broken/wc/bad.json',
            'broken/wc/nomodule.json',
            'tiles/common.webComponents[3]',
        ]);
        const missing = findings.find(finding => finding.check === 'manifestMissing');
        assert.strictEqual(missing.subject, 'broken.admin/wc/missing.json');
        assert.match(
            missing.message.en,
            /^broken 1\.0\.0: .*\. Update the adapter; if that does not help, tell its developer\.$/,
        );
    });

    it('has no finding when all is well', () => {
        const ok = {
            building: false,
            react: '19',
            sets: [{ name: 'basic', kind: 'vis-2', adapter: 'vis-2', version: '2', problems: [] }],
        };
        assert.deepStrictEqual(widgetHealthFindings(ok, 'vis-2.0'), []);
    });

    it('answers getHealth, from the last check while the sets are read', async () => {
        const adapter = createAdapter();
        let calls = 0;
        adapter.widgetReport = async () => {
            calls++;
            return report;
        };
        const first = await ask(adapter, 'getHealth', { lang: 'de' });
        assert.strictEqual(first.cmd, 'getHealth');
        assert.deepStrictEqual(first.callback, { id: 1 });
        assert.deepStrictEqual(first.answer, widgetHealthFindings(report, 'vis-2.0'));

        // a set half copied is no finding: the last complete check is given
        adapter.synchronizing = true;
        adapter.widgetReport = async () => assert.fail('no check while the sets are read');
        assert.deepStrictEqual((await ask(adapter, 'getHealth', { lang: 'en' })).answer, first.answer);
        assert.strictEqual(calls, 1);

        // a failing check gives the last findings too, and none without them: the other findings still come
        adapter.synchronizing = false;
        adapter.widgetReport = async () => {
            throw new Error('file storage gone');
        };
        assert.deepStrictEqual((await ask(adapter, 'getHealth', {})).answer, first.answer);
        const fresh = createAdapter();
        fresh.widgetReport = adapter.widgetReport;
        fresh.licenseProblem = { reason: 'missing' };
        assert.deepStrictEqual(
            (await ask(fresh, 'getHealth', {})).answer.map(finding => finding.check),
            ['licenseInvalid'],
        );
    });

    it('does not miss the upload while the sets are read: it comes at the end', async () => {
        const { root, source } = createSystem();
        try {
            source.building = true;
            const building = await collectWidgetReport(source);
            assert.strictEqual(building.building, true);
            const all = building.sets.flatMap(set => set.problems.map(problem => problem.code));
            assert.ok(!all.includes('notUploaded'), 'no notUploaded while building');
            assert.ok(!all.includes('nameMismatch'), 'no nameMismatch while building');
            assert.ok(all.includes('jsxRuntime'), 'the other checks still run');
        } finally {
            fs.rmSync(root, { recursive: true, force: true });
        }
    });

    it('says when the sets are being read and when there are none', () => {
        const html = renderWidgetReport({ building: true, react: '19', sets: [] }, 'en');
        assert.match(html, /reading the widget sets right now/);
        assert.match(html, /No widget sets found/);
    });
});
