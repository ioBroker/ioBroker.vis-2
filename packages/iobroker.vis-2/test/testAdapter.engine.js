const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert');
const setup = require('@iobroker/legacy-testing');

let objects = null;
let states = null;
let onStateChanged = null;

const adapterShortName = setup.adapterName.substring(setup.adapterName.indexOf('.') + 1);
const runningMode = require('../io-package.json').common.mode;

function checkConnectionOfAdapter(cb, counter) {
    counter = counter || 0;
    console.log(`Try check #${counter}`);
    if (counter > 30) {
        cb && cb('Cannot check connection');
        return;
    }

    states.getState(`system.adapter.${adapterShortName}.0.alive`, (err, state) => {
        err && console.error(err);
        if (state && state.val) {
            cb && cb();
        } else {
            setTimeout(() => checkConnectionOfAdapter(cb, counter + 1), 1000);
        }
    });
}

function getState(id) {
    return new Promise((resolve, reject) => states.getState(id, (err, state) => (err ? reject(err) : resolve(state))));
}

/**
 * Wait until vis-2 has written `info.uploaded` after `after`, which it does at the end of every build that uploaded
 *
 * @param {number} after - the time of the last build seen
 * @param {number} seconds - how long to wait
 * @returns {Promise<number>} the time of the new build
 */
async function waitForUpload(after, seconds) {
    for (let i = 0; i < seconds; i++) {
        const state = await getState(`${adapterShortName}.0.info.uploaded`);
        if (state?.val && state.ts > after) {
            return state.ts;
        }
        await new Promise(resolve => setTimeout(resolve, 1000));
    }
    throw new Error(`${adapterShortName} did not upload its files within ${seconds} seconds`);
}

async function restartAdapter(beforeStart) {
    await setup.stopAdapter();
    beforeStart?.();
    setup.startAdapter(objects, states);
}

