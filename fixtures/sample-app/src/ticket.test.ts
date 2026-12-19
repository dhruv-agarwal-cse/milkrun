import { expect, test } from 'vitest';
import { ticket } from './ticket';

test('ticket shows the local departure date and a short reference', () => {
  const result = ticket(new Date(2026, 11, 19));
  expect(result.departure).toContain('2026-12-19');
  expect(result.id).toMatch(/^[\w-]{12}$/);
});
