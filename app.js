import { emptyStructuredProfile, markProfileFieldEdited, selectResumeBullets } from './profile.mjs';

const STORAGE_KEY = 'northstar-job-workspace-v1';

const seedJobs = [
  { id: 'demo-1', title: 'Graduate Software Engineer', company: 'Example Systems', role: 'Software Engineering', location: 'Bengaluru, India', compensation: '₹22–28 LPA total (example)', eligibility: 'india', source: 'Example posting', url: '', description: 'Illustrative graduate role. Python, APIs, SQL, and production engineering fundamentals.', status: 'new', score: 92, skills: 'Python, APIs, SQL, backend', updatedAt: new Date().toISOString(), demo: true },
  { id: 'demo-2', title: 'Junior ML Engineer', company: 'Sample AI Labs', role: 'AI / ML', location: 'Remote from India', compensation: 'USD pay not verified', eligibility: 'unknown', source: 'Example posting', url: '', description: 'Illustrative role. Model evaluation, PyTorch, data pipelines, and inference services.', status: 'new', score: 86, skills: 'PyTorch, ML, FastAPI, evaluation', updatedAt: new Date().toISOString(), demo: true },
  { id: 'demo-3', title: 'Associate DevOps Engineer', company: 'Demo Cloud Co.', role: 'DevOps / SRE', location: 'Dublin, Ireland', compensation: '€90,000+ (example; not verified)', eligibility: 'sponsor', source: 'Example posting', url: '', description: 'Illustrative relocation role. The example assumes sponsorship; this is not a real vacancy.', status: 'new', score: 78, skills: 'Docker, Linux, CI/CD, observability', updatedAt: new Date().toISOString(), demo: true }
];

const defaultProfile = {
  fullname: '', firstname: '', email: '', phone: '', city: '', country: '',
  linkedin: '', github: '', portfolio: '', degree: '', college: '', grad: '', cgpa: '', resume: '',
  roles: '', skills: '', experience: '', projects: '',
  remoteIndia: true, relocation: true, photo: ''
};
const defaultSettings = { scheduleEnabled: false, frequency: 'daily', time: '08:00', timezone: 'Asia/Kolkata', limit: 100, provider: 'ollama', model: '', indiaTotal: 20, indiaBase: 15, indiaBaseTarget: 18, usd: 90000, eur: 90000, sources: [], gmailAutoSync: false, freeJobSources:['remotive','arbeitnow'] };
let state = loadState();
let localServiceAvailable = false;
let localSaveQueue = Promise.resolve();
let gmailAccessToken = null;
let gmailAccessExpiresAt = 0;
let gmailAccountEmail = '';
let googleIdentityLoading = null;
let gmailSyncTimer = null;
let gmailSyncRunning = false;
let appFilter = 'all';
let reviewJobId = null;
let pendingResumeExtraction = null;
let toastTimer;

