import { Request, Response } from 'express';
import { PoolClient } from 'pg';
import pool from '../config/db';

const isSecureUrl = (value: unknown): value is string => {
    if (typeof value !== 'string') return false;
    try {
        return new URL(value).protocol === 'https:';
    } catch {
        return false;
    }
};

const textValue = (value: unknown): string =>
    typeof value === 'string' ? value.trim() : '';

export const DailyTaskAdminController = {
    getUserHistory: async (req: Request, res: Response) => {
        const userId = textValue(req.params.userId);
        if (!userId || userId.length > 200) {
            return res.status(400).json({ status: 'error', message: 'Provide a valid user ID.' });
        }
        try {
            const user = await pool.query(
                `SELECT user_id, full_name, email, wallet_balance
                 FROM users WHERE user_id::TEXT = $1`,
                [userId]
            );
            if (user.rowCount === 0) {
                return res.status(404).json({ status: 'error', message: 'User not found.' });
            }
            const [transactions, submissions, diamonds] = await Promise.all([
                pool.query(
                    `SELECT amount, transaction_type, source, balance_after, created_at
                     FROM transactions WHERE user_id::TEXT = $1
                     ORDER BY created_at DESC LIMIT 200`,
                    [userId]
                ),
                pool.query(
                    `SELECT s.task_day, s.status, s.admin_note, s.proof_url, s.created_at,
                            s.reviewed_at, t.title AS task_title, t.reward_coins
                     FROM daily_task_submissions s
                     JOIN daily_tasks t ON t.id = s.task_id
                     WHERE s.user_id = $1 ORDER BY s.task_day DESC, s.created_at DESC
                     LIMIT 200`,
                    [userId]
                ),
                pool.query(
                    `SELECT amount, entry_type, source_month, created_at
                     FROM diamond_wallet_entries WHERE user_id = $1
                     ORDER BY created_at DESC LIMIT 100`,
                    [userId]
                ),
            ]);
            return res.status(200).json({
                status: 'success',
                user: user.rows[0],
                transactions: transactions.rows,
                task_submissions: submissions.rows,
                diamond_history: diamonds.rows,
            });
        } catch (error) {
            console.error('Admin user history failed:', error);
            return res.status(500).json({ status: 'error', message: 'Could not load user history.' });
        }
    },

    listTasks: async (_req: Request, res: Response) => {
        try {
            const result = await pool.query(
                `SELECT id, title, description, task_url, instruction_video_url,
                        image_url, reward_coins, sort_order, is_active, created_at
                 FROM daily_tasks ORDER BY sort_order, id`
            );
            return res.status(200).json({ status: 'success', tasks: result.rows });
        } catch (error) {
            console.error('Admin daily task list failed:', error);
            return res.status(500).json({ status: 'error', message: 'Could not load daily tasks.' });
        }
    },

    saveTask: async (req: Request, res: Response) => {
        const id = req.params.taskId ? Number(req.params.taskId) : null;
        const title = textValue(req.body?.title);
        const description = textValue(req.body?.description);
        const taskUrl = textValue(req.body?.task_url);
        const instructionVideoUrl = textValue(req.body?.instruction_video_url);
        const rewardCoins = req.body?.reward_coins;
        const sortOrder = req.body?.sort_order ?? 0;
        const isActive = req.body?.is_active ?? true;
        if ((id !== null && (!Number.isSafeInteger(id) || id < 1)) ||
            title.length < 2 || title.length > 120 ||
            description.length > 2000 ||
            !isSecureUrl(taskUrl) ||
            (instructionVideoUrl !== '' && !isSecureUrl(instructionVideoUrl)) ||
            !Number.isSafeInteger(rewardCoins) || rewardCoins < 1 || rewardCoins > 1_000_000 ||
            !Number.isSafeInteger(sortOrder) || sortOrder < 0 || sortOrder > 10_000 ||
            typeof isActive !== 'boolean') {
            return res.status(400).json({
                status: 'error',
                message: 'Check the title, HTTPS task/video links, positive coin reward, sort order and active status.',
            });
        }

        try {
            const result = id === null
                ? await pool.query(
                    `INSERT INTO daily_tasks
                        (title, description, task_url, instruction_video_url,
                         reward_coins, sort_order, is_active)
                     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
                    [title, description, taskUrl, instructionVideoUrl, rewardCoins, sortOrder, isActive]
                )
                : await pool.query(
                    `UPDATE daily_tasks
                     SET title = $1, description = $2, task_url = $3,
                         instruction_video_url = $4, reward_coins = $5,
                         sort_order = $6, is_active = $7, updated_at = NOW()
                     WHERE id = $8 RETURNING *`,
                    [title, description, taskUrl, instructionVideoUrl, rewardCoins, sortOrder, isActive, id]
                );
            if (result.rowCount === 0) {
                return res.status(404).json({ status: 'error', message: 'Daily task not found.' });
            }
            await pool.query(
                `INSERT INTO admin_audit_log (action, target_type, target_id, details)
                 VALUES ($1, 'daily_task', $2, $3)`,
                [id === null ? 'daily_task_created' : 'daily_task_updated',
                    String(result.rows[0].id), JSON.stringify({
                        title, reward_coins: rewardCoins, is_active: isActive,
                    })]
            );
            return res.status(200).json({ status: 'success', task: result.rows[0] });
        } catch (error) {
            console.error('Admin daily task save failed:', error);
            return res.status(500).json({ status: 'error', message: 'Could not save daily task.' });
        }
    },

    deleteTask: async (req: Request, res: Response) => {
        const taskId = Number(req.params.taskId);
        if (!Number.isSafeInteger(taskId) || taskId < 1) {
            return res.status(400).json({ status: 'error', message: 'A valid daily task ID is required.' });
        }
        try {
            const submissions = await pool.query(
                'SELECT 1 FROM daily_task_submissions WHERE task_id = $1 LIMIT 1',
                [taskId]
            );
            const result = submissions.rowCount && submissions.rowCount > 0
                ? await pool.query(
                    'UPDATE daily_tasks SET is_active = FALSE, updated_at = NOW() WHERE id = $1 RETURNING id',
                    [taskId]
                )
                : await pool.query(
                    'DELETE FROM daily_tasks WHERE id = $1 RETURNING id',
                    [taskId]
                );
            if (result.rowCount === 0) {
                return res.status(404).json({ status: 'error', message: 'Daily task not found.' });
            }
            return res.status(200).json({ status: 'success' });
        } catch (error) {
            console.error('Admin daily task delete failed:', error);
            return res.status(500).json({ status: 'error', message: 'Could not delete daily task.' });
        }
    },

    listSubmissions: async (req: Request, res: Response) => {
        const status = textValue(req.query.status) || 'pending';
        if (!['pending', 'approved', 'rejected', 'all'].includes(status)) {
            return res.status(400).json({ status: 'error', message: 'Choose a valid submission status.' });
        }
        try {
            const result = await pool.query(
                `SELECT s.id, s.user_id, u.full_name, u.email, s.task_id, t.title AS task_title,
                        t.reward_coins, s.task_day, s.proof_url, s.status, s.admin_note,
                        s.created_at, s.reviewed_at
                 FROM daily_task_submissions s
                 JOIN users u ON u.user_id::TEXT = s.user_id
                 JOIN daily_tasks t ON t.id = s.task_id
                 WHERE ($1 = 'all' OR s.status = $1)
                 ORDER BY CASE WHEN s.status = 'pending' THEN 0 ELSE 1 END,
                          s.created_at DESC
                 LIMIT 200`,
                [status]
            );
            return res.status(200).json({ status: 'success', submissions: result.rows });
        } catch (error) {
            console.error('Admin daily task submissions failed:', error);
            return res.status(500).json({ status: 'error', message: 'Could not load task submissions.' });
        }
    },

    reviewSubmission: async (req: Request, res: Response) => {
        const submissionId = Number(req.params.submissionId);
        const status = textValue(req.body?.status);
        const adminNote = textValue(req.body?.admin_note);
        if (!Number.isSafeInteger(submissionId) || submissionId < 1 ||
            !['approved', 'rejected'].includes(status) || adminNote.length > 500) {
            return res.status(400).json({ status: 'error', message: 'Provide a valid review decision and note.' });
        }

        let client: PoolClient | undefined;
        try {
            client = await pool.connect();
            await client.query('BEGIN');
            const submission = await client.query(
                `SELECT s.user_id, s.task_id, s.task_day, s.status, t.title,
                        t.reward_coins, t.source_task_id
                 FROM daily_task_submissions s
                 JOIN daily_tasks t ON t.id = s.task_id
                 WHERE s.id = $1 FOR UPDATE OF s, t`,
                [submissionId]
            );
            if (submission.rowCount === 0) {
                await client.query('ROLLBACK');
                return res.status(404).json({ status: 'error', message: 'Submission not found.' });
            }
            const item = submission.rows[0];
            if (item.status !== 'pending') {
                await client.query('ROLLBACK');
                return res.status(409).json({ status: 'error', message: 'This submission has already been reviewed.' });
            }
            if (status === 'approved') {
                const user = await client.query(
                    `UPDATE users SET wallet_balance = wallet_balance + $1
                     WHERE user_id::TEXT = $2 AND is_active = TRUE
                     RETURNING wallet_balance`,
                    [item.reward_coins, item.user_id]
                );
                if (user.rowCount === 0) {
                    await client.query('ROLLBACK');
                    return res.status(409).json({
                        status: 'error',
                        message: 'The user is unavailable or suspended; the task reward was not credited.',
                    });
                }
                await client.query(
                    `INSERT INTO transactions
                        (user_id, amount, transaction_type, source, balance_after)
                     VALUES ($1, $2, 'task', $3, $4)`,
                    [item.user_id, item.reward_coins,
                        `Daily task: ${item.title}`, user.rows[0].wallet_balance]
                );
                await client.query(
                    `INSERT INTO user_completed_tasks
                        (user_id, completion_key, task_title, source_type, reward_coins, completed_at)
                     VALUES ($1, $2, $3, 'daily_task', $4, NOW())
                     ON CONFLICT (user_id, completion_key) DO NOTHING`,
                    [
                        item.user_id,
                        `daily:${item.task_id}:${item.task_day}`,
                        item.title,
                        item.reward_coins,
                    ]
                );
                if (item.source_task_id !== null) {
                    await client.query(
                        `INSERT INTO task_completions (user_id, completion_key)
                         VALUES ($1, $2)
                         ON CONFLICT (user_id, completion_key) DO NOTHING`,
                        [item.user_id, `managed:${item.source_task_id}`]
                    );
                }
            }
            await client.query(
                `UPDATE daily_task_submissions
                 SET status = $1, admin_note = $2, reviewed_at = NOW(), updated_at = NOW()
                 WHERE id = $3`,
                [status, adminNote, submissionId]
            );
            await client.query(
                `INSERT INTO admin_audit_log (action, target_type, target_id, details)
                 VALUES ($1, 'daily_task_submission', $2, $3)`,
                [`daily_task_${status}`, String(submissionId), JSON.stringify({
                    user_id: item.user_id, task_id: item.task_id, task_day: item.task_day,
                    reward_coins: status === 'approved' ? item.reward_coins : 0,
                    admin_note: adminNote,
                })]
            );
            await client.query('COMMIT');
            return res.status(200).json({
                status: 'success',
                message: status === 'approved' ? 'Task approved and coins credited.' : 'Task rejected.',
            });
        } catch (error) {
            if (client) {
                await client.query('ROLLBACK').catch((rollbackError: Error) => {
                    console.error('Daily task review rollback failed:', rollbackError.message);
                });
            }
            console.error('Admin daily task review failed:', error);
            return res.status(500).json({ status: 'error', message: 'Could not review task submission.' });
        } finally {
            client?.release();
        }
    },
};
