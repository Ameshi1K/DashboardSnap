require('dotenv').config();

const path = require('path');
const fs = require('fs');
const express = require('express');
const session = require('express-session');
const bcrypt = require('bcryptjs');
const multer = require('multer');
const { v4: uuidv4 } = require('uuid');
const { callClaude, hasClaudeKey, DEFAULT_MODEL } = require('./services/claude');
const { hasSnapAdsConfig } = require('./services/snapchatAds');

const app = express();
const PORT = process.env.PORT || 3000;
const DATA_DIR = path.join(__dirname, 'data');
const UPLOAD_DIR = path.join(__dirname, 'uploads');
const DB_FILE = path.join(DATA_DIR, 'db.json');

function emptyDb() {
  return {
    users: [],
    media: [],
    posts: [],
    inbox: [],
    snapConnections: [],
    brandSettings: [],
    optimizations: [],
    adCampaigns: [],
    contacts: [],
    broadcasts: [],
    auditLogs: []
  };
}

function ensureDataFile() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  if (!fs.existsSync(DB_FILE)) fs.writeFileSync(DB_FILE, JSON.stringify(emptyDb(), null, 2));
}

function readDb() {
  ensureDataFile();
  const parsed = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  const base = emptyDb();
  return { ...base, ...parsed };
}

function writeDb(db) {
  fs.writeFileSync(DB_FILE, JSON.stringify({ ...emptyDb(), ...db }, null, 2));
}

function publicUser(user) {
  if (!user) return null;
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    createdAt: user.createdAt
  };
}

function addAuditLog(userId, action, meta = {}) {
  const db = readDb();
  db.auditLogs.unshift({
    id: uuidv4(),
    userId,
    action,
    meta,
    createdAt: new Date().toISOString()
  });
  db.auditLogs = db.auditLogs.slice(0, 250);
  writeDb(db);
}

function requireAuth(req, res, next) {
  if (!req.session.userId) return res.status(401).json({ error: 'Not authenticated' });
  next();
}

function getBrandSettings(db, userId) {
  return (
    db.brandSettings.find((settings) => settings.userId === userId) || {
      userId,
      brandName: 'Your Brand',
      product: 'your offer',
      audience: 'young Snapchat audience in the Netherlands',
      tone: 'street, premium, confident, helpful, direct',
      language: 'Dutch',
      website: '',
      whatsapp: '',
      cta: 'Stuur mij een bericht voor de opties'
    }
  );
}

function fallbackReply(message, settings) {
  const lower = String(message).toLowerCase();
  const cta = settings.cta || 'Stuur mij even wat je zoekt, dan help ik je direct.';
  if (lower.includes('price') || lower.includes('prijs') || lower.includes('kosten')) {
    return `Yes bro, ik kan je helpen. Wil je dat ik je de opties en prijzen stuur? Dan kijk ik meteen welke het beste past. ${cta}`;
  }
  if (lower.includes('link') || lower.includes('website')) {
    return `Zeker, hier is de link: ${settings.website || '[vul je website in bij Brand Settings]'} — stuur me gerust als je hulp nodig hebt met kiezen.`;
  }
  if (lower.includes('interested') || lower.includes('interesse')) {
    return `Nice, goed dat je stuurt. Waar ben je precies naar op zoek? Dan kan ik je direct de beste optie aanraden.`;
  }
  if (lower.includes('whatsapp') || lower.includes('app')) {
    return `Kan zeker. Stuur me hier je vraag of ga via WhatsApp: ${settings.whatsapp || '[vul je WhatsApp link in bij Brand Settings]'}`;
  }
  return `Thanks voor je bericht. Ik help je graag. Wat wil je precies bereiken, zodat ik je meteen de juiste info kan sturen?`;
}

function fallbackCaption(product, settings) {
  return `Niet voor iedereen. Voor de mensen die durven. ${product || settings.product} met premium energy en echte street vibe. 🔥 ${settings.cta}`;
}


