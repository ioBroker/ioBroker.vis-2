const assert = require('node:assert');

const { buildVisuAppCode, getAddresses, projectForCode } = require('../build/lib/visuApp.js');

const PASSWORD = 'pa|ss|https:wörd';

const web = (n, native = {}, common = {}) => ({
    _id: `system.adapter.web.${n}`,
    type: 'instance',
    common: { enabled: true, host: 'pi', ...common },
    native: { port: 8082 + n, bind: '0.0.0.0', secure: false, auth: false, ...native },
});
const cloud = (n, native = {}, common = {}) => ({
    _id: `system.adapter.cloud.${n}`,
    type: 'instance',
    common: { enabled: true, host: 'pi', ...common },
    native: { useCredentials: true, server: 'iobroker.pro', ...native },
});
const ipv4 = (address, internal = false) => ({ family: 'IPv4', internal, address, netmask: '255.255.255.0' });
const HOST = {
    native: {
        hardware: {
            networkInterfaces: {
                lo: [ipv4('127.0.0.1', true)],
                docker0: [ipv4('172.17.0.1')],
                tun0: [ipv4('100.64.0.5')],
                eth0: [{ family: 'IPv6', internal: false, address: 'fe80::1' }, ipv4('192.168.1.10')],
            },
        },
    },
};

function createDeps({ webs = [web(0)], clouds = [], alive = true, answer, host = HOST } = {}) {
    const asked = [];
    const log = [];
    return {
        asked,
        log,
        getObject: async id => (id === 'system.host.pi' ? host : null),
        getInstances: async adapter => (adapter === 'web' ? webs : clouds),
        isAlive: async () => alive,
        sendTo: async (instance, command, message) => {
            asked.push({ instance, command, message });
            if (answer instanceof Error) {
                throw answer;
            }
            // as cloud does it
            return answer ?? btoa(`iotConfig|port:1|ips:|cu:me@example.com|cp:${PASSWORD}|https:false|auth:false`);
        },
        debug: text => log.push(text),
    };
}

const read = code => Buffer.from(code, 'base64').toString('utf8');

describe('QR code for the app ioBroker Visu', () => {
    it('names the web instance, vis-2 and the project', async () => {
        assert.strictEqual(
            read(await buildVisuAppCode(createDeps(), 'main')),
            'iotConfig|port:8082|ips:192.168.1.10/255.255.255.0,100.64.0.5/255.255.255.0|cu:|cp:|https:false|auth:false|app:vis-2|project:main',
        );
    });

    it('encodes the project as in a URL and leaves it out if there is none', async () => {
        assert.match(
            read(await buildVisuAppCode(createDeps(), 'Küche|1 & 2')),
            /\|app:vis-2\|project:K%C3%BCche%7C1%20%26%202$/,
        );
        assert.match(read(await buildVisuAppCode(createDeps(), '')), /\|app:vis-2$/);
    });

    it('takes the account from the line of the cloud instance', async () => {
        const deps = createDeps({ clouds: [cloud(0, { credentialType: 'manager', credentialId: 'pro' })] });
        assert.ok(read(await buildVisuAppCode(deps, 'main')).includes(`|cu:me@example.com|cp:${PASSWORD}|https:false|`));
        assert.deepStrictEqual(deps.asked, [
            {
                instance: 'cloud.0',
                command: 'qrCode',
                message: { instance: 'web.0', credentialType: 'manager', credentialId: 'pro' },
            },
        ]);
    });

    it('does not ask a cloud instance whose account the app cannot use', async () => {
        for (const options of [
            { clouds: [cloud(0, { server: 'iobroker.net' })] },
            { clouds: [cloud(0, { useCredentials: false })] },
            { clouds: [cloud(0)], alive: false },
            // cloud refuses it
            { clouds: [cloud(0)], webs: [web(0, { secure: true, auth: true })] },
        ]) {
            const deps = createDeps(options);
            assert.match(read(await buildVisuAppCode(deps, 'main')), /\|cu:\|cp:\|/);
            assert.deepStrictEqual(deps.asked, []);
        }
    });

    it('makes a code for the local network if the cloud instance has a problem', async () => {
        for (const answer of [{ error: 'error_credentials' }, new Error('timeout'), '']) {
            const deps = createDeps({ clouds: [cloud(0)], answer });
            assert.match(read(await buildVisuAppCode(deps, 'main')), /\|cu:\|cp:\|https:false\|auth:false\|app:vis-2\|/);
            assert.ok(!deps.log.join().includes(PASSWORD));
        }
    });

    it('takes the first enabled web instance', async () => {
        const webs = [web(10), web(2, { secure: true, auth: true }), web(1, {}, { enabled: false })];
        assert.match(
            read(await buildVisuAppCode(createDeps({ webs }), '')),
            /^iotConfig\|port:8084\|.*\|https:true\|auth:true\|app:vis-2$/,
        );
        assert.strictEqual(await buildVisuAppCode(createDeps({ webs: [] }), ''), '');
    });

    it('names only addresses another device can reach', async () => {
        const deps = createDeps();
        assert.deepStrictEqual(await getAddresses(deps, web(0, { bind: '192.168.1.77' })), ['192.168.1.77']);
        assert.deepStrictEqual(await getAddresses(deps, web(0, { bind: '127.0.0.1' })), []);
        assert.deepStrictEqual(await getAddresses(createDeps({ host: null }), web(0)), []);
        // better than nothing
        const docker = { native: { hardware: { networkInterfaces: { docker0: [ipv4('172.17.0.1')] } } } };
        assert.deepStrictEqual(await getAddresses(createDeps({ host: docker }), web(0)), ['172.17.0.1/255.255.255.0']);
    });

    it('chooses a project that exists', () => {
        assert.strictEqual(projectForCode(['a', 'main', 'b'], 'b'), 'b');
        assert.strictEqual(projectForCode(['a', 'main'], 'deleted'), 'main');
        assert.strictEqual(projectForCode(['a', 'b']), 'a');
        assert.strictEqual(projectForCode([]), '');
    });
});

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

describe('The tab "App" of the instance settings', () => {
    let adapter;
    let answers;

    beforeEach(() => {
        adapter = createAdapter();
        answers = [];
        adapter.sendTo = (_to, _command, answer) => answers.push(answer);
        adapter.getForeignObjectAsync = async id => (id === 'system.host.pi' ? HOST : null);
        adapter.getForeignObjectsAsync = async pattern =>
            pattern === 'system.adapter.web.*' ? { 'system.adapter.web.0': web(0) } : {};
        adapter.readDirAsync = async () => [
            { file: 'kitchen', isDir: true },
            { file: 'images', isDir: true },
            { file: '_data.json', isDir: false },
        ];
        adapter.fileExistsAsync = async (_id, file) => file === 'kitchen/vis-views.json';
    });

    const ask = (command, message, from = 'system.adapter.admin.0') =>
        adapter.processMessage({ command, message, from, callback: { id: 1 } });

    it('lists the projects', async () => {
        await ask('visuAppProjects');
        assert.deepStrictEqual(answers, [[{ label: 'kitchen', value: 'kitchen' }]]);
    });

    it('answers with the code only to admin', async () => {
        await ask('qrCode', { project: '' });
        await ask('qrCode', { project: 'kitchen' }, 'system.adapter.web.0');
        assert.match(read(answers[0]), /\|app:vis-2\|project:kitchen$/);
        assert.strictEqual(answers[1], '');
    });
});
