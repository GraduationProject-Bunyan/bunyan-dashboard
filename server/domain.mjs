const assets = {};

const DEFAULT_REPO = 'GraduationProject-Bunyan/Bunyan';

const empty = {
  tasks: [
    {
      id: 'task-gh-1',
      title: 'Backend',
      assigneeId: 'member-mohammed',
      status: 'doing',
      priority: 'high',
      stage: 'stage2',
      progress: 50,
      alertLevel: 'stage',
      adminDecision: 'جاري تطوير الواجهة الخلفية وربط قواعد البيانات.',
      lastAlertAt: '',
      githubUrl: 'https://github.com/GraduationProject-Bunyan/Bunyan/issues/1',
      dueDate: '',
      nextStep: 'يقوم بالإشراف ومراجعة الأكواد وعمله Backend',
      blocker: '',
      createdAt: '2026-11-07T21:52:02Z',
      completedAt: '',
      githubState: 'open',
    },
    {
      id: 'task-gh-3',
      title: 'Front-end',
      assigneeId: 'member-ali',
      status: 'todo',
      priority: 'high',
      stage: 'stage1',
      progress: 25,
      alertLevel: 'normal',
      adminDecision: '',
      lastAlertAt: '',
      githubUrl: 'https://github.com/GraduationProject-Bunyan/Bunyan/issues/3',
      dueDate: '',
      nextStep: 'تصميم الواجهات الأمامية وتنسيق الواجهات والخطوط والألوان',
      blocker: '',
      createdAt: '2026-11-07T21:56:06Z',
      completedAt: '',
      githubState: 'open',
    },
    {
      id: 'task-gh-4',
      title: 'DataBase',
      assigneeId: 'member-ahmed',
      status: 'todo',
      priority: 'high',
      stage: 'stage1',
      progress: 25,
      alertLevel: 'normal',
      adminDecision: '',
      lastAlertAt: '',
      githubUrl: 'https://github.com/GraduationProject-Bunyan/Bunyan/issues/4',
      dueDate: '',
      nextStep: 'تكوين قاعدة البيانات الخاصة بنظام بُنيان كاملاً',
      blocker: '',
      createdAt: '2026-11-10T01:53:35Z',
      completedAt: '',
      githubState: 'open',
    },
  ],
  members: [
    { id: 'member-mohammed', name: 'محمد (Backend)', email: 'eng.m.alsayed.it@gmail.com', github: 'engmalsayedit-rgb', phone: '', archived: false },
    { id: 'member-ali', name: 'علي (Front-end)', email: 'ali777dahem777@gmail.com', github: 'Ali778673009', phone: '', archived: false },
    { id: 'member-ahmed', name: 'أحمد عبيد (DataBase)', email: '', github: 'ahmedobeed339-cmyk', phone: '', archived: false },
  ],
  updates: [],
  dispatches: [],
  settings: { repo: DEFAULT_REPO, lastSync: '' },
};
const priorities = ['high', 'medium', 'low'];
const statuses = ['todo', 'doing', 'review', 'done'];
const stages = ['stage1', 'stage2', 'stage3', 'stage4'];
const alertLevels = ['normal', 'stage', 'warning', 'urgent', 'rework', 'resolved'];
const defaultStageProgress = { stage1: 25, stage2: 50, stage3: 75, stage4: 100 };
const repoFormat = /^[a-z\d][a-z\d-]{0,38}\/[a-z\d_.-]{1,100}$/i;
const githubLinkFormat = /^https:\/\/github\.com\/([a-z\d][a-z\d-]{0,38}\/[a-z\d_.-]{1,100})\/(issues|pull)\/([1-9]\d{0,12})\/?(?:[?#][^\s]*)?$/i;
const todayInAden = () => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Aden', year: 'numeric', month: '2-digit', day: '2-digit',
}).format(new Date());

class RequestError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

