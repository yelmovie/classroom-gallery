'use strict';

const byId = id => document.getElementById(id);
const form = byId('guestbook-form');
const views = {write: byId('write-view'), gallery: byId('gallery'), sent: byId('sent')};
const selected = new Set();
let categories = [];
let galleryCursor = null;
let galleryRequest = 0;
let activeView = '';
let receipt = null;
let submissionId = null;

function navigate(focus = true) {
  const hash = location.hash.slice(1);
  const target = hash === 'gallery' ? 'gallery' : hash === 'sent' && receipt ? 'sent' : 'write';
  const changed = target !== activeView;
  if (target === 'write' && receipt) receipt = null;
  activeView = target;
  for (const [key, view] of Object.entries(views)) view.hidden = key !== target;
  for (const link of document.querySelectorAll('[data-nav]')) {
    if (link.dataset.nav === (hash === 'about' ? 'about' : target)) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  if (target === 'gallery' && changed) loadGallery();
  const focusId = target === 'gallery' ? 'gallery-title' : target === 'sent' ? 'sent-title' : hash === 'about' ? 'about-title' : hash === 'visitor' ? 'visitor-title' : 'page-title';
  if (focus && (changed || hash === 'about' || hash === 'visitor' || hash === 'write')) {
    const heading = byId(focusId);
    heading.focus({preventScroll: true});
    if (hash === 'about' || hash === 'visitor') byId(hash).scrollIntoView({block:'start'});
    else window.scrollTo({top:0, behavior:'instant'});
  }
}

function make(tag, className, content) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (content !== undefined) element.textContent = content;
  return element;
}

function selectionCount() {
  byId('selected-count').textContent = '선택한 앱 ' + selected.size + '개';
}

function renderCategory(index) {
  const group = categories[index];
  const buttons = byId('categories').querySelectorAll('button');
  buttons.forEach((button, i) => button.setAttribute('aria-pressed', String(index === i)));
  const list = make('div', 'app-list');
  list.setAttribute('role','group');
  list.setAttribute('aria-label', group.badge + ' 영역');
  for (const app of group.apps) {
    const value = '[' + group.badge + '] ' + app.title;
    const row = make('div', 'app-card');
    const choice = make('label', 'app-choice');
    const art = make('span', 'app-picture');
    art.setAttribute('aria-hidden', 'true');
    const fallback = () => art.replaceChildren(document.createTextNode(app.title.charAt(0)));
    if (app.thumb) {
      const img = make('img');
      img.alt = '';
      img.loading = 'lazy';
      img.addEventListener('error', fallback, {once:true});
      img.src = app.thumb;
      art.append(img);
    } else fallback();
    const copy = make('span');
    copy.append(make('span','app-name',app.title), make('span','app-desc',app.desc));
    const check = make('input');
    check.type = 'checkbox';
    check.checked = selected.has(value);
    check.addEventListener('change', () => {
      if (check.checked) selected.add(value);
      else selected.delete(value);
      selectionCount();
    });
    choice.append(art,copy,check);
    const link = make('a','app-link','열기');
    link.href = app.url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.setAttribute('aria-label',app.title + ' 새 창에서 열기');
    row.append(choice,link);
    list.append(row);
  }
  byId('apps').replaceChildren(list);
}

async function loadCatalog() {
  const status = byId('catalog-status');
  status.hidden = false;
  status.textContent = '앱을 불러오는 중이에요.';
  byId('catalog-retry').hidden = true;
  try {
    const response = await fetch('/catalog.json');
    if (!response.ok) throw new Error();
    const data = await response.json();
    if (!Array.isArray(data) || !data.length) throw new Error();
    categories = data;
    const controls = byId('categories');
    controls.replaceChildren();
    categories.forEach((group,index) => {
      const button = make('button','',group.badge);
      button.type = 'button';
      button.setAttribute('aria-controls','apps');
      button.addEventListener('click',() => renderCategory(index));
      controls.append(button);
    });
    renderCategory(0);
    selectionCount();
    status.hidden = true;
  } catch {
    status.textContent = '앱 목록을 불러오지 못했어요.';
    byId('catalog-retry').hidden = false;
  }
}

async function loadGallery(append = false) {
  const generation = ++galleryRequest;
  const status = byId('gallery-status');
  const holder = byId('gallery-cards');
  const more = byId('gallery-more');
  if (!append) {
    holder.replaceChildren();
    galleryCursor = null;
  }
  status.textContent = '엽서를 불러오는 중이에요.';
  more.hidden = true;
  try {
    const query = append && galleryCursor ? '?cursor=' + encodeURIComponent(galleryCursor) : '';
    const response = await fetch('/api/postcards' + query, {cache:'no-store'});
    if (!response.ok) throw new Error();
    const data = await response.json();
    if (!Array.isArray(data.cards)) throw new Error();
    if (generation !== galleryRequest) return;
    for (const item of data.cards) {
      const card = make('article','gallery-card paper');
      card.setAttribute('aria-label','익명 엽서');
      card.append(make('span','gallery-to','To. 초현수프 연구회'), make('p','',item.comment));
      holder.append(card);
    }
    galleryCursor = data.nextCursor;
    more.hidden = !galleryCursor;
    status.textContent = holder.children.length ? '' : '아직 전시에 도착한 엽서가 없어요. 첫 엽서를 보내 주세요.';
  } catch {
    if (generation !== galleryRequest) return;
    status.textContent = '전시를 불러오지 못했어요. 다시 불러와 주세요.';
    more.hidden = !(append && galleryCursor);
  }
}

