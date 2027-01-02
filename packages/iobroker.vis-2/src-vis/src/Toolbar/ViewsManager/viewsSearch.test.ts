import { describe, expect, it } from 'vitest';
import type { Project } from '@iobroker/types-vis-2';
import { searchViews } from './viewsSearch';

const project = {
    ___settings: {
        folders: [
            { id: 'ground', name: 'Ground floor' },
            { id: 'kitchen', name: 'Kitchen', parentId: 'ground' },
            { id: 'garden', name: 'Garden' },
        ],
    },
    Overview: {},
    'Slider-Options': {},
    Lights: { parentId: 'kitchen' },
    Heating: { parentId: 'ground' },
    Pump: { parentId: 'garden' },
} as unknown as Project;

const search = (text: string): { views: string[]; folders: string[] } => {
    const result = searchViews(project, text)!;
    return { views: [...result.views].sort(), folders: [...result.folders].sort() };
};

describe('searchViews', () => {
    it('does not filter without a search text', () => {
        expect(searchViews(project, '')).toBeNull();
        expect(searchViews(project, '   ')).toBeNull();
    });

    it('finds views by a part of the name, regardless of the case', () => {
        expect(search('slider')).toEqual({ views: ['Slider-Options'], folders: [] });
    });

    it('shows the folders on the way to a found view', () => {
        expect(search('light')).toEqual({ views: ['Lights'], folders: ['ground', 'kitchen'] });
    });

    it('shows everything inside a found folder', () => {
        expect(search('ground')).toEqual({ views: ['Heating', 'Lights'], folders: ['ground', 'kitchen'] });
    });

    it('finds nothing', () => {
        expect(search('xyz')).toEqual({ views: [], folders: [] });
    });
});
