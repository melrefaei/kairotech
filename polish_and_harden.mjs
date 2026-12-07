#!/usr/bin/env node
/**
 * KairoTech — One-Run Visual Polish, Security Hardening & Bug-Fix Script
 *
 * Usage (from your local kairotech repo root in PowerShell / Terminal):
 *   node polish-and-harden.mjs
 *   node polish-and-harden.mjs --dry-run
 *   node polish-and-harden.mjs --frontend-url=https://kairotech.vercel.app
 *
 * Features:
 *   - Idempotent: safe to re-run; skips anything already patched.
 *   - Safe backups: saves untouched originals inside .kt-backups/<timestamp>/
 *     and adds .kt-backups/ to .gitignore automatically.
 *   - Auto syntax verification: runs `node --check` on every patched backend
 *     .js file and auto-restores from backup if a syntax issue ever appears.
 *   - Zero external dependencies (Node.js 18+ built-ins only).
 */

import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';

// ---------------------------------------------------------------------------
// CLI flags
// ---------------------------------------------------------------------------
const args = process.argv.slice(2);
const DRY_RUN = args.includes('--dry-run');
const frontendUrlArg = args.find((a) => a.startsWith('--frontend-url='));
const NEW_FRONTEND_URL = frontendUrlArg
  ? frontendUrlArg.slice('--frontend-url='.length).trim().replace(/\/+$/, '')
  : '';

if (NEW_FRONTEND_URL && !/^https?:\/\/[^\s/$.?#].[^\s]*$/i.test(NEW_FRONTEND_URL)) {
  console.error(
    `[Error] Invalid --frontend-url value: "${NEW_FRONTEND_URL}". Expected e.g. https://kairotech.vercel.app`
  );
  process.exit(1);
}

// ---------------------------------------------------------------------------
// Sanity check: must run from repo root
// ---------------------------------------------------------------------------
if (
  !fs.existsSync('package.json') ||
  !fs.existsSync('backend') ||
  !fs.existsSync('frontend/src')
) {
  console.error(
    '[Error] Run this script from the root kairotech folder (where package.json, backend/, and frontend/ live).'
  );
  process.exit(1);
}

// ---------------------------------------------------------------------------
// Reporting & safe file helpers
// ---------------------------------------------------------------------------
const results = [];
const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const backupRoot = path.join('.kt-backups', stamp);
const backedUp = new Set();

function record(status, file, detail) {
  results.push({ status, file, detail });
}

function detectEol(text) {
  return text.includes('\r\n') ? '\r\n' : '\n';
}

function normalizeLf(text) {
  return text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
}

function applyEol(text, eol) {
  return eol === '\r\n' ? text.replace(/\n/g, '\r\n') : text;
}

function backupFile(filePath) {
  if (DRY_RUN || backedUp.has(filePath) || !fs.existsSync(filePath)) return;
  const dest = path.join(backupRoot, filePath);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(filePath, dest);
  backedUp.add(filePath);
}

function restoreFile(filePath) {
  const src = path.join(backupRoot, filePath);
  if (fs.existsSync(src)) {
    fs.copyFileSync(src, filePath);
  }
}

function ensureGitignoreBackupDir() {
  const giPath = '.gitignore';
  if (!fs.existsSync(giPath)) return;
  const raw = fs.readFileSync(giPath, 'utf8');
  if (raw.split(/\r?\n/).some((line) => line.trim() === '.kt-backups/' || line.trim() === '.kt-backups')) {
    return;
  }
  if (!DRY_RUN) {
    const eol = detectEol(raw);
    const suffix = raw.endsWith('\n') ? '' : eol;
    fs.writeFileSync(giPath, `${raw}${suffix}.kt-backups/${eol}`, 'utf8');
  }
  record(DRY_RUN ? 'WOULD UPDATE' : 'UPDATED', '.gitignore', 'Added .kt-backups/ to ignore list');
}

/**
 * Safely reads, transforms, writes (utf8 without BOM), and syntax-checks
 * backend JS files. Automatically rolls back if `node --check` fails.
 */
function patchFile(filePath, { checkJs = false } = {}, transformFn) {
  if (!fs.existsSync(filePath)) {
    record('SKIPPED', filePath, 'File not found');
    return;
  }
  const originalRaw = fs.readFileSync(filePath, 'utf8');
  const eol = detectEol(originalRaw);
  const originalLf = normalizeLf(originalRaw);

  const notes = [];
  const nextLf = transformFn(originalLf, notes);

  if (nextLf === originalLf) {
    if (notes.length === 0) {
      record('ALREADY OK', filePath, 'No changes needed');
    } else {
      for (const n of notes) record(n.status, filePath, n.detail);
    }
    return;
  }

  if (DRY_RUN) {
    for (const n of notes) record(n.status === 'UPDATED' ? 'WOULD UPDATE' : n.status, filePath, n.detail);
    if (!notes.some((n) => n.status === 'UPDATED')) {
      record('WOULD UPDATE', filePath, 'Pending edits');
    }
    return;
  }

  backupFile(filePath);
  fs.writeFileSync(filePath, applyEol(nextLf, eol), 'utf8');

  if (checkJs) {
    try {
      execFileSync(process.execPath, ['--check', filePath], { stdio: 'pipe' });
    } catch (err) {
      restoreFile(filePath);
      const stderr = err.stderr ? String(err.stderr).trim().split('\n').slice(0, 3).join(' | ') : err.message;
      record('MANUAL CHECK', filePath, `Rolled back after syntax check failed: ${stderr}`);
      return;
    }
  }

  for (const n of notes) record(n.status, filePath, n.detail);
}

/**
 * Finds the matching closing brace index for an opening `{` at `openIdx`,
 * skipping strings, template literals, and comments.
 */
function findMatchingBrace(src, openIdx) {
  let depth = 0;
  let i = openIdx;
  while (i < src.length) {
    const ch = src[i];
    const next = src[i + 1];
    // Line comment
    if (ch === '/' && next === '/') {
      i = src.indexOf('\n', i + 2);
      if (i === -1) return -1;
      i++;
      continue;
    }
    // Block comment
    if (ch === '/' && next === '*') {
      const end = src.indexOf('*/', i + 2);
      if (end === -1) return -1;
      i = end + 2;
      continue;
    }
    // Single / double quoted string
    if (ch === "'" || ch === '"') {
      i++;
      while (i < src.length) {
        if (src[i] === '\\') {
          i += 2;
          continue;
        }
        if (src[i] === ch) break;
        i++;
      }
      i++;
      continue;
    }
    // Template literal (simple scan handling ${...} nesting via depth)
    if (ch === '`') {
      i++;
      while (i < src.length) {
        if (src[i] === '\\') {
          i += 2;
          continue;
        }
        if (src[i] === '$' && src[i + 1] === '{') {
          const innerEnd = findMatchingBrace(src, i + 1);
          if (innerEnd === -1) return -1;
          i = innerEnd + 1;
          continue;
        }
        if (src[i] === '`') break;
        i++;
      }
      i++;
      continue;
    }
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return i;
    }
    i++;
  }
  return -1;
}

/**
 * Transforms only the body of a named controller function:
 * `const <fnName> = asyncHandler(async (req, res) => { ... });`
 */
function patchNamedHandler(src, fnName, fnTransform) {
  const re = new RegExp(`const\\s+${fnName}\\s*=\\s*(?:asyncHandler\\s*\\(\\s*)?async\\s*\\([^)]*\\)\\s*=>\\s*\\{`);
  const match = re.exec(src);
  if (!match) return { src, found: false, changed: false };
  const openIdx = match.index + match[0].length - 1;
  const closeIdx = findMatchingBrace(src, openIdx);
  if (closeIdx === -1) return { src, found: false, changed: false };

  const body = src.slice(openIdx, closeIdx + 1);
  const nextBody = fnTransform(body);
  if (nextBody === body) return { src, found: true, changed: false };

  return {
    src: src.slice(0, openIdx) + nextBody + src.slice(closeIdx + 1),
    found: true,
    changed: true,
  };
}

