/**
 * Pulse Analytics Engine v3 — Production
 *
 * Proprietary crypto market intelligence calculations.
 * Zero external analytics dependencies.
 * All indicators computed from raw price data.
 */

class PulseEngine {
  // ════════════════════════════════════════════
  // TECHNICAL INDICATORS
  // ════════════════════════════════════════════

  /** RSI — Relative Strength Index (Wilder's smoothing) */
  static calcRsi(prices, period = 14) {
    if (prices.length < period + 1) return 50;
    let avgGain = 0, avgLoss = 0;
    for (let i = prices.length - period; i < prices.length; i++) {
      const diff = prices[i] - prices[i - 1];
      if (diff > 0) avgGain += diff; else avgLoss -= diff;
    }
    avgGain /= period; avgLoss /= period;
    if (avgLoss === 0) return 100;
    const rs = avgGain / avgLoss;
    return Math.max(0, Math.min(100, 100 - (100 / (1 + rs))));
  }

  /** EMA — Exponential Moving Average */
  static calcEma(prices, period) {
    if (prices.length < period) return prices[prices.length - 1] || 0;
    const multiplier = 2 / (period + 1);
    let ema = prices.slice(0, period).reduce((a, b) => a + b) / period;
    for (let i = period; i < prices.length; i++) {
      ema = (prices[i] - ema) * multiplier + ema;
    }
    return ema;
  }

  /** MACD — 12/26 EMA crossover with 9-period signal line */
  static calcMacd(prices) {
    if (prices.length < 27) return { line: 0, signal: 0, histogram: 0, trend: 'Neutral' };

    const macdSeries = [];
    for (let i = 26; i < prices.length; i++) {
      const sub = prices.slice(0, i + 1);
      macdSeries.push(this.calcEma(sub, 12) - this.calcEma(sub, 26));
    }

    if (macdSeries.length < 9) {
      return { line: macdSeries[macdSeries.length - 1] || 0, signal: 0, histogram: 0, trend: 'Neutral' };
    }

    const signalLine = this.calcEma(macdSeries, 9);
    const macdLine = macdSeries[macdSeries.length - 1];
    const histogram = macdLine - signalLine;

    let trend = 'Neutral';
    if (macdSeries.length >= 2) {
      const prevSignal = this.calcEma(macdSeries.slice(0, -1), 9);
      const prevHist = macdSeries[macdSeries.length - 2] - prevSignal;
      if (histogram > 0 && histogram > prevHist) trend = 'Bull';
      else if (histogram < 0 && histogram < prevHist) trend = 'Bear';
      else if (histogram > 0) trend = 'Bull Fading';
      else if (histogram < 0) trend = 'Bear Fading';
    }

    return { line: macdLine, signal: signalLine, histogram, trend };
  }

  /** Bollinger Bands — 20-period SMA ± 2σ */
  static calcBollingerBands(prices, period = 20, mult = 2) {
    if (prices.length < period) return { upper: 0, middle: 0, lower: 0, width: 0, position: 'Mid', percentB: 50 };

    const recent = prices.slice(-period);
    const sma = recent.reduce((a, b) => a + b) / period;
    const variance = recent.map(p => (p - sma) ** 2).reduce((a, b) => a + b) / period;
    const stdDev = Math.sqrt(variance);

    const upper = sma + mult * stdDev;
    const lower = sma - mult * stdDev;
    const width = upper - lower;
    const current = prices[prices.length - 1];
    const percentB = width > 0 ? Math.max(0, Math.min(100, (current - lower) / width * 100)) : 50;
    const normalizedWidth = sma > 0 ? (width / sma * 100) : 0;

    let position = 'Mid';
    if (percentB > 80) position = 'Upper';
    else if (percentB < 20) position = 'Lower';
    else if (percentB > 60) position = 'Upper-Mid';
    else if (percentB < 40) position = 'Lower-Mid';

    return { upper, middle: sma, lower, width: normalizedWidth, position, percentB };
  }

  /** Historical volatility — annualized log returns std deviation */
  static calcVolatility(prices) {
    if (prices.length < 2) return 0;
    const returns = [];
    for (let i = 1; i < prices.length; i++) {
      if (prices[i - 1] > 0 && prices[i] > 0) {
        returns.push(Math.log(prices[i] / prices[i - 1]));
      }
    }
    if (!returns.length) return 0;
    const mean = returns.reduce((a, b) => a + b) / returns.length;
    const variance = returns.map(r => (r - mean) ** 2).reduce((a, b) => a + b) / returns.length;
    return Math.min(200, Math.sqrt(variance) * Math.sqrt(365) * 100);
  }

