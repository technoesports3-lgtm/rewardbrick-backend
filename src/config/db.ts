import { Pool } from 'pg';
import dotenv from 'dotenv';

dotenv.config();

console.log("[DEBUG] Database URL loaded:", process.env.DATABASE_URL ? "YES" : "NO");

const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : false
});

export const ensureDatabaseSchema = async () => {
    const deviceIdColumn = await pool.query(
        `SELECT is_nullable FROM information_schema.columns
         WHERE table_schema = current_schema()
           AND table_name = 'users'
           AND column_name = 'device_id'`
    );
    if (deviceIdColumn.rows[0]?.is_nullable === 'NO') {
        await pool.query('ALTER TABLE users ALTER COLUMN device_id DROP NOT NULL');
    }

    await pool.query(`
        ALTER TABLE users
            ADD COLUMN IF NOT EXISTS device_id TEXT,
            ADD COLUMN IF NOT EXISTS device_name TEXT,
            ADD COLUMN IF NOT EXISTS device_platform TEXT,
            ADD COLUMN IF NOT EXISTS device_bound_at TIMESTAMPTZ;

        DO $auth_schema$
        DECLARE
            user_id_type TEXT;
        BEGIN
            SELECT format_type(a.atttypid, a.atttypmod)
            INTO user_id_type
            FROM pg_attribute AS a
            WHERE a.attrelid = 'users'::regclass
              AND a.attname = 'user_id'
              AND NOT a.attisdropped;

            IF user_id_type IS NULL THEN
                RAISE EXCEPTION 'The users table must have a user_id column before auth schema initialization';
            END IF;

            EXECUTE format(
                'CREATE TABLE IF NOT EXISTS user_sessions (
                    id UUID PRIMARY KEY,
                    user_id %s NOT NULL,
                    device_id TEXT NOT NULL,
                    device_name TEXT NOT NULL DEFAULT '''',
                    device_model TEXT NOT NULL DEFAULT '''',
                    platform TEXT NOT NULL DEFAULT '''',
                    refresh_token_hash TEXT NOT NULL UNIQUE,
                    ip TEXT NOT NULL DEFAULT '''',
                    user_agent TEXT NOT NULL DEFAULT '''',
                    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                    last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                    expires_at TIMESTAMPTZ NOT NULL,
                    revoked_at TIMESTAMPTZ,
                    revoked_reason TEXT
                )',
                user_id_type
            );
            EXECUTE format(
                'CREATE TABLE IF NOT EXISTS device_access_attempts (
                    id BIGSERIAL PRIMARY KEY,
                    user_id %s NOT NULL,
                    device_id TEXT NOT NULL,
                    ip TEXT NOT NULL DEFAULT '''',
                    user_agent TEXT NOT NULL DEFAULT '''',
                    result TEXT NOT NULL,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                )',
                user_id_type
            );
            EXECUTE format(
                'CREATE TABLE IF NOT EXISTS security_events (
                    id BIGSERIAL PRIMARY KEY,
                    user_id %s NOT NULL,
                    event_type TEXT NOT NULL,
                    details JSONB NOT NULL DEFAULT ''{}''::jsonb,
                    ip TEXT NOT NULL DEFAULT '''',
                    user_agent TEXT NOT NULL DEFAULT '''',
                    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                )',
                user_id_type
            );
            EXECUTE format(
                'CREATE TABLE IF NOT EXISTS device_reset_requests (
                    id BIGSERIAL PRIMARY KEY,
                    user_id %s NOT NULL,
                    device_id TEXT NOT NULL,
                    note TEXT NOT NULL DEFAULT '''',
                    status TEXT NOT NULL DEFAULT ''pending'',
                    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                )',
                user_id_type
            );
        END;
        $auth_schema$;

        CREATE INDEX IF NOT EXISTS user_sessions_user_active_idx
            ON user_sessions (user_id, expires_at DESC)
            WHERE revoked_at IS NULL;
        CREATE INDEX IF NOT EXISTS device_access_attempts_user_created_idx
            ON device_access_attempts (user_id, created_at DESC);
        CREATE INDEX IF NOT EXISTS security_events_user_created_idx
            ON security_events (user_id, created_at DESC);
        CREATE INDEX IF NOT EXISTS device_reset_requests_status_created_idx
            ON device_reset_requests (status, created_at DESC);
        CREATE UNIQUE INDEX IF NOT EXISTS users_email_case_insensitive_uidx
            ON users (LOWER(email));
    `);

    await pool.query(`
        ALTER TABLE tasks
            ADD COLUMN IF NOT EXISTS task_type TEXT NOT NULL DEFAULT 'direct',
            ADD COLUMN IF NOT EXISTS provider_name TEXT DEFAULT 'internal',
            ADD COLUMN IF NOT EXISTS reward_coins INTEGER;
    `);

    await pool.query(`
        CREATE TABLE IF NOT EXISTS provider_configs (
            id SERIAL PRIMARY KEY,
            provider_name TEXT NOT NULL UNIQUE,
            base_url TEXT NOT NULL,
            secret_key TEXT NOT NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
    `);

    await pool.query(`
        CREATE TABLE IF NOT EXISTS transactions (
            id SERIAL PRIMARY KEY,
            user_id TEXT NOT NULL,
            amount NUMERIC(12,2) NOT NULL DEFAULT 0,
            transaction_type TEXT NOT NULL DEFAULT 'credit',
            source TEXT,
            balance_after NUMERIC(12,2) DEFAULT 0,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        ALTER TABLE transactions
            ADD COLUMN IF NOT EXISTS id BIGSERIAL;
        CREATE UNIQUE INDEX IF NOT EXISTS transactions_id_uidx
            ON transactions (id);
    `);

    await pool.query(`
        CREATE TABLE IF NOT EXISTS withdrawals (
            id SERIAL PRIMARY KEY,
            user_id TEXT NOT NULL,
            amount_coins NUMERIC(12,2) NOT NULL DEFAULT 0,
            amount_in_rupees NUMERIC(12,2) NOT NULL DEFAULT 0,
            method TEXT NOT NULL DEFAULT 'upi',
            upi_id TEXT,
            qr_code_url TEXT NOT NULL DEFAULT '',
            status TEXT NOT NULL DEFAULT 'pending',
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            completed_at TIMESTAMPTZ
        );
    `);

    await pool.query(`
        CREATE TABLE IF NOT EXISTS activity_logs (
            id SERIAL PRIMARY KEY,
            user_id TEXT NOT NULL,
            activity_type TEXT NOT NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
    `);

    await pool.query(`
        ALTER TABLE users
            ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE;
        ALTER TABLE provider_configs
            ADD COLUMN IF NOT EXISTS reward_coins INTEGER,
            ADD COLUMN IF NOT EXISTS user_share_percent INTEGER NOT NULL DEFAULT 50;
        UPDATE provider_configs
        SET reward_coins = 400
        WHERE provider_name = 'admantum' AND reward_coins IS NULL;
        CREATE TABLE IF NOT EXISTS admin_managed_tasks (
            id SERIAL PRIMARY KEY,
            title TEXT NOT NULL,
            description TEXT NOT NULL DEFAULT '',
            provider_name TEXT NOT NULL DEFAULT 'custom',
            offer_url TEXT NOT NULL,
            image_url TEXT NOT NULL DEFAULT '',
            video_url TEXT NOT NULL DEFAULT '',
            open_in TEXT NOT NULL DEFAULT 'auto',
            reward_coins INTEGER NOT NULL DEFAULT 0,
            is_active BOOLEAN NOT NULL DEFAULT TRUE,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE TABLE IF NOT EXISTS daily_tasks (
            id SERIAL PRIMARY KEY,
            title TEXT NOT NULL,
            description TEXT NOT NULL DEFAULT '',
            task_url TEXT NOT NULL,
            instruction_video_url TEXT NOT NULL DEFAULT '',
            reward_coins INTEGER NOT NULL CHECK (reward_coins >= 0),
            sort_order INTEGER NOT NULL DEFAULT 0,
            is_active BOOLEAN NOT NULL DEFAULT TRUE,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE TABLE IF NOT EXISTS daily_task_submissions (
            id BIGSERIAL PRIMARY KEY,
            user_id TEXT NOT NULL,
            task_id INTEGER NOT NULL REFERENCES daily_tasks(id),
            task_day DATE NOT NULL,
            proof_url TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'pending'
                CHECK (status IN ('pending', 'approved', 'rejected')),
            admin_note TEXT NOT NULL DEFAULT '',
            reviewed_at TIMESTAMPTZ,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            UNIQUE (user_id, task_id, task_day)
        );
        CREATE TABLE IF NOT EXISTS diamond_wallet_entries (
            id BIGSERIAL PRIMARY KEY,
            user_id TEXT NOT NULL,
            amount INTEGER NOT NULL CHECK (amount <> 0),
            entry_type TEXT NOT NULL CHECK (entry_type IN ('monthly_award', 'redemption')),
            source_month DATE,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE UNIQUE INDEX IF NOT EXISTS diamond_monthly_award_once_idx
            ON diamond_wallet_entries (user_id, source_month)
            WHERE entry_type = 'monthly_award';
        CREATE INDEX IF NOT EXISTS daily_task_submissions_review_idx
            ON daily_task_submissions (status, created_at DESC);
        CREATE INDEX IF NOT EXISTS daily_task_submissions_user_day_idx
            ON daily_task_submissions (user_id, task_day DESC);
        ALTER TABLE admin_managed_tasks
            ADD COLUMN IF NOT EXISTS open_in TEXT NOT NULL DEFAULT 'auto',
            ADD COLUMN IF NOT EXISTS video_url TEXT NOT NULL DEFAULT '',
            ADD COLUMN IF NOT EXISTS show_in_daily_tasks BOOLEAN NOT NULL DEFAULT FALSE,
            ADD COLUMN IF NOT EXISTS external_offer_id TEXT NOT NULL DEFAULT '';
        ALTER TABLE daily_tasks
            ADD COLUMN IF NOT EXISTS image_url TEXT NOT NULL DEFAULT '',
            ADD COLUMN IF NOT EXISTS source_task_id INTEGER;
        ALTER TABLE redeem_cards
            ADD COLUMN IF NOT EXISTS image_url TEXT NOT NULL DEFAULT '';
        CREATE TABLE IF NOT EXISTS admin_audit_log (
            id BIGSERIAL PRIMARY KEY,
            action TEXT NOT NULL,
            target_type TEXT NOT NULL,
            target_id TEXT NOT NULL,
            details JSONB NOT NULL DEFAULT '{}'::JSONB,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE TABLE IF NOT EXISTS dashboard_banners (
            id SERIAL PRIMARY KEY,
            title TEXT NOT NULL,
            subtitle TEXT NOT NULL DEFAULT '',
            icon_name TEXT NOT NULL DEFAULT 'celebration',
            accent_color TEXT NOT NULL DEFAULT '#087D74',
            image_url TEXT NOT NULL DEFAULT '',
            target_url TEXT NOT NULL DEFAULT '',
            sort_order INTEGER NOT NULL DEFAULT 0,
            is_active BOOLEAN NOT NULL DEFAULT TRUE,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        ALTER TABLE dashboard_banners
            ADD COLUMN IF NOT EXISTS image_url TEXT NOT NULL DEFAULT '',
            ADD COLUMN IF NOT EXISTS target_url TEXT NOT NULL DEFAULT '';
        CREATE TABLE IF NOT EXISTS affiliate_posts (
            id SERIAL PRIMARY KEY,
            title TEXT NOT NULL,
            message TEXT NOT NULL DEFAULT '',
            promo_code TEXT NOT NULL DEFAULT '',
            image_url TEXT NOT NULL DEFAULT '',
            destination_url TEXT NOT NULL,
            sort_order INTEGER NOT NULL DEFAULT 0,
            is_active BOOLEAN NOT NULL DEFAULT TRUE,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        ALTER TABLE affiliate_posts
            ADD COLUMN IF NOT EXISTS promo_code TEXT NOT NULL DEFAULT '';
        CREATE TABLE IF NOT EXISTS social_links (
            id SERIAL PRIMARY KEY,
            title TEXT NOT NULL,
            image_url TEXT NOT NULL DEFAULT '',
            link_url TEXT NOT NULL,
            sort_order INTEGER NOT NULL DEFAULT 0,
            is_active BOOLEAN NOT NULL DEFAULT TRUE,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE TABLE IF NOT EXISTS redeem_cards (
            id SERIAL PRIMARY KEY,
            title TEXT NOT NULL,
            denomination_inr INTEGER NOT NULL,
            coins_required INTEGER NOT NULL,
            minimum_coins INTEGER NOT NULL DEFAULT 1000,
            sort_order INTEGER NOT NULL DEFAULT 0,
            is_active BOOLEAN NOT NULL DEFAULT TRUE,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            UNIQUE (title, denomination_inr)
        );
        CREATE TABLE IF NOT EXISTS app_content (
            content_key TEXT PRIMARY KEY,
            content TEXT NOT NULL DEFAULT '',
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE TABLE IF NOT EXISTS admin_notifications (
            id BIGSERIAL PRIMARY KEY,
            title TEXT NOT NULL,
            message TEXT NOT NULL,
            target_url TEXT NOT NULL DEFAULT '',
            provider_notification_id TEXT,
            recipients INTEGER NOT NULL DEFAULT 0,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE TABLE IF NOT EXISTS dashboard_banner_cleanup_migration (
            id BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (id),
            applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE TABLE IF NOT EXISTS provider_coin_conversion_migration (
            id BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (id),
            applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE TABLE IF NOT EXISTS redeem_card_coin_conversion_migration (
            id BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (id),
            applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        ALTER TABLE withdrawals
            ADD COLUMN IF NOT EXISTS amount_coins NUMERIC(12,2) NOT NULL DEFAULT 0,
            ADD COLUMN IF NOT EXISTS amount_in_rupees NUMERIC(12,2) NOT NULL DEFAULT 0,
            ADD COLUMN IF NOT EXISTS method TEXT NOT NULL DEFAULT 'upi',
            ADD COLUMN IF NOT EXISTS upi_id TEXT,
            ADD COLUMN IF NOT EXISTS qr_code_url TEXT NOT NULL DEFAULT '',
            ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'pending',
            ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ,
            ADD COLUMN IF NOT EXISTS redeem_card_id INTEGER REFERENCES redeem_cards(id),
            ADD COLUMN IF NOT EXISTS voucher_reference TEXT;
        DO $withdrawal_schema$
        BEGIN
            IF EXISTS (
                SELECT 1 FROM information_schema.columns
                WHERE table_schema = current_schema()
                  AND table_name = 'withdrawals'
                  AND column_name = 'amount'
            ) THEN
                EXECUTE 'UPDATE withdrawals SET amount_coins = amount::NUMERIC
                         WHERE amount_coins = 0 AND amount IS NOT NULL';
            END IF;
        END;
        $withdrawal_schema$;
        CREATE INDEX IF NOT EXISTS transactions_user_created_idx
            ON transactions (user_id, created_at DESC);
        CREATE INDEX IF NOT EXISTS withdrawals_user_created_idx
            ON withdrawals (user_id, created_at DESC);
    `);
    await pool.query(`
        DO $daily_bonus_schema$
        DECLARE
            user_id_type TEXT;
            session_user_id_type TEXT;
        BEGIN
            SELECT format_type(a.atttypid, a.atttypmod)
            INTO user_id_type
            FROM pg_attribute AS a
            WHERE a.attrelid = 'users'::regclass
              AND a.attname = 'user_id'
              AND NOT a.attisdropped;

            IF user_id_type IS NULL THEN
                RAISE EXCEPTION 'The users table must have a user_id column before daily bonus schema initialization';
            END IF;

            EXECUTE format(
                'CREATE TABLE IF NOT EXISTS daily_bonus_sessions (
                    id TEXT PRIMARY KEY,
                    user_id %s NOT NULL,
                    reward_day DATE NOT NULL,
                    verified_ads INTEGER NOT NULL DEFAULT 0,
                    status TEXT NOT NULL DEFAULT ''pending''
                        CHECK (status IN (''pending'', ''claimed'', ''expired'')),
                    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                    UNIQUE (user_id, reward_day)
                )',
                user_id_type
            );

            SELECT format_type(a.atttypid, a.atttypmod)
            INTO session_user_id_type
            FROM pg_attribute AS a
            WHERE a.attrelid = 'daily_bonus_sessions'::regclass
              AND a.attname = 'user_id'
              AND NOT a.attisdropped;

            IF session_user_id_type IS DISTINCT FROM user_id_type THEN
                ALTER TABLE daily_bonus_sessions
                    DROP CONSTRAINT IF EXISTS daily_bonus_sessions_user_id_fkey;
                EXECUTE format(
                    'ALTER TABLE daily_bonus_sessions
                     ALTER COLUMN user_id TYPE %s USING user_id::%s',
                    user_id_type,
                    user_id_type
                );
            END IF;

            IF NOT EXISTS (
                SELECT 1
                FROM pg_constraint
                WHERE conrelid = 'daily_bonus_sessions'::regclass
                  AND conname = 'daily_bonus_sessions_user_id_fkey'
            ) THEN
                ALTER TABLE daily_bonus_sessions
                    ADD CONSTRAINT daily_bonus_sessions_user_id_fkey
                    FOREIGN KEY (user_id) REFERENCES users(user_id);
            END IF;
        END;
        $daily_bonus_schema$;

        CREATE TABLE IF NOT EXISTS daily_bonus_ad_events (
            transaction_id TEXT PRIMARY KEY,
            session_id TEXT NOT NULL REFERENCES daily_bonus_sessions(id),
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE TABLE IF NOT EXISTS provider_postback_events (
            id BIGSERIAL PRIMARY KEY,
            provider_name TEXT NOT NULL,
            transaction_id TEXT NOT NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            UNIQUE (provider_name, transaction_id)
        );
        CREATE TABLE IF NOT EXISTS task_completions (
            id BIGSERIAL PRIMARY KEY,
            user_id TEXT NOT NULL,
            completion_key TEXT NOT NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            UNIQUE (user_id, completion_key)
        );
        CREATE INDEX IF NOT EXISTS task_completions_user_idx
            ON task_completions (user_id, created_at DESC);
        INSERT INTO task_completions (user_id, completion_key)
        SELECT DISTINCT s.user_id, 'managed:' || t.source_task_id::TEXT
        FROM daily_task_submissions s
        JOIN daily_tasks t ON t.id = s.task_id
        WHERE s.status = 'approved' AND t.source_task_id IS NOT NULL
        ON CONFLICT (user_id, completion_key) DO NOTHING;
        CREATE TABLE IF NOT EXISTS user_completed_tasks (
            id BIGSERIAL PRIMARY KEY,
            user_id TEXT NOT NULL,
            completion_key TEXT NOT NULL,
            task_title TEXT NOT NULL,
            source_type TEXT NOT NULL CHECK (source_type IN ('daily_task', 'offerwall')),
            reward_coins INTEGER NOT NULL DEFAULT 0,
            completed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            UNIQUE (user_id, completion_key)
        );
        CREATE INDEX IF NOT EXISTS user_completed_tasks_user_date_idx
            ON user_completed_tasks (user_id, completed_at DESC);
        INSERT INTO user_completed_tasks
            (user_id, completion_key, task_title, source_type, reward_coins, completed_at)
        SELECT s.user_id,
               'daily:' || s.task_id::TEXT || ':' || s.task_day::TEXT,
               t.title,
               'daily_task',
               t.reward_coins,
               COALESCE(s.reviewed_at, s.created_at)
        FROM daily_task_submissions s
        JOIN daily_tasks t ON t.id = s.task_id
        WHERE s.status = 'approved'
        ON CONFLICT (user_id, completion_key) DO NOTHING;
        INSERT INTO user_completed_tasks
            (user_id, completion_key, task_title, source_type, reward_coins, completed_at)
        SELECT t.user_id,
               'legacy-offer:' || t.id::TEXT,
               COALESCE(NULLIF(BTRIM(REGEXP_REPLACE(t.source, '^Offerwall - ', '')), ''), 'Offerwall task'),
               'offerwall',
               GREATEST(0, FLOOR(t.amount))::INTEGER,
               t.created_at
        FROM transactions t
        WHERE t.amount > 0 AND t.source ILIKE 'Offerwall - %'
        ON CONFLICT (user_id, completion_key) DO NOTHING;
    `);
    const providerCoinMigration = await pool.query(
        `INSERT INTO provider_coin_conversion_migration DEFAULT VALUES
         ON CONFLICT DO NOTHING RETURNING id`
    );
    if (providerCoinMigration.rowCount) {
        await pool.query(
            `UPDATE provider_configs SET reward_coins = 400
             WHERE provider_name = 'admantum' AND reward_coins = 4000`
        );
    }
    const redeemCardCoinMigration = await pool.query(
        `INSERT INTO redeem_card_coin_conversion_migration DEFAULT VALUES
         ON CONFLICT DO NOTHING RETURNING id`
    );
    if (redeemCardCoinMigration.rowCount) {
        await pool.query(
            `UPDATE redeem_cards
             SET coins_required = denomination_inr * 100,
                 minimum_coins = GREATEST(minimum_coins, denomination_inr * 100, 2500),
                 updated_at = NOW()
             WHERE coins_required <> denomination_inr * 100
                OR minimum_coins < denomination_inr * 100
                OR minimum_coins < 2500`
        );
    }
    await pool.query(
        `INSERT INTO redeem_cards
            (title, denomination_inr, coins_required, minimum_coins, image_url, sort_order, is_active)
         SELECT 'Free Fire ₹25', 25, 2500, 2500, '', 0, TRUE
         WHERE NOT EXISTS (
            SELECT 1 FROM redeem_cards
            WHERE LOWER(title) LIKE '%free fire%' AND denomination_inr = 25
         )`
    );
    const cleanupDemoBanners = await pool.query(
        `INSERT INTO dashboard_banner_cleanup_migration DEFAULT VALUES
         ON CONFLICT DO NOTHING RETURNING id`
    );
    if (cleanupDemoBanners.rowCount) {
        await pool.query(`
            DELETE FROM dashboard_banners
            WHERE (title, subtitle, icon_name, accent_color, sort_order) IN (
                ('REFERRAL CONTEST', 'Invite friends and unlock bonus coins.', 'people', '#00796B', 0),
                ('REFERRAL CONTEST', 'Your network could be your next reward.', 'trophy', '#AD1457', 1),
                ('REFERRAL CONTEST', 'Share. Earn. Repeat.', 'share', '#EF6C00', 2)
            );
        `);
    }

    await pool.query(`
        INSERT INTO provider_configs (provider_name, base_url, secret_key)
        VALUES
            ('cpx_research', 'https://offers.cpx-research.com/index.php?app_id=52007&ext_user_id={userId}', ''),
            ('admantum', 'https://offers.admantum.com/track?user_id={userId}', ''),
            ('gamezop', 'https://pwa.gamezop.com/g/RewardBrick', '')
        ON CONFLICT (provider_name) DO NOTHING;
    `);

    await pool.query(
        `UPDATE provider_configs SET secret_key = ''
         WHERE secret_key IN ('cpx_secret_777', 'cpx_research_secret_777', 'admantum_secret_777')`
    );

    const providerSecrets = [
        ['cpx_research', process.env.CPX_RESEARCH_POSTBACK_SECRET],
        ['admantum', process.env.ADMANTUM_POSTBACK_SECRET],
    ] as const;
    for (const [providerName, secret] of providerSecrets) {
        if (secret) {
            await pool.query(
                `UPDATE provider_configs SET secret_key = $1
                 WHERE provider_name = $2 AND secret_key = ''`,
                [secret, providerName]
            );
        }
    }
};

pool.query('SELECT NOW()', (err, res) => {
    if (err) {
        console.error('[DATABASE] Connection Error ❌:', err.message);
    } else {
        console.log('[DATABASE] Successfully connected to PostgreSQL Database! 🧱');
        console.log('[DATABASE] Server Time:', res.rows[0].now);
    }
});

export const databaseReady = ensureDatabaseSchema();
databaseReady.catch((error: Error) => {
    console.error('[DATABASE] Schema initialization failed:', error.message);
});

export default pool;