const errorBox = byId('submit-error');
function failField(id, message) {
  errorBox.hidden = false;
  errorBox.textContent = message;
  const field = byId(id);
  field.setCustomValidity(message);
  field.reportValidity();
  field.focus();
}

form.addEventListener('input', () => {
  for (const id of ['affiliation','name','comment','phone','email']) byId(id).setCustomValidity('');
  byId('display-note').hidden = !byId('display').checked;
  errorBox.hidden = true;
});

form.addEventListener('submit', async event => {
  event.preventDefault();
  const button = byId('submit-button');
  if (button.disabled) return;
  const values = {};
  for (const field of ['affiliation','name','phone','email','comment']) values[field] = byId(field).value.trim();
  if (!values.affiliation) return failField('affiliation','소속을 입력해 주세요.');
  if (!values.name) return failField('name','성명을 입력해 주세요.');
  values.interested = byId('interested').checked;
  values.display = byId('display').checked;
  if (values.interested && !values.phone && !values.email) {
    return failField('phone','초현수프 연구회에 관심을 가져주셔서 감사합니다! 추후 소식을 전해드릴 수 있도록 전화번호나 이메일 중 하나를 남겨주시겠어요?');
  }
  if (values.display && !values.comment) return failField('comment','전시에 걸 엽서 글을 적어 주세요.');
  values.selectedApps = [...selected];
  button.disabled = true;
  button.textContent = '제출 중입니다…';
  errorBox.hidden = true;
  try {
    submissionId ??= crypto.randomUUID();
    const response = await fetch('/api/guestbook', {
      method:'POST', headers:{'Content-Type':'application/json'},
      body:JSON.stringify({...values,submissionId})
    });
    const data = await response.json().catch(() => null);
    if (!response.ok || data?.success !== true) throw new Error(data?.error || '제출 중 오류가 발생했어요. 잠시 후 다시 시도해 주세요.');
    receipt = submissionId;
    byId('sent-title').textContent = '방명록이 소중하게 기록되었습니다!';
    submissionId = null;
    form.reset();
    selected.clear();
    if (categories.length) { renderCategory(0); selectionCount(); }
    byId('display-note').hidden = true;
    byId('withdraw-start').hidden = false;
    byId('withdraw-confirm').hidden = true;
    byId('withdraw-status').textContent = '';
    location.hash = 'sent';
  } catch (err) {
    errorBox.hidden = false;
    errorBox.textContent = err instanceof TypeError ? '서버 연결에 실패했습니다. 잠시 후 다시 시도해 주세요.' : err.message;
  } finally {
    button.disabled = false;
    button.textContent = '방명록 제출하기';
  }
});

byId('withdraw-start').addEventListener('click', () => {
  byId('withdraw-start').hidden = true;
  byId('withdraw-confirm').hidden = false;
  byId('withdraw-back').focus();
});
byId('withdraw-back').addEventListener('click', () => {
  byId('withdraw-confirm').hidden = true;
  byId('withdraw-start').hidden = false;
  byId('withdraw-start').focus();
  byId('withdraw-status').textContent = '';
});
byId('withdraw-final').addEventListener('click', async () => {
  if (!receipt) return;
  const button = byId('withdraw-final');
  button.disabled = true;
  byId('withdraw-back').disabled = true;
  byId('withdraw-status').textContent = '삭제 중이에요.';
  try {
    const response = await fetch('/api/withdraw', {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({submissionId:receipt})});
    const data = await response.json();
    if (!response.ok || data.success !== true) throw new Error();
    receipt = null;
    byId('withdraw-confirm').hidden = true;
    byId('sent-title').textContent = '내 제출을 취소했어요.';
    byId('sent-title').focus();
    byId('withdraw-status').textContent = '방명록과 전시에 보낸 글을 삭제했어요.';
  } catch {
    byId('withdraw-status').textContent = '제출을 취소하지 못했어요. 잠시 후 다시 시도해 주세요.';
  } finally {
    button.disabled = false;
    byId('withdraw-back').disabled = false;
  }
});

byId('catalog-retry').addEventListener('click',loadCatalog);
byId('gallery-refresh').addEventListener('click',() => loadGallery());
byId('gallery-more').addEventListener('click',() => loadGallery(true));
window.addEventListener('hashchange',() => navigate());
byId('page-title').tabIndex = -1;
navigate(false);
loadCatalog();
