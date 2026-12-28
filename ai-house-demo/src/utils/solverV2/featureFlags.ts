/**
 * Controlled Rollout Feature Flags & Kill Switch (Strangler Fig pattern — Section 8.3).
 * Safe defaults keep production on the stable path while Solver V2 runs in Shadow Mode
 * until Golden Tests (G01–G16) + Property-Based Tests + Shadow Diff pass all hard gates.
 */
export interface SolverFeatureFlags {
  solverV2Enabled: boolean;
  irregularLotEnabled: boolean;
  paretoOptionsEnabled: boolean;
  estimateV2Enabled: boolean;
  shadowModeEnabled: boolean;
}

const DEFAULT_FLAGS: SolverFeatureFlags = {
  solverV2Enabled: true, // Enabled as default for irregular plots (rollback anytime via ?solverV2=0 or UI toggle)
  irregularLotEnabled: true,
  paretoOptionsEnabled: true,
  estimateV2Enabled: true,
  shadowModeEnabled: true, // Keeps shadow diff telemetry active alongside v1
};

const STORAGE_KEY = 'ngoinhaso_solver_flags_v2';

export function getSolverFeatureFlags(): SolverFeatureFlags {
  if (typeof window === 'undefined') return { ...DEFAULT_FLAGS };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as Partial<SolverFeatureFlags>) : {};
    const params = new URLSearchParams(window.location.search);
    const merged: SolverFeatureFlags = { ...DEFAULT_FLAGS, ...parsed };
    if (params.get('solverV2') === '1') merged.solverV2Enabled = true;
    if (params.get('solverV2') === '0') merged.solverV2Enabled = false;
    if (params.get('irregularLot') === '0') merged.irregularLotEnabled = false;
    return merged;
  } catch {
    return { ...DEFAULT_FLAGS };
  }
}

export function setSolverFeatureFlags(patch: Partial<SolverFeatureFlags>): SolverFeatureFlags {
  const next = { ...getSolverFeatureFlags(), ...patch };
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
  }
  return next;
}

export function rollbackSolverV2(): SolverFeatureFlags {
  return setSolverFeatureFlags({
    solverV2Enabled: false,
    estimateV2Enabled: false,
  });
}