// ---------------------------------------------------------------------------
// 1. package.json — remove leftover ProShop name & author
// ---------------------------------------------------------------------------
patchFile('package.json', {}, (src, notes) => {
  let pkg;
  try {
    pkg = JSON.parse(src);
  } catch (err) {
    notes.push({ status: 'MANUAL CHECK', detail: `Invalid JSON: ${err.message}` });
    return src;
  }

  let changed = false;
  if (!pkg.name || /^proshop/i.test(pkg.name)) {
    const oldName = pkg.name;
    pkg.name = 'kairotech';
    changed = true;
    notes.push({ status: 'UPDATED', detail: `name: "${oldName}" -> "kairotech"` });
  } else {
    notes.push({ status: 'ALREADY OK', detail: `name is already "${pkg.name}"` });
  }

  if (!pkg.author || /traversy/i.test(String(pkg.author))) {
    const oldAuthor = pkg.author;
    pkg.author = 'Mohamed Elrefaei';
    changed = true;
    notes.push({ status: 'UPDATED', detail: `author: "${oldAuthor}" -> "Mohamed Elrefaei"` });
  } else {
    notes.push({ status: 'ALREADY OK', detail: `author is already "${pkg.author}"` });
  }

  if (pkg.dependencies?.multer && /^[\^~]?1\./.test(pkg.dependencies.multer)) {
    notes.push({
      status: 'INFO',
      detail: `multer is ${pkg.dependencies.multer} (upgrade to 2.x later after checking uploads)`,
    });
  }

  return changed ? `${JSON.stringify(pkg, null, 2)}\n` : src;
});

// ---------------------------------------------------------------------------
// 2. Root server.js — clarify Vercel serverless entrypoint
// ---------------------------------------------------------------------------
patchFile('server.js', { checkJs: true }, (src, notes) => {
  const marker = 'Vercel serverless entrypoint';
  if (src.includes(marker)) {
    notes.push({ status: 'ALREADY OK', detail: 'Entrypoint comment already present' });
    return src;
  }
  notes.push({ status: 'UPDATED', detail: 'Added clarifying comment for Vercel serverless entrypoint' });
  return `// Vercel serverless entrypoint (npm start runs backend/server.js directly).\n${src}`;
});

// ---------------------------------------------------------------------------
// 3. Zero-dependency IP rate limiter middleware for auth routes
// ---------------------------------------------------------------------------
const rateLimitPath = 'backend/middleware/rateLimitMiddleware.js';
const rateLimitCode = `/**
 * Lightweight zero-dependency sliding-window rate limiter for auth endpoints.
 * Note: On multi-instance serverless hosting (Vercel), this limits bursts per
 * warm container. For strict global limits across regions, back with Redis/Upstash.
 */
const createRateLimiter = ({
  windowMs = 15 * 60 * 1000,
  max = 20,
  message = 'Too many requests. Please try again later.',
} = {}) => {
  const hits = new Map();

  return (req, res, next) => {
    const now = Date.now();
    const forwarded = req.headers['x-forwarded-for'];
    const ip =
      (typeof forwarded === 'string' ? forwarded.split(',')[0].trim() : '') ||
      req.ip ||
      req.socket?.remoteAddress ||
      'unknown';

    // Lazy cleanup to keep memory bounded without keeping timers alive in serverless
    if (hits.size > 5000) {
      for (const [key, entry] of hits.entries()) {
        if (entry.resetAt <= now) hits.delete(key);
      }
    }

    const record = hits.get(ip);
    if (!record || record.resetAt <= now) {
      hits.set(ip, { count: 1, resetAt: now + windowMs });
      return next();
    }

    record.count += 1;
    if (record.count > max) {
      const retryAfterSec = Math.max(1, Math.ceil((record.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      return res.status(429).json({ message });
    }

    return next();
  };
};

export const authRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 20,
  message: 'Too many authentication attempts. Please try again in 15 minutes.',
});

export default createRateLimiter;
`;

if (!fs.existsSync(rateLimitPath)) {
  if (DRY_RUN) {
    record('WOULD UPDATE', rateLimitPath, 'Create zero-dependency auth rate limiter');
  } else {
    fs.mkdirSync(path.dirname(rateLimitPath), { recursive: true });
    fs.writeFileSync(rateLimitPath, rateLimitCode, 'utf8');
    execFileSync(process.execPath, ['--check', rateLimitPath], { stdio: 'pipe' });
    record('UPDATED', rateLimitPath, 'Created zero-dependency auth rate limiter');
  }
} else {
  record('ALREADY OK', rateLimitPath, 'Rate limiter middleware already exists');
}

