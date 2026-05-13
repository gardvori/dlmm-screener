#!/usr/bin/env node
/**
 * DLMM Pool Screener & Analyzer
 * 
 * Screens Meteora DLMM pools and scores them based on
 * proven trading performance data from Meridian agent.
 * 
 * Usage:
 *   node screener.js                    # Screen all trending pools
 *   node screener.js --token <MINT>     # Analyze specific token
 *   node screener.js --pool <ADDRESS>   # Analyze specific pool
 *   node screener.js --top <N>          # Show top N results (default: 10)
 *   node screener.js --json             # Output raw JSON
 * 
 * Scoring based on 19-position backtest analysis:
 *   - Volatility < 3.0  → low risk (key profit driver)
 *   - Organic score > 85 → organic volume (not bot-inflated)
 *   - Bin step 80-100   → optimal range
 *   - Fee/TVL ratio > 0.05 → sufficient fee generation
 *   - Bins below 40-55  → optimal range width
 * 
 * @author Gard / Hermes
 * @license MIT
 */

const METEORA_API = "https://dlmm-api.meteora.ag";
const DEFAULT_TOP = 10;

// Scoring weights derived from Meridian position analysis
// Winners: HANTA-SOL (vol 1.2-2.2, organic 91, bin_step 80) → avg +2.14%
// Losers:  ASTEROID-SOL (vol 5.4-5.5, organic 75-84, bin_step 100) → -22.87%
const SCORING = {
  volatility: {
    weight: 30,
    ideal: { min: 0.5, max: 3.0 },
    acceptable: { min: 3.0, max: 5.0 },
    // vol > 5.0 → all losing positions had this
  },
  organic: {
    weight: 25,
    ideal: 85,
    acceptable: 70,
    // organic > 85 → all winning positions had this
  },
  binStep: {
    weight: 15,
    ideal: [80, 100],
    acceptable: [60, 125],
  },
  feeTvlRatio: {
    weight: 15,
    ideal: { min: 0.05, max: 2.0 },
    acceptable: { min: 0.01, max: 5.0 },
  },
  tvl: {
    weight: 10,
    ideal: { min: 10000, max: 150000 },
    acceptable: { min: 5000, max: 500000 },
  },
  volume: {
    weight: 5,
    ideal: { min: 500 },
    acceptable: { min: 100 },
  },
};

