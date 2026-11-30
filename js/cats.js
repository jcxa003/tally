// Category management, usable as a settings page, as a sheet, and inline from the transaction form.
import { all, get, put, del, undelete, changed, txs, topCat, catsOf, normName, onChange, offChange } from './core.js';
import { esc, icon, actions, openSheet, closeSheet, toast, confirmDialog, $, $$ } from './ui.js';

export const catState = { type: 'expense' };
const EMOJIS = ['🍜', '🍱', '☕', '🧋', '🍺', '🛒', '🚖', '🚇', '⛽', '🅿️', '🛍️', '👕', '💄', '💇', '🏠', '💡', '📱', '🌐', '🎬', '🎮', '🎵', '📚', '🎓', '🏋️', '💊', '🩺', '✈️', '🏨', '🎁', '❤️', '🐶', '👶', '🧾', '💳', '🏦', '💰', '💼', '📈', '🪙', '🏷️'];

export function categoriesHTML(type = catState.type, { inSheet = false } = {}) {
  const tops = catsOf(type);
  const hidden = all('categories').filter(c => c.type === type && c.hidden && !c.parentId);
  const count = {};
  for (const t of txs()) if (t.categoryId) { const c = topCat(t.categoryId); if (c) count[c.id] = (count[c.id] || 0) + 1; }
  const row = (c, i, arr) => {
    const subs = catsOf(type, c.id);
    return `<li><div class="setitem"><span class="e">${esc(c.emoji || '🏷️')}</span><button class="grow link" style="color:var(--ink);text-align:left" data-act="editCat" data-id="${esc(c.id)}"><div class="t">${esc(c.name)}</div><div class="d">${count[c.id] || 0} entries${subs.length ? ' · ' + subs.map(s => esc(s.name)).join(', ') : ''}</div></button>
      <button class="iconbtn" data-act="catStats" data-id="${esc(c.id)}" aria-label="See ${esc(c.name)} month by month" title="Spending month by month">${icon('chart')}</button>
      <button class="iconbtn" data-act="editCat" data-parent="${esc(c.id)}" data-type="${type}" aria-label="Add a subcategory to ${esc(c.name)}" title="Add subcategory">${icon('plus')}</button>
      <button class="iconbtn" data-act="moveCat" data-id="${esc(c.id)}" data-d="-1" aria-label="Move up" ${i === 0 ? 'disabled style="opacity:.3"' : ''}>${icon('up')}</button><button class="iconbtn" data-act="moveCat" data-id="${esc(c.id)}" data-d="1" aria-label="Move down" ${i === arr.length - 1 ? 'disabled style="opacity:.3"' : ''}>${icon('down')}</button></div></li>`;
  };
  return `<div class="stack" ${inSheet ? '' : 'style="max-width:720px"'}><div class="row"><div class="seg"><button class="exp" data-act="catType" data-t="expense" aria-pressed="${type === 'expense'}">Spending</button><button class="inc" data-act="catType" data-t="income" aria-pressed="${type === 'income'}">Income</button></div><span class="grow"></span><button class="btn sm primary" data-act="editCat" data-type="${type}">${icon('plus')} Add category</button></div>
    <section class="card" ${inSheet ? 'style="box-shadow:none;border:1px solid var(--line)"' : ''}><ul class="setlist">${tops.map(row).join('')}</ul></section>
    ${hidden.length ? `<h2>Hidden</h2><section class="card"><ul class="setlist">${hidden.map(c => `<li><button class="setitem" data-act="editCat" data-id="${esc(c.id)}"><span class="e">${esc(c.emoji || '🏷️')}</span><span class="grow t">${esc(c.name)}</span><span class="pill">Hidden</span></button></li>`).join('')}</ul></section>` : ''}
    <p class="small muted" style="margin:0">Tap a category to rename it, change its emoji, hide it or delete it. Use + to add a subcategory.</p></div>`;
}

// Sheet version, e.g. from the transaction form's "Edit" link. Re-renders itself as categories change.
export function openCategoryManager(type, onClose) {
  catState.type = type;
  let el;
  const refresh = () => { if (el && document.body.contains(el)) el.setBody(categoriesHTML(catState.type, { inSheet: true })); };
  el = openSheet({ title: 'Categories', wide: true, body: categoriesHTML(type, { inSheet: true }), onClose: () => { offChange(refresh); onClose?.(); } });
  el.dataset.catManager = '1';
  onChange(refresh);
}

actions.catType = el => { catState.type = el.dataset.t; changed({ coll: 'ui' }); };
actions.moveCat = el => {
  const c0 = get('categories', el.dataset.id); if (!c0) return;
  const list = catsOf(c0.type); const i = list.findIndex(c => c.id === el.dataset.id), j = i + +el.dataset.d;
  if (j < 0 || j >= list.length) return;
  [list[i], list[j]] = [list[j], list[i]];
  list.forEach((c, k) => { if (c.order !== k) put('categories', { ...c, order: k }, { silent: true }); });
  changed({ coll: 'categories' });
};
actions.editCat = el => editCategory({ id: el.dataset.id, type: el.dataset.type, parentId: el.dataset.parent });

