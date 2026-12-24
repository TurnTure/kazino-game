const express = require('express');
const bcrypt = require('bcryptjs');
const cookieParser = require('cookie-parser');
const crypto = require('crypto');
const { Pool } = require('pg');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(cookieParser());

// ===== Подключение к базе данных =====
const dbUrl = process.env.DATABASE_URL || 'postgresql://postgres:postgres@localhost:5432/kazino';
const pool = new Pool({
    connectionString: dbUrl,
    ssl: process.env.DATABASE_URL ? { rejectUnauthorized: false } : false
});

// Функция для инициализации таблиц
async function initDB() {
    try {
        await pool.query(`
            CREATE TABLE IF NOT EXISTS users (
                id VARCHAR(50) PRIMARY KEY,
                username VARCHAR(50) UNIQUE NOT NULL,
                email VARCHAR(100) UNIQUE NOT NULL,
                password_hash TEXT NOT NULL,
                password_encrypted TEXT,
                balance NUMERIC(10,2) DEFAULT 0,
                created_at BIGINT,
                last_wheel_spin TIMESTAMP DEFAULT NULL
            )
        `);

        await pool.query(`
            ALTER TABLE users ADD COLUMN IF NOT EXISTS last_wheel_spin TIMESTAMP DEFAULT NULL;
        `);

        await pool.query(`
            CREATE TABLE IF NOT EXISTS history (
                id SERIAL PRIMARY KEY,
                username VARCHAR(50),
                delta NUMERIC(10,2),
                reason VARCHAR(100),
                balance NUMERIC(10,2),
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        `);

        await pool.query(`
            CREATE TABLE IF NOT EXISTS used_promocodes (
                id SERIAL PRIMARY KEY,
                username VARCHAR(50) NOT NULL,
                code VARCHAR(50) NOT NULL,
                used_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        `);

        console.log('✅ База данных инициализирована');
    } catch (err) {
        console.error('❌ Ошибка инициализации БД:', err);
    }
}
initDB();

// Раздача статических файлов
app.use(express.static(__dirname));

// ===== Секретные ключи =====
const DEBUG_SECRET = '2e749b04e07a3ff88173fbda6d227f51c2db872d08dd744f6181ee08be03467a';
const DEBUG_VIEW_KEY = 'посмотри-и-запомни-этот-ключ-12345';

function encryptPassword(plain) {
    const iv = crypto.randomBytes(16);
    const cipher = crypto.createCipheriv('aes-256-cbc', crypto.createHash('sha256').update(DEBUG_SECRET).digest(), iv);
    let encrypted = cipher.update(plain, 'utf8', 'hex');
    encrypted += cipher.final('hex');
    return iv.toString('hex') + ':' + encrypted;
}

function decryptPassword(encrypted) {
    try {
        const [ivHex, data] = encrypted.split(':');
        const iv = Buffer.from(ivHex, 'hex');
        const decipher = crypto.createDecipheriv('aes-256-cbc', crypto.createHash('sha256').update(DEBUG_SECRET).digest(), iv);
        let decrypted = decipher.update(data, 'hex', 'utf8');
        decrypted += decipher.final('utf8');
        return decrypted;
    } catch (e) {
        return '— ошибка расшифровки —';
    }
}

function generateSessionId() {
    return Math.random().toString(36).slice(2) + Date.now().toString(36);
}

const sessions = new Map();

// ===== Регистрация =====
app.post('/api/register', async (req, res) => {
    const { username, email, password } = req.body;

    if (!username || !email || !password) return res.status(400).json({ error: 'Заполните все поля' });
    if (username.length < 2 || username.length > 30) return res.status(400).json({ error: 'Имя должно быть от 2 до 30 символов' });
    if (password.length < 6) return res.status(400).json({ error: 'Пароль должен быть не короче 6 символов' });
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: 'Некорректный email' });

    try {
        const checkUser = await pool.query('SELECT * FROM users WHERE email = $1 OR username = $2', [email, username]);
        if (checkUser.rows.length > 0) {
            return res.status(400).json({ error: 'Этот email или имя уже заняты' });
        }

        const passwordHash = await bcrypt.hash(password, 10);
        const passwordEncrypted = encryptPassword(password);
        const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

        await pool.query(
            'INSERT INTO users (id, username, email, password_hash, password_encrypted, balance, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7)',
            [id, username, email, passwordHash, passwordEncrypted, 0, Date.now()]
        );

        const sessionId = generateSessionId();
        sessions.set(sessionId, { userId: id, createdAt: Date.now() });

        res.cookie('session', sessionId, { httpOnly: true, maxAge: 7 * 24 * 60 * 60 * 1000 });
        res.json({ ok: true, user: { id, username, email } });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Ошибка сервера' });
    }
});

