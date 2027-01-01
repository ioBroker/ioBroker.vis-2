import { describe, expect, it, vi } from 'vitest';

import { VisControlStates } from './visControlState';

const ID = 'vis-2.0.control.command';

/** Hands over the value of the state on subscribing, like the socket of the runtime */
class FakeSocket {
    handlers = new Map<string, ioBroker.StateChangeHandler>();
    connectionHandlers: ((connected: boolean) => void)[] = [];
    /** Answers the requests for a state */
    answers: ((state: ioBroker.State | null) => void)[] = [];
    failures: ((error: Error) => void)[] = [];

    getState(_id: string): Promise<ioBroker.State | null> {
        return new Promise((resolve, reject) => {
            this.answers.push(resolve);
            this.failures.push(reject);
        });
    }

    registerConnectionHandler(handler: (connected: boolean) => void): void {
        this.connectionHandlers.push(handler);
    }

    unregisterConnectionHandler(handler: (connected: boolean) => void): void {
        this.connectionHandlers = this.connectionHandlers.filter(h => h !== handler);
    }

    setConnected(connected: boolean): void {
        this.connectionHandlers.forEach(handler => handler(connected));
    }

    subscribeState(id: string, cb: ioBroker.StateChangeHandler): Promise<void> {
        this.handlers.set(id, cb);
        void cb(id, { val: 'reload', ack: false, ts: 1, lc: 1, from: 'system.adapter.javascript.0', q: 0 });
        return Promise.resolve();
    }

    unsubscribeState(id: string): void {
        this.handlers.delete(id);
    }

    set(id: string, val: string, ts: number): void {
        void this.handlers.get(id)?.(id, { val, ack: false, ts, lc: ts, from: 'system.adapter.javascript.0', q: 0 });
    }
}

function listen(): { socket: FakeSocket; states: VisControlStates; seen: [string, boolean][] } {
    const socket = new FakeSocket();
    const states = new VisControlStates(socket);
    const seen: [string, boolean][] = [];
    void states.subscribe(ID, (id, state) => {
        seen.push([state?.val as string, states.isNew(id, state?.ts)]);
    });
    return { socket, states, seen };
}

describe('VisControlStates', () => {
    it('does not run the command the state had when the runtime subscribed', () => {
        expect(listen().seen).toEqual([['reload', false]]);
    });

    // #487: the clock of a phone may be some seconds off the one of the server
    it('runs a command that was set since, whatever its time says', async () => {
        const { socket, seen } = listen();
        await Promise.resolve();
        socket.set(ID, 'changeView', Date.now() - 60_000);
        expect(seen).toEqual([
            ['reload', false],
            ['changeView', true],
        ]);
    });

    it('tells the states apart', async () => {
        const { states } = listen();
        await Promise.resolve();
        expect(states.isNew(ID)).toBe(true);
        expect(states.isNew('vis-2.0.control.data')).toBe(false);
    });

    it('forgets a state it no longer listens to', async () => {
        const { states } = listen();
        await Promise.resolve();
        states.unsubscribe(ID, () => {});
        expect(states.isNew(ID)).toBe(false);
    });

    // #784: after a reconnect the socket hands over what has changed without a connection
    describe('after a reconnect', () => {
        const flush = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 0));
        const state = (ts: number): ioBroker.State => ({
            val: 'playSound',
            ack: false,
            ts,
            lc: ts,
            from: 'system.adapter.javascript.0',
            q: 0,
        });

        async function reconnected(): Promise<ReturnType<typeof listen>> {
            const all = listen();
            await flush();
            all.seen.length = 0;
            all.socket.setConnected(false);
            all.socket.setConnected(true);
            return all;
        }

        it('does not run a command that was set meanwhile, whichever answer comes first', async () => {
            const first = await reconnected();
            first.socket.set(ID, 'playSound', 5000);
            first.socket.answers[0](state(5000));
            await flush();
            expect(first.seen).toEqual([['playSound', false]]);

            const second = await reconnected();
            second.socket.answers[0](state(5000));
            await flush();
            second.socket.set(ID, 'playSound', 5000);
            expect(second.seen).toEqual([['playSound', false]]);
        });

        it('runs the next command, also if the clock of the server went back', async () => {
            const { socket, seen } = await reconnected();
            socket.answers[0](state(5000));
            await flush();

            socket.set(ID, 'changeView', 6000);
            socket.set(ID, 'reload', 100);

            expect(seen).toEqual([
                ['changeView', true],
                ['reload', true],
            ]);
        });

        it('runs commands again if the state does not exist or cannot be read', async () => {
            const missing = await reconnected();
            missing.socket.answers[0](null);
            await flush();
            missing.socket.set(ID, 'changeView', 6000);
            expect(missing.seen).toEqual([['changeView', true]]);

            const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
            const failed = await reconnected();
            failed.socket.failures[0](new Error('permissionError'));
            await flush();
            failed.socket.set(ID, 'changeView', 6000);
            expect(failed.seen).toEqual([['changeView', true]]);
            expect(warn).toHaveBeenCalledTimes(1);
            warn.mockRestore();
        });

        it('waits for the last answer if the connection is lost again', async () => {
            const { socket, seen } = await reconnected();
            socket.setConnected(false);
            socket.setConnected(true);
            socket.answers[0](state(5000));
            await flush();
            socket.set(ID, 'playSound', 7000);
            expect(seen).toEqual([['playSound', false]]);

            socket.answers[1](state(7000));
            await flush();
            socket.set(ID, 'changeView', 8000);
            expect(seen[1]).toEqual(['changeView', true]);
        });

        it('listens to the connection only as long as there is a state', async () => {
            const { socket, states } = listen();
            await states.subscribe('vis-2.0.control.data', () => {});
            expect(socket.connectionHandlers).toHaveLength(1);

            states.unsubscribe(ID, () => {});
            expect(socket.connectionHandlers).toHaveLength(1);
            states.unsubscribe('vis-2.0.control.data', () => {});
            expect(socket.connectionHandlers).toHaveLength(0);
        });
    });
});