async function fetchJSON(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${url}`);
  return res.json();
}

function scorePool(pool) {
  let score = 0;
  const breakdown = {};
  const warnings = [];
  const positives = [];

  // 1. Volatility score (30 pts) — MOST IMPORTANT
  const vol = pool.volatility ?? pool.stats?.volatility ?? null;
  if (vol !== null && isFinite(vol)) {
    if (vol <= SCORING.volatility.ideal.max) {
      breakdown.volatility = SCORING.volatility.weight;
      positives.push(`Low volatility (${vol.toFixed(2)})`);
    } else if (vol <= SCORING.volatility.acceptable.max) {
      breakdown.volatility = Math.round(SCORING.volatility.weight * 0.5);
      warnings.push(`Medium volatility (${vol.toFixed(2)})`);
    } else {
      breakdown.volatility = 0;
      warnings.push(`⚠️ HIGH volatility (${vol.toFixed(2)}) — all losing positions had vol > 5`);
    }
  } else {
    breakdown.volatility = 0;
    warnings.push("Volatility data unavailable");
  }

  // 2. Organic score (25 pts)
  const organic = pool.organicScore ?? pool.stats?.organic_score ?? null;
  if (organic !== null) {
    if (organic >= SCORING.organic.ideal) {
      breakdown.organic = SCORING.organic.weight;
      positives.push(`High organic score (${organic})`);
    } else if (organic >= SCORING.organic.acceptable) {
      breakdown.organic = Math.round(SCORING.organic.weight * 0.6);
      warnings.push(`Medium organic score (${organic})`);
    } else {
      breakdown.organic = 0;
      warnings.push(`⚠️ Low organic score (${organic}) — likely bot-inflated`);
    }
  } else {
    breakdown.organic = Math.round(SCORING.organic.weight * 0.3);
  }

  // 3. Bin step (15 pts)
  const binStep = pool.binStep ?? pool.lbPair?.binStep ?? null;
  if (binStep !== null) {
    if (binStep >= SCORING.binStep.ideal[0] && binStep <= SCORING.binStep.ideal[1]) {
      breakdown.binStep = SCORING.binStep.weight;
      positives.push(`Optimal bin step (${binStep})`);
    } else if (binStep >= SCORING.binStep.acceptable[0] && binStep <= SCORING.binStep.acceptable[1]) {
      breakdown.binStep = Math.round(SCORING.binStep.weight * 0.6);
    } else {
      breakdown.binStep = Math.round(SCORING.binStep.weight * 0.2);
      warnings.push(`Unusual bin step (${binStep})`);
    }
  } else {
    breakdown.binStep = 0;
  }

  // 4. Fee/TVL ratio (15 pts)
  const feeTvl = pool.feeTvlRatio ?? pool.stats?.fee_tvl_ratio ?? null;
  if (feeTvl !== null && isFinite(feeTvl)) {
    if (feeTvl >= SCORING.feeTvlRatio.ideal.min && feeTvl <= SCORING.feeTvlRatio.ideal.max) {
      breakdown.feeTvl = SCORING.feeTvlRatio.weight;
      positives.push(`Good fee/TVL ratio (${feeTvl.toFixed(4)})`);
    } else if (feeTvl >= SCORING.feeTvlRatio.acceptable.min) {
      breakdown.feeTvl = Math.round(SCORING.feeTvlRatio.weight * 0.5);
    } else {
      breakdown.feeTvl = 0;
      warnings.push(`Low fee/TVL ratio (${feeTvl?.toFixed(4) ?? 'N/A'})`);
    }
  } else {
    breakdown.feeTvl = 0;
  }

  // 5. TVL (10 pts)
  const tvl = pool.tvl ?? pool.stats?.tvl ?? null;
  if (tvl !== null) {
    if (tvl >= SCORING.tvl.ideal.min && tvl <= SCORING.tvl.ideal.max) {
      breakdown.tvl = SCORING.tvl.weight;
      positives.push(`Good TVL ($${formatNum(tvl)})`);
    } else if (tvl >= SCORING.tvl.acceptable.min) {
      breakdown.tvl = Math.round(SCORING.tvl.weight * 0.5);
    } else {
      breakdown.tvl = 0;
      warnings.push(`Low TVL ($${formatNum(tvl)})`);
    }
  } else {
    breakdown.tvl = 0;
  }

  // 6. Volume (5 pts)
  const vol5m = pool.volume5m ?? pool.stats?.volume_5m ?? pool.volume ?? null;
  if (vol5m !== null) {
    if (vol5m >= SCORING.volume.ideal.min) {
      breakdown.volume = SCORING.volume.weight;
    } else if (vol5m >= SCORING.volume.acceptable.min) {
      breakdown.volume = Math.round(SCORING.volume.weight * 0.5);
    } else {
      breakdown.volume = 0;
    }
  } else {
    breakdown.volume = 0;
  }

  score = Object.values(breakdown).reduce((a, b) => a + b, 0);

  // Risk rating
  let risk;
  if (score >= 80) risk = "🟢 LOW";
  else if (score >= 60) risk = "🟡 MEDIUM";
  else if (score >= 40) risk = "🟠 ELEVATED";
  else risk = "🔴 HIGH";

  return { score, breakdown, risk, warnings, positives };
}

function formatNum(n) {
  if (n >= 1e6) return (n / 1e6).toFixed(1) + "M";
  if (n >= 1e3) return (n / 1e3).toFixed(1) + "K";
  return n?.toFixed?.(2) ?? String(n);
}

function truncate(str, len = 30) {
  if (!str) return "N/A";
  return str.length > len ? str.slice(0, len - 3) + "..." : str;
}

async function getTrendingPools() {
  console.log("📡 Fetching trending DLMM pools from Meteora...\n");
  try {
    const pools = await fetchJSON(`${METEORA_API}/pair/all?category=trending`);
    return Array.isArray(pools) ? pools : pools.data ?? pools.pools ?? [];
  } catch (e) {
    console.error("❌ Failed to fetch pools:", e.message);
    process.exit(1);
  }
}

async function getPoolDetail(address) {
  try {
    const pool = await fetchJSON(`${METEORA_API}/pair/${address}`);
    return pool;
  } catch (e) {
    console.error("❌ Failed to fetch pool:", e.message);
    process.exit(1);
  }
}

async function getTokenPools(mint) {
  console.log(`🔍 Searching pools for token: ${mint.slice(0, 8)}...\n`);
  try {
    const pools = await fetchJSON(`${METEORA_API}/pair/all?token=${mint}`);
    return Array.isArray(pools) ? pools : pools.data ?? pools.pools ?? [];
  } catch (e) {
    console.error("❌ Failed to search token:", e.message);
    process.exit(1);
  }
}

function displayPool(pool, index) {
  const { score, breakdown, risk, warnings, positives } = scorePool(pool);
  const name = pool.name ?? `${pool.baseSymbol ?? "?"}-${pool.quoteSymbol ?? "SOL"}`;
  const tvl = pool.tvl ?? pool.stats?.tvl ?? 0;
  const vol = pool.volatility ?? pool.stats?.volatility ?? null;
  const organic = pool.organicScore ?? pool.stats?.organic_score ?? null;
  const binStep = pool.binStep ?? pool.lbPair?.binStep ?? null;
  const feeTvl = pool.feeTvlRatio ?? pool.stats?.fee_tvl_ratio ?? null;
  const vol5m = pool.volume5m ?? pool.stats?.volume_5m ?? null;

  const bar = "█".repeat(Math.round(score / 5)) + "░".repeat(20 - Math.round(score / 5));

  console.log(`${String(index + 1).padStart(2)}. ${name}`);
  console.log(`    Score: [${bar}] ${score}/100  ${risk}`);
  console.log(`    TVL: $${formatNum(tvl)}  Vol5m: $${formatNum(vol5m)}  Volatility: ${vol?.toFixed(2) ?? "N/A"}`);
  console.log(`    Organic: ${organic ?? "N/A"}  BinStep: ${binStep ?? "N/A"}  Fee/TVL: ${feeTvl?.toFixed(4) ?? "N/A"}`);
  console.log(`    Pool: ${pool.address ?? pool.lbPair?.pubkey ?? "N/A"}`);

  if (positives.length > 0) {
    console.log(`    ✅ ${positives.join(" | ")}`);
  }
  if (warnings.length > 0) {
    console.log(`    ⚠️  ${warnings.join(" | ")}`);
  }
  console.log("");
  return { pool, score, risk };
}

function printHeader() {
  console.log("╔══════════════════════════════════════════════════════════════╗");
  console.log("║          DLMM Pool Screener & Analyzer v1.0                 ║");
  console.log("║          Powered by Meridian Trading Data                   ║");
  console.log("╚══════════════════════════════════════════════════════════════╝");
  console.log("");
  console.log("📊 Scoring based on 19-position backtest analysis:");
  console.log("   • Volatility < 3.0 → key profit driver (all winners had this)");
  console.log("   • Organic > 85 → organic volume (not bot-inflated)");
  console.log("   • Bin step 80-100 → optimal range");
  console.log("   • Fee/TVL > 0.05 → sufficient fee generation");
  console.log("");
}

function printSummary(results) {
  console.log("──────────────────────────────────────────────────────────────");
  console.log(`📈 Summary: ${results.length} pools analyzed`);
  const low = results.filter(r => r.score >= 80).length;
  const med = results.filter(r => r.score >= 60 && r.score < 80).length;
  const high = results.filter(r => r.score < 60).length;
  console.log(`   🟢 Low risk: ${low}  🟡 Medium: ${med}  🔴 High: ${high}`);
  console.log("");
  console.log("💡 Tip: Focus on 🟢 LOW risk pools for capital preservation.");
  console.log("   Avoid pools with volatility > 5.0 — all losing positions had this.");
  console.log("");
}

async function main() {
  const args = process.argv.slice(2);
  const get = (flag) => { const i = args.indexOf(flag); return i >= 0 ? args[i + 1] : null; };
  const has = (flag) => args.includes(flag);
  const topN = parseInt(get("--top") || DEFAULT_TOP);

  printHeader();

  let pools = [];

  if (has("--pool")) {
    const addr = get("--pool");
    const pool = await getPoolDetail(addr);
    pools = [pool];
  } else if (has("--token")) {
    const mint = get("--token");
    pools = await getTokenPools(mint);
  } else {
    pools = await getTrendingPools();
  }

  if (pools.length === 0) {
    console.log("No pools found.");
    process.exit(0);
  }

  // Score and sort
  const results = pools.map(p => {
    const { score, risk, warnings, positives } = scorePool(p);
    return { pool: p, score, risk, warnings, positives };
  });
  results.sort((a, b) => b.score - a.score);

  const top = results.slice(0, topN);

  if (has("--json")) {
    console.log(JSON.stringify(top, null, 2));
    process.exit(0);
  }

  top.forEach((r, i) => displayPool(r.pool, i));
  printSummary(results);
}

main().catch(e => {
  console.error("Fatal:", e.message);
  process.exit(1);
});