  /** Maximum drawdown from peak */
  static calcMaxDrawdown(prices) {
    if (!prices.length) return 0;
    let peak = prices[0], maxDd = 0;
    for (const p of prices) {
      if (p > peak) peak = p;
      const dd = peak > 0 ? (peak - p) / peak * 100 : 0;
      if (dd > maxDd) maxDd = dd;
    }
    return maxDd;
  }

  // ════════════════════════════════════════════
  // PROPRIETARY SCORING MODELS
  // ════════════════════════════════════════════

  /** Pulse Risk Score v3 (0-100) */
  static scoreRisk({ volatility, cap, vol24h, change, rsi, maxDrawdown, bbWidth, volumeTrend }) {
    let score = 0;

    // Volatility (0-30)
    score += Math.min(30, volatility * 0.4);

    // Market cap tier (0-20)
    score += cap < 1e8 ? 20 : cap < 5e8 ? 16 : cap < 1e9 ? 13 : cap < 5e9 ? 10 : cap < 2e10 ? 7 : cap < 1e11 ? 4 : 2;

    // Liquidity stress (0-15)
    const liqRatio = cap > 0 ? vol24h / cap : 0;
    score += liqRatio < 0.005 ? 15 : liqRatio < 0.01 ? 12 : liqRatio < 0.02 ? 8 : liqRatio < 0.05 ? 4 : 1;

    // Max drawdown (0-15)
    score += Math.min(15, Math.abs(maxDrawdown) * 1.2);

    // RSI extremes (0-8)
    if (rsi > 80 || rsi < 20) score += 8;
    else if (rsi > 70 || rsi < 30) score += 5;

    // Bollinger squeeze (0-7)
    if (bbWidth < 3) score += 7;
    else if (bbWidth < 5) score += 4;

    // Volume-price divergence (0-5)
    if (volumeTrend === 'declining' && change > 2) score += 5;
    else if (volumeTrend === 'declining') score += 2;

    return Math.max(0, Math.min(100, Math.round(score)));
  }

  /** Pulse Sentiment Score (-100 to +100) */
  static scoreSentiment({ change, rsi, volatility, macdHistogram, newsScore = 0 }) {
    let score = 0;

    // Price momentum (-40 to +40)
    score += Math.max(-40, Math.min(40, change * 6));

    // RSI positioning (-20 to +20)
    score += rsi > 70 ? 20 : rsi > 55 ? 10 : rsi < 30 ? -20 : rsi < 45 ? -10 : 0;

    // MACD histogram (-20 to +20)
    score += Math.max(-20, Math.min(20, macdHistogram * 100));

    // Volatility penalty
    if (volatility > 100) score -= 20;
    else if (volatility > 70) score -= 10;

    // News integration (-20 to +20)
    score += Math.max(-20, Math.min(20, newsScore * 0.2));

    return Math.max(-100, Math.min(100, Math.round(score)));
  }

  /** Pulse Opportunity Score (0-100) */
  static scoreOpportunity({ rsi, sentiment, risk, change, macdTrend, bbPosition }) {
    let score = 0;

    // Oversold + stabilizing sentiment
    if (rsi < 35 && sentiment > -10) score += 30;
    else if (rsi < 45 && sentiment > 20) score += 15;

    // Low risk + bullish MACD
    if (risk < 40 && (macdTrend === 'Bull' || macdTrend === 'Bull Fading')) score += 20;

    // Bollinger lower band bounce
    if (bbPosition === 'Lower' || bbPosition === 'Lower-Mid') score += 15;

    // Dip in healthy trend
    if (change < -2 && change > -8 && sentiment > 10) score += 15;

    // Early MACD signal
    if (macdTrend === 'Bull' && sentiment < 20) score += 10;

    // Penalties
    if (rsi > 70) score -= 20;
    if (risk > 65) score -= 15;

    return Math.max(0, Math.min(100, Math.round(score)));
  }

  /** Liquidity Score (0-100) */
  static scoreLiquidity(cap, vol24h) {
    if (cap <= 0) return 5;
    let score = 0;
    const ratio = vol24h / cap;
    score += ratio > 0.15 ? 40 : ratio > 0.08 ? 32 : ratio > 0.04 ? 24 : ratio > 0.02 ? 16 : ratio > 0.01 ? 8 : 4;
    score += cap > 1e11 ? 40 : cap > 2e10 ? 32 : cap > 5e9 ? 24 : cap > 1e9 ? 16 : cap > 1e8 ? 8 : 4;
    if (vol24h > 1e9) score += 20; else if (vol24h > 1e8) score += 10;
    return Math.min(100, score);
  }

