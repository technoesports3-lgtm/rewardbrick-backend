import { Router } from 'express';
import { UserController } from '../controllers/userController';
import { activeUserGuard } from '../middlewares/activeUserGuard';
import { rateLimit } from '../middlewares/rateLimit';

const router = Router();

const credentialRateLimit = (bucket: string) =>
    rateLimit({ bucket, limit: 10, windowMs: 15 * 60 * 1000 });

router.post('/register', credentialRateLimit('auth-register'), UserController.registerUser);
router.post('/login', credentialRateLimit('auth-login'), UserController.loginUser);
router.post('/google-register', credentialRateLimit('auth-google'), UserController.googleRegister);
router.use(activeUserGuard);
router.get('/profile/:userId', UserController.getUserProfile);
router.get('/stats/:userId', UserController.getUserStats);
router.get('/leaderboard', UserController.getLeaderboard);
router.post('/daily-bonus/session', UserController.startDailyBonusSession);
router.get('/daily-bonus/session/:sessionId', UserController.getDailyBonusSession);
router.get('/activity/:userId', UserController.getWalletActivity);
router.post('/withdraw', UserController.requestRedemption);
router.get('/withdrawals/history/:userId', UserController.getWithdrawalHistory);
router.get('/wallet/transaction-history/:userId', UserController.getTransactionHistory);
router.get('/wallet/balance/:userId', UserController.getWalletBalance);

export default router;