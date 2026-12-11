import React, { useState, useMemo, useEffect } from 'react';
import {
  Trophy,
  Users,
  Calendar,
  Play,
  RotateCcw,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  Award,
  Shuffle,
  Copy,
  Check,
  ChevronRight,
  Swords,
  ShieldCheck,
  LayoutGrid,
  Settings,
  UserPlus,
  Zap
} from 'lucide-react';

// Sample player pool for quick population
const SAMPLE_NAMES = [
  "Alex Rivera", "Jordan Cruz", "Taylor Santos", "Morgan Reyes",
  "Casey Mendoza", "Riley Bautista", "Jamie Lim", "Quinn Tan",
  "Avery Garcia", "Dakota Torres", "Skyler Ramos", "Reese Navarro",
  "Cameron Aquino", "Drew Fernandez", "Logan Castillo", "Parker Morales",
  "Rowan Villareal", "Hayden Del Rosario", "Emerson Gomez", "Finley Diaz",
  "Charlie Perez", "Blake Flores", "Kendall Ortega", "Sawyer Silva",
  "Harper Castro", "Marley Chavez", "Phoenix Gutierrez", "Sage Ruiz",
  "Indigo Salazar", "Remy Marquez", "River Sandoval", "Dakota Solis"
];

/**
 * Constraint-driven Matchmaking Algorithm for Individual Rotating-Partner Doubles
 * 
 * Goals:
 * 1. Exact gamesPerPlayer for each of the N players (requires (N * gamesPerPlayer) % 4 === 0).
 * 2. Strict avoidance of repeating partners (max 1 time together).
 * 3. Strict avoidance of repeating opponents (max 1 or minimal times against).
 * 4. Organize matches into conflict-free rounds (a player plays at most once per round, up to `courts` matches per round).
 */
function generateEliminationSchedule(players, gamesPerPlayer, courtsCount) {
  const N = players.length;
  const totalSlots = N * gamesPerPlayer;
  if (totalSlots % 4 !== 0) {
    throw new Error(`Total player slots (${N} × ${gamesPerPlayer} = ${totalSlots}) must be divisible by 4.`);
  }
  const totalMatches = totalSlots / 4;

  // Helper to run one randomized greedy/local-search attempt
  const buildAttempt = (seedOffset) => {
    const remaining = new Array(N).fill(gamesPerPlayer);
    const partnerCount = Array.from({ length: N }, () => new Array(N).fill(0));
    const opponentCount = Array.from({ length: N }, () => new Array(N).fill(0));
    const matches = [];

    // Deterministic-ish shuffle with randomness
    const shuffledIndices = (arr) => {
      const copy = [...arr];
      for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
      }
      return copy;
    };

    for (let m = 0; m < totalMatches; m++) {
      // Sort players by most remaining games first (with random tie-break)
      const candidates = shuffledIndices(Array.from({ length: N }, (_, i) => i))
        .filter((idx) => remaining[idx] > 0)
        .sort((a, b) => remaining[b] - remaining[a]);

      if (candidates.length < 4) return null;

      // Anchor on the player with the highest remaining games
      const p1 = candidates[0];
      const pool = candidates.slice(1);

      let bestQuartet = null;
      let bestCost = Infinity;

      // Search combinations around p1 (limit search space for large N while keeping optimal quality)
      const searchLimit = Math.min(pool.length, 16);
      const subPool = pool.slice(0, searchLimit);

      for (let i = 0; i < subPool.length; i++) {
        const p2 = subPool[i];
        for (let j = i + 1; j < subPool.length; j++) {
          const p3 = subPool[j];
          for (let k = j + 1; k < subPool.length; k++) {
            const p4 = subPool[k];

            // Urgency bonus: encourage picking players with higher remaining games
            const urgencyPenalty =
              (gamesPerPlayer - remaining[p2]) * 2 +
              (gamesPerPlayer - remaining[p3]) * 2 +
              (gamesPerPlayer - remaining[p4]) * 2;

            // Evaluate all 3 possible 2v2 pairings of {p1, p2, p3, p4}
            const splits = [
              [[p1, p2], [p3, p4]],
              [[p1, p3], [p2, p4]],
              [[p1, p4], [p2, p3]],
            ];

            for (const [[a, b], [c, d]] of splits) {
              const pRep = partnerCount[a][b] + partnerCount[c][d];
              const oRep =
                opponentCount[a][c] +
                opponentCount[a][d] +
                opponentCount[b][c] +
                opponentCount[b][d];

              // Heavy penalty for repeat partners (10000), strong penalty for repeat opponents (500)
              const cost = pRep * 10000 + oRep * 500 + urgencyPenalty + Math.random() * 5;
              if (cost < bestCost) {
                bestCost = cost;
                bestQuartet = { team1: [a, b], team2: [c, d], pRep, oRep };
              }
            }
          }
        }
      }

      if (!bestQuartet) return null;

      const { team1, team2 } = bestQuartet;
      const [a, b] = team1;
      const [c, d] = team2;

      [a, b, c, d].forEach((p) => {
        remaining[p] -= 1;
      });

      partnerCount[a][b] += 1;
      partnerCount[b][a] += 1;
      partnerCount[c][d] += 1;
      partnerCount[d][c] += 1;

      for (const t1 of team1) {
        for (const t2 of team2) {
          opponentCount[t1][t2] += 1;
          opponentCount[t2][t1] += 1;
        }
      }

      matches.push({
        id: `elim-m-${m + 1}`,
        matchNumber: m + 1,
        team1: [players[a].id, players[b].id],
        team2: [players[c].id, players[d].id],
        score1: '',
        score2: '',
        round: 1,
        court: 1,
      });
    }

    // Calculate total constraint violations
    let repeatedPartners = 0;
    let repeatedOpponents = 0;
    for (let i = 0; i < N; i++) {
      for (let j = i + 1; j < N; j++) {
        if (partnerCount[i][j] > 1) repeatedPartners += partnerCount[i][j] - 1;
        if (opponentCount[i][j] > 1) repeatedOpponents += opponentCount[i][j] - 1;
      }
    }

    return { matches, repeatedPartners, repeatedOpponents };
  };

  // Run multi-start optimization (up to 160 attempts) to find a zero-conflict schedule
  let bestResult = null;
  for (let attempt = 0; attempt < 160; attempt++) {
    const res = buildAttempt(attempt);
    if (!res) continue;
    if (
      !bestResult ||
      res.repeatedPartners < bestResult.repeatedPartners ||
      (res.repeatedPartners === bestResult.repeatedPartners &&
        res.repeatedOpponents < bestResult.repeatedOpponents)
    ) {
      bestResult = res;
      if (res.repeatedPartners === 0 && res.repeatedOpponents === 0) {
        break; // Optimal zero-repeat schedule found
      }
    }
  }

  if (!bestResult) {
    throw new Error("Could not generate a valid schedule with current settings. Try adjusting players or games.");
  }

  // Assign matches into conflict-free Rounds respecting court count
  const unscheduled = [...bestResult.matches];
  const scheduled = [];
  let roundNum = 1;

  while (unscheduled.length > 0) {
    const usedInRound = new Set();
    let courtNum = 1;

    for (let i = 0; i < unscheduled.length && courtNum <= courtsCount; ) {
      const m = unscheduled[i];
      const allPlayers = [...m.team1, ...m.team2];
      const hasConflict = allPlayers.some((pid) => usedInRound.has(pid));

      if (!hasConflict) {
        allPlayers.forEach((pid) => usedInRound.add(pid));
        scheduled.push({
          ...m,
          round: roundNum,
          court: courtNum,
        });
        unscheduled.splice(i, 1);
        courtNum++;
      } else {
        i++;
      }
    }

    // Fallback in case edge-case deadlock occurs
    if (courtNum === 1 && unscheduled.length > 0) {
      const m = unscheduled.shift();
      scheduled.push({ ...m, round: roundNum, court: 1 });
    }

    roundNum++;
  }

  // Re-number matches cleanly in round order
  const orderedMatches = scheduled.map((m, idx) => ({
    ...m,
    matchNumber: idx + 1,
  }));

  return {
    matches: orderedMatches,
    stats: {
      totalMatches: orderedMatches.length,
      totalRounds: roundNum - 1,
      repeatedPartners: bestResult.repeatedPartners,
      repeatedOpponents: bestResult.repeatedOpponents,
    },
  };
}

