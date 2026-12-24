import { Router } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import multer from 'multer';
import { v4 as uuidv4 } from 'uuid';
import { authenticate, requireRole } from '../middleware/auth';
import { getDb } from '../database/db';
import { AppError } from '../services/authService';

export const uploadRouter = Router();

const UPLOADS_DIR = path.resolve(__dirname, '../../uploads');
if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

const ALLOWED_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
});

const VALID_ENTITY_TYPES = new Set([
  'TRUCK_INVOICE',
  'COUNT_EVIDENCE',
  'GRN_EVIDENCE',
  'REFUSAL_DOC',
  'CLAIM_DOC',
  'QUARANTINE_OUT_DOC',
]);

uploadRouter.post(
  '/',
  authenticate,
  requireRole('SUPER_ADMIN', 'LOCATION_ADMIN', 'GODOWN_STAFF', 'STAFF'),
  upload.single('file'),
  (req, res, next) => {
    try {
      if (!req.file) {
        throw new AppError(400, 'No file uploaded');
      }
      if (!ALLOWED_MIMES.has(req.file.mimetype)) {
        throw new AppError(400, 'Unsupported file type. Allowed: JPEG, PNG, WebP, PDF (max 5 MB)');
      }

      const entityType = String(req.body?.entity_type || 'COUNT_EVIDENCE').toUpperCase();
      if (!VALID_ENTITY_TYPES.has(entityType)) {
        throw new AppError(400, 'Invalid entity_type');
      }
      const entityId = String(req.body?.entity_id || 'pending').trim() || 'pending';

      const requestedGodownId =
        typeof req.body?.godown_id === 'string' && req.body.godown_id.trim()
          ? req.body.godown_id.trim()
          : null;

      let godownId: string | null = requestedGodownId;
      if (req.user!.role === 'LOCATION_ADMIN' || req.user!.role === 'GODOWN_STAFF') {
        if (!req.user!.locationId) {
          throw new AppError(403, 'User is not assigned to any godown');
        }
        if (requestedGodownId && requestedGodownId !== req.user!.locationId) {
          throw new AppError(403, 'Access denied: cannot upload to another godown');
        }
        godownId = req.user!.locationId;
      }

      const extMap: Record<string, string> = {
        'image/jpeg': '.jpg',
        'image/png': '.png',
        'image/webp': '.webp',
        'application/pdf': '.pdf',
      };
      const id = uuidv4();
      const storageKey = `${id}${extMap[req.file.mimetype] || '.bin'}`;
      const absPath = path.join(UPLOADS_DIR, storageKey);
      fs.writeFileSync(absPath, req.file.buffer);

      const sha256 = crypto.createHash('sha256').update(req.file.buffer).digest('hex');
      const url = `/uploads/${storageKey}`;

      const db = getDb();
      db.prepare(`
        INSERT INTO media_attachments (
          id, entity_type, entity_id, godown_id, storage_key, url, mime_type, size_bytes, sha256, uploaded_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        id,
        entityType,
        entityId,
        godownId,
        storageKey,
        url,
        req.file.mimetype,
        req.file.size,
        sha256,
        req.user!.id
      );

      res.status(201).json({
        attachment: {
          id,
          entityType,
          entityId,
          godownId,
          url,
          mimeType: req.file.mimetype,
          sizeBytes: req.file.size,
          sha256,
        },
      });
    } catch (err) {
      next(err);
    }
  }
);
