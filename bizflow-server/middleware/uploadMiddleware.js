import path from 'node:path';
import fs from 'node:fs';
import multer from 'multer';
import crypto from 'node:crypto';

export const UPLOADS_DIR = path.resolve(process.cwd(), process.env.UPLOAD_DIR || 'uploads');
fs.mkdirSync(UPLOADS_DIR, { recursive: true });

const ALLOWED_MIME_EXTENSIONS = {
  'application/pdf': ['.pdf'],
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/png': ['.png'],
};

export const ALLOWED_DOWNLOAD_MIME_TYPES = Object.keys(ALLOWED_MIME_EXTENSIONS);

const FILE_SIGNATURES = {
  'application/pdf': { offset: 0, bytes: Buffer.from('%PDF-', 'ascii') },
  'image/jpeg': { offset: 0, bytes: Buffer.from([0xff, 0xd8, 0xff]) },
  'image/png': {
    offset: 0,
    bytes: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  },
};

export const MAX_FILE_SIZE = 5 * 1024 * 1024;

const storage = multer.diskStorage({
  destination(req, file, cb) {
    cb(null, UPLOADS_DIR);
  },
  filename(req, file, cb) {
    const ext = path.extname(file.originalname || '').toLowerCase();
    const safeExt = Object.values(ALLOWED_MIME_EXTENSIONS).flat().includes(ext) ? ext : '';
    cb(null, `${Date.now()}-${crypto.randomBytes(8).toString('hex')}${safeExt}`);
  },
});

function fileFilter(req, file, cb) {
  const ext = path.extname(file.originalname || '').toLowerCase();
  const allowedExts = ALLOWED_MIME_EXTENSIONS[file.mimetype];
  if (!allowedExts || !allowedExts.includes(ext)) {
    const error = new Error('Unsupported file type. Upload PDF, JPG, JPEG, or PNG files only.');
    error.statusCode = 400;
    return cb(error);
  }
  return cb(null, true);
}

export const upload = multer({
  storage,
  fileFilter,
  limits: { fileSize: MAX_FILE_SIZE, files: 10 },
});

function collectRequestFiles(req) {
  const files = [];
  if (req.file) files.push(req.file);
  if (Array.isArray(req.files)) files.push(...req.files);
  else if (req.files && typeof req.files === 'object') {
    Object.values(req.files).forEach((group) => {
      if (Array.isArray(group)) files.push(...group);
    });
  }
  return files.filter(Boolean);
}

function resolveStoredFile(absolutePath, filename) {
  const candidate = absolutePath || (filename ? path.resolve(UPLOADS_DIR, filename) : null);
  if (!candidate) return null;
  const resolved = path.resolve(candidate);
  const relative = path.relative(UPLOADS_DIR, resolved);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative) || relative.includes(path.sep)) {
    return null;
  }
  return resolved;
}

export function discardRequestFiles(req) {
  if (!req) return;
  for (const file of collectRequestFiles(req)) {
    const resolved = resolveStoredFile(file.path, file.filename);
    if (!resolved) continue;
    try {
      fs.unlinkSync(resolved);
    } catch (error) {
      if (error.code !== 'ENOENT') console.error('Unable to remove uploaded file:', error.message);
    }
  }
}

function fileMatchesSignature(file) {
  const signature = FILE_SIGNATURES[file.mimetype];
  if (!signature) return false;
  const resolved = resolveStoredFile(file.path, file.filename);
  if (!resolved || !fs.existsSync(resolved)) return false;

  const headerLength = signature.offset + signature.bytes.length;
  const buffer = Buffer.alloc(headerLength);
  let fd;
  try {
    fd = fs.openSync(resolved, 'r');
    const bytesRead = fs.readSync(fd, buffer, 0, headerLength, 0);
    if (bytesRead < headerLength) return false;
    return buffer.subarray(signature.offset, headerLength).equals(signature.bytes);
  } catch (error) {
    return false;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

export function validateUploadedFiles(req, res, next) {
  const files = collectRequestFiles(req);
  if (files.length === 0) return next();

  for (const file of files) {
    if (!fileMatchesSignature(file)) {
      discardRequestFiles(req);
      const error = new Error('File content does not match the declared file type.');
      error.statusCode = 400;
      return next(error);
    }
  }
  return next();
}
