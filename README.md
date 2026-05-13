# DLMM Pool Screener & Analyzer

Score Meteora DLMM pools based on proven trading performance data from 19-position backtest analysis.

## Why This Exists

After analyzing 19 real DLMM LP positions, clear patterns emerged:

| Factor | Winners (avg +2.14%) | Losers (avg -12.4%) |
|--------|---------------------|---------------------|
| Volatility | < 3.0 | > 5.0 |
| Organic Score | > 85 | < 85 |
| Bin Step | 80 | 100 |
| Fee/TVL | 0.05-0.29 | > 4.0 |

**Key insight:** All losing positions had volatility > 5.0. All winning positions had volatility < 4.0.

This tool automates that screening logic.

## Quick Start

```bash
# Screen trending pools
node screener.js

# Analyze specific token
node screener.js --token <MINT_ADDRESS>

# Analyze specific pool
node screener.js --pool <POOL_ADDRESS>

# Show top 20
node screener.js --top 20

# JSON output (for scripting)
node screener.js --json
```

## Scoring System (100 pts)

| Factor | Weight | Ideal | Why |
|--------|--------|-------|-----|
| Volatility | 30% | < 3.0 | Most important — all losers had vol > 5 |
| Organic Score | 25% | > 85 | Filters bot-inflated volume |
| Bin Step | 15% | 80-100 | Optimal range for SOL pairs |
| Fee/TVL Ratio | 15% | 0.05-2.0 | Sufficient fee generation |
| TVL | 10% | $10K-$150K | Not too thin, not too crowded |
| Volume | 5% | > $500 | Minimum activity |

## Risk Ratings

- 🟢 **LOW** (80-100): Safe to deploy
- 🟡 **MEDIUM** (60-79): Proceed with caution
- 🟠 **ELEVATED** (40-59): High risk
- 🔴 **HIGH** (0-39): Avoid

## Example Output

```
╔══════════════════════════════════════════════════════════════╗
║          DLMM Pool Screener & Analyzer v1.0                 ║
║          Powered by Meridian Trading Data                   ║
╚══════════════════════════════════════════════════════════════╝

📡 Fetching trending DLMM pools from Meteora...

 1. HANTA-SOL
    Score: [████████████████░░░░] 85/100  🟢 LOW
    TVL: $45.2K  Vol5m: $1.2K  Volatility: 2.19
    Organic: 91  BinStep: 80  Fee/TVL: 0.2876
    Pool: 4d4XPuZ5392FMYGMoPfTdoSDXfBV9nByAcVbbT7ZQ4Ho
    ✅ Low volatility (2.19) | High organic score (91) | Optimal bin step (80) | Good fee/TVL ratio (0.2876)

 2. RKC-SOL
    Score: [████████████░░░░░░░░] 62/100  🟡 MEDIUM
    ...
```

## Requirements

- Node.js 18+
- No dependencies (uses built-in `fetch`)

## License

MIT
