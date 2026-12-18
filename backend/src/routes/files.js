import express, { Router } from 'express';
import { requireAuth, requireCsrf } from '../middleware/auth.js';
import { sendError } from '../lib/httpError.js';
import { writeAudit } from '../lib/audit.js';
import { ChatError, badInput } from '../services/chatErrors.js';
import { MAX_FILE_BYTES } from '../services/fileStorage.js';
import { uploadAttachment, downloadAttachment } from '../services/fileService.js';
import { emitMessageCreated } from '../realtime/socketServer.js';

export const filesRouter = Router();
const rawUpload = express.raw({ type: 'application/octet-stream', limit: MAX_FILE_BYTES, inflate: false });

const respondFailure = async (error, req, res, eventType) => {
  const problem = error instanceof ChatError ? error : new ChatError(500, 'FILE_ERROR', 'Unable to complete file request');
  await writeAudit({ actorUserId: req.user?.id, eventType, outcome: 'failure', ip: req.ip,
    metadata: { reason: problem.code } });
  if (problem.status === 429) res.set('Retry-After', '60');
  return sendError(res, problem.status, problem.code, problem.message);
};

// Keep the upload raw and bounded; metadata is sent in headers, not a URL or multipart body.
filesRouter.post('/conversations/:conversationId/files', requireAuth, requireCsrf,
  (req, res, next) => {
    if (!req.is('application/octet-stream')) {
      return respondFailure(new ChatError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Use application/octet-stream'), req, res, 'FILE_UPLOAD');
    }
    return rawUpload(req, res, (error) => {
      if (!error) return next();
      const status = error.status === 413 ? 413 : error.status === 415 ? 415 : 400;
      return respondFailure(new ChatError(status, status === 413 ? 'FILE_TOO_LARGE' : 'INVALID_FILE_BODY', 'Invalid or oversized file body'), req, res, 'FILE_UPLOAD');
    });
  }, requireAuth, requireCsrf, async (req, res) => {
    try {
      let name;
      try { name = decodeURIComponent(req.get('X-File-Name') || ''); }
      catch { throw badInput('Invalid file name encoding'); }
      const result = await uploadAttachment({ senderId: req.user.id, conversationId: req.params.conversationId,
        clientMsgId: req.get('X-Client-Msg-Id'), name, bytes: req.body, ip: req.ip });
      if (result.created) await emitMessageCreated(req.app, result.message);
      res.set('Cache-Control', 'no-store');
      return res.status(result.created ? 201 : 200).json(result);
    } catch (error) {
      return respondFailure(error, req, res, 'FILE_UPLOAD');
    }
  });

filesRouter.get('/files/:fileId/download', requireAuth, async (req, res) => {
  try {
    const { file, bytes } = await downloadAttachment({ fileId: req.params.fileId, userId: req.user.id, ip: req.ip });
    res.set({ 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    res.attachment(file.originalName);
    res.type('application/octet-stream');
    return res.send(bytes);
  } catch (error) {
    return respondFailure(error, req, res, 'FILE_DOWNLOAD');
  }
});