function text(value, limit) {
  if (typeof value !== 'string') return '';
  const result = value.trim();
  if (result.length > limit) throw new RequestError('أحد الحقول أطول من الحد المسموح.');
  return result;
}

function date(value) {
  const result = text(value, 10);
  if (!result) return '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(result)) throw new RequestError('أدخل تاريخًا صالحًا.');
  const parsed = new Date(result + 'T00:00:00Z');
  if (!Number.isFinite(+parsed) || parsed.toISOString().slice(0, 10) !== result) {
    throw new RequestError('أدخل تاريخًا صالحًا.');
  }
  return result;
}

function identity(request, env) {
  const id = request.headers.get('oai-authenticated-user-id');
  const email = request.headers.get('oai-authenticated-user-email')?.trim().toLowerCase() || '';
  const forcedMemberId = request.headers.get('oai-authenticated-user-member-id')?.trim() || '';
  if (!id || (!email && !forcedMemberId)) throw new RequestError('سجّل الدخول إلى بُنيان.', 401);
  let name = request.headers.get('oai-authenticated-user-full-name');
  if (name && request.headers.get('oai-authenticated-user-full-name-encoding') === 'percent-encoded-utf8') {
    try { name = decodeURIComponent(name); } catch { name = ''; }
  }
  if (!env.BUNYAN_ADMIN_EMAIL) throw new RequestError('لم يتم تعيين مدير اللوحة بعد.', 503);
  const admin = !forcedMemberId && email === env.BUNYAN_ADMIN_EMAIL.trim().toLowerCase();
  return { email, name: name || email, admin, forcedMemberId };
}

function authorize(data, user) {
  const member = data.members.find(item => !item.archived && (
    (user.forcedMemberId && item.id === user.forcedMemberId) ||
    (user.email && item.email === user.email)
  ));
  if (!user.admin && !member) {
    throw new RequestError('اطلب من مدير اللوحة إضافتك في تبويب الفريق ببريد حسابك المسجّل.', 403);
  }
  return { ...user, name: member?.name || user.name, memberId: member?.id || '' };
}

function responseState(data, viewer, env) {
  return {
    ...data, viewer,
    members: viewer.admin ? data.members : data.members.map(member => ({
      ...member,
      email: member.id === viewer.memberId ? member.email : '',
      phone: member.id === viewer.memberId ? member.phone || '' : '',
    })),
    dispatches: viewer.admin ? data.dispatches : data.dispatches
      .filter(item => item.recipients.some(recipient => recipient.memberId === viewer.memberId))
      .map(item => ({
        ...item,
        recipients: item.recipients.filter(recipient => recipient.memberId === viewer.memberId),
      })),
    settings: {
      ...data.settings,
      privateSyncConfigured: Boolean(env.GITHUB_TOKEN),
      localMode: Boolean(env.LOCAL_MODE),
      localSwitchMembers: env.LOCAL_MODE ? data.members.filter(m => !m.archived).map(m => ({ id: m.id, name: m.name })) : undefined,
    },
  };
}

function normalizeTask(task) {
  const defaultStage = task.status === 'done' ? 'stage4' : task.status === 'review' ? 'stage3' : task.status === 'doing' ? 'stage2' : 'stage1';
  const stage = stages.includes(task.stage) ? task.stage : defaultStage;
  const rawProgress = Number(task.progress);
  const progress = task.status === 'done' ? 100
    : Number.isFinite(rawProgress) && rawProgress >= 0 && rawProgress <= 100 ? Math.round(rawProgress)
    : defaultStageProgress[stage];
  const alertLevel = alertLevels.includes(task.alertLevel) ? task.alertLevel : (task.status === 'done' ? 'resolved' : 'normal');
  return {
    ...task,
    stage,
    progress,
    alertLevel,
    adminDecision: typeof task.adminDecision === 'string' ? task.adminDecision : '',
    lastAlertAt: typeof task.lastAlertAt === 'string' ? task.lastAlertAt : '',
  };
}

