export type {
    DisplayUnit,
    FormulaDef,
    LiftId,
    MainSetSpec,
    MetricId,
    ParseResult,
    ParseSkip,
    PhaseKind,
    PlannedSet,
    Point,
    Sample,
    SampleSource,
    SetSlot,
    Sex,
    TemplateId,
    ThresholdBand,
    ThresholdComparator,
    WeekKind,
} from './types';
export type { DueMeasurement } from './calc/formulas';
export type { TemplateInfo } from './calc/five31';

export {
    DAY_MS,
    KCAL_TO_J,
    LB_TO_KG,
    IN_TO_M,
    cmToM,
    formatSi,
    inToM,
    kgToLb,
    lbToKg,
    mToCm,
    mToIn,
    metricKind,
    parseMetricId,
    roundLoadKg,
    roundTo,
    toSi,
} from './calc/units';

export {
    LIFTS,
    TEMPLATES,
    TM_BUMP_LB,
    WEEK_ORDER,
    WEEK_SETS,
    WARMUP_SETS,
    bumpTmKg,
    epley1rm,
    planLift,
    platesForLoad,
    platesPerSide,
    trainingMax,
    weekKindFromCycleWeek,
} from './calc/five31';

export {
    FORMULAS,
    bmi,
    dotsCoefficient,
    dotsScore,
    dueMeasurements,
    ffmi,
    navyBodyFat,
    navyBodyFatFraction,
    waistToHeight,
    waistToHip,
} from './calc/formulas';

export { CHARTS, MEASURE_METRICS, METRIC_LABELS, SUM_METRICS, metricLabel, rollupKind } from './data/catalog';
export type { ChartDef, RollupKind } from './data/catalog';
export { linearSlope, pctChange, trendAdvice } from './calc/trends';
export { bmiSeries, navyBfSeries, whrSeries, whtrSeries } from './calc/calc-series';

export { downsampleLttb } from './calc/downsample';
export { evaluateThreshold, phaseOverlapsRange } from './calc/thresholds';
export { looksLikeCsv, parseCsv, parseSampleCsv } from './data/csv';
export { looksLikeHealthConnect, parseHealthConnectJson } from './health/health-connect';
export {
    HEALTH_CONNECT_SQLITE_TABLES,
    blobToHex,
    looksLikeSqlite,
    parseHealthConnectSqliteTables,
} from './health/health-connect-sqlite';
export { parseImportText } from './data/parse';
