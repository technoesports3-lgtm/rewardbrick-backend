import { raw, Router } from 'express';
import { DailyTaskController } from '../controllers/dailyTaskController';
import { TaskController } from '../controllers/taskController';
import { activeUserGuard } from '../middlewares/activeUserGuard';

const router = Router();

router.post(
    '/proof-upload',
    raw({ type: ['image/png', 'image/jpeg', 'image/webp'], limit: '10mb' }),
    DailyTaskController.uploadProof
);
router.get('/daily', DailyTaskController.listForUser);
router.post('/daily/:taskId/submit', DailyTaskController.submitProof);
router.post('/diamonds/redeem', DailyTaskController.redeemDiamonds);
router.get('/list', activeUserGuard, TaskController.listHomeOffers);
router.get('/postback', TaskController.handlePostback);
router.get('/admob-ssv', TaskController.handleAdMobSsv);

export default router;