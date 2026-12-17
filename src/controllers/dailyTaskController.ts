import { Request, Response } from 'express';
import { PoolClient } from 'pg';
import { AdminController } from './adminController';
import pool from '../config/db';

const MONTHLY_DIAMOND_REWARD = 700;
const COINS_PER_DIAMOND = 10;

const userIdFrom = (value: unknown): string =>
    typeof value === 'string' ? value.trim() : '';

const isSecureUrl = (value: unknown): value is string => {
    if (typeof value !== 'string') return false;
    try {
        return new URL(value).protocol === 'https:';
    } catch {
        return false;
    }
};

const awardPreviousMonthIfQualified = async (userId: string): Promise<void> => {
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const period = await client.query(
            `SELECT (DATE_TRUNC('month', CURRENT_DATE) - INTERVAL '1 month')::DATE AS month_start,
                    DATE_TRUNC('month', CURRENT_DATE)::DATE AS month_end`
        );
        const monthStart = period.rows[0].month_start;
        const monthEnd = period.rows[0].month_end;
        const daysInMonth = Math.round(
            (new Date(monthEnd).getTime() - new Date(monthStart).getTime()) / 86_400_000
        );
        const tasks = await client.query(
            `SELECT id FROM daily_tasks
             WHERE is_active = TRUE AND created_at < $1`,
            [monthEnd]
        );
        const taskIds = tasks.rows.map((task) => Number(task.id));
        if (taskIds.length === 0) {
            await client.query('COMMIT');
            return;
        }

        const completed = await client.query(
            `SELECT COUNT(*) AS approved_count
             FROM daily_task_submissions
             WHERE user_id = $1 AND task_id = ANY($2::INTEGER[])
               AND task_day >= $3 AND task_day < $4 AND status = 'approved'`,
            [userId, taskIds, monthStart, monthEnd]
        );
        if (Number(completed.rows[0].approved_count) === taskIds.length * daysInMonth) {
            await client.query(
                `INSERT INTO diamond_wallet_entries
                    (user_id, amount, entry_type, source_month)
                 VALUES ($1, $2, 'monthly_award', $3)
                 ON CONFLICT (user_id, source_month)
                     WHERE entry_type = 'monthly_award' DO NOTHING`,
                [userId, MONTHLY_DIAMOND_REWARD, monthStart]
            );
        }
        await client.query('COMMIT');
    } catch (error) {
        await client.query('ROLLBACK').catch((rollbackError: Error) => {
            console.error('Monthly diamond award rollback failed:', rollbackError.message);
        });
        throw error;
    } finally {
        client.release();
    }
};

