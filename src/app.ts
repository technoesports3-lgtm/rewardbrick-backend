import express, { Application, Request, Response } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import dotenv from 'dotenv';
import userRoutes from './routes/userRoutes';
import taskRoutes from './routes/taskRoutes';
import walletRoutes from './routes/walletRoutes';
import withdrawalRoutes from './routes/withdrawalRoutes';
import adminRoutes from './routes/adminRoutes';
import dashboardRoutes from './routes/dashboardRoutes';
import authRoutes from './routes/authRoutes';
import securityRoutes from './routes/securityRoutes';
import { requireAuth } from './middlewares/requireAuth';
import { assertAuthConfiguration } from './utils/tokens';

// 1. Environment variables load & DB connection
dotenv.config();
import { databaseReady } from './config/db';

const app: Application = express();

// ==========================================
// 🛡️ SECURITY & UTILITY MIDDLEWARES
// ==========================================
app.use(helmet()); 
app.use(cors({ origin: "*" })); 
app.use(express.json()); 
morgan.token('safe-url', (req) => req.url?.split('?')[0] ?? '');
app.use(morgan(':method :safe-url :status :response-time ms - :res[content-length]'));

// ==========================================
// 💓 SYSTEM HEARTBEAT (Health Check API)
// ==========================================
app.get('/health', (req: Request, res: Response) => {
    res.status(200).json({
        status: 'success',
        message: 'RewardBrick Core Engine is Online and Secure! 🚀',
        timestamp: new Date().toISOString()
    });
});

app.use('/admin', adminRoutes);

// ==========================================
// 🚀 ROUTES
// ==========================================
app.use('/api/v1', requireAuth);
app.use('/api/v1/auth', authRoutes);
app.use('/api/v1/security', securityRoutes);
app.use('/api/v1/users', userRoutes);
app.use('/api/v1/tasks', taskRoutes);
app.use('/api/v1/wallet', walletRoutes);
app.use('/api/v1/withdrawals', withdrawalRoutes);
app.use('/api/v1/dashboard', dashboardRoutes);

// ==========================================
// 🏁 SERVER INITIALIZATION (Only One Listen!)
// ==========================================
const PORT = process.env.PORT || 5000;

databaseReady.then(() => {
    assertAuthConfiguration();
    app.listen(Number(PORT), '0.0.0.0', () => {
        console.log(`[SERVER] RewardBrick engine is running on port ${PORT} 🧱`);
    });
}).catch((error: Error) => {
    console.error('[SERVER] Initialization failed; API was not started:', error.message);
    process.exitCode = 1;
});