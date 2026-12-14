const rules = {
  far_under_frr: ["far", "epoch"],
  production: ["far", "-f2_score", "frr", "-auc_roc", "epoch"],
  by_far: ["far", "frr", "-f2_score", "-auc_roc", "epoch"],
  by_f2: ["-f2_score", "far", "frr", "-auc_roc", "epoch"],
  balanced: ["-f1_score", "-auc_roc", "far", "frr", "epoch"],
};

export function leaderboardRule(filename: string) {
  const name = /(?:^|\/)leaderboard_(\w+)\.csv$/.exec(filename)?.[1];
  if (!name || !Object.hasOwn(rules, name)) return null;
  const rule = name as keyof typeof rules;
  return { name: rule, order: rules[rule] };
}