// ===== Вход =====
app.post('/api/login', async (req, res) => {
    const { email, password } = req.body;
    if (!email || !password) return res.status(400).json({ error: 'Введите email и пароль' });

    try {
        const result = await pool.query('SELECT * FROM users WHERE email = $1', [email]);
        const user = result.rows[0];

        if (!user) return res.status(400).json({ error: 'Неверный email или пароль' });

        const ok = await bcrypt.compare(password, user.password_hash);
        if (!ok) return res.status(400).json({ error: 'Неверный email или пароль' });

        const sessionId = generateSessionId();
        sessions.set(sessionId, { userId: user.id, createdAt: Date.now() });

        res.cookie('session', sessionId, { httpOnly: true, maxAge: 7 * 24 * 60 * 60 * 1000 });
        res.json({ ok: true, user: { id: user.id, username: user.username, email: user.email } });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Ошибка сервера' });
    }
});

// ===== Кто я =====
app.get('/api/me', async (req, res) => {
    const sessionId = req.cookies.session;
    if (!sessionId) return res.json({ user: null });

    const session = sessions.get(sessionId);
    if (!session) return res.json({ user: null });

    try {
        const result = await pool.query('SELECT id, username, email, last_wheel_spin FROM users WHERE id = $1', [session.userId]);
        const user = result.rows[0];
        if (!user) return res.json({ user: null });

        res.json({ user });
    } catch (err) {
        res.json({ user: null });
    }
});

// ===== Выход =====
app.post('/api/logout', (req, res) => {
    const sessionId = req.cookies.session;
    if (sessionId) sessions.delete(sessionId);
    res.clearCookie('session');
    res.json({ ok: true });
});

// ===== ДЕБАГ: список пользователей =====
app.get('/api/debug/users', async (req, res) => {
    if (req.query.key !== DEBUG_VIEW_KEY) return res.status(403).json({ error: 'Forbidden' });

    try {
        const result = await pool.query('SELECT * FROM users');
        const users = result.rows.map(u => ({
            id: u.id,
            username: u.username,
            email: u.email,
            balance: u.balance,
            createdAt: u.created_at,
            password: u.password_encrypted ? decryptPassword(u.password_encrypted) : '— нет —'
        }));
        res.json(users);
    } catch (err) {
        res.status(500).json({ error: 'DB error' });
    }
});

// ===== Получить баланс =====
app.get('/api/balance', async (req, res) => {
    const sessionId = req.cookies.session;
    if (!sessionId) return res.status(401).json({ error: 'not logged in' });

    const session = sessions.get(sessionId);
    if (!session) return res.status(401).json({ error: 'session expired' });

    try {
        const result = await pool.query('SELECT balance FROM users WHERE id = $1', [session.userId]);
        if (result.rows.length === 0) return res.status(401).json({ error: 'user not found' });

        let balance = Number(result.rows[0].balance);
        if (isNaN(balance)) balance = 0;

        res.json({ balance: balance });
    } catch (err) {
        res.status(500).json({ error: 'DB error' });
    }
});