async function readDashboard(db) {
  let row = await db.prepare('SELECT revision, data FROM dashboard WHERE id = 1').first();
  if (!row) {
    await db.prepare('INSERT OR IGNORE INTO dashboard (id, revision, data) VALUES (1, 0, ?)')
      .bind(JSON.stringify(empty)).run();
    row = await db.prepare('SELECT revision, data FROM dashboard WHERE id = 1').first();
  }
  const data = JSON.parse(row.data);
  data.dispatches ??= [];
  data.tasks = (data.tasks || []).map(normalizeTask);
  return { revision: row.revision, data };
}

function getExisting(list, id) {
  if (!id) return null;
  const item = list.find(entry => entry.id === id);
  if (!item) throw new RequestError('هذا العنصر لم يعد موجودًا.', 404);
  return item;
}

function put(list, item) {
  const index = list.findIndex(entry => entry.id === item.id);
  if (index === -1) list.push(item);
  else list[index] = item;
}

function form(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new RequestError('أكمل الحقول المطلوبة.');
  }
  return value;
}

function saveTask(data, input = {}) {
  const prior = getExisting(data.tasks, input.id);
  const title = text(input.title, 160);
  const assigneeId = text(input.assigneeId, 40);
  const status = input.status || 'todo';
  const priority = input.priority || 'medium';
  const githubUrl = text(input.githubUrl, 380);
  if (!title) throw new RequestError('اكتب عنوان المهمة.');
  if (!statuses.includes(status) || !priorities.includes(priority)) {
    throw new RequestError('اختر حالة وأولوية صالحتين.');
  }
  if (assigneeId) {
    const assignee = getExisting(data.members, assigneeId);
    if (assignee.archived && prior?.assigneeId !== assigneeId) {
      throw new RequestError('اختر عضوًا نشطًا لإسناد المهمة.');
    }
  }
  if (githubUrl && !githubLinkFormat.test(githubUrl)) {
    throw new RequestError('أدخل رابط Issue أو Pull Request من github.com.');
  }
  const stage = stages.includes(input.stage) ? input.stage
    : (status === 'done' ? 'stage4' : prior?.stage || (status === 'review' ? 'stage3' : status === 'doing' ? 'stage2' : 'stage1'));
  const rawProgress = input.progress !== undefined && input.progress !== '' ? Number(input.progress) : NaN;
  const progress = status === 'done' ? 100
    : Number.isFinite(rawProgress) ? Math.max(0, Math.min(100, Math.round(rawProgress)))
    : (prior?.progress ?? defaultStageProgress[stage]);
  const alertLevel = alertLevels.includes(input.alertLevel) ? input.alertLevel
    : (status === 'done' ? 'resolved' : (prior?.alertLevel || 'normal'));
  const adminDecision = input.adminDecision !== undefined ? text(input.adminDecision, 800) : (prior?.adminDecision || '');
  const task = {
    id: prior?.id || crypto.randomUUID(),
    title, assigneeId, status, priority, githubUrl,
    stage, progress, alertLevel, adminDecision,
    lastAlertAt: prior?.lastAlertAt || '',
    dueDate: date(input.dueDate),
    nextStep: text(input.nextStep, 600),
    blocker: status === 'done' ? '' : text(input.blocker, 600),
    createdAt: prior?.createdAt || new Date().toISOString(),
    completedAt: status === 'done' ? prior?.completedAt || todayInAden() : '',
    githubState: prior?.githubUrl === githubUrl ? prior.githubState : '',
  };
  put(data.tasks, task);
}