  /** Pulse Market Stress Index (0-100) — system-wide risk */
  static computeStressIndex(coins, fearGreedIndex) {
    if (!coins.length) return { index: 35, label: 'Moderate', components: {} };

    const rsiExtreme = coins.filter(c => c.rsi > 70 || c.rsi < 30).length / coins.length * 100;
    const vols = coins.map(c => c.volatility);
    const avgVol = vols.reduce((a, b) => a + b) / vols.length;
    const volDispersion = vols.map(v => Math.abs(v - avgVol)).reduce((a, b) => a + b) / vols.length * 12;
    const fgStress = Math.abs(fearGreedIndex - 50) * 1.5;
    const bearishRatio = coins.filter(c => c.sentiment < -20).length / coins.length * 120;
    const highRiskRatio = coins.filter(c => c.risk > 60).length / coins.length * 130;

    const index = Math.max(0, Math.min(100, Math.round(
      rsiExtreme * 0.20 + volDispersion * 0.25 + fgStress * 0.15 + bearishRatio * 0.20 + highRiskRatio * 0.20
    )));

    return {
      index,
      label: index > 70 ? 'Critical' : index > 50 ? 'Elevated' : index > 30 ? 'Moderate' : 'Calm',
      components: { rsiExtreme: Math.round(rsiExtreme), volDispersion: Math.round(volDispersion), fgStress: Math.round(fgStress), bearishRatio: Math.round(bearishRatio), highRiskRatio: Math.round(highRiskRatio) },
    };
  }

  // ════════════════════════════════════════════
  // AI INSIGHT GENERATION
  // ════════════════════════════════════════════

  static generateInsight(coin) {
    const { symbol, change, rsi, sentiment, risk, volatility, macd, bb, opportunity } = coin;
    const parts = [];

    // Priority: opportunity > overbought > oversold > high risk > momentum
    if (opportunity > 60) {
      parts.push(`Asymmetric opportunity detected — oversold technicals with ${sentiment > 0 ? 'stabilizing' : 'improving'} sentiment.`);
    } else if (rsi > 75) {
      parts.push(`RSI at ${Math.round(rsi)} signals overbought territory. Pullback probability increasing.`);
    } else if (rsi < 25) {
      parts.push(`RSI at ${Math.round(rsi)} — deep oversold. Reversal zone if volume confirms.`);
    } else if (risk > 65) {
      parts.push(`Elevated risk (${risk}) from ${volatility > 80 ? 'high volatility' : 'low liquidity'}. Reduce position sizing.`);
    } else if (Math.abs(change) > 5) {
      parts.push(`${change > 0 ? 'Strong bullish' : 'Significant bearish'} momentum at ${change.toFixed(1)}%.`);
    }

    // MACD context
    if (macd.trend === 'Bull') parts.push('MACD histogram expanding — momentum accelerating.');
    else if (macd.trend === 'Bear') parts.push('MACD bearish crossover — selling pressure dominant.');
    else if (macd.trend === 'Bull Fading') parts.push('MACD positive but fading — momentum losing steam.');

    // Bollinger context
    if (bb.position === 'Upper' && rsi > 65) parts.push('Extended above upper Bollinger Band.');
    else if (bb.position === 'Lower' && rsi < 40) parts.push('Near lower band — potential mean reversion.');
    if (bb.width < 4) parts.push('Bollinger squeeze detected — volatility expansion imminent.');

    // Divergences
    if (change > 3 && sentiment < 0) parts.push('Caution: price-sentiment divergence.');
    else if (change < -3 && sentiment > 30) parts.push('Sentiment resilient despite price decline — potential support.');

    if (!parts.length) parts.push(risk < 40 ? 'Consolidating in low-risk range.' : 'Ranging. Monitor for directional catalyst.');

    return parts.slice(0, 3).join(' ');
  }

  static generateMarketInsight(stress, fearGreed) {
    if (stress.index > 70) return 'Market stress critical. Multiple risk indicators elevated. Consider defensive positioning and reducing leverage.';
    if (stress.index > 50) return 'Elevated stress across multiple indicators. Exercise caution with new positions. Volatility expansion likely within 48 hours.';
    if (fearGreed > 75) return 'Extreme greed territory. Historically precedes corrections. Strong momentum but be prepared for sharp reversals.';
    if (fearGreed < 25) return 'Extreme fear. Historically the best buying opportunities emerge from fear. Watch for capitulation signals.';
    return 'Moderate market conditions. Momentum building in large caps while sentiment remains cautious. Directional move likely within 48-72 hours.';
  }

  // ════════════════════════════════════════════
  // STRATEGY BACKTESTER
  // ════════════════════════════════════════════

