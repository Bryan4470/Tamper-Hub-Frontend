import { useEffect, useRef, useState } from "react";
import { SampleImage } from "@/components/data-display/SampleImage";

export function DatasetCsvImage({ path, alt }: { path: string; alt: string }) {
  const container = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        setVisible(true);
        observer.disconnect();
      }
    });
    observer.observe(container.current!);
    return () => observer.disconnect();
  }, []);
  return (
    <div ref={container} className="dataset-csv-thumbnail">
      {visible ? (
        <SampleImage path={path} alt={alt} retryable={false} />
      ) : (
        <span>Image loads when visible</span>
      )}
    </div>
  );
}
