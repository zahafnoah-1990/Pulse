# Pulse Pro — Crypto Market Intelligence Platform

Production full-stack application: React frontend + Node.js/Express backend + SQLite database + proprietary Pulse Analytics Engine.

## Architecture

```
pulse-app/
├── server/                        # Node.js + Express backend
│   ├── index.js                   # Express server with all API routes
│   ├── middleware/auth.js         # JWT authentication
│   ├── db/
│   │   ├── database.js            # SQLite schema + CRUD operations
│   │   └── seed.js                # Demo user + positions
│   ├── services/
│   │   ├── pulse-engine.js        # Proprietary analytics (614 lines)
│   │   └── market-service.js      # CoinGecko integration + caching
│   ├── package.json
│   └── .env
│
├── client/                        # React + Vite frontend
│   ├── src/
│   │   ├── main.jsx               # Entry point
│   │   ├── App.jsx                # Router + layout + navigation
│   │   ├── theme.css              # Global dark theme
│   │   ├── api/client.js          # API client with auth
│   │   ├── context/AuthContext.jsx # Auth state management
│   │   ├── components/Shared.jsx  # Sparkline, RiskBar, TradeModal, formatters
│   │   └── pages/
│   │       ├── Dashboard.jsx      # Market overview + signals + coin list
│   │       ├── CoinDetail.jsx     # Full analytics per coin
│   │       ├── Portfolio.jsx      # Demo trading with persistent state
│   │       ├── Strategy.jsx       # Strategy backtesting
│   │       ├── News.jsx           # Sentiment-scored news
│   │       └── Login.jsx          # Auth with demo credentials
│   ├── index.html
│   ├── vite.config.js
│   └── package.json
│
└── package.json                   # Root with workspace scripts
```

## Setup (5 minutes)

### Prerequisites
- Node.js 18+ (download from https://nodejs.org)
- That's it. No other tools needed.

### Step 1: Install
```bash
cd pulse-app
npm install
npm run install:all
```

### Step 2: Seed database
```bash
cd server
node db/seed.js
```
This creates a demo user (demo@pulse.app / demo123) with sample positions.

### Step 3: Run
```bash
cd ..
npm run dev
```

This starts both servers:
- **Backend**: http://localhost:3001
- **Frontend**: http://localhost:5173

Open http://localhost:5173 in your browser. The app works immediately with live CoinGecko data.

### Step 4: Login
Use the demo account or create your own:
- Email: `demo@pulse.app`
- Password: `demo123`

## API Endpoints

### Auth
```
POST /api/auth/register    { email, password, username }
POST /api/auth/login       { email, password }
GET  /api/auth/me          (requires token)
```

### Market Data
```
GET /api/market                    # All coins with full analysis
GET /api/market/:coinId            # Single coin detail
GET /api/market/:coinId/backtest/:strategy   # RSI or MACD backtest
```

### Portfolio (requires auth)
```
GET  /api/portfolio                # Positions + P&L
POST /api/portfolio/trade          { symbol, amount }
POST /api/portfolio/close/:id      # Close position at market
PUT  /api/portfolio/capital        { capital }
GET  /api/portfolio/history        # Trade history
```

### Watchlist (requires auth)
```
GET    /api/watchlist
POST   /api/watchlist/:symbol
DELETE /api/watchlist/:symbol
```

## Analytics Engine

All calculations run server-side in `pulse-engine.js` (614 lines, zero dependencies):

| Indicator | Method | Proprietary |
|-----------|--------|-------------|
| RSI | Wilder's 14-period smoothing | Standard formula, custom impl |
| MACD | Real 12/26 EMA + 9 signal | Standard formula, custom impl |
| Bollinger Bands | 20-period SMA ± 2σ + %B | Standard formula, custom impl |
| Volatility | Annualized log-return std dev | Standard formula |
| **Risk Score** | Weighted composite (7 factors) | **Proprietary** |
| **Sentiment Score** | Multi-signal composite (-100 to +100) | **Proprietary** |
| **Opportunity Score** | Asymmetric R/R detection | **Proprietary** |
| **Market Stress Index** | 5-component systemic risk | **Proprietary** |
| **AI Insights** | Conditional decision engine | **Proprietary** |

## Deploy to Production

### Option 1: Railway / Render (easiest)
1. Push to GitHub
2. Connect repo to Railway or Render
3. Set build command: `cd client && npm install && npm run build`
4. Set start command: `cd server && node index.js`
5. Set `NODE_ENV=production`
6. Done — live URL in 2 minutes

### Option 2: VPS (more control)
```bash
npm run build          # Builds React into client/dist/
cd server
NODE_ENV=production node index.js   # Serves API + static frontend
```

### Option 3: Android PWA
Open the deployed URL in Chrome on Android → "Install app" → home screen icon, fullscreen, offline capable.

## Database

SQLite via `better-sqlite3`. Tables:
- **users** — accounts with hashed passwords + capital setting
- **positions** — open/closed trades with entry/exit prices
- **trade_history** — full trade log with P&L
- **watchlist** — per-user saved coins
- **alerts** — price/risk alert conditions (future feature)

For production at scale, migrate to PostgreSQL — the SQL is standard and portable.

## Security

- Passwords hashed with bcrypt (10 rounds)
- JWT tokens with 7-day expiry
- Helmet.js security headers
- Rate limiting (100 req/min per IP)
- Input validation on all endpoints
- CORS configured
- No API keys stored client-side