describe(`Test ${adapterShortName} adapter`, function () {
    before(`Test ${adapterShortName} adapter: Start js-controller`, function (_done) {
        this.timeout(600000); // because of the first installation from npm

        setup.setOptions({
            rootDir: path.normalize(`${__dirname}/../`).replace(/\\/g, '/'), // the adapter folder
        });

        setup.setupController(async () => {
            const config = await setup.getAdapterConfig();
            // enable adapter
            config.common.enabled = true;
            config.common.loglevel = 'debug';

            //config.native.dbtype   = 'sqlite';

            await setup.setAdapterConfig(config.common, config.native);

            setup.startController(
                true,
                (id, obj) => {},
                (id, state) => onStateChanged && onStateChanged(id, state),
                (_objects, _states) => {
                    objects = _objects;
                    states = _states;
                    _done();
                },
            );
        });
    });

    it(`Test ${adapterShortName} instance object: it must exists`, function (done) {
        objects.getObject(`system.adapter.${adapterShortName}.0`, (err, obj) => {
            assert(err === null);
            assert(typeof obj === 'object');
            assert(obj !== null && obj !== undefined);
            done();
        });
    });

    it(`Test ${adapterShortName} adapter: Check if adapter started`, function (done) {
        this.timeout(60000);
        checkConnectionOfAdapter(res => {
            if (res) {
                console.log(res);
            }
            if (runningMode === 'daemon') {
                assert(res !== 'Cannot check connection');
            } else {
                //??
            }
            done();
        });
    });
    /**/

    it(`Test ${adapterShortName} adapter: repairs the datapoints channel without changing its children`, async function () {
        this.timeout(60000);
        const parentId = `${adapterShortName}.0.datapoints`;
        const childId = `${parentId}.__parent_regression__`;
        assert.strictEqual((await objects.getObjectAsync(parentId))?.type, 'channel');
        await objects.setObjectAsync(childId, {
            type: 'state',
            common: { name: 'Regression count', type: 'number', role: 'value', read: true, write: false },
            native: {},
        });
        await states.setStateAsync(childId, { val: 3, ack: true });
        try {
            await setup.stopAdapter();
            await objects.delObjectAsync(parentId);
            assert.ok(!(await objects.getObjectAsync(parentId)));
            setup.startAdapter(objects, states);
            for (let i = 0; i < 300 && !(await objects.getObjectAsync(parentId)); i++) {
                await new Promise(resolve => setTimeout(resolve, 100));
            }
            assert.strictEqual((await objects.getObjectAsync(parentId))?.type, 'channel');
            assert.strictEqual((await objects.getObjectAsync(childId))?.type, 'state');
            assert.strictEqual((await states.getStateAsync(childId))?.val, 3);
            assert.strictEqual((await states.getStateAsync(childId))?.ack, true);
        } finally {
            await states.delState(childId);
            await objects.delObjectAsync(childId);
        }
    });

    it(`Test ${adapterShortName} adapter: uploads a widget set again that is missing in the file storage`, async function () {
        this.timeout(600000);
        const lastUpload = await waitForUpload(0, 300);
        assert(await objects.fileExists('vis-2', 'widgets/basic.html'), 'widgets/basic.html was not uploaded');

        // what a restart during the upload of a new widget set left behind before #697
        await objects.unlinkAsync('vis-2', 'widgets/basic.html');
        await restartAdapter();

        await waitForUpload(lastUpload, 300);
        assert(await objects.fileExists('vis-2', 'widgets/basic.html'), 'widgets/basic.html was not uploaded again');
    });

    it(`Test ${adapterShortName} adapter: uploads a file again that changed on disk after the last upload`, async function () {
        this.timeout(600000);
        const lastUpload = await waitForUpload(0, 300);
        const file = path.join(
            __dirname,
            `../tmp/node_modules/iobroker.${adapterShortName}/www/widgets/basic/doc.html`,
        );

        // what a kill between copying a widget set into www/ and its upload leaves behind: the file storage has the
        // old file, and nothing on disk is left to copy
        await restartAdapter(() => fs.appendFileSync(file, '\n<!-- changed after the upload -->\n'));

        await waitForUpload(lastUpload, 300);
        const { file: data } = await objects.readFile('vis-2', 'widgets/basic/doc.html');
        assert(
            data.toString().includes('<!-- changed after the upload -->'),
            'widgets/basic/doc.html was not uploaded again',
        );
    });

    it(`Test ${adapterShortName} adapter: does not upload the same files again if only their times differ`, async function () {
        this.timeout(600000);
        const lastUpload = await waitForUpload(0, 300);
        const id = `${adapterShortName}.0.info.uploadedFingerprint`;
        const { val: before } = await getState(id);
        const www = path.join(__dirname, `../tmp/node_modules/iobroker.${adapterShortName}/www`);

        // the other host of a redundant pair has the same files, written at another time
        await restartAdapter(() => {
            const time = new Date(Date.now() - 60000);
            for (const file of fs.readdirSync(www, { recursive: true })) {
                fs.utimesSync(path.join(www, file), time, time);
            }
        });

        let fingerprint = before;
        for (let i = 0; i < 300 && fingerprint === before; i++) {
            await new Promise(resolve => setTimeout(resolve, 1000));
            fingerprint = (await getState(id)).val;
        }
        const [[oldTimes, oldContent], [times, content]] = [before, fingerprint].map(val => val.split(' '));
        assert.notStrictEqual(times, oldTimes, 'vis-2 did not look at its files');
        assert.strictEqual(content, oldContent);
        const { ts } = await getState(`${adapterShortName}.0.info.uploaded`);
        assert.strictEqual(ts, lastUpload, 'every open page would load again');
    });

    it(`Test ${adapterShortName} adapter: follows a widget adapter that is installed and deleted while it runs`, async function () {
        this.timeout(600000);
        // a vis-1 widget adapter as the controller leaves it in node_modules, next to vis-2
        const adapterDir = path.join(__dirname, '../tmp/node_modules/iobroker.vis-issue726');
        fs.mkdirSync(path.join(adapterDir, 'widgets'), { recursive: true });
        fs.writeFileSync(path.join(adapterDir, 'widgets/issue726.html'), '<!-- issue726 -->\n');
        fs.writeFileSync(
            path.join(adapterDir, 'io-package.json'),
            JSON.stringify({ common: { name: 'vis-issue726', version: '1.0.0' }, native: {} }),
        );
        const instanceId = 'system.adapter.vis-issue726.0';

        try {
            let lastUpload = await waitForUpload(0, 300);
            await objects.setObjectAsync(instanceId, {
                type: 'instance',
                common: { name: 'vis-issue726', version: '1.0.0', enabled: false, onlyWWW: true, mode: 'none' },
                native: {},
            });
            lastUpload = await waitForUpload(lastUpload, 300);
            assert(
                await objects.fileExists('vis-2', 'widgets/issue726.html'),
                'the widget set of the new instance was not uploaded',
            );

            await objects.delObjectAsync(instanceId);
            await waitForUpload(lastUpload, 300);
            assert(
                !(await objects.fileExists('vis-2', 'widgets/issue726.html')),
                'the widget set of the deleted instance is still in the file storage',
            );
        } finally {
            await objects.delObjectAsync(instanceId).catch(() => {});
            fs.rmSync(adapterDir, { recursive: true, force: true });
        }
    });

    /*
    PUT YOUR OWN TESTS HERE USING
    it('Testname', function ( done) {
        ...
    });

    You can also use "sendTo" method to send messages to the started adapter
*/

    after(`Test ${adapterShortName} adapter: Stop js-controller`, function (done) {
        this.timeout(10000);

        setup.stopController(normalTerminated => {
            console.log(`Adapter normal terminated: ${normalTerminated}`);
            done();
        });
    });
});
