'use strict';
const $ = selector => document.querySelector(selector);
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
let ideas = [];
let activeUser = null;
let siteStats = { totalVisits: 0, members: 0 };
let isLogin = false;
let filter = 'All';
const categories = ['All', 'Technology', 'Social impact'];
async function request(path, options = {}) {
  const response = await fetch(path, { credentials: 'same-origin', ...options, headers: { ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...(options.headers || {}) } });
  const result = response.headers.get('content-type')?.includes('application/json') ? await response.json() : null;
  if (!response.ok) throw new Error(result?.error || 'The request could not be completed.');
  return result;
}
function render() {
  const visible = ideas.filter(idea => filter === 'All' || idea.category === filter);
  $('#ideaGrid').innerHTML = visible.length ? visible.map(idea => `<article class="idea"><div class="idea-top"><span class="tag">${esc(idea.category)}</span><span class="hint">${esc(idea.stage)}</span></div><h3>${esc(idea.title)}</h3><p>${esc(idea.summary)}</p><div class="idea-foot"><b>${esc(idea.authorName || 'Community member')}</b>${idea.hasDeck ? `<a class="deck" href="/api/ideas/${encodeURIComponent(idea.id)}/deck" data-deck>↗ Pitch deck</a>` : '<span class="hint">No deck attached</span>'}</div></article>`).join('') : '<div class="empty">No ideas in this category yet. Be the first to share one.</div>';
  $('#ideaCount').textContent = String(ideas.length).padStart(2, '0');
  $('#visitCount').textContent = String(siteStats.totalVisits).padStart(2, '0');
  $('#memberCount').textContent = String(siteStats.members).padStart(2, '0');
  $('#profileName').textContent = activeUser ? `Hi, ${activeUser.name}` : '';
  $('#profileName').classList.toggle('hidden', !activeUser);
  $('#logoutBtn').classList.toggle('hidden', !activeUser);
  $('#loginNav').classList.toggle('hidden', !!activeUser);
  $('#joinNav').textContent = activeUser ? 'Share an idea' : 'Join the community';
}
async function refresh() {
  try {
    const [me, board, stats] = await Promise.all([request('/api/me'), request('/api/ideas'), request('/api/stats')]);
    activeUser = me.user; ideas = board.ideas; siteStats = stats; render();
  } catch (error) { $('#ideaGrid').innerHTML = `<div class="empty">${esc(error.message)}</div>`; }
}
function open(id) { document.getElementById(id).classList.add('open'); }
function close(id) { document.getElementById(id).classList.remove('open'); }
function showAuth(login = false) {
  isLogin = login;
  $('#authTitle').textContent = login ? 'Welcome back' : 'Join VentureSprig';
  $('#authSub').textContent = login ? 'Log in to continue sharing ideas.' : 'Create a profile to share your idea.';
  $('#authSubmit').textContent = login ? 'Log in' : 'Create profile';
  $('#togglePrompt').textContent = login ? 'New to VentureSprig?' : 'Already have a profile?';
  $('#authToggle').textContent = login ? 'Create an account' : 'Log in';
  document.querySelectorAll('[data-signup-only]').forEach(field => {
    field.classList.toggle('hidden', login);
    field.querySelectorAll('input,select').forEach(input => { input.required = !login; });
  });
  $('#fullName').required = !login; $('#age').required = !login; $('#phone').required = !login;
  $('#password').autocomplete = login ? 'current-password' : 'new-password';
  $('#authMsg').textContent = '';
  $('#authForm').reset();
  open('authBackdrop');
}
function showIdeaForm() { if (!activeUser) return showAuth(false); $('#ideaMsg').textContent = ''; open('ideaBackdrop'); }
['loginNav'].forEach(id => document.getElementById(id).addEventListener('click', () => showAuth(true)));
['joinNav', 'heroJoin', 'ctaJoin'].forEach(id => document.getElementById(id).addEventListener('click', showIdeaForm));
document.querySelectorAll('[data-close]').forEach(button => button.addEventListener('click', () => close(button.dataset.close)));
document.querySelectorAll('.modal-backdrop').forEach(backdrop => backdrop.addEventListener('click', event => { if (event.target === backdrop) backdrop.classList.remove('open'); }));
$('#authToggle').addEventListener('click', () => showAuth(!isLogin));
$('#authForm').addEventListener('submit', async event => {
  event.preventDefault(); const message = $('#authMsg'); const button = $('#authSubmit'); button.disabled = true; message.textContent = '';
  const body = { email: $('#email').value.trim(), password: $('#password').value };
  if (!isLogin) Object.assign(body, { name: $('#fullName').value.trim(), age: Number($('#age').value), phone: $('#phone').value.trim(), qualification: $('#qualification').value.trim(), situation: $('#situation').value });
  try { const result = await request(isLogin ? '/api/login' : '/api/register', { method: 'POST', body: JSON.stringify(body) }); activeUser = result.user; close('authBackdrop'); render(); if (!isLogin) showIdeaForm(); }
  catch (error) { message.textContent = error.message; }
  finally { button.disabled = false; }
});
$('#logoutBtn').addEventListener('click', async () => { try { await request('/api/logout', { method: 'POST', body: '{}' }); activeUser = null; render(); } catch (error) { window.alert(error.message); } });
$('#ideaForm').addEventListener('submit', async event => {
  event.preventDefault(); const message = $('#ideaMsg'); const button = event.submitter; message.textContent = ''; button.disabled = true;
  const file = $('#deck').files[0];
  if (file && (file.type !== 'application/pdf' || file.size > 10 * 1024 * 1024)) { message.textContent = 'Choose a PDF smaller than 10 MB.'; button.disabled = false; return; }
  try {
    let deckData = null;
    if (file) deckData = await new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = () => reject(new Error('Could not read the pitch deck.')); reader.readAsDataURL(file); });
    const body = { title: $('#ideaTitle').value.trim(), category: $('#category').value, stage: $('#stage').value, summary: $('#summary').value.trim(), deckData };
    await request('/api/ideas', { method: 'POST', body: JSON.stringify(body) });
    $('#ideaForm').reset(); close('ideaBackdrop'); filter = 'All'; document.querySelectorAll('.chip').forEach(chip => chip.classList.toggle('active', chip.dataset.filter === 'All')); await refresh(); document.querySelector('#ideas').scrollIntoView({ behavior: 'smooth' });
  } catch (error) { message.textContent = error.message; }
  finally { button.disabled = false; }
});
document.querySelectorAll('.chip').forEach(chip => chip.addEventListener('click', () => { filter = chip.dataset.filter; document.querySelectorAll('.chip').forEach(item => item.classList.toggle('active', item === chip)); render(); }));
$('#ideaGrid').addEventListener('click', event => { const link = event.target.closest('[data-deck]'); if (link && !activeUser) { event.preventDefault(); showAuth(true); } });
refresh();



