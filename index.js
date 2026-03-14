require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const rateLimit = require('express-rate-limit');
const path = require('path');

const { generateToken, authRequired, authOptional } = require('./middleware/auth');
const { userOps, positionOps, watchlistOps } = require('./db/database');
const { getMarketData, getCoinDetail, backtestCoin } = require('./services/market-service');
const PulseEngine = require('./services/pulse-engine');

const app = express();
const PORT = process.env.PORT || 3001;

// ════════ MIDDLEWARE ════════
app.use(helmet({ contentSecurityPolicy: false }));
app.use(cors());
app.use(express.json());
app.use(morgan('dev'));

const limiter = rateLimit({ windowMs: 60_000, max: 100, message: { error: 'Rate limit exceeded' } });
app.use('/api/', limiter);

// ════════ AUTH ROUTES ════════

app.post('/api/auth/register', (req, res) => {
  try {
    const { email, password, username } = req.body;
    if (!email || !password || !username) return res.status(400).json({ error: 'Email, password, and username required' });
    if (password.length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters' });
    if (userOps.findByEmail(email)) return res.status(409).json({ error: 'Email already registered' });

    const user = userOps.create(email, password, username);
    const token = generateToken(user);
    res.status(201).json({ token, user: { id: user.id, email: user.email, username: user.username, capital: user.capital } });
  } catch (e) {
    console.error('Register error:', e);
    res.status(500).json({ error: 'Registration failed' });
  }
});

app.post('/api/auth/login', (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) return res.status(400).json({ error: 'Email and password required' });

    const user = userOps.findByEmail(email);
    if (!user || !userOps.verifyPassword(password, user.password_hash)) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    const token = generateToken(user);
    res.json({ token, user: { id: user.id, email: user.email, username: user.username, capital: user.capital } });
  } catch (e) {
    console.error('Login error:', e);
    res.status(500).json({ error: 'Login failed' });
  }
});

app.get('/api/auth/me', authRequired, (req, res) => {
  const user = userOps.findById(req.user.id);
  if (!user) return res.status(404).json({ error: 'User not found' });
  res.json({ user });
});

// ════════ MARKET ROUTES ════════

app.get('/api/market', async (req, res) => {
  try {
    const data = await getMarketData(parseInt(req.query.count) || 20);
    const marketInsight = PulseEngine.generateMarketInsight(data.stress, data.fearGreed);
    res.json({ ...data, marketInsight });
  } catch (e) {
    console.error('Market error:', e);
    res.status(500).json({ error: 'Failed to fetch market data' });
  }
});

app.get('/api/market/:coinId', async (req, res) => {
  try {
    const coin = await getCoinDetail(req.params.coinId);
    if (!coin) return res.status(404).json({ error: 'Coin not found' });
    res.json({ coin });
  } catch (e) {
    res.status(500).json({ error: 'Failed to fetch coin data' });
  }
});

app.get('/api/market/:coinId/backtest/:strategy', async (req, res) => {
  try {
    const result = await backtestCoin(req.params.coinId, req.params.strategy);
    if (!result) return res.status(404).json({ error: 'Backtest failed' });
    res.json({ result });
  } catch (e) {
    res.status(500).json({ error: 'Backtest failed' });
  }
});

// ════════ PORTFOLIO ROUTES ════════

app.get('/api/portfolio', authRequired, async (req, res) => {
  try {
    const user = userOps.findById(req.user.id);
    const positions = positionOps.getOpen(req.user.id);
    const { coins } = await getMarketData();

    // Enrich positions with current prices and P&L
    const enriched = positions.map(pos => {
      const coin = coins.find(c => c.symbol === pos.symbol);
      const currentPrice = coin?.price || pos.entry_price;
      const currentValue = currentPrice * pos.amount;
      const costBasis = pos.entry_price * pos.amount;
      const pnl = currentValue - costBasis;
      const pnlPercent = costBasis > 0 ? (pnl / costBasis) * 100 : 0;
      return { ...pos, currentPrice, currentValue, costBasis, pnl, pnlPercent, risk: coin?.risk || 50 };
    });

    const invested = enriched.reduce((s, p) => s + p.costBasis, 0);
    const currentValue = enriched.reduce((s, p) => s + p.currentValue, 0);
    const cash = Math.max(0, (user?.capital || 10000) - invested);

    res.json({
      capital: user?.capital || 10000,
      cash,
      invested,
      totalValue: currentValue + cash,
      unrealizedPnl: currentValue - invested,
      returnPercent: invested > 0 ? ((currentValue - invested) / invested * 100) : 0,
      positions: enriched,
    });
  } catch (e) {
    console.error('Portfolio error:', e);
    res.status(500).json({ error: 'Failed to load portfolio' });
  }
});