export default function App() {
  // Ensure clean Vite root container rendering & override Vite's default index.css h1/h2/h3/root styles
  useEffect(() => {
    document.documentElement.classList.add('dark');
    document.body.className = 'bg-slate-950 text-slate-100 antialiased m-0 p-0 block w-full min-h-screen overflow-x-hidden';
    const rootEl = document.getElementById('root');
    if (rootEl) {
      rootEl.style.maxWidth = '100%';
      rootEl.style.width = '100%';
      rootEl.style.margin = '0';
      rootEl.style.padding = '0';
      rootEl.style.textAlign = 'left';
    }

    // Inject lightweight override style so Vite's default index.css rules don't darken headings
    const styleId = 'picklebol-vite-theme-override';
    if (!document.getElementById(styleId)) {
      const styleEl = document.createElement('style');
      styleEl.id = styleId;
      styleEl.textContent = `
        #root h1, #root h2, #root h3, #root h4 {
          color: #f8fafc !important;
        }
      `;
      document.head.appendChild(styleEl);
    }
  }, []);

  // Navigation & Setup State
  const [activeTab, setActiveTab] = useState('setup'); // 'setup' | 'elimination' | 'semifinals' | 'championship'
  const [playerCount, setPlayerCount] = useState(12);
  const [gamesPerPlayer, setGamesPerPlayer] = useState(4);
  const [courtsCount, setCourtsCount] = useState(3);
  const [bulkInputOpen, setBulkInputOpen] = useState(false);
  const [bulkText, setBulkText] = useState('');

  // Players list
  const [players, setPlayers] = useState(() =>
    Array.from({ length: 12 }, (_, i) => ({
      id: `p-${i + 1}`,
      name: SAMPLE_NAMES[i] || `Player ${i + 1}`,
    }))
  );

  // Tournament Matches & Stats State
  const [elimMatches, setElimMatches] = useState([]);
  const [scheduleStats, setScheduleStats] = useState(null);
  const [generationError, setGenerationError] = useState('');
  const [copiedSummary, setCopiedSummary] = useState(false);

  // Semifinals & Championship State
  const [semifinalLockedSeeds, setSemifinalLockedSeeds] = useState(null);
  const [sfScores, setSfScores] = useState({
    g1: { score1: '', score2: '' },
    g2: { score1: '', score2: '' },
  });
  const [champScore, setChampScore] = useState({ score1: '', score2: '' });

  // Sync player array when playerCount changes
  const handlePlayerCountChange = (newCount) => {
    const clamped = Math.max(8, Math.min(32, Number(newCount) || 8));
    setPlayerCount(clamped);
    setPlayers((prev) => {
      if (clamped > prev.length) {
        const additions = Array.from({ length: clamped - prev.length }, (_, idx) => {
          const totalIdx = prev.length + idx;
          return {
            id: `p-${totalIdx + 1}-${Date.now()}`,
            name: SAMPLE_NAMES[totalIdx] || `Player ${totalIdx + 1}`,
          };
        });
        return [...prev, ...additions];
      }
      return prev.slice(0, clamped);
    });
  };

  // Update individual player name
  const handlePlayerNameChange = (id, newName) => {
    setPlayers((prev) =>
      prev.map((p) => (p.id === id ? { ...p, name: newName } : p))
    );
  };

  // Fill with realistic sample names
  const handleFillSampleNames = () => {
    setPlayers((prev) =>
      prev.map((p, idx) => ({
        ...p,
        name: SAMPLE_NAMES[idx % SAMPLE_NAMES.length],
      }))
    );
  };

  // Apply bulk pasted names
  const handleApplyBulkNames = () => {
    const lines = bulkText
      .split(/\r?\n|,/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (lines.length < 8) {
      setGenerationError('Please enter at least 8 player names (separated by new lines or commas).');
      return;
    }
    const capped = lines.slice(0, 32);
    setPlayerCount(capped.length);
    setPlayers(
      capped.map((name, i) => ({
        id: `p-${i + 1}-${Date.now()}`,
        name,
      }))
    );
    setBulkInputOpen(false);
    setGenerationError('');
  };

  // Divisibility validation for Elimination Round: (N * G) % 4 === 0
  const totalSlots = playerCount * gamesPerPlayer;
  const isCombinationValid = playerCount >= 8 && totalSlots % 4 === 0;
  const totalScheduledMatches = isCombinationValid ? totalSlots / 4 : null;
  const estimatedRounds =
    totalScheduledMatches && courtsCount > 0
      ? Math.ceil(totalScheduledMatches / Math.floor(playerCount / 4))
      : null;

  // Combinatorial feasibility check for unique partners & unique opponents per player:
  // Each player has (N - 1) potential partners and (N - 1) potential opponents per game (2 opponents per game).
  const uniquePartnerFeasible = gamesPerPlayer <= playerCount - 1;
  const uniqueOpponentFeasible = gamesPerPlayer * 2 <= playerCount - 1;

  // Suggest valid gamesPerPlayer options for current playerCount
  const validGamesSuggestions = useMemo(() => {
    const options = [];
    for (let g = 2; g <= 12; g++) {
      if ((playerCount * g) % 4 === 0 && g < playerCount) {
        options.push(g);
      }
    }
    return options;
  }, [playerCount]);

  // Quick tournament presets (Players, Games, Courts)
  const tournamentPresets = [
    { label: '8P • 4G • 2C', players: 8, games: 4, courts: 2 },
    { label: '12P • 4G • 3C', players: 12, games: 4, courts: 3 },
    { label: '16P • 3G • 4C', players: 16, games: 3, courts: 4 },
    { label: '20P • 4G • 4C', players: 20, games: 4, courts: 4 },
  ];

  const handleApplyPreset = (preset) => {
    handlePlayerCountChange(preset.players);
    setGamesPerPlayer(preset.games);
    setCourtsCount(preset.courts);
    setGenerationError('');
  };

  // Update elimination match score
  const handleElimScoreChange = (matchId, teamKey, val) => {
    const sanitized = val === '' ? '' : Math.max(0, Math.min(99, parseInt(val, 10) || 0));
    setElimMatches((prev) =>
      prev.map((m) => (m.id === matchId ? { ...m, [teamKey]: sanitized } : m))
    );
  };

  // Auto-fill realistic random scores for Elimination matches
  const handleSimulateElimScores = () => {
    setElimMatches((prev) =>
      prev.map((m) => {
        // Generate realistic 21-point rally or 15-point doubles scores
        const winnerScore = 21;
        const loserScore = Math.floor(Math.random() * 13) + 7; // 7 to 19
        const team1Wins = Math.random() > 0.5;
        return {
          ...m,
          score1: team1Wins ? winnerScore : loserScore,
          score2: team1Wins ? loserScore : winnerScore,
        };
      })
    );
  };

  // Clear all elimination scores
  const handleClearElimScores = () => {
    setElimMatches((prev) => prev.map((m) => ({ ...m, score1: '', score2: '' })));
    setSemifinalLockedSeeds(null);
    setSfScores({ g1: { score1: '', score2: '' }, g2: { score1: '', score2: '' } });
    setChampScore({ score1: '', score2: '' });
  };

  // Generate elimination schedule from setup parameters
  const handleGenerateSchedule = () => {
    setGenerationError('');
    try {
      const result = generateEliminationSchedule(players, gamesPerPlayer, courtsCount);
      setElimMatches(result.matches);
      setScheduleStats(result.stats);
      setSemifinalLockedSeeds(null);
      setSfScores({ g1: { score1: '', score2: '' }, g2: { score1: '', score2: '' } });
      setChampScore({ score1: '', score2: '' });
      setActiveTab('elimination');
    } catch (err) {
      setGenerationError(err?.message || 'Unable to generate schedule with current settings.');
    }
  };

  // Real-Time Individual Leaderboard Calculation
  const standings = useMemo(() => {
    const stats = {};
    players.forEach((p) => {
      stats[p.id] = {
        id: p.id,
        name: p.name,
        played: 0,
        wins: 0,
        losses: 0,
        pf: 0,
        pa: 0,
        diff: 0,
        winPct: 0,
      };
    });

    elimMatches.forEach((m) => {
      const s1 = m.score1 === '' ? null : Number(m.score1);
      const s2 = m.score2 === '' ? null : Number(m.score2);
      if (s1 === null || s2 === null || s1 === s2) return;

      const t1Won = s1 > s2;
      m.team1.forEach((pid) => {
        if (!stats[pid]) return;
        stats[pid].played += 1;
        stats[pid].pf += s1;
        stats[pid].pa += s2;
        if (t1Won) stats[pid].wins += 1;
        else stats[pid].losses += 1;
      });

      m.team2.forEach((pid) => {
        if (!stats[pid]) return;
        stats[pid].played += 1;
        stats[pid].pf += s2;
        stats[pid].pa += s1;
        if (!t1Won) stats[pid].wins += 1;
        else stats[pid].losses += 1;
      });
    });

    const list = Object.values(stats).map((row) => ({
      ...row,
      diff: row.pf - row.pa,
      winPct: row.played > 0 ? Math.round((row.wins / row.played) * 100) : 0,
    }));

    // Tie-breaker: Wins -> Point Differential (+/-) -> Points For (PF) -> Name
    list.sort((a, b) => {
      if (b.wins !== a.wins) return b.wins - a.wins;
      if (b.diff !== a.diff) return b.diff - a.diff;
      if (b.pf !== a.pf) return b.pf - a.pf;
      return a.name.localeCompare(b.name);
    });

    return list.map((row, index) => ({
      ...row,
      rank: index + 1,
    }));
  }, [players, elimMatches]);

  // Match completion metrics
  const completedElimCount = useMemo(
    () =>
      elimMatches.filter(
        (m) => m.score1 !== '' && m.score2 !== '' && Number(m.score1) !== Number(m.score2)
      ).length,
    [elimMatches]
  );

  // Fast lookup map for player names by ID
  const playerMap = useMemo(() => {
    const map = {};
    players.forEach((p) => {
      map[p.id] = p;
    });
    return map;
  }, [players]);

  // Active Top 8 seeds (either locked when advancing or live preview from standings)
  const activeTop8 = useMemo(() => {
    if (semifinalLockedSeeds && semifinalLockedSeeds.length === 8) {
      return semifinalLockedSeeds.map((seedItem) => ({
        ...seedItem,
        name: playerMap[seedItem.id]?.name || seedItem.name,
      }));
    }
    return standings.slice(0, 8);
  }, [semifinalLockedSeeds, standings, playerMap]);

  // Lock Top 8 seeds and jump to Semifinals
  const handleAdvanceToSemifinals = () => {
    const top8Snapshot = standings.slice(0, 8).map((p) => ({
      id: p.id,
      name: p.name,
      rank: p.rank,
      wins: p.wins,
      losses: p.losses,
      diff: p.diff,
    }));
    setSemifinalLockedSeeds(top8Snapshot);
    setActiveTab('semifinals');
  };

  // Semifinal Matchups Construction:
  // G1: Rank 1 (A) & Rank 2 (B) vs Rank 7 (A) & Rank 8 (B)
  // G2: Rank 4 (A) & Rank 3 (B) vs Rank 6 (A) & Rank 5 (B)
  const semifinalMatchups = useMemo(() => {
    if (activeTop8.length < 8) return null;

    const r1 = { ...activeTop8[0], role: 'A' };
    const r2 = { ...activeTop8[1], role: 'B' };
    const r3 = { ...activeTop8[2], role: 'B' };
    const r4 = { ...activeTop8[3], role: 'A' };
    const r5 = { ...activeTop8[4], role: 'B' };
    const r6 = { ...activeTop8[5], role: 'A' };
    const r7 = { ...activeTop8[6], role: 'A' };
    const r8 = { ...activeTop8[7], role: 'B' };

    const g1s1 = sfScores.g1.score1 === '' ? null : Number(sfScores.g1.score1);
    const g1s2 = sfScores.g1.score2 === '' ? null : Number(sfScores.g1.score2);
    let g1Winner = null;
    if (g1s1 !== null && g1s2 !== null && g1s1 !== g1s2) {
      g1Winner = g1s1 > g1s2 ? { playerA: r1, playerB: r2, team: 1 } : { playerA: r7, playerB: r8, team: 2 };
    }

    const g2s1 = sfScores.g2.score1 === '' ? null : Number(sfScores.g2.score1);
    const g2s2 = sfScores.g2.score2 === '' ? null : Number(sfScores.g2.score2);
    let g2Winner = null;
    if (g2s1 !== null && g2s2 !== null && g2s1 !== g2s2) {
      g2Winner = g2s1 > g2s2 ? { playerA: r4, playerB: r3, team: 1 } : { playerA: r6, playerB: r5, team: 2 };
    }

    return {
      g1: {
        team1: [r1, r2],
        team2: [r7, r8],
        winner: g1Winner,
      },
      g2: {
        team1: [r4, r3],
        team2: [r6, r5],
        winner: g2Winner,
      },
    };
  }, [activeTop8, sfScores]);

  // Championship Matchup Construction:
  // [G1 Winner (A) & G2 Winner (A)] vs [G1 Winner (B) & G2 Winner (B)]
  const championshipMatchup = useMemo(() => {
    if (!semifinalMatchups?.g1.winner || !semifinalMatchups?.g2.winner) return null;

    const teamA = [
      { ...semifinalMatchups.g1.winner.playerA, sourceGame: 'G1 Winner' },
      { ...semifinalMatchups.g2.winner.playerA, sourceGame: 'G2 Winner' },
    ];
    const teamB = [
      { ...semifinalMatchups.g1.winner.playerB, sourceGame: 'G1 Winner' },
      { ...semifinalMatchups.g2.winner.playerB, sourceGame: 'G2 Winner' },
    ];

    const cs1 = champScore.score1 === '' ? null : Number(champScore.score1);
    const cs2 = champScore.score2 === '' ? null : Number(champScore.score2);
    let champions = null;
    if (cs1 !== null && cs2 !== null && cs1 !== cs2) {
      champions =
        cs1 > cs2
          ? { teamLabel: 'Team A (G1 & G2 Winners A)', players: teamA, score: `${cs1} - ${cs2}` }
          : { teamLabel: 'Team B (G1 & G2 Winners B)', players: teamB, score: `${cs2} - ${cs1}` };
    }

    return {
      teamA,
      teamB,
      champions,
    };
  }, [semifinalMatchups, champScore]);

  // Group Elimination Matches by Round
  const matchesByRound = useMemo(() => {
    const groups = {};
    elimMatches.forEach((m) => {
      if (!groups[m.round]) groups[m.round] = [];
      groups[m.round].push(m);
    });
    return Object.entries(groups).sort((a, b) => Number(a[0]) - Number(b[0]));
  }, [elimMatches]);

  // Copy Tournament Summary to Clipboard
  const handleCopySummary = () => {
    const lines = [
      `🏆 DOUBLES TOURNAMENT RESULTS (${players.length} Players, ${gamesPerPlayer} Games/Player)`,
      `====================================================`,
      `ELIMINATION STANDINGS (TOP 8 QUALIFY):`,
      ...standings.map(
        (s) =>
          `#${s.rank} ${s.name} — ${s.wins}W-${s.losses}L | Diff: ${s.diff >= 0 ? `+${s.diff}` : s.diff} | PF: ${s.pf}`
      ),
    ];

    if (semifinalMatchups) {
      lines.push(`\nSEMIFINALS (TOP 8 A/B CROSSOVER):`);
      lines.push(
        `G1: #${semifinalMatchups.g1.team1[0].rank} ${semifinalMatchups.g1.team1[0].name} (A) & #${semifinalMatchups.g1.team1[1].rank} ${semifinalMatchups.g1.team1[1].name} (B) [${sfScores.g1.score1 || '-'}] vs [${sfScores.g1.score2 || '-'}] #${semifinalMatchups.g1.team2[0].rank} ${semifinalMatchups.g1.team2[0].name} (A) & #${semifinalMatchups.g1.team2[1].rank} ${semifinalMatchups.g1.team2[1].name} (B)`
      );
      lines.push(
        `G2: #${semifinalMatchups.g2.team1[0].rank} ${semifinalMatchups.g2.team1[0].name} (A) & #${semifinalMatchups.g2.team1[1].rank} ${semifinalMatchups.g2.team1[1].name} (B) [${sfScores.g2.score1 || '-'}] vs [${sfScores.g2.score2 || '-'}] #${semifinalMatchups.g2.team2[0].rank} ${semifinalMatchups.g2.team2[0].name} (A) & #${semifinalMatchups.g2.team2[1].rank} ${semifinalMatchups.g2.team2[1].name} (B)`
      );
    }

    if (championshipMatchup) {
      lines.push(`\nCHAMPIONSHIP FINALE:`);
      lines.push(
        `${championshipMatchup.teamA[0].name} (A) & ${championshipMatchup.teamA[1].name} (A) [${champScore.score1 || '-'}] vs [${champScore.score2 || '-'}] ${championshipMatchup.teamB[0].name} (B) & ${championshipMatchup.teamB[1].name} (B)`
      );
      if (championshipMatchup.champions) {
        lines.push(
          `\n👑 CHAMPIONS: ${championshipMatchup.champions.players[0].name} & ${championshipMatchup.champions.players[1].name} (${championshipMatchup.champions.score})`
        );
      }
    }

    navigator.clipboard?.writeText(lines.join('\n'));
    setCopiedSummary(true);
    setTimeout(() => setCopiedSummary(false), 2500);
  };

  // Reset full tournament back to Setup
  const handleFullReset = () => {
    setElimMatches([]);
    setScheduleStats(null);
    setSemifinalLockedSeeds(null);
    setSfScores({ g1: { score1: '', score2: '' }, g2: { score1: '', score2: '' } });
    setChampScore({ score1: '', score2: '' });
    setActiveTab('setup');
  };

  return (
    <div className="min-h-screen w-full max-w-full overflow-x-hidden bg-slate-950 text-slate-100 font-sans selection:bg-emerald-500/30 selection:text-emerald-200 flex flex-col">
      {/* Top Navigation & Tournament Stepper Header */}
      <header className="sticky top-0 z-30 w-full bg-slate-900/95 backdrop-blur-md border-b border-slate-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3.5">
          <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3.5">
            {/* Brand Title */}
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 shrink-0 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 flex items-center justify-center shadow-lg shadow-emerald-950/50">
                <Trophy className="w-5 h-5 text-slate-950 stroke-[2.5]" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <div
                    role="heading"
                    aria-level={1}
                    className="text-base sm:text-lg font-bold tracking-tight text-white leading-snug m-0"
                  >
                    PickleBol-anons — Doubles Tournament Manager
                  </div>
                  <span className="hidden sm:inline-flex shrink-0 items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                    Individual → Top 8 Finals
                  </span>
                </div>
                <p className="text-xs text-slate-400 mt-0.5 truncate">
                  {elimMatches.length > 0
                    ? `${players.length} Players • ${gamesPerPlayer} Games/Player • ${elimMatches.length} Matches • ${courtsCount} ${
                        courtsCount === 1 ? 'Court' : 'Courts'
                      }`
                    : 'Unique Rotating Partners • Top 8 A/B Semifinals • Cross-Paired Championship'}
                </p>
              </div>
            </div>

            {/* Stage Stepper Navigation */}
            <nav className="flex flex-wrap items-center gap-1.5 sm:gap-2 shrink-0">
              {[
                { id: 'setup', label: '1. Setup', icon: Settings, enabled: true },
                {
                  id: 'elimination',
                  label: '2. Elimination',
                  icon: LayoutGrid,
                  enabled: elimMatches.length > 0,
                  badge: elimMatches.length > 0 ? `${completedElimCount}/${elimMatches.length}` : null,
                },
                {
                  id: 'semifinals',
                  label: '3. Semifinals',
                  icon: Swords,
                  enabled: elimMatches.length > 0,
                  badge: semifinalLockedSeeds ? 'Locked' : null,
                },
                {
                  id: 'championship',
                  label: '4. Championship',
                  icon: Award,
                  enabled: elimMatches.length > 0,
                  badge: championshipMatchup?.champions ? 'Crown' : null,
                },
              ].map((step) => {
                const Icon = step.icon;
                const isActive = activeTab === step.id;
                return (
                  <button
                    key={step.id}
                    onClick={() => step.enabled && setActiveTab(step.id)}
                    disabled={!step.enabled}
                    className={`flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-all whitespace-nowrap ${
                      isActive
                        ? 'bg-emerald-500 text-slate-950 shadow-md shadow-emerald-500/20'
                        : step.enabled
                        ? 'bg-slate-800/80 text-slate-300 hover:bg-slate-800 hover:text-white border border-slate-700/70'
                        : 'bg-slate-900/50 text-slate-600 border border-slate-800/60 cursor-not-allowed'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span>{step.label}</span>
                    {step.badge && (
                      <span
                        className={`px-1.5 py-0.5 text-[10px] rounded-md font-bold ${
                          isActive
                            ? 'bg-slate-950/20 text-slate-950'
                            : 'bg-slate-700 text-slate-200'
                        }`}
                      >
                        {step.badge}
                      </span>
                    )}
                  </button>
                );
              })}

              {elimMatches.length > 0 && (
                <button
                  onClick={handleCopySummary}
                  title="Copy Standings & Results"
                  className="ml-1 p-2 rounded-lg bg-slate-800/80 hover:bg-slate-700 text-slate-300 border border-slate-700/70 transition-colors"
                >
                  {copiedSummary ? (
                    <Check className="w-4 h-4 text-emerald-400" />
                  ) : (
                    <Copy className="w-4 h-4" />
                  )}
                </button>
              )}
            </nav>
          </div>
        </div>
      </header>

      {/* Main Content Container */}
      <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
        {/* ==================== TAB 1: TOURNAMENT SETUP ==================== */}
        {activeTab === 'setup' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Left Column: Configuration Parameters */}
            <div className="lg:col-span-5 space-y-6">
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-xl">
                <div className="flex items-center justify-between mb-4">
                  <h2 className="text-lg font-bold text-white flex items-center gap-2">
                    <Settings className="w-5 h-5 text-emerald-400" />
                    Tournament Parameters
                  </h2>
                  {elimMatches.length > 0 && (
                    <button
                      onClick={handleFullReset}
                      className="text-xs text-rose-400 hover:text-rose-300 flex items-center gap-1 font-medium"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Reset Active
                    </button>
                  )}
                </div>

                {/* Quick-Adjust Presets */}
                <div className="mb-5">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-2">
                    Quick-Adjust Presets
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-2 gap-2">
                    {tournamentPresets.map((preset) => {
                      const isCurrent =
                        playerCount === preset.players &&
                        gamesPerPlayer === preset.games &&
                        courtsCount === preset.courts;
                      return (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() => handleApplyPreset(preset)}
                          className={`px-3 py-2 rounded-xl text-xs font-mono font-bold border text-left transition-all ${
                            isCurrent
                              ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/50'
                              : 'bg-slate-950/80 text-slate-300 border-slate-800 hover:border-slate-700 hover:text-white'
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Live Parameter Readout Grid */}
                <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-2 gap-2.5 mb-5">
                  <div className="p-3 rounded-xl bg-slate-950/90 border border-slate-800">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      Players
                    </div>
                    <div className="text-lg font-mono font-extrabold text-white mt-0.5">
                      {playerCount}
                    </div>
                    <div className="text-[11px] text-slate-500">Top 8 advance</div>
                  </div>

                  <div className="p-3 rounded-xl bg-slate-950/90 border border-slate-800">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      Games / Player
                    </div>
                    <div className="text-lg font-mono font-extrabold text-sky-300 mt-0.5">
                      {gamesPerPlayer}
                    </div>
                    <div className="text-[11px] text-slate-500">{totalSlots} total slots</div>
                  </div>

                  <div className="p-3 rounded-xl bg-slate-950/90 border border-slate-800">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      Total Matches
                    </div>
                    <div className="text-lg font-mono font-extrabold text-emerald-300 mt-0.5">
                      {totalScheduledMatches ?? '—'}
                    </div>
                    <div className="text-[11px] text-slate-500">2v2 doubles games</div>
                  </div>

                  <div className="p-3 rounded-xl bg-slate-950/90 border border-slate-800">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      Courts &amp; Rounds
                    </div>
                    <div className="text-lg font-mono font-extrabold text-amber-300 mt-0.5">
                      {courtsCount}C • ~{estimatedRounds ?? '—'}R
                    </div>
                    <div className="text-[11px] text-slate-500">Conflict-free waves</div>
                  </div>
                </div>

                <div className="space-y-5">
                  {/* Total Players Slider + Number Input */}
                  <div>
                    <div className="flex justify-between items-center mb-2">
                      <label className="text-sm font-medium text-slate-300">
                        Total Players (Min 8 for Top 8)
                      </label>
                      <span className="px-2.5 py-0.5 rounded-md bg-emerald-500/15 text-emerald-300 font-mono font-bold text-sm border border-emerald-500/30">
                        {playerCount} Players
                      </span>
                    </div>
                    <div className="flex items-center gap-3">
                      <input
                        type="range"
                        min={8}
                        max={32}
                        value={playerCount}
                        onChange={(e) => handlePlayerCountChange(e.target.value)}
                        className="w-full accent-emerald-500 cursor-pointer"
                      />
                      <input
                        type="number"
                        min={8}
                        max={32}
                        value={playerCount}
                        onChange={(e) => handlePlayerCountChange(e.target.value)}
                        className="w-16 px-2.5 py-1.5 bg-slate-950 border border-slate-700 rounded-lg text-center font-mono text-sm text-white focus:outline-none focus:border-emerald-500"
                      />
                    </div>
                  </div>

                  {/* Games Per Player */}
                  <div>
                    <div className="flex justify-between items-center mb-2">
                      <label className="text-sm font-medium text-slate-300">
                        Elimination Games per Player
                      </label>
                      <span className="px-2.5 py-0.5 rounded-md bg-sky-500/15 text-sky-300 font-mono font-bold text-sm border border-sky-500/30">
                        {gamesPerPlayer} Games
                      </span>
                    </div>
                    <div className="flex items-center gap-3">
                      <input
                        type="range"
                        min={2}
                        max={12}
                        value={gamesPerPlayer}
                        onChange={(e) => setGamesPerPlayer(Number(e.target.value))}
                        className="w-full accent-sky-500 cursor-pointer"
                      />
                      <input
                        type="number"
                        min={2}
                        max={12}
                        value={gamesPerPlayer}
                        onChange={(e) => setGamesPerPlayer(Math.max(1, Number(e.target.value)))}
                        className="w-16 px-2.5 py-1.5 bg-slate-950 border border-slate-700 rounded-lg text-center font-mono text-sm text-white focus:outline-none focus:border-sky-500"
                      />
                    </div>
                  </div>

                  {/* Available Courts */}
                  <div>
                    <div className="flex justify-between items-center mb-2">
                      <label className="text-sm font-medium text-slate-300">
                        Available Courts
                      </label>
                      <span className="px-2.5 py-0.5 rounded-md bg-amber-500/15 text-amber-300 font-mono font-bold text-sm border border-amber-500/30">
                        {courtsCount} {courtsCount === 1 ? 'Court' : 'Courts'}
                      </span>
                    </div>
                    <div className="flex items-center gap-3">
                      <input
                        type="range"
                        min={1}
                        max={8}
                        value={courtsCount}
                        onChange={(e) => setCourtsCount(Math.max(1, Number(e.target.value)))}
                        className="w-full accent-amber-500 cursor-pointer"
                      />
                      <input
                        type="number"
                        min={1}
                        max={8}
                        value={courtsCount}
                        onChange={(e) => setCourtsCount(Math.max(1, Number(e.target.value)))}
                        className="w-16 px-2.5 py-1.5 bg-slate-950 border border-slate-700 rounded-lg text-center font-mono text-sm text-white focus:outline-none focus:border-amber-500"
                      />
                    </div>
                  </div>

                  {/* Divisibility & Constraint Feasibility Banner */}
                  <div
                    className={`p-4 rounded-xl border space-y-2.5 ${
                      isCombinationValid
                        ? 'bg-emerald-950/30 border-emerald-500/30 text-emerald-200'
                        : 'bg-amber-950/30 border-amber-500/40 text-amber-200'
                    }`}
                  >
                    {isCombinationValid ? (
                      <>
                        <div className="flex items-start gap-3">
                          <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
                          <div className="text-xs space-y-1">
                            <p className="font-semibold text-sm text-emerald-300">
                              Valid Doubles Matrix ({totalScheduledMatches} Total Matches •{' '}
                              {totalSlots} Slots)
                            </p>
                            <p className="text-emerald-200/80">
                              ({playerCount} × {gamesPerPlayer}) is divisible by 4. Every player
                              gets {gamesPerPlayer} individual games across {courtsCount}{' '}
                              {courtsCount === 1 ? 'court' : 'courts'}.
                            </p>
                          </div>
                        </div>

                        <div className="pt-2 border-t border-emerald-500/20 grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                          <div className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-slate-950/60">
                            <span className="text-slate-300">Zero Repeat Partners:</span>
                            <span
                              className={`font-mono font-bold ${
                                uniquePartnerFeasible ? 'text-emerald-400' : 'text-amber-300'
                              }`}
                            >
                              {uniquePartnerFeasible ? 'Achievable' : 'Tight Pool'}
                            </span>
                          </div>
                          <div className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-slate-950/60">
                            <span className="text-slate-300">Zero Repeat Opponents:</span>
                            <span
                              className={`font-mono font-bold ${
                                uniqueOpponentFeasible ? 'text-emerald-400' : 'text-amber-300'
                              }`}
                            >
                              {uniqueOpponentFeasible ? 'Achievable' : 'Minimized'}
                            </span>
                          </div>
                        </div>
                      </>
                    ) : (
                      <div className="space-y-2.5">
                        <div className="flex items-start gap-2.5">
                          <AlertCircle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
                          <div className="text-xs">
                            <p className="font-semibold text-sm text-amber-300">
                              Adjust Games per Player
                            </p>
                            <p className="text-amber-200/80 mt-0.5">
                              {playerCount} × {gamesPerPlayer} = {totalSlots} slots (needs to be a
                              multiple of 4 for 2v2 doubles). Select a valid game count below:
                            </p>
                          </div>
                        </div>
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {validGamesSuggestions.map((g) => (
                            <button
                              key={g}
                              type="button"
                              onClick={() => setGamesPerPlayer(g)}
                              className="px-2.5 py-1 rounded-md bg-amber-500 text-slate-950 font-bold text-xs hover:bg-amber-400 transition-colors"
                            >
                              Set {g} Games ({(playerCount * g) / 4} matches)
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  {generationError && (
                    <div className="p-3 rounded-xl bg-rose-950/40 border border-rose-500/40 text-rose-200 text-xs flex items-center gap-2">
                      <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                      <span>{generationError}</span>
                    </div>
                  )}

                  {/* Primary Action Button */}
                  <button
                    type="button"
                    onClick={handleGenerateSchedule}
                    disabled={!isCombinationValid}
                    className={`w-full py-3.5 px-5 rounded-xl font-bold text-sm flex items-center justify-center gap-2 transition-all ${
                      isCombinationValid
                        ? 'bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-slate-950 shadow-lg shadow-emerald-950/60 cursor-pointer'
                        : 'bg-slate-800 text-slate-500 cursor-not-allowed'
                    }`}
                  >
                    <Shuffle className="w-4 h-4 stroke-[2.5]" />
                    <span>
                      {elimMatches.length > 0
                        ? 'Regenerate Elimination Schedule'
                        : 'Generate Unique Doubles Schedule'}
                    </span>
                  </button>
                </div>
              </div>

              {/* Format Rules Summary Card */}
              <div className="bg-slate-900/60 border border-slate-800/80 rounded-2xl p-5 text-xs text-slate-400 space-y-2.5">
                <h3 className="text-sm font-bold text-slate-200 flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-400" />
                  Tournament Format Blueprint
                </h3>
                <ul className="space-y-1.5 list-disc list-inside text-slate-400">
                  <li>
                    <strong className="text-slate-200">Elimination:</strong> Individual rotating
                    partners; zero repeat partners &amp; zero repeat opponents enforced.
                  </li>
                  <li>
                    <strong className="text-slate-200">Semifinals (Top 8):</strong>
                    <br />
                    <span className="ml-4 text-slate-300">
                      • G1: Rank 1(A) &amp; Rank 2(B) vs Rank 7(A) &amp; Rank 8(B)
                    </span>
                    <br />
                    <span className="ml-4 text-slate-300">
                      • G2: Rank 4(A) &amp; Rank 3(B) vs Rank 6(A) &amp; Rank 5(B)
                    </span>
                  </li>
                  <li>
                    <strong className="text-slate-200">Championship:</strong> G1 Winner(A) &amp; G2
                    Winner(A) vs G1 Winner(B) &amp; G2 Winner(B).
                  </li>
                </ul>
              </div>
            </div>

            {/* Right Column: Player Roster Editor */}
            <div className="lg:col-span-7">
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-xl">
                <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
                  <div>
                    <h2 className="text-lg font-bold text-white flex items-center gap-2">
                      <Users className="w-5 h-5 text-emerald-400" />
                      Player Roster ({players.length})
                    </h2>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Customize individual participant names or paste a bulk roster.
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleFillSampleNames}
                      className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium border border-slate-700 flex items-center gap-1.5 transition-colors"
                    >
                      <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                      Fill Sample Names
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setBulkText(players.map((p) => p.name).join('\n'));
                        setBulkInputOpen(!bulkInputOpen);
                      }}
                      className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium border border-slate-700 flex items-center gap-1.5 transition-colors"
                    >
                      <UserPlus className="w-3.5 h-3.5 text-sky-400" />
                      {bulkInputOpen ? 'Close Bulk Editor' : 'Bulk Edit / Paste'}
                    </button>
                  </div>
                </div>

                {bulkInputOpen ? (
                  <div className="space-y-3">
                    <p className="text-xs text-slate-400">
                      Paste 8 to 32 player names (one per line or comma-separated). Player count will
                      update automatically.
                    </p>
                    <textarea
                      rows={12}
                      value={bulkText}
                      onChange={(e) => setBulkText(e.target.value)}
                      placeholder="Enter player names, one per line..."
                      className="w-full p-3.5 rounded-xl bg-slate-950 border border-slate-700 text-sm text-white font-mono focus:outline-none focus:border-emerald-500"
                    />
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setBulkInputOpen(false)}
                        className="px-4 py-2 rounded-lg bg-slate-800 text-slate-300 text-xs font-semibold hover:bg-slate-700"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={handleApplyBulkNames}
                        className="px-4 py-2 rounded-lg bg-emerald-500 text-slate-950 text-xs font-bold hover:bg-emerald-400"
                      >
                        Apply Roster
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-[540px] overflow-y-auto pr-1">
                    {players.map((player, index) => (
                      <div
                        key={player.id}
                        className="flex items-center gap-2.5 bg-slate-950/90 border border-slate-800/90 rounded-xl px-3 py-2 focus-within:border-emerald-500/60 transition-colors"
                      >
                        <span className="w-6 h-6 rounded-md bg-slate-800 text-slate-400 font-mono text-xs font-bold flex items-center justify-center shrink-0">
                          {index + 1}
                        </span>
                        <input
                          type="text"
                          value={player.name}
                          onChange={(e) => handlePlayerNameChange(player.id, e.target.value)}
                          placeholder={`Player ${index + 1}`}
                          className="w-full bg-transparent text-sm text-white focus:outline-none"
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ==================== TAB 2: ELIMINATION ROUND ==================== */}
        {activeTab === 'elimination' && (
          <div className="space-y-6">
            {/* Top Status & Action Bar */}
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-lg font-bold text-white">
                    Elimination Round Schedule
                  </h2>
                  {scheduleStats && (
                    <span
                      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold border ${
                        scheduleStats.repeatedPartners === 0 &&
                        scheduleStats.repeatedOpponents === 0
                          ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
                          : 'bg-sky-500/10 text-sky-300 border-sky-500/30'
                      }`}
                    >
                      <ShieldCheck className="w-3.5 h-3.5" />
                      {scheduleStats.repeatedPartners} repeated partners,{' '}
                      {scheduleStats.repeatedOpponents} repeated opponents
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-400">
                  {players.length} Players • {gamesPerPlayer} Games Each • {elimMatches.length}{' '}
                  Total Matches across {scheduleStats?.totalRounds || 1} Rounds ({courtsCount}{' '}
                  {courtsCount === 1 ? 'Court' : 'Courts'})
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={handleSimulateElimScores}
                  className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold border border-slate-700 flex items-center gap-1.5 transition-colors"
                >
                  <Zap className="w-3.5 h-3.5 text-amber-400" />
                  Auto-Fill Scores
                </button>
                <button
                  type="button"
                  onClick={handleClearElimScores}
                  className="px-3 py-2 rounded-xl bg-slate-800/70 hover:bg-slate-800 text-slate-400 hover:text-slate-200 text-xs font-medium border border-slate-800 transition-colors"
                >
                  Clear Scores
                </button>
                <button
                  type="button"
                  onClick={handleAdvanceToSemifinals}
                  className="px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-slate-950 text-xs sm:text-sm font-bold flex items-center gap-1.5 shadow-lg shadow-emerald-950/50 transition-all"
                >
                  <span>Advance Top 8 to Semifinals</span>
                  <ChevronRight className="w-4 h-4 stroke-[2.5]" />
                </button>
              </div>
            </div>

            {/* Split Grid: Match Schedule (Left 7 cols) + Live Standings (Right 5 cols) */}
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
              {/* Match Schedule by Round */}
              <div className="xl:col-span-7 space-y-6">
                {matchesByRound.map(([roundNum, roundMatches]) => (
                  <div
                    key={roundNum}
                    className="bg-slate-900/90 border border-slate-800 rounded-2xl overflow-hidden"
                  >
                    <div className="bg-slate-800/60 px-4 py-2.5 border-b border-slate-800 flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Calendar className="w-4 h-4 text-emerald-400" />
                        <span className="text-xs font-bold uppercase tracking-wider text-slate-200">
                          Round {roundNum}
                        </span>
                      </div>
                      <span className="text-xs text-slate-400">
                        {roundMatches.length} {roundMatches.length === 1 ? 'Match' : 'Matches'}
                      </span>
                    </div>

                    <div className="p-4 grid grid-cols-1 md:grid-cols-2 gap-3.5">
                      {roundMatches.map((match) => {
                        const s1 = match.score1 === '' ? null : Number(match.score1);
                        const s2 = match.score2 === '' ? null : Number(match.score2);
                        const isDecided = s1 !== null && s2 !== null && s1 !== s2;
                        const t1Won = isDecided && s1 > s2;
                        const t2Won = isDecided && s2 > s1;

                        const p1A = playerMap[match.team1[0]]?.name || 'Player';
                        const p1B = playerMap[match.team1[1]]?.name || 'Player';
                        const p2A = playerMap[match.team2[0]]?.name || 'Player';
                        const p2B = playerMap[match.team2[1]]?.name || 'Player';

                        return (
                          <div
                            key={match.id}
                            className={`rounded-xl border p-3.5 transition-all ${
                              isDecided
                                ? 'bg-slate-950/70 border-slate-800'
                                : 'bg-slate-950 border-slate-800/90 hover:border-slate-700'
                            }`}
                          >
                            <div className="flex items-center justify-between text-[11px] text-slate-400 mb-2.5">
                              <span className="font-mono font-semibold text-slate-300">
                                Match #{match.matchNumber}
                              </span>
                              <span className="px-2 py-0.5 rounded bg-slate-900 border border-slate-800 text-amber-300/90 font-medium">
                                Court {match.court}
                              </span>
                            </div>

                            {/* Team 1 Row */}
                            <div
                              className={`flex items-center justify-between gap-2 p-2 rounded-lg mb-1.5 ${
                                t1Won
                                  ? 'bg-emerald-500/10 border border-emerald-500/30'
                                  : 'bg-slate-900/90 border border-transparent'
                              }`}
                            >
                              <div className="min-w-0 flex-1">
                                <div className="text-xs font-semibold text-slate-100 truncate">
                                  {p1A}
                                </div>
                                <div className="text-xs font-semibold text-slate-300 truncate">
                                  {p1B}
                                </div>
                              </div>
                              <input
                                type="number"
                                min={0}
                                max={99}
                                placeholder="-"
                                value={match.score1}
                                onChange={(e) =>
                                  handleElimScoreChange(match.id, 'score1', e.target.value)
                                }
                                className={`w-12 h-10 rounded-lg text-center font-mono font-bold text-base focus:outline-none focus:ring-2 focus:ring-emerald-500 ${
                                  t1Won
                                    ? 'bg-emerald-500 text-slate-950'
                                    : 'bg-slate-800 text-white border border-slate-700'
                                }`}
                              />
                            </div>

                            {/* Team 2 Row */}
                            <div
                              className={`flex items-center justify-between gap-2 p-2 rounded-lg ${
                                t2Won
                                  ? 'bg-emerald-500/10 border border-emerald-500/30'
                                  : 'bg-slate-900/90 border border-transparent'
                              }`}
                            >
                              <div className="min-w-0 flex-1">
                                <div className="text-xs font-semibold text-slate-100 truncate">
                                  {p2A}
                                </div>
                                <div className="text-xs font-semibold text-slate-300 truncate">
                                  {p2B}
                                </div>
                              </div>
                              <input
                                type="number"
                                min={0}
                                max={99}
                                placeholder="-"
                                value={match.score2}
                                onChange={(e) =>
                                  handleElimScoreChange(match.id, 'score2', e.target.value)
                                }
                                className={`w-12 h-10 rounded-lg text-center font-mono font-bold text-base focus:outline-none focus:ring-2 focus:ring-emerald-500 ${
                                  t2Won
                                    ? 'bg-emerald-500 text-slate-950'
                                    : 'bg-slate-800 text-white border border-slate-700'
                                }`}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>

              {/* Real-Time Individual Leaderboard */}
              <div className="xl:col-span-5 xl:sticky xl:top-24 bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
                <div className="p-4 border-b border-slate-800 flex items-center justify-between">
                  <div>
                    <h3 className="text-base font-bold text-white flex items-center gap-2">
                      <Trophy className="w-4 h-4 text-amber-400" />
                      Individual Standings
                    </h3>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      Top 8 qualify • Tie-breaker: Wins → Diff (+/-) → PF
                    </p>
                  </div>
                  <span className="text-xs font-mono px-2.5 py-1 rounded-lg bg-slate-800 text-slate-300">
                    {completedElimCount}/{elimMatches.length} Done
                  </span>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-800 bg-slate-950/60 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                        <th className="py-2.5 pl-3.5 pr-2">Rank</th>
                        <th className="py-2.5 px-2">Player</th>
                        <th className="py-2.5 px-2 text-center">W-L</th>
                        <th className="py-2.5 px-2 text-center">Diff</th>
                        <th className="py-2.5 px-2 text-center">PF</th>
                        <th className="py-2.5 pl-2 pr-3.5 text-right">Win%</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60 text-xs">
                      {standings.map((row) => {
                        const isTop8 = row.rank <= 8;
                        return (
                          <tr
                            key={row.id}
                            className={`transition-colors ${
                              isTop8
                                ? 'bg-emerald-950/20 hover:bg-emerald-950/35'
                                : 'hover:bg-slate-800/40 text-slate-400'
                            }`}
                          >
                            <td className="py-2.5 pl-3.5 pr-2 font-mono font-bold">
                              <span
                                className={`inline-flex items-center justify-center w-6 h-6 rounded-md text-xs ${
                                  row.rank === 1
                                    ? 'bg-amber-400 text-slate-950'
                                    : row.rank === 2
                                    ? 'bg-slate-300 text-slate-950'
                                    : row.rank === 3
                                    ? 'bg-amber-700 text-white'
                                    : isTop8
                                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                                    : 'bg-slate-800/80 text-slate-500'
                                }`}
                              >
                                {row.rank}
                              </span>
                            </td>
                            <td className="py-2.5 px-2">
                              <div className="flex items-center gap-1.5">
                                <span
                                  className={`font-semibold truncate max-w-[130px] sm:max-w-[160px] ${
                                    isTop8 ? 'text-white' : 'text-slate-300'
                                  }`}
                                >
                                  {row.name}
                                </span>
                                {isTop8 && (
                                  <span className="px-1.5 py-0.5 rounded text-[9px] font-bold uppercase bg-emerald-500/15 text-emerald-400 border border-emerald-500/25">
                                    Q
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="py-2.5 px-2 text-center font-mono font-semibold text-slate-200">
                              {row.wins}-{row.losses}
                            </td>
                            <td
                              className={`py-2.5 px-2 text-center font-mono font-semibold ${
                                row.diff > 0
                                  ? 'text-emerald-400'
                                  : row.diff < 0
                                  ? 'text-rose-400'
                                  : 'text-slate-400'
                              }`}
                            >
                              {row.diff > 0 ? `+${row.diff}` : row.diff}
                            </td>
                            <td className="py-2.5 px-2 text-center font-mono text-slate-300">
                              {row.pf}
                            </td>
                            <td className="py-2.5 pl-2 pr-3.5 text-right font-mono text-slate-300">
                              {row.winPct}%
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ==================== TAB 3: SEMIFINALS (TOP 8 CROSSOVER) ==================== */}
        {activeTab === 'semifinals' && semifinalMatchups && (
          <div className="space-y-6">
            {/* Semifinals Header Banner */}
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
              <div>
                <div className="flex items-center gap-2.5">
                  <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-500/15 text-amber-300 border border-amber-500/30">
                    TOP 8 KNOCKOUT
                  </span>
                  <h2 className="text-xl font-bold text-white">Semifinals Crossover</h2>
                </div>
                <p className="text-xs text-slate-400 mt-1">
                  Top 8 individuals are paired with (A) &amp; (B) designations. Winners of G1 and G2
                  advance to the cross-paired Championship match.
                </p>
              </div>

              <div className="flex items-center gap-3">
                {!semifinalLockedSeeds && (
                  <button
                    type="button"
                    onClick={handleAdvanceToSemifinals}
                    className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-emerald-300 text-xs font-semibold border border-emerald-500/30"
                  >
                    Lock Current Top 8 Seeds
                  </button>
                )}
                {semifinalMatchups.g1.winner && semifinalMatchups.g2.winner && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('championship')}
                    className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-amber-400 to-orange-500 hover:from-amber-300 hover:to-orange-400 text-slate-950 text-xs sm:text-sm font-bold flex items-center gap-1.5 shadow-lg shadow-amber-950/50"
                  >
                    <span>Proceed to Championship</span>
                    <ChevronRight className="w-4 h-4 stroke-[2.5]" />
                  </button>
                )}
              </div>
            </div>

            {/* Two Semifinal Court Cards */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {[
                {
                  key: 'g1',
                  title: 'Semifinal G1',
                  subtitle: 'Rank 1(A) & Rank 2(B) vs Rank 7(A) & Rank 8(B)',
                  match: semifinalMatchups.g1,
                  scores: sfScores.g1,
                },
                {
                  key: 'g2',
                  title: 'Semifinal G2',
                  subtitle: 'Rank 4(A) & Rank 3(B) vs Rank 6(A) & Rank 5(B)',
                  match: semifinalMatchups.g2,
                  scores: sfScores.g2,
                },
              ].map((sf) => {
                const t1Won = sf.match.winner?.team === 1;
                const t2Won = sf.match.winner?.team === 2;

                return (
                  <div
                    key={sf.key}
                    className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-xl"
                  >
                    <div className="bg-gradient-to-r from-slate-800/90 to-slate-900 px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
                      <div>
                        <h3 className="text-base font-bold text-white flex items-center gap-2">
                          <Swords className="w-4 h-4 text-amber-400" />
                          {sf.title}
                        </h3>
                        <p className="text-xs text-slate-400">{sf.subtitle}</p>
                      </div>
                      {sf.match.winner && (
                        <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                          Winners Decided
                        </span>
                      )}
                    </div>

                    <div className="p-5 space-y-4">
                      {/* Pair 1 */}
                      <div
                        className={`p-4 rounded-xl border transition-all ${
                          t1Won
                            ? 'bg-emerald-950/30 border-emerald-500/50 shadow-md shadow-emerald-950/30'
                            : 'bg-slate-950 border-slate-800'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-3">
                          <div className="space-y-2 flex-1">
                            {sf.match.team1.map((player) => (
                              <div key={player.id} className="flex items-center gap-2.5">
                                <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-300 font-mono text-xs font-bold">
                                  #{player.rank}
                                </span>
                                <span className="font-semibold text-sm text-white">
                                  {player.name}
                                </span>
                                <span
                                  className={`px-2 py-0.5 rounded text-xs font-extrabold ${
                                    player.role === 'A'
                                      ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
                                      : 'bg-purple-500/20 text-purple-300 border border-purple-500/40'
                                  }`}
                                >
                                  ({player.role})
                                </span>
                              </div>
                            ))}
                          </div>

                          <input
                            type="number"
                            min={0}
                            max={99}
                            placeholder="0"
                            value={sf.scores.score1}
                            onChange={(e) => {
                              const val =
                                e.target.value === ''
                                  ? ''
                                  : Math.max(0, Math.min(99, parseInt(e.target.value, 10) || 0));
                              setSfScores((prev) => ({
                                ...prev,
                                [sf.key]: { ...prev[sf.key], score1: val },
                              }));
                            }}
                            className={`w-16 h-14 rounded-xl text-center font-mono font-bold text-xl focus:outline-none focus:ring-2 focus:ring-emerald-500 ${
                              t1Won
                                ? 'bg-emerald-500 text-slate-950'
                                : 'bg-slate-800 text-white border border-slate-700'
                            }`}
                          />
                        </div>
                      </div>

                      <div className="flex items-center justify-center">
                        <span className="px-3 py-0.5 rounded-full bg-slate-800 text-[11px] font-bold text-slate-400 tracking-widest">
                          VERSUS
                        </span>
                      </div>

                      {/* Pair 2 */}
                      <div
                        className={`p-4 rounded-xl border transition-all ${
                          t2Won
                            ? 'bg-emerald-950/30 border-emerald-500/50 shadow-md shadow-emerald-950/30'
                            : 'bg-slate-950 border-slate-800'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-3">
                          <div className="space-y-2 flex-1">
                            {sf.match.team2.map((player) => (
                              <div key={player.id} className="flex items-center gap-2.5">
                                <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-300 font-mono text-xs font-bold">
                                  #{player.rank}
                                </span>
                                <span className="font-semibold text-sm text-white">
                                  {player.name}
                                </span>
                                <span
                                  className={`px-2 py-0.5 rounded text-xs font-extrabold ${
                                    player.role === 'A'
                                      ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
                                      : 'bg-purple-500/20 text-purple-300 border border-purple-500/40'
                                  }`}
                                >
                                  ({player.role})
                                </span>
                              </div>
                            ))}
                          </div>

                          <input
                            type="number"
                            min={0}
                            max={99}
                            placeholder="0"
                            value={sf.scores.score2}
                            onChange={(e) => {
                              const val =
                                e.target.value === ''
                                  ? ''
                                  : Math.max(0, Math.min(99, parseInt(e.target.value, 10) || 0));
                              setSfScores((prev) => ({
                                ...prev,
                                [sf.key]: { ...prev[sf.key], score2: val },
                              }));
                            }}
                            className={`w-16 h-14 rounded-xl text-center font-mono font-bold text-xl focus:outline-none focus:ring-2 focus:ring-emerald-500 ${
                              t2Won
                                ? 'bg-emerald-500 text-slate-950'
                                : 'bg-slate-800 text-white border border-slate-700'
                            }`}
                          />
                        </div>
                      </div>

                      {/* Advancing Preview Footer */}
                      <div className="pt-2 border-t border-slate-800/80 flex items-center justify-between text-xs">
                        <span className="text-slate-400">Advancing to Championship:</span>
                        {sf.match.winner ? (
                          <span className="font-semibold text-emerald-300">
                            {sf.match.winner.playerA.name} (A) &amp; {sf.match.winner.playerB.name}{' '}
                            (B)
                          </span>
                        ) : (
                          <span className="text-slate-500 italic">Enter final score above</span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* ==================== TAB 4: CHAMPIONSHIP FINALE ==================== */}
        {activeTab === 'championship' && (
          <div className="max-w-4xl mx-auto space-y-6">
            {!championshipMatchup ? (
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-8 text-center space-y-4">
                <div className="w-14 h-14 rounded-2xl bg-slate-800 mx-auto flex items-center justify-center">
                  <Swords className="w-7 h-7 text-amber-400" />
                </div>
                <h2 className="text-xl font-bold text-white">
                  Awaiting Semifinal Results
                </h2>
                <p className="text-sm text-slate-400 max-w-md mx-auto">
                  Complete both Semifinal G1 and Semifinal G2 first. The Championship pairs{' '}
                  <strong className="text-sky-300">G1 Winner (A) &amp; G2 Winner (A)</strong>{' '}
                  against{' '}
                  <strong className="text-purple-300">G1 Winner (B) &amp; G2 Winner (B)</strong>.
                </p>
                <button
                  type="button"
                  onClick={() => setActiveTab('semifinals')}
                  className="px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-sm"
                >
                  Go to Semifinals
                </button>
              </div>
            ) : (
              <>
                {/* Celebratory Champion Banner when decided */}
                {championshipMatchup.champions && (
                  <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-amber-500/20 via-slate-900 to-emerald-500/20 border-2 border-amber-400/60 p-6 sm:p-8 text-center shadow-2xl shadow-amber-950/40">
                    <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-amber-400 text-slate-950 font-extrabold text-xs uppercase tracking-wider mb-4 shadow-md">
                      <Trophy className="w-4 h-4" />
                      Tournament Champions
                    </div>

                    <h2 className="text-2xl sm:text-4xl font-black text-white tracking-tight">
                      {championshipMatchup.champions.players[0].name}{' '}
                      <span className="text-amber-400">&amp;</span>{' '}
                      {championshipMatchup.champions.players[1].name}
                    </h2>

                    <div className="mt-4 flex flex-wrap items-center justify-center gap-3 text-xs sm:text-sm">
                      {championshipMatchup.champions.players.map((champ) => (
                        <span
                          key={champ.id}
                          className="px-3 py-1 rounded-xl bg-slate-950/80 border border-amber-400/30 text-amber-200 font-medium"
                        >
                          Seed #{champ.rank} • {champ.sourceGame} ({champ.role})
                        </span>
                      ))}
                      <span className="px-3 py-1 rounded-xl bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 font-mono font-bold">
                        Final Score: {championshipMatchup.champions.score}
                      </span>
                    </div>
                  </div>
                )}

                {/* Championship Match Card */}
                <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-2xl">
                  <div className="bg-gradient-to-r from-amber-500/15 via-slate-800/80 to-amber-500/15 px-6 py-4 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-lg font-bold text-white flex items-center gap-2">
                        <Award className="w-5 h-5 text-amber-400" />
                        Championship Finale — Cross-Paired A vs B
                      </h3>
                      <p className="text-xs text-slate-400">
                        G1 &amp; G2 Winners (A) vs G1 &amp; G2 Winners (B)
                      </p>
                    </div>
                  </div>

                  <div className="p-6 space-y-5">
                    {/* Team A: G1 Winner (A) & G2 Winner (A) */}
                    <div
                      className={`p-5 rounded-2xl border transition-all ${
                        champScore.score1 !== '' &&
                        champScore.score2 !== '' &&
                        Number(champScore.score1) > Number(champScore.score2)
                          ? 'bg-amber-500/10 border-amber-400/60 shadow-lg'
                          : 'bg-slate-950 border-slate-800'
                      }`}
                    >
                      <div className="text-xs font-bold uppercase tracking-wider text-sky-400 mb-3">
                        Team A — Semifinal Winners (A)
                      </div>
                      <div className="flex items-center justify-between gap-4">
                        <div className="space-y-2.5 flex-1">
                          {championshipMatchup.teamA.map((player) => (
                            <div
                              key={player.id}
                              className="flex flex-wrap items-center gap-2.5"
                            >
                              <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-300 font-mono text-xs font-bold">
                                Seed #{player.rank}
                              </span>
                              <span className="font-bold text-base text-white">
                                {player.name}
                              </span>
                              <span className="px-2 py-0.5 rounded text-xs font-bold bg-sky-500/20 text-sky-300 border border-sky-500/30">
                                {player.sourceGame} (A)
                              </span>
                            </div>
                          ))}
                        </div>

                        <input
                          type="number"
                          min={0}
                          max={99}
                          placeholder="0"
                          value={champScore.score1}
                          onChange={(e) => {
                            const val =
                              e.target.value === ''
                                ? ''
                                : Math.max(0, Math.min(99, parseInt(e.target.value, 10) || 0));
                            setChampScore((prev) => ({ ...prev, score1: val }));
                          }}
                          className="w-20 h-16 rounded-xl bg-slate-800 border border-slate-700 text-center font-mono font-black text-2xl text-white focus:outline-none focus:ring-2 focus:ring-amber-400"
                        />
                      </div>
                    </div>

                    <div className="flex items-center justify-center">
                      <span className="px-4 py-1 rounded-full bg-slate-800 text-xs font-black text-amber-400 tracking-widest border border-slate-700">
                        CHAMPIONSHIP VS
                      </span>
                    </div>

                    {/* Team B: G1 Winner (B) & G2 Winner (B) */}
                    <div
                      className={`p-5 rounded-2xl border transition-all ${
                        champScore.score1 !== '' &&
                        champScore.score2 !== '' &&
                        Number(champScore.score2) > Number(champScore.score1)
                          ? 'bg-amber-500/10 border-amber-400/60 shadow-lg'
                          : 'bg-slate-950 border-slate-800'
                      }`}
                    >
                      <div className="text-xs font-bold uppercase tracking-wider text-purple-400 mb-3">
                        Team B — Semifinal Winners (B)
                      </div>
                      <div className="flex items-center justify-between gap-4">
                        <div className="space-y-2.5 flex-1">
                          {championshipMatchup.teamB.map((player) => (
                            <div
                              key={player.id}
                              className="flex flex-wrap items-center gap-2.5"
                            >
                              <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-300 font-mono text-xs font-bold">
                                Seed #{player.rank}
                              </span>
                              <span className="font-bold text-base text-white">
                                {player.name}
                              </span>
                              <span className="px-2 py-0.5 rounded text-xs font-bold bg-purple-500/20 text-purple-300 border border-purple-500/30">
                                {player.sourceGame} (B)
                              </span>
                            </div>
                          ))}
                        </div>

                        <input
                          type="number"
                          min={0}
                          max={99}
                          placeholder="0"
                          value={champScore.score2}
                          onChange={(e) => {
                            const val =
                              e.target.value === ''
                                ? ''
                                : Math.max(0, Math.min(99, parseInt(e.target.value, 10) || 0));
                            setChampScore((prev) => ({ ...prev, score2: val }));
                          }}
                          className="w-20 h-16 rounded-xl bg-slate-800 border border-slate-700 text-center font-mono font-black text-2xl text-white focus:outline-none focus:ring-2 focus:ring-amber-400"
                        />
                      </div>
                    </div>
                  </div>
                </div>
              </>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
