/**
 * The QR code that sets up the app "ioBroker Visu" (iOS, Android) for a project: the tab "App" of the instance settings.
 *
 * It is the base64 of one line, `iotConfig|port:..|ips:..|cu:..|cp:..|https:..|auth:..|app:vis-2|project:..`: where the
 * app finds the web instance in the local network, the account of iobroker.pro for the access from outside, and what to
 * open. admin, web, iot and cloud write the same line without the application. `app` and `project` are known since 3.3.3
 * (Android) and 2.5.2 (iOS), older versions ignore them: https://github.com/ioBroker/Android-And-iPhone-Apps/issues/24
 */

/** What this module needs of the adapter, so it can be tested with a stub */
export interface VisuAppDeps {
    getObject: (id: string) => Promise<ioBroker.Object | null | undefined>;
    /** The instance objects of an adapter */
    getInstances: (adapter: string) => Promise<ioBroker.InstanceObject[]>;
    /** If the instance, like `cloud.0`, runs */
    isAlive: (instance: string) => Promise<boolean>;
    sendTo: (instance: string, command: string, message: Record<string, unknown>) => Promise<unknown>;
    debug: (message: string) => void;
}

interface NetworkInterface {
    family: string | number;
    internal: boolean;
    address: string;
    netmask?: string;
}

const PRIVATE_IPV4 = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/;
/** Networks that exist only inside the computer: containers and virtual machines (the list of admin) */
const INTERNAL_NETWORK = /^(docker|br-|veth|virbr|vmnet|vboxnet|cni|flannel)|vEthernet|VirtualBox|VMware/i;

const shortId = (instance: ioBroker.InstanceObject): string => instance._id.replace('system.adapter.', '');

/** The enabled instances, or all of them if none is enabled, in the order of their numbers */
function usableInstances(instances: ioBroker.InstanceObject[]): ioBroker.InstanceObject[] {
    const sorted = [...instances].sort((a, b) => a._id.localeCompare(b._id, undefined, { numeric: true }));
    const enabled = sorted.filter(instance => instance.common?.enabled);
    return enabled.length ? enabled : sorted;
}

/**
 * The addresses of the web instance as `<ip>/<netmask>`. The iPhone app takes the first one, the Android app the first
 * one in its own network, so the most probable address has to be the first.
 *
 * @param deps - access to the objects
 * @param web - the web instance
 */
export async function getAddresses(
    deps: Pick<VisuAppDeps, 'getObject'>,
    web: ioBroker.InstanceObject,
): Promise<string[]> {
    const bind = web.native.bind as string | undefined;
    if (bind && bind !== '0.0.0.0' && bind !== '::') {
        // nothing but this computer reaches a loopback address
        return ['127.0.0.1', '::1', 'localhost'].includes(bind) ? [] : [bind];
    }
    const host = await deps.getObject(`system.host.${web.common.host}`);
    const interfaces: Record<string, NetworkInterface[]> = host?.native?.hardware?.networkInterfaces || {};
    const all = Object.keys(interfaces).flatMap(name =>
        (interfaces[name] || [])
            .filter(({ family, internal }) => (family === 'IPv4' || family === 4) && !internal)
            .map(({ address, netmask }) => ({ name, address, text: netmask ? `${address}/${netmask}` : address })),
    );
    let useful = all.filter(({ name, address }) => !INTERNAL_NETWORK.test(name) && !address.startsWith('169.254.'));
    useful = useful.length ? useful : all;
    // sort() keeps the order of the equal ones
    useful.sort((a, b) => Number(PRIVATE_IPV4.test(b.address)) - Number(PRIVATE_IPV4.test(a.address)));
    return useful.map(({ text }) => text);
}

/**
 * The account of iobroker.pro. cloud and iot keep it to themselves (`protectedNative`), but a running cloud instance
 * answers `qrCode` with a whole line, from which it is taken. iot has no such message.
 *
 * @param deps - access to the instances
 * @param webs - the web instances
 */
async function readAccount(
    deps: VisuAppDeps,
    webs: ioBroker.InstanceObject[],
): Promise<{ login: string; password: string } | null> {
    // cloud makes no line for a web instance with both login and https
    const web = webs.find(({ native }) => !native.auth || !native.secure);
    if (!web) {
        return null;
    }
    for (const cloud of usableInstances(await deps.getInstances('cloud'))) {
        const { useCredentials, server, credentialType, credentialId } = cloud.native || {};
        // the app knows only iobroker.pro and signs in with login and password, not with the APP-KEY
        if (useCredentials === false || (server && server !== 'iobroker.pro')) {
            continue;
        }
        const id = shortId(cloud);
        try {
            if (await deps.isAlive(id)) {
                const code = await deps.sendTo(id, 'qrCode', { instance: shortId(web), credentialType, credentialId });
                // a problem is answered with `{ error }`; `btoa` of cloud writes one byte per character
                const line = typeof code === 'string' ? Buffer.from(code, 'base64').toString('latin1') : '';
                const parts = /\|cu:(.*)\|cp:(.*)\|https:(?:true|false)\|/s.exec(line);
                if (parts?.[1] && parts[2]) {
                    return { login: parts[1], password: parts[2] };
                }
            }
        } catch (e) {
            deps.debug(`${id} did not answer with its account: ${(e as Error).message || String(e)}`);
        }
    }
    return null;
}

/**
 * The project the code names: the chosen one, without a choice the one the app would open itself (`main`), else the first
 *
 * @param projects - the projects there are
 * @param chosen - what the user has selected, empty for nothing
 */
export function projectForCode(projects: string[], chosen?: string): string {
    if (chosen && projects.includes(chosen)) {
        return chosen;
    }
    return projects.includes('main') ? 'main' : projects[0] || '';
}

/**
 * The text of the QR code. It may contain the password of iobroker.pro, and base64 is no encryption: only for admin, and
 * never for the log.
 *
 * @param deps - access to objects and instances
 * @param project - the project to open, empty to leave the one in the app as it is
 * @returns the text, empty without any web instance
 */
export async function buildVisuAppCode(deps: VisuAppDeps, project: string): Promise<string> {
    const webs = usableInstances(await deps.getInstances('web'));
    const web = webs[0];
    if (!web) {
        return '';
    }
    const [addresses, account] = await Promise.all([getAddresses(deps, web), readAccount(deps, webs)]);
    const line =
        `iotConfig|port:${web.native.port || 8082}|ips:${addresses.join(',')}|cu:${account?.login || ''}` +
        `|cp:${account?.password || ''}|https:${!!web.native.secure}|auth:${!!web.native.auth}|app:vis-2${
            project ? `|project:${encodeURIComponent(project)}` : ''
        }`;
    return Buffer.from(line, 'utf8').toString('base64');
}
