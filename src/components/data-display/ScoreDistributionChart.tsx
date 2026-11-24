import type { ScoreCount } from "@/api/scoreDistributionTypes";
import { scoreHistogram, scoreMetrics } from "@/utils/scoreDistribution";

export function ScoreDistributionChart({
  rows,
  threshold,
}: {
  rows: ScoreCount[];
  threshold: number;
}) {
  const bins = scoreHistogram(rows);
  const totals = scoreMetrics(rows, threshold);
  const percent = (count: number, total: number) =>
    total ? (count / total) * 100 : 0;
  const maximum = Math.max(
    1,
    ...bins.flatMap((bin) => [
      percent(bin.genuine, totals.genuine),
      percent(bin.tamper, totals.tamper),
    ]),
  );
  return (
    <figure className="score-distribution-chart">
      <svg
        viewBox="0 0 700 300"
        role="img"
        aria-label="Genuine and tampered score distributions with selected threshold"
      >
        <title>Ground-truth score distributions</title>
        {[0, 0.5, 1].map((fraction) => (
          <g key={fraction}>
            <line
              x1="55"
              x2="655"
              y1={240 - fraction * 190}
              y2={240 - fraction * 190}
              stroke="currentColor"
              opacity="0.15"
            />
            <text x="48" y={244 - fraction * 190} textAnchor="end">
              {(fraction * maximum).toFixed(0)}%
            </text>
          </g>
        ))}
        {bins.map((bin, index) => (
          <g key={bin.start}>
            {(["genuine", "tamper"] as const).map((label, side) => {
              const value = percent(
                bin[label],
                label === "genuine" ? totals.genuine : totals.tamper,
              );
              const height = (value / maximum) * 190;
              return (
                <rect
                  key={label}
                  x={55 + index * 30 + side * 14}
                  y={240 - height}
                  width="13"
                  height={height}
                  fill={label === "genuine" ? "#38bdf8" : "#fb923c"}
                >
                  <title>
                    {label}: {bin[label]} images ({value.toFixed(2)}%) · score{" "}
                    {bin.start.toFixed(2)}–{(bin.start + 0.05).toFixed(2)}
                  </title>
                </rect>
              );
            })}
          </g>
        ))}
        <line
          x1={55 + threshold * 600}
          x2={55 + threshold * 600}
          y1="35"
          y2="240"
          stroke="currentColor"
          strokeWidth="2"
          strokeDasharray="5 4"
        />
        <text x="55" y="22">
          Images within each ground-truth class (%)
        </text>
        {[0, 0.25, 0.5, 0.75, 1].map((score) => (
          <text key={score} x={55 + score * 600} y="262" textAnchor="middle">
            {score}
          </text>
        ))}
        <text x="355" y="290" textAnchor="middle">
          Tamper score · reject when score ≥ threshold
        </text>
      </svg>
      <figcaption>
        <span className="score-genuine">■ Genuine</span> ·{" "}
        <span className="score-tamper">■ Tampered</span> · Dashed line:
        threshold {threshold}
      </figcaption>
    </figure>
  );
}