// ---------------------------------------------------------------------------
// 4. backend/server.js — security headers, auth rate limiting, optional CORS URL
// ---------------------------------------------------------------------------
patchFile('backend/server.js', { checkJs: true }, (src, notes) => {
  let out = src;

  // Import authRateLimiter
  if (!out.includes('rateLimitMiddleware.js')) {
    const userRouteImport = /import\s+userRoutes\s+from\s+['"][^'"]+['"];?/;
    if (userRouteImport.test(out)) {
      out = out.replace(
        userRouteImport,
        (m) => `${m}\nimport { authRateLimiter } from './middleware/rateLimitMiddleware.js';`
      );
      notes.push({ status: 'UPDATED', detail: 'Imported authRateLimiter middleware' });
    } else {
      notes.push({ status: 'MANUAL CHECK', detail: 'Could not locate userRoutes import to attach authRateLimiter' });
    }
  } else {
    notes.push({ status: 'ALREADY OK', detail: 'authRateLimiter import already present' });
  }

  // Add security response headers (zero-dependency Helmet essentials)
  if (!out.includes('KairoTech security headers')) {
    const appInit = /const\s+app\s*=\s*express\(\s*\);?/;
    if (appInit.test(out)) {
      const headersBlock = [
        'const app = express();',
        '',
        '// KairoTech security headers',
        "app.disable('x-powered-by');",
        'app.set(\'trust proxy\', 1);',
        'app.use((req, res, next) => {',
        "  res.setHeader('X-Content-Type-Options', 'nosniff');",
        "  res.setHeader('X-Frame-Options', 'DENY');",
        "  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');",
        "  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');",
        "  if (process.env.NODE_ENV === 'production') {",
        "    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');",
        '  }',
        '  next();',
        '});',
      ].join('\n');
      out = out.replace(appInit, headersBlock);
      notes.push({ status: 'UPDATED', detail: 'Added security headers & disabled x-powered-by' });
    } else {
      notes.push({ status: 'MANUAL CHECK', detail: 'Could not locate `const app = express()` for security headers' });
    }
  } else {
    notes.push({ status: 'ALREADY OK', detail: 'Security headers already present' });
  }

  // Mount rate limiter on login & register POST endpoints
  if (out.includes('rateLimitMiddleware.js') && !out.includes("app.post('/api/users/auth', authRateLimiter)")) {
    const mountUsers = /app\.use\(\s*['"]\/api\/users['"]\s*,\s*userRoutes\s*\);?/;
    if (mountUsers.test(out)) {
      out = out.replace(
        mountUsers,
        (m) =>
          `app.post('/api/users/auth', authRateLimiter);\napp.post('/api/users', authRateLimiter);\n${m}`
      );
      notes.push({ status: 'UPDATED', detail: 'Rate-limited POST /api/users/auth and POST /api/users' });
    } else {
      notes.push({ status: 'MANUAL CHECK', detail: 'Could not locate app.use(\'/api/users\', userRoutes)' });
    }
  } else if (out.includes("app.post('/api/users/auth', authRateLimiter)")) {
    notes.push({ status: 'ALREADY OK', detail: 'Auth rate limiting already mounted' });
  }

  // Optional CORS domain swap via --frontend-url=https://...
  if (NEW_FRONTEND_URL) {
    if (out.includes('https://proshop-kohl.vercel.app')) {
      out = out.replace(/https:\/\/proshop-kohl\.vercel\.app/g, NEW_FRONTEND_URL);
      notes.push({
        status: 'UPDATED',
        detail: `Replaced proshop-kohl.vercel.app with ${NEW_FRONTEND_URL} in CORS allowlist`,
      });
    } else if (out.includes(NEW_FRONTEND_URL)) {
      notes.push({ status: 'ALREADY OK', detail: `CORS allowlist already contains ${NEW_FRONTEND_URL}` });
    } else {
      notes.push({
        status: 'MANUAL CHECK',
        detail: `Could not find proshop-kohl.vercel.app in backend/server.js — confirm ${NEW_FRONTEND_URL} is in allowedOrigins or FRONTEND_URL env var`,
      });
    }
  }

  return out;
});

// ---------------------------------------------------------------------------
// 5. backend/controllers/userController.js
// ---------------------------------------------------------------------------
patchFile('backend/controllers/userController.js', { checkJs: true }, (src, notes) => {
  let out = src;

  // 5a. authUser: NoSQL type guard on email/password
  const authRes = patchNamedHandler(out, 'authUser', (body) => {
    if (body.includes("typeof email !== 'string'")) return body;
    const anchor = /const\s*\{\s*email\s*,\s*password\s*\}\s*=\s*req\.body\s*;/;
    if (!anchor.test(body)) return body;
    return body
      .replace(
        anchor,
        `const { email, password } = req.body;\n\n  if (typeof email !== 'string' || typeof password !== 'string') {\n    res.status(400);\n    throw new Error('Please provide a valid email and password');\n  }`
      )
      .replace(/User\.findOne\(\{\s*email\s*\}\)/, 'User.findOne({ email: email.trim() })');
  });
  out = authRes.src;
  if (authRes.changed) {
    notes.push({ status: 'UPDATED', detail: 'authUser: added string type guard against NoSQL injection' });
  } else if (authRes.found && out.includes("typeof email !== 'string'")) {
    notes.push({ status: 'ALREADY OK', detail: 'authUser: type guard already present' });
  } else {
    notes.push({ status: 'MANUAL CHECK', detail: 'authUser: pattern did not match; verify string type guard' });
  }

  // 5b. registerUser: type guard + password >= 6 chars
  const regRes = patchNamedHandler(out, 'registerUser', (body) => {
    if (body.includes('password.length < 6')) return body;
    const anchor = /const\s*\{\s*name\s*,\s*email\s*,\s*password\s*\}\s*=\s*req\.body\s*;/;
    if (!anchor.test(body)) return body;
    const guard = [
      'const { name, email, password } = req.body;',
      '',
      '  if (',
      "    typeof name !== 'string' ||",
      '    !name.trim() ||',
      "    typeof email !== 'string' ||",
      '    !email.trim() ||',
      "    typeof password !== 'string'",
      '  ) {',
      '    res.status(400);',
      "    throw new Error('Please provide valid name, email, and password');",
      '  }',
      '',
      '  if (password.length < 6) {',
      '    res.status(400);',
      "    throw new Error('Password must be at least 6 characters');",
      '  }',
    ].join('\n');
    return body
      .replace(anchor, guard)
      .replace(/User\.findOne\(\{\s*email\s*\}\)/, 'User.findOne({ email: email.trim() })');
  });
  out = regRes.src;
  if (regRes.changed) {
    notes.push({ status: 'UPDATED', detail: 'registerUser: added type guards & 6-character password check' });
  } else if (regRes.found) {
    notes.push({ status: 'ALREADY OK', detail: 'registerUser: validation already present' });
  } else {
    notes.push({ status: 'MANUAL CHECK', detail: 'registerUser: pattern did not match' });
  }

  // 5c. updateUserProfile: duplicate email check (HTTP 400) + password length check
  const profRes = patchNamedHandler(out, 'updateUserProfile', (body) => {
    let next = body;
    if (!next.includes('Email address is already in use')) {
      const emailAssign = /user\.email\s*=\s*req\.body\.email\s*\|\|\s*user\.email\s*;/;
      if (emailAssign.test(next)) {
        const safeEmailBlock = [
          'if (req.body.email !== undefined) {',
          "      if (typeof req.body.email !== 'string' || !req.body.email.trim()) {",
          '        res.status(400);',
          "        throw new Error('Please provide a valid email address');",
          '      }',
          '      const nextEmail = req.body.email.trim();',
          '      if (nextEmail.toLowerCase() !== user.email.toLowerCase()) {',
          '        const emailTaken = await User.findOne({ email: nextEmail });',
          '        if (emailTaken && emailTaken._id.toString() !== user._id.toString()) {',
          '          res.status(400);',
          "          throw new Error('Email address is already in use');",
          '        }',
          '      }',
          '      user.email = nextEmail;',
          '    }',
        ].join('\n');
        next = next.replace(emailAssign, safeEmailBlock);
      }
    }
    if (!next.includes('Password must be at least 6 characters')) {
      const pwBlock = /if\s*\(\s*req\.body\.password\s*\)\s*\{\s*user\.password\s*=\s*req\.body\.password\s*;\s*\}/;
      if (pwBlock.test(next)) {
        next = next.replace(
          pwBlock,
          [
            'if (req.body.password) {',
            "      if (typeof req.body.password !== 'string' || req.body.password.length < 6) {",
            '        res.status(400);',
            "        throw new Error('Password must be at least 6 characters');",
            '      }',
            '      user.password = req.body.password;',
            '    }',
          ].join('\n')
        );
      }
    }
    return next;
  });
  out = profRes.src;
  if (profRes.changed) {
    notes.push({ status: 'UPDATED', detail: 'updateUserProfile: added duplicate email (400) & password checks' });
  } else if (profRes.found && out.includes('Email address is already in use')) {
    notes.push({ status: 'ALREADY OK', detail: 'updateUserProfile: checks already present' });
  } else {
    notes.push({ status: 'MANUAL CHECK', detail: 'updateUserProfile: pattern did not match' });
  }

  // 5d. updateUser: safe isAdmin coercion (do not strip admin on omitted field or turn "false" into true)
  const updRes = patchNamedHandler(out, 'updateUser', (body) => {
    if (body.includes("typeof req.body.isAdmin === 'boolean'")) return body;
    const boolLine = /user\.isAdmin\s*=\s*Boolean\(\s*req\.body\.isAdmin\s*\)\s*;/;
    if (!boolLine.test(body)) return body;
    const safeBool = [
      "if (typeof req.body.isAdmin === 'boolean') {",
      '      user.isAdmin = req.body.isAdmin;',
      "    } else if (req.body.isAdmin === 'true' || req.body.isAdmin === 'false') {",
      "      user.isAdmin = req.body.isAdmin === 'true';",
      '    }',
    ].join('\n');
    return body.replace(boolLine, safeBool);
  });
  out = updRes.src;
  if (updRes.changed) {
    notes.push({ status: 'UPDATED', detail: 'updateUser: fixed isAdmin Boolean() coercion bug' });
  } else if (updRes.found && out.includes("typeof req.body.isAdmin === 'boolean'")) {
    notes.push({ status: 'ALREADY OK', detail: 'updateUser: safe isAdmin handling already present' });
  } else {
    notes.push({ status: 'MANUAL CHECK', detail: 'updateUser: could not find `Boolean(req.body.isAdmin)`' });
  }

  return out;
});

// ---------------------------------------------------------------------------
// 6. backend/controllers/productController.js
// ---------------------------------------------------------------------------
patchFile('backend/controllers/productController.js', { checkJs: true }, (src, notes) => {
  let out = src;

  // 6a. getProducts: clamp page >= 1, guard array keyword & non-string category
  const getRes = patchNamedHandler(out, 'getProducts', (body) => {
    let next = body;

    // Clamp page number >= 1
    if (!next.includes('Math.max(1,')) {
      next = next.replace(
        /const\s+page\s*=\s*Number\(\s*req\.query\.pageNumber\s*\)\s*\|\|\s*1\s*;/,
        'const page = Math.max(1, Math.floor(Number(req.query.pageNumber)) || 1);'
      );
    }

    // Guard req.query.keyword and req.query.category as primitive strings
    if (!next.includes("typeof req.query.keyword === 'string'")) {
      const pageLine = /const\s+page\s*=\s*[^;]+;/;
      if (pageLine.test(next)) {
        next = next.replace(
          pageLine,
          (m) =>
            `${m}\n  const safeKeyword = typeof req.query.keyword === 'string' ? req.query.keyword.trim() : '';\n  const safeCategory = typeof req.query.category === 'string' ? req.query.category.trim() : '';`
        );
        // Replace subsequent raw references inside getProducts ONLY after our two declarations
        const splitMarker = 'const safeCategory =';
        const markerPos = next.indexOf(splitMarker);
        const lineEnd = next.indexOf('\n', markerPos);
        const head = next.slice(0, lineEnd + 1);
        let tail = next.slice(lineEnd + 1);
        tail = tail.replace(/\breq\.query\.keyword\b/g, 'safeKeyword');
        tail = tail.replace(/\breq\.query\.category\b/g, 'safeCategory');
        next = head + tail;
      }
    }

    return next;
  });
  out = getRes.src;
  if (getRes.changed) {
    notes.push({
      status: 'UPDATED',
      detail: 'getProducts: clamped page >= 1 and guarded keyword/category as strings',
    });
  } else if (getRes.found && out.includes('Math.max(1,') && out.includes("typeof req.query.keyword === 'string'")) {
    notes.push({ status: 'ALREADY OK', detail: 'getProducts: page clamp & string guards already present' });
  } else {
    notes.push({ status: 'MANUAL CHECK', detail: 'getProducts: verify page clamp and string guards' });
  }

  // 6b. createProductReview: validate rating 1-5 and non-empty comment
  const revRes = patchNamedHandler(out, 'createProductReview', (body) => {
    if (body.includes('Rating must be a number between 1 and 5')) return body;
    const anchor = /const\s*\{\s*rating\s*,\s*comment\s*\}\s*=\s*req\.body\s*;/;
    if (!anchor.test(body)) return body;
    const guard = [
      'const { rating, comment } = req.body;',
      '',
      '  const numericRating = Number(rating);',
      '  if (!Number.isFinite(numericRating) || numericRating < 1 || numericRating > 5) {',
      '    res.status(400);',
      "    throw new Error('Rating must be a number between 1 and 5');",
      '  }',
      "  if (typeof comment !== 'string' || !comment.trim()) {",
      '    res.status(400);',
      "    throw new Error('Please provide a review comment');",
      '  }',
    ].join('\n');
    return body
      .replace(anchor, guard)
      .replace(/rating:\s*Number\(\s*rating\s*\)/, 'rating: numericRating')
      .replace(/\bcomment\s*,(\s*\n\s*user:)/, 'comment: comment.trim(),$1');
  });
  out = revRes.src;
  if (revRes.changed) {
    notes.push({
      status: 'UPDATED',
      detail: 'createProductReview: validated rating (1-5) and non-empty comment',
    });
  } else if (revRes.found && out.includes('Rating must be a number between 1 and 5')) {
    notes.push({ status: 'ALREADY OK', detail: 'createProductReview: validation already present' });
  } else {
    notes.push({ status: 'MANUAL CHECK', detail: 'createProductReview: pattern did not match' });
  }

  // 6c. getTopProducts: prefer in-stock items in the featured hero carousel
  const topRes = patchNamedHandler(out, 'getTopProducts', (body) => {
    if (body.includes('countInStock: { $gt: 0 }')) return body;
    const findLine = /const\s+products\s*=\s*await\s+Product\.find\(\{\s*\}\)\.sort\(\{\s*rating:\s*-1\s*\}\)\.limit\((\d+)\)\s*;/;
    if (!findLine.test(body)) return body;
    return body.replace(
      findLine,
      (_, limit) =>
        [
          `let products = await Product.find({ countInStock: { $gt: 0 } })`,
          `    .sort({ rating: -1 })`,
          `    .limit(${limit});`,
          `  if (products.length === 0) {`,
          `    products = await Product.find({}).sort({ rating: -1 }).limit(${limit});`,
          `  }`,
        ].join('\n')
    );
  });
  out = topRes.src;
  if (topRes.changed) {
    notes.push({ status: 'UPDATED', detail: 'getTopProducts: prefers in-stock products for hero carousel' });
  } else if (topRes.found && out.includes('countInStock: { $gt: 0 }')) {
    notes.push({ status: 'ALREADY OK', detail: 'getTopProducts: already filters in-stock items' });
  } else {
    notes.push({ status: 'MANUAL CHECK', detail: 'getTopProducts: custom query found; skipped auto-edit' });
  }

  return out;
});

// ---------------------------------------------------------------------------
// 7. backend/controllers/orderController.js
// ---------------------------------------------------------------------------
patchFile('backend/controllers/orderController.js', { checkJs: true }, (src, notes) => {
  let out = src;

  // 7a. Fix doc comment on updateOrderToDelivered (GET -> PUT)
  if (/\/\/\s*@route\s+GET\s+\/api\/orders\/:id\/deliver/.test(out)) {
    out = out.replace(
      /(\/\/\s*@route\s+)GET(\s+\/api\/orders\/:id\/deliver)/,
      '$1PUT$2'
    );
    notes.push({ status: 'UPDATED', detail: 'Fixed updateOrderToDelivered @route comment (GET -> PUT)' });
  }

  // 7b. addOrderItems: strict field picking (no ...itemFromClient spread), qty/stock check, atomic stock decrement
  const addRes = patchNamedHandler(out, 'addOrderItems', (body) => {
    let next = body;

    // Replace dbOrderItems mapping spreading ...itemFromClient
    if (next.includes('...itemFromClient') && next.includes('matchingItemFromDB')) {
      const mapRe = /const\s+dbOrderItems\s*=\s*orderItems\.map\(\s*\(\s*itemFromClient\s*\)\s*=>\s*\{[\s\S]*?\}\s*\)\s*;/;
      if (mapRe.test(next)) {
        const replacement = [
          'const dbOrderItems = orderItems.map((itemFromClient) => {',
          '      const productId = itemFromClient.product || itemFromClient._id;',
          '      const matchingItemFromDB = itemsFromDB.find(',
          '        (itemFromDB) => itemFromDB._id.toString() === String(productId)',
          '      );',
          '      if (!matchingItemFromDB) {',
          '        res.status(404);',
          "        throw new Error('One or more ordered products could not be found');",
          '      }',
          '      const qty = Number(itemFromClient.qty);',
          '      if (!Number.isInteger(qty) || qty < 1) {',
          '        res.status(400);',
          '        throw new Error(`Invalid quantity for ${matchingItemFromDB.name}`);',
          '      }',
          '      if (qty > matchingItemFromDB.countInStock) {',
          '        res.status(400);',
          '        throw new Error(`Insufficient stock for ${matchingItemFromDB.name}`);',
          '      }',
          '      return {',
          '        name: matchingItemFromDB.name,',
          '        qty,',
          '        image: matchingItemFromDB.image,',
          '        price: matchingItemFromDB.price,',
          '        product: matchingItemFromDB._id,',
          '      };',
          '    });',
        ].join('\n');
        next = next.replace(mapRe, replacement);
      }
    }

    // Also make sure itemsFromDB query supports item.product or item._id
    next = next.replace(
      /orderItems\.map\(\s*\(\s*x\s*\)\s*=>\s*x\._id\s*\)/,
      'orderItems.map((x) => x.product || x._id)'
    );

    // Atomically decrement countInStock before saving order (with rollback on race condition)
    if (!next.includes('decrementedItems') && next.includes('const createdOrder = await order.save();')) {
      const saveLine = /const\s+createdOrder\s*=\s*await\s+order\.save\(\)\s*;/;
      const stockBlock = [
        '// Atomically reserve stock to prevent overselling',
        '    const decrementedItems = [];',
        '    for (const item of dbOrderItems) {',
        '      const updated = await Product.updateOne(',
        '        { _id: item.product, countInStock: { $gte: item.qty } },',
        '        { $inc: { countInStock: -item.qty } }',
        '      );',
        '      if (updated.modifiedCount === 0) {',
        '        for (const prev of decrementedItems) {',
        '          await Product.updateOne(',
        '            { _id: prev.product },',
        '            { $inc: { countInStock: prev.qty } }',
        '          );',
        '        }',
        '        res.status(400);',
        '        throw new Error(`Insufficient stock for ${item.name}`);',
        '      }',
        '      decrementedItems.push(item);',
        '    }',
        '',
        '    let createdOrder;',
        '    try {',
        '      createdOrder = await order.save();',
        '    } catch (saveErr) {',
        '      for (const prev of decrementedItems) {',
        '        await Product.updateOne(',
        '          { _id: prev.product },',
        '          { $inc: { countInStock: prev.qty } }',
        '        );',
        '      }',
        '      throw saveErr;',
        '    }',
      ].join('\n');
      next = next.replace(saveLine, stockBlock);
    }

    return next;
  });
  out = addRes.src;
  if (addRes.changed) {
    notes.push({
      status: 'UPDATED',
      detail: 'addOrderItems: removed ...itemFromClient spread, validated qty/stock, decremented inventory',
    });
  } else if (addRes.found && !out.includes('...itemFromClient') && out.includes('decrementedItems')) {
    notes.push({ status: 'ALREADY OK', detail: 'addOrderItems: item picking & stock checks already present' });
  } else {
    notes.push({
      status: 'MANUAL CHECK',
      detail: 'addOrderItems: structure differed slightly; review item spread & stock decrement manually',
    });
  }

  // 7c. updateOrderToPaid: ownership/admin check + isPaid guard + optional chaining on payer.email_address
  const payRes = patchNamedHandler(out, 'updateOrderToPaid', (body) => {
    let next = body;

    if (!next.includes('Not authorized to pay for this order')) {
      const ifOrder = /if\s*\(\s*order\s*\)\s*\{/;
      if (ifOrder.test(next)) {
        const guards = [
          'if (order) {',
          '    const ownerId = (order.user?._id || order.user).toString();',
          '    if (ownerId !== req.user._id.toString() && !req.user.isAdmin) {',
          '      res.status(403);',
          "      throw new Error('Not authorized to pay for this order');",
          '    }',
          '    if (order.isPaid) {',
          '      res.status(400);',
          "      throw new Error('Order is already paid');",
          '    }',
        ].join('\n');
        next = next.replace(ifOrder, guards);
      }
    }

    next = next.replace(/req\.body\.payer\.email_address/g, 'req.body.payer?.email_address');
    return next;
  });
  out = payRes.src;
  if (payRes.changed) {
    notes.push({
      status: 'UPDATED',
      detail: 'updateOrderToPaid: added owner/admin guard, isPaid guard, and optional chaining',
    });
  } else if (payRes.found && out.includes('Not authorized to pay for this order')) {
    notes.push({ status: 'ALREADY OK', detail: 'updateOrderToPaid: guards already present' });
  } else {
    notes.push({ status: 'MANUAL CHECK', detail: 'updateOrderToPaid: could not match `if (order) {`' });
  }

  return out;
});

// ---------------------------------------------------------------------------
// 8. backend/routes/uploadRoutes.js
// ---------------------------------------------------------------------------
patchFile('backend/routes/uploadRoutes.js', { checkJs: true }, (src, notes) => {
  let out = src;

  // Anchor extension regex (supports with or without leading dot from path.extname)
  if (/const\s+filetypes\s*=\s*\/jpe\?g\|png\|webp\/i?\s*;/.test(out)) {
    out = out.replace(
      /const\s+filetypes\s*=\s*\/jpe\?g\|png\|webp\/i?\s*;/,
      'const filetypes = /^\\.?(jpe?g|png|webp)$/i;'
    );
    notes.push({ status: 'UPDATED', detail: 'Anchored filetypes regex (^\\.?...$)' });
  } else if (out.includes('^\\.?(jpe?g|png|webp)$')) {
    notes.push({ status: 'ALREADY OK', detail: 'filetypes regex already anchored' });
  } else {
    notes.push({ status: 'MANUAL CHECK', detail: 'Verify filetypes regex is anchored with ^...$' });
  }

  // Anchor MIME regex
  if (/const\s+mimetypes\s*=\s*\/image\\\/jpe\?g\|image\\\/png\|image\\\/webp\/i?\s*;/.test(out)) {
    out = out.replace(
      /const\s+mimetypes\s*=\s*\/image\\\/jpe\?g\|image\\\/png\|image\\\/webp\/i?\s*;/,
      'const mimetypes = /^image\\/(jpe?g|png|webp)$/i;'
    );
    notes.push({ status: 'UPDATED', detail: 'Anchored mimetypes regex (^image/...$)' });
  } else if (out.includes('^image\\/(jpe?g|png|webp)$')) {
    notes.push({ status: 'ALREADY OK', detail: 'mimetypes regex already anchored' });
  } else {
    notes.push({ status: 'MANUAL CHECK', detail: 'Verify mimetypes regex is anchored with ^...$' });
  }

  // Normalize Windows backslashes on returned path
  if (/`\/\$\{req\.file\.path\}`/.test(out)) {
    out = out.replace(
      /`\/\$\{req\.file\.path\}`/g,
      "`/${req.file.path.replace(/\\\\/g, '/')}`"
    );
    notes.push({ status: 'UPDATED', detail: 'Normalized Windows backslashes in returned upload path' });
  }

  // Return clean 501 on Vercel read-only serverless filesystem instead of EROFS crash
  if (!out.includes('process.env.VERCEL')) {
    const postRoute = /router\.post\(\s*['"]\/['"]\s*,/;
    if (postRoute.test(out)) {
      const guardMiddleware = [
        'const blockServerlessDiskUpload = (req, res, next) => {',
        '  if (process.env.VERCEL) {',
        '    return res.status(501).json({',
        "      message: 'Local disk uploads are disabled on Vercel serverless. Configure Cloudinary, S3, or Vercel Blob for production uploads.',",
        '    });',
        '  }',
        '  return next();',
        '};',
        '',
        "router.post('/', blockServerlessDiskUpload,",
      ].join('\n');
      out = out.replace(postRoute, guardMiddleware);
      notes.push({ status: 'UPDATED', detail: 'Added clean 501 response when uploading on Vercel serverless' });
    }
  } else {
    notes.push({ status: 'ALREADY OK', detail: 'Serverless upload guard already present' });
  }

  return out;
});

// ---------------------------------------------------------------------------
// 9. frontend/src/components/Header.jsx
// ---------------------------------------------------------------------------
patchFile('frontend/src/components/Header.jsx', {}, (src, notes) => {
  let out = src;

  // 9a. Move logout cleanup into finally block
  if (!/logoutHandler[\s\S]{0,400}\bfinally\s*\{/.test(out)) {
    const logoutRe = /const\s+logoutHandler\s*=\s*async\s*\(\s*\)\s*=>\s*\{\s*try\s*\{\s*await\s+logoutApiCall\(\)\.unwrap\(\)\s*;([\s\S]*?)\}\s*catch\s*\(\s*(\w+)\s*\)\s*\{([\s\S]*?)\}\s*\}\s*;/;
    const match = logoutRe.exec(out);
    if (match) {
      const cleanupLines = match[1].trim();
      const errVar = match[2];
      const catchBody = match[3].trim();
      const replacement = [
        'const logoutHandler = async () => {',
        '    try {',
        '      await logoutApiCall().unwrap();',
        `    } catch (${errVar}) {`,
        `      ${catchBody}`,
        '    } finally {',
        cleanupLines
          .split('\n')
          .map((l) => `      ${l.trim()}`)
          .join('\n'),
        '    }',
        '  };',
      ].join('\n');
      out = out.replace(logoutRe, replacement);
      notes.push({ status: 'UPDATED', detail: 'logoutHandler: moved local logout/cart cleanup into finally' });
    } else {
      notes.push({ status: 'MANUAL CHECK', detail: 'logoutHandler: custom body found; check finally cleanup manually' });
    }
  } else {
    notes.push({ status: 'ALREADY OK', detail: 'logoutHandler already uses finally block' });
  }

  // 9b. Add aria-hidden='true' to decorative inline <svg> lacking aria attributes
  let svgCount = 0;
  out = out.replace(/<svg\b([^>]*)>/g, (full, attrs) => {
    if (/aria-hidden|aria-label|role=['"]img['"]/.test(attrs)) return full;
    svgCount += 1;
    return `<svg${attrs} aria-hidden='true'>`;
  });
  if (svgCount > 0) {
    notes.push({ status: 'UPDATED', detail: `Added aria-hidden='true' to ${svgCount} decorative SVG(s)` });
  }

  return out;
});

// ---------------------------------------------------------------------------
// 10. frontend/src/screens/LoginScreen.jsx
// ---------------------------------------------------------------------------
patchFile('frontend/src/screens/LoginScreen.jsx', {}, (src, notes) => {
  let out = src;

  // 10a. Prevent open redirects via ?redirect=https://evil.com or //evil.com
  if (!out.includes("rawRedirect.startsWith('/')")) {
    const redirRe = /const\s+redirect\s*=\s*sp\.get\(\s*['"]redirect['"]\s*\)\s*\|\|\s*['"]\/['"]\s*;/;
    if (redirRe.test(out)) {
      const safeRedir = [
        "const rawRedirect = sp.get('redirect') || '/';",
        '  const redirect =',
        "    rawRedirect.startsWith('/') && !rawRedirect.startsWith('//')",
        '      ? rawRedirect',
        "      : '/';",
      ].join('\n');
      out = out.replace(redirRe, safeRedir);
      notes.push({ status: 'UPDATED', detail: 'Sanitized redirect param to internal relative paths only' });
    } else {
      notes.push({ status: 'MANUAL CHECK', detail: 'Could not find `const redirect = sp.get(\'redirect\')`' });
    }
  } else {
    notes.push({ status: 'ALREADY OK', detail: 'Safe redirect check already present' });
  }

  // 10b. Encode redirect inside /register?redirect=...
  if (out.includes('/register?redirect=${redirect}')) {
    out = out.replace(
      /\/register\?redirect=\$\{redirect\}/g,
      '/register?redirect=${encodeURIComponent(redirect)}'
    );
    notes.push({ status: 'UPDATED', detail: 'Wrapped redirect param in encodeURIComponent for /register link' });
  }

  return out;
});

// ---------------------------------------------------------------------------
// 11. frontend/src/components/Paginate.jsx (preserve category & sort params)
// ---------------------------------------------------------------------------
patchFile('frontend/src/components/Paginate.jsx', {}, (src, notes) => {
  let out = src;
  if (out.includes('category =') && out.includes('sort =')) {
    notes.push({ status: 'ALREADY OK', detail: 'Paginate already preserves category & sort params' });
    return out;
  }

  const usesLinkContainer = out.includes('LinkContainer');
  const usesRouterLink = out.includes("from 'react-router-dom'");

  const helperSnippet = `const buildQuery = (category, sort) => {
  const params = new URLSearchParams();
  if (category && category !== 'All') params.set('category', category);
  if (sort && sort !== 'featured') params.set('sort', sort);
  const qs = params.toString();
  return qs ? \`?\${qs}\` : '';
};`;

  if (usesLinkContainer) {
    out = `import { Pagination } from 'react-bootstrap';
import { LinkContainer } from 'react-router-bootstrap';

${helperSnippet}

const Paginate = ({
  pages,
  page,
  isAdmin = false,
  keyword = '',
  category = '',
  sort = '',
}) => {
  const query = isAdmin ? '' : buildQuery(category, sort);

  return (
    pages > 1 && (
      <Pagination>
        {[...Array(pages).keys()].map((x) => {
          const target = !isAdmin
            ? keyword
              ? \`/search/\${keyword}/page/\${x + 1}\${query}\`
              : \`/page/\${x + 1}\${query}\`
            : \`/admin/productlist/\${x + 1}\`;
          return (
            <LinkContainer key={x + 1} to={target}>
              <Pagination.Item active={x + 1 === page}>{x + 1}</Pagination.Item>
            </LinkContainer>
          );
        })}
      </Pagination>
    )
  );
};

export default Paginate;
`;
    notes.push({ status: 'UPDATED', detail: 'Preserved category & sort query params across pages (LinkContainer)' });
    return out;
  }

  if (usesRouterLink) {
    out = `import { Pagination } from 'react-bootstrap';
import { Link } from 'react-router-dom';

${helperSnippet}

const Paginate = ({
  pages,
  page,
  isAdmin = false,
  keyword = '',
  category = '',
  sort = '',
}) => {
  const query = isAdmin ? '' : buildQuery(category, sort);

  return (
    pages > 1 && (
      <Pagination>
        {[...Array(pages).keys()].map((x) => {
          const target = !isAdmin
            ? keyword
              ? \`/search/\${keyword}/page/\${x + 1}\${query}\`
              : \`/page/\${x + 1}\${query}\`
            : \`/admin/productlist/\${x + 1}\`;
          return (
            <Pagination.Item
              as={Link}
              key={x + 1}
              to={target}
              active={x + 1 === page}
            >
              {x + 1}
            </Pagination.Item>
          );
        })}
      </Pagination>
    )
  );
};

export default Paginate;
`;
    notes.push({ status: 'UPDATED', detail: 'Preserved category & sort query params across pages (Link)' });
    return out;
  }

  notes.push({ status: 'MANUAL CHECK', detail: 'Custom Paginate.jsx detected; wire category & sort manually' });
  return src;
});

// ---------------------------------------------------------------------------
// 12. frontend/src/screens/HomeScreen.jsx
// ---------------------------------------------------------------------------
patchFile('frontend/src/screens/HomeScreen.jsx', {}, (src, notes) => {
  let out = src;

  // 12a. Remove genuinely unused named imports from react-bootstrap (CI=true ESLint safety)
  const rbImportRe = /import\s*\{([^}]+)\}\s*from\s*['"]react-bootstrap['"]\s*;/;
  const rbMatch = rbImportRe.exec(out);
  if (rbMatch) {
    const restOfFile = out.slice(0, rbMatch.index) + out.slice(rbMatch.index + rbMatch[0].length);
    const items = rbMatch[1]
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const kept = [];
    const removed = [];
    for (const item of items) {
      const localName = item.includes(' as ') ? item.split(/\s+as\s+/)[1].trim() : item;
      const usedRe = new RegExp(`\\b${localName}\\b`);
      if (usedRe.test(restOfFile)) kept.push(item);
      else removed.push(localName);
    }
    if (removed.length > 0 && kept.length > 0) {
      out = out.replace(rbImportRe, `import { ${kept.join(', ')} } from 'react-bootstrap';`);
      notes.push({ status: 'UPDATED', detail: `Removed unused react-bootstrap import(s): ${removed.join(', ')}` });
    }
  }

  const ufMatches = out.match(/\bupdateFilter\b/g);
  if (ufMatches && ufMatches.length === 1) {
    notes.push({
      status: 'INFO',
      detail: 'updateFilter appears unused in HomeScreen.jsx — check ESLint warning if CI=true',
    });
  }

  // 12b. Fix mobile trust bar dangling bullet (wrap dots in .kt-trust-sep)
  if (out.includes('kt-trust-bar') && !out.includes('kt-trust-sep')) {
    const trustRe = /(<div[^>]*className=['"][^'"]*kt-trust-bar[^'"]*['"][^>]*>)([\s\S]*?)(<\/div>)/;
    const tMatch = trustRe.exec(out);
    if (tMatch && /(?:•|&bull;|&#8226;|\u00B7|&middot;)/.test(tMatch[2])) {
      const inner = tMatch[2];
      // If inner text is flat (no child elements), split cleanly into spans + .kt-trust-sep
      if (!/<[a-zA-Z]/.test(inner)) {
        const parts = inner
          .split(/\s*(?:•|&bull;|&#8226;|\u00B7|&middot;)\s*/)
          .map((p) => p.trim())
          .filter(Boolean);
        if (parts.length >= 2) {
          const rebuilt = parts
            .map((p) => `            <span>${p}</span>`)
            .join("\n            <span className='kt-trust-sep' aria-hidden='true'>&bull;</span>\n");
          out = out.replace(trustRe, `${tMatch[1]}\n${rebuilt}\n          ${tMatch[3]}`);
          notes.push({ status: 'UPDATED', detail: 'Wrapped trust bar separators in .kt-trust-sep for clean mobile wrap' });
        }
      } else {
        // Inner already has spans; tag separator spans or raw bullets
        let nextInner = inner.replace(
          /<span>\s*(?:•|&bull;|&#8226;|\u00B7|&middot;)\s*<\/span>/g,
          "<span className='kt-trust-sep' aria-hidden='true'>&bull;</span>"
        );
        if (nextInner === inner) {
          nextInner = inner.replace(
            /(?:•|&bull;|&#8226;)/g,
            "<span className='kt-trust-sep' aria-hidden='true'>&bull;</span>"
          );
        }
        if (nextInner !== inner) {
          out = out.replace(trustRe, `${tMatch[1]}${nextInner}${tMatch[3]}`);
          notes.push({ status: 'UPDATED', detail: 'Tagged trust bar bullet separators with .kt-trust-sep' });
        }
      }
    }
  } else if (out.includes('kt-trust-sep')) {
    notes.push({ status: 'ALREADY OK', detail: 'Trust bar separators already wrapped' });
  }

  // 12c. Add empty-state UI when data.products.length === 0
  if (!out.includes('kt-empty-state') && !out.includes('products.length === 0')) {
    const rowRe = /(<Row[^>]*>\s*\{data\.products\.map\([\s\S]*?\)\}\s*<\/Row>)/;
    if (rowRe.test(out)) {
      const hasLink = /\bLink\b/.test(out);
      const resetEl = hasLink
        ? "<Link to='/' className='btn btn-outline-secondary mt-3'>Reset filters</Link>"
        : "<a href='/' className='btn btn-outline-secondary mt-3'>Reset filters</a>";
      out = out.replace(
        rowRe,
        [
          '{data.products.length === 0 ? (',
          "            <div className='kt-empty-state'>",
          '              <p className=\'mb-1 fw-semibold\'>No products found</p>',
          '              <p className=\'mb-0 text-muted\'>Try clearing your search keyword or switching category filters.</p>',
          `              ${resetEl}`,
          '            </div>',
          '          ) : (',
          '            $1',
          '          )}',
        ].join('\n')
      );
      notes.push({ status: 'UPDATED', detail: 'Added empty-state card when data.products.length === 0' });
    } else {
      notes.push({ status: 'MANUAL CHECK', detail: 'Could not locate product <Row> map for empty-state guard' });
    }
  } else {
    notes.push({ status: 'ALREADY OK', detail: 'Empty-state handling already present' });
  }

  // 12d. Pass category & sort to <Paginate /> if declared in HomeScreen
  const hasCategoryVar = /\bconst\s+category\s*=/.test(out);
  const hasSortVar = /\bconst\s+sort\s*=/.test(out);
  if ((hasCategoryVar || hasSortVar) && out.includes('<Paginate')) {
    const pagRe = /<Paginate\b([\s\S]*?)\/>/;
    const pMatch = pagRe.exec(out);
    if (pMatch) {
      let attrs = pMatch[1];
      let added = [];
      if (hasCategoryVar && !/\bcategory=/.test(attrs)) {
        attrs = `${attrs.trimEnd()}\n            category={category}\n          `;
        added.push('category');
      }
      if (hasSortVar && !/\bsort=/.test(attrs)) {
        attrs = `${attrs.trimEnd()}\n            sort={sort}\n          `;
        added.push('sort');
      }
      if (added.length > 0) {
        out = out.replace(pagRe, `<Paginate${attrs}/>`);
        notes.push({ status: 'UPDATED', detail: `Passed ${added.join(' & ')} into <Paginate />` });
      }
    }
  }

  return out;
});

// ---------------------------------------------------------------------------
// 13. Frontend CSS — 3 visual polish tweaks + .kt-empty-state
// ---------------------------------------------------------------------------
const cssCandidates = [
  'frontend/src/assets/styles/index.css',
  'frontend/src/index.css',
];
const cssPath = cssCandidates.find((p) => fs.existsSync(p));

if (cssPath) {
  patchFile(cssPath, {}, (src, notes) => {
    let out = src;

    // 13a. Desktop hero left arrow padding
    const heroPadRe = /(\.kt-hero-copy\s*\{\s*\n\s*)padding:\s*clamp\(28px,\s*4\.5vw,\s*56px\)\s*;/;
    if (heroPadRe.test(out)) {
      out = out.replace(
        heroPadRe,
        '$1padding: clamp(28px, 4.5vw, 56px) clamp(28px, 4.5vw, 56px) clamp(28px, 4.5vw, 56px) clamp(58px, 5.8vw, 76px);'
      );
      notes.push({ status: 'UPDATED', detail: 'Added extra left clearance on desktop .kt-hero-copy for < arrow' });
    } else if (out.includes('clamp(58px, 5.8vw, 76px)')) {
      notes.push({ status: 'ALREADY OK', detail: 'Hero left-arrow padding already updated' });
    } else {
      notes.push({ status: 'MANUAL CHECK', detail: 'Add padding-left: clamp(58px, 5.8vw, 76px) on desktop .kt-hero-copy' });
    }

    // 13b. Seamless full-bleed product card photos (removes off-white inner frame seam)
    const cardMediaRe = /(\.kt-card-media\s*\{[^}]*?)padding:\s*20px\s*;/;
    if (cardMediaRe.test(out)) {
      out = out.replace(cardMediaRe, '$1padding: 0;');
      notes.push({ status: 'UPDATED', detail: 'Removed .kt-card-media inner padding for seamless full-bleed cards' });
    } else if (/\.kt-card-media\s*\{[^}]*?padding:\s*0\s*;/.test(out)) {
      notes.push({ status: 'ALREADY OK', detail: '.kt-card-media already full-bleed (padding: 0)' });
    }

    const cardImgRe = /(\.kt-card-img\s*\{[^}]*?)object-fit:\s*contain\s*;\s*\n\s*mix-blend-mode:\s*var\(--kt-img-blend\)\s*;/;
    if (cardImgRe.test(out)) {
      out = out.replace(
        cardImgRe,
        '$1object-fit: cover;\n  object-position: center;\n  mix-blend-mode: normal;'
      );
      notes.push({ status: 'UPDATED', detail: 'Set .kt-card-img to object-fit: cover + mix-blend-mode: normal' });
    } else if (/\.kt-card-img\s*\{[^}]*?object-fit:\s*cover\s*;/.test(out)) {
      notes.push({ status: 'ALREADY OK', detail: '.kt-card-img already uses object-fit: cover' });
    }

    // 13c. Append polish utility block (trust bar mobile separators + tablet hero clearance + empty state)
    const polishMarker = '/* KairoTech Polish & Empty State */';
    if (!out.includes(polishMarker)) {
      const addon = `
${polishMarker}
.kt-trust-sep {
  color: var(--kt-muted);
  opacity: 0.7;
  user-select: none;
}

.kt-empty-state {
  background: var(--kt-surface);
  border: 1px dashed var(--kt-border-strong);
  border-radius: 16px;
  padding: 48px 24px;
  text-align: center;
  margin: 12px 0 28px;
}

@media (max-width: 991px) and (min-width: 768px) {
  .kt-hero-copy {
    padding-left: 56px;
  }
}

@media (max-width: 767px) {
  .kt-trust-sep {
    display: none;
  }

  .kt-trust-bar {
    flex-direction: row;
    gap: 6px 18px;
  }
}
`;
      out = `${out.trimEnd()}\n${addon}`;
      notes.push({ status: 'UPDATED', detail: 'Added .kt-trust-sep mobile hide rule, tablet clearance & .kt-empty-state' });
    } else {
      notes.push({ status: 'ALREADY OK', detail: 'Polish utility CSS block already present' });
    }

    return out;
  });
} else {
  record('SKIPPED', 'frontend/src/assets/styles/index.css', 'Stylesheet not found');
}

// ---------------------------------------------------------------------------
// 14. readme.md — fix CLIENT_URL -> FRONTEND_URL, env vars, broken screenshots
// ---------------------------------------------------------------------------
const readmePath = ['readme.md', 'README.md'].find((p) => fs.existsSync(p));
if (readmePath) {
  patchFile(readmePath, {}, (src, notes) => {
    let out = src;

    // Fix env var name mismatch
    if (out.includes('CLIENT_URL')) {
      out = out.replace(/\bCLIENT_URL\b/g, 'FRONTEND_URL');
      notes.push({ status: 'UPDATED', detail: 'Fixed env var mismatch: CLIENT_URL -> FRONTEND_URL' });
    }

    // Add missing PAYPAL_APP_SECRET / PAYPAL_API_URL if PAYPAL_CLIENT_ID exists without them
    if (out.includes('PAYPAL_CLIENT_ID=') && !out.includes('PAYPAL_APP_SECRET=')) {
      out = out.replace(
        /(PAYPAL_CLIENT_ID=[^\n]*)/,
        '$1\nPAYPAL_APP_SECRET=your_paypal_sandbox_secret\nPAYPAL_API_URL=https://api-m.sandbox.paypal.com'
      );
      notes.push({ status: 'UPDATED', detail: 'Added PAYPAL_APP_SECRET and PAYPAL_API_URL to env example' });
    }

    // Fill live API URL if placeholder remains
    if (/\[Replace with new Vercel backend URL[^\]]*\]/i.test(out)) {
      out = out.replace(
        /\[Replace with new Vercel backend URL[^\]]*\]/gi,
        'https://kairotech-api-seven.vercel.app'
      );
      notes.push({ status: 'UPDATED', detail: 'Filled live API URL (kairotech-api-seven.vercel.app)' });
    }

    // Optional frontend URL update via --frontend-url=https://...
    if (NEW_FRONTEND_URL && out.includes('https://proshop-kohl.vercel.app')) {
      out = out.replace(/https:\/\/proshop-kohl\.vercel\.app/g, NEW_FRONTEND_URL);
      notes.push({ status: 'UPDATED', detail: `Updated live frontend URL to ${NEW_FRONTEND_URL}` });
    }

    // Replace broken local markdown image embeds when the screenshot file doesn't exist yet
    let hiddenBroken = 0;
    out = out.replace(
      /(?<!`)!\[([^\]]*)\]\((\.?\/?docs\/screenshots\/[^)\s]+)\)(?!`)/g,
      (full, alt, relPath) => {
        const cleanRel = relPath.replace(/^\.\//, '');
        if (fs.existsSync(cleanRel)) return full;
        hiddenBroken += 1;
        return `_Pending: add \`${cleanRel}\` (${alt || 'screenshot'})_`;
      }
    );
    if (hiddenBroken > 0) {
      notes.push({
        status: 'UPDATED',
        detail: `Replaced ${hiddenBroken} broken screenshot embed(s) with clean placeholders until images are added`,
      });
    }

    return out;
  });
} else {
  record('SKIPPED', 'readme.md', 'README file not found');
}

// Ensure docs/screenshots/ folder exists so user can drop screenshots straight in
const shotDir = path.join('docs', 'screenshots');
if (!fs.existsSync(shotDir)) {
  if (DRY_RUN) {
    record('WOULD UPDATE', shotDir, 'Create screenshots folder');
  } else {
    fs.mkdirSync(shotDir, { recursive: true });
    fs.writeFileSync(path.join(shotDir, '.gitkeep'), '', 'utf8');
    record('UPDATED', shotDir, 'Created docs/screenshots/ folder (.gitkeep)');
  }
}

// Keep backup folder out of Git
if (backedUp.size > 0 || DRY_RUN) {
  ensureGitignoreBackupDir();
}

// ---------------------------------------------------------------------------
// Print crisp summary report
// ---------------------------------------------------------------------------
console.log('');
console.log(`=== KairoTech Polish & Harden ${DRY_RUN ? '(DRY RUN — no files changed)' : 'Summary'} ===`);
for (const r of results) {
  const tag = `[${r.status}]`.padEnd(14, ' ');
  console.log(`${tag} ${r.file} — ${r.detail}`);
}

if (!DRY_RUN && backedUp.size > 0) {
  console.log('');
  console.log(`Backups saved in: ${backupRoot}`);
}

console.log('');
console.log('Next steps (PowerShell — run one line at a time):');
console.log('  git diff --stat');
console.log('  npm run build --prefix frontend');
console.log('  git add -A');
console.log('  git commit -m "chore: polish UI spacing, harden security, and fix edge-case bugs"');
console.log('  git push origin main');
console.log('');
if (!NEW_FRONTEND_URL) {
  console.log('Tip: After renaming your Vercel project, re-run with your new URL:');
  console.log('  node polish-and-harden.mjs --frontend-url=https://your-new-domain.vercel.app');
  console.log('');
}