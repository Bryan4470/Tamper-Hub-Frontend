import { useEffect, useState } from "react";
import { fetchBlob } from "@/api/client";
import { endpoints } from "@/api/endpoints";
import { Notice } from "@/components/ui/Notice";

export function ComparisonSampleImage({
  id,
  sample,
  candidate,
  side,
}: {
  id: string;
  sample: string;
  candidate: string;
  side: "baseline" | "candidate";
}) {
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true,
      objectUrl = "";
    setUrl("");
    setError("");
    fetchBlob(
      endpoints.comparisons.image(
        id,
        new URLSearchParams({
          sample_id: sample,
          candidate_id: candidate,
          side,
        }),
      ),
    )
      .then((blob) => {
        if (active) {
          objectUrl = URL.createObjectURL(blob);
          setUrl(objectUrl);
        }
      })
      .catch(() => {
        if (active)
          setError(
            "Original image unavailable. The saved numeric evidence remains available.",
          );
      });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [id, sample, candidate, side]);
  return (
    <>
      <Notice error>{error}</Notice>
      {url ? (
        <img
          className="comparison-sample-image"
          src={url}
          alt={`${side} input for sample ${sample}`}
        />
      ) : (
        !error && <p>Loading image…</p>
      )}
    </>
  );
}
