import { Router } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { authenticate } from '../middleware/auth';
import { sseHub } from '../services/sseHub';

export const eventsRouter = Router();

eventsRouter.get('/stream', authenticate, (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  const clientId = uuidv4();
  sseHub.addClient({
    id: clientId,
    userId: req.user!.id,
    role: req.user!.role,
    locationId: req.user!.locationId,
    res,
  });

  const keepAlive = setInterval(() => {
    try {
      res.write(': ping\n\n');
    } catch {
      clearInterval(keepAlive);
    }
  }, 25000);

  req.on('close', () => {
    clearInterval(keepAlive);
    sseHub.removeClient(clientId);
  });
});