function saveMember(data, input = {}) {
  const prior = getExisting(data.members, input.id);
  const name = text(input.name, 100);
  const email = text(input.email, 254).toLowerCase();
  const github = text(input.github, 40).replace(/^@/, '');
  const phone = input.phone === undefined ? prior?.phone || '' : whatsappPhone(input.phone);
  if (!name) throw new RequestError('اكتب اسم العضو.');
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new RequestError('أدخل بريدًا إلكترونيًا صالحًا.');
  }
  if (github && !/^[a-z\d](?:[a-z\d-]{0,37}[a-z\d])?$/i.test(github)) {
    throw new RequestError('أدخل اسم المستخدم في GitHub.');
  }
  if (email && data.members.some(item => item.id !== prior?.id && item.email === email)) {
    throw new RequestError('هذا البريد مضاف بالفعل إلى الفريق.');
  }
  put(data.members, {
    id: prior?.id || crypto.randomUUID(), name, email, github, phone,
    archived: typeof input.archived === 'boolean' ? input.archived : Boolean(prior?.archived),
  });
}

function whatsappPhone(value) {
  const phone = text(value, 40)
    .replace(/[٠-٩]/g, digit => String(digit.charCodeAt(0) - 1632))
    .replace(/[۰-۹]/g, digit => String(digit.charCodeAt(0) - 1776))
    .replace(/[\s()+-]/g, '').replace(/^00/, '');
  if (phone && !/^[1-9]\d{6,14}$/.test(phone)) {
    throw new RequestError('أدخل رقم واتساب مع رمز الدولة، مثل +967777123456.');
  }
  return phone;
}

function sendTask(data, viewer, command) {
  const requestId = text(command.requestId, 36);
  if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(requestId)) {
    throw new RequestError('أعد فتح نافذة الإرسال ثم حاول مجددًا.');
  }
  const taskId = requireId(command.taskId);
  const target = text(command.target, 40);
  const message = text(command.message, 1000);
  const prior = data.dispatches.find(item => item.id === requestId);
  if (prior) {
    if (prior.taskId !== taskId || prior.target !== target || prior.message !== message) {
      throw new RequestError('تم استخدام هذا الإرسال. افتح نافذة إرسال جديدة.', 409);
    }
    return;
  }
  const task = getExisting(data.tasks, taskId);
  const members = data.members.filter(member => !member.archived &&
    (target === 'all' || member.id === target));
  if (!members.length) {
    throw new RequestError('اختر عضوًا نشطًا أو أضف أعضاء إلى الفريق أولًا.');
  }
  data.dispatches.push({
    id: requestId, taskId, taskTitle: task.title, target, message,
    senderName: viewer.name,
    createdAt: new Date().toISOString(),
    recipients: members.map(member => ({ memberId: member.id, readAt: '' })),
  });
}

function adjudicateTask(data, viewer, command) {
  const task = getExisting(data.tasks, requireId(command.taskId));
  let alertLevel = alertLevels.includes(command.alertLevel) ? command.alertLevel : 'warning';
  let status = statuses.includes(command.status) ? command.status : task.status;
  let stage = stages.includes(command.stage) ? command.stage : task.stage || 'stage1';
  const rawProgress = command.progress !== undefined && command.progress !== '' ? Number(command.progress) : NaN;
  let progress = Number.isFinite(rawProgress) ? Math.max(0, Math.min(100, Math.round(rawProgress))) : defaultStageProgress[stage];

  if (alertLevel === 'resolved' || status === 'done' || stage === 'stage4') {
    if (alertLevel === 'resolved') {
      status = 'done';
      stage = 'stage4';
      progress = 100;
    } else if (status === 'done') {
      stage = 'stage4';
      progress = 100;
      alertLevel = 'resolved';
    }
  }
  if (alertLevel === 'rework' && status === 'done') {
    status = 'doing';
    if (stage === 'stage4') stage = 'stage2';
    if (progress === 100) progress = 50;
  }

  const adminDecision = text(command.adminDecision, 800);
  const now = new Date().toISOString();
  task.stage = stage;
  task.progress = progress;
  task.status = status;
  task.alertLevel = alertLevel;
  task.adminDecision = adminDecision;
  task.lastAlertAt = now;
  task.completedAt = status === 'done' ? (task.completedAt || todayInAden()) : '';
  if (status === 'done') task.blocker = '';

  if (command.sendAlert !== false) {
    const target = text(command.target, 40) || task.assigneeId || 'all';
    const members = data.members.filter(member => !member.archived &&
      (target === 'all' || member.id === target));
    if (members.length) {
      const requestId = text(command.requestId, 36);
      const dispatchId = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(requestId) ? requestId : crypto.randomUUID();
      if (!data.dispatches.some(item => item.id === dispatchId)) {
        data.dispatches.push({
          id: dispatchId,
          taskId: task.id,
          taskTitle: task.title,
          target,
          alertLevel,
          stage,
          progress,
          message: adminDecision,
          senderName: viewer.name,
          createdAt: now,
          recipients: members.map(member => ({ memberId: member.id, readAt: '' })),
        });
      }
    }
  }
}

