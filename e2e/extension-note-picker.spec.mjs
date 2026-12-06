import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';

test('refresh keeps the selected append target or asks for an explicit replacement', async ({ page }) => {
  const src = await readFile(new URL('../extension/content.js', import.meta.url), 'utf8');
  const load = src.slice(src.indexOf('  let notePickerRequest ='), src.indexOf("  noteSelect.addEventListener('change'"));
  await page.setContent('<section><select id="subject"><option value="ml">ML</option></select><select id="notes"></select><p role="status"></p><button id="more">More</button></section>');
  await page.addScriptTag({ content: `
    const subjectSelect = document.querySelector('#subject'), noteSelect = document.querySelector('#notes');
    const noteMore = document.querySelector('#more'), notePicker = document.querySelector('section');
    const pickerStatus = document.querySelector('[role=status]');
    const setStatus = () => {}, updateNoteButton = () => {};
    const initial = {notes:[{id:'id1',heading:'ML P2',version:'v1'}]};
    let send = async () => initial;
    ${load}
    window.initialLoad = () => loadNotes();
    window.refresh = () => {
      send = async (_, query) => {
        if (query.cachedOnly) return { notes: [] };
        window.checked = query.selectedId;
        return new Promise(resolve => window.finish = resolve);
      };
      window.done = loadNotes();
    };
  ` });
  await page.evaluate(() => window.refresh());
  await expect(page.getByRole('status')).toHaveText('Loading notes…');
  await expect(page.locator('#notes')).toBeEnabled();
  await expect(page.locator('#notes')).toHaveValue('');
  await page.evaluate(async () => {
    window.finish({notes:[{id:'id1',heading:'ML P2',version:'v1'}]});
    await window.done;
  });
  await expect(page.getByRole('status')).toHaveText('Latest updated first');
  const picker = page.locator('#notes');
  await picker.selectOption('id1');
  await page.evaluate(() => window.refresh());
  await expect(picker).toHaveValue('id1');
  await page.evaluate(async () => {
    window.finish({ notes: [], selectedExists: true });
    await window.done;
  });
  await expect(picker).toHaveValue('id1');
  await page.evaluate(() => window.refresh());
  await expect.poll(() => page.evaluate(() => window.checked)).toBe('id1');
  await page.evaluate(async () => {
    window.finish({ notes: [], selectedExists: false });
    await window.done;
  });
  await expect(picker).toHaveValue('choose');
  await picker.selectOption('');
  await expect(picker).toHaveValue('');
});