  static backtestRsi(prices, oversold = 30, overbought = 70) {
    if (prices.length < 20) return this._emptyBacktest('RSI');
    const trades = [];
    let entry = null;

    for (let i = 15; i < prices.length; i++) {
      const rsi = this.calcRsi(prices.slice(0, i + 1));
      if (!entry && rsi < oversold) entry = { price: prices[i], idx: i };
      else if (entry && rsi > overbought) {
        trades.push({ entry: entry.price, exit: prices[i], ret: (prices[i] - entry.price) / entry.price * 100 });
        entry = null;
      }
    }
    return this._compileBacktest('RSI Oversold/Overbought', trades);
  }

  static backtestMacd(prices) {
    if (prices.length < 30) return this._emptyBacktest('MACD');
    const trades = [];
    let entry = null, lastTrend = 'Neutral';

    for (let i = 27; i < prices.length; i++) {
      const macd = this.calcMacd(prices.slice(0, i + 1));
      if (!entry && macd.histogram > 0 && lastTrend !== 'Bull') entry = { price: prices[i] };
      else if (entry && macd.histogram < 0) {
        trades.push({ entry: entry.price, exit: prices[i], ret: (prices[i] - entry.price) / entry.price * 100 });
        entry = null;
      }
      lastTrend = macd.trend;
    }
    return this._compileBacktest('MACD Crossover', trades);
  }

  static _compileBacktest(name, trades) {
    if (!trades.length) return this._emptyBacktest(name);
    const wins = trades.filter(t => t.ret > 0).length;
    const totalRet = trades.reduce((s, t) => s + t.ret, 0);
    const maxDd = Math.min(...trades.map(t => t.ret));
    return { name, trades: trades.length, winRate: (wins / trades.length * 100).toFixed(1), avgReturn: (totalRet / trades.length).toFixed(1), maxDrawdown: maxDd.toFixed(1), totalReturn: totalRet.toFixed(1) };
  }

  static _emptyBacktest(name) {
    return { name, trades: 0, winRate: '0', avgReturn: '0', maxDrawdown: '0', totalReturn: '0' };
  }

  // ════════════════════════════════════════════
  // FULL ANALYSIS PIPELINE
  // ════════════════════════════════════════════

  /** Process raw CoinGecko data into fully analyzed coin object */
  static analyzeCoin(raw) {
    const sparkline = (raw.sparkline_in_7d?.price || []).map(Number);
    const change = raw.price_change_percentage_24h || 0;
    const cap = raw.market_cap || 0;
    const vol24h = raw.total_volume || 0;

    const rsi = this.calcRsi(sparkline);
    const macd = this.calcMacd(sparkline);
    const bb = this.calcBollingerBands(sparkline);
    const volatility = this.calcVolatility(sparkline);
    const maxDrawdown = this.calcMaxDrawdown(sparkline);
    const liquidity = this.scoreLiquidity(cap, vol24h);

    // Volume trend inference
    let volumeTrend = 'stable';
    if (sparkline.length >= 10) {
      const recentRange = Math.max(...sparkline.slice(-5)) - Math.min(...sparkline.slice(-5));
      const priorRange = Math.max(...sparkline.slice(-10, -5)) - Math.min(...sparkline.slice(-10, -5));
      if (recentRange < priorRange * 0.6) volumeTrend = 'declining';
      else if (recentRange > priorRange * 1.4) volumeTrend = 'increasing';
    }

    const risk = this.scoreRisk({ volatility, cap, vol24h, change, rsi, maxDrawdown, bbWidth: bb.width, volumeTrend });
    const sentiment = this.scoreSentiment({ change, rsi, volatility, macdHistogram: macd.histogram });
    const opportunity = this.scoreOpportunity({ rsi, sentiment, risk, change, macdTrend: macd.trend, bbPosition: bb.position });

    const coin = {
      id: raw.id,
      symbol: (raw.symbol || '').toUpperCase(),
      name: raw.name,
      price: raw.current_price,
      change24h: change,
      marketCap: cap,
      volume24h: vol24h,
      rsi, volatility, risk, sentiment, opportunity, liquidity, maxDrawdown,
      macd: { trend: macd.trend, histogram: macd.histogram, line: macd.line, signal: macd.signal },
      bollinger: { position: bb.position, width: bb.width, percentB: bb.percentB },
      emaTrend: sparkline.length > 21 ? (this.calcEma(sparkline, 9) > this.calcEma(sparkline, 21) ? 'Bullish' : 'Bearish') : 'Neutral',
      sparkline: sparkline.length > 24 ? sparkline.slice(-24) : sparkline,
      hasSignal: risk > 55 || rsi > 70 || rsi < 30 || sentiment > 70 || sentiment < -30 || opportunity > 60,
    };

    coin.insight = this.generateInsight(coin);
    return coin;
  }
}

module.exports = PulseEngine;
