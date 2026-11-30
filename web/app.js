import { initializeAuth, authenticatedFetch, isLocalMode, getLocalUser, setLocalUser } from './auth.js';

const $ = (id) => document.getElementById(id);
const views = {
  overview: 'نظرة عامة', tasks: 'المهام', daily: 'التحديثات اليومية',
  team: 'الفريق', weekly: 'الملخص الأسبوعي', github: 'GitHub', inbox: 'الرسائل والتنبيهات',
};
const statuses = {
  todo: ['لم تبدأ', 'todo'], doing: ['قيد التنفيذ', 'progress'],
  review: ['للمراجعة', 'review'], done: ['مكتملة', 'completed'],
};
const stages = {
  stage1: ['المرحلة 1: التخطيط والتجهيز', 25],
  stage2: ['المرحلة 2: التنفيذ والتطوير', 50],
  stage3: ['المرحلة 3: المراجعة والاختبار', 75],
  stage4: ['المرحلة 4: الحسم والاعتماد النهائي', 100],
};
const alertLevels = {
  normal: ['بدون تنبيه تحذيري', ''],
  stage: ['📌 إشعار مرحلة', 'alert-stage'],
  warning: ['⚠️ تنبيه تحذيري', 'alert-warning'],
  urgent: ['🚨 إنذار حسم عاجل', 'alert-urgent'],
  rework: ['🔄 مطلوبة إعادة عمل', 'alert-rework'],
  resolved: ['✅ تم الحسم والاعتماد', 'alert-resolved'],
};
const priorities = { high: 'عالية', medium: 'متوسطة', low: 'منخفضة' };
const priorityOrder = { high: 0, medium: 1, low: 2 };
const githubStatuses = { open: 'مفتوح', closed: 'مغلق', merged: 'مدمج' };
const zone = 'Asia/Aden';
const dayFormat = new Intl.DateTimeFormat('ar-YE', { dateStyle: 'medium', timeZone: zone });
const longDayFormat = new Intl.DateTimeFormat('ar-YE', { dateStyle: 'full', timeZone: zone });
const dateTimeFormat = new Intl.DateTimeFormat('ar-YE', { dateStyle: 'medium', timeStyle: 'short', timeZone: zone });
const isoFormat = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: zone });
let state;
let activeView = 'overview';
let taskFilter = { search: '', status: '', member: '' };
let dailyDate = '';
let weekOffset = 0;
let toastTimer;
let busy = false;

function escapeText(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]);
}

function icon(name) {
  return `<svg class="icon" aria-hidden="true"><use href="#i-${name}"></use></svg>`;
}