function updateTaskProgress(data, viewer, command) {
  const task = getExisting(data.tasks, requireId(command.taskId));
  if (!viewer.admin && task.assigneeId !== viewer.memberId) {
    throw new RequestError('يمكنك تحديث مرحلة الإنجاز للمهام المسندة إليك فقط.', 403);
  }
  const allowedStatuses = viewer.admin ? statuses : ['todo', 'doing', 'review'];
  const status = allowedStatuses.includes(command.status) ? command.status : (task.status === 'done' && !viewer.admin ? 'review' : task.status);
  const allowedStages = viewer.admin ? stages : ['stage1', 'stage2', 'stage3'];
  const stage = allowedStages.includes(command.stage) ? command.stage : (stages.includes(task.stage) ? task.stage : 'stage1');
  const rawProgress = command.progress !== undefined && command.progress !== '' ? Number(command.progress) : NaN;
  const maxProgress = viewer.admin ? 100 : 95;
  const progress = Number.isFinite(rawProgress) ? Math.max(0, Math.min(maxProgress, Math.round(rawProgress))) : defaultStageProgress[stage];

  task.status = status;
  task.stage = stage;
  task.progress = status === 'done' ? 100 : progress;
  if (command.nextStep !== undefined) task.nextStep = text(command.nextStep, 600);
  if (command.blocker !== undefined) task.blocker = status === 'done' ? '' : text(command.blocker, 600);
  if (status === 'done') task.completedAt = task.completedAt || todayInAden();
}

function readDispatch(data, viewer, id) {
  const dispatch = getExisting(data.dispatches, requireId(id));
  const receipt = dispatch.recipients.find(item => item.memberId === viewer.memberId);
  if (!receipt) throw new RequestError('يمكنك تحديد رسائلك الواردة كمقروءة فقط.', 403);
  receipt.readAt ||= new Date().toISOString();
}

function saveUpdate(data, viewer, input = {}) {
  const prior = getExisting(data.updates, input.id);
  const memberId = viewer.admin ? text(input.memberId, 40) : viewer.memberId;
  const member = getExisting(data.members, memberId);
  if (!member || (member.archived && prior?.memberId !== memberId)) {
    throw new RequestError('اختر عضوًا نشطًا.');
  }
  if (!viewer.admin && prior && prior.memberId !== memberId) {
    throw new RequestError('يمكنك تعديل تحديثاتك فقط.', 403);
  }
  const day = date(input.date) || todayInAden();
  const done = text(input.done, 1000);
  const next = text(input.next, 1000);
  const blocker = text(input.blocker, 1000);
  if (!done && !next && !blocker) throw new RequestError('اكتب إنجازًا أو خطوة قادمة أو عائقًا.');
  const sameDay = data.updates.find(item => item.memberId === memberId && item.date === day);
  if (prior && sameDay && sameDay.id !== prior.id) {
    throw new RequestError('يوجد تحديث لهذا العضو في هذا اليوم.');
  }
  put(data.updates, {
    id: prior?.id || sameDay?.id || crypto.randomUUID(), memberId, date: day, done, next, blocker,
  });
}