// Returns a promise of the saved category (or null).
export function editCategory({ id, type, parentId } = {}) {
  return new Promise(resolve => {
    const c = id ? get('categories', id) : null;
    type = c?.type || type || catState.type;
    const used = c ? txs().filter(t => t.categoryId === c.id).length : 0;
    const parents = catsOf(type).filter(p => p.id !== c?.id);
    const hasSubs = c && catsOf(type, c.id).length;
    const curParent = c ? c.parentId : parentId || null;
    let done = false;
    const sheet = openSheet({
      title: c ? 'Edit category' : curParent ? `New subcategory` : 'New category',
      body: `<div class="two" style="grid-template-columns:84px 1fr"><label class="field"><span class="lab">Emoji</span><input class="input" id="c-emoji" value="${esc(c?.emoji || '')}" placeholder="🏷️" style="text-align:center;font-size:22px" maxlength="8"></label>
        <label class="field"><span class="lab">Name</span><input class="input" id="c-name" value="${esc(c?.name || '')}" placeholder="e.g. Coffee" autofocus></label></div>
        <div class="emojigrid" role="group" aria-label="Pick an emoji">${EMOJIS.map(e => `<button type="button" data-emo="${e}" aria-label="${e}">${e}</button>`).join('')}</div>
        ${hasSubs ? '' : `<label class="field"><span class="lab">Put it under</span><select class="input" id="c-parent"><option value="">Nothing (main category)</option>${parents.map(p => `<option value="${esc(p.id)}" ${curParent === p.id ? 'selected' : ''}>${esc(p.emoji || '')} ${esc(p.name)}</option>`).join('')}</select><span class="hint">Subcategories roll up into their main category on the Stats page.</span></label>`}
        ${c ? `<label class="switch"><input type="checkbox" id="c-hidden" ${c.hidden ? 'checked' : ''}> Hide from the picker (history kept)</label>` : ''}
        ${c && used ? `<p class="small muted">${used} entries use this category.</p>` : ''}`,
      foot: `${c ? `<button class="btn danger" data-delc>${icon('trash')} Delete</button>` : ''}<button class="btn primary" data-save>${c ? 'Save' : 'Add'}</button>`,
      onClose: () => { if (!done) resolve(null); },
    });
    sheet.addEventListener('click', e => { const b = e.target.closest('[data-emo]'); if (b) { $('#c-emoji', sheet).value = b.dataset.emo; $$('[data-emo]', sheet).forEach(x => x.toggleAttribute('aria-pressed', x === b)); } });
    const save = () => {
      const name = $('#c-name', sheet).value.trim();
      if (!name) { toast('Give it a name'); $('#c-name', sheet).focus(); return; }
      const pid = $('#c-parent', sheet) ? ($('#c-parent', sheet).value || null) : (c?.parentId || null);
      if (all('categories').some(x => x.id !== c?.id && x.type === type && normName(x.name) === normName(name) && (x.parentId || null) === (pid || null))) { toast('That category already exists'); return; }
      const rec = put('categories', { ...(c || {}), name, emoji: $('#c-emoji', sheet).value.trim(), type, parentId: pid, hidden: $('#c-hidden', sheet)?.checked || false, order: c?.order ?? 999 });
      done = true; closeSheet(); toast(c ? 'Category saved' : `Added ${name}`); resolve(rec);
    };
    sheet.querySelector('[data-save]').onclick = save;
    sheet.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); save(); } });
    sheet.querySelector('[data-delc]')?.addEventListener('click', async () => {
      done = true; closeSheet(); resolve(null);
      if (used || hasSubs) {
        const others = catsOf(type).filter(x => x.id !== c.id);
        const s2 = openSheet({ title: `Delete ${c.name}`, body: `<p style="margin-top:0">${used} entries use this category${hasSubs ? ' and it has subcategories' : ''}. Move them to:</p><select class="input" id="mv">${others.map(o => `<option value="${esc(o.id)}">${esc(o.emoji || '')} ${esc(o.name)}</option>`).join('')}</select>`, foot: `<button class="btn" data-cancel>Cancel</button><button class="btn primary" style="background:var(--expense)" data-go>Move & delete</button>` });
        s2.querySelector('[data-cancel]').onclick = closeSheet;
        s2.querySelector('[data-go]').onclick = () => {
          const to = $('#mv', s2).value;
          for (const t of txs()) if (t.categoryId === c.id || get('categories', t.categoryId)?.parentId === c.id) put('transactions', { ...t, categoryId: to }, { silent: true });
          for (const b of all('budgets')) if (b.categoryId === c.id) del('budgets', b.id, { silent: true });
          for (const r of all('rules')) if (r.categoryId === c.id) put('rules', { ...r, categoryId: to }, { silent: true });
          for (const s of catsOf(type, c.id)) del('categories', s.id, { silent: true });
          del('categories', c.id); closeSheet(); toast(`Deleted ${c.name}`);
        };
        return;
      }
      if (await confirmDialog({ title: `Delete ${c.name}?`, message: 'Nothing uses this category.' })) { del('categories', c.id); toast('Category deleted', { action: 'Undo', onAction: () => undelete('categories', c.id) }); }
    });
  });
}
