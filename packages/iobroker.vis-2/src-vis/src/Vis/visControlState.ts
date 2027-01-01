/**
 *  ioBroker.vis-2
 *  https://github.com/ioBroker/ioBroker.vis-2
 *
 *  Copyright (c) 2026 Denis Haev https://github.com/GermanBluefox,
 *  Creative Common Attribution-NonCommercial (CC BY-NC)
 *
 *  http://creativecommons.org/licenses/by-nc/4.0/
 */

interface ControlSocket {
    subscribeState(id: string, cb: ioBroker.StateChangeHandler): Promise<void>;
    unsubscribeState(id: string, cb: ioBroker.StateChangeHandler): void;
    getState(id: string): Promise<ioBroker.State | null | undefined>;
    registerConnectionHandler(handler: (connected: boolean) => void): void;
    unregisterConnectionHandler(handler: (connected: boolean) => void): void;
}

/** What is known of a state: as long as it is not known which value it had, every value may be that one */
interface ControlState {
    known: boolean;
    /** The time of the value the state had after the last reconnect */
    ts?: number;
}

/**
 * Tells the states of the control interface (`control.command`, `control.data`, `control.instance`) that were set
 * now from the values they already had.
 *
 * Subscribing hands over the value a state has before it resolves, and an old command must not run again. That was
 * decided by `Date.now() - state.ts > 5000`, which compares the clock of the browser with the one of the server: a
 * phone or a tablet whose clock is some seconds off ignored every command (#487, #481, #611). No clock decides now:
 * what comes before the subscription resolved is the value the state had, everything after it was set since.
 *
 * After a reconnect the socket hands over what has changed without a connection (#784). A widget has to show that, but
 * a command that was set while the tablet slept must not run hours later. So the states are read once more, and the
 * value with that time is no new one.
 */
export class VisControlStates {
    private readonly states = new Map<string, ControlState>();

    /** Counts the connects and disconnects: an answer from before the last one says nothing */
    private connection = 0;

    constructor(private readonly socket: ControlSocket) {}

    async subscribe(id: string, cb: ioBroker.StateChangeHandler): Promise<void> {
        if (!this.states.size) {
            this.socket.registerConnectionHandler(this.onConnection);
        }
        const state: ControlState = { known: false };
        this.states.set(id, state);
        const connection = this.connection;
        await this.socket.subscribeState(id, cb);
        if (connection === this.connection) {
            state.known = true;
        }
    }

    unsubscribe(id: string, cb: ioBroker.StateChangeHandler): void {
        if (this.states.delete(id) && !this.states.size) {
            this.socket.unregisterConnectionHandler(this.onConnection);
        }
        this.socket.unsubscribeState(id, cb);
    }

    /**
     * @param id - the id of the state
     * @param ts - the time of its value
     * @returns false for the value the state had when the runtime subscribed or connected again
     */
    isNew(id: string, ts?: number): boolean {
        const state = this.states.get(id);
        return !!state?.known && (ts === undefined || ts !== state.ts);
    }

    private onConnection = (connected: boolean): void => {
        const connection = ++this.connection;
        for (const [id, state] of this.states) {
            state.known = false;
            if (connected) {
                this.socket
                    .getState(id)
                    .catch((e): null => {
                        console.warn(`Cannot read ${id} after the reconnect: ${e}`);
                        return null;
                    })
                    .then(value => {
                        if (connection === this.connection) {
                            state.ts = value?.ts;
                            state.known = true;
                        }
                    })
                    .catch(e => console.error(e));
            }
        }
    };
}