function localDay(date = new Date()) {
  const parts = Object.fromEntries(isoFormat.formatToParts(date).map(({ type, value }) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function dateObject(day) {
  return new Date(`${day}T12:00:00Z`);
}

function shiftDay(day, days) {
  const result = dateObject(day);
  result.setUTCDate(result.getUTCDate() + days);
  return result.toISOString().slice(0, 10);
}

function weekRange(offset = 0) {
  const today = localDay();
  const start = shiftDay(today, offset * 7 - dateObject(today).getUTCDay());
  return [start, shiftDay(start, 6)];
}

function printDay(day) {
  return day ? dayFormat.format(dateObject(day)) : '—';
}

function notify(message) {
  const toast = $('toast');
  window.clearTimeout(toastTimer);
  toast.textContent = message;
  toast.hidden = false;
  toastTimer = window.setTimeout(() => { toast.hidden = true; }, 5500);
}

async function request(path, payload) {
  const options = payload ? {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
  } : { cache: 'no-store' };
  const response = await authenticatedFetch(path, options);
  if (response.status === 401) throw new Error('سجّل دخولك إلى بُنيان بحساب العضو المصرّح له ثم أعد المحاولة.');
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw new Error(data?.error || 'تعذّر الاتصال باللوحة. حاول مرة أخرى.');
  return data;
}

function btn(label, action, { id = '', style = 'outline', glyph = '' } = {}) {
  return `<button type="button" class="btn btn-${style}" data-action="${action}"${id ? ` data-id="${escapeText(id)}"` : ''}>${glyph ? icon(glyph) : ''}${label}</button>`;
}

function empty(title, details = '', action = '') {
  return `<div class="empty-state">${icon('inbox')}<strong>${title}</strong>${details ? `<p>${details}</p>` : ''}${action}</div>`;
}

function memberName(id) {
  return state.members.find((member) => member.id === id)?.name || 'غير معيّن';
}

function avatar(name) {
  const initials = name.trim().split(/\s+/).slice(0, 2).map((part) => Array.from(part)[0]).join('');
  return `<span class="avatar" aria-hidden="true">${escapeText(initials || '؟')}</span>`;
}

function isOverdue(task, today = localDay()) {
  return task.status !== 'done' && Boolean(task.dueDate) && task.dueDate < today;
}

function isBlocked(task) {
  return task.status !== 'done' && Boolean(task.blocker);
}

function completedBetween(task, start, end) {
  return task.status === 'done' && task.completedAt && task.completedAt >= start && task.completedAt <= end;
}

function compareTasks(first, second) {
  return priorityOrder[first.priority] - priorityOrder[second.priority]
    || (first.dueDate || '9999').localeCompare(second.dueDate || '9999')
    || first.title.localeCompare(second.title, 'ar');
}

function sortedUpdates(updates) {
  return [...updates].sort((first, second) => second.date.localeCompare(first.date)
    || memberName(first.memberId).localeCompare(memberName(second.memberId), 'ar'));
}

function stageLabel(stageKey) {
  return stages[stageKey]?.[0] || stages.stage1[0];
}

function alertBadge(level) {
  if (!level || level === 'normal' || !alertLevels[level]) return '';
  const [label, cls] = alertLevels[level];
  return `<span class="alert-badge ${cls}">${escapeText(label)}</span>`;
}

function taskProgressBar(task) {
  const pct = Number.isFinite(Number(task.progress)) ? Math.max(0, Math.min(100, Math.round(Number(task.progress)))) : 25;
  const fillClass = task.status === 'done' || task.alertLevel === 'resolved' ? ' is-done'
    : task.alertLevel === 'urgent' ? ' is-urgent'
    : task.alertLevel === 'warning' || task.alertLevel === 'rework' ? ' is-warning' : '';
  return `<div class="progress-wrap">
    <div class="progress-head"><span>${escapeText(stageLabel(task.stage))}</span><span>${pct}%</span></div>
    <div class="progress-track" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><div class="progress-fill${fillClass}" style="width:${pct}%"></div></div>
  </div>`;
}

function taskTable(tasks, emptyMarkup) {
  if (!tasks.length) return emptyMarkup;
  return `<div class="table-scroll"><table class="data-table">
    <thead><tr><th scope="col">المهمة</th><th scope="col">المسؤول</th><th scope="col">المرحلة والإنجاز</th><th scope="col">الموعد</th><th scope="col">الأولوية</th><th scope="col">الحالة والتنبيه</th><th scope="col">التحكم والحسم</th></tr></thead>
    <tbody>${tasks.map((task) => {
      const member = state.members.find((candidate) => candidate.id === task.assigneeId);
      const [status, statusClass] = statuses[task.status];
      const canMemberUpdate = !state.viewer.admin && task.assigneeId === state.viewer.memberId;
      return `<tr>
        <td><button type="button" class="task-title task-open" data-action="open-task" data-id="${escapeText(task.id)}">${escapeText(task.title)}</button>
        ${task.nextStep ? `<small class="task-subtitle task-next">${escapeText(task.nextStep)}</small>` : ''}
        ${task.adminDecision ? `<small class="task-subtitle" style="color:#8c3a14;font-weight:600">قرار الإدارة: ${escapeText(task.adminDecision)}</small>` : ''}</td>
        <td>${member ? `<span class="member-label cluster">${avatar(member.name)} ${escapeText(member.name)}</span>` : '<span class="muted">غير معيّن</span>'}</td>
        <td>${taskProgressBar(task)}</td>
        <td>${task.dueDate ? `<time datetime="${escapeText(task.dueDate)}">${printDay(task.dueDate)}</time>` : '—'}</td>
        <td><span class="priority priority-${task.priority}">${priorities[task.priority]}</span></td>
        <td><span class="task-row-badges cluster"><span class="badge badge-${statusClass}">${status}</span>${alertBadge(task.alertLevel)}${isOverdue(task) ? '<span class="badge badge-overdue">متأخرة</span>' : ''}${isBlocked(task) ? '<span class="badge badge-blocked">متعثرة</span>' : ''}</span></td>
        <td><div class="cluster">${state.viewer.admin ? `${btn('حسم / تنبيه', 'adjudicate-task', { id: task.id, style: 'adjudicate', glyph: 'alert' })}${btn('إرسال', 'send-task', { id: task.id, style: 'outline', glyph: 'message' })}` : canMemberUpdate ? btn('تحديث مرحلتي', 'member-progress', { id: task.id, style: 'outline', glyph: 'edit' }) : btn('عرض', 'open-task', { id: task.id, style: 'ghost' })}</div></td>
        </tr>`;
    }).join('')}</tbody></table></div>`;
}

function updateCard(update, detailed) {
  const name = memberName(update.memberId);
  const canEdit = state.viewer.admin || state.viewer.memberId === update.memberId;
  return `<article class="list-item daily-item">${avatar(name)}<div class="list-copy">
    <div class="list-title">${escapeText(name)}</div>
    <time datetime="${escapeText(update.date)}" class="list-meta">${printDay(update.date)}</time>
    ${detailed ? `<dl class="update-details"><div><dt>ما أنجزه</dt><dd>${escapeText(update.done || '—')}</dd></div><div><dt>الخطوة التالية</dt><dd>${escapeText(update.next || '—')}</dd></div><div><dt>العائق</dt><dd>${escapeText(update.blocker || '—')}</dd></div></dl>` : `<p class="list-meta">${escapeText(update.done || update.next || update.blocker)}</p>`}
    </div>${detailed && canEdit ? btn('تعديل', 'edit-update', { id: update.id, style: 'ghost', glyph: 'edit' }) : ''}</article>`;
}

function renderMemberProgressPanel() {
  const slot = $('member-progress-panel');
  if (!slot) return;
  const members = activeMembers();
  if (!members.length) {
    slot.hidden = true;
    return;
  }
  slot.hidden = false;
  const cards = members.map((member) => {
    const memberTasks = state.tasks.filter((t) => t.assigneeId === member.id);
    const avgProgress = memberTasks.length
      ? Math.round(memberTasks.reduce((sum, t) => sum + (Number(t.progress) || 0), 0) / memberTasks.length)
      : 0;
    const resolvedCount = memberTasks.filter((t) => t.status === 'done' || t.alertLevel === 'resolved').length;
    const warningCount = memberTasks.filter((t) => ['warning', 'urgent', 'rework'].includes(t.alertLevel)).length;
    const fillClass = avgProgress === 100 ? ' is-done' : warningCount ? ' is-warning' : '';
    const taskRows = memberTasks.map((task) => {
      const canMemberUpdate = !state.viewer.admin && task.assigneeId === state.viewer.memberId;
      return `<div class="member-task-row">
        <div class="cluster">
          <button type="button" class="task-title task-open" data-action="open-task" data-id="${escapeText(task.id)}">${escapeText(task.title)}</button>
          <span class="badge">${escapeText(stageLabel(task.stage))} (${Number(task.progress) || 0}%)</span>
          ${alertBadge(task.alertLevel)}
        </div>
        <div class="cluster">
          ${state.viewer.admin ? btn('حسم / تنبيه', 'adjudicate-task', { id: task.id, style: 'adjudicate', glyph: 'alert' }) : canMemberUpdate ? btn('تحديث مرحلتي', 'member-progress', { id: task.id, style: 'outline', glyph: 'edit' }) : ''}
        </div>
      </div>`;
    }).join('');
    return `<article class="member-progress-card">
      <div class="member-progress-top">
        <div class="cluster">${avatar(member.name)}<div><strong class="list-title">${escapeText(member.name)}</strong>
          <div class="cluster" style="margin-top:3px"><span class="badge badge-completed">محسومة: ${resolvedCount}/${memberTasks.length}</span>${warningCount ? `<span class="alert-badge alert-warning">تنبيهات: ${warningCount}</span>` : ''}</div></div></div>
        ${btn('مهامه', 'member-tasks', { id: member.id, style: 'ghost' })}
      </div>
      <div class="progress-wrap">
        <div class="progress-head"><span>إجمالي نسبة الإنجاز</span><span>${avgProgress}%</span></div>
        <div class="progress-track"><div class="progress-fill${fillClass}" style="width:${avgProgress}%"></div></div>
      </div>
      ${taskRows ? `<div class="member-task-list">${taskRows}</div>` : '<p class="muted" style="font-size:.82rem">لا توجد مهام مسندة حاليًا.</p>'}
    </article>`;
  }).join('');

  slot.innerHTML = `<div class="card-header toolbar">
    <div class="panel-title"><span class="panel-icon panel-icon-amber" aria-hidden="true">${icon('team')}</span>
      <div><h2>متابعة مراحل إنجاز الأعضاء وحسم المهام</h2><p>تحكّم بنسبة الإنجاز والمرحلة الحالية لكل عضو وأرسل تنبيهات تحذيرية أو قرار الحسم</p></div>
    </div>
  </div>
  <div class="card-body"><div class="member-progress-grid">${cards}</div></div>`;
}

function renderWarningBanner() {
  const slot = $('alert-banner-slot');
  if (!slot || !state) return;
  const unreadAlerts = inboxItems().filter((item) => {
    const receipt = item.recipients.find((r) => r.memberId === state.viewer.memberId);
    return !receipt?.readAt;
  });
  const memberWarnTasks = !state.viewer.admin
    ? state.tasks.filter((t) => t.assigneeId === state.viewer.memberId && ['warning', 'urgent', 'rework', 'stage', 'resolved'].includes(t.alertLevel))
    : state.tasks.filter((t) => ['warning', 'urgent', 'rework'].includes(t.alertLevel));

  if (!unreadAlerts.length && !memberWarnTasks.length) {
    slot.innerHTML = '';
    return;
  }

  const hasUrgent = unreadAlerts.some((d) => d.alertLevel === 'urgent') || memberWarnTasks.some((t) => t.alertLevel === 'urgent');
  const rows = [
    ...unreadAlerts.map((d) => `<div class="warning-banner-item">
      <div>
        <div class="cluster"><strong>${escapeText(d.taskTitle)}</strong>${alertBadge(d.alertLevel || 'warning')}${d.stage ? `<span class="badge">${escapeText(stageLabel(d.stage))} (${Number(d.progress) || 0}%)</span>` : ''}</div>
        ${d.message ? `<p style="margin-top:4px;font-size:.88rem;color:#3d2414">${escapeText(d.message)}</p>` : ''}
      </div>
      <div class="cluster">${btn('تأكيد الاستلام وعرض التفاصيل', 'open-dispatch', { id: d.id, style: 'primary' })}</div>
    </div>`),
    ...memberWarnTasks.filter((t) => !unreadAlerts.some((d) => d.taskId === t.id)).map((t) => `<div class="warning-banner-item">
      <div>
        <div class="cluster"><strong>${escapeText(t.title)}</strong><span class="muted">(${escapeText(memberName(t.assigneeId))})</span>${alertBadge(t.alertLevel)}<span class="badge">${escapeText(stageLabel(t.stage))} (${Number(t.progress) || 0}%)</span></div>
        ${t.adminDecision ? `<p style="margin-top:4px;font-size:.88rem;color:#3d2414">${escapeText(t.adminDecision)}</p>` : ''}
      </div>
      <div class="cluster">${state.viewer.admin ? btn('تحديث الحسم / التنبيه', 'adjudicate-task', { id: t.id, style: 'adjudicate', glyph: 'alert' }) : btn('تحديث مرحلتي', 'member-progress', { id: t.id, style: 'outline', glyph: 'edit' })}</div>
    </div>`),
  ].join('');

  slot.innerHTML = `<section class="warning-banner${hasUrgent ? ' is-urgent' : ''}" role="region" aria-label="تنبيهات المراحل والحسم">
    <div class="warning-banner-head">
      <div class="warning-banner-title">${icon('alert')}<span>${state.viewer.admin ? 'مهام تحت التنبيه التحذيري ومتابعة الحسم' : 'تنبيهات تحذيرية وإشعارات المراحل الخاصة بمهامك'}</span></div>
      ${unreadAlerts.length ? `<span class="badge badge-overdue">${unreadAlerts.length} تنبيه غير مقروء</span>` : ''}
    </div>
    <div class="warning-banner-list">${rows}</div>
  </section>`;
}

function renderLocalSwitcher() {
  const box = $('local-switcher');
  if (!box) return;
  if (!isLocalMode() && !state?.settings?.localMode) {
    box.hidden = true;
    return;
  }
  box.hidden = false;
  const current = getLocalUser();
  const list = state?.settings?.localSwitchMembers || activeMembers().map((m) => ({ id: m.id, name: m.name }));
  const choices = [
    ['admin', 'المدير (تحكم كامل وحسم المهام)'],
    ...list.map((m) => [m.id, `معاينة عضو: ${m.name}`]),
  ];
  box.innerHTML = `<span class="local-pill" title="يعمل محليًا بدون الحاجة لاتصال الإنترنت">وضع محلي (بدون نت)</span>
    <select id="local-role-select" class="local-role-select" aria-label="تبديل حساب التحكم والمعاينة">${options(choices, current)}</select>`;
}

function renderOverview() {
  const today = localDay();
  const [start, end] = weekRange();
  const counts = [
    ['completed-week', 'completed', 'check', 'مكتملة ومحسومة', state.tasks.filter((task) => task.status === 'done' || completedBetween(task, start, end)).length],
    ['doing', 'progress', 'clock', 'قيد التنفيذ', state.tasks.filter((task) => task.status === 'doing').length],
    ['overdue', 'overdue', 'alert', 'تحت التنبيه أو متأخرة', state.tasks.filter((task) => isOverdue(task, today) || ['warning', 'urgent', 'rework'].includes(task.alertLevel)).length],
    ['blocked', 'blocked', 'review', 'متعثرة أو للمراجعة', state.tasks.filter((task) => isBlocked(task) || task.status === 'review').length],
  ];
  $('kpis').innerHTML = counts.map(([filter, color, glyph, label, count]) => `<button class="kpi-card" type="button" data-action="filter-tasks" data-id="${filter}">
    <span class="kpi-icon kpi-${color}">${icon(glyph)}</span><span class="kpi-value">${count}</span><span class="kpi-label">${label}</span></button>`).join('');
  renderMemberProgressPanel();
  const todaysTasks = state.tasks.filter((task) => task.status !== 'done'
    && (task.dueDate ? task.dueDate <= today : task.priority === 'high')).sort(compareTasks);
  $('priorities').innerHTML = taskTable(todaysTasks, empty('لا توجد أولويات مستحقة اليوم', 'تظهر هنا المهام المستحقة أو المتأخرة، والمهام عالية الأولوية التي لا موعد لها.', state.viewer.admin ? btn('إضافة مهمة', 'new-task', { style: 'ghost', glyph: 'plus' }) : ''));
  const recent = sortedUpdates(state.updates).slice(0, 3);
  $('recent-updates').innerHTML = recent.length ? recent.map((update) => updateCard(update, false)).join('')
    : empty('لا توجد تحديثات بعد', 'تظهر هنا أحدث مشاركات الفريق.');
}

function options(items, selected) {
  return items.map(([value, label]) => `<option value="${escapeText(value)}"${value === selected ? ' selected' : ''}>${escapeText(label)}</option>`).join('');
}

function memberOptions(selected, allLabel) {
  return options([['', allLabel], ...state.members.map(({ id, name }) => [id, name])], selected);
}

function renderTasks() {
  const filters = [
    ['', 'جميع الحالات'], ...Object.entries(statuses).map(([value, [label]]) => [value, label]),
    ['completed-week', 'مكتملة هذا الأسبوع'], ['overdue', 'متأخرة'], ['blocked', 'متعثرة'],
  ];
  $('tasks-content').innerHTML = `<div class="page-stack"><section class="card">
    <div class="card-header toolbar"><div><h2>مهام الفريق</h2><p class="muted">ابحث عن المهام حسب الحالة أو المسؤول.</p></div>
    ${state.viewer.admin ? `<div class="cluster">${repoUrl() ? btn('استيراد من GitHub', 'import-github', { style: 'outline', glyph: 'github' }) : ''}${btn('مهمة جديدة', 'new-task', { style: 'primary', glyph: 'plus' })}</div>` : ''}</div>
    <div class="card-body"><div class="filters">
    <label class="field"><span>البحث</span><input id="task-search" type="search" value="${escapeText(taskFilter.search)}" placeholder="ابحث بعنوان المهمة أو الخطوة التالية"></label>
    <label class="field"><span>الحالة</span><select id="task-status">${options(filters, taskFilter.status)}</select></label>
    <label class="field"><span>المسؤول</span><select id="task-assignee">${memberOptions(taskFilter.member, 'جميع الأعضاء')}</select></label>
    </div><div id="task-results"></div></div></section></div>`;
  renderTaskResults();
}

function renderTaskResults() {
  const filter = taskFilter;
  const today = localDay();
  const [start, end] = weekRange();
  const matchesStatus = {
    'completed-week': (task) => completedBetween(task, start, end),
    overdue: (task) => isOverdue(task, today), blocked: isBlocked,
  };
  const search = filter.search.trim().toLocaleLowerCase('ar');
  const tasks = state.tasks.filter((task) => (!filter.member || task.assigneeId === filter.member)
    && (!filter.status || (matchesStatus[filter.status]?.(task) ?? task.status === filter.status))
    && (!search || `${task.title} ${task.nextStep} ${memberName(task.assigneeId)}`.toLocaleLowerCase('ar').includes(search)))
    .sort(compareTasks);
  $('task-results').innerHTML = taskTable(tasks, empty(state.tasks.length ? 'لا توجد نتائج مطابقة' : 'لا توجد مهام بعد', state.tasks.length ? 'جرّب تعديل خيارات البحث والتصفية.' : 'أضف مهمة للبدء بمتابعة عمل الفريق.'));
}

function renderDaily() {
  const canAdd = state.viewer.admin ? activeMembers().length : state.viewer.memberId;
  $('daily-content').innerHTML = `<div class="page-stack"><section class="card"><div class="card-header toolbar">
    <div><h2>سجل الفريق اليومي</h2><p class="muted">الإنجاز والخطوة التالية وأي عائق يحتاج متابعة.</p></div>
    ${canAdd ? btn('إضافة تحديث', 'new-update', { style: 'primary', glyph: 'plus' }) : ''}</div>
    <div class="card-body"><div class="filters"><label class="field"><span>تصفية حسب اليوم</span><input id="daily-date" type="date" value="${escapeText(dailyDate)}"></label>${dailyDate ? btn('عرض كل الأيام', 'clear-daily', { style: 'ghost' }) : ''}</div>
    <div class="updates-list">${renderUpdates()}</div></div></section></div>`;
}

function renderUpdates() {
  const updates = sortedUpdates(state.updates.filter((update) => !dailyDate || update.date === dailyDate));
  if (updates.length) return updates.map((update) => updateCard(update, true)).join('');
  return empty('لا توجد تحديثات', state.viewer.admin && !activeMembers().length ? 'أضف عضوًا نشطًا من قسم الفريق لتسجيل تحديثه.' : 'أضف تحديثًا ليرى الفريق ما أنجزته وما ستعمل عليه.');
}

function renderTeam() {
  const rows = [...state.members].sort((first, second) => Number(first.archived) - Number(second.archived)
    || first.name.localeCompare(second.name, 'ar')).map((member) => {
    const openCount = state.tasks.filter((task) => task.assigneeId === member.id && task.status !== 'done').length;
    const handle = member.github ? `<a dir="ltr" href="https://github.com/${encodeURIComponent(member.github)}" target="_blank" rel="noopener noreferrer">@${escapeText(member.github)}</a>` : '';
    return `<article class="list-item member-item">${avatar(member.name)}<div class="list-copy"><div class="cluster"><strong class="list-title">${escapeText(member.name)}</strong>${member.archived ? '<span class="badge badge-todo">مؤرشف</span>' : ''}</div>
      <div class="list-meta cluster">${state.viewer.admin && member.email ? `<bdi>${escapeText(member.email)}</bdi>` : ''}${handle}<span>${openCount} مهام مفتوحة</span></div></div>
      <div class="cluster">${btn('عرض المهام', 'member-tasks', { id: member.id, style: 'ghost' })}${state.viewer.admin && !member.archived ? btn('نسخ مهامه', 'copy-member-tasks', { id: member.id, style: 'ghost' }) : ''}${state.viewer.admin ? btn('تعديل', 'edit-member', { id: member.id, style: 'ghost', glyph: 'edit' }) : ''}</div></article>`;
  });
  $('team-content').innerHTML = `<div class="page-stack"><section class="card"><div class="card-header toolbar"><div><h2>أعضاء الفريق</h2>
    <p class="muted">أضف الأعضاء لتعيين المهام وتسجيل التحديثات اليومية.</p></div>
    ${state.viewer.admin ? btn('عضو جديد', 'new-member', { style: 'primary', glyph: 'plus' }) : ''}</div>
    <div class="card-body">${rows.length ? rows.join('') : empty('لم تُضَف أسماء الفريق بعد', 'أضف اسم العضو وحساب GitHub لربط مهامه به.')}
    ${state.viewer.admin ? `<p class="muted">ليتمكن العضو من الدخول وتحديث عمله، أنشئ له حسابًا مؤكدًا من Supabase Authentication واستخدم البريد نفسه في سجل العضو. إدارة صلاحيات مستودع GitHub تتم من GitHub.</p>` : ''}</div>
    </section></div>`;
}

function reportList(tasks, label, fallback) {
  return `<section class="card"><div class="card-header"><h2>${label} <span class="badge">${tasks.length}</span></h2></div><div class="card-body">
    ${tasks.length ? `<ul class="report-list">${tasks.map((task) => `<li><button class="task-title task-open" type="button" data-action="open-task" data-id="${escapeText(task.id)}">${escapeText(task.title)}</button><small class="task-subtitle">${escapeText(task.blocker || memberName(task.assigneeId))}</small></li>`).join('')}</ul>` : empty(fallback)}</div></section>`;
}

function renderWeekly() {
  const [start, end] = weekRange(weekOffset);
  const completed = state.tasks.filter((task) => completedBetween(task, start, end));
  const open = state.tasks.filter((task) => localDay(new Date(task.createdAt)) <= end
    && (task.status !== 'done' || task.completedAt > end)).sort(compareTasks);
  const blocked = open.filter(isBlocked);
  const updates = sortedUpdates(state.updates.filter((update) => update.date >= start && update.date <= end && update.blocker));
  $('weekly-content').innerHTML = `<div class="page-stack"><section class="card"><div class="card-header toolbar"><div>
    <h2>${weekOffset === 0 ? 'هذا الأسبوع' : 'ملخص الأسبوع'}</h2><p class="muted">من ${printDay(start)} إلى ${printDay(end)}</p>${weekOffset < 0 ? '<p class="muted">تعتمد المهام المتبقية وأسباب التعثر على السجل الحالي.</p>' : ''}</div><div class="cluster">
    ${btn('الأسبوع السابق', 'prev-week', { style: 'outline' })}${weekOffset < 0 ? btn('الأسبوع التالي', 'next-week', { style: 'outline' }) : ''}</div></div></section>
    <div class="content-grid">${reportList(completed, 'الإنجازات', 'لم تُكتمل مهام في هذا الأسبوع.')}
    ${reportList(open, 'المهام المتبقية', 'لا توجد مهام متبقية.')}</div>
    ${reportList(blocked, 'المهام المتعثرة', 'لا توجد مهام متعثرة من هذه الفترة.')}
    <section class="card"><div class="card-header"><h2>عوائق أبلغ عنها الفريق <span class="badge">${updates.length}</span></h2></div><div class="card-body">
    ${updates.length ? `<ul class="report-list">${updates.map((update) => `<li><strong>${escapeText(memberName(update.memberId))}</strong><time class="muted" datetime="${escapeText(update.date)}">${printDay(update.date)}</time><p>${escapeText(update.blocker)}</p></li>`).join('')}</ul>` : empty('لا توجد عوائق مسجّلة في التحديثات.')}
    </div></section></div>`;
}

function repoUrl() {
  return /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(state.settings.repo) ? `https://github.com/${state.settings.repo}` : '';
}

function renderGithub() {
  const repository = repoUrl();
  const lastSync = state.settings.lastSync;
  $('github-content').innerHTML = `<div class="page-stack"><section class="card"><div class="card-header toolbar">
    <div><h2>مستودع المشروع</h2><p class="muted">اربط كل مهمة برابط الـ Issue أو طلب الدمج لمتابعة حالته في GitHub.</p></div>
    ${repository ? `<a class="btn btn-outline" href="${repository}" target="_blank" rel="noopener noreferrer">${icon('github')} فتح المستودع</a>` : ''}</div>
    <div class="card-body"><p><strong>المستودع</strong> <bdi>${escapeText(state.settings.repo || 'غير مضبوط')}</bdi></p>
    <p><strong>آخر مزامنة ناجحة</strong> ${lastSync ? `<time datetime="${escapeText(lastSync)}">${dateTimeFormat.format(new Date(lastSync))}</time>` : 'لم تُجرَ مزامنة بعد'}</p>
    ${state.viewer.admin ? `<div class="cluster">${btn('إعداد المستودع', 'edit-repo', { style: 'outline', glyph: 'edit' })}${repository ? btn('استيراد Issues والأعضاء', 'import-github', { style: 'outline', glyph: 'github' }) : ''}${repository ? btn('مزامنة الحالات', 'sync-github', { style: 'primary', glyph: 'refresh' }) : ''}</div>
    <p class="muted">تقرأ المزامنة حالة المهام المرتبطة بهذا المستودع. ${state.settings.privateSyncConfigured ? 'تم إعداد رمز الوصول إلى المستودع الخاص.' : 'للمستودع الخاص، اضبط سرًا باسم <bdi>GITHUB_TOKEN</bdi> في متغيرات البيئة في Netlify بصلاحيات قراءة Issues وPull requests لذلك المستودع.'}</p>` : ''}
    </div></section></div>`;
}

function field(label, name, value = '', { type = 'text', required = false, placeholder = '', direction = '', wide = false, limit = 200 } = {}) {
  const attributes = `name="${name}"${required ? ' required' : ''}${placeholder ? ` placeholder="${escapeText(placeholder)}"` : ''}${direction ? ` dir="${direction}"` : ''}`;
  const input = type === 'textarea' ? `<textarea ${attributes} rows="3" maxlength="${limit}">${escapeText(value)}</textarea>`
    : `<input type="${type}" ${attributes} value="${escapeText(value)}"${type === 'date' ? '' : ` maxlength="${limit}"`}>`;
  return `<label class="field${wide ? ' field-wide' : ''}"><span>${label}</span>${input}</label>`;
}

function selectField(label, name, choices, required = false) {
  return `<label class="field"><span>${label}</span><select name="${name}"${required ? ' required' : ''}>${choices}</select></label>`;
}

function editorHeader(title) {
  return `<div class="dialog-header toolbar"><h2 id="editor-title">${title}</h2><button class="btn btn-ghost" type="button" data-action="close-editor" aria-label="إغلاق">${icon('close')}</button></div>`;
}

function openEditor(html) {
  const editor = $('editor');
  $('editor-body').innerHTML = html;
  editor.setAttribute('aria-labelledby', 'editor-title');
  if (!editor.open) editor.showModal();
  const target = $('editor-body').querySelector('input:not([type="hidden"]), select, textarea') || $('editor-body').querySelector('button');
  target?.focus();
}

function openForm(title, type, id, fields, deleteAction = '', deleteLabel = 'حذف') {
  openEditor(`${editorHeader(title)}<form data-form="${type}"${id ? ` data-id="${escapeText(id)}"` : ''}>
    <div class="form-grid">${fields}</div><p class="form-error" role="alert" hidden></p><div class="dialog-actions cluster">
    <button class="btn btn-primary" type="submit">حفظ</button>${btn('إلغاء', 'close-editor', { style: 'ghost' })}
    ${deleteAction ? btn(deleteLabel, deleteAction, { id, style: 'danger' }) : ''}</div></form>`);
}

function safeGithubLink(url) {
  return /^https:\/\/github\.com\/[a-z\d][a-z\d-]{0,38}\/[a-z\d_.-]{1,100}\/(?:issues|pull)\/[1-9]\d{0,12}\/?(?:[?#][^\s]*)?$/i.test(url) ? url : '';
}

function taskMessage(task) {
  const result = [
    `المهمة: ${task.title}`,
    `المسؤول: ${memberName(task.assigneeId)}`,
    `المرحلة الحالية: ${stageLabel(task.stage)} (${Number(task.progress) || 0}%)`,
    `الأولوية: ${priorities[task.priority]}`,
    `الحالة: ${statuses[task.status][0]}`,
  ];
  if (task.alertLevel && task.alertLevel !== 'normal' && alertLevels[task.alertLevel]) {
    result.push(`حالة التنبيه/الحسم: ${alertLevels[task.alertLevel][0]}`);
  }
  if (task.adminDecision) result.push(`توجيه وقرار الإدارة: ${task.adminDecision}`);
  if (task.dueDate) result.push(`الموعد: ${printDay(task.dueDate)}`);
  if (task.nextStep) result.push(`الخطوة التالية: ${task.nextStep}`);
  if (task.blocker) result.push(`العائق: ${task.blocker}`);
  if (safeGithubLink(task.githubUrl)) result.push(task.githubUrl);
  return result.join('\n');
}

function taskIssueLink(task) {
  const repository = repoUrl();
  if (!repository) return '';
  const assignee = state.members.find((member) => member.id === task.assigneeId)?.github;
  const params = new URLSearchParams({ title: task.title, body: taskMessage(task) });
  if (assignee) params.set('assignees', assignee);
  return `${repository}/issues/new?${params}`;
}

function openTask(task) {
  if (!task) return;
  const [label, statusClass] = statuses[task.status];
  const github = safeGithubLink(task.githubUrl);
  const newIssue = taskIssueLink(task);
  const canMemberUpdate = !state.viewer.admin && task.assigneeId === state.viewer.memberId;
  const summary = `<dl class="task-detail-grid">
    <div><dt>الحالة والتنبيه</dt><dd><span class="cluster"><span class="badge badge-${statusClass}">${label}</span>${alertBadge(task.alertLevel)}</span></dd></div>
    <div><dt>المسؤول</dt><dd>${escapeText(memberName(task.assigneeId))}</dd></div>
    <div class="field-wide"><dt>المرحلة ونسبة الإنجاز</dt><dd>${taskProgressBar(task)}</dd></div>
    <div><dt>الأولوية</dt><dd>${priorities[task.priority]}</dd></div>
    <div><dt>الموعد</dt><dd>${printDay(task.dueDate)}</dd></div>
    ${task.adminDecision ? `<div class="field-wide" style="background:#fff4eb;border:1px solid #f0cbb0"><dt style="color:#8c3a14">قرار الحسم / التنبيه التحذيري للعضو</dt><dd style="font-weight:600;color:#4a1f0b">${escapeText(task.adminDecision)}</dd></div>` : ''}
    <div class="field-wide"><dt>الخطوة التالية</dt><dd>${escapeText(task.nextStep || '—')}</dd></div>
    ${task.blocker ? `<div class="field-wide"><dt>سبب التعثر</dt><dd>${escapeText(task.blocker)}</dd></div>` : ''}
    ${github ? `<div class="field-wide"><dt>GitHub</dt><dd><a href="${escapeText(github)}" target="_blank" rel="noopener noreferrer">${icon('link')} ${new URL(github).pathname.toLowerCase().includes('/pull/') ? 'فتح طلب الدمج' : 'فتح الـ Issue'}</a>${task.githubState ? ` · ${githubStatuses[task.githubState]}` : ''}</dd></div>` : ''}</dl>`;
  openEditor(`${editorHeader(escapeText(task.title))}${summary}<div class="dialog-actions cluster">
    ${state.viewer.admin ? btn('حسم المهمة / إرسال تنبيه مرحلة', 'adjudicate-task', { id: task.id, style: 'primary', glyph: 'alert' }) : ''}
    ${canMemberUpdate ? btn('تحديث مرحلتي ونسبة إنجازي', 'member-progress', { id: task.id, style: 'primary', glyph: 'edit' }) : ''}
    ${state.viewer.admin ? btn('تعديل المهمة', 'edit-task', { id: task.id, style: 'outline', glyph: 'edit' }) : ''}
    ${state.viewer.admin ? btn('إرسال رسالة', 'send-task', { id: task.id, style: 'outline', glyph: 'message' }) : ''}
    ${btn('نسخ تفاصيل المهمة', 'copy-task', { id: task.id, style: 'outline' })}
    ${state.viewer.admin && newIssue && !github ? `<a class="btn btn-outline" href="${escapeText(newIssue)}" target="_blank" rel="noopener noreferrer">${icon('github')} إنشاء Issue في GitHub</a>` : ''}</div>`);
}


function inboxItems() {
  return (state.dispatches || []).filter(item => item.recipients.some(recipient => recipient.memberId === state.viewer.memberId));
}

function renderInboxBadge() {
  const unread = inboxItems().filter(item => !item.recipients.find(recipient => recipient.memberId === state.viewer.memberId).readAt).length;
  $('inbox-count').textContent = String(unread);
  $('inbox-count').hidden = unread === 0;
}

function dispatchCard(dispatch, sent) {
  const recipient = dispatch.recipients.find(item => item.memberId === state.viewer.memberId);
  const unread = !sent && !recipient?.readAt;
  const read = dispatch.recipients.filter(item => item.readAt).length;
  return `<article class="dispatch-item${unread ? ' is-unread' : ''}">
    <div class="dispatch-main"><div class="cluster"><strong>${escapeText(dispatch.taskTitle)}</strong>
      ${alertBadge(dispatch.alertLevel)}
      ${dispatch.stage ? `<span class="badge">${escapeText(stageLabel(dispatch.stage))} (${Number(dispatch.progress) || 0}%)</span>` : ''}
      ${sent ? `<span class="badge badge-review">${read} / ${dispatch.recipients.length} قرأوا داخل بُنيان</span>` : unread ? '<span class="badge badge-overdue">تنبيه جديد</span>' : '<span class="badge badge-completed">تم الاطلاع</span>'}</div>
      <p class="muted">${sent ? dispatch.target === 'all' ? 'إلى الفريق كله' : `إلى ${escapeText(memberName(dispatch.target))}` : `من ${escapeText(dispatch.senderName)}`}
        · <time datetime="${escapeText(dispatch.createdAt)}">${dateTimeFormat.format(new Date(dispatch.createdAt))}</time></p>
      ${dispatch.message ? `<p class="dispatch-message">${escapeText(dispatch.message)}</p>` : ''}</div>
    ${btn(sent ? 'عرض الإرسال' : 'فتح التنبيه والمهمة', 'open-dispatch', { id: dispatch.id, style: 'outline' })}</article>`;
}

function renderInbox() {
  const sent = state.viewer.admin;
  const dispatches = [...(sent ? state.dispatches || [] : inboxItems())].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  $('inbox-content').innerHTML = `<section class="card"><div class="card-header toolbar"><div>
    <h2>${sent ? 'سجل المهام المرسلة' : 'صندوق وارد المهام'}</h2>
    <p class="muted">${sent ? 'أرسل من زر «إرسال» بجوار المهمة وتابع قراءتها داخل بُنيان.' : 'المهام التي أرسلها مدير الفريق إليك.'}</p>
    </div>${btn('تحديث', 'refresh-inbox', { glyph: 'refresh' })}</div><div class="card-body">
    ${dispatches.length ? dispatches.map(item => dispatchCard(item, sent)).join('') : empty(sent ? 'لم تُرسل مهام بعد' : 'صندوق الوارد فارغ', sent ? 'افتح قسم المهام واختر المهمة ثم اضغط إرسال.' : 'تظهر هنا المهام المرسلة إليك أو إلى الفريق كله.')}
    <p class="muted">يُحدّث صندوق الوارد تلقائيًا أثناء فتح اللوحة.</p></div></section>`;
}

function openSendTask(task) {
  const members = activeMembers();
  if (!members.length) {
    notify('أضف أعضاء الفريق أولًا ثم أرسل المهمة.');
    showView('team');
    if ($('editor').open) $('editor').close();
    return;
  }
  const choices = [['all', 'الفريق كله'], ...members.map(member => [member.id, member.name])];
  const target = members.some(member => member.id === task.assigneeId) ? task.assigneeId : 'all';
  openEditor(`${editorHeader('إرسال المهمة')}
    <p class="send-task-title">${escapeText(task.title)}</p>
    <form data-form="send-task"><input type="hidden" name="taskId" value="${escapeText(task.id)}">
      <input type="hidden" name="requestId" value="${crypto.randomUUID()}">
      <div class="form-grid">${selectField('إرسال إلى', 'target', options(choices, target), true)}
      ${selectField('طريقة الإرسال', 'channel', options([['both', 'داخل بُنيان وواتساب'], ['inbox', 'داخل بُنيان']], 'both'))}
      ${field('ملاحظة للمستلم، اختياري', 'message', '', { type: 'textarea', wide: true, limit: 1000 })}</div>
      <p class="muted">ستصل المهمة إلى صندوق وارد الأعضاء المحددين. عند اختيار واتساب، افتح المحادثة وأكّد الإرسال. لإرسالها للفريق، اختر مجموعة الفريق أو افتح محادثات الأعضاء.</p>
      <p class="muted">يحتاج الأعضاء إلى بريد دخول مسجّل في قسم الفريق وحساب مؤكد في Supabase Authentication بالبريد نفسه.</p>
      <p class="form-error" role="alert" hidden></p><div class="dialog-actions cluster">
        <button type="submit" class="btn btn-primary">إرسال المهمة</button>${btn('إلغاء', 'close-editor', { style: 'ghost' })}</div>
    </form>`);
}

function whatsappMessage(dispatch) {
  const task = state.tasks.find(item => item.id === dispatch.taskId);
  const details = task ? taskMessage(task) : `المهمة: ${dispatch.taskTitle}`;
  const link = new URL('/', location.origin);
  link.hash = 'inbox';
  return `${details}${dispatch.message ? '\n\nملاحظة: ' + dispatch.message : ''}\n\nتابع المهمة في بُنيان:\n${link.href}`;
}

function whatsappLinks(dispatch) {
  const encoded = encodeURIComponent(whatsappMessage(dispatch));
  const recipientMembers = dispatch.recipients.map(item => state.members.find(member => member.id === item.memberId)).filter(Boolean);
  const links = recipientMembers.map(member => {
    const phone = /^[1-9]\d{6,14}$/.test(member.phone || '') ? member.phone : '';
    return `<a class="btn btn-whatsapp" href="https://wa.me/${phone}?text=${encoded}" target="_blank" rel="noopener noreferrer">${icon('message')} ${escapeText(member.name)}${phone ? '' : ' · اختيار محادثة'}</a>`;
  });
  const group = dispatch.target === 'all' ? `<a class="btn btn-whatsapp" href="https://wa.me/?text=${encoded}" target="_blank" rel="noopener noreferrer">${icon('team')} اختيار مجموعة الفريق في واتساب</a>` : '';
  return `<section class="whatsapp-panel"><h3>متابعة الإرسال عبر واتساب</h3>
    <p>اختر محادثة ثم أكّد إرسال النص الجاهز في واتساب. عدّاد القراءة في بُنيان خاص بفتح المهمة داخل اللوحة.</p>
    <div class="cluster whatsapp-links">${group}${links.join('')}</div></section>`;
}

function dispatchDetails(dispatch, whatsapp) {
  const task = state.tasks.find(item => item.id === dispatch.taskId);
  const receipts = state.viewer.admin ? `<section><h3>المستلمون داخل بُنيان</h3><ul class="dispatch-receipts">${dispatch.recipients.map(recipient => `<li><span>${escapeText(memberName(recipient.memberId))}</span>
    <span class="muted">${recipient.readAt ? `قُرئت ${dateTimeFormat.format(new Date(recipient.readAt))}` : 'بانتظار القراءة'}</span></li>`).join('')}</ul></section>` : '';
  openEditor(`${editorHeader('تفاصيل الإرسال')}<h3 class="send-task-title">${escapeText(dispatch.taskTitle)}</h3>
    <p class="muted">من ${escapeText(dispatch.senderName)} · ${dateTimeFormat.format(new Date(dispatch.createdAt))}</p>
    ${dispatch.message ? `<p class="dispatch-message">${escapeText(dispatch.message)}</p>` : ''}
    ${task ? `<p class="muted">الموعد ${printDay(task.dueDate)} · ${statuses[task.status][0]}</p>
      ${task.nextStep ? `<p class="dispatch-message">${escapeText(task.nextStep)}</p>` : ''}` : '<p class="muted">أُزيلت المهمة من قائمة المهام. يظل سجل الإرسال محفوظًا.</p>'}
    ${receipts}${whatsapp ? whatsappLinks(dispatch) : ''}<div class="dialog-actions cluster">
    ${task ? btn('عرض تفاصيل المهمة', 'open-task', { id: task.id, style: 'primary' }) : ''}${btn('إغلاق', 'close-editor', { style: 'ghost' })}</div>`);
}

async function submitTaskSend(values, button, form) {
  if (busy) return;
  busy = true;
  button.disabled = true;
  const errorBox = form.querySelector('.form-error');
  errorBox.hidden = true;
  try {
    state = await request('/api/action', {
      action: 'sendTask', taskId: values.taskId, target: values.target,
      message: values.message, requestId: values.requestId,
    });
    render();
    const dispatch = state.dispatches.find(item => item.id === values.requestId);
    dispatchDetails(dispatch, values.channel === 'both');
    notify(`وصلت المهمة إلى صندوق الوارد لدى ${dispatch.recipients.length} من أعضاء الفريق.`);
  } catch (error) {
    errorBox.textContent = error.message;
    errorBox.hidden = false;
  } finally {
    busy = false;
    button.disabled = false;
  }
}

async function openDispatch(id, button) {
  const dispatch = (state.dispatches || []).find(item => item.id === id);
  if (!dispatch || busy) return;
  const receipt = dispatch.recipients.find(item => item.memberId === state.viewer.memberId);
  if (receipt && !receipt.readAt) {
    busy = true;
    button.disabled = true;
    try {
      state = await request('/api/action', { action: 'readDispatch', id });
      render();
    } catch (error) {
      notify(error.message);
      return;
    } finally {
      busy = false;
      button.disabled = false;
    }
  }
  dispatchDetails(state.dispatches.find(item => item.id === id), state.viewer.admin);
}

async function refreshMessages() {
  if (!state || busy || document.hidden || $('editor').open || document.activeElement?.matches('input, textarea, select')) return;
  busy = true;
  try {
    const oldUnread = inboxItems().filter(item => !item.recipients.find(recipient => recipient.memberId === state.viewer.memberId).readAt).length;
    state = await request('/api/state');
    renderInboxBadge();
    if (activeView === 'inbox') renderInbox();
    const unread = inboxItems().filter(item => !item.recipients.find(recipient => recipient.memberId === state.viewer.memberId).readAt).length;
    if (unread > oldUnread) notify('وصلتك مهمة جديدة. افتح الرسائل والمهام المرسلة.');
  } catch {
    // A manual refresh reports errors without interrupting other views.
  } finally {
    busy = false;
  }
}
window.setInterval(refreshMessages, 30_000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshMessages(); });

function activeMembers(keepId = '') {
  return state.members.filter((member) => !member.archived || member.id === keepId);
}

function openTaskForm(task = {}) {
  const people = [['', 'غير معيّن'], ...activeMembers(task.assigneeId).map((member) => [member.id, member.name])];
  const stageChoices = Object.entries(stages).map(([key, [label]]) => [key, label]);
  const alertChoices = Object.entries(alertLevels).map(([key, [label]]) => [key, label]);
  const fields = [
    field('عنوان المهمة', 'title', task.title, { required: true, wide: true, limit: 160 }),
    selectField('المسؤول', 'assigneeId', options(people, task.assigneeId)),
    field('الموعد النهائي', 'dueDate', task.dueDate, { type: 'date' }),
    selectField('الأولوية', 'priority', options(Object.entries(priorities), task.priority || 'medium')),
    selectField('الحالة', 'status', options(Object.entries(statuses).map(([key, [label]]) => [key, label]), task.status || 'todo')),
    selectField('المرحلة الحالية', 'stage', options(stageChoices, task.stage || 'stage1')),
    field('نسبة الإنجاز (%)', 'progress', String(task.progress ?? 25), { type: 'number', limit: 3 }),
    selectField('حالة التنبيه / الحسم', 'alertLevel', options(alertChoices, task.alertLevel || 'normal')),
    field('قرار الإدارة / ملاحظة الحسم للعضو', 'adminDecision', task.adminDecision, { type: 'textarea', wide: true, limit: 800 }),
    field('الخطوة التالية', 'nextStep', task.nextStep, { type: 'textarea', wide: true, limit: 600 }),
    field('سبب التعثر، إن وجد', 'blocker', task.blocker, { type: 'textarea', wide: true, limit: 600 }),
    field('رابط الـ Issue أو طلب الدمج', 'githubUrl', task.githubUrl, { type: 'url', direction: 'ltr', wide: true, placeholder: 'https://github.com/owner/repository/issues/1', limit: 380 }),
  ];
  openForm(task.id ? 'تعديل المهمة' : 'مهمة جديدة', 'task', task.id, fields.join(''), task.id ? 'delete-task' : '');
}

function buildStageAlertTemplate(task, stageKey, progressVal, alertType) {
  const member = memberName(task.assigneeId);
  const sName = stageLabel(stageKey);
  const pct = Number.isFinite(Number(progressVal)) ? Number(progressVal) : (stages[stageKey]?.[1] || 25);
  const templates = {
    warning: `تنبيه تحذيري للعضو (${member}) بخصوص مهمة «${task.title}»: أنت حاليًا في (${sName}) بنسبة إنجاز (${pct}%). يُرجى الإسراع في استكمال المطلوب ورفع التحديث قبل موعد الحسم.`,
    urgent: `إنذار حسم عاجل للعضو (${member}) بخصوص مهمة «${task.title}»: توقفت المهمة عند (${sName} - ${pct}%). يجب معالجة التأخر ورفع ما تم إنجازه فورًا لتجنب تعثر المشروع.`,
    stage: `إشعار تحديث مرحلة للعضو (${member}): وصلت مهمتك «${task.title}» إلى (${sName}) بنسبة إنجاز معتمدة (${pct}%). الخطوة المطلوبة للانتقال للمرحلة التالية: ${task.nextStep || 'استكمال التنفيذ والمراجعة'}.`,
    rework: `قرار مراجعة قبل الحسم للعضو (${member}) في مهمة «${task.title}»: المرحلة الحالية (${sName} - ${pct}%). يلزم إجراء التعديلات المطلوبة وإعادة العرض للحسم.`,
    resolved: `تم حسم واعتماد مهمة «${task.title}» للعضو (${member}) بنجاح في (${ stages.stage4[0] }) بنسبة إنجاز (100%). شكرًا لإنجازك.`,
  };
  return templates[alertType] || templates.warning;
}

function openAdjudicateTask(task) {
  if (!task) return;
  const members = activeMembers();
  const choices = [['all', 'الفريق كله'], ...members.map((m) => [m.id, m.name])];
  const target = members.some((m) => m.id === task.assigneeId) ? task.assigneeId : 'all';
  const currentStage = task.stage || 'stage1';
  const currentProgress = task.progress ?? stages[currentStage]?.[1] ?? 25;
  const currentAlert = task.alertLevel && task.alertLevel !== 'normal' ? task.alertLevel : 'warning';
  const defaultMsg = task.adminDecision || buildStageAlertTemplate(task, currentStage, currentProgress, currentAlert);
  const stageChoices = Object.entries(stages).map(([key, [label]]) => [key, label]);
  const alertChoices = [
    ['warning', '⚠️ تنبيه تحذيري بالمرحلة الحالية'],
    ['urgent', '🚨 إنذار حسم عاجل (تأخر / توقف)'],
    ['stage', '📌 إشعار انتقال وتقدم مرحلة'],
    ['rework', '🔄 طلب تعديل وإعادة عمل قبل الحسم'],
    ['resolved', '✅ حسم المهمة واعتماد الإنجاز نهائيًا (100%)'],
  ];
  const progressChoices = [
    ['0', '0% — لم يبدأ'],
    ['25', '25% — المرحلة الأولى (تخطيط وتجهيز)'],
    ['50', '50% — المرحلة الثانية (نصف التنفيذ)'],
    ['75', '75% — المرحلة الثالثة (مراجعة واختبار)'],
    ['90', '90% — شبه مكتمل (بانتظار الحسم)'],
    ['100', '100% — مكتمل ومحسوم بالكامل'],
  ];
  if (!progressChoices.some(([val]) => val === String(currentProgress))) {
    progressChoices.push([String(currentProgress), `${currentProgress}% — نسبة مخصصة`]);
  }
  openEditor(`${editorHeader('حسم المهمة وإرسال تنبيه المرحلة')}
    <p class="send-task-title">${escapeText(task.title)} — <span class="muted">${escapeText(memberName(task.assigneeId))}</span></p>
    <form data-form="adjudicate-task">
      <input type="hidden" name="taskId" value="${escapeText(task.id)}">
      <input type="hidden" name="requestId" value="${crypto.randomUUID()}">
      <div class="form-grid">
        ${selectField('قرار المدير / نوع التنبيه', 'alertLevel', options(alertChoices, currentAlert), true)}
        ${selectField('المرحلة التي وصل إليها العضو', 'stage', options(stageChoices, currentStage), true)}
        ${selectField('نسبة الإنجاز المعتمدة', 'progress', options(progressChoices, String(currentProgress)), true)}
        ${selectField('تحديث حالة المهمة', 'status', options(Object.entries(statuses).map(([k, [l]]) => [k, l]), task.status || 'doing'), true)}
        ${selectField('إرسال التنبيه إلى', 'target', options(choices, target), true)}
        ${selectField('طريقة التبليغ', 'channel', options([['inbox', 'تنبيه فوري داخل لوحة بُنيان'], ['both', 'داخل لوحة بُنيان + واتساب']], 'inbox'))}
        ${field('رسالة التنبيه التحذيري / قرار الحسم (تظهر للعضو في اللوحة وصندوق الوارد)', 'adminDecision', defaultMsg, { type: 'textarea', wide: true, limit: 800, required: true })}
      </div>
      <div class="cluster" style="margin-top:8px">
        ${btn('توليد نص التنبيه تلقائيًا حسب المرحلة المختارة', 'fill-alert-template', { id: task.id, style: 'ghost' })}
      </div>
      <p class="form-error" role="alert" hidden></p>
      <div class="dialog-actions cluster">
        <button type="submit" class="btn btn-primary">اعتماد القرار وإرسال التنبيه للعضو</button>
        ${btn('إلغاء', 'close-editor', { style: 'ghost' })}
      </div>
    </form>`);
}

async function submitAdjudicateTask(values, button, form) {
  if (busy) return;
  busy = true;
  button.disabled = true;
  const errorBox = form.querySelector('.form-error');
  errorBox.hidden = true;
  try {
    state = await request('/api/action', {
      action: 'adjudicateTask',
      taskId: values.taskId,
      alertLevel: values.alertLevel,
      stage: values.stage,
      progress: Number(values.progress),
      status: values.status,
      target: values.target,
      adminDecision: values.adminDecision,
      requestId: values.requestId,
      sendAlert: true,
    });
    render();
    const dispatch = (state.dispatches || []).find((item) => item.id === values.requestId);
    if (dispatch && values.channel === 'both') {
      dispatchDetails(dispatch, true);
    } else if ($('editor').open) {
      $('editor').close();
    }
    notify('تم اعتماد قرار المرحلة وإرسال التنبيه التحذيري إلى العضو.');
  } catch (error) {
    errorBox.textContent = error.message;
    errorBox.hidden = false;
  } finally {
    busy = false;
    button.disabled = false;
  }
}

function openMemberProgressForm(task) {
  if (!task) return;
  const stageChoices = [
    ['stage1', 'المرحلة 1: التخطيط والتجهيز (25%)'],
    ['stage2', 'المرحلة 2: التنفيذ والتطوير (50%)'],
    ['stage3', 'المرحلة 3: جاهز للمراجعة والاختبار (75%)'],
  ];
  const progressChoices = [
    ['25', '25% — المرحلة الأولى'],
    ['50', '50% — منتصف التنفيذ'],
    ['75', '75% — جاهز للمراجعة'],
    ['90', '90% — مكتمل وبانتظار حسم المدير'],
  ];
  const statusChoices = [
    ['doing', 'قيد التنفيذ'],
    ['review', 'جاهزة للمراجعة وحسم المدير'],
  ];
  const fields = [
    selectField('المرحلة التي وصلت إليها', 'stage', options(stageChoices, task.stage === 'stage4' ? 'stage3' : (task.stage || 'stage2')), true),
    selectField('نسبة إنجازي الحالية', 'progress', options(progressChoices, String(Math.min(90, Number(task.progress) || 50))), true),
    selectField('طلب الحالة', 'status', options(statusChoices, task.status === 'review' ? 'review' : 'doing'), true),
    field('ما تم إنجازه والخطوة الحالية', 'nextStep', task.nextStep, { type: 'textarea', wide: true, limit: 600, required: true }),
    field('هل يواجهك عائق؟ (اتركه فارغًا إن لم يوجد)', 'blocker', task.blocker, { type: 'textarea', wide: true, limit: 600 }),
  ];
  openForm(`تحديث مرحلة إنجاز: ${task.title}`, 'member-progress', task.id, fields.join(''));
}

function openMemberForm(member = {}) {
  const fields = [
    field('الاسم', 'name', member.name, { required: true, wide: true, limit: 100 }),
    field('البريد المستخدم لتسجيل الدخول', 'email', member.email, { type: 'email', direction: 'ltr', wide: true, limit: 254 }),
    field('رقم واتساب مع رمز الدولة', 'phone', member.phone, { type: 'tel', direction: 'ltr', placeholder: '+967777123456', wide: true, limit: 40 }),
    field('اسم المستخدم في GitHub', 'github', member.github, { direction: 'ltr', placeholder: 'username', wide: true, limit: 40 }),
    ...(member.archived ? [selectField('الحالة', 'archived', options([['yes', 'مؤرشف'], ['no', 'نشط']], 'yes'))] : []),
  ];
  openForm(member.id ? 'تعديل العضو' : 'عضو جديد', 'member', member.id, fields.join(''), member.id && !member.archived ? 'delete-member' : '', 'أرشفة');
}

function openUpdateForm(update = {}) {
  const fields = [
    state.viewer.admin ? selectField('العضو', 'memberId', options([['', 'اختر عضوًا'], ...activeMembers(update.memberId).map((member) => [member.id, member.name])], update.memberId), true) : '',
    field('اليوم', 'date', update.date || localDay(), { type: 'date', required: true, wide: !state.viewer.admin }),
    field('ماذا أنجزت؟', 'done', update.done, { type: 'textarea', wide: true, limit: 1000 }),
    field('ماذا ستعمل لاحقًا؟', 'next', update.next, { type: 'textarea', wide: true, limit: 1000 }),
    field('ما العائق؟', 'blocker', update.blocker, { type: 'textarea', wide: true, limit: 1000 }),
  ];
  openForm(update.id ? 'تعديل التحديث اليومي' : 'تحديث يومي جديد', 'update', update.id, fields.join(''), update.id ? 'delete-update' : '');
}

function openRepoForm() {
  openForm('إعداد مستودع GitHub', 'repo', '', field('اسم المستودع', 'repo', state.settings.repo, { direction: 'ltr', placeholder: 'owner/repository', wide: true, limit: 150 }));
}

async function mutate(payload, success, button, form, close = true) {
  if (busy) return;
  busy = true;
  if (button) button.disabled = true;
  const formError = form?.querySelector('.form-error');
  if (formError) formError.hidden = true;
  try {
    state = await request('/api/action', payload);
    if (close && $('editor').open) $('editor').close();
    render();
    notify(success);
  } catch (error) {
    if (formError) {
      formError.textContent = error.message;
      formError.hidden = false;
    } else notify(error.message);
  } finally {
    busy = false;
    if (button) button.disabled = false;
  }
}

async function copyText(text, message) {
  try {
    await navigator.clipboard.writeText(text);
    notify(message);
  } catch {
    openEditor(`${editorHeader('انسخ النص وأرسله للعضو')}
      <div class="form-grid">${field('النص', 'share', text, { type: 'textarea', wide: true, limit: text.length })}</div>
      <div class="dialog-actions">${btn('تم', 'close-editor', { style: 'primary' })}</div>`);
    const textarea = $('editor-body').querySelector('textarea');
    textarea.readOnly = true;
    textarea.select();
  }
}

function viewSection(view) {
  const member = state?.viewer;
  for (const key of Object.keys(views)) $(`view-${key}`).hidden = key !== view;
  $('view-title').textContent = views[view];
  document.querySelectorAll('#nav [data-view]').forEach((element) => {
    const current = element.dataset.view === view;
    if (current) element.setAttribute('aria-current', 'page');
    else element.removeAttribute('aria-current');
    element.classList.toggle('active', current);
    element.classList.toggle('is-active', current);
  });
  $('top-task').hidden = !member?.admin;
  $('hero-task').hidden = !member?.admin;
}

function showView(view) {
  if (!Object.hasOwn(views, view)) view = 'overview';
  if (activeView !== view) {
    activeView = view;
    window.scrollTo({ top: 0, behavior: 'instant' });
  }
  if (location.hash !== `#${view}` && (location.hash || view !== 'overview')) history.replaceState(null, '', `#${view}`);
  render();
}

function render() {
  viewSection(activeView);
  $('dashboard-date').textContent = longDayFormat.format(new Date());
  if (!state) return;
  renderLocalSwitcher();
  renderWarningBanner();
  renderInboxBadge();
  $('viewer-name').textContent = state.viewer.name || state.viewer.email || 'عضو الفريق';
  const renderPage = {
    overview: renderOverview, tasks: renderTasks, daily: renderDaily,
    team: renderTeam, weekly: renderWeekly, github: renderGithub, inbox: renderInbox,
  };
  renderPage[activeView]();
}

function deletion(action, id, button) {
  const labels = {
    'delete-task': ['حذف هذه المهمة؟', 'deleteTask', 'تم حذف المهمة.'],
    'delete-member': ['أرشفة العضو؟ ستظل مهامه وتحديثاته السابقة محفوظة.', 'deleteMember', 'تمت أرشفة العضو.'],
    'delete-update': ['حذف هذا التحديث اليومي؟', 'deleteUpdate', 'تم حذف التحديث.'],
  };
  const [question, operation, message] = labels[action];
  if (window.confirm(question)) mutate({ action: operation, id }, message, button, button.closest('form'));
}

function handleAction(action, id, button) {
  if (action === 'retry-load') return load();
  if (!state) return;
  const task = state.tasks.find((item) => item.id === id);
  const member = state.members.find((item) => item.id === id);
  const update = state.updates.find((item) => item.id === id);
  switch (action) {
    case 'new-task': if (state.viewer.admin) openTaskForm(); break;
    case 'open-task': openTask(task); break;
    case 'adjudicate-task': if (state.viewer.admin && task) openAdjudicateTask(task); break;
    case 'member-progress': if (task) openMemberProgressForm(task); break;
    case 'fill-alert-template': {
      const form = button?.closest('form');
      if (form && task) {
        const st = form.elements.stage?.value || task.stage || 'stage1';
        const pr = form.elements.progress?.value || task.progress || 25;
        const al = form.elements.alertLevel?.value || 'warning';
        form.elements.adminDecision.value = buildStageAlertTemplate(task, st, pr, al);
      }
      break;
    }
    case 'send-task': if (state.viewer.admin && task) openSendTask(task); break;
    case 'open-dispatch': openDispatch(id, button); break;
    case 'refresh-inbox': load(); break;
    case 'edit-task': if (state.viewer.admin && task) openTaskForm(task); break;
    case 'filter-tasks': taskFilter = { search: '', status: id || '', member: '' }; showView('tasks'); break;
    case 'new-update': {
      const prior = !state.viewer.admin && state.updates.find((item) => item.memberId === state.viewer.memberId && item.date === localDay());
      openUpdateForm(prior || undefined);
      break;
    }
    case 'edit-update': if (update) openUpdateForm(update); break;
    case 'clear-daily': dailyDate = ''; renderDaily(); break;
    case 'new-member': if (state.viewer.admin) openMemberForm(); break;
    case 'edit-member': if (state.viewer.admin && member) openMemberForm(member); break;
    case 'member-tasks': if (member) { taskFilter = { search: '', status: '', member: member.id }; showView('tasks'); } break;
    case 'copy-member-tasks': {
      if (!member) break;
      const list = state.tasks.filter((item) => item.assigneeId === member.id && item.status !== 'done').sort(compareTasks);
      if (list.length) copyText(`مرحبًا ${member.name}، هذه مهامك المفتوحة في بُنيان:\n\n${list.map(taskMessage).join('\n\n')}`, 'نُسخت قائمة المهام. يمكنك إرسالها للعضو.');
      else notify('لا توجد مهام مفتوحة لهذا العضو.');
      break;
    }
    case 'copy-task': if (task) copyText(taskMessage(task), 'نُسخت تفاصيل المهمة.'); break;
    case 'prev-week': weekOffset -= 1; renderWeekly(); break;
    case 'next-week': if (weekOffset < 0) weekOffset += 1; renderWeekly(); break;
    case 'edit-repo': if (state.viewer.admin) openRepoForm(); break;
    case 'sync-github': if (state.viewer.admin) mutate({ action: 'syncGitHub' }, 'تمت مزامنة GitHub.', button, null, false); break;
    case 'import-github': if (state.viewer.admin) mutate({ action: 'importGitHub' }, 'تم استيراد المهام والأعضاء من GitHub ومزامنة الحالات.', button, null, false); break;
    case 'close-editor': $('editor').close(); break;
    case 'delete-task': case 'delete-member': case 'delete-update': deletion(action, id, button); break;
  }
}

async function load() {
  if (busy) return;
  busy = true;
  try {
    state = await request('/api/state');
    render();
  } catch (error) {
    const mount = activeView === 'overview' ? $('priorities') : $(`${activeView}-content`);
    mount.innerHTML = empty('تعذّر تحميل اللوحة', escapeText(error.message), `<div class="cluster">${btn('إعادة المحاولة', 'retry-load', { style: 'primary' })}<a class="btn btn-outline" href="/" target="_top">تسجيل الدخول</a></div>`);
  } finally {
    busy = false;
  }
}

document.addEventListener('click', (event) => {
  const nav = event.target.closest('#nav [data-view]');
  if (nav) {
    event.preventDefault();
    showView(nav.dataset.view);
    return;
  }
  const control = event.target.closest('[data-action]');
  if (control) {
    event.preventDefault();
    handleAction(control.dataset.action, control.dataset.id, control);
  }
});

for (const id of ['hero-task', 'top-task']) {
  if (!$(id).dataset.action) $(id).addEventListener('click', () => handleAction('new-task'));
}
$('hero-review').addEventListener('click', (event) => {
  event.preventDefault();
  handleAction('filter-tasks', 'review');
});
$('all-tasks-shortcut').addEventListener('click', (event) => {
  event.preventDefault();
  handleAction('filter-tasks', '');
});
$('all-updates-shortcut').addEventListener('click', (event) => {
  event.preventDefault();
  dailyDate = '';
  showView('daily');
});

document.addEventListener('input', (event) => {
  if (event.target.id === 'task-search') {
    taskFilter.search = event.target.value;
    renderTaskResults();
  }
});

document.addEventListener('change', (event) => {
  const { id, value, name } = event.target;
  if (id === 'local-role-select') {
    setLocalUser(value);
    load();
    return;
  }
  const adjudicateForm = event.target.closest?.('form[data-form="adjudicate-task"]');
  if (adjudicateForm && (name === 'stage' || name === 'alertLevel')) {
    const taskId = adjudicateForm.elements.taskId?.value;
    const task = state?.tasks.find((t) => t.id === taskId);
    if (name === 'stage' && stages[value]) {
      adjudicateForm.elements.progress.value = String(stages[value][1]);
    }
    if (name === 'alertLevel' && value === 'resolved') {
      adjudicateForm.elements.stage.value = 'stage4';
      adjudicateForm.elements.progress.value = '100';
      adjudicateForm.elements.status.value = 'done';
    }
    if (task) {
      adjudicateForm.elements.adminDecision.value = buildStageAlertTemplate(
        task,
        adjudicateForm.elements.stage.value,
        adjudicateForm.elements.progress.value,
        adjudicateForm.elements.alertLevel.value,
      );
    }
    return;
  }
  if (id === 'task-status') {
    taskFilter.status = value;
    renderTaskResults();
  }
  if (id === 'task-assignee') {
    taskFilter.member = value;
    renderTaskResults();
  }
  if (id === 'daily-date') {
    dailyDate = value;
    renderDaily();
    $('daily-date').focus();
  }
});

document.addEventListener('submit', (event) => {
  const form = event.target;
  const type = form.dataset.form;
  if (!type) return;
  event.preventDefault();
  const values = Object.fromEntries(new FormData(form));
  if (form.dataset.id) values.id = form.dataset.id;
  if (type === 'send-task') {
    submitTaskSend(values, event.submitter, form);
    return;
  }
  if (type === 'adjudicate-task') {
    submitAdjudicateTask(values, event.submitter, form);
    return;
  }
  if (type === 'member-progress') {
    mutate({
      action: 'updateTaskProgress',
      taskId: values.id,
      stage: values.stage,
      progress: Number(values.progress),
      status: values.status,
      nextStep: values.nextStep,
      blocker: values.blocker,
    }, 'تم تحديث مرحلة إنجازك وإبلاغ مدير اللوحة.', event.submitter, form);
    return;
  }
  if (type === 'member' && 'archived' in values) values.archived = values.archived === 'yes';
  if (type === 'update') {
    if (!state.viewer.admin) values.memberId = state.viewer.memberId;
    if (state.updates.some((item) => item.id !== values.id && item.memberId === values.memberId && item.date === values.date)) {
      const formError = form.querySelector('.form-error');
      formError.textContent = 'يوجد تحديث لهذا العضو في هذا اليوم. افتح التحديث المسجّل لتعديله.';
      formError.hidden = false;
      return;
    }
  }
  const actions = { task: 'saveTask', member: 'saveMember', update: 'saveUpdate', repo: 'saveRepo' };
  mutate({ action: actions[type], [type]: type === 'repo' ? values.repo : values }, 'تم الحفظ.', event.submitter, form);
});

window.addEventListener('hashchange', () => {
  const key = location.hash.slice(1);
  if (!key || Object.hasOwn(views, key)) showView(key);
});
async function start() {
  if (await initializeAuth()) {
    showView(location.hash.slice(1));
    load();
  }
}
start();

// Refresh time-dependent counts and deadlines when a day changes while the page is open.
let lastDay = localDay();
window.setInterval(() => {
  const today = localDay();
  if (today !== lastDay && !$('editor').open) {
    lastDay = today;
    render();
  }
}, 60_000);