export const DailyTaskController = {
    uploadProof: async (req: Request, res: Response) => {
        const userId = userIdFrom(req.query.userId);
        if (!userId) {
            return res.status(400).json({ status: 'error', message: 'A user ID is required.' });
        }
        try {
            const user = await pool.query(
                'SELECT is_active FROM users WHERE user_id = $1',
                [userId]
            );
            if (user.rowCount === 0) {
                return res.status(404).json({ status: 'error', message: 'User not found.' });
            }
            if (!user.rows[0].is_active) {
                return res.status(403).json({ status: 'error', message: 'This account is currently suspended.' });
            }
            return AdminController.uploadCloudinaryImage(req, res);
        } catch (error) {
            console.error('Task screenshot upload authorization failed:', error);
            return res.status(500).json({ status: 'error', message: 'Could not verify account.' });
        }
    },

    listForUser: async (req: Request, res: Response) => {
        const userId = userIdFrom(req.query.userId);
        if (!userId) {
            return res.status(400).json({ status: 'error', message: 'A user ID is required.' });
        }
        try {
            const user = await pool.query(
                'SELECT is_active FROM users WHERE user_id = $1',
                [userId]
            );
            if (user.rowCount === 0) {
                return res.status(404).json({ status: 'error', message: 'User not found.' });
            }
            if (!user.rows[0].is_active) {
                return res.status(403).json({ status: 'error', message: 'This account is currently suspended.' });
            }

            await awardPreviousMonthIfQualified(userId);
            const [tasks, submissions, diamonds] = await Promise.all([
                pool.query(
                    `SELECT id, title, description, task_url, instruction_video_url,
                            image_url, reward_coins, sort_order
                     FROM daily_tasks WHERE is_active = TRUE
                     ORDER BY sort_order, id`
                ),
                pool.query(
                    `SELECT task_id, status, admin_note
                     FROM daily_task_submissions
                     WHERE user_id = $1 AND task_day = CURRENT_DATE`,
                    [userId]
                ),
                pool.query(
                    `SELECT COALESCE(SUM(amount), 0) AS balance
                     FROM diamond_wallet_entries WHERE user_id = $1`,
                    [userId]
                ),
            ]);
            const submissionByTask = new Map(
                submissions.rows.map((submission) => [Number(submission.task_id), submission])
            );
            const dailyTasks = tasks.rows
                .map((task) => ({
                    ...task,
                    today_submission: submissionByTask.get(Number(task.id)) ?? null,
                }))
                .filter((task) => task.today_submission?.status !== 'approved');
            return res.status(200).json({
                status: 'success',
                tasks: dailyTasks,
                diamonds: Number(diamonds.rows[0].balance),
                monthly_diamond_reward: MONTHLY_DIAMOND_REWARD,
                coins_per_diamond: COINS_PER_DIAMOND,
            });
        } catch (error) {
            console.error('Daily tasks could not be loaded:', error);
            return res.status(500).json({ status: 'error', message: 'Could not load daily tasks.' });
        }
    },

    submitProof: async (req: Request, res: Response) => {
        const taskId = Number(req.params.taskId);
        const userId = userIdFrom(req.body?.userId);
        const proofUrl = req.body?.proof_url;
        if (!Number.isSafeInteger(taskId) || taskId < 1 || !userId ||
            !isSecureUrl(proofUrl) || new URL(proofUrl).hostname !== 'res.cloudinary.com') {
            return res.status(400).json({
                status: 'error',
                message: 'Provide a valid task, user ID, and uploaded screenshot.',
            });
        }

        try {
            const user = await pool.query(
                'SELECT is_active FROM users WHERE user_id = $1',
                [userId]
            );
            if (user.rowCount === 0) {
                return res.status(404).json({ status: 'error', message: 'User not found.' });
            }
            if (!user.rows[0].is_active) {
                return res.status(403).json({ status: 'error', message: 'This account is currently suspended.' });
            }
            let targetTask = await pool.query(
                `SELECT id FROM daily_tasks
                 WHERE (id = $1 OR source_task_id = $1)
                 ORDER BY CASE WHEN id = $1 THEN 0 ELSE 1 END
                 LIMIT 1`,
                [taskId]
            );
            if (targetTask.rowCount === 0) {
                const managed = await pool.query(
                    `SELECT id, title, description, offer_url, video_url, image_url,
                            reward_coins, COALESCE(show_in_daily_tasks, FALSE) AS show_in_daily_tasks
                     FROM admin_managed_tasks WHERE id = $1 AND is_active = TRUE LIMIT 1`,
                    [taskId]
                );
                if (managed.rowCount && managed.rowCount > 0) {
                    const row = managed.rows[0];
                    targetTask = await pool.query(
                        `INSERT INTO daily_tasks
                            (title, description, task_url, instruction_video_url, image_url,
                             reward_coins, sort_order, is_active, source_task_id)
                         VALUES ($1, $2, $3, $4, $5, $6, 0, $7, $8)
                         RETURNING id`,
                        [
                            row.title,
                            row.description ?? '',
                            row.offer_url,
                            row.video_url ?? '',
                            row.image_url ?? '',
                            Number(row.reward_coins) || 0,
                            Boolean(row.show_in_daily_tasks),
                            row.id,
                        ]
                    );
                }
            }
            const resolvedTaskId = targetTask.rows[0]?.id;
            if (!resolvedTaskId) {
                return res.status(404).json({ status: 'error', message: 'This daily task is unavailable.' });
            }
            const result = await pool.query(
                `INSERT INTO daily_task_submissions (user_id, task_id, task_day, proof_url)
                 VALUES ($1, $2, CURRENT_DATE, $3)
                 ON CONFLICT (user_id, task_id, task_day) DO UPDATE
                    SET proof_url = EXCLUDED.proof_url, status = 'pending',
                        admin_note = '', reviewed_at = NULL, updated_at = NOW()
                    WHERE daily_task_submissions.status = 'rejected'
                 RETURNING id, status`,
                [userId, resolvedTaskId, proofUrl]
            );
            if (result.rowCount === 0) {
                return res.status(409).json({
                    status: 'error',
                    message: 'You already submitted this task today. Check its review status.',
                });
            }
            return res.status(201).json({
                status: 'success',
                message: 'Screenshot submitted for admin review.',
                submission: result.rows[0],
            });
        } catch (error) {
            console.error('Daily task proof submission failed:', error);
            return res.status(500).json({ status: 'error', message: 'Could not submit task proof.' });
        }
    },

    redeemDiamonds: async (req: Request, res: Response) => {
        const userId = userIdFrom(req.body?.userId);
        const diamondsToRedeem = req.body?.diamonds;
        if (!userId || !Number.isSafeInteger(diamondsToRedeem) || diamondsToRedeem < 1) {
            return res.status(400).json({
                status: 'error',
                message: 'Provide a user ID and a positive whole number of diamonds.',
            });
        }

        let client: PoolClient | undefined;
        try {
            client = await pool.connect();
            await client.query('BEGIN');
            const user = await client.query(
                `SELECT is_active FROM users WHERE user_id = $1 FOR UPDATE`,
                [userId]
            );
            if (user.rowCount === 0) {
                await client.query('ROLLBACK');
                return res.status(404).json({ status: 'error', message: 'User not found.' });
            }
            if (!user.rows[0].is_active) {
                await client.query('ROLLBACK');
                return res.status(403).json({ status: 'error', message: 'This account is currently suspended.' });
            }
            const balanceResult = await client.query(
                `SELECT COALESCE(SUM(amount), 0) AS balance
                 FROM diamond_wallet_entries WHERE user_id = $1`,
                [userId]
            );
            const diamondBalance = Number(balanceResult.rows[0].balance);
            if (diamondsToRedeem > diamondBalance) {
                await client.query('ROLLBACK');
                return res.status(400).json({ status: 'error', message: 'Not enough diamonds to redeem.' });
            }

            const coins = diamondsToRedeem * COINS_PER_DIAMOND;
            const updatedUser = await client.query(
                `UPDATE users SET wallet_balance = wallet_balance + $1
                 WHERE user_id = $2 RETURNING wallet_balance`,
                [coins, userId]
            );
            await client.query(
                `INSERT INTO diamond_wallet_entries (user_id, amount, entry_type)
                 VALUES ($1, $2, 'redemption')`,
                [userId, -diamondsToRedeem]
            );
            await client.query(
                `INSERT INTO transactions
                    (user_id, amount, transaction_type, source, balance_after)
                 VALUES ($1, $2, 'diamond_redemption', $3, $4)`,
                [userId, coins, `Redeemed ${diamondsToRedeem} diamonds`, updatedUser.rows[0].wallet_balance]
            );
            await client.query('COMMIT');
            return res.status(200).json({
                status: 'success',
                diamonds: diamondBalance - diamondsToRedeem,
                coins_credited: coins,
                wallet_balance: updatedUser.rows[0].wallet_balance,
            });
        } catch (error) {
            if (client) {
                await client.query('ROLLBACK').catch((rollbackError: Error) => {
                    console.error('Diamond redemption rollback failed:', rollbackError.message);
                });
            }
            console.error('Diamond redemption failed:', error);
            return res.status(500).json({ status: 'error', message: 'Could not redeem diamonds.' });
        } finally {
            client?.release();
        }
    },
};
