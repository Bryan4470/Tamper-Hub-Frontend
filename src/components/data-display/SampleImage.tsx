import { useEffect, useState } from "react";
import { fetchBlob } from "@/api/client";

export function SampleImage({
  path,
  alt = "Dataset sample",
  retryable = true,
}: {
  path: string;
  alt?: string;
  retryable?: boolean;
}) {
  const [result, setResult] = useState({ path: "", url: "", error: "" });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    let objectUrl = "";
    setResult({ path, url: "", error: "" });
    fetchBlob(path.replace(/^\/api\/v1(?=\/)/, ""), controller.signal)
      .then((blob) => {
        if (controller.signal.aborted) return;
        objectUrl = URL.createObjectURL(blob);
        setResult({ path, url: objectUrl, error: "" });
      })
      .catch((error: Error) => {
        if (!controller.signal.aborted)
          setResult({ path, url: "", error: error.message });
      });
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [path, attempt]);
  if (result.path !== path || (!result.url && !result.error))
    return (
      <div className="image-placeholder" role="status">
        Loading image…
      </div>
    );
  if (result.error)
    return (
      <div className="image-placeholder" role="status">
        <span>Image unavailable: {result.error}</span>
        {retryable && (
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              setResult({ path, url: "", error: "" });
              setAttempt((value) => value + 1);
            }}
          >
            Retry image
          </button>
        )}
      </div>
    );
  return (
    <img
      src={result.url}
      alt={alt}
      loading="lazy"
      onError={() =>
        setResult({
          path,
          url: "",
          error: "The file could not be decoded as an image.",
        })
      }
    />
  );
}