function loadState() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    return { profile: { ...defaultProfile, ...(saved.profile || {}) }, structuredProfile:saved.structuredProfile||null, settings: { ...defaultSettings, ...(saved.settings || {}) }, jobs: Array.isArray(saved.jobs) ? saved.jobs : seedJobs.map(x => ({ ...x })), activity: Array.isArray(saved.activity) ? saved.activity : [], resumes:Array.isArray(saved.resumes)?saved.resumes:[], applications:Array.isArray(saved.applications)?saved.applications:[], pendingEmailUpdates:Array.isArray(saved.pendingEmailUpdates)?saved.pendingEmailUpdates:[], lastAgentSearch:saved.lastAgentSearch||null };
  } catch { return { profile: { ...defaultProfile }, structuredProfile:null, settings: { ...defaultSettings }, jobs: seedJobs.map(x => ({ ...x })), activity: [], resumes:[], applications:[], pendingEmailUpdates:[], lastAgentSearch:null }; }
}
function persist() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  if (localServiceAvailable) {
    localSaveQueue = localSaveQueue.then(async () => {
      const response = await fetch('/api/data', { method:'PUT', headers:{ 'Content-Type':'application/json' }, body:JSON.stringify(state) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Local save failed');
      if (Array.isArray(result.jobs)) { state.jobs = result.jobs; state.structuredProfile=result.structuredProfile||state.structuredProfile; localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); renderAll(); }
    }).catch(() => {});
  }
  renderAll();
}
function escapeHtml(s = '') { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function initials(name) { return (name || 'YP').trim().split(/\s+/).slice(0, 2).map(p => p[0]).join('').toUpperCase() || 'YP'; }
function scoreJob(job) {
  if (job.demo) return job.score;
  let score = 42;
  const role = (job.role || '').toLowerCase(), targets = state.profile.roles.toLowerCase();
  if ((role.includes('software') && /software|backend|engineer/.test(targets)) || (role.includes('devops') && /devops/.test(targets)) || (role.includes('ai') && /ai|machine/.test(targets)) || (role.includes('genai') && /genai|llm/.test(targets))) score += 25;
  const skills = (state.profile.skills || '').toLowerCase().split(/[,;\n]+/).map(x => x.trim()).filter(Boolean);
  const hay = `${job.title} ${job.description} ${job.skills}`.toLowerCase();
  const hits = skills.filter(s => s.length > 2 && hay.includes(s)).length;
  score += Math.min(25, hits * 5);
  if (job.eligibility === 'blocked') score = Math.min(score, 20);
  if (job.eligibility === 'unknown') score = Math.min(score, 70);
  return Math.min(99, score);
}
function fitInfo(job) {
  const score = scoreJob(job);
  if (job.eligibility === 'blocked') return { label: 'Not eligible', cls: 'fit-blocked', score };
  if (job.eligibility === 'unknown') return { label: 'Check eligibility', cls: 'fit-check', score };
  if (score >= 80) return { label: 'Strong fit', cls: 'fit-strong', score };
  return { label: 'Review fit', cls: 'fit-review', score };
}
function eligibilityLabel(value) { return ({ india: 'India eligible', remote: 'Remote from India', sponsor: 'Sponsorship stated', blocked: 'Local authorization only', unknown: 'Not verified' })[value] || 'Not verified'; }
function supportedApplyUrl(value) { try { const url=new URL(value); return url.protocol==='https:' && ((['boards.greenhouse.io','job-boards.greenhouse.io','boards.eu.greenhouse.io'].includes(url.hostname)&&/\/jobs\/\d+/i.test(url.pathname)) || (['jobs.lever.co','jobs.eu.lever.co'].includes(url.hostname)&&/^\/[^/]+\/[^/?#]+/.test(url.pathname))); } catch { return false; } }
function statusLabel(value) { return ({ new: 'New', saved: 'Saved', review: 'Needs review', applied: 'Applied', interview: 'Interview', rejected: 'Closed', offer: 'Offer' })[value] || 'New'; }
function addActivity(message) { state.activity.unshift({ message, at: new Date().toISOString() }); state.activity = state.activity.slice(0, 12); }
function showToast(message) { const el = document.getElementById('toast'); el.textContent = message; el.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('show'), 2600); }
function go(view) {
  document.querySelectorAll('.page').forEach(x => x.classList.remove('active-page'));
  document.getElementById(`page-${view}`)?.classList.add('active-page');
  document.querySelectorAll('.nav-item').forEach(x => x.classList.toggle('active', x.dataset.view === view));
  document.getElementById('crumb-title').textContent = ({ overview: 'Overview', jobs: 'Job matches', applications: 'Applications', profile: 'My profile', settings: 'Settings' })[view] || 'Overview';
  if (view === 'profile') populateProfile();
  if (view === 'settings') populateSettings();
  renderAll(); window.scrollTo({ top: 0, behavior: 'smooth' });
}
function populateProfile() {
  Object.entries(state.profile).forEach(([key, value]) => {
    const el = document.getElementById(`profile-${key}`);
    if (el && el.type !== 'checkbox' && key !== 'photo') el.value = value;
  });
  document.getElementById('profile-remote-india').checked = !!state.profile.remoteIndia;
  document.getElementById('profile-relocation').checked = !!state.profile.relocation;
  renderResumeLibrary();
  updatePhoto();
}
function readProfileForm() {
  const keys = ['fullname', 'firstname', 'email', 'phone', 'city', 'country', 'linkedin', 'github', 'portfolio', 'degree', 'college', 'grad', 'cgpa', 'resume', 'roles', 'skills', 'experience', 'projects'];
  keys.forEach(k => { const el = document.getElementById(`profile-${k}`); if (el) { const value = el.value.trim(); if (value !== state.profile[k]) state.profile = markProfileFieldEdited(state.profile, k, value); else state.profile[k] = value; } });
  state.profile.remoteIndia = document.getElementById('profile-remote-india').checked;
  state.profile.relocation = document.getElementById('profile-relocation').checked;
}
function getStructuredProfile() {
  state.structuredProfile ||= emptyStructuredProfile();
  return state.structuredProfile;
}
function syncLegacyProfileFacts() {
  const profile = getStructuredProfile();
  const legacy = state.profile;
  profile.identity = { ...profile.identity, fullName:legacy.fullname, email:legacy.email, phone:legacy.phone, city:legacy.city, country:legacy.country };
  profile.links = { github:legacy.github, linkedin:legacy.linkedin, portfolio:legacy.portfolio };
  if (legacy.degree || legacy.college) {
    const education = { id:'legacy-education', degree:legacy.degree, institution:legacy.college, university:'', graduationYear:legacy.grad, score:legacy.cgpa };
    profile.education = [education, ...profile.education.filter(item=>item.id !== 'legacy-education')];
  } else profile.education = profile.education.filter(item=>item.id !== 'legacy-education');
  const legacySkills = legacy.skills.split(',').map(value=>value.trim()).filter(Boolean).map((name,index)=>({ id:`legacy-skill-${index+1}`, name, group:'Unspecified', proficiency:'unspecified' }));
  profile.skills = [...profile.skills.filter(item=>!item.id?.startsWith('legacy-skill-')), ...legacySkills];
  profile.preferences.roleFamilies = legacy.roles.split(',').map(value=>value.trim()).filter(Boolean);
  profile.preferences.remoteFromIndia = legacy.remoteIndia;
  profile.preferences.relocation = legacy.relocation;
  profile.preferences.batchYear = legacy.grad;
  for (const [legacyKey, structuredKey] of [['fullname','identity.fullName'],['email','identity.email'],['phone','identity.phone'],['city','identity.city'],['country','identity.country'],['github','links.github'],['linkedin','links.linkedin'],['portfolio','links.portfolio'],['degree','education.degree'],['college','education.institution'],['grad','education.graduationYear'],['cgpa','education.score']]) {
    delete profile.factSources[structuredKey];
    const source = legacy.factProvenance?.[legacyKey];
    if (source) profile.factSources[structuredKey] = { type:source.sourceType === 'resume' ? 'resume' : source.sourceType === 'url' ? 'source_url' : 'user', confirmedAt:source.confirmedAt, reference:source.resumeName || source.sourceExcerpt || '' };
  }
  return profile;
}
function ensureStructuredProfilePanel() {
  const page = document.getElementById('page-profile');
  if (!page || document.getElementById('structured-profile-panel')) return;
  const panel = document.createElement('section');
  panel.id = 'structured-profile-panel';
  panel.className = 'panel form-panel structured-profile-panel';
  panel.innerHTML = `<div class="form-section-heading"><div class="section-symbol">✦</div><div><h2>Evidence library</h2><p>Save only facts you can support. Resume previews select existing facts and never rewrite them.</p></div></div><div class="button-row structured-actions"><button class="button button-outline" data-add-profile-fact="skill">Add skill</button><button class="button button-outline" data-add-profile-fact="project">Add project</button><button class="button button-outline" data-add-profile-fact="experience">Add experience</button><label>Resume emphasis<select id="resume-variant"><option value="sde">Software / DevOps</option><option value="ml">AI / ML</option></select></label><label>Optional job tags<input id="resume-keywords" placeholder="backend, APIs, computer-vision"></label><button class="button button-secondary" id="preview-resume">Preview</button><button class="button button-outline" id="profile-history">Restore version</button><button class="button button-primary" id="save-structured-profile">Save evidence</button></div><div id="structured-profile-list"></div><div id="structured-resume-preview" class="structured-resume-preview" hidden aria-live="polite"></div>`;
  page.insertBefore(panel, page.querySelector('.settings-layout'));
  panel.addEventListener('click', event => {
    const addButton = event.target.closest('[data-add-profile-fact]');
    if (addButton) addStructuredFact(addButton.dataset.addProfileFact);
    const removeButton = event.target.closest('[data-remove-profile-fact]');
    if (removeButton) removeStructuredFact(removeButton.dataset.removeProfileFact, removeButton.dataset.id);
    if (event.target.closest('#save-structured-profile')) saveStructuredProfile();
    if (event.target.closest('#preview-resume')) renderStructuredResumePreview();
    if (event.target.closest('#profile-history')) restoreStructuredProfileRevision();
    if (event.target.closest('#download-docx')) downloadStructuredResumeDocx();
  });
  renderStructuredProfileEditor();
}
function addStructuredFact(kind) {
  const profile = syncLegacyProfileFacts();
  const id = crypto.randomUUID();
  const confirmedAt = new Date().toISOString();
  if (kind === 'skill') {
    const name = prompt('Skill name (use a skill you can discuss):')?.trim();
    if (!name) return;
    const group = prompt('Skill group (for example, programming, cloud, or ML):')?.trim() || 'Unspecified';
    const levels = ['beginner','intermediate','advanced','expert','unspecified'];
    const answer = prompt(`Proficiency: ${levels.join(', ')}`, 'unspecified')?.trim().toLowerCase() || 'unspecified';
    if (!levels.includes(answer)) return showToast(`Choose one: ${levels.join(', ')}`);
    profile.skills.push({ id, name, group, proficiency:answer });
  } else {
    const name = prompt(kind === 'project' ? 'Project name:' : 'Role or internship title:')?.trim();
    if (!name) return;
    const summary = prompt('One-line description using only your confirmed facts:')?.trim();
    if (!summary) return;
    const organization = kind === 'experience' ? prompt('Employer or lab name (leave blank if not provided):')?.trim() || '' : '';
    const tags = (prompt('Search tags, separated by commas (optional):') || '').split(',').map(value=>value.trim()).filter(Boolean);
    const bulletText = prompt('Evidence bullets, one per line. Leave blank if you have none:') || '';
    const bullets = bulletText.split(/\r?\n/).map(value=>value.trim()).filter(Boolean).map((text,index)=>({ id:`${id}-bullet-${index+1}`, text, tags:[...tags] }));
    const item = { id, name, oneLiner:summary, tags, bullets };
    if (kind === 'experience') item.organization = organization;
    profile[kind === 'project' ? 'projects' : 'experience'].push(item);
  }
  profile.factSources[id] = { type:'user', confirmedAt };
  renderStructuredProfileEditor();
  saveStructuredProfile();
}
function removeStructuredFact(section, id) {
  if (!confirm('Remove this item from your profile?')) return;
  const profile = syncLegacyProfileFacts();
  profile[section] = profile[section].filter(item=>item.id !== id);
  delete profile.factSources[id];
  renderStructuredProfileEditor();
  saveStructuredProfile();
}
function renderStructuredProfileEditor() {
  const list = document.getElementById('structured-profile-list');
  if (!list) return;
  const profile = syncLegacyProfileFacts();
  const renderRows = (section, items) => `<div class="structured-fact-section"><h3>${section === 'projects' ? 'Projects' : section === 'experience' ? 'Experience' : 'Skills'}</h3>${items.length ? items.map(item=>`<article class="structured-fact-row"><div><strong>${escapeHtml(item.name || item.organization)}</strong><span>${escapeHtml(item.oneLiner || `${item.group || ''} · ${item.proficiency || ''}`)}</span>${item.bullets?.length ? `<small>${item.bullets.length} evidence bullet(s)</small>` : ''}</div><button class="text-button danger-text" data-remove-profile-fact="${section}" data-id="${escapeHtml(item.id)}" aria-label="Remove ${escapeHtml(item.name || item.organization)}">Remove</button></article>`).join('') : '<p class="empty-inline">No confirmed entries yet.</p>'}</div>`;
  list.innerHTML = `${renderRows('skills', profile.skills)}${renderRows('projects', profile.projects)}${renderRows('experience', profile.experience)}`;
}
async function saveStructuredProfile() {
  const profile = syncLegacyProfileFacts();
  profile.updatedAt = new Date().toISOString();
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  if (!localServiceAvailable) { showToast('Saved in this browser. Start the local server to save profile history.'); return; }
  try {
    await localSaveQueue;
    const response = await fetch('/api/profile', { method:'PUT', headers:{ 'Content-Type':'application/json' }, body:JSON.stringify({ profile }) });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Could not save structured profile.');
    state.structuredProfile = result.profile;
    state.profileRevision = result.revision;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    renderStructuredProfileEditor();
    showToast('Evidence profile saved');
  } catch (error) { showToast(error.message); }
}
async function restoreStructuredProfileRevision() {
  if (!localServiceAvailable) return showToast('Start the local server to view saved profile versions.');
  try {
    const history = await fetch('/api/profile/history').then(response=>response.json());
    if (!history.revisions?.length) return showToast('No earlier profile versions are saved yet.');
    const choices = history.revisions.map(item=>`${item.revision} · ${new Date(item.updatedAt).toLocaleString()}`).join('\n');
    const answer = prompt(`Enter the revision number to restore:\n${choices}`);
    if (answer === null) return;
    const revision = Number(answer);
    if (!history.revisions.some(item=>item.revision === revision) || !confirm(`Restore profile revision ${revision}? This creates a new revision and keeps the current profile in history.`)) return;
    const response = await fetch('/api/profile/restore', { method:'POST', headers:{ 'Content-Type':'application/json' }, body:JSON.stringify({ revision }) });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Could not restore profile version.');
    state.structuredProfile = result.profile;
    state.profileRevision = result.revision;
    const education = result.profile.education[0] || {};
    Object.assign(state.profile, { fullname:result.profile.identity.fullName, email:result.profile.identity.email, phone:result.profile.identity.phone, city:result.profile.identity.city, country:result.profile.identity.country, github:result.profile.links.github, linkedin:result.profile.links.linkedin, portfolio:result.profile.links.portfolio, degree:education.degree || '', college:education.institution || '', grad:result.profile.preferences.batchYear || education.graduationYear || '', cgpa:education.score || '', skills:result.profile.skills.filter(skill=>skill.id.startsWith('legacy-skill-')).map(skill=>skill.name).join(', '), roles:result.profile.preferences.roleFamilies.join(', '), remoteIndia:result.profile.preferences.remoteFromIndia, relocation:result.profile.preferences.relocation });
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    populateProfile();
    renderStructuredProfileEditor();
    showToast(`Restored revision ${revision} as a new profile version`);
  } catch (error) { showToast(error.message); }
}
function renderStructuredResumePreview() {
  const profile = syncLegacyProfileFacts();
  const variant = document.getElementById('resume-variant').value;
  const jobKeywords = document.getElementById('resume-keywords').value.split(',').map(value=>value.trim()).filter(Boolean);
  const selected = selectResumeBullets(profile, variant, jobKeywords);
  const sections = [];
  for (const section of ['experience','projects','skills','education','achievements']) {
    const entries = selected.filter(item=>item.section === section);
    if (!entries.length) continue;
    const content = section === 'skills'
      ? profile.skills.map(item=>`${escapeHtml(item.name)}${item.group ? ` · ${escapeHtml(item.group)}` : ''}`).join(' | ')
      : section === 'education'
        ? profile.education.map(item=>`<p>${escapeHtml(item.degree)} · ${escapeHtml(item.institution)} ${escapeHtml(item.graduationYear)}</p>`).join('')
        : entries.map(selection=>{
          const item = profile[section].find(entry=>entry.id === selection.entryId);
          if (!item) return '';
          const bullets = item.bullets.filter(bullet=>selection.bulletIds.includes(bullet.id));
          return `<article><h4>${escapeHtml(item.name || item.organization)}</h4><p>${escapeHtml(item.oneLiner || item.title || '')}</p><ul>${bullets.map(bullet=>`<li>${escapeHtml(bullet.text)}</li>`).join('')}</ul></article>`;
        }).join('');
    sections.push(`<section><h3>${escapeHtml(section[0].toUpperCase()+section.slice(1))}</h3>${content}</section>`);
  }
  const output = document.getElementById('structured-resume-preview');
  output.innerHTML = `<div class="resume-preview-heading"><div><span>${variant === 'sde' ? 'SOFTWARE / DEVOPS' : 'AI / ML'} · FACT-ONLY PREVIEW</span><h2>${escapeHtml(profile.identity.fullName || 'Candidate name')}</h2><p>${escapeHtml([profile.identity.email, profile.identity.phone, profile.identity.city, profile.identity.country].filter(Boolean).join(' · '))}</p></div><div><button class="button button-secondary" id="print-resume-preview">Print / Save PDF</button><button class="button button-secondary" id="download-docx">Download DOCX</button><button class="text-button" id="close-resume-preview">Close</button></div></div>${sections.join('') || '<p>Add evidence bullets to preview a resume.</p>'}`;
  output.hidden = false;
  output.querySelector('#close-resume-preview').addEventListener('click',()=>{output.hidden=true;});
  output.querySelector('#print-resume-preview').addEventListener('click',()=>{document.body.classList.add('resume-print');window.addEventListener('afterprint',()=>document.body.classList.remove('resume-print'),{once:true});window.print();});
}
async function downloadStructuredResumeDocx() {
  if (!localServiceAvailable) return showToast('Start the local server to export a DOCX resume.');
  const variant = document.getElementById('resume-variant').value;
  const jobKeywords = document.getElementById('resume-keywords').value.split(',').map(value=>value.trim()).filter(Boolean);
  try {
    await localSaveQueue;
    const response = await fetch('/api/profile/resume.docx', { method:'POST', headers:{ 'Content-Type':'application/json' }, body:JSON.stringify({ variant, jobKeywords }) });
    if (!response.ok) { const error = await response.json(); throw new Error(error.error || 'DOCX export failed.'); }
    const blob = await response.blob();
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = `northstar-${variant}-resume.docx`;
    link.click();
    URL.revokeObjectURL(objectUrl);
    showToast('DOCX resume downloaded');
  } catch (error) { showToast(error.message); }
}
function populateSettings() {
  const s = state.settings;
  document.getElementById('schedule-enabled').checked = s.scheduleEnabled; document.getElementById('schedule-frequency').value = s.frequency;
  document.getElementById('schedule-time').value = s.time; document.getElementById('schedule-timezone').value = s.timezone;
  document.getElementById('schedule-limit').value = s.limit; document.getElementById('model-provider').value = s.provider;
  document.getElementById('model-name').value = s.model; document.getElementById('target-india-total').value = s.indiaTotal;
  document.getElementById('target-india-base').value = s.indiaBase; document.getElementById('target-india-base-target').value = s.indiaBaseTarget;
  document.getElementById('target-usd').value = s.usd; document.getElementById('target-eur').value = s.eur;
  document.getElementById('source-boards').value = (s.sources || []).map(x => `${x.provider}:${x.board}`).join('\n');
  document.getElementById('gmail-auto-sync').checked=!!s.gmailAutoSync; document.getElementById('source-remotive').checked=(s.freeJobSources||['remotive','arbeitnow']).includes('remotive'); document.getElementById('source-arbeitnow').checked=(s.freeJobSources||['remotive','arbeitnow']).includes('arbeitnow');
  const sync = document.getElementById('sync-status');
  if (sync) sync.textContent = state.lastSync ? `Last sync: ${new Date(state.lastSync).toLocaleString()}${(state.lastSyncErrors || []).length ? ` · ${(state.lastSyncErrors || []).length} source error(s)` : ''}` : 'No source sync has run from this app yet.';
  updateProviderInfo();
}
function readSettingsForm() {
  const sources = document.getElementById('source-boards').value.split(/[\r\n,]+/).map(line => {
    const [provider, ...rest] = line.trim().split(':'); return { provider:(provider || '').trim().toLowerCase(), board:rest.join(':').trim() };
  }).filter(x => ['greenhouse','lever'].includes(x.provider) && x.board);
  state.settings = { ...state.settings, scheduleEnabled: document.getElementById('schedule-enabled').checked, frequency: document.getElementById('schedule-frequency').value, time: document.getElementById('schedule-time').value, timezone: document.getElementById('schedule-timezone').value, limit: +document.getElementById('schedule-limit').value || 100, provider: document.getElementById('model-provider').value, model: document.getElementById('model-name').value.trim(), indiaTotal: +document.getElementById('target-india-total').value || 20, indiaBase: +document.getElementById('target-india-base').value || 15, indiaBaseTarget: +document.getElementById('target-india-base-target').value || 18, usd: +document.getElementById('target-usd').value || 90000, eur: +document.getElementById('target-eur').value || 90000, gmailAutoSync:document.getElementById('gmail-auto-sync').checked, freeJobSources:['remotive','arbeitnow'].filter(provider=>document.getElementById('source-'+provider).checked), sources };
}
function updateProviderInfo() {
  const value = document.getElementById('model-provider')?.value || 'ollama';
  document.getElementById('provider-info').textContent = ({ ollama: 'Local model preference only. The preview does not connect to Ollama yet.', groq: 'Provider preference only. A secure local backend is required before connecting Groq.', openai: 'Provider preference only. A secure local backend is required before connecting OpenAI.', none: 'AI drafting is disabled until you choose a provider.' })[value];
}
function updatePhoto() {
  const photo = state.profile.photo, els = [document.getElementById('photo-preview'), document.getElementById('sidebar-avatar'), document.getElementById('top-avatar')];
  els.forEach(el => { if (!el) return; if (photo) { el.innerHTML = `<img src="${photo}" alt="Profile picture">`; el.classList.add('has-photo'); } else { el.textContent = initials(state.profile.fullname); el.classList.remove('has-photo'); } });
}
function renderResumeLibrary() {
  state.resumes = Array.isArray(state.resumes) ? state.resumes : [];
  const select = document.getElementById('resume-select'), list = document.getElementById('resume-list'), status = document.getElementById('resume-status');
  if (!select || !list || !status) return;
  select.innerHTML = '<option value="">No uploaded resume selected</option>' + state.resumes.map(r=>`<option value="${escapeHtml(r.id)}" ${state.profile.activeResumeId===r.id?'selected':''}>${escapeHtml(r.name)}</option>`).join('');
  list.innerHTML = state.resumes.map(r=>`<div class="resume-item"><span>▤</span><div><strong>${escapeHtml(r.name)}</strong><small>${(r.size/1024).toFixed(0)} KB · Added ${new Date(r.uploadedAt).toLocaleDateString()}</small></div><button class="text-button" data-extract-resume="${escapeHtml(r.id)}">Review facts</button><a class="text-button" href="/api/resumes/${encodeURIComponent(r.id)}" download>Download</a><button data-delete-resume="${escapeHtml(r.id)}">Remove</button></div>`).join('');
  status.textContent = state.resumes.length ? `${state.resumes.length} resume version(s) stored locally.` : 'No resume file has been uploaded to this local app yet.';
  list.querySelectorAll('[data-delete-resume]').forEach(btn=>btn.addEventListener('click',()=>deleteResume(btn.dataset.deleteResume)));
  list.querySelectorAll('[data-extract-resume]').forEach(btn=>btn.addEventListener('click',()=>extractResume(btn.dataset.extractResume)));
}
async function extractResume(id) {
  const resume = (state.resumes || []).find(item => item.id === id);
  if (!resume) return;
  const status = document.getElementById('resume-status');
  status.textContent = `Reading ${resume.name} locally…`;
  try {
    const response = await fetch(`/api/resumes/${encodeURIComponent(id)}/extract`, { method:'POST' });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Could not read this resume');
    pendingResumeExtraction = result;
    document.getElementById('resume-review-title').textContent = `Review details from ${resume.name}`;
    document.getElementById('resume-review-meta').textContent = `${result.facts.length} possible facts found · ${result.textCharacters.toLocaleString()} characters read on this computer`;
    document.getElementById('resume-review-content').innerHTML = result.facts.map(fact=>`<article class="fact-review-row"><label class="checkbox-field"><input type="checkbox" data-confirm-resume-fact="${escapeHtml(fact.key)}"><span>Use this value</span></label><label>${escapeHtml(fact.label)}<input data-resume-fact-value="${escapeHtml(fact.key)}" value="${escapeHtml(fact.value)}"></label><small>Source excerpt · ${escapeHtml(fact.evidence)} · ${escapeHtml(fact.confidence)} confidence</small></article>`).join('');
    const dialog = document.getElementById('resume-review-dialog');
    if (!dialog.open) dialog.showModal();
    status.textContent = 'Review each suggestion. Only checked facts will be added to your profile.';
  } catch(error) { status.textContent = error.message; showToast(error.message); }
}
function confirmResumeFacts() {
  if (!pendingResumeExtraction) return;
  const confirmedAt = new Date().toISOString();
  state.profile.factProvenance = { ...(state.profile.factProvenance || {}) };
  let count = 0;
  document.querySelectorAll('[data-confirm-resume-fact]:checked').forEach(checkbox => {
    const key = checkbox.dataset.confirmResumeFact;
    const field = document.querySelector(`[data-resume-fact-value="${CSS.escape(key)}"]`);
    const value = field?.value.trim();
    if (!value || !Object.hasOwn(defaultProfile, key)) return;
    state.profile[key] = value;
    const profileField = document.getElementById(`profile-${key}`);
    if (profileField) profileField.value = value;
    state.profile.factProvenance[key] = { sourceType:'resume', resumeId:pendingResumeExtraction.resumeId, resumeName:pendingResumeExtraction.originalName, extractedAt:pendingResumeExtraction.extractedAt, confirmedAt, sourceExcerpt:pendingResumeExtraction.facts.find(fact => fact.key === key)?.evidence || '' };
    count += 1;
  });
  addActivity(`Confirmed ${count} profile fact${count === 1 ? '' : 's'} from a resume`);
  persist();
  document.getElementById('resume-review-dialog').close();
  document.getElementById('resume-status').textContent = count ? `${count} confirmed fact${count === 1 ? '' : 's'} added to your profile.` : 'No facts were selected; your profile was not changed.';
  pendingResumeExtraction = null;
  showToast(count ? `${count} confirmed profile facts saved` : 'No facts selected');
}
async function uploadResume(file) {
  if (!file) return;
  const ext = file.name.toLowerCase().split('.').pop();
  if (!['pdf','docx'].includes(ext)) { showToast('Choose a PDF or DOCX resume'); return; }
  if (file.size > 10 * 1024 * 1024) { showToast('Resume must be 10 MB or smaller'); return; }
  if (!localServiceAvailable) { showToast('Start the Windows local server before uploading a resume'); return; }
  const reader = new FileReader();
  reader.onload = async () => {
    const dataBase64 = String(reader.result).split(',')[1] || '';
    try {
      const response = await fetch('/api/resumes',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:file.name,type:file.type,dataBase64})});
      const result = await response.json(); if(!response.ok) throw new Error(result.error || 'Resume upload failed');
      state.resumes = [...(state.resumes||[]).filter(r=>r.id!==result.resume.id),result.resume];
      state.profile.activeResumeId = result.resume.id; state.profile.resume = result.resume.name;
      addActivity(`Added resume version ${result.resume.name}`); persist(); renderResumeLibrary(); showToast('Resume saved on this computer');
    } catch(error) { showToast(error.message); }
  };
  reader.readAsDataURL(file);
}
async function deleteResume(id) {
  if (!confirm('Remove this resume file from the local workspace?')) return;
  try {
    const response=await fetch(`/api/resumes/${encodeURIComponent(id)}`,{method:'DELETE'}); const result=await response.json();
    if(!response.ok) throw new Error(result.error || 'Could not remove resume');
    state.resumes=(state.resumes||[]).filter(r=>r.id!==id);
    if(state.profile.activeResumeId===id){state.profile.activeResumeId='';state.profile.resume='';}
    addActivity('Removed a resume version'); persist(); renderResumeLibrary(); showToast('Resume removed from this computer');
  } catch(error) { showToast(error.message); }
}
function renderAll() { renderDashboard(); renderJobs(); renderApplications(); updateHeader(); }
function updateHeader() {
  document.getElementById('sidebar-name').textContent = state.profile.fullname || 'Your profile';
  document.getElementById('welcome-name').textContent = state.profile.firstname || 'there';
  updatePhoto();
  document.getElementById('display-india-total').textContent = `₹${state.settings.indiaTotal} LPA+`;
  document.getElementById('display-india-base').textContent = `Base salary target ₹${state.settings.indiaBase}–${state.settings.indiaBaseTarget} LPA+`;
  document.getElementById('display-intl-pay').textContent = `$${Number(state.settings.usd).toLocaleString()} / €${Number(state.settings.eur).toLocaleString()}+`;
}
function renderDashboard() {
  const tracked = state.jobs.filter(j => j.status !== 'new');
  const review = state.jobs.filter(j => j.status === 'review');
  const strong = state.jobs.filter(j => fitInfo(j).label === 'Strong fit').length;
  document.getElementById('stat-strong').textContent = state.jobs.some(j => j.demo) ? `${strong}` : '—';
  document.getElementById('stat-pipeline').textContent = tracked.length;
  document.getElementById('stat-review').textContent = review.length;
  document.getElementById('pipeline-total').textContent = tracked.length;
  const saved = state.jobs.filter(j => j.status === 'saved').length, applied = state.jobs.filter(j => ['applied', 'interview', 'offer'].includes(j.status)).length;
  document.getElementById('legend-saved').textContent = saved; document.getElementById('legend-review').textContent = review.length; document.getElementById('legend-applied').textContent = applied;
  document.getElementById('bar-saved').style.width = `${tracked.length ? saved / tracked.length * 100 : 0}%`;
  document.getElementById('bar-review').style.width = `${tracked.length ? review.length / tracked.length * 100 : 0}%`;
  document.getElementById('bar-applied').style.width = `${tracked.length ? applied / tracked.length * 100 : 0}%`;
  document.getElementById('match-count').textContent = state.jobs.length; document.getElementById('app-count').textContent = tracked.length;
  const list = document.getElementById('top-jobs'), empty = document.getElementById('empty-top');
  const top = state.jobs.filter(j => j.status !== 'rejected').sort((a,b) => scoreJob(b)-scoreJob(a)).slice(0, 3);
  list.innerHTML = top.map(job => miniJobCard(job)).join(''); empty.style.display = top.length ? 'none' : 'block';
  const acts = document.getElementById('activity-list');
  acts.innerHTML = state.activity.slice(0, 4).map(a => `<div class="activity-row"><span class="activity-mark">↗</span><div><strong>${escapeHtml(a.message)}</strong><small>${new Date(a.at).toLocaleString()}</small></div></div>`).join('');
  document.getElementById('empty-activity').style.display = state.activity.length ? 'none' : 'flex';
  const filled = ['fullname','email','phone','city','linkedin','github','degree','grad','skills'].filter(k => !!state.profile[k]).length;
  const pct = Math.round(filled / 9 * 100); document.getElementById('profile-progress').style.width = `${pct}%`; document.getElementById('profile-percent').textContent = `${pct}% complete`;
  document.getElementById('stat-next').textContent = state.settings.scheduleEnabled ? state.settings.time : 'Not scheduled';
  document.getElementById('stat-sync-foot').textContent = state.settings.scheduleEnabled ? `Local schedule · ${state.settings.frequency}` : (state.lastSync ? `Last sync · ${new Date(state.lastSync).toLocaleDateString()}` : 'Set a local search schedule');
}
function miniJobCard(job) {
  const fit = fitInfo(job); return `<article class="mini-job"><div class="company-logo ${job.logoClass || 'logo-green'}">${escapeHtml(job.company.slice(0,1).toUpperCase())}</div><div class="mini-job-main"><div class="mini-job-title"><strong>${escapeHtml(job.title)}</strong><span class="fit-pill ${fit.cls}">${fit.label}</span></div><div class="mini-job-meta">${escapeHtml(job.company)} <i>·</i> ${escapeHtml(job.location)}</div></div><div class="mini-job-score"><b>${fit.score}</b><small>MATCH</small></div><button class="mini-more" data-open-job="${job.id}">→</button></article>`;
}
function renderJobs() {
  const query = (document.getElementById('job-search')?.value || '').toLowerCase(), role = document.getElementById('filter-role')?.value || 'all', loc = document.getElementById('filter-location')?.value || 'all', f = document.getElementById('filter-state')?.value || 'all';
  const jobs = state.jobs.filter(j => {
    const hay = `${j.title} ${j.company} ${j.location} ${j.skills} ${j.description}`.toLowerCase(); if (query && !hay.includes(query)) return false;
    if (role !== 'all' && j.role !== role) return false;
    if (loc === 'India' && !/india/i.test(j.location)) return false;
    if (loc === 'Remote from India' && !/remote/i.test(j.location)) return false;
    if (loc === 'Relocation' && /india/i.test(j.location)) return false;
    const fit = fitInfo(j); if (f === 'strong' && fit.label !== 'Strong fit') return false; if (f === 'maybe' && fit.label !== 'Review fit') return false; if (f === 'unknown' && fit.label !== 'Check eligibility') return false; if (f === 'blocked' && fit.label !== 'Not eligible') return false;
    return true;
  });
  document.getElementById('job-result-label').textContent = `${jobs.length} ${jobs.length === 1 ? 'role' : 'roles'}`;
  document.getElementById('empty-jobs').style.display = jobs.length ? 'none' : 'block';
  document.getElementById('jobs-tbody').innerHTML = jobs.map(j => {
    const fit = fitInfo(j); const sourceLink=j.sourceUrl||j.url; const sourceBadge=j.sourceName&&sourceLink?`<a class="job-source-link" href="${escapeHtml(sourceLink)}" target="_blank" rel="noopener noreferrer">via ${escapeHtml(j.sourceName)} ↗</a>`:''; return `<tr><td><input class="job-select" type="checkbox" value="${j.id}" aria-label="Select ${escapeHtml(j.title)}"></td><td><div class="role-cell"><div class="company-logo ${j.logoClass || 'logo-green'}">${escapeHtml(j.company.slice(0,1).toUpperCase())}</div><div><strong>${escapeHtml(j.title)}</strong><span>${escapeHtml(j.company)} ${j.demo ? '<em class="sample-inline">EXAMPLE</em>' : ''}</span>${sourceBadge}</div></div></td><td>${escapeHtml(j.location)}</td><td><span class="pay-main">${escapeHtml(j.compensation || 'Not disclosed')}</span><small class="cell-sub">${j.compensation ? 'Evidence not verified' : 'Not disclosed'}</small></td><td><span class="fit-pill ${fit.cls}">${fit.label}</span><small class="cell-sub">${fit.score}/100 estimate</small></td><td><span class="eligibility-pill ${j.eligibility === 'unknown' ? 'eligibility-unknown' : j.eligibility === 'blocked' ? 'eligibility-blocked' : 'eligibility-ok'}">${eligibilityLabel(j.eligibility)}</span></td><td><select class="status-select" data-status-id="${j.id}">${['new','saved','review','applied','interview','offer','rejected'].map(v => `<option value="${v}" ${j.status===v?'selected':''}>${statusLabel(v)}</option>`).join('')}</select></td><td><button class="row-more" data-open-job="${j.id}" title="Review role">···</button></td></tr>`;
  }).join('');
  document.querySelectorAll('.job-select').forEach(x => x.addEventListener('change', updateBulkBar));
  document.querySelectorAll('[data-status-id]').forEach(x => x.addEventListener('change', e => setJobStatus(e.target.dataset.statusId, e.target.value)));
  document.querySelectorAll('[data-open-job]').forEach(x => x.addEventListener('click', e => openReview(e.currentTarget.dataset.openJob)));
  updateBulkBar();
}
function renderApplications() {
  const tracked = state.jobs.filter(j => j.status !== 'new');
  const filtered = appFilter === 'all' ? tracked : tracked.filter(j => appFilter === 'saved' ? j.status === 'saved' : appFilter === 'review' ? j.status === 'review' : appFilter === 'applied' ? j.status === 'applied' : j.status === 'interview');
  document.getElementById('all-app-count').textContent = tracked.length;
  document.getElementById('saved-app-count').textContent = tracked.filter(j=>j.status==='saved').length;
  document.getElementById('review-app-count').textContent = tracked.filter(j=>j.status==='review').length;
  document.getElementById('applied-app-count').textContent = tracked.filter(j=>j.status==='applied').length;
  document.getElementById('interview-app-count').textContent = tracked.filter(j=>j.status==='interview').length;
  document.getElementById('empty-apps').style.display = tracked.length ? 'none' : 'block';
  const pending = state.pendingEmailUpdates || [];
  const cards = filtered.map(j => {
    const fit = fitInfo(j), app = (state.applications || []).find(x => x.id === j.applicationId), history = j.statusHistory || [];
    const workflowState = app ? `<span class="tracker-workflow">Application workflow: ${escapeHtml(app.state.replaceAll('_',' '))}</span>` : '';
    const evidence = app?.submissionEvidence ? `<div class="tracker-evidence"><strong>Submission confirmed · ${escapeHtml(new Date(app.submittedAt || Date.now()).toLocaleString())}</strong><span>${escapeHtml(app.submissionEvidence.confirmationText || app.submissionEvidence.url || 'Success signal observed on employer form')}</span></div>` : '';
    const timeline = [...history].slice(-4).reverse().map(h => `<li><span>${escapeHtml(statusLabel(h.status))}</span><small>${escapeHtml(new Date(h.at).toLocaleString())}${h.source ? ` · ${escapeHtml(h.source)}` : ''}</small></li>`).join('');
    const suggestions = pending.filter(x => x.jobId === j.id).map(x => `<div class="email-suggestion"><strong>Email suggests: ${escapeHtml(statusLabel(x.status))}</strong><span>${escapeHtml(x.subject)}${x.date ? ` · ${escapeHtml(x.date)}` : ''}</span>${x.excerpt ? `<small>${escapeHtml(x.excerpt)}</small>` : ''}${x.sourceLink ? `<a href="${escapeHtml(x.sourceLink)}" target="_blank" rel="noreferrer">Open message</a>` : ''}<div><button class="text-button" data-confirm-email="${escapeHtml(x.id)}">Confirm update</button><button class="text-button muted" data-dismiss-email="${escapeHtml(x.id)}">Dismiss</button></div></div>`).join('');
    return `<article class="application-card"><div class="app-card-top"><div class="company-logo ${j.logoClass || 'logo-green'}">${escapeHtml(j.company.slice(0,1).toUpperCase())}</div><span class="status-badge status-${j.status}">${statusLabel(j.status)}</span></div><h3>${escapeHtml(j.title)}</h3><p>${escapeHtml(j.company)} · ${escapeHtml(j.location)}</p><div class="app-card-info"><span>${escapeHtml(j.compensation || 'Pay not disclosed')}</span><span class="fit-pill ${fit.cls}">${fit.label}</span></div>${workflowState}${evidence}${suggestions}${timeline ? `<details class="tracker-history"><summary>Status history</summary><ol>${timeline}</ol></details>` : ''}<div class="app-card-footer"><span>Updated ${new Date(j.updatedAt || Date.now()).toLocaleDateString()}</span><button class="text-button" data-open-job="${j.id}">Review role →</button></div></article>`;
  }).join('');
  document.getElementById('application-cards').innerHTML = cards;
  document.getElementById('add-email-update').disabled = tracked.length === 0;
  document.querySelectorAll('[data-open-job]').forEach(x => x.addEventListener('click', e => openReview(e.currentTarget.dataset.openJob)));
  document.querySelectorAll('[data-confirm-email]').forEach(x=>x.addEventListener('click',()=>confirmEmailUpdate(x.dataset.confirmEmail)));
  document.querySelectorAll('[data-dismiss-email]').forEach(x=>x.addEventListener('click',()=>{state.pendingEmailUpdates=state.pendingEmailUpdates.filter(u=>u.id!==x.dataset.dismissEmail);persist();}));
}
function updateBulkBar() {
  const selected = [...document.querySelectorAll('.job-select:checked')].map(x => x.value);
  document.getElementById('selected-count').textContent = `${selected.length} selected`;
  document.getElementById('bulk-bar').classList.toggle('visible', selected.length > 0);
}
function setJobStatus(id, status, source = 'Manual update') {
  const j = state.jobs.find(x => x.id === id); if (!j) return; const at = new Date().toISOString();
  if (!j.statusHistory?.length) j.statusHistory = [{ status:j.status, at:j.updatedAt || at, source:'Existing tracker status' }];
  if (j.status !== status) (j.statusHistory ||= []).push({ status, at, source });
  j.status = status; j.updatedAt = at;
  addActivity(`${j.title} at ${j.company} moved to ${statusLabel(status)}${source === 'Manual update' ? '' : ` (${source})`}`); persist(); showToast(`Status updated: ${statusLabel(status)}`);
}
function confirmEmailUpdate(id) { const update=(state.pendingEmailUpdates||[]).find(x=>x.id===id); if(!update)return; setJobStatus(update.jobId,update.status,'email update confirmed by you'); state.pendingEmailUpdates=state.pendingEmailUpdates.filter(x=>x.id!==id); persist(); }
function openReview(id) {
  const j = state.jobs.find(x => x.id === id); if (!j) return; reviewJobId = id;
  document.getElementById('review-title').textContent = `${j.title} · ${j.company}`;
  const profile = state.profile;
  const data = [['Name',profile.fullname],['Email',profile.email],['Phone',profile.phone],['Current location',`${profile.city}, ${profile.country}`],['Degree',profile.degree],['Graduation',profile.grad],['Internship experience',profile.experience],['Work authorization','India only; overseas roles require employer sponsorship'],['Target role fit',j.role],['Eligibility evidence',eligibilityLabel(j.eligibility)]];
  const gates = j.eligibilityReview?.gates || {};
  const gateHtml = Object.entries(gates).map(([key, gate]) => `<div class="review-gate"><strong>${escapeHtml(key.replace(/[A-Z]/g,' $&'))}</strong><span class="gate-${escapeHtml(gate.status)}">${escapeHtml(gate.status)}</span><p>${escapeHtml(gate.reason)}</p><small>${escapeHtml(gate.evidence)}</small></div>`).join('');
  document.getElementById('review-content').innerHTML = `<div class="review-job-summary"><strong>${escapeHtml(j.location)}</strong><span>${escapeHtml(j.compensation || 'Compensation not provided')}</span><p>${escapeHtml(j.description || 'No job description saved yet.')}</p></div>${gateHtml ? `<h3>Eligibility checks · ${escapeHtml(j.eligibilityReview.decision)}</h3><div class="review-gates">${gateHtml}</div>` : ''}<h3>Profile facts available for this application</h3><div class="review-facts">${data.map(([k,v])=>`<div><span>${escapeHtml(k)}</span><strong>${escapeHtml(v || 'Not provided')}</strong></div>`).join('')}</div><div class="inline-note warning-note"><span>!</span><p>Northstar will open the supported employer form in your browser and fill only recognized profile fields. Review and edit answers there; nothing is submitted. Required unknown questions remain for you to answer.</p></div>`;
  const application = (state.applications || []).find(item => item.id === j.applicationId);
  const terminalApplication = application && ['submitted','tracking','interview','rejected_by_employer','closed'].includes(application.state);
  document.getElementById('prepare-application').disabled = !supportedApplyUrl(j.url) || j.demo || j.eligibilityReview?.decision === 'fail' || !!terminalApplication;
  document.getElementById('prepare-application').textContent = terminalApplication ? 'Application already submitted' : application ? 'Prepare again in browser' : 'Prepare form in browser';
  renderApplicationPreparation(application);
  const dlg = document.getElementById('review-dialog'); if (!dlg.open) dlg.showModal();
}
function renderApplicationPreparation(application, message = '') {
  const box = document.getElementById('application-preparation-status');
  if (!box) return;
  if (!application) { box.innerHTML = message ? `<div class="inline-note warning-note"><span>!</span><p>${escapeHtml(message)}</p></div>` : ''; return; }
  const barriers = application.humanBarriers || [];
  const unresolved = application.unresolvedRequired || [];
  const fieldCards = (application.fields || []).map((field,index) => {
    const key = `${field.frameIndex}:${field.index}`;
    const common = `data-answer-frame="${field.frameIndex}" data-answer-index="${field.index}"`;
    let editor;
    if (field.sensitive) editor = `<span class="prepared-option">${field.value?'Value entered in browser; the value is hidden from Northstar. Verify it directly in the employer browser.':'Enter this value directly in the employer browser; Northstar will not read or store it.'}</span>`;
    else if (field.tag === 'select') editor = `<select ${common} data-answer="select"><option value="">Choose an option</option>${(field.options||[]).map(option=>`<option value="${escapeHtml(option.value)}" ${field.value===option.value?'selected':''}>${escapeHtml(option.label)}</option>`).join('')}</select>`;
    else if (field.type === 'checkbox') editor = `<label class="checkbox-field answer-checkbox"><input type="checkbox" ${common} data-answer="checkbox" ${field.value==='checked'?'checked':''}><span>${field.value==='checked'?'Selected':'Not selected'}</span></label>`;
    else if (field.type === 'radio') editor = `<span class="prepared-option">${escapeHtml(field.optionValue || field.value || 'Option')}${field.value==='checked'?' · selected':''} — choose this in the employer browser, then refresh</span>`;
    else if (field.type === 'file') editor = `<span class="prepared-option">${escapeHtml(field.value || 'No file attached; choose a resume in your profile and prepare again.')}</span>`;
    else if (field.tag === 'textarea') editor = `<textarea ${common} data-answer="text">${escapeHtml(field.value || '')}</textarea>`;
    else editor = `<input ${common} data-answer="text" type="${['email','tel','url','number','date','text'].includes(field.type)?field.type:'text'}" value="${escapeHtml(field.value || '')}">`;
    return `<div class="prepared-field" data-answer-key="${escapeHtml(key)}"><strong>${escapeHtml(field.group ? `${field.group} · ${field.label}` : field.label || `Field ${index+1}`)}</strong>${editor}<small>${escapeHtml(field.status)}${field.source ? ` · ${escapeHtml(field.source)}` : ''}${field.required ? ' · required' : ''}</small></div>`;
  }).join('');
  const ready = application.state === 'awaiting_user_review' && !unresolved.length && !barriers.length;
  const submitted = application.state === 'submitted';
  box.innerHTML = `<section class="prepared-summary"><strong>${escapeHtml(application.ats || 'ATS')} form · ${escapeHtml(application.state || 'prepared')} · revision ${application.revision}</strong><p>${escapeHtml(message || (submitted?'A submission confirmation was recorded.':'Review and edit the answers below. Approval applies only to this exact revision.'))}</p>${barriers.map(item=>`<p class="gate-fail">Paused: ${escapeHtml(item.label || item.type)}</p>`).join('')}${unresolved.length ? `<p class="gate-review">Required answers still need your input: ${unresolved.map(escapeHtml).join(', ')}</p>` : ''}${submitted?'':`<button type="button" class="button button-outline" id="refresh-application-form">Refresh from employer browser</button><button type="button" class="button button-outline" id="save-application-answers">Save edited answers</button>`}</section><div class="prepared-fields">${fieldCards}</div>${ready?`<section class="prepared-approval"><label class="checkbox-field"><input type="checkbox" id="application-approve-check"><span>I reviewed this application’s current answers and want Northstar to submit this application now.</span></label><button type="button" class="button button-primary" id="approve-submit-application" disabled>Approve and submit this application</button></section>`:''}`;
  document.getElementById('refresh-application-form')?.addEventListener('click',()=>refreshPreparedApplication(application.id));
  document.getElementById('save-application-answers')?.addEventListener('click',()=>savePreparedAnswers(application));
  document.getElementById('application-approve-check')?.addEventListener('change',event=>{document.getElementById('approve-submit-application').disabled=!event.currentTarget.checked;});
  document.getElementById('approve-submit-application')?.addEventListener('click',()=>approveAndSubmit(application));
}
async function savePreparedAnswers(application) {
  try {
    const fields = (application.fields||[]).map(field=>{
      const selector=`[data-answer-frame="${field.frameIndex}"][data-answer-index="${field.index}"]`;
      const editor=document.querySelector(selector);
      const value=editor?.dataset.answer==='checkbox'?(editor.checked?'checked':''):editor?.value;
      return {...field,value:value ?? field.value ?? ''};
    });
    const response=await fetch(`/api/applications/${encodeURIComponent(application.id)}/answers`,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({fields})});
    const result=await response.json(); if(!response.ok) throw new Error(result.error||'Could not save edited answers');
    state.applications=(state.applications||[]).map(item=>item.id===application.id?result.application:item); persist();
    renderApplicationPreparation(result.application,result.message); showToast('Answers saved as a new review revision');
  } catch(error) { showToast(error.message); }
}
async function approveAndSubmit(application) {
  const button=document.getElementById('approve-submit-application'); if(!button) return;
  button.disabled=true; button.textContent='Checking reviewed form…';
  try {
    const response=await fetch(`/api/applications/${encodeURIComponent(application.id)}/approve-submit`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({confirmedByUser:document.getElementById('application-approve-check')?.checked===true,revision:application.revision})});
    const result=await response.json();
    if(result.application) state.applications=(state.applications||[]).map(item=>item.id===application.id?result.application:item);
    if(!response.ok) { if(result.application) renderApplicationPreparation(result.application,result.error); throw new Error(result.error||'Could not submit this application'); }
    const job=state.jobs.find(item=>item.id===application.jobId);
    if(job&&result.application.state==='submitted'){job.appliedAt=result.application.submittedAt;setJobStatus(job.id,'applied','verified employer success signal');}
    addActivity(result.application.state==='submitted'?`Submitted application to ${job?.company||application.ats}`:'Submission outcome needs a manual check');
    persist(); renderApplicationPreparation(result.application,result.message); showToast(result.message);
  } catch(error) { showToast(error.message); if(document.getElementById('approve-submit-application')) document.getElementById('approve-submit-application').disabled=false; }
}
async function prepareSelectedApplication() {
  const job = state.jobs.find(item => item.id === reviewJobId);
  if (!job || !localServiceAvailable) return showToast('Start the local server before preparing a form');
  const button = document.getElementById('prepare-application'); button.disabled = true; button.textContent = 'Opening form…';
  try {
    await localSaveQueue;
    const response = await fetch('/api/applications/prepare',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({jobId:job.id})});
    const result = await response.json(); if (!response.ok) throw new Error(result.error || 'Could not prepare this form');
    state.applications = [...(state.applications||[]),result.application]; job.applicationId=result.application.id; job.status='review';
    addActivity(`Prepared ${job.title} at ${job.company} in ${result.application.ats}`); persist();
    renderApplicationPreparation(result.application,result.message); showToast('Form opened in your browser for review');
  } catch(error) { renderApplicationPreparation(null,error.message); showToast(error.message); }
  finally { button.disabled = !supportedApplyUrl(job.url) || job.eligibilityReview?.decision === 'fail'; button.textContent = 'Prepare form in browser'; }
}
async function refreshPreparedApplication(id) {
  try {
    const response = await fetch(`/api/applications/${encodeURIComponent(id)}/refresh`,{method:'POST'}); const result=await response.json();
    if (!response.ok) throw new Error(result.error || 'Could not refresh the form review');
    state.applications=(state.applications||[]).map(item=>item.id===id?result.application:item);
    renderApplicationPreparation(result.application,result.message); persist();
  } catch(error) { showToast(error.message); }
}
function saveJobFromForm(form) {
  const fd = new FormData(form), job = Object.fromEntries(fd.entries());
  job.id = crypto.randomUUID(); job.status = 'new'; job.updatedAt = new Date().toISOString(); job.demo = false;
  job.description = job.description || ''; job.skills = ''; job.score = 0;
  state.jobs.unshift(job); addActivity(`Added ${job.title} at ${job.company}`); persist();
  document.getElementById('job-dialog').close(); form.reset(); showToast('Job added to your workspace');
}
function parseCSV(text) {
  const rows = []; let row = [], field = '', quoted = false;
  for (let i=0; i<text.length; i++) { const c=text[i], n=text[i+1]; if (quoted && c==='"' && n==='"') { field+='"'; i++; } else if (c==='"') quoted=!quoted; else if (c===',' && !quoted) { row.push(field); field=''; } else if ((c==='\n'||c==='\r')&&!quoted) { if (c==='\r'&&n==='\n') i++; row.push(field); if (row.some(x=>x.trim())) rows.push(row); row=[]; field=''; } else field+=c; }
  if (field || row.length) { row.push(field); rows.push(row); }
  if (!rows.length) return [];
  const headers = rows.shift().map(h=>h.trim().toLowerCase().replace(/[ _-]+/g,''));
  const aliases = { title:['title','jobtitle','role'], company:['company','employer'], role:['rolefamily','category','role'], location:['location','city','arrangement'], compensation:['compensation','salary','pay'], eligibility:['eligibility','workauthorization'], source:['source','jobsource'], url:['url','joburl','link'], description:['description','jobdescription','notes'], skills:['skills','keywords'] };
  return rows.map(values => { const o={}; Object.entries(aliases).forEach(([key,names])=>{ const ix=headers.findIndex(h=>names.includes(h)); if(ix>=0) o[key]=values[ix]||''; }); if(!o.title||!o.company) return null; const elig=(o.eligibility||'').toLowerCase(); o.eligibility=/sponsor|visa/.test(elig)?'sponsor':/remote.*india|india.*remote/.test(elig)?'remote':/india eligible|india/.test(elig)?'india':/local.*only|not eligible/.test(elig)?'blocked':'unknown'; o.role=o.role||'Software Engineering'; o.id=crypto.randomUUID(); o.status='new'; o.updatedAt=new Date().toISOString(); o.demo=false; return o; }).filter(Boolean);
}
function csvCell(value) { const s=String(value ?? ''); return /[",\r\n]/.test(s) ? `"${s.replace(/"/g,'""')}"` : s; }
function downloadFile(filename, content, type='text/plain') { const a=document.createElement('a'); a.href=URL.createObjectURL(new Blob([content],{type})); a.download=filename; a.click(); setTimeout(()=>URL.revokeObjectURL(a.href),500); }
function exportJobs(list) { const keys=['title','company','role','location','compensation','eligibility','source','url','description','status','score']; const lines=[keys.join(','),...list.map(j=>keys.map(k=>csvCell(j[k])).join(','))]; downloadFile('northstar-jobs.csv',lines.join('\r\n'),'text/csv'); }
function handlePhoto(file) {
  if (!file) return; if (!['image/png','image/jpeg','image/webp'].includes(file.type)) return showToast('Choose a PNG, JPEG, or WebP image');
  if (file.size > 600000) return showToast('Choose an image under 600 KB for this browser preview');
  const reader=new FileReader(); reader.onload=()=>{ state.profile.photo=reader.result; persist(); showToast('Workspace picture updated'); }; reader.readAsDataURL(file);
}
async function connectLocalService() {
  try {
    const health = await fetch('/api/health'); if (!health.ok) return;
    localServiceAvailable = true;
    const response = await fetch('/api/data'); const payload = await response.json();
    if (payload.data?.profile && Array.isArray(payload.data.jobs) && payload.data.settings) state = { ...payload.data, profile:{...defaultProfile,...payload.data.profile}, settings:{...defaultSettings,...payload.data.settings}, resumes:Array.isArray(payload.data.resumes)?payload.data.resumes:[], applications:Array.isArray(payload.data.applications)?payload.data.applications:[] };
    else {
      const saved = await fetch('/api/data', { method:'PUT', headers:{ 'Content-Type':'application/json' }, body:JSON.stringify(state) }).then(r=>r.json());
      if (saved.structuredProfile) state.structuredProfile = saved.structuredProfile;
    }
    const resumeResponse=await fetch('/api/resumes').then(r=>r.json()); if(Array.isArray(resumeResponse.resumes)) state.resumes=resumeResponse.resumes.map(r=>({...r,name:r.name||r.originalName,uploadedAt:r.uploadedAt||r.addedAt}));
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); populateProfile(); populateSettings(); renderAll(); renderStructuredProfileEditor();
  } catch { localServiceAvailable = false; }
}
async function syncPublicBoards() {
  const button = document.getElementById('sync-jobs-btn');
  if (!localServiceAvailable) return showToast('Start the Windows local server to sync public job boards');
  const sources = state.settings.sources || [];
  if (!sources.length) { showToast('Add Greenhouse or Lever board IDs in Settings first'); return go('settings'); }
  button.disabled = true; button.textContent = '⟳ Syncing…';
  const status = document.getElementById('sync-status'); if(status) status.textContent = 'Fetching public job listings…';
  try {
    await localSaveQueue;
    const response = await fetch('/api/discover', { method:'POST', headers:{ 'Content-Type':'application/json' }, body:JSON.stringify({ sources }) });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Source sync failed');
    state.jobs = state.jobs.filter(j => !j.demo);
    state.jobs = mergeClientJobs(state.jobs, result.jobs || []);
    state.lastSync = result.syncedAt; state.lastSyncErrors = result.errors || [];
    if (localServiceAvailable) {
      const stored = await fetch('/api/data').then(r=>r.json()); if (stored.data) state = { ...stored.data, profile:{...defaultProfile,...stored.data.profile}, settings:{...defaultSettings,...stored.data.settings} };
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); renderAll(); populateSettings();
    const problemText = (result.errors || []).length ? ` · ${result.errors.length} board(s) failed; see Settings.` : '';
    if(status) status.textContent = `Last sync: ${new Date(result.syncedAt).toLocaleString()} · ${result.jobs.length} postings fetched${problemText}`;
    showToast(`${result.jobs.length} postings fetched${problemText}`);
  } catch (error) { if(status) status.textContent = error.message; showToast(error.message); }
  finally { button.disabled = false; button.textContent = '⟳ Sync sources'; }
}
async function searchJobsByPrompt(event) {
  event.preventDefault();
  const prompt=document.getElementById('agent-search-prompt').value.trim(), button=document.getElementById('agent-search-submit'), status=document.getElementById('agent-search-status');
  if(!localServiceAvailable)return showToast('Start Northstar with open-northstar.cmd before searching');
  if(!prompt)return;
  readSettingsForm();persist();
  const providers=state.settings.freeJobSources||[];
  if(!providers.length&&!(state.settings.sources||[]).length){status.textContent='Enable Remotive or Arbeitnow in Settings, or configure company boards.';return;}
  button.disabled=true;button.textContent='Searching…';status.textContent='Searching enabled public feeds and configured company boards…';
  try {
    await localSaveQueue;
    const response=await fetch('/api/jobs/search',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({prompt,providers})});
    const result=await response.json();if(!response.ok)throw new Error(result.error||'Search failed');
    const stored=await fetch('/api/data').then(r=>r.json());
    if(stored.data)state={...stored.data,profile:{...defaultProfile,...stored.data.profile},settings:{...defaultSettings,...stored.data.settings},resumes:Array.isArray(stored.data.resumes)?stored.data.resumes:[],applications:Array.isArray(stored.data.applications)?stored.data.applications:[]};
    localStorage.setItem(STORAGE_KEY,JSON.stringify(state));renderAll();populateSettings();
    const details=(result.sources||[]).map(x=>`${x.source}: ${x.error?'unavailable':`${x.count} found`}`).join(' · ');
    status.textContent=`Added ${result.matches} matching posting(s). ${details}`;showToast(`${result.matches} matching jobs added`);
  } catch(error){status.textContent=error.message;showToast(error.message);}
  finally{button.disabled=false;button.textContent='Search and add';}
}
function openExternalJobSearch(provider){
  const prompt=document.getElementById('agent-search-prompt').value.trim()||'entry level software engineer DevOps AI ML';
  const url=provider==='linkedin'?`https://www.linkedin.com/jobs/search/?keywords=${encodeURIComponent(prompt)}`:`https://www.google.com/search?ibp=htl;jobs&q=${encodeURIComponent(prompt)}`;
  window.open(url,'_blank','noopener,noreferrer');
}
function mergeClientJobs(existing, incoming) {
  const byUrl = new Map(existing.filter(j=>j.url).map(j=>[j.url,j])); const additions=[];
  for (const item of incoming) {
    const job={...item, eligibility:item.eligibility || 'unknown', compensation:item.compensation || '', status:'new', updatedAt:new Date().toISOString(), demo:false};
    const old=job.url && byUrl.get(job.url);
    if(old) Object.assign(old,{description:job.description || old.description,location:job.location || old.location,source:job.source,sourceName:job.sourceName||old.sourceName,sourceUrl:job.sourceUrl||old.sourceUrl,postedAt:job.postedAt,eligibility:job.eligibility});
    else {additions.push(job); if(job.url)byUrl.set(job.url,job);}
  }
  return [...additions,...existing];
}
function setGmailStatus(message) { const el=document.getElementById('gmail-sync-status'); if(el)el.textContent=message; document.getElementById('gmail-sync').disabled=!gmailAccessToken; document.getElementById('gmail-disconnect').disabled=!gmailAccessToken; }
function stopGmailAutoSync() { if(gmailSyncTimer)clearInterval(gmailSyncTimer);gmailSyncTimer=null; }
function configureGmailAutoSync() {
  stopGmailAutoSync();
  if(!state.settings.gmailAutoSync||!gmailAccessToken)return;
  if(Date.now()>gmailAccessExpiresAt-30000){gmailAccessToken=null;setGmailStatus('Gmail access expired. Connect again to resume automatic sync.');return;}
  gmailSyncTimer=setInterval(()=>{if(!gmailAccessToken){stopGmailAutoSync();return;}if(Date.now()>gmailAccessExpiresAt-30000){gmailAccessToken=null;stopGmailAutoSync();setGmailStatus('Automatic sync stopped because Gmail access expired. Select Connect Gmail to resume.');return;}syncGmailInbox(true);},15*60*1000);
  setGmailStatus('Automatic sync is on for this session. Inbox checks run every 15 minutes while authorization remains valid.');
}
function loadGoogleIdentity() {
  if (globalThis.google?.accounts?.oauth2) return Promise.resolve();
  if (googleIdentityLoading) return googleIdentityLoading;
  googleIdentityLoading = new Promise((resolve,reject)=>{ const script=document.createElement('script'); script.src='https://accounts.google.com/gsi/client'; script.async=true; script.onload=()=>globalThis.google?.accounts?.oauth2?resolve():reject(new Error('Google sign-in library did not load')); script.onerror=()=>reject(new Error('Could not load Google sign-in library')); document.head.appendChild(script); }).finally(()=>{googleIdentityLoading=null;});
  return googleIdentityLoading;
}
function requestGmailAccessToken(clientId) {
  return new Promise((resolve,reject)=>{
    const client=google.accounts.oauth2.initTokenClient({client_id:clientId,scope:'https://www.googleapis.com/auth/gmail.readonly',callback:response=>{if(response.error){reject(new Error(response.error_description||response.error));return;}gmailAccessToken=response.access_token;gmailAccessExpiresAt=Date.now()+Number(response.expires_in||3600)*1000;resolve();},error_callback:error=>reject(new Error(error.message||'Google authorization was closed.'))});
    client.requestAccessToken({prompt:''});
  });
}
async function gmailApi(path,params={}) {
  const query=new URLSearchParams(); for(const [key,value] of Object.entries(params)){for(const item of Array.isArray(value)?value:[value])query.append(key,String(item));} const response=await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/${path}${query.size?`?${query}`:''}`,{headers:{Authorization:`Bearer ${gmailAccessToken}`}});
  const body=await response.json().catch(()=>({})); if(response.status===401){gmailAccessToken=null;throw new Error('Google access expired. Select Connect Gmail to authorize another sync.');} if(!response.ok)throw new Error(body.error?.message||`Gmail request failed (${response.status})`); return body;
}
function classifyEmailUpdate(subject,snippet) {
  const text=`${subject} ${snippet}`.toLowerCase();
  if(/\b(offer letter|job offer|employment offer|pleased to offer|congratulations.{0,30}offer)\b/.test(text))return 'offer';
  if(/\b(interview|schedule.{0,20}(call|discussion|round)|availability.{0,25}(chat|call|interview)|technical round)\b/.test(text))return 'interview';
  if(/\b(not moving forward|regret to inform|unfortunately.{0,50}(not|unable)|not selected|will not be proceeding|application.{0,20}rejected)\b/.test(text))return 'rejected';
  if(/\b(application received|thanks for applying|thank you for applying|application submitted|received your application|application confirmation)\b/.test(text))return 'applied';
  return '';
}
function matchEmailToJob(subject,snippet,sender) {
  const normalized=`${subject} ${snippet} ${sender}`.toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
  const hay=` ${normalized} `;
  const candidates=state.jobs.filter(job=>{const company=String(job.company||'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();return job.status!=='new'&&!job.demo&&company&&hay.includes(` ${company} `);});
  if(candidates.length===1)return candidates[0];
  const roleMatches=candidates.filter(job=>job.title&&hay.includes(job.title.toLowerCase()));
  return roleMatches.length===1?roleMatches[0]:null;
}
async function syncGmailInbox(quiet=false) {
  if(gmailSyncRunning)return;
  if(!gmailAccessToken||Date.now()>gmailAccessExpiresAt-30000){gmailAccessToken=null;stopGmailAutoSync();setGmailStatus('Access expired. Select Connect Gmail to authorize another sync.');if(!quiet)showToast('Reconnect Gmail to sync');return;}
  gmailSyncRunning=true;const button=document.getElementById('gmail-sync');button.disabled=true;button.textContent='Syncing…';
  try {
    const profile=await gmailApi('profile');gmailAccountEmail=profile.emailAddress||'';
    const list=await gmailApi('messages',{q:'newer_than:30d {application interview recruiter "next steps" assessment offer}',maxResults:'30',labelIds:['INBOX']});
    const messages=await Promise.all((list.messages||[]).map(async item=>{try{return await gmailApi(`messages/${encodeURIComponent(item.id)}`,{format:'metadata',metadataHeaders:['Subject','From','Date']});}catch{return null;}}));
    if(quiet&&!document.getElementById('gmail-auto-sync').checked)return;
    const seen=new Set(state.gmailSeenMessageIds||[]);let created=0,checked=0;
    for(const message of messages.filter(Boolean)){
      if(!message.id||seen.has(message.id))continue;checked+=1;
      const headers=Object.fromEntries((message.payload?.headers||[]).map(h=>[h.name.toLowerCase(),h.value]));
      const subject=headers.subject||'(no subject)',snippet=String(message.snippet||'').slice(0,600),status=classifyEmailUpdate(subject,snippet);if(!status){seen.add(message.id);continue;}
      const job=matchEmailToJob(subject,snippet,headers.from||'');if(!job)continue;
      seen.add(message.id);
      (state.pendingEmailUpdates||=[]).push({id:`gmail-${message.id}`,sourceMessageId:message.id,sourceLink:message.threadId?`https://mail.google.com/mail/u/0/#all/${encodeURIComponent(message.threadId)}`:'',jobId:job.id,status,subject,excerpt:snippet,date:headers.date||'',createdAt:new Date().toISOString()});created+=1;
    }
    state.gmailSeenMessageIds=[...seen].slice(-500);persist();
    setGmailStatus(`Checked ${checked} recent message(s)${gmailAccountEmail?` in ${gmailAccountEmail}`:''}; ${created} new suggestion(s). Review them in Applications.${state.settings.gmailAutoSync?' Session auto-sync remains on.':''}`);
    if(!quiet)showToast(`${created} email suggestion${created===1?'':'s'} added`);
  } catch(error) { if(!gmailAccessToken)stopGmailAutoSync();setGmailStatus(`Sync paused: ${error.message}`);if(!quiet)showToast(error.message); }
  finally {gmailSyncRunning=false;button.disabled=!gmailAccessToken;button.textContent='Sync recent inbox';}
}
async function connectGmail() {
  let clientId='';
  try { const config=await fetch('/api/config',{cache:'no-store'}).then(r=>r.json()); if(!config.gmailConfigured) throw new Error('Gmail is not configured on the local server. Add GMAIL_CLIENT_ID to the private .env file beside server.mjs, then restart Northstar.'); clientId=String(config.gmailClientId||'').trim(); }
  catch { return showToast('Northstar local server is not responding. Start it with open-northstar.cmd.'); }
  if(!localServiceAvailable){showToast('Northstar local server is not responding. Start it with open-northstar.cmd.');return;}
  if(!/^[\w-]+\.apps\.googleusercontent\.com$/.test(clientId)){showToast('Set GMAIL_CLIENT_ID in the private .env file in the Northstar folder, then restart the server.');return;}
  const button=document.getElementById('gmail-connect');button.disabled=true;button.textContent='Connecting…';setGmailStatus('Loading Google authorization…');
  try {await loadGoogleIdentity();await requestGmailAccessToken(clientId);setGmailStatus('Gmail connected. Syncing recent inbox messages…');await syncGmailInbox();configureGmailAutoSync();}
  catch(error){setGmailStatus(`Not connected: ${error.message}`);showToast(error.message);}
  finally{button.disabled=false;button.textContent='Connect Gmail';}
}
function disconnectGmail() {
  if(gmailAccessToken&&globalThis.google?.accounts?.oauth2)google.accounts.oauth2.revoke(gmailAccessToken,()=>{});
  stopGmailAutoSync();gmailAccessToken=null;gmailAccessExpiresAt=0;gmailAccountEmail='';state.settings.gmailAutoSync=false;document.getElementById('gmail-auto-sync').checked=false;persist();setGmailStatus('Disconnected. The temporary access token was cleared; saved tracker suggestions remain.');
}
function wireEvents() {
  document.querySelectorAll('.nav-item').forEach(x=>x.addEventListener('click',()=>go(x.dataset.view)));
  document.querySelectorAll('[data-go]').forEach(x=>x.addEventListener('click',()=>go(x.dataset.go)));
  document.getElementById('today-label').textContent = new Intl.DateTimeFormat('en-IN',{day:'numeric',month:'short',year:'numeric',timeZone:'Asia/Kolkata'}).format(new Date());
  document.getElementById('find-jobs-btn').addEventListener('click',()=>go('jobs'));
  document.getElementById('sync-jobs-btn').addEventListener('click',syncPublicBoards);
  document.getElementById('agent-search-form').addEventListener('submit',searchJobsByPrompt);
  document.getElementById('google-jobs-search').addEventListener('click',()=>openExternalJobSearch('google'));
  document.getElementById('linkedin-jobs-search').addEventListener('click',()=>openExternalJobSearch('linkedin'));
  document.getElementById('add-job-btn').addEventListener('click',()=>document.getElementById('job-dialog').showModal());
  document.getElementById('empty-add-job').addEventListener('click',()=>document.getElementById('job-dialog').showModal());
  document.getElementById('job-form').addEventListener('submit',e=>{ e.preventDefault(); saveJobFromForm(e.currentTarget); });
  document.getElementById('prepare-application').addEventListener('click',prepareSelectedApplication);
  ['job-search','filter-role','filter-location','filter-state'].forEach(id=>document.getElementById(id).addEventListener('input',renderJobs));
  document.getElementById('import-csv-btn').addEventListener('click',()=>document.getElementById('csv-file').click());
  document.getElementById('csv-file').addEventListener('change',async e=>{ const file=e.target.files[0]; if(!file)return; try { const parsed=parseCSV(await file.text()); state.jobs.unshift(...parsed); if(parsed.length) addActivity(`Imported ${parsed.length} roles from ${file.name}`); persist(); showToast(`${parsed.length} jobs imported`); } catch { showToast('Could not read that CSV file'); } e.target.value=''; });
  document.getElementById('export-csv-btn').addEventListener('click',()=>exportJobs(state.jobs)); document.getElementById('export-applications').addEventListener('click',()=>exportJobs(state.jobs.filter(j=>j.status!=='new')));
  document.getElementById('add-email-update').addEventListener('click',()=>{const eligible=state.jobs.filter(j=>j.status!=='new');const select=document.getElementById('email-update-job');select.innerHTML=eligible.map(j=>`<option value="${escapeHtml(j.id)}">${escapeHtml(j.company)} · ${escapeHtml(j.title)}</option>`).join('');if(eligible.length)document.getElementById('email-update-dialog').showModal();});
  document.querySelectorAll('[data-close-email-update]').forEach(x=>x.addEventListener('click',()=>document.getElementById('email-update-dialog').close()));
  document.getElementById('email-update-form').addEventListener('submit',e=>{e.preventDefault();const data=new FormData(e.currentTarget);state.pendingEmailUpdates.push({id:globalThis.crypto?.randomUUID?.()||`mail-${Date.now()}-${Math.random().toString(36).slice(2)}`,jobId:data.get('jobId'),status:data.get('status'),subject:String(data.get('subject')).trim(),excerpt:String(data.get('excerpt')).trim(),date:String(data.get('date')||''),createdAt:new Date().toISOString()});e.currentTarget.reset();document.getElementById('email-update-dialog').close();persist();showToast('Email update saved for your review');});
  document.getElementById('select-all').addEventListener('change',e=>{document.querySelectorAll('.job-select').forEach(x=>x.checked=e.target.checked);updateBulkBar();});
  document.getElementById('bulk-save').addEventListener('click',()=>bulkSet('saved'));
  document.getElementById('bulk-prepare').addEventListener('click',()=>bulkSet('review'));
  document.getElementById('bulk-clear').addEventListener('click',()=>{document.querySelectorAll('.job-select').forEach(x=>x.checked=false);updateBulkBar();});
  function bulkSet(status) { const ids=[...document.querySelectorAll('.job-select:checked')].map(x=>x.value); ids.forEach(id=>setJobStatus(id,status,'Bulk update')); addActivity(`${ids.length} roles moved to ${statusLabel(status)}`); persist(); showToast(`${ids.length} roles updated`); }
  document.getElementById('save-profile').addEventListener('click',()=>{readProfileForm();addActivity('Updated profile details');persist();saveStructuredProfile();showToast('Profile saved on this device');});
  document.getElementById('profile-photo').addEventListener('change',e=>handlePhoto(e.target.files[0]));
  document.getElementById('resume-upload').addEventListener('change',e=>{uploadResume(e.target.files[0]);e.target.value='';});
  document.getElementById('resume-select').addEventListener('change',e=>{const r=(state.resumes||[]).find(x=>x.id===e.target.value);state.profile.activeResumeId=r?.id||'';state.profile.resume=r?.name||'';const field=document.getElementById('profile-resume');if(field)field.value=state.profile.resume;persist();showToast(r?`Selected ${r.name}`:'No resume selected');});
  document.getElementById('remove-photo').addEventListener('click',()=>{state.profile.photo='';persist();showToast('Profile picture removed');});
  document.getElementById('save-settings').addEventListener('click',()=>{readSettingsForm();persist();configureGmailAutoSync();showToast('Settings saved on this device');});
  document.getElementById('gmail-auto-sync').addEventListener('change',e=>{state.settings.gmailAutoSync=e.currentTarget.checked;persist();if(e.currentTarget.checked){if(gmailAccessToken)configureGmailAutoSync();else setGmailStatus('Auto-sync is enabled for the next session. Connect Gmail to start it.');}else{stopGmailAutoSync();setGmailStatus(gmailAccessToken?'Automatic sync stopped. You can still sync manually.':'Automatic sync is off.');}});
  document.getElementById('gmail-connect').addEventListener('click',connectGmail);
  document.getElementById('gmail-sync').addEventListener('click',syncGmailInbox);
  document.getElementById('gmail-disconnect').addEventListener('click',disconnectGmail);
  document.getElementById('model-provider').addEventListener('change',updateProviderInfo);
  document.querySelectorAll('[data-app-filter]').forEach(x=>x.addEventListener('click',()=>{appFilter=x.dataset.appFilter;document.querySelectorAll('[data-app-filter]').forEach(b=>b.classList.toggle('active',b===x));renderApplications();}));
  document.getElementById('close-review').addEventListener('click',()=>document.getElementById('review-dialog').close());
  document.getElementById('close-resume-review').addEventListener('click',()=>document.getElementById('resume-review-dialog').close());
  document.getElementById('cancel-resume-review').addEventListener('click',()=>document.getElementById('resume-review-dialog').close());
  document.getElementById('confirm-resume-facts').addEventListener('click',confirmResumeFacts);
  document.getElementById('cancel-review').addEventListener('click',()=>document.getElementById('review-dialog').close());
  document.getElementById('mark-review').addEventListener('click',()=>{const j=state.jobs.find(x=>x.id===reviewJobId); if(j){j.status='review';j.updatedAt=new Date().toISOString();addActivity(`Reviewed application checklist for ${j.title}`);persist();showToast('Checklist marked for your review');}document.getElementById('review-dialog').close();});
  document.getElementById('download-backup').addEventListener('click',()=>downloadFile('northstar-backup.json',JSON.stringify(state,null,2),'application/json'));
  document.getElementById('clear-data').addEventListener('click',()=>{if(confirm('Clear all jobs, profile edits, and settings stored by this preview on this browser?')){localStorage.removeItem(STORAGE_KEY);state=loadState();populateProfile();populateSettings();persist();showToast('Workspace data cleared');}});
}
wireEvents(); ensureStructuredProfilePanel(); populateProfile(); populateSettings(); renderAll(); connectLocalService();
