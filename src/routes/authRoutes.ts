import { Router } from 'express';
import { AuthController } from '../controllers/authController';

const router = Router();

router.post('/refresh', AuthController.refresh);
router.post('/logout', AuthController.logout);
router.get('/session', AuthController.getSession);
router.post('/device-reset', AuthController.requestDeviceReset);

export default router;
