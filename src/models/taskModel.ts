import pool from '../config/db';

export const TaskModel = {
    getAllTasks: async () => {
        const res = await pool.query('SELECT * FROM tasks WHERE status = $1 ORDER BY created_at DESC', ['active']);
        return res.rows;
    },
    getProviderConfigs: async () => {
        const res = await pool.query(
            'SELECT provider_name, base_url, reward_coins, COALESCE(user_share_percent, 50) AS user_share_percent FROM provider_configs ORDER BY provider_name ASC'
        );
        return res.rows;
    },
    getProviderConfig: async (providerName: string) => {
        const res = await pool.query(
            'SELECT provider_name, base_url, secret_key FROM provider_configs WHERE provider_name = $1',
            [providerName]
        );
        return res.rows[0] ?? null;
    },
    getProviderBySecret: async (secretKey: string) => {
        const res = await pool.query(
            'SELECT provider_name, reward_coins, COALESCE(user_share_percent, 50) AS user_share_percent FROM provider_configs WHERE secret_key = $1',
            [secretKey]
        );
        return res.rows[0] ?? null;
    },
    getManagedTasks: async (userId?: string | null) => {
        const res = await pool.query(
            `SELECT id, title, description, provider_name, offer_url, image_url,
                    video_url, reward_coins, is_active,
                    COALESCE(show_in_daily_tasks, FALSE) AS show_in_daily_tasks,
                    COALESCE(external_offer_id, '') AS external_offer_id
             FROM admin_managed_tasks
             WHERE is_active = TRUE
               AND ($1::TEXT IS NULL OR NOT EXISTS (
                    SELECT 1 FROM task_completions c
                    WHERE c.user_id = $1 AND c.completion_key = 'managed:' || admin_managed_tasks.id::TEXT
               ))
             ORDER BY created_at DESC`,
            [userId ?? null]
        );
        return res.rows;
    },
    getCompletedOfferKeys: async (userId?: string | null): Promise<string[]> => {
        if (!userId) return [];
        const res = await pool.query(
            `SELECT completion_key FROM task_completions
             WHERE user_id = $1 AND completion_key LIKE 'provider:%'`,
            [userId]
        );
        return res.rows.map((row) => String(row.completion_key));
    },
    getManagedTaskReward: async (taskId: number, providerName: string, externalOfferId = '') => {
        const res = await pool.query(
            `SELECT id, title, reward_coins FROM admin_managed_tasks
             WHERE provider_name = $2 AND is_active = TRUE
               AND (id = $1 OR ($3 <> '' AND external_offer_id = $3))
             ORDER BY CASE WHEN id = $1 THEN 0 ELSE 1 END
             LIMIT 1`,
            [taskId, providerName, externalOfferId]
        );
        return res.rows[0] ?? null;
    },
    recordTaskCompletion: async (userId: string, taskId: string, coins: number, meta: any) => {
        const query = `INSERT INTO user_tasks (user_id, task_id, status, rewarded_coins, postback_meta) VALUES ($1, $2, 'completed', $3, $4) RETURNING *;`;
        const res = await pool.query(query, [userId, taskId, coins, meta]);
        return res.rows[0];
    }
};