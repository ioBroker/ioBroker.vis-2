const assert = require('node:assert');

const { LICENSE_WARN_MS, healthFindings, licenseEnd } = require('../build/lib/health.js');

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

const DAY = 24 * 3_600_000;
const NOW = Date.UTC(2026, 11, 16, 12, 0, 0);
const ok = { license: null, licenseEnd: null };

/** Every text of the findings is there in all 11 languages, with all placeholders filled */
function assertTexts(findings) {
    for (const finding of findings) {
        for (const texts of [finding.title, finding.message]) {
            assert.strictEqual(Object.keys(texts).length, 11, JSON.stringify(texts));
            for (const text of Object.values(texts)) {
                assert.ok(text && !/\{\w+\}/.test(text), text);
                assert.ok(text.length <= 500, text);
            }
        }
        assert.match(finding.check, /^[A-Za-z0-9_-]+$/);
    }
}

describe('Findings for the system health of admin', () => {
    it('reports nothing while all is well', () => {
        assert.deepStrictEqual(healthFindings(ok, NOW), []);
        // a license that ends in a year, and the lists that are empty
        assert.deepStrictEqual(
            healthFindings(
                { ...ok, licenseEnd: NOW + 365 * DAY, remoteWidgets: [], widgetLicenses: [], uploadError: null },
                NOW,
            ),
            [],
        );
    });

    it('reads the end of a license from the license or from the list of the license manager', () => {
        assert.strictEqual(licenseEnd({ expires: 1_800_000_000 }), 1_800_000_000_000);
        assert.strictEqual(licenseEnd({ valid_till: '2027-01-02T00:00:00.000Z' }), Date.UTC(2027, 0, 2));
        // never
        assert.strictEqual(licenseEnd({ valid_till: '0000-00-00 00:00:00' }), null);
        assert.strictEqual(licenseEnd({ expires: 0 }), null);
        assert.strictEqual(licenseEnd({}), null);
        assert.strictEqual(licenseEnd(null), null);
        assert.strictEqual(licenseEnd({ valid_till: 'soon' }), null);
    });

    it('warns 14 days before the license ends, and reports an ended one as not valid', () => {
        assert.deepStrictEqual(healthFindings({ ...ok, licenseEnd: NOW + LICENSE_WARN_MS + DAY }, NOW), []);

        const [soon] = healthFindings({ ...ok, licenseEnd: NOW + 3 * DAY }, NOW);
        assert.strictEqual(soon.check, 'licenseExpiring');
        assert.strictEqual(soon.severity, 'warning');
        assert.strictEqual(soon.lens, 'config');
        assert.strictEqual(soon.link, 'https://iobroker.net/www/pricing');
        assert.strictEqual(soon.message.de, 'Die Lizenz von vis-2 endet am 19.12.2026');
        assertTexts([soon]);

        // valid at the start, ended since: the next start finds it not valid
        const [ended] = healthFindings({ ...ok, licenseEnd: NOW - DAY }, NOW);
        assert.strictEqual(ended.check, 'licenseInvalid');
        assert.strictEqual(ended.severity, 'error');
        assert.strictEqual(ended.message.de, 'Die Lizenz von vis-2 ist nicht gültig: sie ist am 15.12.2026 abgelaufen');
        assertTexts([ended]);
    });

    it('tells why the license of vis-2 is not valid, and links to the shop only if a new one is needed', () => {
        const problems = [
            { reason: 'missing' },
            { reason: 'expired', end: NOW - 2 * DAY },
            { reason: 'otherAdapter', detail: 'iobroker.vis-2-widgets-pro' },
            { reason: 'otherVersion', detail: 'iobroker.vis@<2' },
            { reason: 'otherDevice' },
            { reason: 'freeOnCommercial' },
            { reason: 'rejected', detail: 'License is blocked' },
            { reason: 'notVerified', detail: 'getaddrinfo ENOTFOUND iobroker.net' },
            // no error to tell
            { reason: 'notVerified' },
        ];
        const findings = problems.map(license => healthFindings({ ...ok, license }, NOW)[0]);
        assertTexts(findings);
        assert.ok(findings.every(f => f.check === 'licenseInvalid' && f.severity === 'error' && f.lens === 'config'));
        assert.deepStrictEqual(
            findings.map(f => f.message.en),
            [
                'The license of vis-2 is not valid: no license was found',
                `The license of vis-2 is not valid: it ended on ${new Date(NOW - 2 * DAY).toLocaleDateString('en', { timeZone: 'UTC' })}`,
                'The license of vis-2 is not valid: it is for another adapter (iobroker.vis-2-widgets-pro)',
                'The license of vis-2 is not valid: it is for another version of the adapter (iobroker.vis@<2)',
                'The license of vis-2 is not valid: it is bound to another ioBroker system',
                'The license of vis-2 is not valid: a free license cannot be used on this device',
                'The license of vis-2 is not valid: iobroker.net rejected it (License is blocked)',
                'The license of vis-2 is not valid: it could not be checked (getaddrinfo ENOTFOUND iobroker.net)',
                'The license of vis-2 is not valid: it could not be checked',
            ],
        );
        assert.strictEqual(findings[8].message['zh-cn'], 'vis-2 的许可证无效：无法校验它');
        assert.deepStrictEqual(
            findings.map(f => f.link),
            [
                'https://iobroker.net/www/pricing',
                'https://iobroker.net/www/pricing',
                undefined,
                'https://iobroker.net/www/pricing',
                undefined,
                undefined,
                undefined,
                undefined,
                undefined,
            ],
        );
        // a license that is not valid does not also expire
        assert.strictEqual(healthFindings({ license: { reason: 'missing' }, licenseEnd: NOW + DAY }, NOW).length, 1);
    });

    it('reports widgets that cannot be loaded: a failed upload, a missing file, widgets of another host', () => {
        const failed = healthFindings(
            { ...ok, uploadError: 'Cannot write $& file', missingWidgetFile: 'widgets/basic.html' },
            NOW,
        );
        // after a failed upload only the error is known
        assert.strictEqual(failed.length, 1);
        assert.strictEqual(failed[0].check, 'widgetFilesMissing');
        assert.strictEqual(failed[0].severity, 'error');
        assert.strictEqual(failed[0].lens, 'running');
        assert.strictEqual(failed[0].subject, undefined);
        // the error is taken as it is
        assert.ok(failed[0].message.en.endsWith('(Cannot write $& file)'), failed[0].message.en);

        const findings = healthFindings(
            {
                ...ok,
                missingWidgetFile: 'widgets/basic.html',
                remoteWidgets: [{ adapter: 'wattcycle', host: 'pi5', error: 'timeout' }],
            },
            NOW,
        );
        assertTexts(findings);
        assert.deepStrictEqual(
            findings.map(f => [f.check, f.severity, f.lens, f.subject]),
            [
                ['widgetFilesMissing', 'error', 'running', 'widgets/basic.html'],
                ['widgetFilesMissing', 'error', 'running', 'wattcycle'],
            ],
        );
        assert.match(
            findings[0].message.en,
            /^The widget file widgets\/basic\.html is missing .*iobroker upload vis-2/,
        );
        assert.strictEqual(
            findings[1].message.en,
            'The widgets of wattcycle could not be fetched from host pi5, so they are not shown (timeout)',
        );
        // a long error is cut
        const [long] = healthFindings({ ...ok, uploadError: 'x'.repeat(2000) }, NOW);
        assertTexts([long]);
    });

    it('reports widget sets without a valid license, one per set, with the settings of the set as link', () => {
        const findings = healthFindings(
            {
                ...ok,
                widgetLicenses: [
                    { adapter: 'vis-2-widgets-pro', problem: { reason: 'missing' } },
                    { adapter: 'vis-2-widgets-energy', problem: { reason: 'otherDevice' } },
                ],
            },
            NOW,
        );
        assertTexts(findings);
        assert.deepStrictEqual(
            findings.map(f => [f.check, f.severity, f.lens, f.subject, f.link]),
            [
                [
                    'widgetLicenseInvalid',
                    'warning',
                    'config',
                    'vis-2-widgets-pro',
                    '#tab-instances/config/system.adapter.vis-2-widgets-pro.0',
                ],
                [
                    'widgetLicenseInvalid',
                    'warning',
                    'config',
                    'vis-2-widgets-energy',
                    '#tab-instances/config/system.adapter.vis-2-widgets-energy.0',
                ],
            ],
        );
        assert.strictEqual(
            findings[0].message.de,
            'Die Lizenz des Widget-Sets vis-2-widgets-pro ist nicht gültig: es wurde keine Lizenz gefunden',
        );
    });
});

