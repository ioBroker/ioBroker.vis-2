import { describe, expect, it } from 'vitest';

import { base64ToBlob, describeTransferProblem, hostAnswerError } from './projectTransfer';

describe('hostAnswerError', () => {
    it('takes an object without error as a success', () => {
        expect(hostAnswerError({ data: 'UEsDBA==' })).toBeNull();
        expect(hostAnswerError({})).toBeNull();
        expect(hostAnswerError({ error: '' })).toBeNull();
    });

    it('gives the error of the host', () => {
        expect(hostAnswerError({ error: 'permissionError' })).toBe('permissionError');
        expect(hostAnswerError({ error: new Error('Cannot read file') })).toBe('Error: Cannot read file');
    });

    it('takes the answers of the socket itself as an error, never as a success (#760)', () => {
        expect(hostAnswerError('timeout')).toBe('timeout');
        expect(hostAnswerError('disconnected')).toBe('disconnected');
        expect(hostAnswerError(undefined)).toBe('no answer');
        expect(hostAnswerError(null)).toBe('no answer');
        expect(hostAnswerError('')).toBe('no answer');
    });
});

describe('describeTransferProblem', () => {
    const translate = (word: string): string => `<${word}>`;

    it('translates the answers of the socket and keeps the error of the host', () => {
        expect(describeTransferProblem('timeout', translate)).toBe('<project_transfer_timeout>');
        expect(describeTransferProblem('disconnected', translate)).toBe('<project_transfer_disconnected>');
        expect(describeTransferProblem('permissionError', translate)).toBe('permissionError');
    });
});

describe('base64ToBlob', () => {
    it('gives the bytes of the base64 text', async () => {
        const bytes = [0x50, 0x4b, 0x03, 0x04, 0x00, 0xff, 0x80];
        const blob = base64ToBlob(Buffer.from(bytes).toString('base64'), 'application/zip');

        expect(blob.type).toBe('application/zip');
        expect([...new Uint8Array(await blob.arrayBuffer())]).toEqual(bytes);
    });

    it('gives an empty file for an empty text', () => {
        expect(base64ToBlob('', 'application/zip').size).toBe(0);
    });
});
