import format from 'date-fns/format';
import { nanoid } from 'nanoid';
import colors from 'picocolors';

export function ticket(date: Date) {
  return { id: nanoid(12), departure: colors.bold(format(date, 'yyyy-MM-dd')) };
}
