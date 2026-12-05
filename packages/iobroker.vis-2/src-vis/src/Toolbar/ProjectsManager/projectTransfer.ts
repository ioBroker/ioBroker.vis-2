/**
 *  ioBroker.vis-2
 *  https://github.com/ioBroker/ioBroker.vis-2
 *
 *  Copyright (c) 2026 Denis Haev https://github.com/GermanBluefox,
 *  Creative Common Attribution-NonCommercial (CC BY-NC)
 *
 *  http://creativecommons.org/licenses/by-nc/4.0/
 */

/**
 * What is wrong with the answer to `sendToHost('readDirAsZip')` or `sendToHost('writeDirAsZip')`, or null if it is a
 * success.
 *
 * The host answers with an object, `{ error }` if it failed. The socket itself answers with a string instead: the
 * pure web sockets of web 10 with `'timeout'` when no answer came in time - before `@iobroker/ws-server` 4.6.0 that
 * was after 30 seconds, whatever the host was still doing - and with `'disconnected'` when the connection was lost.
 * Read as an object, such a string has no `error`, so the export took it for a success: it stopped without a file
 * and without a word (#760).
 *
 * @param answer - the first argument of the callback
 * @returns `'timeout'`, `'disconnected'`, the error text of the host, or null
 */
export function hostAnswerError(answer: unknown): string | null {
    if (answer && typeof answer === 'object') {
        return textOf((answer as { error?: unknown }).error) || null;
    }
    return textOf(answer) || 'no answer';
}

/**
 * A value of an answer, or what a request threw, as text; an Error as its message with its name, like the server
 * sends it
 *
 * @param value - the value
 */
export function textOf(value: unknown): string {
    if (value === undefined || value === null || value === '' || value === false) {
        return '';
    }
    if (typeof value === 'string') {
        return value;
    }
    return value instanceof Error ? value.toString() : JSON.stringify(value);
}

/**
 * The text for the user of what hostAnswerError() found.
 *
 * @param problem - what hostAnswerError() returned
 * @param translate - I18n.t
 */
export function describeTransferProblem(problem: string, translate: (word: string) => string): string {
    if (problem === 'timeout') {
        return translate('project_transfer_timeout');
    }
    if (problem === 'disconnected') {
        return translate('project_transfer_disconnected');
    }
    return problem;
}

/**
 * The bytes of a base64 text
 *
 * @param base64 - the text
 */
export function base64ToBytes(base64: string): Uint8Array<ArrayBuffer> {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
}

/**
 * The ZIP file the host sent as base64, as a file to download.
 *
 * It used to be put into the address of a link as a `data:` URL - 67 MB of text in the DOM for a project of 50 MB,
 * which the browser then had to parse back.
 *
 * @param base64 - the content of the file
 * @param type - the MIME type of the file
 */
export function base64ToBlob(base64: string, type: string): Blob {
    return new Blob([base64ToBytes(base64)], { type });
}
