require('dotenv').config();
const express = require('express'), cors = require('cors'), bcrypt = require('bcrypt'), jwt = require('jsonwebtoken');
const rateLimit = require('express-rate-limit'), mysql = require('mysql2/promise'), { execFile } = require('child_process'), path = require('path');
const pool = mysql.createPool({ host: process.env.DB_HOST, port: process.env.DB_PORT, user: process.env.DB_USER, password: process.env.DB_PASSWORD, database: process.env.DB_NAME, connectionLimit: 10 });
const app = express(); app.use(cors({ origin: process.env.CLIENT_ORIGIN })); app.use(express.json());
app.use('/api', rateLimit({ windowMs: 60000, max: 300 }));
const wrap = f => (req, res, next) => f(req, res).catch(next);
const auth = (req, res, next) => { try { req.user = jwt.verify((req.headers.authorization || '').replace('Bearer ', ''), process.env.JWT_SECRET); next(); } catch { res.status(401).json({ error: 'Unauthorized' }); } };
const admin = (req, res, next) => req.user.admin ? next() : res.status(403).json({ error: 'Admin only' });
const token = u => jwt.sign({ id: u.user_id, admin: !!u.is_admin }, process.env.JWT_SECRET, { expiresIn: '7d' });
const GEN = '(SELECT GROUP_CONCAT(g.genre_name) FROM movie_genres mg JOIN genres g USING(genre_id) WHERE mg.movie_id=m.movie_id) genres';
const COLS = `m.movie_id,m.title,m.overview,m.release_date,m.poster_path,m.backdrop_path,m.runtime,m.average_rating,${GEN}`;
const r = express.Router();
r.post('/auth/register', wrap(async (q, s) => {
  const { name, email, password } = q.body;
  if (!name || !/^\S+@\S+\.\S+$/.test(email || '') || (password || '').length < 8) return s.status(400).json({ error: 'Name, valid email and 8+ char password required' });
  const [e] = await pool.query('SELECT 1 FROM users WHERE email=?', [email]); if (e.length) return s.status(409).json({ error: 'Email already registered' });
  const [x] = await pool.query('INSERT INTO users(name,email,password_hash) VALUES(?,?,?)', [name, email, await bcrypt.hash(password, 10)]);
  s.status(201).json({ token: token({ user_id: x.insertId }), user: { user_id: x.insertId, name, email } });
}));
r.post('/auth/login', wrap(async (q, s) => {
  const [[u]] = await pool.query('SELECT * FROM users WHERE email=?', [q.body.email || '']);
  if (!u || !(await bcrypt.compare(q.body.password || '', u.password_hash))) return s.status(401).json({ error: 'Invalid credentials' });
  s.json({ token: token(u), user: { user_id: u.user_id, name: u.name, email: u.email } });
}));
r.get('/auth/me', auth, wrap(async (q, s) => { const [[u]] = await pool.query('SELECT user_id,name,email,is_admin,created_at FROM users WHERE user_id=?', [q.user.id]); s.json(u); }));
r.get('/movies/genres', wrap(async (q, s) => s.json((await pool.query('SELECT * FROM genres ORDER BY genre_name'))[0])));
const list = wrap(async (q, s) => {
  const { q: term, search, genre, year, minRating, sort = 'popular' } = q.query, page = Math.max(+q.query.page || 1, 1), lim = Math.min(+q.query.limit || 20, 50);
  const w = [], p = []; const t = term || search;
  if (t) { w.push('m.title LIKE ?'); p.push(`%${t}%`); } if (year) { w.push('YEAR(m.release_date)=?'); p.push(+year); }
  if (minRating) { w.push('m.average_rating>=?'); p.push(+minRating); }
  if (genre) { w.push('EXISTS(SELECT 1 FROM movie_genres mg WHERE mg.movie_id=m.movie_id AND mg.genre_id=?)'); p.push(+genre); }
  const order = { rating: 'm.average_rating DESC', newest: 'm.release_date DESC', title: 'm.title ASC', popular: 'cnt DESC' }[sort] || 'cnt DESC';
  const [rows] = await pool.query(`SELECT ${COLS},(SELECT COUNT(*) FROM ratings x WHERE x.movie_id=m.movie_id) cnt FROM movies m ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY ${order} LIMIT ? OFFSET ?`, [...p, lim, (page - 1) * lim]);
  s.json({ page, results: rows });
});
r.get('/movies/search', list); r.get('/movies', list);
r.get('/movies/:id', wrap(async (q, s) => { const [[m]] = await pool.query(`SELECT ${COLS} FROM movies m WHERE movie_id=?`, [q.params.id]); m ? s.json(m) : s.status(404).json({ error: 'Not found' }); }));
r.post('/ratings', auth, wrap(async (q, s) => rate(q, s, q.body.movieId)));
r.put('/ratings/:movieId', auth, wrap(async (q, s) => rate(q, s, q.params.movieId)));
async function rate(q, s, mid) {
  const v = +q.body.rating; if (!(v >= 0.5 && v <= 5)) return s.status(400).json({ error: 'Rating must be 0.5-5' });
  const [[m]] = await pool.query('SELECT 1 x FROM movies WHERE movie_id=?', [mid]); if (!m) return s.status(404).json({ error: 'Movie not found' });
  await pool.query('INSERT INTO ratings(user_id,movie_id,rating) VALUES(?,?,?) ON DUPLICATE KEY UPDATE rating=VALUES(rating)', [q.user.id, mid, v]);
  await pool.query('UPDATE movies SET average_rating=(SELECT AVG(rating) FROM ratings WHERE movie_id=?) WHERE movie_id=?', [mid, mid]); s.json({ movieId: +mid, rating: v });
}
r.get('/ratings/my-ratings', auth, wrap(async (q, s) => s.json((await pool.query('SELECT movie_id,rating FROM ratings WHERE user_id=?', [q.user.id]))[0])));
r.get('/watchlist', auth, wrap(async (q, s) => s.json((await pool.query(`SELECT ${COLS} FROM watchlists w JOIN movies m USING(movie_id) WHERE w.user_id=? ORDER BY w.created_at DESC`, [q.user.id]))[0])));
r.post('/watchlist/:movieId', auth, wrap(async (q, s) => { await pool.query('INSERT IGNORE INTO watchlists(user_id,movie_id) VALUES(?,?)', [q.user.id, q.params.movieId]); s.status(201).json({ ok: true }); }));
r.delete('/watchlist/:movieId', auth, wrap(async (q, s) => { await pool.query('DELETE FROM watchlists WHERE user_id=? AND movie_id=?', [q.user.id, q.params.movieId]); s.json({ ok: true }); }));
const popular = async n => (await pool.query(`SELECT ${COLS} FROM movies m JOIN (SELECT movie_id,COUNT(*) c FROM ratings GROUP BY movie_id HAVING c>=10) p USING(movie_id) ORDER BY m.average_rating*LOG(p.c+1) DESC LIMIT ?`, [n]))[0];
r.get('/recommendations/popular', wrap(async (q, s) => s.json(await popular(20))));
r.get('/recommendations/similar/:movieId', wrap(async (q, s) => s.json((await pool.query( // genre-overlap similarity (SQL); TF-IDF similarity is used in the batch engine
  `SELECT ${COLS},COUNT(*) shared FROM movie_genres a JOIN movie_genres b ON a.genre_id=b.genre_id AND b.movie_id<>a.movie_id JOIN movies m ON m.movie_id=b.movie_id WHERE a.movie_id=? GROUP BY m.movie_id ORDER BY shared DESC,m.average_rating DESC LIMIT 12`, [q.params.movieId]))[0])));