async function githubRequest(path, env, query = '') {
  const headers = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'BUNYAN-team-dashboard',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  if (env.GITHUB_TOKEN) headers.Authorization = 'Bearer ' + env.GITHUB_TOKEN;
  return fetch('https://api.github.com/repos/' + path + query, {
    headers, redirect: 'error', signal: AbortSignal.timeout(15000),
  });
}

async function syncGitHub(data, env) {
  const { repo } = data.settings;
  if (!repo) throw new RequestError('أدخل اسم مستودع GitHub واحفظه أولًا.');
  const entries = data.tasks.flatMap(task => {
    const link = githubLinkFormat.exec(task.githubUrl);
    return link && link[1].toLowerCase() === repo.toLowerCase() ? [{ task, kind: link[2].toLowerCase(), number: link[3] }] : [];
  });
  try {
    const repository = await githubRequest(repo, env);
    if (!repository.ok) throw new Error('repo');
    await repository.body?.cancel();
    const pending = new Set(entries.map(entry => entry.number));
    const states = new Map();
    for (let page = 1; page <= 10 && pending.size > 0; page += 1) {
      const result = await githubRequest(repo + '/issues', env, '?state=all&sort=updated&direction=desc&per_page=100&page=' + page);
      if (!result.ok) throw new Error('issues');
      const items = await result.json();
      for (const item of items) {
        const number = String(item.number);
        if (pending.delete(number)) states.set(number, {
          kind: item.pull_request ? 'pull' : 'issues',
          state: item.pull_request?.merged_at ? 'merged' : item.state,
        });
      }
      if (items.length < 100) break;
    }
    if (pending.size > 24) {
      throw new RequestError('تعذرت قراءة عدد كبير من الروابط القديمة. راجع روابط المهام ثم أعد المحاولة.');
    }
    const kinds = new Map(entries.map(entry => [entry.number, entry.kind]));
    for (const number of pending) {
      const kind = kinds.get(number);
      const path = kind === 'pull' ? '/pulls/' : '/issues/';
      const result = await githubRequest(repo + path + number, env);
      if (result.status === 404) continue;
      if (!result.ok) throw new Error('item');
      const item = await result.json();
      states.set(number, {
        kind: item.pull_request || kind === 'pull' ? 'pull' : 'issues',
        state: item.merged ? 'merged' : item.state,
      });
    }
    for (const { task, number, kind } of entries) {
      const match = states.get(number);
      task.githubState = match?.kind === kind ? match.state : '';
    }
    data.settings.lastSync = new Date().toISOString();
  } catch (error) {
    if (error instanceof RequestError) throw error;
    throw new RequestError('تعذّرت المزامنة. تحقق من اسم المستودع وصلاحية الوصول في GitHub، ثم أعد المحاولة.', 502);
  }
}

