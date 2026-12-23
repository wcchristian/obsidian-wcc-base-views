import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadModule } from './helpers.mjs';
process.env.TZ = 'America/Chicago';
const { calendarDay, shiftDays, dateKey, parseDay, replaceDay } = await loadModule(
  'src/shared/drag-dates.ts',
);

test('shifting across spring and fall DST retains the local date and hour', () => {
  for (const text of ['2026-03-08T00:00:00', '2026-11-01T00:00:00']) {
    const start = new Date(text);
    const shifted = shiftDays(start, 1);
    assert.equal(calendarDay(shifted) - calendarDay(start), 1);
    assert.equal(shifted.getHours(), 0);
    assert.equal(start.toISOString(), new Date(text).toISOString(), 'input is not mutated');
    assert.notEqual(shifted - start, 86400000, 'fixture crosses a DST clock change');
  }
});

test('date keys and day shifts handle leap days and year boundaries', () => {
  assert.equal(dateKey(shiftDays(new Date(2024, 1, 28), 1)), '2024-02-29');
  assert.equal(dateKey(shiftDays(new Date(2026, 11, 31), 1)), '2027-01-01');
  assert.equal(dateKey(shiftDays(new Date(2026, 0, 1), -1)), '2025-12-31');
});

class Modal {
  open() {
    this.onOpen();
  }
  close() {
    this.onClose();
  }
}
const { DatePromptModal } = await loadModule('src/shared/date-prompt.ts', {
  Modal,
  Setting: class {},
});
test('date dialog dismissal resolves even when the host closes during opening', async () => {
  const modal = new DatePromptModal({}, new Date(), 'Choose date');
  modal.onOpen = () => modal.close();
  assert.equal(await modal.prompt(), null);
});

test('dates with a time land on their local day and keep the time when moved', () => {
  for (const text of ['2026-10-13', '2026-10-13T23:30', '2026-10-13T09:30:00', '2026-10-13 09:30'])
    assert.equal(dateKey(parseDay(text)), '2026-10-13', text);
  for (const text of ['', 'soon', '2026-13-45', '2026-10-13x']) assert.equal(parseDay(text), null);
  const next = new Date(2026, 9, 20);
  assert.equal(replaceDay('2026-10-13T09:30', next), '2026-10-20T09:30');
  assert.equal(replaceDay('2026-10-13', next), '2026-10-20');
  assert.equal(replaceDay(undefined, next), '2026-10-20');
});

const { daysIntoWeek, firstDay, weekdayLabels } = await loadModule('src/shared/week.ts');
test('weeks start on the chosen day and otherwise keep each view default', () => {
  const config = (value) => ({ get: () => value });
  assert.equal(firstDay(config(undefined), 1), 1);
  assert.equal(firstDay(config('saturday'), 0), 6);
  const sunday = new Date(2026, 9, 18);
  assert.equal(daysIntoWeek(sunday, 0), 0);
  assert.equal(daysIntoWeek(sunday, 1), 6);
  assert.deepEqual(weekdayLabels(1), ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
});