r.get('/recommendations', auth, wrap(async (q, s) => {
  const [rows] = await pool.query(`SELECT ${COLS},r.content_score,r.collaborative_score,r.hybrid_score,r.recommendation_rank,r.model_version FROM recommendations r JOIN movies m USING(movie_id)
    WHERE r.user_id=? AND r.model_version=(SELECT MAX(model_version) FROM recommendations) AND m.movie_id NOT IN (SELECT movie_id FROM ratings WHERE user_id=?) ORDER BY r.recommendation_rank`, [q.user.id, q.user.id]);
  if (!rows.length) return s.json({ source: 'popularity-cold-start', results: await popular(20) }); // new user: not in last training run
  s.json({ source: 'hybrid', results: rows.map(x => ({ ...x, reason: x.content_score >= x.collaborative_score ? 'Similar genres/tags to movies you liked' : 'Liked by users with similar taste' })) });
}));
r.get('/users/profile', auth, wrap(async (q, s) => s.json((await pool.query('SELECT user_id,name,email,created_at FROM users WHERE user_id=?', [q.user.id]))[0][0])));
r.put('/users/profile', auth, wrap(async (q, s) => { if (!q.body.name) return s.status(400).json({ error: 'Name required' }); await pool.query('UPDATE users SET name=? WHERE user_id=?', [q.body.name, q.user.id]); s.json({ ok: true }); }));
r.get('/users/preferences', auth, wrap(async (q, s) => s.json((await pool.query('SELECT genre_id,preference_score FROM user_preferences WHERE user_id=?', [q.user.id]))[0])));
r.put('/users/preferences', auth, wrap(async (q, s) => { for (const p of q.body.preferences || []) await pool.query('INSERT INTO user_preferences(user_id,genre_id,preference_score) VALUES(?,?,?) ON DUPLICATE KEY UPDATE preference_score=VALUES(preference_score)', [q.user.id, +p.genre_id, +p.preference_score]); s.json({ ok: true }); }));
let training = false;
r.post('/admin/ml/train', auth, admin, (q, s) => {
  if (training) return s.status(409).json({ error: 'Training already running' }); training = true;
  execFile(process.env.PYTHON_PATH || 'python', ['train_recommendations.py'], { cwd: path.join(__dirname, '..', 'ml_engine'), timeout: 3600000 }, (err, out, e) => { training = false; console.log(out, e); });
  s.status(202).json({ message: 'Training started' });
});
r.get('/admin/ml/status', auth, admin, wrap(async (q, s) => s.json({ training, latest: (await pool.query('SELECT model_version,MAX(training_date) d FROM model_runs GROUP BY model_version ORDER BY d DESC LIMIT 1'))[0][0] || null })));
r.get('/admin/ml/metrics', auth, admin, wrap(async (q, s) => s.json((await pool.query('SELECT * FROM model_runs ORDER BY model_run_id DESC LIMIT 20'))[0])));
app.use('/api', r);
app.use((err, q, s, n) => { console.error(err); s.status(500).json({ error: 'Internal server error' }); });
app.listen(process.env.PORT || 5000, () => console.log('CineMatch API on', process.env.PORT || 5000));