async function importGitHub(data, env) {
  const { repo } = data.settings;
  if (!repo) throw new RequestError('أدخل اسم مستودع GitHub واحفظه أولًا.');
  try {
    const result = await githubRequest(repo + '/issues', env, '?state=all&sort=updated&direction=desc&per_page=100');
    if (!result.ok) throw new Error('issues');
    const items = await result.json();

    const ensureMemberByGithub = (login) => {
      if (!login || typeof login !== 'string') return '';
      const clean = login.trim().replace(/^@/, '');
      if (!/^[a-z\d](?:[a-z\d-]{0,37}[a-z\d])?$/i.test(clean)) return '';
      if (clean.toLowerCase() === repo.split('/')[0].toLowerCase()) return '';
      let existing = data.members.find(m => m.github && m.github.toLowerCase() === clean.toLowerCase());
      if (!existing) {
        existing = { id: crypto.randomUUID(), name: clean, email: '', github: clean, phone: '', archived: false };
        data.members.push(existing);
      } else if (existing.archived) {
        existing.archived = false;
      }
      return existing.id;
    };

    const seenStates = new Map();
    for (const item of [...items].reverse()) {
      const kind = item.pull_request ? 'pull' : 'issues';
      const state = item.pull_request?.merged_at ? 'merged' : item.state;
      seenStates.set(`${kind}:${item.number}`, state);

      if (item.pull_request || item.state !== 'open') continue;
      const issueUrl = typeof item.html_url === 'string' && githubLinkFormat.test(item.html_url) ? item.html_url : '';
      if (!issueUrl) continue;
      const assigneeLogin = item.assignee?.login || item.assignees?.[0]?.login || '';
      const memberId = ensureMemberByGithub(assigneeLogin);

      const existingTask = data.tasks.find(task => {
        const link = githubLinkFormat.exec(task.githubUrl);
        return link && link[1].toLowerCase() === repo.toLowerCase() && link[2].toLowerCase() === 'issues' && link[3] === String(item.number);
      });

      if (existingTask) {
        existingTask.githubState = state || 'open';
        if (!existingTask.assigneeId && memberId) existingTask.assigneeId = memberId;
      } else {
        const title = String(item.title || '').trim().slice(0, 160) || ('Issue #' + item.number);
        const nextStep = String(item.body || '').replace(/\r\n/g, '\n').trim().slice(0, 600);
        data.tasks.push({
          id: crypto.randomUUID(),
          title,
          assigneeId: memberId,
          status: 'todo',
          priority: 'medium',
          githubUrl: issueUrl,
          dueDate: '',
          nextStep,
          blocker: '',
          createdAt: item.created_at || new Date().toISOString(),
          completedAt: '',
          githubState: state || 'open',
        });
      }
    }

    for (const task of data.tasks) {
      const link = githubLinkFormat.exec(task.githubUrl);
      if (!link || link[1].toLowerCase() !== repo.toLowerCase()) continue;
      const matched = seenStates.get(`${link[2].toLowerCase()}:${link[3]}`);
      if (matched) task.githubState = matched;
    }
    data.settings.lastSync = new Date().toISOString();
  } catch (error) {
    if (error instanceof RequestError) throw error;
    throw new RequestError('تعذّر استيراد المهام من GitHub. تحقق من اسم المستودع وصلاحية الوصول ثم أعد المحاولة.', 502);
  }
}

function requireId(id) {
  if (typeof id !== 'string' || !id) throw new RequestError('اختر عنصرًا صالحًا.');
  return id;
}

async function perform(data, viewer, command, env) {
  const { action } = command;
  if (!viewer.admin && !['saveUpdate', 'deleteUpdate', 'readDispatch', 'updateTaskProgress'].includes(action)) {
    throw new RequestError('هذا الإجراء متاح لمدير اللوحة.', 403);
  }
  switch (action) {
    case 'sendTask':
      sendTask(data, viewer, command);
      return;
    case 'adjudicateTask':
      adjudicateTask(data, viewer, command);
      return;
    case 'updateTaskProgress':
      updateTaskProgress(data, viewer, command);
      return;
    case 'readDispatch':
      readDispatch(data, viewer, command.id);
      return;
    case 'saveTask':
      saveTask(data, form(command.task));
      return;
    case 'deleteTask': {
      const task = getExisting(data.tasks, requireId(command.id));
      data.tasks = data.tasks.filter(item => item.id !== task.id);
      return;
    }
    case 'saveMember':
      saveMember(data, form(command.member));
      return;
    case 'deleteMember':
      getExisting(data.members, requireId(command.id)).archived = true;
      return;
    case 'saveUpdate':
      saveUpdate(data, viewer, form(command.update));
      return;
    case 'deleteUpdate': {
      const update = getExisting(data.updates, requireId(command.id));
      if (!viewer.admin && update.memberId !== viewer.memberId) {
        throw new RequestError('يمكنك حذف تحديثاتك فقط.', 403);
      }
      data.updates = data.updates.filter(item => item.id !== update.id);
      return;
    }
    case 'saveRepo': {
      const repo = text(command.repo, 150);
      if (repo && !repoFormat.test(repo)) throw new RequestError('اكتب اسم المستودع بصيغة owner/repo.');
      if (repo.toLowerCase() !== data.settings.repo.toLowerCase()) {
        data.settings.lastSync = '';
        for (const task of data.tasks) task.githubState = '';
      }
      data.settings.repo = repo;
      return;
    }
    case 'syncGitHub':
      await syncGitHub(data, env);
      return;
    case 'importGitHub':
      await importGitHub(data, env);
      return;
    default:
      throw new RequestError('الإجراء غير معروف.');
  }
}