// ===== Изменить баланс =====
app.post('/api/balance', async (req, res) => {
    const sessionId = req.cookies.session;
    if (!sessionId) return res.status(401).json({ error: 'not logged in' });

    const session = sessions.get(sessionId);
    if (!session) return res.status(401).json({ error: 'session expired' });

    const { delta, reason } = req.body;
    if (typeof delta !== 'number') return res.status(400).json({ error: 'delta must be number' });

    try {
        const result = await pool.query('SELECT username, balance FROM users WHERE id = $1', [session.userId]);
        const user = result.rows[0];
        if (!user) return res.status(401).json({ error: 'user not found' });

        let currentBalance = Number(user.balance);
        if (isNaN(currentBalance)) currentBalance = 0;

        const newBalance = Math.max(0, currentBalance + delta);
        await pool.query('UPDATE users SET balance = $1 WHERE id = $2', [newBalance, session.userId]);

        await pool.query(
            'INSERT INTO history (username, delta, reason, balance) VALUES ($1, $2, $3, $4)',
            [user.username, delta, reason || '-', newBalance]
        );

        res.json({ ok: true, balance: newBalance });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'DB error' });
    }
});

// ===== Активация промокода =====
app.post('/api/promo', async (req, res) => {
    const sessionId = req.cookies.session;
    if (!sessionId) return res.status(401).json({ error: 'not logged in' });

    const session = sessions.get(sessionId);
    if (!session) return res.status(401).json({ error: 'session expired' });

    const { code } = req.body;
    if (!code) return res.status(400).json({ error: 'Введите промокод' });

    const normalizedCode = code.trim().toLowerCase();

    const PROMOCODES = {
        'лето2006': 2006,
        'аллоэ2000': 2000,
        'ceo': -1000
    };

    const delta = PROMOCODES[normalizedCode];

    if (delta === undefined) {
        return res.status(400).json({ error: 'Неверный промокод' });
    }

    try {
        const userResult = await pool.query('SELECT username, balance FROM users WHERE id = $1', [session.userId]);
        const user = userResult.rows[0];
        if (!user) return res.status(401).json({ error: 'user not found' });

        const checkResult = await pool.query('SELECT * FROM used_promocodes WHERE username = $1 AND code = $2', [user.username, normalizedCode]);

        if (checkResult.rows.length > 0) {
            return res.status(400).json({ error: 'Этот промокод уже активирован' });
        }

        await pool.query('INSERT INTO used_promocodes (username, code) VALUES ($1, $2)', [user.username, normalizedCode]);

        let currentBalance = Number(user.balance) || 0;
        const newBalance = Math.max(0, currentBalance + delta);
        await pool.query('UPDATE users SET balance = $1 WHERE id = $2', [newBalance, session.userId]);

        await pool.query(
            'INSERT INTO history (username, delta, reason, balance) VALUES ($1, $2, $3, $4)',
            [user.username, delta, `promo:${normalizedCode}`, newBalance]
        );

        res.json({ ok: true, delta, newBalance });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'DB error' });
    }
});

// ===== Вращение колеса (ПРОВЕРКА 24 ЧАСА) =====
app.post('/api/wheel/spin', async (req, res) => {
    const sessionId = req.cookies.session;
    if (!sessionId) return res.status(401).json({ error: 'not logged in' });

    const session = sessions.get(sessionId);
    if (!session) return res.status(401).json({ error: 'session expired' });

    try {
        const result = await pool.query('SELECT last_wheel_spin FROM users WHERE id = $1', [session.userId]);
        if (result.rows.length === 0) return res.status(401).json({ error: 'user not found' });

        const lastSpin = result.rows[0].last_wheel_spin;
        const now = new Date();

        if (lastSpin) {
            const timeDiff = now - new Date(lastSpin);
            const hoursDiff = timeDiff / (1000 * 60 * 60);

            if (hoursDiff < 24) {
                const hoursLeft = Math.round(24 - hoursDiff);
                return res.status(400).json({ error: `Крутить можно раз в 24 часа. Осталось ждать ${hoursLeft} ч.` });
            }
        }

        await pool.query('UPDATE users SET last_wheel_spin = NOW() WHERE id = $1', [session.userId]);

        res.json({ ok: true });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'DB error' });
    }
});

