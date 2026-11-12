export interface ComparisonSource {
  id: string;
  name: string;
  kind: string;
  split?: "test" | "validation";
  model_id: string;
  model_name: string;
  checkpoint_path?: string;
}
export interface ComparisonPreflight {
  comparable: boolean;
  reasons: string[];
  warnings: string[];
  common_samples: number;
  rows: {
    name: string;
    expected_samples: number;
    valid_samples: number;
    failed_samples: number;
    excluded_from_comparison: number;
  }[];
}