function normalizeSnapUsername(value) {
  const cleaned = String(value || '')
    .trim()
    .replace(/^https?:\/\/www\.snapchat\.com\/add\//i, '')
    .replace(/^snapchat:\/\//i, '')
    .replace(/^@+/, '')
    .replace(/\s+/g, '');
  return cleaned ? `@${cleaned}` : '';
}

function toBoolean(value) {
  if (typeof value === 'boolean') return value;
  const normalized = String(value || '').trim().toLowerCase();
  return ['true', 'yes', 'ja', '1', 'optin', 'opt-in', 'y'].includes(normalized);
}

function parseContactLines(raw) {
  return String(raw || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const parts = line.split(',').map((part) => part.trim());
      const [snapUsername, displayName = '', tags = '', optInRaw = 'false'] = parts;
      return {
        snapUsername: normalizeSnapUsername(snapUsername),
        displayName: displayName || normalizeSnapUsername(snapUsername),
        tags,
        optIn: toBoolean(optInRaw),
        source: 'manual-import'
      };
    })
    .filter((item) => item.snapUsername);
}

function getContactAudienceSummary(contacts) {
  if (!contacts.length) return 'No contacts selected.';
  const opted = contacts.filter((item) => item.optIn).length;
  const tags = [...new Set(contacts.flatMap((item) => String(item.tags || '').split(/[;,]/).map((tag) => tag.trim()).filter(Boolean)))].slice(0, 8);
  return `${contacts.length} contacts, ${opted} opted-in. Tags: ${tags.join(', ') || 'none'}`;
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
  filename: (_req, file, cb) => {
    const safeExt = path.extname(file.originalname || '').toLowerCase();
    cb(null, `${Date.now()}-${uuidv4()}${safeExt}`);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: 50 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const allowed = ['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/quicktime'];
    if (!allowed.includes(file.mimetype)) return cb(new Error('Only JPG, PNG, WEBP, MP4, and MOV files are allowed.'));
    cb(null, true);
  }
});

app.use(express.json({ limit: '3mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(
  session({
    name: 'snapdash.sid',
    secret: process.env.SESSION_SECRET || 'dev-only-change-me',
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      maxAge: 1000 * 60 * 60 * 24 * 7
    }
  })
);

app.use('/uploads', express.static(UPLOAD_DIR));
app.use(express.static(path.join(__dirname, 'public')));

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'snap-dashboard-starter',
    claudeConfigured: hasClaudeKey(),
    claudeModel: DEFAULT_MODEL,
    snapAdsConfigured: hasSnapAdsConfig()
  });
});

