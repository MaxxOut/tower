import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/** Game logic (src/core) has no three.js, Vue or browser: so it can be tested and catch up time anywhere. */
describe('architecture', () => {
  it('core does not depend on rendering, UI or browser', () => {
    const dir = join(__dirname, '..', 'src', 'core');
    for (const file of readdirSync(dir)) {
      const code = readFileSync(join(dir, file), 'utf8');
      expect(code, file).not.toMatch(/from ['"](three|vue)/);
      expect(code, file).not.toMatch(/from ['"]@\/(render|ui|app)/);
      expect(code, file).not.toMatch(/\b(window|document|localStorage|indexedDB)\./);
    }
  });
});
