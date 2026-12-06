import { Router } from 'express';
import { SecurityController } from '../controllers/securityController';

const router = Router();

router.get('/status', SecurityController.getStatus);
router.post('/report', SecurityController.report);

export default router;