app.post('/api/auth/register', async (req, res) => {
  const { name, email, password } = req.body;
  if (!name || !email || !password) return res.status(400).json({ error: 'Name, email, and password are required.' });
  if (password.length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters.' });

  const db = readDb();
  const normalizedEmail = String(email).trim().toLowerCase();
  if (db.users.find((u) => u.email === normalizedEmail)) {
    return res.status(409).json({ error: 'An account with this email already exists.' });
  }

  const passwordHash = await bcrypt.hash(password, 12);
  const user = { id: uuidv4(), name: String(name).trim(), email: normalizedEmail, passwordHash, createdAt: new Date().toISOString() };
  db.users.push(user);
  writeDb(db);
  req.session.userId = user.id;
  addAuditLog(user.id, 'account.registered');
  res.status(201).json({ user: publicUser(user) });
});

app.post('/api/auth/login', async (req, res) => {
  const { email, password } = req.body;
  const db = readDb();
  const user = db.users.find((u) => u.email === String(email || '').trim().toLowerCase());
  if (!user) return res.status(401).json({ error: 'Invalid email or password.' });

  const valid = await bcrypt.compare(password || '', user.passwordHash);
  if (!valid) return res.status(401).json({ error: 'Invalid email or password.' });

  req.session.userId = user.id;
  addAuditLog(user.id, 'account.logged_in');
  res.json({ user: publicUser(user) });
});

app.post('/api/auth/logout', requireAuth, (req, res) => {
  const userId = req.session.userId;
  req.session.destroy(() => {
    addAuditLog(userId, 'account.logged_out');
    res.json({ ok: true });
  });
});

app.get('/api/auth/me', requireAuth, (req, res) => {
  const db = readDb();
  const user = db.users.find((u) => u.id === req.session.userId);
  if (!user) return res.status(401).json({ error: 'User not found.' });
  res.json({ user: publicUser(user) });
});

app.get('/api/settings/brand', requireAuth, (req, res) => {
  const db = readDb();
  res.json({ settings: getBrandSettings(db, req.session.userId) });
});

app.put('/api/settings/brand', requireAuth, (req, res) => {
  const db = readDb();
  const existingIndex = db.brandSettings.findIndex((settings) => settings.userId === req.session.userId);
  const current = getBrandSettings(db, req.session.userId);
  const allowed = ['brandName', 'product', 'audience', 'tone', 'language', 'website', 'whatsapp', 'cta'];
  const updated = { ...current, updatedAt: new Date().toISOString() };
  allowed.forEach((key) => {
    if (typeof req.body[key] !== 'undefined') updated[key] = String(req.body[key]).trim();
  });
  if (existingIndex >= 0) db.brandSettings[existingIndex] = updated;
  else db.brandSettings.push(updated);
  writeDb(db);
  addAuditLog(req.session.userId, 'brand_settings.updated');
  res.json({ settings: updated });
});

app.post('/api/media', requireAuth, upload.single('media'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Media file is required.' });
  const db = readDb();
  const item = {
    id: uuidv4(),
    userId: req.session.userId,
    originalName: req.file.originalname,
    filename: req.file.filename,
    mimetype: req.file.mimetype,
    size: req.file.size,
    url: `/uploads/${req.file.filename}`,
    createdAt: new Date().toISOString()
  };
  db.media.unshift(item);
  writeDb(db);
  addAuditLog(req.session.userId, 'media.uploaded', { mediaId: item.id, originalName: item.originalName });
  res.status(201).json({ media: item });
});

app.get('/api/media', requireAuth, (req, res) => {
  const db = readDb();
  res.json({ media: db.media.filter((m) => m.userId === req.session.userId) });
});

app.post('/api/posts', requireAuth, (req, res) => {
  const { caption, platform, scheduledAt, mediaId, postType } = req.body;
  if (!caption || !platform || !scheduledAt) return res.status(400).json({ error: 'Caption, platform, and scheduledAt are required.' });

  const db = readDb();
  const media = mediaId ? db.media.find((m) => m.id === mediaId && m.userId === req.session.userId) : null;
  if (mediaId && !media) return res.status(404).json({ error: 'Media file not found.' });

  const post = {
    id: uuidv4(),
    userId: req.session.userId,
    caption: String(caption).trim(),
    platform,
    postType: postType || 'story',
    scheduledAt,
    mediaId: media ? media.id : null,
    status: 'scheduled',
    lastError: null,
    createdAt: new Date().toISOString(),
    postedAt: null
  };
  db.posts.unshift(post);
  writeDb(db);
  addAuditLog(req.session.userId, 'post.scheduled', { postId: post.id, platform });
  res.status(201).json({ post });
});

app.get('/api/posts', requireAuth, (req, res) => {
  const db = readDb();
  const posts = db.posts
    .filter((p) => p.userId === req.session.userId)
    .map((post) => ({ ...post, media: post.mediaId ? db.media.find((m) => m.id === post.mediaId) || null : null }));
  res.json({ posts });
});

app.patch('/api/posts/:id', requireAuth, (req, res) => {
  const db = readDb();
  const post = db.posts.find((p) => p.id === req.params.id && p.userId === req.session.userId);
  if (!post) return res.status(404).json({ error: 'Post not found.' });

  ['caption', 'platform', 'scheduledAt', 'status', 'postType'].forEach((key) => {
    if (typeof req.body[key] !== 'undefined') post[key] = req.body[key];
  });
  post.updatedAt = new Date().toISOString();
  writeDb(db);
  addAuditLog(req.session.userId, 'post.updated', { postId: post.id });
  res.json({ post });
});

app.delete('/api/posts/:id', requireAuth, (req, res) => {
  const db = readDb();
  const before = db.posts.length;
  db.posts = db.posts.filter((p) => !(p.id === req.params.id && p.userId === req.session.userId));
  if (db.posts.length === before) return res.status(404).json({ error: 'Post not found.' });
  writeDb(db);
  addAuditLog(req.session.userId, 'post.deleted', { postId: req.params.id });
  res.json({ ok: true });
});

app.post('/api/inbox/manual', requireAuth, (req, res) => {
  const { sender, message, channel } = req.body;
  if (!sender || !message) return res.status(400).json({ error: 'Sender and message are required.' });
  const db = readDb();
  const inboxItem = {
    id: uuidv4(),
    userId: req.session.userId,
    sender: String(sender).trim(),
    channel: channel || 'Snapchat manual',
    message: String(message).trim(),
    status: 'needs_reply',
    createdAt: new Date().toISOString()
  };
  db.inbox.unshift(inboxItem);
  writeDb(db);
  addAuditLog(req.session.userId, 'inbox.manual_added', { inboxItemId: inboxItem.id });
  res.status(201).json({ inboxItem });
});

app.get('/api/inbox', requireAuth, (req, res) => {
  const db = readDb();
  res.json({ inbox: db.inbox.filter((i) => i.userId === req.session.userId) });
});


app.get('/api/contacts', requireAuth, (req, res) => {
  const db = readDb();
  const contacts = db.contacts.filter((contact) => contact.userId === req.session.userId);
  res.json({ contacts });
});

app.post('/api/contacts', requireAuth, (req, res) => {
  const { displayName, snapUsername, email, phone, channel = 'Snapchat', tags, optIn, notes } = req.body;
  const normalizedSnap = normalizeSnapUsername(snapUsername);
  if (!displayName && !normalizedSnap && !email && !phone) {
    return res.status(400).json({ error: 'Add at least a name, Snapchat username, email, or phone.' });
  }

  const db = readDb();
  const duplicate = normalizedSnap
    ? db.contacts.find((contact) => contact.userId === req.session.userId && contact.snapUsername.toLowerCase() === normalizedSnap.toLowerCase())
    : null;
  if (duplicate) return res.status(409).json({ error: 'This Snapchat username is already in your contacts.' });

  const contact = {
    id: uuidv4(),
    userId: req.session.userId,
    displayName: String(displayName || normalizedSnap || email || phone).trim(),
    snapUsername: normalizedSnap,
    email: String(email || '').trim(),
    phone: String(phone || '').trim(),
    channel: String(channel || 'Snapchat').trim(),
    tags: String(tags || '').trim(),
    optIn: toBoolean(optIn),
    notes: String(notes || '').trim(),
    source: 'manual',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
  db.contacts.unshift(contact);
  writeDb(db);
  addAuditLog(req.session.userId, 'contact.created', { contactId: contact.id });
  res.status(201).json({ contact });
});

app.post('/api/contacts/import', requireAuth, (req, res) => {
  const { rawContacts } = req.body;
  const parsed = parseContactLines(rawContacts);
  if (!parsed.length) return res.status(400).json({ error: 'Paste at least one valid contact line.' });

  const db = readDb();
  const existing = new Set(
    db.contacts
      .filter((contact) => contact.userId === req.session.userId && contact.snapUsername)
      .map((contact) => contact.snapUsername.toLowerCase())
  );
  const created = [];

  for (const item of parsed) {
    if (existing.has(item.snapUsername.toLowerCase())) continue;
    const contact = {
      id: uuidv4(),
      userId: req.session.userId,
      displayName: item.displayName,
      snapUsername: item.snapUsername,
      email: '',
      phone: '',
      channel: 'Snapchat',
      tags: item.tags,
      optIn: item.optIn,
      notes: '',
      source: item.source,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    db.contacts.unshift(contact);
    existing.add(contact.snapUsername.toLowerCase());
    created.push(contact);
  }

  writeDb(db);
  addAuditLog(req.session.userId, 'contacts.imported', { count: created.length });
  res.status(201).json({ contacts: created, skipped: parsed.length - created.length });
});

app.patch('/api/contacts/:id', requireAuth, (req, res) => {
  const db = readDb();
  const contact = db.contacts.find((item) => item.id === req.params.id && item.userId === req.session.userId);
  if (!contact) return res.status(404).json({ error: 'Contact not found.' });

  ['displayName', 'email', 'phone', 'channel', 'tags', 'notes'].forEach((key) => {
    if (typeof req.body[key] !== 'undefined') contact[key] = String(req.body[key]).trim();
  });
  if (typeof req.body.snapUsername !== 'undefined') contact.snapUsername = normalizeSnapUsername(req.body.snapUsername);
  if (typeof req.body.optIn !== 'undefined') contact.optIn = toBoolean(req.body.optIn);
  contact.updatedAt = new Date().toISOString();
  writeDb(db);
  addAuditLog(req.session.userId, 'contact.updated', { contactId: contact.id });
  res.json({ contact });
});

app.delete('/api/contacts/:id', requireAuth, (req, res) => {
  const db = readDb();
  const before = db.contacts.length;
  db.contacts = db.contacts.filter((item) => !(item.id === req.params.id && item.userId === req.session.userId));
  if (db.contacts.length === before) return res.status(404).json({ error: 'Contact not found.' });
  writeDb(db);
  addAuditLog(req.session.userId, 'contact.deleted', { contactId: req.params.id });
  res.json({ ok: true });
});

app.post('/api/ai/broadcast-copy', requireAuth, async (req, res) => {
  const db = readDb();
  const settings = getBrandSettings(db, req.session.userId);
  const { goal, offer, channel = 'Snapchat', targetMode = 'all_opted_in', selectedContactIds = [] } = req.body;

  const userContacts = db.contacts.filter((contact) => contact.userId === req.session.userId);
  const selected = targetMode === 'selected'
    ? userContacts.filter((contact) => selectedContactIds.includes(contact.id))
    : userContacts.filter((contact) => contact.optIn);

  const prompt = `
Create a compliant one-to-many message draft for contacts who have given permission or are being handled manually by the owner.

Brand: ${settings.brandName}
Product/offer: ${offer || settings.product}
Audience: ${settings.audience}
Tone: ${settings.tone}
Language: ${settings.language}
CTA: ${settings.cta}
Channel: ${channel}
Goal: ${goal || 'start warm conversations without sounding spammy'}
Contact audience summary: ${getContactAudienceSummary(selected)}

Return:
1) Best broadcast message under 350 characters
2) 5 alternatives
3) Short follow-up after they reply
4) Compliance checklist before sending

Rules: do not sound like spam, do not claim automation, do not pressure people, include an easy way to say no if this is a re-engagement message.
`;

  try {
    const result = await callClaude({
      system: 'You write short, compliant, human broadcast messages for Snapchat, WhatsApp, and social leads. Avoid spam and manipulative language.',
      prompt,
      maxTokens: 850,
      temperature: 0.75
    });
    addAuditLog(req.session.userId, 'claude.broadcast_copy_generated', { mode: result.mode });
    res.json({ copy: result.text || 'Add CLAUDE_API_KEY to generate broadcast copy.', meta: { mode: result.mode, model: result.model || null } });
  } catch (error) {
    res.json({ copy: `Claude error: ${error.message}`, meta: { mode: 'error-fallback' } });
  }
});

app.post('/api/broadcasts', requireAuth, (req, res) => {
  const { title, channel = 'Snapchat manual', message, targetMode = 'all_opted_in', selectedContactIds = [] } = req.body;
  if (!message) return res.status(400).json({ error: 'Message is required.' });

  const db = readDb();
  const userContacts = db.contacts.filter((contact) => contact.userId === req.session.userId);
  const selected = targetMode === 'selected'
    ? userContacts.filter((contact) => selectedContactIds.includes(contact.id))
    : userContacts.filter((contact) => contact.optIn);

  if (!selected.length) {
    return res.status(400).json({ error: 'No recipients found. Add contacts and mark them opted-in, or select specific contacts.' });
  }

  const broadcast = {
    id: uuidv4(),
    userId: req.session.userId,
    title: String(title || `Broadcast ${new Date().toLocaleDateString()}`).trim(),
    channel,
    message: String(message).trim(),
    targetMode,
    recipientIds: selected.map((contact) => contact.id),
    recipientCount: selected.length,
    status: 'manual_send_ready',
    mode: 'manual-or-approved-api-only',
    createdAt: new Date().toISOString(),
    sentAt: null
  };

  db.broadcasts.unshift(broadcast);
  writeDb(db);
  addAuditLog(req.session.userId, 'broadcast.draft_created', { broadcastId: broadcast.id, recipients: selected.length });
  res.status(201).json({ broadcast });
});

app.get('/api/broadcasts', requireAuth, (req, res) => {
  const db = readDb();
  const broadcasts = db.broadcasts
    .filter((item) => item.userId === req.session.userId)
    .map((broadcast) => ({
      ...broadcast,
      recipients: broadcast.recipientIds
        .map((id) => db.contacts.find((contact) => contact.id === id && contact.userId === req.session.userId))
        .filter(Boolean)
        .map((contact) => ({ id: contact.id, displayName: contact.displayName, snapUsername: contact.snapUsername, channel: contact.channel }))
    }));
  res.json({ broadcasts });
});

app.patch('/api/broadcasts/:id', requireAuth, (req, res) => {
  const db = readDb();
  const broadcast = db.broadcasts.find((item) => item.id === req.params.id && item.userId === req.session.userId);
  if (!broadcast) return res.status(404).json({ error: 'Broadcast not found.' });
  ['title', 'message', 'status'].forEach((key) => {
    if (typeof req.body[key] !== 'undefined') broadcast[key] = String(req.body[key]).trim();
  });
  if (req.body.status === 'sent_manually') broadcast.sentAt = new Date().toISOString();
  broadcast.updatedAt = new Date().toISOString();
  writeDb(db);
  addAuditLog(req.session.userId, 'broadcast.updated', { broadcastId: broadcast.id, status: broadcast.status });
  res.json({ broadcast });
});

app.delete('/api/broadcasts/:id', requireAuth, (req, res) => {
  const db = readDb();
  const before = db.broadcasts.length;
  db.broadcasts = db.broadcasts.filter((item) => !(item.id === req.params.id && item.userId === req.session.userId));
  if (db.broadcasts.length === before) return res.status(404).json({ error: 'Broadcast not found.' });
  writeDb(db);
  addAuditLog(req.session.userId, 'broadcast.deleted', { broadcastId: req.params.id });
  res.json({ ok: true });
});

app.post('/api/ai/suggest-reply', requireAuth, async (req, res) => {
  const { message, sender = '@user', context = '', goal = 'turn into a warm lead without sounding like a bot' } = req.body;
  if (!message) return res.status(400).json({ error: 'Message is required.' });

  const db = readDb();
  const settings = getBrandSettings(db, req.session.userId);
  const prompt = `
Brand settings:
- Brand: ${settings.brandName}
- Product/offer: ${settings.product}
- Audience: ${settings.audience}
- Tone: ${settings.tone}
- Language: ${settings.language}
- CTA: ${settings.cta}
- Website: ${settings.website || 'not provided'}
- WhatsApp: ${settings.whatsapp || 'not provided'}

Incoming Snapchat message from ${sender}:
"${message}"

Extra context: ${context || 'none'}
Goal: ${goal}

Write 3 short reply options. Make them natural for Snapchat, direct, not too formal, and not spammy.
Return:
Option 1:
Option 2:
Option 3:
Best follow-up question:
`;

  try {
    const result = await callClaude({
      system: 'You write high-converting but honest Snapchat replies for a brand. Never pretend to have sent anything automatically. Keep replies short and human.',
      prompt,
      maxTokens: 550,
      temperature: 0.8
    });
    const suggestion = result.text || fallbackReply(message, settings);
    addAuditLog(req.session.userId, 'claude.reply_generated', { mode: result.mode });
    res.json({ suggestion, meta: { mode: result.mode, model: result.model || null, goal } });
  } catch (error) {
    res.json({ suggestion: fallbackReply(message, settings), meta: { mode: 'template-fallback', error: error.message } });
  }
});

app.post('/api/ai/caption', requireAuth, async (req, res) => {
  const { product, vibe, platform = 'Snapchat Story', language } = req.body;
  const db = readDb();
  const settings = getBrandSettings(db, req.session.userId);
  const finalProduct = product || settings.product || 'your product';
  const finalLanguage = language || settings.language || 'Dutch';
  const finalVibe = vibe || settings.tone || 'street, premium, bold';

  const prompt = `
Create high-performing Snapchat copy for:
Brand: ${settings.brandName}
Product/offer: ${finalProduct}
Platform placement: ${platform}
Audience: ${settings.audience}
Vibe: ${finalVibe}
Language: ${finalLanguage}
CTA: ${settings.cta}

Return:
1) Main caption under 160 characters
2) 5 alternative captions
3) 3 story text overlays
4) 3 hooks for first 2 seconds of a video
`;

  try {
    const result = await callClaude({
      system: 'You are a Snapchat growth copywriter. Keep copy short, punchy, compliant, and human.',
      prompt,
      maxTokens: 700,
      temperature: 0.85
    });
    const caption = result.text || fallbackCaption(finalProduct, settings);
    addAuditLog(req.session.userId, 'claude.caption_generated', { mode: result.mode });
    res.json({ caption, alternatives: [], vibe: finalVibe, meta: { mode: result.mode, model: result.model || null } });
  } catch (error) {
    res.json({ caption: fallbackCaption(finalProduct, settings), alternatives: [], vibe: finalVibe, meta: { mode: 'template-fallback', error: error.message } });
  }
});

app.post('/api/ai/optimize-profile', requireAuth, async (req, res) => {
  const { username, currentBio, niche, currentStats, goal, competitors, notes } = req.body;
  const db = readDb();
  const settings = getBrandSettings(db, req.session.userId);

  const prompt = `
Analyze and optimize this Snapchat Public Profile / account for growth and sales.

Brand: ${settings.brandName}
Product/offer: ${settings.product}
Audience: ${settings.audience}
Tone: ${settings.tone}
Language: ${settings.language}
CTA: ${settings.cta}
Website: ${settings.website || 'not provided'}
WhatsApp: ${settings.whatsapp || 'not provided'}

Snapchat username: ${username || 'not provided'}
Current bio: ${currentBio || 'not provided'}
Niche: ${niche || settings.product}
Current stats: ${currentStats || 'not provided'}
Goal: ${goal || 'more leads and sales'}
Competitors/examples: ${competitors || 'not provided'}
Notes: ${notes || 'none'}

Return a practical optimization plan with:
- Best username/display name direction
- 5 bio rewrites
- Profile CTA
- 6 content pillars
- 14-day posting plan
- Daily story sequence
- Best lead funnel from Snapchat to WhatsApp/site
- What to track every day
- 10 fast improvements
- Ad funnel recommendation with budget levels
`;

  try {
    const result = await callClaude({
      system: 'You are a practical Snapchat growth strategist for ecommerce, coaching, and local brands. Give direct action steps, not theory.',
      prompt,
      maxTokens: 1600,
      temperature: 0.75
    });
    const optimization = {
      id: uuidv4(),
      userId: req.session.userId,
      username: username || '',
      niche: niche || settings.product,
      goal: goal || 'more leads and sales',
      result: result.text || 'Claude is not configured yet. Add CLAUDE_API_KEY to generate a full optimization plan.',
      mode: result.mode,
      model: result.model || null,
      createdAt: new Date().toISOString()
    };
    db.optimizations.unshift(optimization);
    db.optimizations = db.optimizations.slice(0, 50);
    writeDb(db);
    addAuditLog(req.session.userId, 'claude.profile_optimized', { mode: result.mode });
    res.status(201).json({ optimization });
  } catch (error) {
    const optimization = {
      id: uuidv4(),
      userId: req.session.userId,
      username: username || '',
      niche: niche || settings.product,
      goal: goal || 'more leads and sales',
      result: `Claude error: ${error.message}\n\nTemporary checklist:\n1. Add a clear bio with offer + CTA.\n2. Post 5-10 story frames per day.\n3. Push warm viewers to WhatsApp.\n4. Test 3 content angles: proof, product demo, lifestyle.\n5. Track replies, screenshots, profile views, link clicks daily.`,
      mode: 'error-fallback',
      model: null,
      createdAt: new Date().toISOString()
    };
    db.optimizations.unshift(optimization);
    writeDb(db);
    res.status(201).json({ optimization });
  }
});

app.get('/api/optimizations', requireAuth, (req, res) => {
  const db = readDb();
  res.json({ optimizations: db.optimizations.filter((item) => item.userId === req.session.userId) });
});

app.post('/api/ai/ad-copy', requireAuth, async (req, res) => {
  const db = readDb();
  const settings = getBrandSettings(db, req.session.userId);
  const { objective = 'leads', offer, audience, budget, landingUrl } = req.body;
  const prompt = `
Create Snapchat ad copy for:
Brand: ${settings.brandName}
Offer: ${offer || settings.product}
Objective: ${objective}
Audience: ${audience || settings.audience}
Daily budget: ${budget || 'not provided'}
Landing URL: ${landingUrl || settings.website || 'not provided'}
Tone: ${settings.tone}
Language: ${settings.language}
CTA: ${settings.cta}

Return:
- 5 headlines
- 5 primary texts
- 5 CTAs
- 3 creative ideas for 9:16 video
- 3 testing angles
- Compliance notes to check before launch
`;

  try {
    const result = await callClaude({
      system: 'You are a Snapchat ad strategist. Generate practical direct-response ad copy and test angles. Do not make false claims.',
      prompt,
      maxTokens: 900,
      temperature: 0.8
    });
    addAuditLog(req.session.userId, 'claude.ad_copy_generated', { mode: result.mode });
    res.json({ copy: result.text || 'Add CLAUDE_API_KEY to generate ad copy.', meta: { mode: result.mode, model: result.model || null } });
  } catch (error) {
    res.json({ copy: `Claude error: ${error.message}`, meta: { mode: 'error-fallback' } });
  }
});

app.post('/api/ads/draft', requireAuth, (req, res) => {
  const { name, objective, dailyBudget, startDate, endDate, audience, landingUrl, creativeText, mediaId } = req.body;
  if (!name || !objective || !dailyBudget) return res.status(400).json({ error: 'Campaign name, objective, and daily budget are required.' });

  const db = readDb();
  const media = mediaId ? db.media.find((m) => m.id === mediaId && m.userId === req.session.userId) : null;
  if (mediaId && !media) return res.status(404).json({ error: 'Media file not found.' });

  const campaign = {
    id: uuidv4(),
    userId: req.session.userId,
    name: String(name).trim(),
    objective,
    dailyBudget: Number(dailyBudget),
    startDate: startDate || null,
    endDate: endDate || null,
    audience: audience || '',
    landingUrl: landingUrl || '',
    creativeText: creativeText || '',
    mediaId: media ? media.id : null,
    status: 'draft',
    mode: 'official-snap-ads-api-ready',
    createdAt: new Date().toISOString()
  };
  db.adCampaigns.unshift(campaign);
  writeDb(db);
  addAuditLog(req.session.userId, 'ads.draft_created', { campaignId: campaign.id });
  res.status(201).json({ campaign });
});

app.get('/api/ads/campaigns', requireAuth, (req, res) => {
  const db = readDb();
  const campaigns = db.adCampaigns
    .filter((campaign) => campaign.userId === req.session.userId)
    .map((campaign) => ({ ...campaign, media: campaign.mediaId ? db.media.find((m) => m.id === campaign.mediaId) || null : null }));
  res.json({ campaigns });
});

app.patch('/api/ads/campaigns/:id', requireAuth, (req, res) => {
  const db = readDb();
  const campaign = db.adCampaigns.find((item) => item.id === req.params.id && item.userId === req.session.userId);
  if (!campaign) return res.status(404).json({ error: 'Campaign not found.' });
  ['name', 'objective', 'dailyBudget', 'startDate', 'endDate', 'audience', 'landingUrl', 'creativeText', 'status'].forEach((key) => {
    if (typeof req.body[key] !== 'undefined') campaign[key] = req.body[key];
  });
  campaign.updatedAt = new Date().toISOString();
  writeDb(db);
  addAuditLog(req.session.userId, 'ads.draft_updated', { campaignId: campaign.id });
  res.json({ campaign });
});

app.delete('/api/ads/campaigns/:id', requireAuth, (req, res) => {
  const db = readDb();
  const before = db.adCampaigns.length;
  db.adCampaigns = db.adCampaigns.filter((item) => !(item.id === req.params.id && item.userId === req.session.userId));
  if (before === db.adCampaigns.length) return res.status(404).json({ error: 'Campaign not found.' });
  writeDb(db);
  addAuditLog(req.session.userId, 'ads.draft_deleted', { campaignId: req.params.id });
  res.json({ ok: true });
});

app.get('/api/snapchat/status', requireAuth, (req, res) => {
  const db = readDb();
  const connection = db.snapConnections.find((c) => c.userId === req.session.userId);
  res.json({
    connected: Boolean(connection),
    mode: 'official-api-only',
    claudeConfigured: hasClaudeKey(),
    snapAdsConfigured: hasSnapAdsConfig(),
    connection: connection ? { id: connection.id, profileName: connection.profileName, createdAt: connection.createdAt } : null,
    canConnectNow: Boolean(process.env.SNAP_CLIENT_ID && process.env.SNAP_CLIENT_SECRET)
  });
});

app.post('/api/snapchat/mock-connect', requireAuth, (req, res) => {
  const { profileName = 'Snap Public Profile' } = req.body;
  const db = readDb();
  db.snapConnections = db.snapConnections.filter((c) => c.userId !== req.session.userId);
  const connection = {
    id: uuidv4(),
    userId: req.session.userId,
    profileName,
    accessTokenEncrypted: 'replace-with-encrypted-oauth-token',
    refreshTokenEncrypted: 'replace-with-encrypted-refresh-token',
    createdAt: new Date().toISOString()
  };
  db.snapConnections.push(connection);
  writeDb(db);
  addAuditLog(req.session.userId, 'snapchat.mock_connected');
  res.json({ connected: true, connection: { id: connection.id, profileName: connection.profileName } });
});

app.get('/api/audit-logs', requireAuth, (req, res) => {
  const db = readDb();
  res.json({ logs: db.auditLogs.filter((l) => l.userId === req.session.userId).slice(0, 80) });
});

async function postToSnapchat(_post, _media) {
  // Replace with official Snapchat Public Profile API calls after allowlisting.
  // Never automate personal/private account login or scrape Snapchat DMs.
  return { ok: false, reason: 'Snapchat official Public Profile API connector is not configured yet.' };
}

setInterval(async () => {
  const db = readDb();
  const now = new Date();
  let changed = false;

  for (const post of db.posts) {
    if (post.status !== 'scheduled') continue;
    if (new Date(post.scheduledAt) > now) continue;

    const media = post.mediaId ? db.media.find((m) => m.id === post.mediaId) : null;
    if (post.platform === 'snapchat') {
      const result = await postToSnapchat(post, media);
      if (result.ok) {
        post.status = 'posted';
        post.postedAt = new Date().toISOString();
        post.lastError = null;
      } else {
        post.status = 'needs_review';
        post.lastError = result.reason;
      }
    } else {
      post.status = 'posted';
      post.postedAt = new Date().toISOString();
      post.lastError = null;
    }
    changed = true;
  }

  if (changed) writeDb(db);
}, 30 * 1000);

app.get('*', (req, res) => {
  if (req.path.startsWith('/dashboard')) return res.sendFile(path.join(__dirname, 'public', 'dashboard.html'));
  return res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(400).json({ error: err.message || 'Something went wrong.' });
});

ensureDataFile();
app.listen(PORT, () => {
  console.log(`Snap Dashboard running on http://localhost:${PORT}`);
});