describe('getHealth of the adapter', () => {
    it('is announced in io-package.json, and the adapter receives messages', () => {
        const ioPackage = require('../io-package.json');
        assert.strictEqual(ioPackage.common.supportedMessages.health, true);
        assert.strictEqual(ioPackage.common.messagebox, true);
    });

    it('answers with what the adapter found', async () => {
        const adapter = createAdapter();
        adapter.licenseProblem = { reason: 'rejected', detail: 'blocked' };
        adapter.uploadError = null;
        adapter.missingAfterUpload = 'widgets/jqui.html';
        // the file is still missing
        adapter.fileExistsAsync = async () => false;
        const answer = await new Promise(resolve => {
            adapter.sendTo = (to, command, message, callback) => resolve({ to, command, message, callback });
            void adapter.processMessage({
                command: 'getHealth',
                from: 'system.adapter.admin.0',
                message: { lang: 'de' },
                callback: { id: 3 },
            });
        });
        assert.strictEqual(answer.to, 'system.adapter.admin.0');
        assert.strictEqual(answer.command, 'getHealth');
        assert.deepStrictEqual(answer.callback, { id: 3 });
        assert.deepStrictEqual(
            answer.message.map(f => [f.check, f.subject]),
            [
                ['licenseInvalid', undefined],
                ['widgetFilesMissing', 'widgets/jqui.html'],
            ],
        );
    });

    it('drops a missing widget file once the file storage has it', async () => {
        const adapter = createAdapter();
        adapter.missingAfterUpload = 'widgets/jqui.html';
        adapter.fileExistsAsync = async (id, file) => id === 'vis-2' && file === 'widgets/jqui.html';
        assert.deepStrictEqual(await adapter.healthAnswer(), []);
        assert.strictEqual(adapter.missingAfterUpload, null);
    });

    it('keeps why the license check failed', async () => {
        const adapter = createAdapter();
        adapter.getForeignObjectAsync = async () => ({ common: { version: '2.20.19' } });
        const license = { name: 'iobroker.vis', version: '2', type: 'commercial', invoice: 'x', uuid: '' };

        const end = Math.floor(Date.now() / 1000) - 3600;
        assert.deepStrictEqual(await adapter.checkLicense({ ...license, expires: end }, 'u'.repeat(36), null, 'vis'), {
            reason: 'expired',
            end: end * 1000,
        });
        const future = Math.floor(Date.now() / 1000) + 3600;
        assert.deepStrictEqual(
            await adapter.checkLicense(
                { ...license, expires: future, name: 'iobroker.knx' },
                'u'.repeat(36),
                null,
                'vis',
            ),
            { reason: 'otherAdapter', detail: 'iobroker.knx' },
        );
        assert.deepStrictEqual(
            await adapter.checkLicense({ ...license, expires: future, uuid: 'other' }, 'u'.repeat(36), null, 'vis'),
            { reason: 'otherDevice' },
        );
        // a private license is valid only after iobroker.net said so
        assert.deepStrictEqual(
            await adapter.checkLicense(
                { ...license, expires: future, type: 'private' },
                'u'.repeat(36),
                new Error('getaddrinfo ENOTFOUND iobroker.net'),
                'vis',
            ),
            { reason: 'notVerified', detail: 'getaddrinfo ENOTFOUND iobroker.net' },
        );
        assert.strictEqual(
            await adapter.checkLicense({ ...license, expires: future }, 'u'.repeat(36), null, 'vis'),
            null,
        );
        // a license that cannot be decoded, while iobroker.net cannot be reached
        assert.deepStrictEqual(await adapter.check('no.jwt.here', 'u'.repeat(36), new Error('timeout'), 'vis'), {
            reason: 'notVerified',
            detail: 'timeout',
        });
    });

    it('keeps the licenses of widget sets that are not valid, and forgets them when the license changes', async () => {
        const adapter = createAdapter();
        adapter.widgetInstances = { 'vis-2-widgets-pro': '1.0.0' };
        adapter.checkL = async () => ({ problem: { reason: 'otherDevice' }, end: null });

        assert.strictEqual(await adapter.checkWidgetLicense('LICENSE', false, 'vis-2-widgets-pro'), false);
        // not a widget set: anyone may ask for any adapter
        assert.strictEqual(await adapter.checkWidgetLicense('LICENSE', false, 'knx'), false);
        let findings = await adapter.healthAnswer();
        assert.deepStrictEqual(
            findings.map(f => [f.check, f.subject]),
            [['widgetLicenseInvalid', 'vis-2-widgets-pro']],
        );

        // another instance, or the same license: kept
        adapter.forgetWidgetLicense('vis-2-widgets-pro', 'system.adapter.vis-2-widgets-pro.1', { native: {} });
        adapter.forgetWidgetLicense('vis-2-widgets-pro', 'system.adapter.vis-2-widgets-pro.0', {
            native: { license: 'LICENSE', useLicenseManager: false },
        });
        assert.strictEqual((await adapter.healthAnswer()).length, 1);
        // a new license is not known until a browser asks again
        adapter.forgetWidgetLicense('vis-2-widgets-pro', 'system.adapter.vis-2-widgets-pro.0', {
            native: { license: 'NEW', useLicenseManager: false },
        });
        assert.deepStrictEqual(await adapter.healthAnswer(), []);

        // a valid license clears it
        adapter.checkL = async () => ({ problem: null, end: null });
        adapter.rememberWidgetLicense('vis-2-widgets-pro', 'x', { reason: 'missing' });
        assert.strictEqual(await adapter.checkWidgetLicense('NEW', false, 'vis-2-widgets-pro'), true);
        assert.deepStrictEqual(await adapter.healthAnswer(), []);

        // an adapter that no longer brings widgets is not reported
        adapter.rememberWidgetLicense('vis-2-widgets-pro', 'x', { reason: 'missing' });
        adapter.widgetInstances = {};
        findings = await adapter.healthAnswer();
        assert.deepStrictEqual(findings, []);
    });
});