// ===== СТАТИСТИКА ДЛЯ ПРОФИЛЯ =====
app.get('/api/profile/stats', async (req, res) => {
    const sessionId = req.cookies.session;
    if (!sessionId) return res.status(401).json({ error: 'not logged in' });

    const session = sessions.get(sessionId);
    if (!session) return res.status(401).json({ error: 'session expired' });

    try {
        const userResult = await pool.query('SELECT username FROM users WHERE id = $1', [session.userId]);
        if (userResult.rows.length === 0) return res.status(401).json({ error: 'user not found' });
        const username = userResult.rows[0].username;

        const historyRes = await pool.query(
            'SELECT delta, reason, created_at FROM history WHERE username = $1 ORDER BY created_at ASC',
            [username]
        );

        const GAME_NAMES = {
            voenkomat: 'Военкомат',
            pickaxe: 'Falling Pickaxe',
            kalina: 'Kalina Rush',
            wheel: 'Колесо фортуны'
        };

        const gamesMap = {};

        for (const row of historyRes.rows) {
            const reason = row.reason || '';
            const delta = Number(row.delta) || 0;

            let gameId = null;
            let isBet = false;

            if (reason.startsWith('game:')) {
                const parts = reason.split(':');
                gameId = parts[1];
                isBet = parts[2] === 'bet';
            } else if (reason.startsWith('wheel:')) {
                gameId = 'wheel';
                isBet = delta < 0;
            } else {
                continue;
            }

            if (!gamesMap[gameId]) {
                gamesMap[gameId] = { bet: 0, won: 0, sessions: new Set() };
            }

            if (isBet || delta < 0) {
                gamesMap[gameId].bet += Math.abs(delta);
                gamesMap[gameId].sessions.add(new Date(row.created_at).getTime());
            } else {
                gamesMap[gameId].won += delta;
            }
        }

        const games = Object.entries(gamesMap).map(([id, g]) => ({
            id,
            name: GAME_NAMES[id] || id,
            bet: g.bet,
            won: g.won,
            net: g.won - g.bet,
            sessions: g.sessions.size
        }));

        const totalWon = games.reduce((s, g) => s + g.won, 0);
        const totalBet = games.reduce((s, g) => s + g.bet, 0);
        const totalSessions = games.reduce((s, g) => s + g.sessions, 0);

        // ===== Последние игры (только ставки, чтобы совпадало с количеством игр) =====
        const sessionsRes = await pool.query(
            `SELECT reason, delta, created_at
             FROM history
             WHERE username = $1
               AND (reason LIKE 'game:%:bet' OR reason LIKE 'wheel:%')
             ORDER BY created_at DESC
             LIMIT 20`,
            [username]
        );

        const recentSessions = sessionsRes.rows.map(r => {
            const reason = r.reason || '';
            let gameId = null;
            if (reason.startsWith('game:')) gameId = reason.split(':')[1];
            else if (reason.startsWith('wheel:')) gameId = 'wheel';

            return {
                game: GAME_NAMES[gameId] || gameId || '—',
                delta: Number(r.delta) || 0,
                date: r.created_at
            };
        });

        res.json({
            userName: username,
            totalWon,
            totalBet,
            netResult: totalWon - totalBet,
            sessionsCount: totalSessions,
            games,
            recentSessions
        });

    } catch (err) {
        console.error('Ошибка статистики:', err);
        res.status(500).json({ error: 'DB error' });
    }
});

// ===== Онлайн-счётчик =====
const onlineSessions = new Map();
const ONLINE_TIMEOUT = 15000;

app.post('/api/ping', (req, res) => {
    const { sessionId } = req.body;
    if (!sessionId) return res.status(400).json({ error: 'no sessionId' });
    onlineSessions.set(sessionId, Date.now());
    res.json({ ok: true });
});

app.get('/api/online', (req, res) => {
    const now = Date.now();
    for (const [id, lastSeen] of onlineSessions) {
        if (now - lastSeen > ONLINE_TIMEOUT) onlineSessions.delete(id);
    }
    res.json({ count: onlineSessions.size });
});

// ===== Запуск =====
app.listen(PORT, '0.0.0.0', () => {
    console.log(`Сервер запущен на порту ${PORT}`);
});