export type ScoreCount = { score: number; genuine: number; tamper: number };
export type ScoreDistribution = {
  model_id: string;
  diagnostics: {
    total_samples: number;
    evaluated_samples: number;
    failed_samples: number;
    invalid_scores: number;
    unlabeled_samples: number;
    duplicate_rows_removed: number;
  };
  cards: Record<string, ScoreCount[]>;
};
