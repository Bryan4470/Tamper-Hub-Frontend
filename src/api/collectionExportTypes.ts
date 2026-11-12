export type CollectionFolder = {
  name: string;
  counts: Record<string, number>;
  image_count: number;
  error?: string;
};
export type CollectionListing = {
  source: string;
  destination: string;
  items: CollectionFolder[];
};
export type CollectionExportResult = {
  name: string;
  path?: string;
  row_count?: number;
  fraud_type?: string;
  card_type?: string;
  error?: string;
};