const dataHeaders = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };

async function api(request, env, url) {
  const user = identity(request, env);
  const db = env.DB;
  if (!db) throw new RequestError('اتصال قاعدة البيانات غير متاح.', 503);
  if (request.method === 'GET' && url.pathname === '/api/state') {
    const { data } = await readDashboard(db);
    return Response.json(responseState(data, authorize(data, user), env), { headers: dataHeaders });
  }
  if (request.method !== 'POST' || url.pathname !== '/api/action') {
    throw new RequestError('الصفحة غير موجودة.', 404);
  }
  if (request.headers.get('Origin') !== url.origin ||
      !request.headers.get('Content-Type')?.startsWith('application/json')) {
    throw new RequestError('أرسل الطلب من داخل اللوحة.', 403);
  }
  const body = await request.text();
  if (body.length > 16000) throw new RequestError('الطلب أكبر من الحد المسموح.', 413);
  let command;
  try { command = JSON.parse(body); } catch { throw new RequestError('صيغة الطلب غير صالحة.'); }
  if (!command || typeof command !== 'object' || typeof command.action !== 'string') {
    throw new RequestError('صيغة الطلب غير صالحة.');
  }
  const tries = ['syncGitHub', 'importGitHub'].includes(command.action) ? 1 : 4;
  for (let attempt = 0; attempt < tries; attempt += 1) {
    const { data, revision } = await readDashboard(db);
    const viewer = authorize(data, user);
    await perform(data, viewer, command, env);
    const serialized = JSON.stringify(data);
    if (new TextEncoder().encode(serialized).byteLength > 1400000) {
      throw new RequestError('بلغت اللوحة حد السجل. احذف بعض السجلات القديمة قبل إضافة عناصر جديدة.', 413);
    }
    const result = await db.prepare('UPDATE dashboard SET revision = revision + 1, data = ? WHERE id = 1 AND revision = ?')
      .bind(serialized, revision).run();
    if (result.meta.changes === 1) {
      return Response.json(responseState(data, authorize(data, user), env), { headers: dataHeaders });
    }
  }
  throw new RequestError('حُدّثت اللوحة في الوقت نفسه. أعد المحاولة.', 409);
}

export { empty };

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      try {
        return await api(request, env, url);
      } catch (error) {
        if (!(error instanceof RequestError)) console.error('BUNYAN API', error);
        return Response.json({ error: error instanceof RequestError ? error.message : 'تعذّر تحميل البيانات. حاول مرة أخرى.' },
          { status: error.status || 500, headers: dataHeaders });
      }
    }
    const path = url.pathname === '/' ? '/index.html' : url.pathname;
    const asset = Object.hasOwn(assets, path) ? assets[path] : null;
    if (!asset || !['GET', 'HEAD'].includes(request.method)) return new Response(null, { status: 404 });
    return new Response(request.method === 'HEAD' ? null : asset.body, { headers: {
      'Content-Type': asset.type,
      'Cache-Control': 'private, no-cache',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
    } });
  },
};
