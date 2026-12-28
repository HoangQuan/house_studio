import { HouseConfig } from '../../types/house';
import { calculatePaintEstimate, validateDesignForSave } from '../calculations';
import { computeBuildingLayout } from '../roomLayout';
import { configToLotModel, configToRoomProgram, solveFloorPlanV2, SolveV2Result } from './solverV2';
import { ForbiddenFeature } from './types';

export interface ShadowDiffReport {
  v1Valid: boolean;
  v1Errors: string[];
  v1Floor1AreaM2: number;
  v1CostMinVND: number;
  v2Valid: boolean;
  v2Errors: string[];
  v2Floor1EnclosedM2: number;
  v2Floor1PartitionDriftPct: number;
  v2CostVND: number;
  v2DeadAreaPct: number;
  v2MainRoomEffPct: number;
  hardGatePassed: boolean;
  rollbackReasons: string[];
  v2Result: SolveV2Result;
}

/**
 * Shadow Mode Runner (Section 7.3 & Section 9):
 * Runs legacy Solver V1 and new Solver V2 side-by-side on the exact same HouseConfig,
 * checking all Section 9.1 hard stop / rollback criteria without altering production UI.
 */
export function runShadowComparison(config: HouseConfig, promptText = ''): ShadowDiffReport {
  // V1 Baseline
  const v1Layouts = computeBuildingLayout(config);
  const v1Est = calculatePaintEstimate(config, [], { catalogAssets: [] });
  const v1Save = validateDesignForSave(config);
  const v1Floor1AreaM2 = v1Layouts[0]?.totalAreaM2 || 0;

  // V2 Parallel Kernel
  const lot = configToLotModel(config);
  const program = configToRoomProgram(config, promptText);
  const activeFeatures: ForbiddenFeature[] = [];
  if (config.hasGarage) activeFeatures.push('garage');
  if (config.roofType === 'tum-terrace') activeFeatures.push('tum');
  if (config.hasPool) activeFeatures.push('pool');
  if (config.hasElevator) activeFeatures.push('elevator');

  const v2Result = solveFloorPlanV2(lot, program, { activeFeatures });
  const f1V2 = v2Result.derived.floors[0];

  const rollbackReasons: string[] = [];
  if (!v2Result.validation.valid) {
    rollbackReasons.push(`V2 failed hard validator: ${v2Result.validation.errors.map((e) => e.code).join(', ')}`);
  }
  if (f1V2 && f1V2.partitionDriftPct > 0.5) {
    rollbackReasons.push(`V2 partition area drift ${f1V2.partitionDriftPct}% > 0.5%`);
  }
  if (v2Result.derived.costSumDriftPct > 0.5) {
    rollbackReasons.push(`V2 cost sum drift ${v2Result.derived.costSumDriftPct}% > 0.5%`);
  }

  return {
    v1Valid: v1Save.canSave,
    v1Errors: v1Save.errors,
    v1Floor1AreaM2,
    v1CostMinVND: v1Est.estimatedBuildCostMinVND,
    v2Valid: v2Result.validation.valid,
    v2Errors: v2Result.validation.errors.map((e) => `${e.code}: ${e.message}`),
    v2Floor1EnclosedM2: f1V2?.enclosedFloorAreaM2 || 0,
    v2Floor1PartitionDriftPct: f1V2?.partitionDriftPct || 0,
    v2CostVND: v2Result.derived.totalCostVND,
    v2DeadAreaPct: v2Result.derived.deadAreaRatio.pct,
    v2MainRoomEffPct: v2Result.derived.mainRoomEfficiency.pct,
    hardGatePassed: rollbackReasons.length === 0,
    rollbackReasons,
    v2Result,
  };
}
