import { raw, Router } from 'express';
import path from 'path';
import { AdminController } from '../controllers/adminController';
import { DailyTaskAdminController } from '../controllers/dailyTaskAdminController';
import { adminLogin, adminLogout, requireAdminSession } from '../middlewares/adminAuth';

const router = Router();
const adminDirectory = path.resolve(__dirname, '../../admin');

router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
});
router.get('/', (_req, res) => res.sendFile(path.join(adminDirectory, 'index.html')));
router.get('/admin.css', (_req, res) => res.sendFile(path.join(adminDirectory, 'admin.css')));
router.get('/admin.js', (_req, res) => res.sendFile(path.join(adminDirectory, 'admin.js')));

router.post('/api/login', adminLogin);
router.post('/api/logout', requireAdminSession, adminLogout);
router.get('/api/session', requireAdminSession, AdminController.getSession);
router.use('/api', requireAdminSession);

router.post(
    '/api/cloudinary/upload',
    raw({ type: ['image/png', 'image/jpeg', 'image/webp'], limit: '10mb' }),
    AdminController.uploadCloudinaryImage
);
router.get('/api/notifications', AdminController.listNotifications);
router.post('/api/notifications', AdminController.sendNotification);
router.get('/api/dashboard', AdminController.getDashboard);
router.get('/api/users', AdminController.listUsers);
router.get('/api/users/:userId/history', DailyTaskAdminController.getUserHistory);
router.patch('/api/users/:userId/status', AdminController.setUserStatus);
router.post('/api/users/:userId/coins', AdminController.adjustUserCoins);
router.get('/api/withdrawals', AdminController.listWithdrawals);
router.patch('/api/withdrawals/:withdrawalId', AdminController.updateWithdrawal);
router.get('/api/admantum/offers', AdminController.listAdMantumOffers);
router.get('/api/tasks', AdminController.listTasks);
router.post('/api/tasks', AdminController.saveTask);
router.put('/api/tasks/:taskId', AdminController.saveTask);
router.delete('/api/tasks/:taskId', AdminController.deleteTask);
router.get('/api/daily-tasks', DailyTaskAdminController.listTasks);
router.post('/api/daily-tasks', DailyTaskAdminController.saveTask);
router.put('/api/daily-tasks/:taskId', DailyTaskAdminController.saveTask);
router.delete('/api/daily-tasks/:taskId', DailyTaskAdminController.deleteTask);
router.get('/api/daily-task-submissions', DailyTaskAdminController.listSubmissions);
router.patch('/api/daily-task-submissions/:submissionId', DailyTaskAdminController.reviewSubmission);
router.get('/api/banners', AdminController.listBanners);
router.post('/api/banners', AdminController.saveBanner);
router.put('/api/banners/:bannerId', AdminController.saveBanner);
router.delete('/api/banners/:bannerId', AdminController.deleteBanner);
router.get('/api/affiliate-posts', AdminController.listAffiliatePosts);
router.post('/api/affiliate-posts', AdminController.saveAffiliatePost);
router.put('/api/affiliate-posts/:postId', AdminController.saveAffiliatePost);
router.delete('/api/affiliate-posts/:postId', AdminController.deleteAffiliatePost);
router.get('/api/social-links', AdminController.listSocialLinks);
router.post('/api/social-links', AdminController.saveSocialLink);
router.put('/api/social-links/:socialLinkId', AdminController.saveSocialLink);
router.delete('/api/social-links/:socialLinkId', AdminController.deleteSocialLink);
router.get('/api/redeem-cards', AdminController.listRedeemCards);
router.post('/api/redeem-cards', AdminController.saveRedeemCard);
router.put('/api/redeem-cards/:cardId', AdminController.saveRedeemCard);
router.delete('/api/redeem-cards/:cardId', AdminController.deleteRedeemCard);
router.get('/api/app-content', AdminController.listAppContent);
router.put('/api/app-content/:contentKey', AdminController.saveAppContent);
router.get('/api/tasks/legacy', AdminController.listLegacyTasks);
router.patch('/api/tasks/legacy/:taskId', AdminController.updateLegacyTask);
router.get('/api/providers', AdminController.listProviders);
router.put('/api/providers/:providerName', AdminController.updateProvider);
router.get('/api/audit-log', AdminController.listAuditLog);

export default router;
