import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const courtSource = readFileSync(join(import.meta.dirname, 'court.ts'), 'utf8');

describe('bball-court colours', () => {
    it('paints lanes from the --paint token, not a hardcoded hex', () => {
        expect(courtSource).not.toContain('#1d4ed8');
        expect(courtSource).toContain("'var(--paint)'");
        expect(courtSource).toContain('fill: ${fill}');
        expect(courtSource).not.toContain('fill=${fill}');
    });

    it('builds the wood gradient from --wood and --wood-dark', () => {
        expect(courtSource).not.toContain('#d7b07a');
        expect(courtSource).not.toContain('#c4a06a');
        expect(courtSource).not.toContain('#a87d45');
        expect(courtSource).toContain('var(--wood-light)');
        expect(courtSource).toContain('var(--wood)');
        expect(courtSource).toContain('var(--wood-dark)');
    });
});
