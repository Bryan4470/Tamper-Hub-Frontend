export type ReportSource = {
  runId?: string;
  path?: string;
  artifactId?: string;
  threshold?: number;
};
export type InferenceReportData = {
  fraud_type?: "genuine" | "tamper" | null;
  saved_threshold?: number | null;
  directory: string;
  status: string;
  full_results: boolean;
  summary: {
    genuine: number;
    tampered: number;
    total: number;
    failed: number;
    unlabeled: number;
  };
  metrics: Record<string, number | null>;
  error_counts: { fp: number; fn: number; failed: number };
  per_csv: Record<string, string | number | null>[];
  files: { name: string; size_bytes: number }[];
  run_info: string;
  provenance?: Record<string, string>;
  warnings: string[];
};
export type ReportPrediction = {
  capture_metadata?: CaptureMetadata;
  card_type?: string;
  row_index: number;
  image_path: string;
  prediction: string;
  ground_truth: string;
  prob_tampered: number | null;
  threshold: number | null;
  outcome: string;
  error?: string;
};

export type MetadataField = "device" | "lighting" | "platform";
export type MetadataFilter = { field: MetadataField; value: string };
export type CaptureMetadata = Record<MetadataField, string> & {
  sources: Partial<Record<MetadataField, string>>;
};
export type MetadataGroup = {
  value: string;
  total: number;
  evaluated: number;
  fp: number;
  fn: number;
  errors: number;
  failed: number;
  unlabeled: number;
  error_rate: number | null;
};
export type MetadataBreakdown = {
  total: number;
  groups: Record<MetadataField, MetadataGroup[]>;
};