app.post('/api/portfolio/trade', authRequired, async (req, res) => {
  try {
    const { symbol, amount } = req.body;
    if (!symbol || !amount || amount <= 0) return res.status(400).json({ error: 'Symbol and positive amount required' });

    const { coins } = await getMarketData();
    const coin = coins.find(c => c.symbol === symbol.toUpperCase());
    if (!coin) return res.status(404).json({ error: 'Coin not found' });

    const user = userOps.findById(req.user.id);
    const positions = positionOps.getOpen(req.user.id);
    const invested = positions.reduce((s, p) => s + p.entry_price * p.amount, 0);
    const cash = Math.max(0, (user?.capital || 10000) - invested);
    const cost = coin.price * amount;

    if (cost > cash) return res.status(400).json({ error: 'Insufficient funds', available: cash, required: cost });

    const position = positionOps.create(req.user.id, coin.symbol, coin.price, amount);
    res.status(201).json({ position, message: `Opened ${amount} ${coin.symbol} at ${coin.price}` });
  } catch (e) {
    console.error('Trade error:', e);
    res.status(500).json({ error: 'Trade failed' });
  }
});

app.post('/api/portfolio/close/:positionId', authRequired, async (req, res) => {
  try {
    const posId = parseInt(req.params.positionId);
    const { coins } = await getMarketData();

    // Get position to find current price
    const positions = positionOps.getOpen(req.user.id);
    const pos = positions.find(p => p.id === posId);
    if (!pos) return res.status(404).json({ error: 'Position not found' });

    const coin = coins.find(c => c.symbol === pos.symbol);
    const exitPrice = coin?.price || pos.entry_price;
    const result = positionOps.close(posId, req.user.id, exitPrice);

    if (!result) return res.status(404).json({ error: 'Position not found or already closed' });
    res.json({ result, message: `Closed ${pos.symbol} at ${exitPrice}` });
  } catch (e) {
    console.error('Close error:', e);
    res.status(500).json({ error: 'Close failed' });
  }
});

app.put('/api/portfolio/capital', authRequired, (req, res) => {
  try {
    const { capital } = req.body;
    if (!capital || capital < 100) return res.status(400).json({ error: 'Capital must be at least 100' });
    userOps.updateCapital(req.user.id, capital);
    res.json({ capital, message: 'Capital updated' });
  } catch (e) {
    res.status(500).json({ error: 'Update failed' });
  }
});

app.get('/api/portfolio/history', authRequired, (req, res) => {
  try {
    const history = positionOps.getHistory(req.user.id, parseInt(req.query.limit) || 50);
    res.json({ history });
  } catch (e) {
    res.status(500).json({ error: 'Failed to load history' });
  }
});

// ════════ WATCHLIST ROUTES ════════

app.get('/api/watchlist', authRequired, (req, res) => {
  res.json({ symbols: watchlistOps.get(req.user.id) });
});

app.post('/api/watchlist/:symbol', authRequired, (req, res) => {
  watchlistOps.add(req.user.id, req.params.symbol.toUpperCase());
  res.json({ message: 'Added to watchlist' });
});

app.delete('/api/watchlist/:symbol', authRequired, (req, res) => {
  watchlistOps.remove(req.user.id, req.params.symbol.toUpperCase());
  res.json({ message: 'Removed from watchlist' });
});

// ════════ SERVE FRONTEND IN PRODUCTION ════════

if (process.env.NODE_ENV === 'production') {
  app.use(express.static(path.join(__dirname, '../client/dist')));
  app.get('*', (req, res) => {
    res.sendFile(path.join(__dirname, '../client/dist/index.html'));
  });
}

// ════════ ERROR HANDLER ════════

app.use((err, req, res, next) => {
  console.error('Unhandled error:', err);
  res.status(500).json({ error: 'Internal server error' });
});

// ════════ START ════════

app.listen(PORT, () => {
  console.log(`
  ╔═══════════════════════════════════╗
  ║   PULSE PRO — Server Running     ║
  ║   http://localhost:${PORT}           ║
  ╚═══════════════════════════════════╝
  `);
});

module.exports = app;
